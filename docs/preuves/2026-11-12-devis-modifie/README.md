# Confirmer un devis modifié — 12 novembre 2026

Une famille de test choisit deux engagements annuels de 32 séances, payables en dix et trois fois. Le devis initial s’élève à 1 998 €. Avant la confirmation, le club reprend la saison, modifie la même offre à 30 séances pour 1 049 € et la republie. La confirmation de l’ancien devis renvoie HTTP 409. PostgreSQL ne contient alors ni contrat ni facture pour cette famille.

Avant le correctif, le nouveau récapitulatif affichait 30 séances alors que les deux menus conservaient les valeurs du tarif précédent. L’écart est reproduit sur ordinateur et mobile. Le formulaire actualise désormais le catalogue au refus et conserve les choix de la famille. Si la lecture du catalogue échoue, le formulaire reste utilisable et propose une nouvelle tentative. Dans les deux scénarios, la confirmation suivante renvoie HTTP 201. Elle produit deux engagements de 30 séances, conserve les modalités de paiement et émet une facture groupée de 2 098 €.

Le premier passage après correction réussit six cas sur huit. Les deux variantes de panne s’arrêtent pendant la préparation, car leurs saisons synthétiques se chevauchent. Une fois les années distinctes, les huit cas passent en 93,311 secondes sur ordinateur et mobile, sans saut ni reprise. Le test de panne simule HTTP 503 pour le catalogue. Les services de souscription et de republication utilisent PostgreSQL réel en recette, avec un compte API restreint. Le contrôle final retrouve zéro utilisateur, engagement, facture, saison et rôle temporaire. [Extrait du rapport Playwright](recette.json)

```powershell
rtk proxy npm run test:isolated:e2e -- --production-web --restricted-db --grep 'famille recalcule|famille souscrit pour deux|publier, reprendre et republier'
```
