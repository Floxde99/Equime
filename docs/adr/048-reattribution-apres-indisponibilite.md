# ADR 048 — Réattribution après indisponibilité d'un cheval

## Règle confirmée

Le club confirme le 15 octobre 2026 : lorsqu'un cheval passe au repos ou devient indisponible, l'application essaie de trouver une autre monture ; elle prévient le moniteur si elle n'y arrive pas. Les inscriptions des cavaliers restent en place. Les séances déjà commencées conservent leur historique.

## Statut et intention de remplacement dans le même commit

Le changement de statut prend le mutex partagé des chevaux. Pour `rest`, `unavailable` ou `injured`, les affectations futures actives du cheval sont retirées et une intention par cours/stage est enregistrée dans `HorseReassignmentTask`, dans la même transaction. Les places, présences, débits de séances, contrats et factures ne changent pas. L'échec SQL de la file annule aussi le statut et le retrait des montures. Une répétition du même statut ne recrée pas une alerte sur une séance en cours ; elle peut réparer une ancienne affectation future encore présente.

Pour une séance déjà commencée mais non terminée, la monture enregistrée est conservée et la tâche demande une vérification humaine. Un traitement retardé qui retrouve une séance désormais commencée ne réécrit pas non plus ses affectations. Les séances terminées ne sont pas reprises.

## File persistante et attribution

Une tâche porte le type et l'identifiant du parent, le cheval d'origine, la révision, les dates de tentative, le nombre d'essais, un code d'erreur générique et le résultat. Aucun nom de cavalier ni titre libre n'est copié dans cette file. Le couple type/parent est unique. Les erreurs techniques restent en attente avec une nouvelle tentative après trente secondes ; une nouvelle intention ne reçoit pas les métadonnées d'échec d'une ancienne révision. Les tâches terminées depuis trente jours sont purgées au démarrage puis quotidiennement ; une tâche en attente n'expire pas.

Les identifiants d'agrégats n'ont volontairement pas de FK dans cette outbox technique. Le producteur détient le mutex chevaux ; une attribution concurrente peut déjà détenir le verrou du cours/stage avant d'attendre ce mutex. Une vérification FK du parent pendant l'insertion inverserait cet ordre. Le consommateur vérifie l'existence et l'état du parent sous verrou ; une suppression/annulation clôt la tâche sans inventer de ressource ni d'affectation.

Le consommateur prend les verrous parent → chevaux → tâche et réutilise le même algorithme que les actions HTTP : état du cheval, disponibilité cours/stages, niveau, affinités, plafond de chaque semaine et plages quotidiennes. Deux consommateurs peuvent lire la même intention ; le second relit sa clôture sous les verrous et ne reproduit pas l'effet. Une attribution partielle, son alerte et la clôture sont atomiques en PostgreSQL. Une erreur de notification annule donc aussi les attributions de cette tentative avant reprise.

Le worker traite au plus vingt parents par lot, sans superposer les lots d'un processus. Son arrêt interdit de nouveaux lots, coupe la boucle entre deux parents et attend la transaction engagée avant fermeture de Prisma. Le serveur isolé utilise aussi ce worker réel. L'invalidation Redis du planning reste après commit et journalisée en cas d'échec ; il ne s'agit pas d'une transaction distribuée PostgreSQL/Redis.

## Retour utilisateur et alerte

La fiche cheval confirme le statut et indique combien de séances futures sont en cours de remplacement, avec un message distinct pour les séances déjà commencées. Si aucun cheval ne convient, une notification in-app `horse_assignment_attention` indique le cours/stage et le nombre d'attributions à vérifier, sans nom de cavalier. Elle conserve la navigation du rôle concerné. Aucun email opérationnel n'est envoyé par ce lot.

Le moniteur du cours est relu sous verrou de compte avant décision. Un compte effacé/suspendu n'est pas destinataire ; l'administration active prend alors le relais. Le choix `inAppEnabled=false` est respecté. Un ancien stage sans horaires quotidiens produit une raison métier utile, plutôt qu'une boucle d'erreurs techniques ou une durée inventée.

Les stages n'ont pas encore de responsable structuré dans le modèle : leur alerte revient à l'administration. Désigner le moniteur d'un stage et contrôler ses ressources reste nécessaire pour satisfaire entièrement le parcours de ces événements.

## Vérifications locales

Le premier ciblage termine **74/75** : la nouvelle logique passe, mais un test attend encore huit types de préférences au lieu de neuf. L'attente utilise désormais le référentiel partagé. La relance suivante échoue avant tout test, pendant `npx prisma generate`, sans diagnostic supplémentaire exploitable dans le journal npm. Les fichiers de dépendances sont vérifiés présents, sans installation ni mise à jour. La nouvelle exécution passe **77 tests sur sept fichiers en 45,49 secondes**.

Les cas incluent les trois statuts indisponibles, le remplacement sans restitution de quota, le niveau insuffisant, deux consommateurs concurrents, l'historique commencé/terminé, un overflow SQL annulant le statut, l'échec injecté de la sortie notification annulant une attribution partielle, la reprise sans doublon, l'annulation/suppression d'un parent, une facture de stage inchangée, les destinataires effacés/préférences, le démarrage retardé et la purge conservant les intentions en attente. Les tests du worker vérifient l'absence de superposition et l'attente à l'arrêt.

La migration `20261015140000_horse_reassignment_outbox` est appliquée uniquement sur PostgreSQL isolé (28 migrations). La suite complète passe **641 tests API sur 52 fichiers en 252,01 secondes**, y compris le message d'horaires manquants ajouté après le ciblage. Les **189 tests frontend sur 24 fichiers passent en 3,48 secondes** hors bac à sable, après un premier échec EPERM de renommage de son répertoire temporaire avant tout test. Le build réussit en 2,34 secondes (principal 536,36 kB/gzip 161,82 kB, avertissement >500 kB conservé). ESLint ciblé, Prettier et `git diff --check` passent.

Les nouveaux parcours navigateur passent **4/4 desktop/mobile en 26,5 secondes**, avec le worker réel : statut enregistré, remplacement effectif, puis absence de candidat et notification consultable. Le premier global termine **58/60 en 4,8 minutes** : les deux scénarios de remplacement échouent dans leur `beforeEach`, car le fichier précédent a fermé le singleton Redis du worker Playwright réutilisé. Le nouveau fichier possède maintenant sa connexion Redis et vérifie aussi son URL isolée ; aucun délai ni nombre de tentatives n'est augmenté. La recette finale passe **60/60 en 4,7 minutes**. Cinq lectures SQL après recette retrouvent zéro utilisateur `@browser-test.local`, cheval `Original`/`Remplaçant`, cours et espace de remplacement, et tâche de réattribution. Le signal Docker Linux avec ce worker n'est pas exercé en production. Ces preuves ne valent ni CI distante ni validation complète CDA.
