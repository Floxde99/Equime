# Recette des données de démonstration du 10 novembre 2026

Le premier lancement s'arrête lors de la génération des événements. Le concours et le stage utilisent le même moniteur le 20 décembre 2026. Après correction, les cinq tests d'intégration de `seedSchool.test.js` passent en 27,71 secondes. Le nouveau cas relit la programmation dans PostgreSQL et vérifie le report du concours au 27 décembre. [ADR 065](../../adr/065-conflit-calendrier-demonstration.md)

La relance complète sur frontend compilé et données synthétiques termine code 0. Les seize cas réussissent au premier essai en 48,177 secondes. Le rapport extrait contient les seize résultats, l'empreinte du rapport original, celle du lockfile et celle du générateur corrigé. [Rapport extrait](rapport-extrait.json)

Une lecture PostgreSQL après fermeture retrouve à zéro les utilisateurs, familles, cavaliers, cours, inscriptions, événements, participations, saisons, chevaux, factures, engagements, offres, formules et espaces. Le contrôle porte sur la base jetable et ses quatorze tables métier comptées.
