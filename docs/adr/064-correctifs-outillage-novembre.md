# ADR 064 — Correctifs de l'outillage du 9 novembre 2026

Statut — correctifs et validations locales réussis, dont la recette navigateur complète du 10 novembre.

## Décision

L'autorisation de mises à jour correctives dans les versions majeures actuelles couvre aussi les dépendances de développement. Deux tentatives `npm update` échouent avec `ERESOLVE` autour du plugin React et de Vite, malgré des plages de pairs compatibles dans les rapports. Le lockfile conserve alors son empreinte `d8d73e2ed748780333fe7d23426aa3669e6c781a0c0bb829c29663df50007676`. Aucun `--force` ou `--legacy-peer-deps` n'est utilisé.

Les minimums déclarés sont alignés dans les deux workspaces : Vitest et coverage-v8 `^4.1.12`, Vite `^8.3.7`, plugin React `^6.3.0`. `rtk npm install --ignore-scripts` réussit, puis `rtk npm update baseline-browser-mapping brace-expansion browserslist fast-copy js-yaml source-map-js --ignore-scripts` réussit. Les scripts de dépendances ne sont pas lancés pendant ces installations ; la génération Prisma est vérifiée séparément par le harnais API.

Le lockfile final porte l'empreinte SHA-256 `37bf42bb7a107ab1d9a29034f1ce83213f07be87384d93dbefbb8138c2b00468`. Versions résolues : Vitest, coverage-v8 et mocker 4.1.12 ; Vite 8.3.7 ; plugin React 6.3.0 ; baseline-browser-mapping 2.11.35 ; brace-expansion 1.1.21 ; Browserslist 4.29.5 ; fast-copy 4.3.1 ; js-yaml 4.3.2 ; source-map-js 1.2.2.

## Vérification

L'audit complet npm termine avec quatre entrées faibles, zéro modérée, haute ou critique. Les quatre entrées sont deepmerge et sa propagation via @sendgrid/helpers, @sendgrid/client et @sendgrid/mail ; il ne s'agit pas de quatre vulnérabilités indépendantes. L'avis de prototype poisoning de deepmerge est [GHSA-gcqx-w48m-w2h4](https://github.com/advisories/GHSA-gcqx-w48m-w2h4). La proposition automatique de rétrogradation de SendGrid à 6.5.2 est une modification majeure et n'est pas appliquée.

`scripts/audit-ci.mjs` termine code 0, sans exception. Le code 1 de l'audit complet reste visible, car les avis faibles subsistent. Les **190 tests frontend sur 24 fichiers passent en 5,97 secondes**, avec Vitest 4.1.12. La suite API complète passe ensuite seule sur PostgreSQL/Redis jetables : **772/772 sur 59 fichiers en 542,53 secondes**, code 0. La génération Prisma 7.10.1 produit 46 fichiers JavaScript et les 32 migrations sont à jour. Les avertissements Node sur `shell: true` dans la chaîne de tests et pg sur les requêtes concurrentes restent visibles ; aucun délai n'est augmenté.

Lint global : zéro erreur, un avertissement existant dans `HorsePortrait`. Le contrôle Prettier des deux manifestes et du lockfile passe, ainsi que `git diff --check`. Après fermeture de l'API et sans build Docker concurrent, la suite d'outillage complète passe **103/103 en 48,238 secondes**, zéro échec ou saut. Les [résultats extraits des sorties terminales](../preuves/2026-11-09-correctifs-outillage/README.md) conservent leur portée : ils ne sont pas présentés comme des rapports originaux des runners. La reconstruction de l'image API est ensuite lancée.

## Image de recette

La première construction de la cible `prod` termine avec son résultat uniquement en cache. La relance avec `--load` exporte l'image locale `sha256:d61abb271aa2c834c0855c94b3cd90b186b7e2ca94ceb1a98bd11295262f3a67`. Les deux installations propres réussissent sous Node 22 et retrouvent quatre avis faibles. Prisma 7.10.1 génère 46 fichiers JavaScript dans le build.

Les 32 migrations sont appliquées à PostgreSQL de recette, redémarré sur tmpfs. Le contrôle local termine code 0 le 9 novembre en **23,123 secondes**. Il confirme l'empreinte du lockfile de l'image, la readiness PostgreSQL/Redis avant et après reprise, deux arrêts normaux par SIGTERM et la suppression du conteneur de recette. Des connexions refusées pendant le démarrage précèdent la readiness observée. L'exercice couvre un arrêt au repos. Le drain d'une écriture en cours et la sauvegarde complète demandent un exercice distinct.

## Limites et suites

Les preuves de l'ADR 061 restent associées au lockfile précédent. Le global navigateur du 9 novembre compte 49 réussites, 13 échecs et 16 non exécutés. La session du lancement suivant disparaît avant récupération d'un nouveau rapport. Le 10 novembre, l'absence de processus associé est vérifiée et la recette est relancée avec journal local. Le build production Vite 8.3.7 termine en 17,12 secondes. Les **78 cas passent en 362,490 secondes**, sans échec, saut ni reprise. Les quatorze tables métier contrôlées sont ensuite vides. La validation reste locale, avec Stripe et SendGrid simulés. [Rapport extrait et empreinte de l'original](../preuves/2026-11-09-correctifs-outillage/recette-2026-11-10.json)
