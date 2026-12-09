# ADR 037 — Dates civiles et déclaration de santé

## Contexte

Une coercition JavaScript acceptait des dates impossibles, par exemple le 30 février, en les décalant silencieusement. Le schéma des échéances de documents acceptait également null comme une date de 1970. Après l'effacement d'une naissance, l'interface bloquait la déclaration de santé, mais le service ne vérifiait pas cette précondition.

## Décision

Les entrées de naissance et d'échéance acceptent une date civile ISO réelle, un instant ISO avec fuseau explicite ou un objet Date valide. Les formats ambigus, dates civiles impossibles et valeurs implicites sont refusés avant conversion. Les jours bissextiles valides restent acceptés. Les réponses historiques conservent leur nullabilité ; les données existantes ne sont pas réécrites.

La déclaration de santé vérifie le compte et le cavalier dans une transaction, sous verrous compte puis cavalier. Ce verrou du compte est partagé avec l'effacement. Une naissance inconnue produit un conflit explicite ; une demande déjà authentifiée arrivant après suppression est refusée. La correction de naissance permet de reprendre la déclaration.

## Validation et limites

Les 152 tests frontend passent sur 19 fichiers, dont les dates impossibles, formats ambigus, années bissextiles et échéances implicites. Build frontend et ESLint ciblé réussis. Le bundle principal reste supérieur à 500 kB.

Les 73 tests API ciblés `auth.test.js`/`core.test.js` passent en 58,95 secondes sur PostgreSQL/Redis isolés. Ils couvrent la reprise après correction, le refus des échéances, une déclaration concurrente avec l'effacement, une demande après suppression et le rollback SQL avec justificatif fictif d'ADR 036. Les 23 migrations sont appliquées à la base de test recréée après le redémarrage autorisé de Docker Desktop. Aucune base réelle n'est touchée. La suite API complète et les scénarios navigateur restent à vérifier.

La suite API complète passe ensuite **537 tests sur 47 fichiers** en 392,73 secondes. Le parcours navigateur ciblé passe sur desktop et mobile, deux tests en 30,4 secondes : naissance inconnue, blocage, saisie de naissance, déclaration et vérification SQL. La suite navigateur complète passe 29/32 en 8,6 minutes : trois dépassements du délai global sur bénévolat desktop/mobile et souscription mobile. Le parcours santé passe aussi dans ce passage global. Les traces et limites sont détaillées dans le cahier de tests ; aucune validation globale navigateur n'est revendiquée.

Ce lot n'étend pas le verrou à tous les autres services de profils/documents. Il ne valide pas les règles de durée des justificatifs, ni une conformité juridique du traitement des données de santé. La suppression reste une pseudonymisation partielle selon ADR 036.
