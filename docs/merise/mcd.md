# MCD — Modèle Conceptuel de Données

Extension ADR 056 : une tentative Checkout peut posséder plusieurs traces de vérification administrative réussie. Chaque trace possède un auteur utilisateur unique et décrit état Stripe observé, association et éventuel règlement local. Une répétition est une nouvelle vérification, pas un nouvel encaissement. Les noms d'auteurs ne sont pas figés ; les historiques antérieurs ne sont pas reconstruits. Voir [ADR 056](../adr/056-journal-des-verifications-stripe.md).

Extension ADR 055 : une facture possède zéro à plusieurs tentatives de préparation Checkout ; chacune cible soit le solde ponctuel, soit une échéance de cette même facture. Une tentative peut rester sans référence de session après incident, puis recevoir une seule association vérifiée. Elle décrit une intention technique, jamais une preuve de paiement. Les paramètres figés ne capturent pas de nom, email ou adresse. Voir [ADR 055](../adr/055-tentatives-stripe-durables.md).

Extension ADR 050 : l'aptitude d'un événement à recevoir de nouvelles opérations est une propriété calculée de son organisation actuelle, pas une entité ou un statut persistant supplémentaire. Une ancienne inscription conserve son identité et peut être annulée même quand son événement doit être régularisé. Les seeds construisent des associations explicites et factures liées ; aucune association historique n'est devinée. Voir [ADR 050](../adr/050-evenements-prets-et-demonstration.md).

Extension du 15 octobre 2026 — ressources d'événement : un événement peut référencer un utilisateur responsable et un espace. Les nouveaux stages exigent les deux ; les compétitions extérieures et les historiques inconnus peuvent garder ces associations absentes. Moniteur, espace et chevaux partagent `dailyWorkPeriods`, conformément au choix du club. Aucune donnée libre de lieu ne sert à inventer une association. Voir [ADR 049](../adr/049-ressources-des-stages.md).

Extension du 15 octobre 2026 — indisponibilité : une affectation future de monture peut être retirée sans supprimer l'inscription du cavalier ni restituer son débit. Le remplacement est tenté avec les mêmes contraintes métier ; un manque donne lieu à une notification opérationnelle. Les séances commencées gardent leur historique. La file de reprise relève du modèle technique, pas d'une nouvelle entité métier. Voir [ADR 048](../adr/048-reattribution-apres-indisponibilite.md).

Extension du 15 octobre 2026 — charge datée : `chargeHebdo` est une propriété calculée des affectations cours/stages de la semaine locale concernée, avec leurs durées effectives planifiées. Les limites et seuils restent des propriétés du cheval. Voir [ADR 047](../adr/047-charge-des-chevaux-par-semaine.md).

Extension du 15 octobre 2026 : l'événement porte une collection ordonnée de plages de travail des chevaux, répétées chaque jour en heure de Marseille. Elle est distincte de la présence du cavalier pendant le séjour ; un historique sans horaires n'est pas reconstitué. Voir [ADR 046](../adr/046-plages-quotidiennes-des-stages.md).

> Livrable Phase 1 (Merise). Diagramme Mermaid destiné à être retravaillé dans Looping/draw.io.
> Le MCD raisonne en **entités / associations / cardinalités**, sans clés étrangères ni types SQL
> (voir `mld.md` pour la transposition relationnelle et `mpd.md` pour le modèle physique).

## Périmètre

Gestion d'un centre équestre : comptes et familles, cavaliers, cavalerie et affinités,
espaces, cours récurrents et présences, événements, facturation et abonnements,
incidents, bénévolat, messagerie, notifications, authentification (jetons).

## Hypothèses de modélisation validées

