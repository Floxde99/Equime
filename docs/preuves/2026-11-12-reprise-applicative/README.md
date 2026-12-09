# Reprise applicative depuis une paire chiffrée — 12 novembre 2026

La recette récupère la paire chiffrée et son manifeste, valide les fichiers, puis réimporte le dump sur une nouvelle base issue de `template0`. L’archive des téléversements est extraite sur un nouveau volume Docker. Le conteneur de migration exécute le script prévu par Compose. Les 34 migrations sont à jour et les droits d’un nouveau compte PostgreSQL d’exécution sont rétablis. Les sept opérations privilégiées contrôlées sont refusées à ce compte.

Une nouvelle API passe la vérification de disponibilité. L’administrateur synthétique restauré se connecte. L’API sert le WebP avec la même empreinte SHA-256 que la sauvegarde. Le remplacement de cette photo et la lecture de la nouvelle version renvoient HTTP 200. La reprise depuis les archives déjà validées jusqu’à la réussite de ce parcours prend 45,966 secondes sur cette machine. L’exercice complet, avec sauvegardes de référence, copie chiffrée et nettoyage, prend 267 secondes. [Rapport de reprise](restauration.json)

Le premier passage dépasse le délai du transport Bash pendant les sauvegardes de référence. La relance réussit avec le délai existant et l’image de migration dédiée. PostgreSQL et Redis sont ceux de la recette locale, les objets sont stockés dans un répertoire jetable, et le parcours couvre l’API. Le téléchargement depuis le fournisseur distant, la bascule de trafic et le délai de reprise sur l’hôte cible restent à mesurer.

```powershell
rtk proxy npm run test:isolated:restoration -- --api-recovery
```
