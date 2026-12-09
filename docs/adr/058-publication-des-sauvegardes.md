# ADR 058 — Sauvegardes simultanées et publication par manifeste

Date : 16 octobre 2026. Statut : implémenté et exercé localement, sans transfert distant réel.

## Problème et preuve initiale

Le nom à la minute de `backup-instance.sh` partageait les mêmes fichiers temporaires et finaux entre deux exécutions. Deux processus Bash au même horodatage reproduisent une erreur `mv` sur le `.part` disparu et une paire unique au lieu de deux. Le SQL était publié avant le tar : API arrêtée, erreur de lecture de fichiers ou erreur d'empreinte pouvaient laisser une archive isolée et parfois un manifeste incomplet. La rotation pouvait ensuite intervenir malgré une sauvegarde incomplète. Le lecteur automatique choisissait le SQL le plus récent avant de vérifier si sa paire était publiée.

Les dix-huit premiers tests du producteur donnent **3 succès et 15 échecs** sur l'ancien script. Après la première correction, **17/18** passent : un gzip de texte sans entrée d'archive peut être accepté comme une liste vide par l'outil tar local. Ce dernier cas est corrigé et un répertoire d'uploads réellement vide reste accepté grâce à son entrée racine `./`.

## Décision

Chaque exécution crée un dossier privé unique avec `mktemp`, dans la destination de sauvegarde. Son identifiant comprend les secondes et le suffixe alloué exclusivement. SQL, fichiers et manifeste sont préparés dans ce dossier, sans réutiliser les noms d'un autre processus. gzip et le contenu des fichiers sont contrôlés avant publication. Le contrôle des chemins/types d'archives est partagé dans `backup-files.sh` avec le lecteur de restauration : pas de règles divergentes entre production et extraction.

La publication utilise des liens physiques exclusifs `ln -T`, sans option de remplacement. Le dossier de préparation étant dans la destination, les fichiers partagent le même système de fichiers. Un nom déjà présent fait échouer l'opération sans modifier les données antérieures. Les deux archives sont liées d'abord et le manifeste en dernier ; celui-ci est le marqueur de paire publiée. Les trois fichiers ne sont pas renommés par une opération atomique unique : les lecteurs doivent respecter ce marqueur. Les fichiers gardent leurs permissions privées issues de `umask 077`.

Sur échec avant le marqueur, le nettoyage ne retire que les destinations identiques par inode aux fichiers préparés par cette exécution. Il ne supprime pas un fichier étranger ayant provoqué une collision. Après publication complète, une erreur ultérieure, notamment de copie distante, conserve la paire locale exploitable. Le répertoire de préparation est nettoyé et un échec de nettoyage n'est pas annoncé comme une sauvegarde terminée.

`restore-check.sh` ignore en recherche automatique un SQL sans manifeste ou sans archive de fichiers. Il conserve les vérifications d'empreinte et ne traite pas la présence d'un manifeste comme une authentification du dump. Les anciens noms à la minute restent lisibles. La variable de processus `BACKUP_DIRECTORY` permet de partager une destination personnalisée entre producteur et lecteur ; l'argument explicite du producteur ou du lecteur reste prioritaire.

Le projet Compose et les identifiants PostgreSQL sont validés ; une lecture Compose échouée n'est plus remplacée par le projet `equime`. L'API de stockage doit être active avant le dump. La rétention accepte un entier de 1 à 3650 jours. Elle ne commence qu'après publication et éventuelle copie distante réussies, cible les anciennes paires complètes de ce projet et retire d'abord leur manifeste. Elle ne supprime ni fichiers arbitraires partageant seulement un préfixe, ni liens symboliques, ni préparations d'un autre processus. Les anciennes paires restent présentes après un échec de production ou de transfert.

