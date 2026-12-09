# ADR 010 — Préparation d'un club pilote (SaaS, une instance par club)

- **Statut** : accepté
- **Décideur** : développeur principal (fournisseur du logiciel)
- **Date** : 2026-09-23

## Contexte

Equime doit devenir un logiciel vendu à plusieurs centres équestres (SaaS). L'étude
de faisabilité a conclu que l'architecture actuelle convient : **une instance par
club** (modèle *silo* : base, configuration et déploiement propres). C'est
l'isolation la plus forte entre clients, et elle n'impose pas de réécriture.

Trois points bloquaient toutefois la vente à un premier club réel, et un quatrième
manquait à l'exploitation :

1. **Données de santé.** Les certificats médicaux étaient téléversés et stockés.
   La CNIL rappelle qu'un prestataire hébergeant des données de santé pour le
   compte d'un tiers doit être certifié **HDS** (Code de la santé publique,
   L1111-8). Or l'offre VPS d'OVHcloud ne figure pas dans la liste des produits
   certifiés HDS.
2. **Encaissement.** Une seule clé Stripe par instance : l'argent allait au
   titulaire de la clé. En SaaS, c'est le club qui vend et qui doit encaisser.
3. **Factures.** Le PDF ne portait ni l'immatriculation du club, ni sa TVA
   (ou la mention d'exonération), ni l'adresse du client, mentions obligatoires
   (CGI, annexe II, art. 242 nonies A). La réforme de la facturation électronique
   impose aux entreprises assujetties l'e-reporting de leurs ventes aux
   particuliers à partir du 1er septembre 2027 (PME et micro-entreprises).
4. **Sauvegardes.** Le script existait seulement sur le VPS, hors du dépôt, et
   aucune restauration n'avait été vérifiée.

## Décisions

### 1. Minimisation : plus aucun document médical stocké

| Option | Pour | Contre |
|---|---|---|
| Garder le fichier et migrer vers un hébergement certifié HDS | Aucun changement fonctionnel | Coût (offre certifiée + support Business), dépendance à une certification pour tous les clubs |
| **Ne plus stocker le fichier** | Plus de donnée de santé hébergée, plus d'obligation HDS ; minimisation (RGPD art. 5.1.c) | Le club vérifie l'original sur place |

La famille atteste sur l'honneur disposer d'un certificat médical valide (majeur)
ou avoir rempli le questionnaire de santé (mineur, Code du sport D231-1-5), et
indique la date de fin de validité. Le club valide après avoir vu l'original.
Seuls le statut, la date de validité et la date d'attestation sont conservés.

- API : `PUT /api/v1/riders/:id/medical-declaration` (`medicalDeclarationSchema`) ;
  le téléversement n'accepte plus que la licence.
- Migration : suppression de `medicalCertificateUrl`, `medicalConsentAt` renommé
  `medicalDeclaredAt`.
- Les fichiers déjà stockés sont supprimés au démarrage de l'API
  (`purgeLegacyMedicalFiles`), pour que chaque instance se mette en conformité
  à son premier déploiement, sans intervention manuelle.

### 2. Stripe Connect, paiements directs, sans commission

Le club possède son compte Stripe, relié à la plateforme ; chaque paiement est une
*direct charge* sur ce compte (type recommandé par Stripe pour les plateformes SaaS).

- `STRIPE_CONNECTED_ACCOUNT_ID` : chaque appel Stripe porte l'en-tête
  `Stripe-Account`. Sans cette variable, l'instance garde le fonctionnement
  précédent (compte Stripe unique), ce qui préserve la démonstration.
- `STRIPE_APPLICATION_FEE_BPS` : commission de la plateforme, **0 par défaut**.
- Un endpoint webhook « comptes connectés » reçoit les événements de *tous* les
  clubs : chaque instance ignore ceux dont `event.account` n'est pas le sien.
- Le fournisseur ne détient jamais les clés secrètes de ses clients.

### 3. Factures conformes et export comptable

- Identité légale du club sur le PDF : raison sociale, forme, immatriculation,
  numéro de TVA (configuration de l'instance).
- TVA : prix saisis TTC ; taux de l'instance (`CLUB_VAT_RATE_BP`) **figé sur la
  facture à l'émission** (`vatRateBp`, `vatCents`) ; sinon mention d'exonération.
- Adresse postale du client (`users.address`), modifiable dans « Mon compte » et
  par l'admin, effacée à l'anonymisation, incluse dans l'export de portabilité.
- Export CSV (`GET /api/v1/admin/invoices/export`) : HT, TVA, TTC, paiement, pour
  le comptable ou la plateforme agréée du club. Equime n'a pas à devenir
  plateforme agréée. Les cellules saisies par les utilisateurs sont neutralisées
  contre l'injection de formules.
- Le pied de page « paiement simulé » n'apparaît plus qu'en démonstration.

### 4. Sauvegardes versionnées et restauration vérifiée

- `scripts/backup-instance.sh` : base + fichiers d'une instance, empreintes
  `sha256`, rotation, droits `600`, copie hors VPS optionnelle (rclone *crypt*).
- `scripts/restore-check.sh` : restauration **non destructive** dans une base
  temporaire, avec comparaison des volumes.
- Le déploiement de production s'arrête si la sauvegarde échoue.

## Conséquences

- Tests : déclaration médicale, refus du téléversement médical, purge ; Connect
  (en-tête, commission, filtrage des comptes) ; TVA figée ; adresse ; export CSV
  (période, brouillons exclus, accès admin) ; calcul de TVA et CSV unitaires.
- Contrats types : `docs/contrats/dpa-sous-traitance.md` (RGPD art. 28) et
  `docs/contrats/cgv-saas.md` (réversibilité, disponibilité, sauvegardes).
- **Reste à faire avant la mise en production réelle** : externaliser les
  sauvegardes (bucket et remote rclone à créer) ; faire relire les contrats
  types par un juriste ; configurer le compte Connect du club.
- **Hors périmètre du pilote** (instances multiples) : configuration de la vitrine
  à l'exécution (`VITE_CLUB_*` est encore lu au build), provisionnement automatisé,
  supervision. Passage à une base partagée (*pool*) seulement au-delà de 30 à 50
  clubs.
