# Conformité RGPD — Equime

Évolution technique du 16 octobre 2026 (ADR 056) : les vérifications administratives Stripe réussies conservent auteur par identifiant, session/tentative, date et effets locaux. Aucun nom, email ou adresse n'est figé dans ces traces. La consultation est réservée aux administrateurs ; les noms d'un auteur marqué anonymisé sont masqués dès la réponse API. Ces références restent rattachables à des personnes et ne constituent pas des données anonymes. La durée et la justification de conservation restent à cadrer avec la politique des documents financiers ; aucune purge automatique ni conformité juridique complète n'est déduite de cette implémentation. Voir [ADR 056](adr/056-journal-des-verifications-stripe.md).

> Livrable Phase 7. Document de référence pour la soutenance CDA et l’exploitation du centre.
>
> **Rôles (modèle SaaS, une instance par club)** : chaque **club** est éditeur de son site et
> **responsable de traitement** ; le **fournisseur du logiciel Equime** est son
> **sous-traitant** (RGPD art. 28), ce qui implique un contrat de sous-traitance avec chaque
> club. Les personnes sont informées sur la page publique `/confidentialite`, dont l’identité
> du club vient de la configuration de l’instance (`CLUB_*`, `GET /api/v1/public/legal`).

## 1. Finalités et bases légales

| Finalité | Données concernées | Base légale (RGPD art. 6) |
|---|---|---|
| Gestion des comptes et authentification | Identité, email, mot de passe (hash), rôle | Exécution du contrat / intérêt légitime (sécurité) |
| Gestion des familles et cavaliers | Identité, date de naissance, niveau | Exécution du contrat |
| Dossier administratif cavaliers | Statut et date de validité déclarés du certificat médical ou du questionnaire de santé (**aucun document médical**), licence (fichier) | Obligation légale (Code du sport) et exécution du contrat |
| Planning, présences, attribution chevaux | Inscriptions, présences, affinités | Exécution du contrat |
| Facturation | Coordonnées, lignes de facturation, statuts de paiement | Obligation légale (comptabilité) + exécution du contrat |
| Messagerie, incidents, bénévolat, événements | Contenus saisis par les utilisateurs | Exécution du contrat / intérêt légitime (sécurité des personnes) |
| Notifications | Préférences, historique des notifications | Exécution du contrat |
| Newsletter vitrine | Email + horodatage de consentement | Consentement (art. 6.1.a) |

## 2. Catégories de données traitées

- **Compte utilisateur** : email, nom, téléphone et adresse postale optionnels, choix explicite d'opposition à la présence de l'adresse sur les prochaines factures, rôle, statut (actif / banni), dates de création. Une nouvelle émission nécessite l'adresse ou l'opposition du particulier ; le choix ne modifie pas les documents déjà émis. Voir [ADR 044](adr/044-adresse-de-facturation-et-opposition.md).
- **Famille / cavaliers** : lien parent–enfant, profil cavalier, niveau, documents administratifs.
- **Données de santé** : **aucune n'est stockée**. La famille atteste sur l'honneur disposer d'un certificat médical valide (majeur) ou avoir rempli le questionnaire de santé (mineur) ; le club vérifie l'original. Seuls le statut, la date de validité et la date d'attestation sont conservés (ADR 010).
- **Cavalerie** : fiche cheval, carnet de santé (notes vétérinaires — données opérationnelles du centre).
- **Facturation** : factures, montants, références Stripe (`stripeCheckoutSessionId`, `stripePaymentIntentId`) ; **aucune donnée de carte bancaire** stockée chez Equime — saisie et traitement CB chez **Stripe** (sous-traitant / processor). Le marquage « payé » ne se fait qu’après webhook signé (`checkout.session.completed`) **et seulement si `payment_status = paid`** : pour un moyen de paiement différé (SEPA), l’encaissement est confirmé par `checkout.session.async_payment_succeeded`.
- **Traces techniques** : logs applicatifs (pino) sans mot de passe ni jeton en clair ; refresh tokens hashés en base.
- **Newsletter** : adresse email et date de consentement (`newsletter_subscriptions`), hors compte utilisateur.

## 3. Certificat médical : minimisation (ADR 010)