| Sujet | Décision |
|---|---|
| Récurrence des cours | Chaque séance est une occurrence de COURS ; la série est portée par la séance « mère » (association réflexive) |
| Messagerie | Conversations multi-participants (groupes supportés), marquage lu par participant (`lastReadAt`) |
| Notifications in-app | Entité NOTIFICATION dédiée (ajout par rapport au modèle v0.1.0) |
| Factures | Détail en entité FACTURE_LIGNE (pas de JSON) |
| Droits aux séances | L'engagement appartient à un cavalier pour une saison ou un trimestre. Une famille peut regrouper les lignes de plusieurs engagements sur une facture. |
| Échelonnement | Le forfait annuel comporte trois ou dix échéances. Le forfait trimestriel comporte un paiement. Chaque échéance se rattache à la facture et son règlement n'ajoute aucun droit. |
| Compatibilité de niveau cheval | Plage `niveauMin`–`niveauMax` portée par le CHEVAL |
| Réinitialisation de mot de passe | Entité JETON_REINIT (ajout nécessaire au parcours « mot de passe oublié ») |

## Dictionnaire des entités

| Entité | Description | Attributs principaux |
|---|---|---|
| UTILISATEUR | Compte applicatif (client, moniteur, admin) | email, motDePasseHash, nom, prénom, rôle, banni, anonyméLe |
| FAMILLE | Foyer client auquel sont rattachés les cavaliers et les factures | — |
| CAVALIER | Pratiquant rattaché à une famille | nom, prénom, dateNaissance (requise à la création, effaçable), niveau, déclaration de santé (date, statut, validité et motif éventuel de refus), licence (numéro, statut, validité, justificatif éventuel et motif éventuel de refus) |
| CHEVAL | Équidé du centre | nom, race, annéeNaissance, statut, niveauMin, niveauMax, chargeHebdo, chargeMax, seuilAlerte |
| ESPACE | Lieu de pratique | nom, type (manège/carrière/paddock), capacité |
| COURS | Séance de cours (une occurrence = une ligne) | titre, débutLe, finLe, capacité, niveauMin/Max, statut, règleRécurrence, finRécurrence |
| ÉVÉNEMENT | Stage ou compétition | titre, type, débutLe, finLe, capacité, prix |
| PLAN_ABONNEMENT | Formule de pratique | nom, séancesParSemaine, actif |
| SAISON_SCOLAIRE | Calendrier du club | nom, zone scolaire, début, fin, date de publication |
| TRIMESTRE | Période de pratique dans une saison | position, début, fin |
| FERMETURE | Période sans cours ordinaires | libellé, début, date de reprise |
| CALENDRIER_PAIEMENT | Dates civiles prévues pour un échelonnement annuel | nombre de règlements, dates d'échéance |
| OFFRE_SAISON | Tarif et droits d'une formule pour l'année ou un trimestre | période, prix, nombre de séances |
| ENGAGEMENT_CAVALIER | Droits et prix fixés lors de l'inscription individuelle | période, dates de pratique et d'expiration, prix, réduction, total, séances initiales et restantes, nombre de règlements |
| RÈGLE_RÉDUCTION | Règle tarifaire | libellé, pourcentage, minCavaliers, actif |
| FACTURE | Facture émise à une famille | numéro, statut, émiseLe, échéance, totalCentimes, payéeLe |
| FACTURE_LIGNE | Ligne de détail d'une facture | libellé, quantité, prixUnitaire, total |
| ÉCHÉANCE_FACTURE | Part d'un montant déjà facturé | date civile, montant, date de paiement |
| REMBOURSEMENT_FACTURE | Remboursement manuel intégral consigné pour un stage | montant, date civile, référence |
| ÉVÉNEMENT_FINANCIER | Trace d’une transition ou d’un mouvement sur une facture | nature, origine, horodatage, montant éventuel, états avant et après |
| CARNET_SANTÉ | Entrée du carnet de santé d'un cheval | type (véto/maréchal/…), notes, surveuLe |
| INCIDENT | Incident déclaré | gravité, description, statut, survenuLe, résoluLe |
| MISSION_BÉNÉVOLAT | Mission proposée aux familles | titre, débutLe, places |
| CONVERSATION | Fil de discussion | sujet |
| MESSAGE | Message d'une conversation | contenu, envoyéLe |
| NOTIFICATION | Notification in-app | type, titre, corps, luLe |
| PRÉFÉRENCE_NOTIF | Préférence par type de notification | type, emailActivé, inAppActivé |
| JETON_RAFRAÎCHISSEMENT | Refresh token (hashé, à rotation) | hash, familleJetons, expireLe, révoquéLe |
| JETON_REINIT | Jeton de réinitialisation de mot de passe | hash, expireLe, utiliséLe |

