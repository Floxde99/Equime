# Maintenance et restauration locales — 28 octobre 2026

Commande exécutée : `rtk npm run test:isolated:restoration`.

Exercice réussi de `2026-10-28T09:43:41.714Z` à `2026-10-28T09:44:24.998Z`, **43,284 secondes**, nettoyage compris. Le [rapport original](rapport-local.json) est copié sans modification depuis `test-results/restoration/latest.json` après réussite et contrôle des cinq empreintes des scripts courants. [SHA256SUMS](SHA256SUMS) porte son empreinte.

Le harnais refuse toute cible autre que PostgreSQL tmpfs `equime-cda-tests-postgres-1`, port loopback 55432, avec base métier de recette vide. Il crée une source synthétique indépendante, copie le schéma et les seules métadonnées des 32 migrations, puis insère neuf tables métier et prépare deux fichiers artificiels. Aucun client réel ni service distant n'est utilisé.

Le conteneur de fichiers est réellement arrêté normalement avant le dump puis repris avec healthcheck. Le second producteur en maintenance est refusé ; une deuxième capture réussie est exécutée après reprise. Les deux paires, nommées à la même horloge de fixture `2026-10-16_120000` avec suffixes distincts, sont restaurées séparément dans des cibles neuves. Les dix tables de données comparées comprennent la table des migrations ; contraintes, index, triggers, fonctions et empreintes des deux fichiers sont également comparés.

Le SQL sans schéma et l'archive corrompue sont refusés. Source et base de recette restent inchangées. Les bases et conteneur temporaires sont retirés avant publication de ce rapport. Les quatorze compteurs métier y sont à zéro.

Le transport Compose est adapté vers les deux conteneurs de recette ; les véritables outils `pg_dump`, `psql`, `tar`, gzip et SHA-256 sont exécutés. **Le serveur API complet n'est pas démarré par cet exercice** : le healthcheck observé concerne les fichiers synthétiques. Aucun drain de requête métier en vol, stockage distant, restauration de serveur neuf ou RPO/RTO de club n'est déduit de cette preuve. Voir [ADR 060](../../adr/060-maintenance-des-sauvegardes.md).
