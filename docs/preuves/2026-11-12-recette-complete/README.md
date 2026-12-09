# Recette navigateur complète — 12 novembre 2026

La suite isolée passe **82 scénarios en 538,290 secondes**, dont 41 sur ordinateur et 41 sur mobile. Aucun scénario échoué, sauté ou relancé. Le frontend est compilé en mode production. L’API démarre avec un compte PostgreSQL restreint sur une base jetable où les 34 migrations sont à jour. Le harnais vérifie que les sept opérations SQL privilégiées sont refusées.

Les tests couvrent notamment la récupération et la suppression de compte, les réservations et absences, les stages, les changements de monture, la facturation, la souscription et les deux variantes de reprise d’un devis modifié. Les cas Stripe s’appuient sur les scénarios de test de l’application. Le périmètre est local et utilise des comptes synthétiques. [Extrait du rapport Playwright](recette.json)

Après fermeture, les seize tables métier contrôlées et le compteur des rôles temporaires sont à zéro. Les ports de l’API et du frontend refusent les connexions. L’exécution affiche un avertissement de dépréciation du client PostgreSQL dans le harnais. Les intégrations réelles, la recette d’acceptation par le club et le déploiement cible restent à valider.

```powershell
rtk proxy npm run test:isolated:e2e -- --production-web --restricted-db
```
