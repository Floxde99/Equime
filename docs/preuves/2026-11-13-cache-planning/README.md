# Cache du planning et réservations indépendantes — 13 novembre 2026

L’ancienne invalidation parcourait Redis avec `KEYS planning:*` et supprimait les clés trouvées. Une lecture SQL lancée avant une mutation pouvait écrire son ancien résultat après la suppression et le rendre visible aux lectures suivantes. Le correctif capture la révision avant le chargement. La mutation remplace cette révision en une commande. Les anciennes entrées expirent sous cinq minutes. Les fenêtres et les périmètres famille ou moniteur restent distincts.

Le test retient une lecture, invalide le cache puis libère cette lecture. Le chargement suivant retourne et mémorise la donnée actuelle. Le test d’intégration de création de cours vérifie aussi que le planning mis en cache avant la mutation affiche ensuite le nouveau cours. Le test de périmètre relit les plannings de deux familles et du club.

Un autre scénario verrouille la ligne d’un cours, observe l’attente de sa réservation dans PostgreSQL et réserve un autre cours avant de libérer le verrou. Les deux contrats se retrouvent chacun avec neuf séances. Les **78 tests des trois fichiers passent en 42,68 secondes** sur la recette locale. L’essai vérifie la concurrence et la cohérence fonctionnelles. La tenue sous charge prolongée et la consommation mémoire sur l’hôte cible restent à mesurer.

```powershell
rtk proxy npm run test:isolated:api -- bookingLifecycle.test.js core.test.js planningCache.test.js
```
