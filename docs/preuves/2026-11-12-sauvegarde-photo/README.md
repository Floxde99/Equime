# Sauvegarde pendant le remplacement d’une photo — 12 novembre 2026

Un compte administrateur de recette téléverse deux images synthétiques via le point d’entrée HTTP habituel de l’API. La première prépare la photo existante. La seconde écrit un nouveau WebP sur un volume Docker inscriptible, puis attend sur la ligne PostgreSQL du cheval. Le harnais confirme l’attente SQL et observe le signal SIGTERM du producteur de sauvegarde avant de libérer la ligne.

L’API répond HTTP 200. Le producteur sauvegarde la base et les fichiers, puis redémarre le même conteneur. La restauration retrouve la nouvelle référence PostgreSQL et exactement les deux fichiers attendus. L’empreinte SHA-256 du nouveau WebP correspond à celle du volume source, le fichier témoin est intact et l’ancienne photo est absente. L’exercice complet passe en 71,001 secondes, avec 34 migrations, 12 tables comparées et trois paires restaurées. [Rapport de restauration](restauration.json)

Le premier essai a obtenu HTTP 200 puis s’est arrêté sur le nom de colonne utilisé par le contrôle SQL. Le harnais a été corrigé et la recette entière a été relancée. L’API utilise le compte propriétaire de la base jetable pour cet exercice. La copie hors site et la durée de reprise sur l’instance cible restent à vérifier.

```powershell
rtk proxy npm run test:isolated:restoration -- --api-photo-drain
```