## Diagramme conceptuel

Lecture des cardinalités : `UTILISATEUR 0,1 — 1,1 FAMILLE` se lit « un utilisateur possède 0 ou 1 famille ;
une famille appartient à exactement 1 utilisateur ».

```mermaid
erDiagram
    UTILISATEUR ||--o| FAMILLE : "possède (0,1)"
    FAMILLE ||--o{ CAVALIER : "compte"
    FAMILLE ||--o{ FACTURE : "reçoit"
    FACTURE ||--|{ FACTURE_LIGNE : "détaille"
    FACTURE ||--o{ ECHEANCE_FACTURE : "échelonne"
    FACTURE ||--o| REMBOURSEMENT_FACTURE : "fait l'objet de"
    UTILISATEUR ||--o{ REMBOURSEMENT_FACTURE : "consigne"
    FACTURE ||--o{ EVENEMENT_FINANCIER : "donne lieu à"
    UTILISATEUR |o--o{ EVENEMENT_FINANCIER : "initie"

    SAISON_SCOLAIRE ||--o{ TRIMESTRE : "comprend"
    SAISON_SCOLAIRE ||--o{ FERMETURE : "prévoit"
    SAISON_SCOLAIRE ||--o{ CALENDRIER_PAIEMENT : "définit"
    SAISON_SCOLAIRE ||--o{ OFFRE_SAISON : "propose"
    PLAN_ABONNEMENT ||--o{ OFFRE_SAISON : "décline"
    SAISON_SCOLAIRE ||--o{ ENGAGEMENT_CAVALIER : "situe"
    OFFRE_SAISON ||--o{ ENGAGEMENT_CAVALIER : "sert de base à"
    CAVALIER ||--o{ ENGAGEMENT_CAVALIER : "souscrit"
    ENGAGEMENT_CAVALIER |o--o| FACTURE_LIGNE : "est facturé par"

    CAVALIER }o--o{ CHEVAL : "AFFINITÉ (favori/neutre/à éviter)"
    CHEVAL ||--o{ CARNET_SANTE : "consigne"
    UTILISATEUR |o--o{ CARNET_SANTE : "rédige"

    UTILISATEUR ||--o{ COURS : "encadre (moniteur)"
    ESPACE ||--o{ COURS : "accueille"
    COURS |o--o{ COURS : "occurrence de (récurrence)"
    COURS ||--o{ INSCRIPTION_COURS : "reçoit"
    CAVALIER ||--o{ INSCRIPTION_COURS : "participe"
    CHEVAL |o--o{ INSCRIPTION_COURS : "est monté (0,1 par inscription)"
    ENGAGEMENT_CAVALIER |o--o{ INSCRIPTION_COURS : "est débité pour"

    EVENEMENT ||--o{ INSCRIPTION_EVENEMENT : "reçoit"
    UTILISATEUR |o--o{ EVENEMENT : "encadre"
    ESPACE |o--o{ EVENEMENT : "accueille"
    CAVALIER ||--o{ INSCRIPTION_EVENEMENT : "s'inscrit"
    CHEVAL |o--o{ INSCRIPTION_EVENEMENT : "est monté"
    INSCRIPTION_EVENEMENT |o--o| FACTURE_LIGNE : "est facturée par"

    UTILISATEUR ||--o{ INCIDENT : "déclare"
    COURS |o--o{ INCIDENT : "concerne (0,1)"
    CHEVAL |o--o{ INCIDENT : "concerne (0,1)"
    CAVALIER |o--o{ INCIDENT : "concerne (0,1)"

    MISSION_BENEVOLAT ||--o{ INSCRIPTION_BENEVOLAT : "propose"
    UTILISATEUR ||--o{ INSCRIPTION_BENEVOLAT : "se porte volontaire"

    CONVERSATION ||--|{ PARTICIPANT : "réunit (2,n)"
    UTILISATEUR ||--o{ PARTICIPANT : "participe"
    CONVERSATION ||--o{ MESSAGE : "contient"
    UTILISATEUR ||--o{ MESSAGE : "envoie"

    UTILISATEUR ||--o{ NOTIFICATION : "reçoit"
    UTILISATEUR ||--o{ PREFERENCE_NOTIF : "règle"

    UTILISATEUR ||--o{ JETON_RAFRAICHISSEMENT : "détient"
    UTILISATEUR ||--o{ JETON_REINIT : "demande"
```

