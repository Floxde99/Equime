# UML — Diagramme de séquence : authentification complète

> Livrable Phase 1. Couvre le cycle de vie complet des jetons : connexion, rafraîchissement
> silencieux avec **rotation**, et **détection de réutilisation** (révocation de la famille).
> Implémentation en Phase 2 (`apps/api/src/services/` + `apps/web/src/lib/apiClient.js`).

## Principes

- **Access token** : JWT signé, durée 15 min, conservé **en mémoire** côté front (jamais en localStorage).
- **Refresh token** : opaque (aléatoire cryptographique), durée 7 jours, transporté par **cookie httpOnly + Secure + SameSite=Strict**, persisté **hashé** en base (table `refresh_tokens`).
- **Rotation** : chaque usage d'un refresh token le révoque et en émet un nouveau, membre de la même **famille** (`familyId`).
- **Révocation globale durable** : `sessionVersion` est persistée dans `users`, incluse dans le JWT et comparée à chaque requête protégée. Réinitialisation, révocation globale et émission se sérialisent sur le verrou utilisateur (ADR 019).
- **Détection de réutilisation** : si un token déjà révoqué est présenté (vol de cookie, rejeu), toute la famille est révoquée → déconnexion de toutes les sessions issues de cette lignée.

## 1. Connexion

```mermaid
sequenceDiagram
    autonumber
    actor U as Utilisateur
    participant W as SPA React<br/>(apiClient.js + store Zustand)
    participant A as API Express<br/>(/api/v1/auth)
    participant S as authService / tokenService
    participant DB as PostgreSQL
    participant R as Redis

    U->>W: saisit email + mot de passe
    W->>A: POST /auth/login {email, password}
    A->>A: validate(loginSchema) — Zod
    A->>S: login(email, password)
    S->>DB: SELECT user WHERE email
    DB-->>S: user (passwordHash, role, banned)
    S->>S: argon2.verify(hash, password)
    alt identifiants invalides
        S-->>A: AppError 401 (message générique)
        A-->>W: 401 {error} — pas d'indice sur le champ fautif
    else compte banni
        S-->>A: AppError 403
        A-->>W: 403 compte suspendu
    else succès
        S->>DB: BEGIN et verrou utilisateur FOR UPDATE
        S->>S: relit compte et hash vérifié ; refuse un état devenu obsolète
        S->>S: génère access JWT avec sessionVersion (15 min)<br/>+ refresh opaque (7 j, familyId neuf)
        S->>DB: INSERT refresh_tokens(hash, familyId, expiresAt)
        S->>DB: COMMIT
        S-->>A: {accessToken, user} + refresh en clair
        A-->>W: 200 {accessToken, user}<br/>Set-Cookie: refresh (httpOnly, Secure, SameSite=Strict)
        W->>W: accessToken en mémoire,<br/>user dans le store Zustand
    end
    Note over R: le rate limiting Redis protège /auth/*<br/>(tentatives par IP + par compte)
```

## Extension du 14 octobre 2026 — demande de récupération et suspension

```mermaid
sequenceDiagram
    actor U as Particulier
    participant A as API Express
    participant S as authService
    participant R as Redis
    participant DB as PostgreSQL
    participant M as Sortie mail
    U->>A: POST forgot-password avec email
    A->>R: limite IP puis adresse validée et hashée
    A->>S: forgotPassword(email)
    S->>DB: candidat et sessionVersion
    S->>DB: BEGIN et verrou utilisateur
    S->>DB: relit état, email et version
    alt compte actif et version inchangée
        S->>DB: INSERT hash du lien et expiration
        S->>DB: COMMIT
        S->>M: demande de livraison hors transaction
    else demande obsolète ou compte indisponible
        S->>DB: COMMIT sans lien
    end
    S-->>A: fin sans divulguer le compte
    A-->>U: réponse générique
    Note over S,DB: Suspension prend le même verrou et invalide liens,<br/>refresh et version dans une seule transaction.<br/>Effacement supprime les liens sous ce verrou.
    Note over DB,M: Une suppression après commit peut précéder la livraison.<br/>Reprise durable et outbox restent ouvertes.
```

Le formulaire confirme le nouveau mot de passe et retire le jeton de l'URL après reset réussi. Le diagramme décrit le code, sans prouver une livraison externe ou des temps de réponse identiques. Voir [ADR 045](../adr/045-recuperation-et-suspension-serialisees.md).

