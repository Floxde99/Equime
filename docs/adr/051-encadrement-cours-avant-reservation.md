# ADR 051 — Encadrement des cours avant réservation

## Défaut et conséquence

Un moniteur suspendu après la programmation restait rattaché à ses cours. Contrairement aux stages protégés par l'ADR 050, `enrollRider` ne relisait pas son éligibilité avant de débiter l'engagement du cavalier. Le catalogue des cours réservables proposait également ces séances. La famille pouvait donc engager un droit pour un cours dont l'encadrement devait être régularisé.

Les trois régressions ajoutées avant correction échouent effectivement sur la présence de la proposition pour un responsable suspendu, anonymisé ou devenu client. À ce stade, ces échecs ne prouvent pas l'exécution du débit : l'assertion de catalogue arrête le scénario avant le POST. Le chemin d'écriture sans contrôle est constaté dans le service ; les assertions HTTP et SQL sont exercées après correction.

## Décision

`courseBooking.assertCourseInstructorAvailable` prend un verrou `FOR SHARE OF u` sur le responsable joint au cours. Il exige un rôle administrateur ou moniteur, sans suspension ni anonymisation. Le verrou du cours est déjà détenu : son responsable ne peut pas être remplacé simultanément. La vérification précède le verrou du cavalier, le débit et toute création ou réactivation d'inscription. `FOR KEY SHARE` serait insuffisant pour une mise à jour non-clé de `banned`.

Ordre dans ce parcours : cours → utilisateur responsable en lecture partagée → cavalier → engagement. La suspension verrouille uniquement le compte et ses sessions ; elle ne prend pas le verrou du cours en sens inverse. Si elle possède déjà le verrou du compte, la réservation attend puis relit l'état et refuse. Si une réservation a obtenu le verrou partagé en premier, elle termine avant la suspension : il s'agit alors d'une inscription existante, conservée.

Un refus renvoie HTTP 409 avec un message générique de confirmation d'encadrement par le club, sans divulguer le statut du compte du moniteur. Le forçage administrateur ne contourne pas ce contrôle. Le cours absent ou annulé conserve son HTTP 404.

`listEnrollableCourses` filtre les mêmes critères de rôle, suspension et anonymisation au niveau SQL. Cette lecture ne réserve pas le cours : l'écriture recontrôle toujours l'état sous verrou. Le planning et les inscriptions existantes restent consultables ; la suspension ne les annule pas et ne restitue pas leurs débits automatiquement. Une absence avant début conserve sa restitution habituelle. Un remplacement explicite par le CRUD administrateur permet de réserver de nouveau.

## Vérifications locales — 15 octobre 2026

Le premier passage ciblé avant correction échoue sur les trois cas de catalogue. Après correction, **78 tests sur trois fichiers passent en 60,55 secondes** : cycle des réservations, disponibilité des stages et récupération/suspension. Les six nouveaux cas couvrent les trois états invalides, la préservation puis restitution d'une réservation existante, la réparation par remplacement du responsable et une suspension concurrente. Ce dernier observe une attente de verrou PostgreSQL réelle avant libération de la transaction, puis contrôle HTTP 409, aucune réservation et quota inchangé.

Après suppression d'une relecture redondante du cours, déjà protégé par son verrou, le premier global termine **676/681 tests, 53/54 fichiers, en 996,71 secondes**. Les cinq échecs concernent `core.test.js` : trois dépassements de délai (test et préparations), dont une préparation mesurée à 649,158 secondes, puis deux collisions d'adresse de fixture. Une perturbation d'exécution est plausible ; sa cause n'est pas établie et aucun succès global n'est revendiqué. Le fichier est rejoué seul sans modification des délais ni des assertions.

Le fichier concerné repasse ensuite **26/26 en 21,01 secondes**, sans changement de code, d'assertion ou de délai. La relance globale passe **681 tests sur 54 fichiers en 312,40 secondes**. Le premier échec reste conservé ; sa cause d'environnement n'est pas prouvée. ESLint ciblé, Prettier et `git diff --check` passent sur le code final.

Aucun frontend ni schéma SQL ne change. Les résultats frontend, build et navigateur du lot précédent ne sont pas présentés comme réexécutés dans ce lot. Les contrats HTTP de réservation et les propositions sont vérifiés ici par intégration sur la vraie base isolée.

Après la relance, les dix compteurs SQL contrôlés (`users`, `families`, `riders`, `events`, `courses`, `horses`, `spaces`, `invoices`, `invoice_items`, `horse_reassignment_tasks`) sont tous à zéro. Ce contrôle décrit le nettoyage des fixtures suivies, sans prétendre que toutes les tables de l'instance sont vides.

## Limites et suites

Le suivi proactif des séances déjà programmées, l'alerte du club et la décision de remplacer leur moniteur restent ouverts. Ce lot ne choisit pas automatiquement un responsable et ne conclut pas qu'une séance peut se tenir sans encadrement. Il prévient l'ajout de nouvelles réservations tant que le responsable n'est pas régularisé.

Le verrou est limité au chemin d'inscription. Les mutations de planification et d'attribution de chevaux conservent leurs contrôles propres ; cet ADR ne revendique pas leur sérialisation globale avec tous les changements de profil. Aucun déploiement, paiement réel, envoi distant ou validation CDA complète n'est déduit de ces tests locaux.
