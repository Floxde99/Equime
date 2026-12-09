# Régression navigateur après mise à jour des dépendances — 7 décembre 2026

La suite passe **94 scénarios en 361,702 secondes**, 47 sur ordinateur et 47 sur mobile. Aucun échec, saut ou résultat instable. Le frontend est compilé en mode production, les 34 migrations de la base PostgreSQL isolée sont à jour et les sept contrôles SQL privilégiés sont refusés au compte de l’API.

```powershell
rtk proxy npm run test:isolated:e2e -- --production-web --restricted-db
```

Le lancement interrompu avait laissé des fixtures. La tentative de reprise a détecté un doublon de signalement et une saison publiée en conflit. Avant la relance réussie, une requête locale comptait encore un incident et dix contrats fictifs. L’initialisation corrigée a vidé ces données. Les deux scénarios passent sur les deux profils. Après fermeture, les ports du frontend et de l’API refusent les connexions. Les compteurs des comptes, cavaliers, chevaux, cours, inscriptions aux cours et stages, factures, événements financiers, incidents, contrats, inscriptions bénévoles et rôles temporaires sont à zéro.

Le rapport original est écrit dans `test-results/isolated/report.json`. Son empreinte SHA-256 est `36d08d3dabc58ede59697472fd9ca3a7d808ba2df21c75a5fc73c839df7d89cf`. L’empreinte du `package-lock.json` de ce passage est `0ab09e58389c5fa5913061b67e27c02a260460948354ef907dac8e56dddc845c`. L’exécution commence le 7 décembre 2026 à 13 h 16 UTC.

Cette preuve couvre Chromium local et les données fictives. Les résultats d’acceptation humaine, l’exécution GitHub et la préproduction restent à consigner. Le risque résiduel Effect est suivi séparément. [ADR 069](../../adr/069-correctifs-dependances-decembre.md)