- Le certificat médical n'est **plus téléversé** : le conserver ferait du fournisseur un
  hébergeur de données de santé, soumis à la certification **HDS** (Code de la santé
  publique, L1111-8), que l'offre VPS actuelle n'a pas.
- Parcours : la famille coche une attestation sur l'honneur et indique la date de fin de
  validité (`PUT /api/v1/riders/:id/medical-declaration`) ; le club valide après avoir
  vu l'original (certificat pour un majeur, questionnaire de santé pour un mineur).
- Les fichiers stockés avant cette décision sont supprimés au démarrage de l'API
  (`purgeLegacyMedicalFiles`) ; la colonne `medicalCertificateUrl` est supprimée.

## 4. Droits des personnes

| Droit | Mise en œuvre dans Equime |
|---|---|
| Accès | Export / consultation via l’espace client (profil, cavaliers, factures) |
| Rectification | Modification des cavaliers et du profil |
| Effacement | Suppression de compte (US-1.6) — voir anonymisation |
| Limitation / opposition | À traiter manuellement par l’administrateur du centre (hors périmètre automatique v1) |
| Portabilité | **Livré** — export JSON structuré `GET /api/v1/auth/me/export` (`authService.exportPortableData`, `authController.exportData`, `apps/api/src/routes/auth.routes.js`) |

## 5. Suppression de compte et pseudonymisation partielle

Conformément à la règle projet (pas de hard delete de la facturation) :

1. **Profils** : email remplacé par un identifiant technique, noms pseudonymisés, téléphone/adresse effacés. Naissance et numéro de licence des cavaliers passent à NULL ; statuts/métadonnées documentaires sont réinitialisés et préférences cavalier-cheval supprimées. La migration 20261014120000 efface naissance/licence des profils déjà marqués supprimés, lors de son application autorisée ; elle ne reprend pas toutes les autres données historiques effacées avant les derniers lots.
2. **Factures et historiques** : les relations et lignes restent conservées. Les nouvelles factures émises conservent aussi un instantané des coordonnées imprimées du destinataire et du club, incluant nom, e-mail et adresse lorsqu'ils sont connus. Cet instantané reste après suppression du compte et figure dans l'export de portabilité. Les historiques sans instantané ne sont pas reconstruits. Durée de conservation, justification et accès restent à cadrer ; ce résultat n'est pas un jeu de données anonyme. Voir [ADR 043](adr/043-identite-figee-des-factures.md).
3. **Sessions** : version utilisateur incrémentée et refresh tokens révoqués dans la même transaction ; IP/user-agent des sessions effacés. La révocation globale ne dépend plus d'une écriture Redis après commit.
4. **Messages** : seuls les messages envoyés par le compte sont remplacés. Les messages reçus, incidents, titres de conversations et autres textes libres peuvent encore identifier une personne ; leur traitement reste ouvert.
5. **Justificatifs et écritures** : leur suppression physique intervient après commit SQL pour éviter une perte en cas de rollback. Les erreurs filesystem sont actuellement ignorées par le helper ; une reprise durable après échec/crash reste nécessaire. Les mutations de profils de compte, cavaliers, documents et préférences d'ADR 040 sont sérialisées avec l'effacement. Les autres producteurs de données, notamment notifications, messages, contrats et inscriptions, restent à auditer. Les compensations de fichier après échec de persistance sont au mieux.
6. **Newsletter** : consentement indépendant, sans relation au compte ; son traitement lors de la suppression reste à définir. Les anciennes métadonnées de sessions déjà supprimées avant ce lot ne sont pas toutes réécrites par la migration.

