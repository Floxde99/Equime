# ADR 033 — Arrêt unique et retrait de readiness

## Contexte

Le point d'entrée fermait Redis mais ne déconnectait pas Prisma. Plusieurs signaux pouvaient déclencher plusieurs nettoyages. Les tâches périodiques n'étaient pas arrêtées explicitement et la readiness pouvait encore répondre positivement pendant le retrait du service.

## Décision

Un contrôleur d'arrêt partagé retire irréversiblement la readiness dès le premier signal. Il ferme l'écoute HTTP, arrête le timer de purge et attend les requêtes/tâches de fond engagées avant de fermer Prisma et Redis. Les fermetures sont tentées indépendamment : une erreur ne masque pas le nettoyage de l'autre ressource. Plusieurs signaux partagent la même opération.

Un délai interne de dix secondes couvre toute la séquence. Son expiration détruit les connexions HTTP restantes, déconnecte Redis et termine avec le code 1. Un résultat tardif ne peut pas produire un second exit ou un faux succès. Un arrêt normal termine avec le code 0 et nettoie son timer. Les erreurs de fermeture sont signalées sans journaliser leurs messages bruts.

La readiness ajoute `draining`. Pendant l'arrêt, elle répond 503 ; les dépendances non sondées sont `unknown`, plutôt que faussement déclarées en panne. Une sonde engagée avant le signal ne peut pas rétablir la disponibilité. Les conteneurs API de préproduction/production disposent d'un délai Docker de quinze secondes, supérieur au garde-fou interne.

## Preuves et limites

Le 14 octobre 2026, la suite API complète passe 528 tests sur 47 fichiers en 286,52 secondes. ESLint ciblé, Prettier et `git diff --check` passent. Les modèles Compose sont validés sans démarrage ; aucune migration supplémentaire n'est ajoutée.

Les 53 tests API ciblés passent. Les cas couvrent drain HTTP/tâches, signaux répétés, erreurs Prisma/Redis/HTTP, dépassement du délai, fermeture bloquée, résultats tardifs et readiness. Le test supplémentaire du vrai `index.js` passe dans un processus enfant, avec PostgreSQL/Redis de test : la readiness fonctionne, les événements SIGTERM/SIGINT sont émis par IPC, puis le processus termine avec le code 0. Le mode test désactive les purges et les intégrations financières/e-mail sont explicitement désactivées. Les identifiants de connexion sont contrôlés dans l'enfant après chargement dotenv.

Cette preuve utilise les événements JavaScript des signaux, pas la livraison d'un SIGTERM par Docker Linux. Les erreurs/délais sont simulés ; le cas normal utilise de vraies connexions locales. Aucun conteneur de production, déploiement distant ni fichier de données réel n'est modifié. Une requête dépassant dix secondes peut être interrompue par le garde-fou ; la restauration des données et la compatibilité des migrations restent distinctes.
