# Backlog produit — Equime

> Mise au point du 16 octobre 2026 : la fiabilisation actuelle est un projet individuel de formation à l'école RI7 (02/02/2026–18/12/2026), selon les informations du candidat. Les sprints ci-dessous sont un découpage documentaire historique, pas la preuve d'un travail en équipe ou d'un relevé de temps. Les cases cochées anciennes demandent une preuve datée et ne certifient pas le worktree courant. Le [dossier de projet](dossier-projet-formation.md) est une rédaction de travail, distincte du DP et du diaporama ; sa pagination et sa validation personnelle restent à réaliser.
>
> Livrable Phase 1, maintenu en continu (règle n° 6). User stories au format
> « En tant que [rôle], je veux [action] afin de [bénéfice] », avec critères d'acceptation testables,
> priorisées **MoSCoW** (M = Must, S = Should, C = Could, W = Won't pour cette version).
> Chaque phase de développement est traitée comme un **sprint** avec un objectif.

## Organisation des sprints

| Sprint | Phase | Objectif de sprint | Statut |
|---|---|---|---|
| S0 | Phase 0 | Environnement de dev opérationnel et outillé (compose, CI, thème) | ✅ Terminé |
| S1 | Phase 1 | Conception validée : modèles de données, UML, backlog, jeux d'essai | ✅ Terminé |
| S2 | Phase 2 | Un utilisateur peut créer un compte et se connecter de façon sécurisée | ✅ Terminé |
| S3 | Phase 3 | Le cœur opérationnel tourne : familles, cavalerie, espaces, planning | ✅ Terminé |
| S4 | Phase 4 | L'attribution des chevaux et la facturation fonctionnent de bout en bout | ✅ Terminé |
| S5 | Phase 5 | Modules relationnels : messagerie, incidents, bénévolat, événements, notifications | ✅ Terminé |
| CDC | Conformité Excel | Écarts Must/Should : profil, absences, staff, documents, vitrine, factures batch | ✅ Terminé |
| S6 | Phase 6 | Application recettée, déployée en préprod puis prod | Partiel : recettes locales datées disponibles ; déploiement de la révision actuelle non vérifié |
| S7 | Phase 7 | Dossier professionnel consolidé | En cours : dossier de projet rédigé en version de travail ; DP, diaporama et pagination finale non attestés |
| S8 | v1.1 | Prêt pour le club pilote : zéro irritant, fonctions attendues du marché (EPIC 10) | 🔄 En cours |
| S9 | v1.2 | Différenciation : PWA, suivi pédagogique, bien-être de la cavalerie (EPIC 11) | ⏳ À venir |
| S10 | v1.3 | Prêt pour le SaaS commercial : multi-club, SEPA, e-facture, FFE (EPIC 12) | ⏳ À venir |

> **Roadmap post-certification (2026-09-24).** Objectif : lancement commercial, en
> commençant par un club pilote. Les EPIC 10 à 12 découlent d'une analyse
> concurrentielle (Kavalog, Equimondo, Equirank, Mes-écuries, Céléris…) : combler
> les fonctions attendues du marché (rattrapages, cartes, liste d'attente, facture
> conforme), puis miser sur ce qui distingue Equime, l'attribution intelligente
> des chevaux et le bien-être de la cavalerie.

---

## EPIC 1 — Authentification & compte (Sprint 2)

### US-1.1 — Inscription `M`
**En tant que** visiteur, **je veux** créer un compte avec mon email et un mot de passe **afin de** devenir client du centre.

Critères d'acceptation :
- [x] Email unique, format validé (Zod) ; mot de passe ≥ 12 caractères avec message d'aide explicite.
- [x] Le mot de passe est hashé en argon2id — jamais stocké ni loggé en clair.
- [x] Une famille est créée automatiquement pour tout compte de rôle `client`.
- [x] Après inscription, l'utilisateur est connecté (access + refresh token) et redirigé vers son dashboard avec la carte d'onboarding « ajoutez votre premier cavalier ».
- [x] Un email déjà utilisé renvoie une erreur générique sans révéler l'existence du compte.

### US-1.2 — Connexion `M`
**En tant qu'** utilisateur enregistré, **je veux** me connecter **afin d'** accéder à mon espace selon mon rôle.

Critères d'acceptation :
- [x] Access token 15 min conservé en mémoire ; refresh token 7 j en cookie httpOnly + Secure + SameSite=Strict.
- [x] Identifiants invalides → 401 avec message générique (pas d'indication du champ fautif).
- [x] Un compte banni ne peut pas se connecter (403 explicite).
- [x] Redirection selon le rôle : client → dashboard, moniteur → planning, admin → dashboard KPIs.
- [x] Plus de 10 tentatives par IP sur 15 min → 429 (rate limiting Redis).

### US-1.3 — Session silencieuse `M`
**En tant qu'** utilisateur connecté, **je veux** que ma session se prolonge sans action de ma part **afin de** ne pas être déconnecté toutes les 15 minutes.

Critères d'acceptation :
- [x] Sur 401 TOKEN_EXPIRED, l'apiClient rafraîchit silencieusement puis rejoue la requête initiale.
- [x] Chaque refresh **rotate** le token (l'ancien est révoqué, le nouveau hérite de la famille).
- [x] La réutilisation d'un refresh révoqué révoque **toute la famille** (toutes les sessions de cette lignée).
- [x] Un seul refresh concurrent même si plusieurs requêtes échouent simultanément.
- [x] Délais HTTP bornant aussi le corps de réponse ; panne temporaire de refresh récupérable et reprise initiale explicite ; mutation interrompue sans rejeu automatique (ADR 028).
- [ ] Diagnostiquer la latence intermittente de création du calendrier et sa mise à jour UI ; une trace montre un 201 après environ 4,56 s sans cause racine établie.

### US-1.4 — Mot de passe oublié `M`
**En tant qu'** utilisateur, **je veux** réinitialiser mon mot de passe par email **afin de** récupérer l'accès à mon compte.

Critères d'acceptation :
- [x] La demande répond toujours 200, que l'email existe ou non (pas d'énumération).
- [x] Jeton à usage unique, hashé en base, expirant à 1 h ; email envoyé via SendGrid.
- [x] Après réinitialisation, toutes les sessions actives sont révoquées.

### US-1.5 — Déconnexion `M`
**En tant qu'** utilisateur connecté, **je veux** me déconnecter **afin de** protéger mon compte sur un poste partagé.

Critères d'acceptation :
- [x] La famille de refresh tokens est révoquée ; l'access token est blacklisté (Redis) jusqu'à expiration.
- [x] Le cookie refresh est expiré côté navigateur ; retour à l'écran de connexion.

### US-1.6 — Suppression de compte (RGPD) `S`
**En tant que** client, **je veux** supprimer mon compte **afin d'** exercer mon droit à l'effacement.

Critères d'acceptation :
- [x] Confirmation explicite nommant les conséquences.
- [x] Données personnelles anonymisées (nom, email, téléphone, documents supprimés) ; factures conservées anonymisées (obligation comptable).
- [x] Connexion impossible après suppression ; sessions révoquées.

### US-1.7 — Éditer mon profil `M`
**En tant qu'** utilisateur connecté, **je veux** modifier mon prénom, nom et téléphone **afin de** tenir mon compte à jour. (Excel 3.1)

Critères d'acceptation :
- [x] `PATCH /api/v1/auth/me` (Zod : `firstName`, `lastName`, `phone`) ; email et rôle non modifiables par cette voie.
- [x] Formulaire sur `ClientAccountPage` prérempli avec les valeurs courantes.

---

## EPIC 2 — Famille & cavaliers (Sprint 3)

### US-2.1 — Gérer mes cavaliers `M`
**En tant que** client, **je veux** ajouter, modifier et retirer les cavaliers de ma famille **afin de** gérer qui pratique.

Critères d'acceptation :
- [x] CRUD complet limité à sa propre famille (un client ne voit jamais les cavaliers d'autrui).
- [x] Champs : prénom, nom, date de naissance, niveau (initiation → Galop 7).
- [x] EmptyState avec appel à l'action si aucun cavalier.

### US-2.2 — Téléverser les documents `M`
**En tant que** client, **je veux** téléverser le certificat médical et la licence d'un cavalier **afin de** valider son dossier.

Critères d'acceptation :
- [x] Formats acceptés : PDF/JPG/PNG, taille ≤ 5 Mo, contrôle du MIME réel côté serveur.
- [x] Consentement explicite requis avant le téléversement du certificat médical (RGPD).
- [x] Statut visible : manquant / en attente / validé / refusé (badge design system).
- [x] Fichiers stockés dans le volume `/uploads`, servis derrière Nginx, inaccessibles sans autorisation.

### US-2.3 — Déclarer les affinités chevaux `S`
**En tant que** client, **je veux** indiquer les chevaux favoris / à éviter de chaque cavalier **afin d'** influencer l'attribution.

Critères d'acceptation :
- [x] Une affinité par couple cavalier/cheval : favori, neutre, à éviter.
- [x] Reflétée dans le score d'attribution (+10 / 0 / −15) — vérifiable en Phase 4.

---

## EPIC 3 — Cavalerie & espaces (Sprint 3)

### US-3.1 — Gérer les fiches chevaux `M`
**En tant qu'** admin, **je veux** gérer les fiches des chevaux (identité, statut, plage de niveaux, charge max) **afin de** tenir la cavalerie à jour.

Critères d'acceptation :
- [x] Statut modifiable après création (`PATCH /horses/:id`, liste En forme / Repos / Indisponible / Blessé).
- [x] CRUD admin ; statuts : en forme / repos / indisponible / blessé (badges sémantiques partout).
- [x] Charge hebdomadaire visible avec seuil d'alerte ; dépassement remonté sur le dashboard.

### US-3.2 — Tenir le carnet de santé `S`
**En tant qu'** admin, **je veux** consigner les événements de santé (vétérinaire, maréchal…) **afin de** suivre chaque cheval.

Critères d'acceptation :
- [x] Entrées horodatées avec type et notes, listées par cheval de la plus récente à la plus ancienne.
- [x] Un moniteur consulte le carnet en lecture seule (`/moniteur/sante`) ; seul l'admin écrit.

### US-3.3 — Gérer les espaces `M`
**En tant qu'** admin, **je veux** gérer les espaces (manège, carrière, paddock) **afin de** planifier les cours.

Critères d'acceptation :
- [x] CRUD admin ; nom unique, type, capacité (création, édition nom/type/capacité, suppression).
- [x] Impossible de programmer deux cours au même moment dans le même espace (conflit détecté).

---

## EPIC 4 — Cours & planning (Sprint 3)

### US-4.1 — Créer un cours récurrent `M`
**En tant qu'** admin, **je veux** créer un cours hebdomadaire sur une période **afin de** générer le planning en une opération.

Critères d'acceptation :
- [x] Récurrence hebdomadaire avec date de fin ; chaque séance générée est un cours autonome rattaché à la série (`recurrence.js` testé unitairement).
- [x] Statuts du cours : brouillon / programmé / en cours / terminé / annulé.
- [x] Annulation d'une séance ≠ annulation de la série (choix explicite).

### US-4.2 — Consulter le planning `M`
**En tant que** moniteur, **je veux** un calendrier filtrable (mon planning / structure) **afin de** préparer mes séances.

Critères d'acceptation :
- [x] Vue calendrier (semaine/mois) aux couleurs de statut du design system.
- [x] Filtre « mon planning » (mes séances uniquement) / « structure » (tout le centre).
- [x] Réponse < 500 ms sur le planning 8 semaines (cache Redis, invalidé à chaque mutation de cours).

### US-4.3 — Inscrire un cavalier à un cours `M`
**En tant que** client, **je veux** inscrire mon cavalier à un cours compatible avec son niveau **afin de** réserver sa place.

Critères d'acceptation :
- [x] Seuls les cours de la plage de niveau du cavalier sont proposés.
- [x] Capacité respectée (cours complet → inscription refusée avec message clair).
- [x] Quota d'abonnement décrémenté ; inscription visible immédiatement dans le planning famille.
- [x] Notification `course_enrolled` envoyée selon les préférences.
- [x] Inscription refusée si le certificat médical ou la licence n'est pas `approved` **ou si la date de validité est échue** (Excel 7.2) ; message explicite.
- [x] Dates `medicalCertificateExpiresAt` / `licenseExpiresAt` saisies au téléversement ; l'admin peut les corriger à la validation.

### US-4.4 — Faire l'appel `M`
**En tant que** moniteur, **je veux** pointer les présences d'une séance **afin de** tracer l'assiduité.

Critères d'acceptation :
- [x] Statuts : en attente / présent / absent / excusé, modifiables pendant et après la séance.
- [x] Une absence déclenche la notification `rider_absence` à la famille.

### US-4.5 — Signaler une absence `M`
**En tant que** client, **je veux** excuser une séance à venir **afin de** prévenir le club sans attendre l'appel. (Excel 3.7)

Critères d'acceptation :
- [x] Action limitée aux inscriptions de sa famille et aux séances encore à venir ; statut `excused`.
- [x] Notification `rider_absence` envoyée selon les préférences.
- [x] Action disponible sur le planning famille et le dashboard (`UpcomingEnrollments`).

---

## EPIC 5 — Attribution des chevaux (Sprint 4) ⭐ pièce maîtresse

### US-5.1 — Attribution automatique `M`
**En tant que** moniteur, **je veux** attribuer automatiquement les chevaux d'une séance **afin de** gagner du temps et d'optimiser les couples cavalier/cheval.

Critères d'acceptation :
- [x] Éligibilité : statut `fit` ET charge de la semaine de la séance < max (charge dérivée, ADR 010 — US-10.1).
- [x] Score : favori +10 · niveau compatible +5 · à éviter −15 · charge −5 × heures.
- [x] Règle de niveau asymétrique (ADR 009) : cavalier sous le niveau minimum du cheval → exclu de l'attribution automatique ; au-dessus du maximum → −20 et avertissement.
- [x] Ordre de traitement : le cavalier qui a le moins de chevaux possibles est servi en premier (ADR 009).
- [x] Un cheval n'est jamais attribué deux fois dans la même séance.
- [x] La séance attribuée compte dans la charge de sa semaine (dérivée des affectations, ADR 010) ; tout est transactionnel (échec = aucune écriture).
- [x] Les inscriptions sans solution sont listées comme conflits avec la raison.
- [x] Tests unitaires : nominal, avoid, surcharge, aucun éligible, égalité de scores, cheval déjà pris.
- [x] Stages : `EventRegistration.horseId`, même scoring, incrément de `(endAt - startAt)`, bouton admin, décrément à l'annulation (Excel 11.2 / 11.6).

### US-5.2 — Override manuel `M`
**En tant que** moniteur, **je veux** remplacer manuellement un cheval attribué **afin de** garder la décision finale.

Critères d'acceptation :
- [x] Liste des chevaux disponibles avec leur score et un avertissement si affinité « à éviter » ou niveau inadapté (ADR 009).
- [x] Les charges hebdo des deux chevaux (retiré/ajouté) sont réajustées.

### US-5.3 — Audit de compatibilité `S`
**En tant qu'** admin, **je veux** lancer un audit batch sur les séances à venir **afin d'** anticiper les conflits d'attribution.

Critères d'acceptation :
- [x] `POST /api/v1/admin/compatibility-audit` : simulation sans écriture.
- [x] Rapport par séance : scores, conflits, chevaux manquants.

---

## EPIC 6 — Facturation & abonnements (Sprint 4)

### US-6.1 — Formules & réductions `M`
**En tant qu'** admin, **je veux** gérer les formules d'abonnement et les règles de réduction **afin de** piloter la tarification.

Critères d'acceptation :
- [x] CRUD formules (prix, séances/semaine) et règles (pourcentage, condition min. cavaliers).
- [x] `pricing.js` pur et testé : prix = formule − réductions applicables, jamais négatif.

### US-6.2 — Générer et suivre les factures `M`
**En tant qu'** admin, **je veux** créer des factures et suivre leur statut **afin de** gérer les encaissements.

Critères d'acceptation :
- [x] Statuts : brouillon → envoyée → payée / en retard / annulée ; numérotation unique séquentielle.
- [x] Liste admin : brouillons visibles (badge « Brouillon ») avec action Envoyer ; Relancer réservé aux factures envoyées ou en retard.
- [x] Lignes détaillées (libellé, quantité, montant) ; totaux en centimes.
- [x] Relance des impayés → notification `invoice_reminder`.
- [x] PDF téléchargeable (`GET /admin/invoices/:id/pdf`) y compris brouillon.

### US-6.3 — Consulter et payer `M`
**En tant que** client, **je veux** consulter mes factures et les payer via Stripe Checkout **afin de** régler mes échéances.

Critères d'acceptation :
- [x] Le client ne voit que les factures de sa famille.
- [x] Les brouillons restent invisibles côté client (seules envoyée / payée / en retard).
- [x] Facture sans échéancier : `POST /client/invoices/:id/checkout` → redirection Stripe ; encaissement et notification idempotents, vérifiés avec réponses Stripe simulées.
- [x] Facture de forfait : checkout, confirmation et paiement simulé ciblent une échéance ; montant, devise, session et facture vérifiés ; facture soldée uniquement à la dernière échéance. Validation Stripe distante restante.
- [x] Sans Stripe en development/test : paiement simulé `POST …/pay` conservé pour CI/E2E.
- [x] Bandeau « Mode test » si clés `sk_test_`.
- [x] PDF téléchargeable (`GET /client/invoices/:id/pdf`) pour les factures visibles ; 404 si brouillon ou facture d'une autre famille.

### US-6.4 — Générer les factures d'abonnement du mois `S`
**En tant qu'** admin, **je veux** générer en une opération les factures d'abonnement du mois **afin de** ne pas les créer une par une. (Excel 12.1 Should)

Critères d'acceptation :
- [x] `POST /api/v1/admin/invoices/generate-subscriptions` : mois calendaire en cours ; une famille déjà facturée sur la période est ignorée (skip).
- [x] Bouton sur `AdminBillingPage` ; déclenchement manuel (pas de cron).

### US-6.5 — Souscrire à une formule `M`
**En tant que** client, **je veux** choisir une formule d'abonnement si je n'en ai pas **afin d'** activer les inscriptions aux cours. (Excel 8.2)

Critères d'acceptation :
- [x] `POST /api/v1/client/family/subscription` si `Family.subscriptionPlanId` est `null` ; quota initial = `sessionsPerWeek * 4`.
- [x] 409 si une formule existe déjà (message « contactez le secrétariat ») ; pas de PATCH client.
- [x] Admin : `PATCH /api/v1/admin/families/:id/subscription` change le plan et réinitialise le quota.
- [x] `GET /api/v1/public/plans` : formules actives (vitrine + compte).
- [x] `ClientAccountPage` : formule + quota ; CTA « Choisir une formule » seulement si aucune.

---

## EPIC 7 — Événements (Sprint 5)

### US-7.1 — Vitrine publique `S`
**En tant que** visiteur, **je veux** voir les stages à venir sur la vitrine **afin de** découvrir l'activité du centre.

Critères d'acceptation :
- [x] `GET /api/v1/events` public (sans auth) ; vitrine responsive conforme au design system.
- [x] Footer vitrine : adresse, téléphone, email depuis `VITE_CLUB_ADDRESS` / `VITE_CLUB_PHONE` / `VITE_CLUB_EMAIL` (Excel 1.1).
- [x] Newsletter : `POST /api/v1/public/newsletter` (email Zod, consentement horodaté, confirmation mailer, rate-limit) — pas d'ESP marketing en v1.
- [x] Formules live : `GET /api/v1/public/plans` (actives) affichées sur `HomePage` avec prix (Excel 1.2).
- [x] Cours à venir : `GET /api/v1/public/courses` (titre, horaires, type d'espace, places restantes — pas d'identité d'élève) sur `HomePage` (Excel 1.2).

### US-7.2 — Réserver un événement `M`
**En tant que** client, **je veux** inscrire un cavalier à un stage ou une compétition **afin de** participer aux activités.

Critères d'acceptation :
- [x] Capacité respectée ; statuts en attente / confirmée / annulée.
- [x] Notification `registration_confirmed` à la confirmation.
- [x] Inscription refusée si le certificat médical ou la licence n'est pas `approved` **ou si la date de validité est échue** (Excel 7.2).
- [x] Si `priceCents > 0`, facture **envoyée** (1 ligne cavalier + titre) ; pas de facture si prix 0 ; idempotente via `InvoiceItem.eventRegistrationId` unique (Excel 12.1).
- [x] Monture affectée (auto à la confirmation ou bouton admin) ; stage compté dans la charge de sa semaine, plus compté après annulation (ADR 010) ; override admin ; uniquement chevaux `fit` sous le max (Excel 11.2).

### US-7.3 — Gérer les événements `M`
**En tant qu'** admin, **je veux** créer et gérer les événements **afin d'** animer le centre. (CRUD, types stage/compétition interne/externe.)

Critères d'acceptation :
- [x] Bouton « Attribuer les chevaux » sur `AdminEventsPage` (secondaire) ; inscriptions avec monture affichée.

---

## EPIC 8 — Messagerie, incidents, bénévolat, notifications (Sprint 5)

### US-8.1 — Messagerie `S`
**En tant qu'** utilisateur connecté, **je veux** échanger des messages avec mes contacts autorisés **afin de** communiquer sans quitter l'application.

Critères d'acceptation :
- [x] Contacts filtrés par rôle (un client écrit aux moniteurs/admin, pas aux autres clients).
- [x] Conversations multi-participants ; marquage lu par participant (`lastReadAt`).
- [x] Rafraîchissement par polling TanStack Query (`refetchInterval`) — WebSocket noté en perspective.

### US-8.2 — Incidents `S`
**En tant que** moniteur, **je veux** déclarer un incident (gravité faible → critique) **afin de** tracer les événements de sécurité. Admin : consultation, résolution.

Critères d'acceptation :
- [x] Déclaration moniteur sécurisée avec gravité, horodatage et rattachements optionnels (cours, cheval, cavalier).
- [x] File admin filtrable des incidents ouverts avec résolution horodatée.
- [x] Les incidents critiques ouverts sont mis en évidence sur le dashboard admin.

### US-8.3 — Bénévolat `C`
**En tant que** client, **je veux** m'inscrire aux missions de bénévolat **afin de** participer à la vie du club. (Places limitées, CRUD admin.)

Critères d'acceptation :
- [x] CRUD admin des missions avec titre, créneau et nombre de places.
- [x] Inscription client bornée aux places disponibles, unique par utilisateur et transactionnelle.

### US-8.4 — Notifications & préférences `M`
**En tant qu'** utilisateur, **je veux** recevoir des notifications in-app et email selon mes préférences **afin de** rester informé sans être noyé.

Critères d'acceptation :
- [x] 8 types de notification (templates SendGrid + in-app) ; préférence par type et par canal.
- [x] Une préférence désactivée bloque effectivement l'envoi sur ce canal.

---

## EPIC 9 — Administration & pilotage (Sprints 4-5)

### US-9.1 — Dashboard KPIs `M`
**En tant qu'** admin, **je veux** un dashboard (occupation des cours, CA, charge des chevaux) avec alertes **afin de** piloter le centre. (« L'or est rare » : or **uniquement** sur le sceau vitrine, pas sur les KPI admin — `docs/design-system.md`.)

### US-9.2 — Gestion des membres `M`
**En tant qu'** admin, **je veux** gérer les membres (rôles, ban/déban, validation des documents) **afin de** contrôler l'accès au service.

Critères d'acceptation :
- [x] Ban : connexion refusée + sessions actives révoquées immédiatement.
- [x] Validation des documents cavalier avec motif en cas de refus.
- [x] Création d'un compte membre : `POST /admin/members` avec `role: instructor | client` (client → famille vide, quota 0) ; formulaire sur `AdminMembersPage` (Excel 7.1).
- [x] Édition fiche : `PATCH /admin/members/:id` (prénom, nom, téléphone — pas le rôle).
- [x] Changement de formule famille depuis l'annuaire (`PATCH /admin/families/:id/subscription`).

### US-9.4 — Inscription forcée (admin) `S`
**En tant qu'** admin, **je veux** inscrire un cavalier malgré des documents incomplets ou un quota épuisé **afin de** traiter les cas exceptionnels. (Excel 10.4)

Critères d'acceptation :
- [x] `force: true` réservé au rôle admin (cours et événements) ; un client qui envoie `force` reste bloqué.
- [x] Le bypass couvre le contrôle documents (Excel 7.2, y compris expiration) et le quota de séances.

---

## EPIC 10 — v1.1 : prêt pour le club pilote (Sprint 8)

### US-10.1 — Charge hebdomadaire fiable `M` ✅
**En tant que** moniteur, **je veux** que la charge d'un cheval corresponde aux séances réellement prévues sur la semaine **afin que** l'attribution automatique fonctionne encore au bout de plusieurs semaines.

Critères d'acceptation :
- [x] Charge **dérivée** des affectations (cours non annulés hors cavaliers excusés, stages non annulés), plus stockée ; colonne `horses.weeklyLoadHours` supprimée (ADR 010).
- [x] Semaine ISO du lundi 00:00 au lundi suivant, **heure de Paris**, changements d'heure gérés (`lib/weeks.js`).
- [x] Attribution, override et audit : charge de la **semaine de la séance** ; fiches, alertes et dashboard : semaine en cours.
- [x] La charge d'une semaine passée ne bloque plus un cheval ; une séance annulée ou un cavalier excusé ne comptent plus.
- [x] Contrat d'API inchangé (`weeklyLoadHours` toujours exposé) ; tests unitaires (semaines, agrégation) et d'intégration.

### US-10.2 — Tâches automatiques `M`
**En tant qu'** admin, **je veux** que les relances et échéances se déclenchent seules **afin de** ne rien oublier sans y passer du temps.

Critères d'acceptation :
- [ ] Ordonnanceur `apps/api/src/jobs/` avec verrou Redis (`SET NX PX`) : une seule exécution même avec plusieurs instances.
- [ ] Facture `sent` dont l'échéance est passée → `overdue` automatiquement ; relance à J+7 (notification `invoice_reminder`).
- [ ] Alerte à la famille et à l'admin à J−30 et J−7 avant l'expiration du certificat médical ou de la licence.
- [ ] Journal d'exécution (pino) et test d'intégration « exécutée une seule fois sous verrou ».

### US-10.3 — Rattrapages `M`
**En tant que** parent, **je veux** récupérer une séance excusée à temps **afin de** ne pas payer une séance manquée.

Critères d'acceptation :
- [ ] Modèle `SessionCredit` (famille, origine : absence excusée ou annulation par le club, `expiresAt`).
- [ ] Absence excusée avant le délai limite (paramétrable, 24 h par défaut) → 1 crédit ; séance annulée par le club → 1 crédit par inscrit.
- [ ] Le parent choisit un créneau compatible avec le niveau du cavalier ; le crédit expiré n'est plus utilisable.
- [ ] Parcours E2E « absence excusée → crédit → rattrapage ».

### US-10.4 — Liste d'attente `S`
**En tant que** parent, **je veux** m'inscrire en liste d'attente sur un cours ou un stage complet **afin d'** obtenir une place qui se libère.

Critères d'acceptation :
- [ ] Modèle `CourseWaitlist` (et équivalent stage), ordre d'arrivée.
- [ ] Place libérée → notification `waitlist_spot_available` et fenêtre de confirmation de 12 h, puis passage au suivant.
- [ ] Promotion automatique optionnelle (réglage du club).

### US-10.5 — Cartes de séances `M`
**En tant qu'** admin, **je veux** vendre des cartes (ex. 10 séances) en plus des abonnements **afin de** proposer les formules habituelles des clubs.

Critères d'acceptation :
- [ ] `SubscriptionPlan.kind` : `subscription` | `card`, avec `sessionsCount` et durée de validité.
- [ ] Décompte automatique à l'inscription, solde et expiration visibles par le parent sur son tableau de bord.

### US-10.6 — Facture conforme `M`
**En tant qu'** admin, **je veux** des factures avec TVA et mentions légales **afin de** pouvoir les remettre à mes clients et à mon comptable.

Critères d'acceptation :
- [ ] TVA par ligne (`vatRateBps`), totaux HT / TVA / TTC en centimes ; taux par formule (à valider avec l'expert-comptable du club pilote).
- [ ] Mentions : SIRET, TVA intracommunautaire, pénalités de retard, indemnité forfaitaire de recouvrement.
- [ ] Export CSV du journal des ventes.

### US-10.7 — Import des données du club `S`
**En tant qu'** admin, **je veux** importer mes familles, cavaliers et chevaux depuis un fichier CSV **afin de** démarrer sans tout ressaisir.

Critères d'acceptation :
- [ ] Validation Zod ligne par ligne, rapport d'erreurs téléchargeable, import tout ou rien.
- [ ] Checklist de démarrage sur le dashboard admin (formules, espaces, chevaux, moniteurs, premier cours).

---

## EPIC 11 — v1.2 : différenciation (Sprint 9)

| US | Priorité | Résumé |
|---|---|---|
| US-11.1 — PWA et notifications push | `M` | Installable sur mobile (`vite-plugin-pwa`, stratégie `injectManifest`), Web Push VAPID, canal `push` dans les préférences, planning du jour et feuille d'appel consultables hors ligne |
| US-11.2 — Suivi pédagogique Galops | `M` | Référentiel des compétences par Galop, validation par le moniteur depuis l'appel, carnet de progression et commentaire de séance pour les parents |
| US-11.3 — « Cheval du jour » | `S` | Le cavalier voit sa monture (fiche, photo) avant la séance, notification à l'attribution |
| US-11.4 — Bien-être de la cavalerie | `S` | Rappels de soins périodiques (vaccins, maréchal, vermifuge, dentiste), charge sur 4 semaines, jours de repos |
| US-11.5 — Relance de rétention | `S` | Email automatique après N semaines sans venue, liste des familles à risque sur le dashboard |
| US-11.6 — Messagerie temps réel et annonces | `C` | SSE + pub/sub Redis à la place du polling, annonces du club à tous ou par groupe de cours |

---

## EPIC 12 — v1.3 : prêt pour le SaaS commercial (Sprint 10)

| US | Priorité | Résumé |
|---|---|---|
| US-12.1 — Multi-club | `M` | Modèle `Club`, `clubId` sur les agrégats, filtrage centralisé (extension Prisma + `AsyncLocalStorage`), sous-domaine par club, configuration en base |
| US-12.2 — Stripe Connect et prélèvement SEPA | `M` | Chaque club encaisse sur son compte ; abonnements `sepa_debit`, portail client, webhooks `invoice.paid` / `invoice.payment_failed` |
| US-12.3 — Facture électronique | `M` | Factur-X (PDF/A-3 + XML CII), puis plateforme agréée ; émission obligatoire au 1er septembre 2027 pour les clubs assujettis à la TVA |
| US-12.4 — Pont FFE | `S` | Import / export CSV des licenciés, rapprochement par `licenseNumber` ; démarche d'agrément FFE en parallèle |
| US-12.5 — Inscription d'un club en autonomie | `S` | Essai 30 jours, abonnement à la plateforme (gratuit ≤ 30 cavaliers, 39 € ≤ 150, 69 € au-delà), sans commission sur le CA |
| US-12.6 — Assistant IA pour les parents | `C` | Réponses sur places, soldes et règles du club ; aucune donnée de santé transmise |

---

## Won't (hors périmètre v1, consigné pour l'oral)

| Sujet | Raison |
|---|---|
| Paiement Stripe (Checkout) | Livré (ADR 008) — clés test autorisées jusqu’au go-live ; abonnements Stripe / SEPA planifiés en v1.3 (US-12.2), remboursements auto hors roadmap |
| WebSocket temps réel | Polling TanStack Query suffisant à cette échelle ; SSE planifié en v1.2 (US-11.6) |
| PWA / mode hors-ligne (Excel 4.7) | Cible CDA = web responsive ; planifié en v1.2 (US-11.1) |
| Stats prédictives / ML (Excel 5.1) | Dashboard KPIs = analyse (occupation, charge, CA), pas de prédiction |
| Application mobile native | Cible web responsive mobile-first |
| Multi-centres (multi-tenant) | Un seul centre en v1 ; planifié en v1.3 (US-12.1) |
| Groupes de plus de 2 dans l'UI messagerie v1 | Le modèle supporte les groupes ; l'UI v1 reste 1-à-1 |

## Fiabilisation — contrats saisonniers (12 octobre 2026)

Les cases historiques précédentes décrivent la livraison initiale. Elles ne prouvent pas l'alignement avec les règles métier clarifiées lors de la fiabilisation. Le modèle mensuel par famille doit être remplacé.

### US-F.1 — Configurer une saison et ses tarifs individuels

**En tant qu'** administrateur, **je veux** définir la saison de septembre à juin, les trois trimestres, les vacances et les tarifs par cavalier **afin de** préparer des contrats sans inventer les droits ni les prix.

Critères d'acceptation :

- [x] Zone scolaire configurable, avec B proposée pour Marseille.
- [x] Dates civiles réelles, trois trimestres continus, fermetures ordonnées dans la saison.
- [x] Prix total et nombre de séances explicites par formule et période annuelle ou trimestrielle.
- [x] Modifications atomiques des brouillons ; aucune écriture client autorisée.
- [x] Publication après confirmation ; tarifs et calendrier figés ; brouillons exclus du catalogue public.
- [x] Deux publications concurrentes couvrant les mêmes dates ne réussissent pas toutes les deux.
- [x] Saisie et persistance vérifiées dans le navigateur desktop et mobile ; tests API isolés.
- [x] Dates de paiement en trois ou dix fois configurables, sans renouvellement de droits ni modification des dates d'engagement ; aides de saisie et cas de calendrier vérifiés.
- [x] Reprise de configuration, retrait du catalogue public et republication avant l'ajout du modèle de contrats.
- [x] Repassage en brouillon uniquement tant qu'aucun contrat ne dépend de la saison ; verrou commun avec la souscription et test API.

### US-F.3 — Préserver la cohérence du planning lors des modifications

**En tant qu'** administrateur, **je veux** modifier un cours sans invalider ses inscriptions **afin de** garder un planning réalisable et des droits cohérents.

Critères d'acceptation :

- [x] Dates et niveaux validés après fusion avec l'état verrouillé du cours.
- [x] Capacité jamais inférieure au nombre d'inscriptions actives, y compris avec une inscription concurrente.
- [x] Plage de niveaux compatible avec les inscrits ; aucun retour en brouillon d'un cours réservé.
- [x] Déplacement dans les limites des engagements déjà débités, sans transfert de séances entre saisons.
- [x] Chevauchements entre cours interdits par cavalier, même avec deux inscriptions concurrentes ou un forçage admin ; séances adjacentes autorisées.
- [x] Dossier du cavalier relu sous verrou avant réservation ; créneaux conflictuels exclus des propositions.
- [x] Famille avertie une seule fois par déplacement, même pour plusieurs enfants.
- [ ] Gestion atomique d'un déplacement avec chevaux attribués ; en attendant, annulation puis recréation pour préserver droits et charge.
- [x] Conflits cours/stages pour les cavaliers et chevaux, réservations et affectations concurrentes protégées ; audit des doubles affectations existantes (ADR 025).
- [x] Occupation du moniteur et de l'espace protégée en concurrence pour les cours, séries atomiques et capacité du lieu contrôlée (ADR 026).
- [x] Modification d'espace compatible avec les cours actifs et conservation des espaces référencés par l'historique.
- [x] Ressources structurées de moniteur/espace pour les nouveaux stages, disponibilité entre cours/stages, horaires communs aux chevaux et protection de la capacité du lieu (ADR 049 ; 657 tests API et recette globale 62/62 desktop/mobile).
- [x] Refuser nouvelles inscriptions et attributions sur les anciens événements incomplets, conserver leur annulation et permettre une réparation explicite ; seeds organisés et facturés avec garde-fous locaux (ADR 050 ; 675 tests API, 190 unités frontend, recette finale 64/64 desktop/mobile et 16/16 sur seed).
- [ ] Régulariser effectivement les anciens événements de l'instance par le club, sans déduire des références depuis un lieu libre.
- [x] Refuser les nouvelles réservations de cours si le moniteur est suspendu, anonymisé ou de rôle incompatible, avant tout débit et même en forçage ; retirer la proposition et préserver l'absence des inscrits existants (ADR 051 ; 78 tests ciblés, relance globale 681 tests API/54 fichiers réussie).
- [x] Signalement dérivé et paginé des responsables inéligibles pour les cours/stages programmés, deux totaux simultanés, remplacement explicite protégé par les contrôles de ressources et conservation de l'historique commencé ; suspension/réactivation des moniteurs dans l'annuaire (ADR 052 ; 697 API, 190 unités frontend, build et recette finale 66/66 desktop/mobile ; captures inspectées et formulaire mobile corrigé).
- [x] Correction du niveau enregistrée avec participations incompatibles signalées au club, sans annulation, retrait de monture ni restitution automatique ; plage du cours et minimum du cheval explicités, audit d'attribution cohérent, données actuelles après anonymisation (ADR 053 ; preuves locales détaillées dans le cahier de tests).
- [ ] Autres changements de profil après inscription ou programmation : documents et contraintes d'attribution au-delà du niveau, suivi opérationnel. L'éligibilité du moniteur est relue avant une nouvelle opération de stage (ADR 050), avant réservation de cours sous verrou (ADR 051), et les séances déjà programmées sont signalées au tableau de bord (ADR 052). Le niveau est traité par l'ADR 053. Les alertes ne prouvent pas leur prise en charge humaine.
- [x] Calcul de charge des chevaux par semaine civile et durée réellement travaillée des stages sur plusieurs jours ; horaires quotidiens saisis, nuits/pauses exclues, plafond de chaque semaine vérifié (ADR 046/047).
- [x] Passage au repos/indisponibilité/blessure : retrait des seules montures futures, intention durable et tentative automatique, sans retirer les inscriptions ni restituer leur débit ; notification au moniteur du cours si manque (ADR 048, API et navigateur ciblé vérifiés).
- [x] Alerte de monture au responsable actif du stage et écran moniteur de ses événements/inscrits, repli administration si responsable absent/inactif (ADR 048/049 ; API et recette globale 62/62 desktop/mobile).
- [x] Séries hebdomadaires conservant l'heure civile Europe/Paris aux changements d'heure ; refus des heures inexistantes/doubles et borne annuelle (ADR 027).
- [x] Génération des nouvelles séries hors fermetures de la saison publiée, bilan explicite et protection des déplacements/publications/reprises du calendrier (ADR 029).
- [ ] Contrôler les séries historiques sans les déplacer automatiquement ; contraindre la création des cours ponctuels au calendrier scolaire.
- [ ] Interface dédiée de modification et validation navigateur de ce parcours API.

Voir [ADR 018](adr/018-coherence-des-cours-et-creneaux-individuels.md) et les résultats datés du cahier de tests.

### US-F.2 — Souscrire par cavalier et facturer la famille

**En tant que** famille, **je veux** choisir une formule annuelle ou trimestrielle pour chaque enfant et recevoir une facture groupée **afin de** gérer leurs inscriptions et les réductions applicables.

Critères d'acceptation :

- [x] Un contrat et un solde de séances distincts par cavalier, sans transfert de droits entre enfants ; débit atomique et clé étrangère composée.
- [x] Instantané du prix, de la réduction, de la période d'engagement et des droits lors de la souscription.
- [x] Engagement annuel inchangé quel que soit le paiement choisi en dix ou trois fois.
- [x] Engagement trimestriel rattaché à l'un des trois trimestres configurés.
- [x] Contrats distincts, devis serveur et création atomique d'une facture groupée ; somme exacte des échéances, confirmation concurrente protégée.
- [x] Souscription client et consultation admin vérifiées dans Chrome sur mobile et desktop, puis après rechargement.
- [x] Facture de forfait groupée avec paiements par échéance, total exact et transitions idempotentes ; interface et tests locaux isolés. Voir ADR 016.
- [x] Retrait des anciennes opérations de souscription et facturation mensuelles et de leurs interfaces ; réponses 410 authentifiées, sans conversion arbitraire des prix historiques. Voir ADR 017.
- [x] Remplacement des seeds généraux par une saison zone B, des contrats individuels, factures familiales et débits traçables, vérifiés sur PostgreSQL isolé.
- [x] Adaptation et réexécution locale des seize anciens E2E sur fixtures saisonnières dans la stack isolée ; numéro de facture lu à l'écran.
- [x] Réservation et absence reliées au contrat débité ; restitution unique dans la même saison.
- [x] Absence de réservation pendant une fermeture et de rattrapage après la fin de saison ; jour civil de Marseille et fin du cours vérifiés.
- [ ] Interfaces client et admin, graines de démonstration, tests et documents CDA alignés avec ce modèle.

Voir [ADR 013](adr/013-calendrier-et-tarifs-saisonniers.md), [ADR 014](adr/014-engagements-par-cavalier-et-facture-familiale.md), [ADR 015](adr/015-debits-individuels-et-limites-scolaires.md), [ADR 016](adr/016-paiements-par-echeance.md), [ADR 017](adr/017-retrait-du-modele-mensuel.md), [ADR 021](adr/021-jeux-de-demonstration-saisonniers.md) et les preuves datées dans le cahier de tests. Les débits individuels, paiements partiels et seeds saisonniers sont vérifiés localement ; les intégrations distantes et garanties d'exploitation restent ouvertes.

### US-F.4 — Récupérer un compte sans conserver de sessions antérieures

**En tant qu'** utilisateur, **je veux** qu'une réinitialisation du mot de passe invalide les anciennes sessions et les autres liens déjà demandés **afin de** reprendre le contrôle du compte.

- [x] Consommation conditionnelle du lien, changement du hash et révocation dans une transaction unique.
- [x] Un seul succès pour deux resets simultanés ; les autres liens sont invalidés.
- [x] Version de session en base comparée au JWT à chaque requête protégée.
- [x] Rotation, émission et révocation sérialisées sur l'utilisateur ; hash vérifié relu avant émission.
- [x] Nouvelle connexion possible après levée de suspension, anciennes sessions toujours invalidées.
- [x] Tests API de concurrence et de révocation globale après disparition des entrées Redis.
- [ ] Livraison distante des e-mails et comportement de récupération complet dans le navigateur.
- [ ] Garanties durables de révocation ciblée d'une famille en cas de perte de Redis.

Voir [ADR 019](adr/019-reinitialisation-atomique-et-revocation-durable.md) et le cahier de tests.

### US-F.5 — Réserver une place bénévole fiable

**En tant que** famille, **je veux** connaître mon inscription et pouvoir libérer ma place avant la mission **afin de** participer sans doublon ni dépassement de capacité.

- [x] Verrou commun à l'inscription, à la modification, à la suppression et à la désinscription.
- [x] Dernière place et doublons protégés en concurrence ; capacité jamais inférieure aux inscrits.
- [x] Dates validées après fusion du PATCH ; fin facultative effaçable explicitement.
- [x] Inscription personnelle consultable sans identité des autres bénévoles.
- [x] Désinscription du compte authentifié avant le début, idempotente et libératrice.
- [x] Erreurs de chargement avec réessai ; suppression refusée expliquée dans le dialogue.
- [ ] Annulation de mission et notifications lors d'un changement de créneau.
- [ ] Pagination et éventuelle liste nominative administrative à cadrer.

Voir [ADR 020](adr/020-capacite-et-parcours-benevolat.md) et les preuves datées du cahier de tests.

### US-F.6 — Inscrire et annuler un stage sans perdre la cohérence financière

- [x] Inscription et facture atomiques ; contrôle du tarif affiché.
- [x] Annulation avant début, famille propriétaire, libération unique de la place et du cheval.
- [x] Facture impayée annulée ; paiement conservé avec signalement de remboursement manuel.
- [x] Paiement Stripe tardif enregistré sans réactivation de l'inscription.
- [x] Intention Checkout durable avant création distante, paramètres figés, association récupérable par webhook vérifié, reprise bornée et blocage après changement de clé ; liste paginée et vérification explicite d'une session par le club, sans déclencher de paiement (ADR 055 ; preuves locales dans le cahier de tests).
- [x] Inscriptions familiales persistantes et confirmation de l'annulation dans l'interface.
- [x] PATCH fusionné, capacité et modification des dates/tarifs protégées ; historique non supprimable.
- [x] Registre du remboursement manuel intégral réalisé et réinscription après régularisation (ADR 024).
- [x] Export des encaissements ponctuels, échéances réglées et remboursements consignés à leur propre date de Marseille, sans double total du forfait, sans identité familiale ni troncature silencieuse ; formulaire, contrôles d'accès et recette locale (ADR 054).
- [ ] Rapprochement des opérations distantes/bancaires, journal immuable des transitions financières et rectification des saisies. L'export ADR 054 ne reconstruit pas de mouvements inconnus.
- [x] Auteur authentifié et effets de chaque vérification Stripe administrative réussie journalisés atomiquement avec l'association/règlement ; historique paginé réservé au club et identités anonymisées masquées (ADR 056 ; preuves locales au cahier de tests).
- [ ] Rapprochement automatique des intentions sans webhook, résolution prouvée d'une tentative sans session distante retrouvée et validation Stripe réelle. L'ADR 055 permet une association vérifiée, sans assimiler une absence de preuve à une absence de paiement ; le journal ADR 056 ne couvre pas toutes les transitions financières.
- [ ] Journal complet des transitions et reprise durable des notifications.

Voir [ADR 023](adr/023-cycle-de-vie-des-stages.md). La présence de cases réalisées ne vaut pas validation générale du module.

## Traçabilité

### US-F.7 — Retracer les transitions financières sans réécrire leur histoire

**En tant que** gestionnaire du club, **je veux** consulter les changements financiers avec leur origine et leurs effets **afin de** expliquer une facture, un paiement tardif ou un remboursement sans reconstruire l'histoire à partir de son seul état courant.

État vérifié en recette locale le 10 novembre 2026. [ADR 066](adr/066-journal-financier-par-facture.md) · [Preuves](preuves/2026-11-10-journal-financier/README.md)

- [x] Couvrir l'émission, les règlements complets et par échéance, les annulations de stage facturé, les remboursements et les associations Checkout avec des types distincts.
- [x] Écrire le journal et l'effet financier dans la même transaction. Le refus SQL du journal annule le règlement et empêche sa notification.
- [x] Limiter les instantanés aux statuts, montants, dates et identifiants financiers. Distinguer l'auteur local de la source système ou Stripe.
- [x] Conserver un seul mouvement lors des rejeux concurrents. Les vérifications répétées gardent leur propre historique dans l'ADR 056.
- [x] Réserver la consultation au club et la borner à vingt entrées par page avec un curseur stable.
- [x] Bloquer `UPDATE`, `DELETE` et `TRUNCATE` ordinaires et documenter la limite liée aux privilèges de modification du schéma.
- [x] Vérifier l'émission gratuite, les règlements partiels et finaux, le paiement tardif, le remboursement, la concurrence, le rollback et l'anonymisation.
- [x] Séparer le compte API et le propriétaire dans la configuration de déploiement. [ADR 067](adr/067-separation-roles-postgresql.md)
- [ ] Définir la durée de conservation, la purge contrôlée et les opérations de rectification.

L'export ADR 054 reste la lecture des encaissements, échéances et remboursements enregistrés. Le journal décrit les opérations effectuées après sa mise en service. Les opérations historiques inconnues et le rapprochement bancaire restent en dehors de cette preuve.

### US-F.8 — Reprendre les avis financiers après une panne

- [x] Enregistrer l’avis dans l’application et la demande d’e-mail avec l’émission, le règlement ou la relance.
- [x] Réessayer la transmission en arrière-plan et relire les préférences et l’état de la facture avant envoi.
- [x] Effacer les demandes lors de l’anonymisation et purger les demandes trop anciennes.
- [ ] Exercer l’envoi et le suivi de livraison sur un compte de recette du fournisseur.
- [ ] Étendre la reprise aux autres producteurs, notamment les avis de réservation et la récupération de compte.

[ADR 068](adr/068-avis-financiers-durables.md)

Chaque US référence ses tests dans `docs/cahier-de-tests.md` (ID `T-x.y`) ; les résultats
sont consignés en préprod dans `docs/cahier-de-recette.md` (Phase 6).

## Avancement Phase 6

Cette liste conserve les travaux et observations historiques. Ses contrôles distants du 23/09/2026 ne valident pas la révision actuelle ; les preuves courantes sont celles du cahier de tests. L'ADR 057 corrige la propagation des erreurs de comptage et exerce réellement la restauration locale de données/fichiers synthétiques. Elle ne valide pas encore une reprise applicative distante.

- [x] Empreintes de la paire base/fichiers vérifiées avant rejeu ; extraction privée sans liens/traversée ; tables et migrations contrôlées ; erreurs de comptage et de nettoyage bloquantes ; exercice réel local avec données, schéma et fichiers comparés (ADR 057).
- [x] Deux sauvegardes simultanées sans écrasement, publication par manifeste après contrôles partagés, nettoyage limité à l'essai, rétention après réussite et erreurs du producteur/transfert testées ; deux paires réelles restaurées séparément (ADR 058, preuves locales).
- [x] Maintenance de sauvegarde implémentée : arrêt normal exigé, capture des volumes en lecture seule, refus de propriétaire concurrent, reprise/readiness avant publication et transfert ; 101 tests d'outillage locaux (ADR 060). L'exercice réel et le drain métier ne sont pas déduits de ces mocks.
- [ ] Exercer la maintenance sur une API complète avec requêtes/tâches en vol, vérifier les fichiers référencés restaurés, mesurer l'indisponibilité et exclure les autres écrivains/déploiements pendant cette fenêtre.
- [ ] Exercer la récupération après interruption non interceptable et cadrer le nettoyage des seuls verrous et préparations réellement abandonnés.
- [ ] Exercer copie chiffrée hors site, restauration sur serveur neuf, redémarrage de l'application compatible, bascule et retour arrière ; définir puis mesurer RPO/RTO.

- [x] Socle Playwright Chromium ajouté (`playwright.config.js`, `playwright/e2e/`, 4 parcours métier critiques E2E-1–4 + extension fumée/modules E2E-5–13).
- [x] Workflow CI enrichi avec build web + job E2E dédié (artefact `playwright-report`).
- [x] Reset rate limits E2E (`playwright/clear-rate-limits.mjs`) pour éviter les faux négatifs post-intégration.
- [x] Graine de recette maintenue (`apps/api/prisma/seed-recette.js`) et cahier de recette structuré.
- [x] Squelettes préprod/prod finalisés (`docker-compose.preprod.yml`, `docker-compose.prod.yml`, Nginx).
- [x] Déploiement préproduction automatisé (`develop`).
- [x] Déploiement production avec approbation manuelle (`main`).
- [x] T-A.1 (navigation clavier, focus visible) exécuté et consigné dans `docs/cahier-de-recette.md` (2026-08-19 : revue code + spot-check clavier login → dashboard → déconnexion).
- [x] T-A.2 critère « jamais couleur seule » / labels / badges textuels : revue code + arbre d'accessibilité Chrome consignés (même journal).
- [x] Revue a11y prod (arbre d’accessibilité : skip-link, `nav` nommé, labels newsletter) + critères T-A.2 ; contrastes jetons design system ; écart mineur tiroir mobile documenté (NVDA natif optionnel pour oral).
- [x] Reverse proxy SSL / HSTS validés en situation réelle (`Strict-Transport-Security` sur préprod et prod, 2026-09-23).
