# ADR 069 — Correctifs et risque résiduel du 7 décembre 2026

## Contexte

Le contrôle npm actualisé trouve cinq paquets concernés : une entrée critique et quatre élevées. Ces compteurs incluent la propagation d’une même advisory dans plusieurs paquets ; ils ne représentent pas cinq vulnérabilités indépendantes.

## Décision

Les mises à jour autorisées conservent les versions majeures : `cross-spawn` passe de 7.0.6 à 7.1.2 et `react-router` de 7.18.2 à 7.18.7. Le minimum déclaré du routeur devient `^7.18.7`. Le lockfile reste la référence d’installation.

Les [avis cross-spawn](https://github.com/advisories/GHSA-w3gc-668g-rf8f) concernent notamment la construction de commandes Windows. La présence dans ESLint, cross-env et l’outillage Prisma justifie le correctif, sans démontrer une exécution de commandes à distance dans l’API. Equi Me utilise React Router côté navigateur ; les advisories réservées au rendu serveur ne prouvent pas une exposition de ce site. Le [cas de ralentissement du routage](https://github.com/advisories/GHSA-x8j4-g9rr-8j87) justifie aussi une validation des parcours côté client.

### Effect : risque conservé explicitement

Prisma 7.10.1 impose Effect 3.20.0 dans `@prisma/config`. L’[advisory GHSA-7589-6fvf-x4pw](https://github.com/advisories/GHSA-7589-6fvf-x4pw) porte sur les expressions régulières de `Schema.TemplateLiteral` appliquées à des entrées non fiables. Le correctif commence en 3.22.1 ; la version 3.22.6 a été examinée.

La lecture du module installé `@prisma/config/dist/index.js` retrouve des validations `Schema.Struct`, `String` et `decodeUnknownEither`, sans appel à `TemplateLiteral`. La CLI lit `apps/api/prisma.config.js`, une configuration locale. Les sources HTTP de l’application utilisent Zod et ne contiennent pas d’import d’Effect. Aucun chemin HTTP atteignant le constructeur vulnérable n’est identifié par cette inspection statique. Cela ne constitue pas une garantie générale de non-exploitabilité de toutes les commandes Prisma.

Les tentatives de remplacement transitif ne produisent pas un graphe npm reconnu comme valide : `npm ls` signale la contrainte exacte 3.20.0 non satisfaite. Une installation a aussi révélé l’absence d’Effect lors de la génération Prisma. Les remplacements et la dépendance directe temporaire ont été retirés. Aucune rétrogradation majeure de Prisma ni changement de gestionnaire de paquets n’est retenu.

Une exception **unique**, limitée à cet identifiant, est documentée dans `scripts/audit-ci.mjs`, avec réexamen au **21 décembre 2026**. L’audit brut reste en échec avec trois entrées élevées (`effect`, `@prisma/config`, `prisma`), correspondant à cette même advisory. Il ne faut pas annoncer zéro vulnérabilité. Le contrôle CI refuse toute autre advisory élevée ou critique, et refuse cette exception après son échéance. Un correctif compatible de Prisma ou une résolution transitive réellement reproductible permettra de la retirer.

## Tests et fiabilité des fixtures

La première régression API compte 790 réussites et deux échecs sur 792 tests. Les deux scénarios utilisent des dates fixes désormais passées : annulation du cours du 1er décembre et inscription bénévole du 20 novembre. Les refus métier sont cohérents et les fixtures sont corrigées pour rester futures. Les 112 tests ciblés passent, puis les 792 tests API passent sur 61 fichiers. Les contrôles temporels de production restent en vigueur.

L’image de recette construite avec le lockfile exact s’exécute sous Node 22.23.5 avec l’utilisateur non privilégié d’identifiant 1000. L’inspection locale retrouve Prisma et Effect dans l’image finale. La vérification confirme la disponibilité de PostgreSQL et Redis au premier démarrage puis après redémarrage, ainsi que deux sorties normales après SIGTERM. Le conteneur de recette est retiré. Le contrôle porte sur l’arrêt au repos.

Les résultats et limites complémentaires figurent dans le [cahier de tests](../cahier-de-tests.md). Les essais sont locaux, avec données fictives et services externes simulés. Ils ne constituent ni un déploiement des correctifs ni une acceptation utilisateur.