### Associations porteuses de données

- **AFFINITÉ** (CAVALIER ↔ CHEVAL) : porte l'attribut `affinité` ∈ {favori, neutre, à éviter}. Entrée majeure de l'algorithme d'attribution.
- **INSCRIPTION_COURS** (CAVALIER ↔ COURS) porte la présence, la date de libération et le lien facultatif vers la monture. Un débit réel référence l'engagement du même cavalier. Une libération avant le début rend ce débit une fois et libère la monture.
- **INSCRIPTION_ÉVÉNEMENT** (CAVALIER ↔ ÉVÉNEMENT) : porte `statut` ∈ {en attente, confirmée, annulée}.
- **PARTICIPANT** (UTILISATEUR ↔ CONVERSATION) : porte `dernierLuLe` (marquage lu par participant).
- **INSCRIPTION_BÉNÉVOLAT** (UTILISATEUR ↔ MISSION_BÉNÉVOLAT) : association simple datée.

### Règles de gestion associées

1. Un utilisateur de rôle `client` possède exactement une famille ; les moniteurs et admins n'en ont pas.
2. Un cavalier ne peut être inscrit qu'une fois à une même séance ; un cheval ne peut être attribué qu'à un cavalier par séance.
3. Seuls les chevaux `en forme` dont la charge de la semaine de la séance (calculée à partir des affectations, ADR 010) est inférieure au maximum sont éligibles à l’attribution.
4. Une facture annulée ou payée n'est jamais supprimée (RGPD : anonymisation du compte, conservation des données de facturation).
5. La révocation d'un jeton de rafraîchissement réutilisé entraîne la révocation de toute sa famille de jetons.
6. L'engagement fixe le prix et les droits du cavalier. Les droits rendus peuvent servir au rattrapage jusqu'à l'expiration de l'engagement dans la saison.
7. La famille date sa déclaration de santé. Le club contrôle l’original et enregistre sa décision. Le fichier de licence éventuel suit son propre parcours. [Migration de déclaration médicale](../../apps/api/prisma/migrations/20260923150000_medical_declaration/migration.sql)
8. Un incident peut être déclaré en dehors d’un cours. Pour un incident lié à un cours, le moniteur doit en avoir la charge. Si le signalement désigne un cavalier ou une monture, le rattachement correspond à une inscription du cours. La résolution conserve sa première date. [Service des incidents](../../apps/api/src/services/incidentService.js)
9. Une facture peut donner lieu à plusieurs événements financiers. Le journal conserve la référence de la facture d’origine et, lorsqu’il est connu, de l’acteur. Les décisions de conservation et d’identification à la lecture sont détaillées au niveau logique. [Journal financier](../adr/066-journal-financier-par-facture.md)

Le schéma physique conserve `Family.subscriptionPlanId` et `Family.sessionQuota` pour les données anciennes. Les nouvelles réservations avec débit s'appuient sur les engagements individuels. Les écritures de l'ancienne souscription familiale sont retirées. [ADR 015](../adr/015-debits-individuels-et-limites-scolaires.md)