## 2. Rafraîchissement silencieux avec rotation

```mermaid
sequenceDiagram
    autonumber
    participant W as SPA React<br/>(intercepteur apiClient.js)
    participant A as API Express
    participant S as tokenService
    participant DB as PostgreSQL

    W->>A: GET /api/v1/auth/me (Authorization: Bearer access)
    A-->>W: 401 TOKEN_EXPIRED (access périmé)
    Note over W: l'intercepteur met la requête en file<br/>et déclenche UN SEUL refresh concurrent
    W->>A: POST /auth/refresh (cookie refresh)
    A->>S: rotate(refreshToken)
    S->>S: hash(refreshToken)
    S->>DB: recherche du propriétaire ; BEGIN et verrou utilisateur
    S->>DB: SELECT refresh_tokens WHERE tokenHash
    DB-->>S: token {familyId, expiresAt, revokedAt: null}
    S->>DB: UPDATE token SET revokedAt = now()  — rotation
    S->>DB: INSERT nouveau token (même familyId)
    S->>DB: COMMIT (consommation et émission atomiques)
    S-->>A: {nouvel access, nouveau refresh}
    A-->>W: 200 {accessToken}<br/>Set-Cookie: refresh (rotaté)
    W->>W: remplace l'access en mémoire
    W->>A: rejoue GET /auth/me (nouvel access)
    A->>DB: contrôle sessionVersion, rôle et état du compte
    A-->>W: 200 {user}
```

## 3. Détection de réutilisation → révocation de la famille

```mermaid
sequenceDiagram
    autonumber
    actor X as Attaquant<br/>(cookie volé/rejoué)
    participant A as API Express
    participant S as tokenService
    participant DB as PostgreSQL
    participant R as Redis
    actor U as Utilisateur légitime

    X->>A: POST /auth/refresh (ancien refresh déjà rotaté)
    A->>S: rotate(refreshToken)
    S->>DB: SELECT WHERE tokenHash
    DB-->>S: token {familyId, revokedAt: non null} ⚠️
    Note over S: réutilisation détectée :<br/>un token révoqué est présenté
    S->>DB: UPDATE refresh_tokens<br/>SET revokedAt = now()<br/>WHERE familyId = … — toute la famille
    S->>R: blacklist des access tokens de la famille<br/>(TTL = durée de vie restante)
    S-->>A: AppError 401 UNAUTHORIZED
    A-->>X: 401 + Set-Cookie expiré
    U->>A: POST /auth/refresh (son refresh, même famille)
    A-->>U: 401 — famille révoquée, reconnexion requise
    Note over U: sécurité > confort :<br/>l'utilisateur légitime se reconnecte
```

## 4. Déconnexion

```mermaid
sequenceDiagram
    autonumber
    actor U as Utilisateur
    participant W as SPA React
    participant A as API Express
    participant S as tokenService
    participant DB as PostgreSQL
    participant R as Redis

    U->>W: clic « Se déconnecter »
    W->>A: POST /auth/logout (cookie refresh + Bearer access)
    A->>S: logout(refreshToken, accessToken)
    S->>DB: UPDATE refresh_tokens SET revokedAt WHERE familyId — famille entière
    S->>R: SETEX blacklist:accessJti (TTL restant)
    A-->>W: 204 + Set-Cookie refresh expiré
    W->>W: purge accessToken mémoire + store Zustand → redirection /login
```

## 5. Réinitialisation du mot de passe

```mermaid
sequenceDiagram
    actor U as Utilisateur
    participant A as API Express
    participant S as authService
    participant DB as PostgreSQL
    U->>A: POST /auth/reset-password
    A->>S: resetPassword(token, password)
    S->>DB: recherche du hash du lien
    S->>S: calcule Argon2 hors transaction
    S->>DB: BEGIN ; verrou utilisateur FOR UPDATE
    S->>DB: consomme le lien inutilisé et non expiré
    alt compte indisponible ou lien déjà consommé
        S->>DB: ROLLBACK
        S-->>A: 400 lien invalide ou expiré
    else lien valide
        S->>DB: nouveau hash ; autres liens utilisés
        S->>DB: sessionVersion + 1 ; refresh révoqués
        S->>DB: COMMIT
        S-->>A: succès sans émission de session
        A-->>U: 200 ; reconnexion nécessaire
    end
    Note over DB: Un renouvellement ou une émission prend le même verrou.<br/>Les anciens JWT ne correspondent plus à la version persistée.
```