La copie distante configure trois `rclone copyto --immutable`, SQL puis fichiers puis manifeste. Elle évite le parcours global de la destination locale, qui pourrait inclure les préparations d'autres processus. `--immutable` demande le refus d'un remplacement distant différent ; cette option est documentée par [rclone](https://rclone.org/commands/rclone_copyto/), consulté le 16 octobre 2026. Les appels sont seulement simulés dans les tests de ce lot ; ni compte distant, ni chiffrement, ni persistance des objets distants ne sont vérifiés.

## Validation locale

Les **93 tests d'outillage passent en 29,33 secondes** : dix-neuf tests du producteur, vingt du lecteur et les contrôles CI/déploiement antérieurs. Les deux processus du test de concurrence sont de vrais processus Bash, avec horloge identique et barrière avant libération des dumps ; Docker et rclone y sont simulés. Les cas couvrent présence de l'API, erreurs du dump/tar/hash, erreur à la deuxième ou troisième publication, collision préexistante, transferts refusés, manifeste distant en dernier, rétention bornée et uploads vides. Les tests du lecteur ajoutent dump plus récent sans manifeste et gzip sans entrée exploitable.

La commande **`rtk npm run test:isolated:restoration`** est renforcée : deux vrais `pg_dump` et deux vrais tar de fichiers synthétiques sont lancés au même horodatage gelé, avec une barrière prouvant qu'aucun fichier final n'est publié avant leur libération. Les deux paires ont des noms différents et sont restaurées chacune dans une base temporaire. Pour chacune, neuf tables métier plus `_prisma_migrations` (32 migrations), les définitions du schéma et deux fichiers sont comparés à la source. Le transport Compose reste adapté vers PostgreSQL de recette et un conteneur de fichiers sans réseau ; ce dernier n'est pas le serveur API.

La recette finale passe en **28,222 secondes**, du **16 octobre 2026 à 14:34:25.923 UTC au 16 octobre à 14:34:54.145 UTC**. L'heure gelée dans les noms de sauvegarde est une condition du test, pas son horodatage réel. Les archives sans schéma et altérées sont refusées ; la source reste identique. Les quatorze compteurs de la base habituelle restent à zéro et les bases, conteneur et dossier temporaires sont nettoyés. Le [rapport conservé](../preuves/2026-10-16-publication-sauvegardes/README.md) identifie les quatre scripts, y compris le contrôle partagé, par empreinte. Aucune nouvelle suite API/frontend/navigateur ni build applicatif n'est exécuté pour ce lot de scripts sans modification de l'application ou des migrations.

Le lint global termine sans erreur, avec l'avertissement existant `HorsePortrait` (`set-state-in-effect`) non modifié. Le contrôle de format global passe sur les fichiers couverts ; les Markdown sont exclus par le dépôt et leurs liens sont contrôlés séparément. `git diff --check` passe. Un contrôle indépendant constate zéro base temporaire et les deux seuls conteneurs habituels de recette.

## Limites

Le système de fichiers de sauvegarde doit supporter les liens physiques et les options GNU utilisées. Une absence de support doit faire échouer la sauvegarde ; aucun remplacement non exclusif n'est ajouté comme repli. Les permissions doivent être contrôlées sur l'hôte cible ; les preuves actuelles sont Windows/Node 24.11.1 et Git Bash, pas une exécution distante Linux de la CI.

Une interruption non interceptable peut laisser un dossier caché ou des archives sans manifeste : le lecteur les ignore, mais leur nettoyage administratif reste à cadrer. La rotation d'une archive déjà sélectionnée par un autre processus peut faire échouer sa copie avant mise en zone privée ; elle ne justifie pas un succès de restauration. Aucune protection contre la modification privilégiée de l'archive et du manifeste ensemble n'est revendiquée.

La cohérence temporelle de SQL et fichiers pendant des écritures applicatives concurrentes reste distincte : ce test utilise une source synthétique stable. Copie hors site réellement vérifiée, restauration sur serveur neuf, redémarrage applicatif, bascule et objectifs RPO/RTO restent ouverts. La durée de ce petit exercice n'est pas un objectif de reprise.
