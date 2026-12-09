# Chargement de la vitrine et du planning familial — 7 décembre 2026

La recette a passé ses trois répétitions Chromium (157.0.8103.52) en 39,6 s. Chaque essai démarre dans un nouveau contexte mobile tactile à 375 × 812 px. L'interface est compilée puis servie par Vite Preview en HTTP sur la boucle locale, avec l'API, les données fictives et un rôle PostgreSQL restreint. Le navigateur applique une latence de 150 ms, un débit descendant de 200 000 octets/s et un débit montant de 93 750 octets/s. Le processeur conserve sa vitesse normale.

| Étape | Repère visible, médiane (min–max) | Requêtes relevées | Octets transférés | Dont JavaScript |
| --- | ---: | ---: | ---: | ---: |
| Première visite de la vitrine | 2 138 ms (2 105–2 376) | 35 | 377 212 | 158 427 |
| Rechargement de la vitrine | 1 586 ms (1 565–1 616) | 37 | 91 693 | 5 700 |
| Première ouverture du planning | 1 475 ms (1 404–1 523) | 9 | 91 440 | 72 868 |
| Retour au planning après l'accueil famille | 272 ms (271–279) | 1 | 778 | 0 |

Pour la vitrine, le chronomètre part de la navigation ou du rechargement et s'arrête après l'événement `load` et la vérification de visibilité du titre principal. Pour le planning, il part du clic sur « Réservations » et s'arrête à la visibilité du filtre. Les octets proviennent des entrées Resource Timing de même origine collectées après ce repère et l'attente de l'état `networkidle`. La mesure porte sur les entrées observables à cet instant. Des requêtes plus tardives peuvent échapper au relevé, notamment en navigation interne. Les compteurs de requêtes comprennent les entrées revalidées ou servies par le cache. [Définition de `transferSize`](https://developer.mozilla.org/en-US/docs/Web/API/PerformanceResourceTiming/transferSize)

Le fichier du calendrier représente 67 355 octets à la première ouverture. Sur la vitrine, les trois plus gros transferts de `/assets/` sont des modules JavaScript, suivis par deux fichiers de police. Le calendrier reste chargé à la demande. Les revalidations de la vitrine ont été mesurées sous Vite Preview. Le proxy de déploiement configure un cache immuable pour les ressources versionnées. L'essai ne mesure ni ce cache, ni le LCP, ni la réservation elle-même, ni une connexion cellulaire réelle. [Configuration du proxy](../../../docker/nginx/web.conf)

Depuis la racine du dépôt, sur le poste de recette avec Docker Desktop et Chromium disponibles, exécuter la commande suivante. Elle réinitialise la base de test dédiée. Les rapports sont écrits sous `test-results/performance/`.

```powershell
rtk proxy npm run test:isolated:e2e -- --seeded --performance --production-web --restricted-db --repeat-each=3
```

[Scénario Playwright](../../../playwright/performance/mobile.spec.js) · [Essai 1](essai-1.json) · [Essai 2](essai-2.json) · [Essai 3](essai-3.json)
