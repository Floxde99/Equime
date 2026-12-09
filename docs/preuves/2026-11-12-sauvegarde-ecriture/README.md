# Sauvegarde pendant une écriture HTTP — 12 novembre 2026

Le scénario utilise l’image de production construite localement et l’API lancée par son point d’entrée habituel. Le harnais compare les empreintes du lockfile, du point d’entrée et du module d’arrêt avec le dépôt. PostgreSQL et Redis sont les services jetables du projet de test. L’API utilise un compte et une base synthétiques. Les deux fichiers du volume de recette sont montés en lecture seule.

Une transaction de contrôle retient la ligne du cheval. Un compte fictif se connecte par HTTP et demande sa modification. Une seconde connexion observe que la requête attend précisément ce verrou. Le script de sauvegarde envoie SIGTERM et le harnais vérifie que l’API a reçu le signal avant de libérer la transaction. Le premier essai s’arrêtait à la vérification du verrou. La connexion qui détenait le verrou pouvait conserver le même instantané d’activité durant sa transaction. La connexion d’observation dédiée évite cette limite. [Documentation PostgreSQL](https://www.postgresql.org/docs/17/monitoring-stats.html)

Le client reçoit HTTP 200 et la nouvelle valeur est relue dans PostgreSQL. Le producteur attend l’arrêt normal, sauvegarde la base et les fichiers puis redémarre le même conteneur. L’exercice restaure la paire et compare la mutation ainsi que les deux fichiers. Les deux captures de référence du harnais sont également restaurées. L’exécution finale et son nettoyage durent 73,531 secondes pour les trois paires et les contrôles d’archives invalides. [Rapport de restauration](restauration.json)

Le transport Compose est adapté aux conteneurs locaux. L’API utilise le compte propriétaire de la base jetable pour cet exercice. La mutation exercée modifie une ligne PostgreSQL. Les téléversements en cours, les autres écrivains, la copie distante et la durée de reprise sur une instance représentative restent à vérifier.

```powershell
rtk proxy docker build --load --target prod -f apps/api/Dockerfile -t equime-cda-api:local .
rtk proxy npm run test:isolated:api -- health.test.js
rtk proxy npm run test:isolated:restoration -- --api-drain
```
