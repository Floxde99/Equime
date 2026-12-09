# ADR 057 — Vérifier réellement la restauration de la base et des fichiers

Date : 16 octobre 2026. Statut : implémenté et exercé localement sur données synthétiques ; preuve finale ci-dessous.

Évolution ultérieure : l'[ADR 058](058-publication-des-sauvegardes.md) protège la production simultanée, partage le contrôle des fichiers et ajoute une recherche automatique limitée aux paires publiées. Les chiffres et empreintes ci-dessous restent ceux du lot 057, pas ceux du code après cette évolution.

## Défaut et reproduction

`restore-check.sh` passait les deux requêtes de comptage à `paste` par substitutions de processus. Un échec de `psql` dans l'une de ces branches ne faisait pas échouer le pipeline principal. Les tests nouveaux reproduisent une sortie zéro et « restauration valide » malgré un comptage refusé, aussi bien sur la base restaurée que sur la source. Le script affichait aussi un succès après un DROP refusé et pouvait tenter de supprimer une base dont CREATE avait échoué.

Le contrôle ne lisait pas le manifeste SHA-256, ne restaurait pas les fichiers et attribuait tous les écarts de comptes à de nouvelles données sans preuve. Un SQL valide mais ne contenant pas Equime n'était donc pas une preuve suffisante de restauration. Les anciens résultats du 23 septembre ne valident pas cette procédure corrigée ou le schéma courant.

## Décision

Le contrôle exige la paire SQL/fichiers et son manifeste, avec le même projet et horodatage de sauvegarde. Il copie ces trois fichiers dans un répertoire privé avant vérification pour que contrôle et rejeu portent sur les mêmes octets. Les empreintes attendues doivent être uniques et bien formées. Les marqueurs textuel et binaire standard de `sha256sum` sont acceptés ; un hash ne prouve pas l'identité de l'émetteur.

Les deux flux gzip sont contrôlés. Les fichiers sont inspectés puis extraits dans un dossier temporaire privé, sans rétablir les propriétaires ou permissions archivés. Le script accepte les chemins relatifs issus des uploads actuels et les fichiers/répertoires ordinaires ; il refuse traversées, chemins absolus, liens physiques/symboliques et types spéciaux. Des noms hors de ce sous-ensemble sont refusés explicitement, pas extraits au hasard.

La base de contrôle a un nom aléatoire et est créée depuis `template0`. Le flag de propriété n'est acquis qu'après CREATE réussi. Les commandes `psql -X` ignorent la configuration personnelle ; `ON_ERROR_STOP` propage les erreurs de rejeu. Les lectures de comptage sont désormais séquentielles, contrôlées avant affichage et ordonnées explicitement. Le contrôle exige les tables clés, au moins une migration terminée et aucune migration inachevée non annulée, sans exiger qu'une sauvegarde ancienne ait autant de lignes ou de migrations que la source actuelle.

Le nettoyage ne vise que la base effectivement créée et le répertoire absolu alloué par `mktemp`. Un refus de suppression reste un échec. Le message de réussite suit le nettoyage, et les écarts de comptes sont présentés comme à analyser. Le contrôle ne rejoue pas la sauvegarde dans la base en service.

