# Cahier de recette — Equime

## Séance d’acceptation avec les utilisateurs

Faire jouer les parcours ci-dessous à une personne représentant le secrétariat, une famille et un moniteur sur une instance de recette identifiée. Pour un projet de formation, des participants peuvent tenir ces rôles avec des comptes fictifs. Indiquer leur rôle réel dans le compte rendu. Le candidat prépare les données, observe les actions et consigne les écarts. Les résultats automatisés restent disponibles dans le cahier de tests. [REAC CDA, compétence 9, page imprimée 35](https://www.francecompetences.fr/wp-json/api/v1/activity/export/24449/472502)

Depuis la racine du dépôt, avec Docker Desktop démarré et les dépendances du projet installées, lancer `rtk proxy npm run recette:locale`. Ouvrir l’adresse affichée après « Recette manuelle prête ». Le site est accessible sur cet ordinateur. Les comptes fictifs du seed couvrent le secrétariat, le moniteur et deux familles. Garder le terminal ouvert pendant la séance. Appuyer sur Entrée à la fin pour arrêter les services et nettoyer la base de recette. Cette commande réinitialise la base de test dédiée. Lancer les autres suites isolées avant ou après la séance. [Jeu de démonstration](contrats/jeux-demo.md)

Avant la séance, noter la révision, l’environnement, la date et les appareils. Le jeu local prépare les comptes, la saison « Recette devis », les cours et le stage nommés ci-dessous. Le règlement du stage d’Alex est simulé. Utiliser les comptes et références fictifs du jeu pour chaque exercice.

### Comptes et accès pendant la séance

- Secrétariat, Sophie — `admin@equime.local`.
- Familles — `lina@equime.local` pour Emma et Lucas, `alex@equime.local` pour Chloé.
- Moniteurs — `coach@equime.local` pour Julien, `remplacement@equime.local` pour Camille Relais.

Le mot de passe de démonstration commun figure en tête de [`seed.js`](../apps/api/prisma/seed.js). Pour le devis, ouvrir deux profils de navigateur distincts sur la même adresse locale, l’un pour Lina et l’autre pour Sophie. La famille garde ainsi son devis affiché pendant que le secrétariat modifie le tarif. Pour les autres étapes, les participants peuvent changer de compte dans ces profils.

### Parcours à jouer

1. **Souscription familiale.** Dans **Mon compte**, Lina choisit « Recette devis » et la formule Découverte pour Emma en dix fois et Lucas en trois fois. Le récapitulatif initial affiche 1 080 €. Sophie ouvre **Facturation**, choisit la même saison dans « Saison à configurer », puis utilise « Reprendre la configuration ». Elle saisit `65000` centimes pour l’engagement annuel Découverte, conserve `32` séances, enregistre le tarif, coche la vérification du calendrier et republie la saison. Lina confirme l’ancien devis, constate le refus, recalcule avec les mêmes choix et confirme. Vérifier deux engagements distincts, une seule facture de 1 170 € et la somme des échéances égale au total.
2. **Réservation et absence.** Sur « Recette absence et place libérée », la seule place est occupée par Emma, avec une séance déjà débitée et Étoile de recette attribuée. Dans **Mon compte**, noter les soldes d’Emma et Lucas pour la saison principale. Dans **Réservations**, signaler l’absence d’Emma avec le compte Lina avant le début. Vérifier que son solde augmente d’une séance, que celui de Lucas garde la même valeur et que l’attribution d’Étoile disparaît. Avec le compte Alex, actualiser les réservations et prendre la place pour Chloé.
3. **Stage payant.** Dans « Recette annulation du stage », Lina annule l’inscription impayée d’Emma et Alex annule l’inscription de Chloé réglée en simulation. Jouer les deux annulations avant le début. Vérifier que la facture d’Emma est annulée et que le règlement de Chloé reste visible. Le secrétariat consigne ensuite un remboursement fictif du dossier de Chloé avec une référence de recette.
4. **Présences et changement de moniteur.** Julien ouvre sa liste d’appel. Le secrétariat suspend son compte dans l’annuaire, puis choisit Camille Relais comme responsable de « Recette appel et incident » dans le suivi des encadrements. Réactiver Julien pour vérifier, après reconnexion, que le cours a disparu de sa liste. Camille retrouve Emma et saisit la présence. Vérifier que le solde d’Emma ne change pas pendant le remplacement et l’appel.
5. **Incident.** Dans le compte de Camille après le remplacement, choisir « Recette appel et incident », Emma et Étoile de recette par leur nom. Enregistrer un incident fictif en indiquant son heure à Marseille. Le secrétariat le retrouve avec le filtre de gravité, confirme sa résolution, recharge la page et le retrouve avec le filtre « Résolu ». Vérifier les rattachements, l’heure de survenue et la date de résolution.
6. **Navigation mobile et formulaires au clavier.** À une largeur de 320 px, ouvrir le menu, parcourir ses liens avec Tab et Maj+Tab, fermer avec Échap et vérifier où revient le focus. Dans un profil déconnecté, ouvrir **Créer un compte** et envoyer le formulaire vide. Vérifier que le focus revient au prénom, que l’erreur reste lisible et que Tab passe au nom. Noter le navigateur et, si utilisé, le lecteur d’écran et ce qu’il annonce.

### Compte rendu à renseigner pendant la séance

Copier cette fiche pour chaque séance. Pour un parcours joué, remplacer « non joué » par « accepté » ou « à corriger » et consigner ce que la personne a effectivement observé. Les preuves doivent rester sur le jeu fictif.

```text
Révision / date / adresse locale
Navigateurs, appareils et largeur mobile
Participants et rôles exercés

1. Devis familial               | non joué | observation et preuve
2. Absence et place libérée      | non joué | observation et preuve
3. Annulation du stage           | non joué | observation et preuve
4. Remplacement et appel         | non joué | observation et preuve
5. Déclaration et résolution     | non joué | observation et preuve
6. Menu et formulaire au clavier | non joué | observation et preuve

Écarts, conséquences métier, responsables du suivi et retests
Décision des participants et réserves encore ouvertes
```

> Support Phase 6 pour la préproduction. Dérivé de `docs/cahier-de-tests.md` (
> **4 parcours métier critiques (E2E-1–4) + extension fumée/modules (E2E-5–13)**
> + contrôles transverses T-S.x / T-A.x). Les exécutions sont consignées ici avant
> ouverture de la production.

## 1. Préparation de l'environnement

### État des preuves au 15 octobre 2026

Les commandes, coches et journaux historiques ci-dessous ne constituent pas une nouvelle recette de production. Les validations du lot ADR 050 utilisent exclusivement l'environnement local isolé : **675 tests API**, puis **34 tests Phase 5** après stabilisation d'une date de fixture, **190 tests frontend**, **64/64 tests navigateur desktop/mobile en 5,5 minutes** et **16/16 parcours sur seed en 49,0 secondes**. Paiement simulé uniquement ; dix compteurs de tables sont vides après nettoyage. Voir `docs/cahier-de-tests.md` et ADR 050 pour la chronologie et les limites.

### Recette complémentaire à effectuer : stage à organiser

Procédure manuelle proposée, non déclarée exécutée humainement. Employer seulement un environnement de démonstration et un ancien événement incomplet existant ; ne pas créer de données incohérentes en production pour ce contrôle.

1. Côté famille, choisir un cavalier éligible : le stage incomplet indique une organisation en attente et ne permet pas de s'inscrire. Aucune facture ne doit apparaître.
2. Côté club, compléter le responsable, l'espace et les plages quotidiennes communes aux chevaux. Vérifier qu'un conflit avec un cours ou un autre stage est refusé sans perdre la saisie, puis enregistrer un créneau disponible.
3. Revenir côté famille et utiliser **Actualiser les disponibilités** : l'inscription devient possible si une place reste disponible. Confirmer puis recharger : une seule inscription et une seule facture doivent subsister pour un stage payant.
4. Vérifier l'annulation d'une inscription existante : facture impayée annulée ; paiement déjà reçu conservé pour remboursement manuel. Une organisation devenue incomplète ne doit pas empêcher cette annulation.

Le scénario automatisé `playwright/isolated/event-readiness.spec.js` couvre le blocage, la réparation, l'actualisation et l'inscription persistée sur ordinateur et mobile. Les conflits et les annulations disposent de scénarios complémentaires ; cette couverture ne remplace pas la recette humaine ni un contrôle d'accessibilité complet.

### Recette complémentaire à effectuer : horaires du club

Sur un appareil réglé sur un autre fuseau, créer un cours à 10 h et un stage débutant à 9 h, en heure de Marseille. Vérifier les horaires dans la réponse de l’API et rouvrir le stage après rechargement. Modifier seulement son titre et vérifier que le début et la fin conservent les mêmes instants. Tester ensuite une heure inexistante et une heure répétée lors des changements d’heure. Les formulaires de programmation demandent un autre créneau. Le formulaire de déclaration d’incident permet de choisir le passage de l’heure répétée.

Vérifier aussi que le cours de 10 h reste à 10 h dans la grille, le sélecteur du moniteur et les réservations de la famille. Comparer l’horaire du stage dans les espaces administration et famille. Dans la grille, passer à la semaine précédente puis revenir pour vérifier que les séances aux bornes de semaine restent rattachées au bon jour de Marseille.

### Recette complémentaire à effectuer : moniteur suspendu

Procédure proposée pour des comptes fictifs en environnement isolé, non déclarée exécutée humainement. Préparer deux cours futurs du moniteur : le premier sans inscription, le second déjà réservé par un cavalier disposant d'un engagement valide.

1. Suspendre le moniteur via l'administration, puis actualiser les cours réservables côté famille : le premier cours ne doit plus être proposé. Un POST direct de réservation doit être refusé sans débit, même avec le forçage administrateur.
2. Vérifier que l'inscription au second cours et son débit sont conservés. Avant le début, signaler une absence : la séance est restituée une fois, place et cheval libérés. La réinscription reste refusée tant que le moniteur est suspendu.
3. Remplacer explicitement le moniteur du premier cours par un responsable actif sur un créneau disponible. Actualiser les propositions puis réserver : une seule séance est débitée.

Les six régressions de `bookingLifecycle.test.js` couvrent ces invariants et la suspension concurrente avec observation d'un verrou PostgreSQL. L'alerte proactive du club sur les cours déjà programmés reste ouverte ; cette recette ne doit pas être interprétée comme sa validation. Voir ADR 051.

### Extension ADR 052 : traiter les encadrements signalés

L'alerte sur les séances déjà programmées est désormais implémentée au tableau de bord ; la réserve précédente décrit le périmètre historique de l'ADR 051. Procédure de recette humaine proposée, non déclarée exécutée :

1. Dans Adhérents, suspendre un moniteur fictif avec cours et stage futurs. Vérifier le texte de confirmation et la révocation de son accès ; suivre « Vérifier l'encadrement ».
2. Dans la vue d'ensemble, parcourir les catégories Cours et Stages/événements. Retrouver horaires de Marseille et nombre d'inscrits, puis vérifier la page suivante sur un jeu de plus de vingt séances. Une erreur réseau doit afficher une reprise et ne pas être interprétée comme une absence de séances.
3. Choisir un moniteur occupé : vérifier refus et conservation du choix. Choisir ensuite un moniteur libre : le signalement disparaît après succès ; inscriptions, montures et débits restent conservés. Si d'autres éléments d'un ancien événement sont incomplets, utiliser « Ouvrir les événements » pour les régulariser.
4. Vérifier une séance commencée non terminée : elle reste signalée avec consigne d'organiser l'encadrement sur place et sans formulaire de réécriture du responsable historique. Réactiver un moniteur retire le signalement si son encadrement redevient éligible ; une nouvelle connexion est nécessaire.

Le parcours `playwright/isolated/planning-attention.spec.js` contrôle suspension, conflit et remplacement sur ordinateur/mobile ; les cas de pagination, permissions et historique sont couverts par intégration API. La consultation humaine de l'alerte et l'organisation réelle du remplacement ne sont pas attestées par ces tests.

Preuve locale finale du lot ADR 052 : 697 tests API/55 fichiers, 190 unités frontend/24 fichiers, build et recette globale 66/66 desktop/mobile réussis. Les captures du panneau sont inspectées après correction du formulaire mobile ; cela ne transforme pas les étapes de recette humaine proposées en validations effectuées par le club.

### Extension ADR 053 : corriger un niveau sans annuler

Procédure proposée au club, à effectuer sur des données de recette :

1. Réserver réellement un cours à plage de niveau et un stage payant, avec une monture adaptée au niveau initial ; relever inscriptions, quota et facture.
2. Dans le profil familial, abaisser le niveau sous le minimum du cours et du cheval. Enregistrer et recharger : le niveau corrigé doit persister, avec confirmation de conservation des réservations.
3. Passer au compte administrateur. Le tableau de bord doit afficher deux Participations, même si le compteur Cours des responsables vaut zéro. Choisir « Niveau des cavaliers » : les deux motifs du cours et le motif cheval du stage doivent être explicités.
4. Ouvrir le planning et lancer l'audit de compatibilité : les deux motifs du cours doivent rester visibles. Vérifier qu'inscriptions, montures, quota et facture n'ont pas changé.
5. Corriger le niveau vers une valeur compatible et actualiser le suivi : l'alerte disparaît. Une séance commencée reste signalée pour prise en charge sur place, sans annulation automatique.

Cette procédure ne constitue pas une validation humaine déjà effectuée. Les preuves automatisées et leurs limites sont consignées dans [ADR 053](adr/053-niveaux-et-reservations-conservees.md).

### Extension ADR 054 : exporter les mouvements de la période

Procédure proposée, à effectuer sur des données de recette :

1. Prendre un forfait émis avant le mois courant et régler une seule de ses échéances. Consigner dans le mois courant un remboursement de stage payé antérieurement.
2. Dans `/admin/facturation`, ouvrir « Encaissements et remboursements » ; choisir le mois courant de Marseille et télécharger le fichier. Attendre une ligne par échéance réglée et une ligne pour le remboursement ; le forfait impayé et le paiement ancien du stage ne doivent pas être additionnés.
3. Vérifier les colonnes encaissement, remboursement et net signé, puis rapprocher les références des documents sources. Une référence historique absente doit rester vide. Le CSV ne doit pas contenir d'adresse ou d'email familial.
4. Régler les autres échéances puis exporter de nouveau : chacune doit apparaître une fois, sans nouvelle ligne pour le total du forfait. Les factures et réservations ne doivent pas être modifiées par le téléchargement.
5. Vérifier une période inversée, une erreur réseau puis la reprise sans perdre les dates, et les champs sur mobile. Comparer le résultat au relevé bancaire manuellement : cet export ne garantit pas le rapprochement.

Les preuves automatisées et limites figurent dans [ADR 054](adr/054-export-des-mouvements-financiers.md). Cette recette humaine n'est pas déclarée effectuée.

### Extension ADR 055 : vérifier une association Checkout incomplète

Procédure proposée au club pour un environnement Stripe de test configuré ; aucune opération réelle n'est déclarée effectuée :

1. Avec une facture ou une échéance de recette, provoquer dans un environnement isolé une interruption de l'association après création de session. Vérifier que l'intention existe et que le règlement n'est pas considéré payé par sa seule existence.
2. Dans `/admin/facturation`, consulter « Paiements Stripe à vérifier ». Relever facture, cible, montant/devise, date et référence opaque de tentative. Vérifier les pages si plus de vingt lignes sont présentes. Une tentative récente peut encore être en cours.
3. Retrouver la session dans le compte Stripe de test et comparer ses métadonnées de tentative, facture et échéance. En cas d'incertitude ou d'absence de session retrouvée, ne pas créer une nouvelle tentative pour contourner le refus.
4. Saisir la référence `cs_…` dans Equi Me et vérifier : une session payée solde seulement sa cible, une session non payée est seulement associée, une session étrangère est refusée. Répéter la même vérification ne doit pas produire un second règlement ni une seconde confirmation.
5. Provoquer une panne de lecture de la liste et une erreur de reprise : les dernières données et la saisie doivent rester visibles. Vérifier les champs et erreurs sur mobile.
6. Au-delà de la fenêtre de reprise, ou après changement de clé API, vérifier que la création ambiguë est refusée. La reprise d'une session connue doit rester une lecture vérifiée, sans nouveau prélèvement. Contrôler ensuite facture et relevés de test séparément.

Les tests automatisés locaux sont décrits dans [ADR 055](adr/055-tentatives-stripe-durables.md). La signature et le comportement réel Stripe, le rapprochement automatique et le journal complet des reprises restent à prouver.

### Extension ADR 056 : retrouver l'auteur et les effets d'une vérification

Procédure proposée sur données de recette, sans validation humaine ni Stripe réel revendiqué :

1. Faire vérifier une session Stripe de test par un administrateur actif. Dans « Historique des vérifications Stripe », contrôler facture/session, auteur, date de Marseille, association ajoutée ou déjà présente et paiement enregistré ou déjà connu.
2. Répéter la vérification avec un second administrateur : une seconde trace doit identifier ce second auteur, sans second encaissement ni seconde confirmation de paiement. Une session non payée doit rester explicitement non confirmée.
3. Dans un test local contrôlé, refuser l'écriture du journal : association et règlement locaux doivent être annulés ensemble et la tentative rester récupérable. Restaurer la base de recette puis reprendre normalement ; ne jamais provoquer cette panne sur une vraie facturation.
4. Consulter une deuxième page avec plus de vingt traces ; provoquer une panne de lecture puis réessayer. Les résultats déjà chargés doivent rester visibles. Contrôler les textes longs sur mobile.
5. Vérifier qu'un client ou moniteur ne peut pas lire l'historique, que le corps d'une reprise ne peut imposer son auteur et que les noms d'un auteur anonymisé ne réapparaissent pas.

Les anciennes vérifications ne doivent pas être reconstituées artificiellement. La durée de conservation et le journal financier complet restent distincts. Voir [ADR 056](adr/056-journal-des-verifications-stripe.md).

### Stack

```bash
cp .env.preprod.example .env.preprod
docker compose -f docker-compose.preprod.yml --env-file .env.preprod up -d --build
npm run migrate -w apps/api
npm run seed:recette -w apps/api
```

### Comptes de recette (seed `apps/api/prisma/seed-recette.js`)

| Rôle | Email | Mot de passe |
|---|---|---|
| Admin | `admin@recette.equime.local` | `Recette!2026` |
| Moniteur | `moniteur1@recette.equime.local` | `Recette!2026` |
| Client | `client01@recette.equime.local` | `Recette!2026` |

### Données représentatives

- 25 familles (~35 cavaliers), 15 chevaux, 3 espaces
- 6 séries de cours sur 8 semaines (4 semaines passées avec présences)
- Factures sur 3 mois, événements, incidents, bénévolat, conversations
- Jeu **déterministe** (RNG seedé) : deux exécutions du seed produisent les mêmes données

### Automatisation de référence

La suite étendue (E2E-1 à E2E-13) est rejouable en local :

```bash
docker compose up -d postgres redis
npm run e2e:prepare
npm run e2e
```

---

## 2. Parcours fonctionnels (recette manuelle)

**4 parcours métier critiques (E2E-1–4) + extension fumée/modules (E2E-5–13).**

| ID | Parcours | Étapes clés | Résultat attendu | Auto Playwright | Statut |
|---|---|---|---|---|---|
| E2E-1 | Inscription client | `/register` → création compte → déconnexion | Dashboard client puis retour `/login` | `auth.spec.js` | ✅ auto |
| E2E-2 | Client cavaliers + planning | Connexion client → ajout cavalier → réservation cours → planning | Cavalier visible, inscription confirmée, séance au planning | `client-flow.spec.js` | ✅ auto |
| E2E-3 | Moniteur planning + appel | Connexion moniteur → planning → appel séance | Filtre planning, attribution chevaux, sélection séance appel | `instructor-flow.spec.js` | ✅ auto |
| E2E-4 | Paiement facture | Client paie FAC-2026-0002 → admin vérifie statut | Statut « Payée » côté client et admin (simulé si pas de Stripe ; sinon Checkout + webhook) | `billing-flow.spec.js` | ✅ auto |
| E2E-5 | Vitrine | Nav Accueil / Formules / Cours, CTA Connexion | Pages publiques accessibles, lien vers `/login` | `public.spec.js` | ✅ auto |
| E2E-6 | Isolation des rôles | Client ouvre `/admin` ; visiteur ouvre `/app` | Client renvoyé vers `/app` ; visiteur vers `/login` | `guards.spec.js` | ✅ auto |
| E2E-7 | Inscription aux stages | Client → Inscriptions aux stages → inscrire Emma au Stage vacances (seed) | Inscription confirmée | `client-engagement.spec.js` | ✅ auto |
| E2E-8 | Cavalerie admin | Vue d'ensemble → Cavalerie & espaces → 1re fiche cheval | Fiche cheval affichée | `admin-flow.spec.js` | ✅ auto |
| E2E-9 | Fumée client | Navigation Messages / Bénévolat / Compte / Notifications | Chaque écran se charge sans erreur | `client-engagement.spec.js` | ✅ auto |
| E2E-10 | Fumée moniteur | Santé (Carnet de santé) + Incidents | Chaque écran se charge sans erreur | `instructor-smoke.spec.js` | ✅ auto |
| E2E-11 | Fumée admin | Vue d'ensemble → Adhérents | Chaque écran se charge sans erreur | `admin-flow.spec.js` | ✅ auto |
| E2E-12 | Page 404 | Ouvrir une URL inconnue | Écran « Page introuvable » | `public.spec.js` | ✅ auto |
| E2E-13 | Newsletter vitrine | Formulaire newsletter sur l'accueil | Inscription acceptée (email valide) | `public.spec.js` | ✅ auto |

---

## 3. Contrôles transverses (sécurité & accessibilité)

| ID | Contrôle | Procédure | Résultat attendu | Statut |
|---|---|---|---|---|
| T-S.1 | Injection SQL | Recherche avec `' OR 1=1 --` | Aucune fuite, requête paramétrée | ✅ |
| T-S.2 | XSS messagerie | Envoyer `<script>alert(1)</script>` | Texte échappé, pas d'exécution | ✅ |
| T-S.3 | Headers sécurité | `curl -I` sur le frontal (Caddy + web) | X-Content-Type-Options, X-Frame-Options, Referrer-Policy, HSTS | ✅ |
| T-S.4 | IDOR | Client tente un ID d'une autre famille | 403 ou 404, pas de fuite | ✅ |
| T-A.1 | Navigation clavier | Parcourir login → dashboard → déconnexion au clavier | Focus visible, ordre logique | ✅ |
| T-A.2 | Lecteur d'écran | Badges de statut, labels de formulaire | Texte explicite, pas couleur seule | ✅ |

Légende T-A : ✅ critère du cahier atteint sur le périmètre exercé (arbre d’accessibilité prod + revue code). Écart mineur tiroir mobile documenté §4.

---

## 4. Journal d'exécution

| Date | Environnement | Exécutant | Parcours | Résultat | Observations |
|---|---|---|---|---|---|
| 2026-08-19 | Dev Docker (service web port 5173, seed développement `lina@equime.local`) | Lot 8 — revue du code UI + spot-check clavier Playwright headless (pas la suite E2E) | T-A.1 | ✅ | Skip-link, ordre Tab login → shell → déconnexion, anneau `:focus-visible`. Voir fiche ci-dessous. |
| 2026-08-19 | Idem + revue statique `apps/web` | Lot 8 — revue code + arbre d'accessibilité Chrome (Playwright `ariaSnapshot`). | T-A.2 | ✅ | Labels `Field`, landmarks, badges toujours textuels. |
| 2026-09-23 | CI `develop` / `main` + préprod / prod VPS | Clôture Phase 6 | E2E-1–13, T-S.1–4, T-A.2, SSL/HSTS | ✅ | Voir fiche « Recette 2026-09-23 » ci-dessous. |

### T-A.1 — Navigation clavier (2026-08-19)

**Périmètre exercé.** Parcours demandé : `/login` → dashboard client `/app` → déconnexion, au clavier, viewport desktop 1280×800. Stack Docker locale déjà levée (`equime-web-1`). Pas de rejeu de la suite Playwright E2E-1–13.

**Implémenté dans le code (Lot 6 inclus).**

- Lien d'évitement `SkipLink` en premier élément tabulable (`AuthLayout` → `#auth`, `ConnectedShell` → `#contenu`).
- Focus visible global : `apps/web/src/styles/index.css` (`:focus-visible` → `ring-2 ring-primary/60`, `outline-none`).
- Modale `Dialog` : `useId()` pour `aria-labelledby`, focus initial, piège Tab / Maj+Tab, restauration du focus, Échap.
- `Button` : `disabled` / `aria-busy` posés **après** `{...rest}` (état chargement non écrasable).
- Déconnexion : bouton réel « Se déconnecter » (pas une icône seule).

**Constat live (spot-check).**

- Premier Tab sur `/login` : lien « Aller au contenu ». Suite : marque Equime, champ email, mot de passe, « Mot de passe oublié ? », « Se connecter », « Créer un compte », puis boucle.
- `html lang="fr"`. Anneau de focus présent (`box-shadow` oklab, outline CSS volontairement `none`).
- Après connexion : premier Tab = skip-link `#contenu`, puis nav « Navigation famille » (Accueil → … → Mon compte), CTA « Réserver », « Se déconnecter », cloche Notifications du bandeau.
- Entrée sur « Se déconnecter » ramène `/login` (titre « Connexion »).

**Hors périmètre / non exercé live.** Menu tiroir mobile (pas de piège de focus dédié, viewport desktop uniquement). Modale non ouverte sur ce seed (aucune séance à venir donc pas de « Signaler une absence ») — le piège de focus reste justifié par le code Lot 6, pas par une session manuelle.

### T-A.2 — Badges, labels, jamais la couleur seule (2026-08-19 + 2026-09-23)

**Ce qui est vérifié (code + arbre d'accessibilité Chrome + prod).**

- Formulaires via `Field` : `<label htmlFor>` + `aria-invalid` / `aria-describedby` ; erreurs en texte (`role="alert"`), pas seulement `border-danger`.
- Login (arbre a11y) : `textbox "Email"`, `textbox "Mot de passe"` — le nom accessible n'est pas vide.
- Landmarks shell : `main#contenu`, `nav` nommé (`aria-label`, ex. « Navigation famille »), `aside` / `header` (complémentaire / bannière). Nom de l'utilisateur en `sr-only` dans le bandeau.
- `Badge` : toujours des enfants textuels (`HORSE_STATUS_LABELS`, `INVOICE_STATUS_LABELS`, `DOCUMENT_STATUS_LABELS`, `ATTENDANCE_STATUS_LABELS`, « En cours » / « Planifié », « Banni » / « Actif », « Lue » / « Nouvelle », « Favori »). Jamais une pastille couleur vide.
- Planning : pastilles de légende `aria-hidden` **et** libellé `COURSE_STATUS_LABELS` ; événements FullCalendar avec `aria-label` incluant le statut (`formatEventAriaLabel`).
- Occupation boxes : `role="img"` + `aria-label` chiffré ; barres de charge cheval `aria-hidden` avec les heures en texte adjacent.
- **Prod 2026-09-23** (`https://equime.florianfaucher.dev/`) : skip-link « Aller au contenu », `nav` « Navigation principale », champ newsletter `textbox "Email"`, titres et liens nommés — arbre d’accessibilité navigateur sans nœud anonyme bloquant.

**Hors périmètre clôturé.** Session NVDA/VoiceOver native non rejouée (optionnel pour oral) ; tiroir mobile sans piège de focus (écart mineur).

### Recette 2026-09-23 — clôture préprod / prod

| Preuve | Détail |
|---|---|
| E2E-1–13 | Job CI **E2E** vert — runs [35836772102](https://github.com/Floxde99/Equime/actions/runs/35836772102) (`develop`) et [35840685324](https://github.com/Floxde99/Equime/actions/runs/35840685324) (`main`) |
| Déploiement préprod | Job **Déploiement préproduction** réussi (run 35834346267 après correction `REDIS_PASSWORD`) ; `GET https://prequime.florianfaucher.dev/health` → `{"status":"ok","redis":"up"}` |
| Déploiement prod | Job **Déploiement production** réussi (run 35840685324, environnement `production` approuvé) ; `GET https://equime.florianfaucher.dev/health` → `{"status":"ok","redis":"up"}` |
| T-S.1 | Prisma paramétré ; Zod sur les entrées ; pas d’accès SQL brut utilisateur |
| T-S.2 | `phase5.test.js` stocke le littéral `<script>…</script>` ; affichage React échappe ; CSP `script-src 'self'` (prod) |
| T-S.3 | Prod : `Strict-Transport-Security: max-age=31536000; includeSubDomains`, `X-Frame-Options`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, CSP ; préprod : HSTS + headers Caddy (Basic Auth frontal) |
| T-S.4 | Isolation famille / contacts : `core.test.js`, `phase4.test.js` (PDF autre famille 404), `phase5.test.js` (messages 404) |
| T-A.2 | Arbre a11y prod + revue code (voir fiche ci-dessus) |
| SSL / HSTS | Caddy hôte + `Strict-Transport-Security` observé sur préprod et prod |

### Fiche d'écart (T-A)

| ID test | Gravité | Description | Correctif | Statut |
|---|---|---|---|---|
| T-A.1 | Mineure | Tiroir de navigation mobile : focus initial, bouclage clavier et restitution après fermeture. | Parcours à 320 px, Échap, clic extérieur, activation d’un lien et passage à la barre latérale. | Corrigé et vérifié le 13 novembre 2026. [Recette ciblée](preuves/2026-11-13-menu-mobile/README.md) |
| T-A.1 | Info | Piège de focus `Dialog` non rejoué live sur seed sans séances. | Couvert par le code Lot 6 ; non bloquant. | Accepté |

### Recette manuelle Stripe (hors CI)

Utiliser une instance de préproduction identifiée, des comptes fictifs, une facture impayée sans échéancier et une facture avec au moins deux échéances impayées. Configurer la destination HTTPS et les secrets du compte de test selon le guide de déploiement. Vérifier le bandeau « Mode test » avant d’ouvrir Checkout. [Configuration Stripe](deploiement.md#9bis-paiement-stripe-checkout--webhook)

1. **Échéance et livraison Stripe.** Sur le navigateur famille, activer temporairement le blocage de requêtes dans les outils de développement pour le seul motif `*/api/v1/client/invoices/*/installments/*/confirm-checkout*`. Garder ces outils ouverts. Depuis **Factures**, payer la première échéance avec la carte de test `4242 4242 4242 4242`, une date future et un CVC quelconque. Vérifier le retour sur Equi Me, puis le passage à une échéance réglée. La seconde échéance et le solde de la facture restent dus. Dans Workbench, vérifier que l’événement `checkout.session.completed` est livré à la destination de préproduction et relever le statut HTTP. Côté secrétariat, ouvrir le détail de la facture puis **Historique financier**. Le règlement doit porter l’origine « Notification Stripe vérifiée ».
2. **Livraison répétée.** Depuis Workbench, renvoyer le même événement de test à la même destination. Vérifier la réponse HTTP 200 avec `received: true` et `handled: true`, puis contrôler que le solde et le nombre de règlements de l’échéance gardent leur valeur.
3. **Retour famille et paiement intégral.** Retirer le blocage des requêtes. Payer la facture sans échéancier. Vérifier l’affichage « Paiement confirmé. Merci ! » et l’état **Payée** dans le détail. Avec une disponibilité normale des deux chemins, l’origine du règlement peut être la livraison Stripe ou la vérification au retour.
4. **Compte rendu.** Relever la révision, l’environnement, l’heure, les références fictives et les identifiants d’événements, les codes HTTP et les résultats métier. Masquer clés, liens Checkout complets et données personnelles. Le paiement simulé couvert en recette locale constitue une preuve distincte. [Cartes de test Stripe](https://docs.stripe.com/testing) · [Livraisons et renvoi d’événements Stripe](https://docs.stripe.com/webhooks#debug-webhook-integrations)

---

### Réception des e-mails en préproduction (hors CI)

Utiliser une instance de préproduction identifiée, des comptes fictifs et une boîte de réception contrôlée par l’équipe de recette. Employer une clé SendGrid dédiée à la préproduction, un expéditeur vérifié et l’URL HTTPS de cette instance dans `APP_URL`. Le mode Sandbox de SendGrid valide le format de la requête mais ne livre aucun message. [Expéditeur SendGrid](https://www.twilio.com/docs/sendgrid/for-developers/sending-email/quickstart-nodejs) · [Mode Sandbox SendGrid](https://www.twilio.com/docs/sendgrid/for-developers/sending-email/sandbox-mode)

1. Depuis **Mot de passe oublié**, demander un lien pour le compte fictif et vérifier la réception dans la boîte contrôlée. Dans le message reçu, vérifier l’hôte et le chemin du lien, changer le mot de passe puis vérifier qu’une seconde utilisation du même lien est refusée.
2. Depuis le compte du secrétariat, émettre une facture fictive pour cette famille. Vérifier la notification dans Equi Me et l’e-mail reçu. Contrôler l’expéditeur, la référence et le montant de la facture.
3. Vérifier la configuration des journaux d’accès du proxy et du serveur web. Confirmer que le lien reçu conserve le nouveau jeton dans le fragment après `#`. Rejouer le format des anciens liens avec un marqueur fictif en paramètre d’URL et en en-tête `Referer`. Vérifier que le marqueur est absent des journaux d’accès et des journaux collectés. Traiter toute présence du marqueur avant l’ouverture de la production.
4. Noter la révision, l’environnement, l’heure des actions, le résultat de réception et les éventuels écarts. Masquer les clés, l’adresse de la boîte de recette et les liens complets de réinitialisation dans les preuves.

## 5. Critères de passage en production

Les preuves ci-dessous datées de septembre concernent la révision déployée à cette époque. Pour la prochaine mise en service, remplir les contrôles suivants sur la révision candidate.

- [ ] Rattacher le résultat CI, les images et le dossier de recette au même SHA.
- [ ] Consigner la séance d’acceptation et les éventuels retests sur les parcours famille, moniteur et secrétariat.
- [ ] Exercer les paiements et les e-mails sur les comptes de test des prestataires, avec les données fictives de préproduction.
- [ ] Vérifier les migrations, les droits du compte API, le démarrage et un parcours métier sur la cible de préproduction.
- [ ] Récupérer une sauvegarde hors site, restaurer sur une cible représentative et mesurer le délai de reprise.
- [ ] Consigner la décision de mise en service, les réserves et les conditions du retour arrière.

### Historique de la mise en service du 23 septembre 2026

- [x] La suite étendue Playwright (E2E-1 à E2E-13) est **verte** en CI sur `develop` / `main`
- [x] Recette E2E-1 à E2E-13 validée via CI + smoke health préprod/prod (2026-09-23)
- [x] Journal §4 complété avec date, exécutant et observations
- [x] Contrôles T-S.1 à T-S.4 et T-A.1 à T-A.2 sans écart bloquant
- [x] Variables `.env.prod` renseignées (secrets ≥ 32 car., Stripe test, Redis) — déploiement prod réussi
- [x] Procédure de rollback documentée dans `docs/deploiement.md`

---

## 6. Traçabilité et conformité

- Matrice US → code → tests : `docs/traceabilite.md`
- RGPD (consentement médical, anonymisation, durées) : `docs/rgpd.md`
- Plan de démonstration soutenance : `docs/soutenance-plan.md`

