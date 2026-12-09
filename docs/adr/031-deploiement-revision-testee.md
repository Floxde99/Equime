# ADR 031 — Déployer la révision testée

## Contexte

Après les tests, les jobs de déploiement exécutaient `git pull --ff-only` sur le serveur. Si la branche avançait entre-temps, une révision différente de celle du pipeline pouvait être construite. La concurrence des jobs ne figeait pas la tête distante.

## Décision

Chaque job obtient les scripts depuis son checkout CI et transmet le SHA complet `github.sha` au serveur. Il envoie le helper sur stdin SSH, afin de ne pas dépendre de sa présence dans la version précédente. Le helper valide environnement/SHA, prend un verrou non bloquant sur le checkout, refuse les modifications locales, récupère le commit exact puis effectue un checkout détaché. Aucun reset ou nettoyage des fichiers locaux n'est ajouté.

Le verrou couvre préparation, sauvegarde, build et démarrage. Le script final exige le SHA attendu et contrôle HEAD ainsi que la propreté du checkout avant toute sauvegarde ou commande Docker. Les approbations GitHub et les dépendances de jobs existantes sont conservées.

## Validation et limites

Le 14 octobre 2026, les 53 tests d'outillage passent : 39 d'audit et 14 de déploiement. Bash exécute les vrais scripts copiés dans des fixtures temporaires ; Git, Docker, curl et flock sont simulés. Les cas contrôlent la révision récupérée, l'ordre des opérations, les SHA invalides, le checkout modifié, le verrou occupé, l'échec du fetch et la garde finale avant reconstruction. La syntaxe Bash passe.

Le premier lancement rencontre une erreur MSYS de permission dans le sandbox Windows. La relance autorisée passe. Le harnais vérifie aussi que Bash démarre normalement pour ne pas compter cet échec système comme un refus métier réussi.

Aucun SSH, fetch réel, changement de branche du dépôt utilisateur, sauvegarde, déploiement ou migration distante n'est exécuté. La disponibilité de flock et ses garanties sur le filesystem du VPS restent à vérifier. Les images restent reconstruites sur le serveur : la révision du code est figée, pas l'identité binaire des images. Le rollback des données, la readiness et les sauvegardes hors site restent des chantiers distincts.
