# Dernière place sous demandes simultanées — 13 novembre 2026

Douze comptes fictifs ont chacun un cavalier éligible et un contrat de dix séances. Le cours offre une seule place. La première vague donne une réponse HTTP 201 et onze réponses HTTP 409 pour capacité atteinte. Le test confirme une seule réservation active et un solde de neuf séances pour son contrat. Tous les autres contrats conservent dix séances.

Le premier inscrit signale son absence avant le cours. La seconde vague réunit les onze autres familles. Une seule obtient la place. Le premier contrat retrouve dix séances, la réservation historique est libérée et le nouveau contrat est le seul à neuf séances. Deux notifications d’inscription existent au total, une par réservation réussie. [Test d’intégration](../../../apps/api/src/tests/bookingLifecycle.test.js)

L’essai utilise l’API Express avec Supertest et les conteneurs PostgreSQL et Redis de recette. Le premier passage obtient les statuts HTTP attendus, puis échoue sur le chemin du message dans le test. Après correction, le fichier passe **48/48 en 31,63 secondes**. Les deux vagues prennent respectivement **599 ms** et **375 ms**. Ces durées couvrent l’ensemble des réponses de chaque vague sur la machine locale. Un essai prolongé, des cours distincts en parallèle et une mesure sur l’infrastructure cible restent à exercer.

```powershell
rtk proxy npm run test:isolated:api -- bookingLifecycle.test.js
```
