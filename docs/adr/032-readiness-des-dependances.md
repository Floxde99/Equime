# ADR 032 — Readiness de PostgreSQL et Redis

## Contexte

`/health` indiquait que le processus était vivant, avec Redis seulement informatif et sans contrôle PostgreSQL. Le déploiement pouvait annoncer un succès malgré une indisponibilité des dépendances nécessaires aux parcours métier.

## Décision

Le contrat est ensuite étendu par [ADR 033](033-arret-et-retrait-readiness.md) : attribut `draining`, état `unknown` lorsqu'une dépendance n'est pas sondée pendant l'arrêt, et readiness 503 irréversible pour un processus retiré.

`/health` conserve son contrat de liveness. `/health/ready` répond 200 uniquement lorsque PostgreSQL exécute `SELECT 1` et que Redis répond `PONG`, sinon 503. La réponse publique ne contient que le statut, les états up/down et un horodatage. Les réponses ne sont pas mises en cache HTTP.

Chaque sonde dispose d'une réponse bornée à 500 ms, d'un cache interne d'une seconde et d'une opération partagée. Si le transport reste bloqué après le délai, aucun nouvel appel n'est empilé ; les requêtes suivantes obtiennent l'indisponibilité jusqu'à la fin de cette opération. Les timers sont nettoyés. Le timer de la sonde Redis de liveness est également nettoyé.

Le script de déploiement et les healthchecks API Compose utilisent la readiness. Le démarrage du web attend l'API healthy. Nginx route explicitement les deux sondes vers l'API plutôt que vers le fallback SPA. L'exemple Caddy couvre `/health/*` et utilise le port de préproduction configuré dans Compose. Aucun fichier du serveur n'est modifié.

## Preuves et limites

Les 45 tests API ciblés passent, avec vraies connexions PostgreSQL/Redis isolées pour le cas disponible et dépendances simulées pour les pannes. Les 54 tests d'outillage passent, dont le refus de valider un déploiement dont la readiness est indisponible. Les configurations Compose sont validées sans démarrage : préproduction avec son exemple, production sans interpolation car les secrets de son exemple sont volontairement vides.

La suite API complète passe ensuite 515 tests sur 44 fichiers, le 14 octobre 2026. Les vérifications de code/formatage du lot passent. Aucun schéma ni migration supplémentaire n'est ajouté.

Les opérations réseau déjà engagées ne sont pas annulées par la borne de réponse. Une opération qui ne termine jamais maintient sa sonde indisponible ; sa connexion doit alors être diagnostiquée. `SELECT 1` ne prouve ni l'état des migrations, ni les permissions d'écriture, ni la disponibilité de Stripe/SendGrid. La disponibilité peut être mise en cache pendant une seconde. Docker unhealthy n'est pas une preuve de redémarrage automatique ni de retrait par un load balancer.

Aucune panne réelle de service, migration distante, opération de déploiement ni mise à jour du proxy de production n'est exécutée. La configuration Nginx est inspectée statiquement, sans test de syntaxe dans son image absente localement ; aucun téléchargement n'est lancé. Le proxy réel et les sondes Compose restent à vérifier dans un environnement de recette autorisé.
