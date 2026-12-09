# Copie chiffrée et restauration — 12 novembre 2026

Le script réel de sauvegarde achève le remplacement d’une photo synthétique pendant l’arrêt de l’API. Il attend le rétablissement du même conteneur avant d’envoyer le SQL, les fichiers puis le manifeste via `rclone copyto --immutable`. Chaque appel est exécuté par l’image officielle rclone 1.76.0, sans réseau, sur un répertoire jetable. Le remote de type `crypt` utilise des paramètres aléatoires propres à cette exécution. [Format rclone crypt](https://rclone.org/crypt/#file-formats)

Les trois objets ont des noms chiffrés, ainsi que le répertoire du projet, et les objets présentent l’en-tête du format chiffré. Le harnais liste le manifeste par l’interface déchiffrée puis récupère les trois fichiers dans un répertoire neuf. Les trois fichiers récupérés sont identiques octet pour octet aux originaux. Le lecteur de sauvegarde restaure ces fichiers récupérés, compare douze tables et retrouve la nouvelle photo, sans l’ancienne. L’exercice complet, avec les deux paires de référence et le nettoyage, prend 81,769 secondes. [Rapport de restauration](restauration.json)

Les deux premiers essais s’arrêtent sur la comparaison des chemins par l’adaptateur Git Bash de recette. Le contrôle final compare l’identité du fichier. Aucun code du producteur ni du lecteur de sauvegarde n’a été modifié. L’API utilise le rôle propriétaire de la base jetable. Le fournisseur d’objets, les droits et clés de l’instance cible, la disponibilité après perte du VPS et le délai de reprise sur une instance représentative restent à vérifier.

```powershell
rtk proxy docker pull rclone/rclone:1.76.0
rtk proxy npm run test:isolated:restoration -- --api-photo-drain --offsite-crypt
```
