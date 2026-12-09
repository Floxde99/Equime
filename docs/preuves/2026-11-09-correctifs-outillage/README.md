# Correctifs d'outillage — preuves locales du 9 novembre 2026

[Résultats extraits](resultats-extraits.json) des commandes réellement terminées sur le lockfile `37bf42bb…`. Ce fichier est une transcription structurée des sorties terminales, pas un rapport original Vitest/Node Test Runner. Il permet de conserver clairement la portée, le code de sortie et les limites des observations.

API : 772/772 ; frontend : 190/190 ; outillage : 103/103. Audit complet : quatre entrées faibles de la chaîne SendGrid/deepmerge, aucune modérée/haute/critique. Le contrôle CI passe sans exception, tandis que l'audit complet conserve son code 1 à cause des avis faibles. Lint sans erreur, avertissement existant de `HorsePortrait`.

La recette SQL utilise le projet Compose `equime-cda-tests` avec PostgreSQL et Redis jetables. Les tests d'outillage utilisent des processus et fichiers réels, avec des doubles pour Docker, les transferts et le déploiement. La restauration distante reste à exercer. Voir [ADR 064](../../adr/064-correctifs-outillage-novembre.md).

Le résultat du contrôle de l'image reprend le JSON émis par `scripts/test-isolated-api-container.mjs`. La commande termine code 0 après 23,123 secondes. Les vérifications portent sur l'empreinte, la readiness, deux arrêts SIGTERM et la reprise au repos. [Résultat du conteneur](conteneur.json)

Le 10 novembre, la recette du frontend compilé termine code 0 en 362,490 secondes. Playwright exécute 39 cas desktop et 39 cas mobile, tous réussis au premier essai. L'extraction conserve les 78 résultats et l'empreinte du rapport Playwright d'origine. Après fermeture, une lecture SQL retrouve quatorze tables métier de recette vides. [Résultats navigateur extraits](recette-2026-11-10.json)
