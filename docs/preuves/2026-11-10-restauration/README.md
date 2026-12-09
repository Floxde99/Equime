# Exercice local de restauration du 10 novembre 2026

`rtk npm run test:isolated:restoration` termine code 0 en **49,056 secondes**. Le rapport est copié depuis la sortie JSON du harnais, avec les empreintes des cinq scripts exécutés. [Rapport local](rapport-local.json)

Le harnais restaure deux paires publiées après arrêt et reprise du conteneur de fichiers synthétiques. Il vérifie 32 migrations, dix tables dont la table des migrations, deux fichiers, ainsi que les contraintes, index, triggers et fonctions. Il refuse une maintenance concurrente et deux archives invalides, conserve la source et supprime ses ressources temporaires. Le test vise le transport local de recette. L'arrêt du conteneur de fichiers et le drain d'une écriture métier par l'API sont des exercices distincts.