La distinction entre anonymisation irréversible et pseudonymisation est décrite par la [CNIL](https://www.cnil.fr/fr/technologies/lanonymisation-de-donnees-personnelles). Le nom historique `anonymizeAccount` ne constitue pas une preuve de conformité juridique ou d'anonymisation complète. Voir [ADR 036](adr/036-effacement-des-profils.md).

Fichiers de référence : service auth (suppression), `docs/securite.md` (contrôle d’accès).

## 6. Durées de conservation

| Donnée | Durée | Justification |
|---|---|---|
| Compte actif | Durée de la relation | Contrat |
| Logs techniques | 12 mois glissants (recommandation) | Sécurité / incident |
| Déclarations médicales (statut, validité) et licences | Saison sportive + 1 an | Obligation légale (Code du sport) |
| Factures et pièces | 10 ans | Code de commerce |
| Tokens reset mot de passe | 1 h | Minimisation |
| Inscription newsletter | Jusqu’à désinscription (demande au club) | Consentement |
| Refresh tokens expirés / révoqués | Purge au démarrage de l’API puis toutes les 24 h | Minimisation — `tokenService.purgeExpiredRefreshTokens` appelé depuis `apps/api/src/index.js` ; test `apps/api/src/tests/tokenPurge.test.js` |

## 7. Sous-traitants et transferts

| Sous-traitant | Rôle | Localisation / garanties |
|---|---|---|
| Fournisseur du logiciel Equime | Édition, maintenance et exploitation de l’instance | Contrat de sous-traitance art. 28 avec chaque club |
| Hébergeur (instance de démonstration : **OVH SAS**, Roubaix) | Serveurs, sauvegardes | France (UE) ; configurable par instance (`HOST_*`) |
| **Stripe** | Paiement en ligne via **le propre compte Stripe du club** (Stripe Connect) : contrat direct entre le club et Stripe | Transferts hors UE encadrés (chapitre V du RGPD) |
| **SendGrid** | Emails transactionnels | Transferts hors UE encadrés (chapitre V du RGPD) |

- Pas de revente de données ; pas de profilage publicitaire.
- Contrat de sous-traitance type (art. 28) : `docs/contrats/dpa-sous-traitance.md` ; conditions de service B2B (réversibilité, sauvegardes) : `docs/contrats/cgv-saas.md`.

## 7 bis. Cookies et traceurs

- Un **seul cookie** : `equime_refresh` (refresh token, `httpOnly`, `Secure`, `SameSite=Strict`,
  limité à `/api/v1/auth`). Strictement nécessaire à l’authentification : **exempté de
  consentement** (lignes directrices CNIL, délibération n° 2020-091) ; il est simplement
  mentionné dans la politique de confidentialité. **Aucun bandeau cookies n’est requis.**
- Aucun `localStorage` de données personnelles (l’access token vit en mémoire), aucun outil
  d’analyse d’audience, polices hébergées localement.

## 7 ter. Information des personnes (art. 13)

- Page publique `/confidentialite` (finalités, bases légales, durées, sous-traitants, droits,
  réclamation CNIL), `/mentions-legales` (LCEN art. 1-1) et `/cgv`.
- Mention et lien au moment de la collecte : formulaire d’inscription et newsletter.

## 8. Sécurité (mesures techniques et organisationnelles)

Voir `docs/securite.md` : chiffrement TLS, argon2id, cookies httpOnly, rate limiting, validation Zod, contrôle d’accès par rôle, IDOR testé en recette (T-S.4).

## 9. Registre et DPO

- Le centre tient le **registre des activités de traitement** (modèle CNIL) en complément de ce document.
- DPO : à désigner par le centre si seuils CNIL atteints.

## 10. Mesures livrées (portabilité, minimisation, audit)

- **Export de portabilité** : JSON (`format: equime-portability-v1`) — profil, cavaliers, factures. Route `GET /api/v1/auth/me/export` ; `apps/api/src/services/authService.js` (`exportPortableData`) ; `apps/api/src/controllers/authController.js` (`exportData`).
- **Purge des refresh tokens expirés** : exécutée au boot puis intervalle quotidien (`unref`) dans `apps/api/src/index.js` ; logique `apps/api/src/services/tokenService.js` (`purgeExpiredRefreshTokens`) ; test `apps/api/src/tests/tokenPurge.test.js`.
- **Journal d’audit admin** : validation des déclarations médicales (`medical_document_reviewed`) et licences déposées par l'admin (`license_uploaded_by_admin`) dans `apps/api/src/services/riderService.js` ; persistance `adminService.logAdminAudit` ; lecture `GET /api/v1/admin/audit-logs` (`adminController.listAuditLogs`, `apps/api/src/routes/admin.routes.js`).

## 11. Évolutions identifiées

- Limitation / opposition automatisées (traitement manuel par l’administrateur en v1).

