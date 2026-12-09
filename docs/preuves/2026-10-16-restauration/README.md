# Exercice réel de sauvegarde et restauration — 16 octobre 2026

Le [rapport local](rapport-local.json) est copié sans modification depuis `test-results/restoration/latest.json` après réussite et nettoyage. Il contient les empreintes des trois scripts exécutés, pas d'archive SQL, d'identifiant personnel, de coordonnées ou de secret. Ces empreintes locales permettent de rattacher la preuve aux fichiers, sans constituer une signature tierce.

Commande : `rtk npm run test:isolated:restoration`. Exécution finale du **16 octobre 2026, 14:13:51.490–14:14:15.333 UTC**, soit **23,843 secondes**, sous Windows/Node 24.11.1 avec Git Bash et PostgreSQL 17 de recette. Les durées sont celles de l'exercice synthétique, pas un objectif RTO.

Le harnais vérifie le conteneur PostgreSQL attendu, son projet Compose, son tmpfs et son port 127.0.0.1:55432, puis refuse une base occupée ou non migrée. Il crée une source temporaire depuis le schéma et les seules métadonnées de migration ; toutes les lignes métier et tous les fichiers sont créés pour l'exercice. Le second conteneur de fichiers n'a pas de réseau, de capacités ou de montage inscriptible.

Les vrais scripts `backup-instance.sh` puis `restore-check.sh` utilisent de vrais `pg_dump`, `psql`, gzip, tar et empreintes. L'adaptateur de transport remplace uniquement la résolution Compose par les deux cibles de recette fixes. Le conteneur de fichiers sert les fixtures ; il n'exécute pas le serveur API.

La comparaison détaillée des données porte sur `users`, `families`, `riders`, `horses`, `spaces`, `courses`, `course_enrollments`, `invoices`, `invoice_items` et `_prisma_migrations` : neuf tables métier plus les 32 migrations. Les contraintes, index, triggers et fonctions du schéma public sont comparés par définition. Les deux fichiers extraits retrouvent leurs empreintes originales. Le SQL sans schéma, de hash pourtant correct, et l'archive altérée sont refusés. La source reste identique.

Le rapport n'est publié qu'après suppression des bases et du conteneur temporaires, nettoyage du dossier de fixture et confirmation des quatorze compteurs à zéro dans la base habituelle de recette. Le harnais remonte les erreurs de nettoyage avec l'erreur initiale, sans les masquer. Un contrôle indépendant confirme également zéro base `restore_check_*`/`restore_source_*` et les deux seuls services habituels de recette.

La comparaison exhaustive des lignes concerne cette fixture connue, pas toute archive future. La copie hors site, la cohérence temporelle SQL/fichiers pendant les écritures, la reprise sur serveur neuf et le redémarrage applicatif restent à exercer. Voir [ADR 057](../../adr/057-restauration-verifiee-base-et-fichiers.md).