Les options de restauration SQL suivent la [documentation PostgreSQL 17](https://www.postgresql.org/docs/17/backup-dump.html), consultée le 16 octobre 2026 : base vide issue de `template0`, `-X`, arrêt sur erreur. Les archives SQL doivent provenir d'une source de confiance ; leur contenu reste du code exécuté avec les droits du compte PostgreSQL.

## Tests des erreurs et exercice réel

`scripts/restoration.test.mjs` ajoute dix-huit cas exécutant réellement Bash, gzip, les empreintes et tar, avec Docker/SQL simulés. Ils couvrent succès, marqueur binaire, erreurs de comptage de chaque côté, manifeste absent/dupliqué/altéré, gzip invalide, fichiers absents, projet étranger, traversée et liens, rejeu refusé, création/suppression refusées et migrations absentes/inachevées. Le test refuse aussi un échec d'initialisation de Bash comme substitut à un refus métier valide.

`rtk npm run test:isolated:restoration` exerce les scripts versionnés de sauvegarde puis restauration avec de vrais `pg_dump`, `psql`, gzip, empreintes et tar. Le transport Compose est adapté vers deux conteneurs fixes de recette : PostgreSQL existant identifié par labels, tmpfs et port loopback, et un conteneur de fichiers temporaire, sans réseau, sans capacités, à racine en lecture seule et montage en lecture seule. Ce second conteneur sert des fichiers synthétiques ; il n'exécute pas l'API.

Le harnais refuse une base de recette occupée ou non migrée, clone son schéma dans une autre base temporaire et y crée les données synthétiques. La comparaison porte sur les données de neuf tables métier plus `_prisma_migrations`, et sur les définitions des contraintes, index, triggers et fonctions du schéma public. Les deux fichiers extraits sont comparés par empreinte aux octets originaux, pas seulement comptés.

Une seconde archive, de hash correct et contenant `SELECT 1`, est refusée car les tables attendues manquent. Ce cas n'utilise pas l'observateur de comparaison : c'est bien le script de contrôle qui rejette le schéma absent. Une archive altérée est également refusée. La source de fixture doit rester identique ; les quatorze compteurs de la base habituelle restent à zéro. Les bases de contrôle, la source clonée, le conteneur de fichiers et le dossier temporaire sont nettoyés. Les nettoyages sont tous tentés et leurs erreurs sont remontées avec l'échec initial, sans publier de rapport de réussite avant leur fin.

Le workflow CI configure cet exercice après les recettes navigateur isolées, puis l'archive comme artefact. Cette configuration n'est pas une preuve d'exécution GitHub/Linux ; les résultats présents sont locaux Windows/Node 24.11.1.

## Résultats du 16 octobre 2026

La suite d'outillage passe **72/72 en 26,02 secondes**, dont les dix-huit cas de restauration et la syntaxe des quatre scripts de déploiement/sauvegarde/restauration. Après choix explicite de `template0`, les **18 cas ciblés passent en 24,76 secondes**. L'exercice réel final passe en **23,843 secondes**, avec 32 migrations, neuf tables métier plus leur table de migration, schéma comparé et deux fichiers retrouvés. Le [rapport conservé et sa provenance](../preuves/2026-10-16-restauration/README.md) rattachent ces résultats aux empreintes des scripts ; source inchangée, quatorze compteurs à zéro et nettoyage complet. ESLint ciblé passe. Les suites API/frontend/navigateur et le build ne sont pas relancés pour ce lot d'exploitation, sans modification du code applicatif ou des migrations.

Le premier exercice réel révèle le marqueur binaire de `sha256sum` sous Windows ; il est pris en charge dans le script et la comparaison des fichiers du harnais. Le lint relève ensuite une levée d'erreur dans `finally` : elle est déplacée après le nettoyage pour conserver aussi l'erreur initiale. Ces échecs intermédiaires ne sont pas présentés comme des succès.

Le lint global termine sans erreur, avec le seul avertissement existant de `HorsePortrait` (`set-state-in-effect`), non modifié par ce lot. `format:check` global passe sur les fichiers couverts ; les Markdown sont exclus par la configuration du dépôt. Les liens et preuves du présent document sont contrôlés séparément.

## Limites conservées

Ce lot prouve une restauration technique locale de données et fichiers synthétiques. Il ne prouve pas une copie distante, un chiffrement hors site, la disponibilité des secrets/roles PostgreSQL dans un serveur neuf, un redémarrage applicatif, un basculement ou des objectifs RPO/RTO. Les durées de recette ne sont pas des objectifs de reprise.

`pg_dump` fournit un instantané SQL, mais le tar des uploads est pris séparément : la cohérence temporelle de la paire sous écritures concurrentes demande une procédure adaptée et un exercice supplémentaire. L'horodatage à la minute du script de sauvegarde ne protège pas encore deux lancements concurrents contre un écrasement. Les permissions, la rétention et les copies hors site doivent être vérifiées en exploitation. Une empreinte à côté de l'archive ne protège pas contre un attaquant capable de remplacer les deux.

Le contrôle générique vérifie les tables clés et l'état des migrations, pas chaque invariant métier ni chaque ligne de toute sauvegarde fournie. Le harnais ajoute la comparaison détaillée de sa fixture connue. Ni l'un ni l'autre ne remplace une recette applicative de la version restaurée. Aucun fichier applicatif, paiement, email ou serveur de production n'a été modifié pendant l'exercice.
