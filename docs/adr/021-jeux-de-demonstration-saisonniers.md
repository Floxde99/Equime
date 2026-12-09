# ADR 021 — Jeux de démonstration saisonniers

Date : 13 octobre 2026. Statut : implémentation locale, validation dans le cahier de tests.

## Problème

Les seeds conservaient un quota familial mensuel, des prix mensuels et des factures d'abonnement incompatibles avec les règles validées. Les inscriptions n'indiquaient pas le contrat réellement débité. Les cours générés par simple ajout de semaines traversaient les vacances. Une recette basée sur ces données ne pouvait pas vérifier le produit actuel.

## Décision

Les deux jeux utilisent une saison explicite 2026–2027 en zone B, les fermetures du référentiel partagé et trois trimestres de démonstration. Le club fictif choisit ses limites de trimestres et ses échéances ; elles ne sont pas présentées comme des dates officielles. Les prix annuels et trimestriels sont fictifs et explicites, sans conversion des anciens montants mensuels.

Les familles n'ont plus de formule ni de quota global attribués. Chaque cavalier reçoit un contrat annuel, chaque famille une facture groupée avec une ligne par contrat et trois ou dix échéances. La tarification réutilise la fonction de réduction métier, la numérotation son allocateur commun et la réservation le débit atomique de droits individuels. Le reste de la fixture construit les snapshots sans notifier ou appeler un prestataire de paiement.

Les occurrences sont sélectionnées dans le calendrier publié, hors fermetures, à l'heure de Paris. Un dossier incomplet reste visible pour démontrer sa régularisation, sans recevoir artificiellement une réservation. Les présences excusées de recette portent une libération et ne conservent ni débit ni cheval. Une même séance n'attribue pas deux fois le même cheval.

Le calendrier doit être actualisé avant toute réinitialisation après cette saison. Les seeds restent réservés à une base locale dédiée, avec confirmation explicite. Ils n'ont pas accès à la production ou à la préproduction distante.

## Conséquences et limites

Les anciennes factures mensuelles de fixture sont remplacées ; les tests qui utilisaient leur numéro codé en dur doivent être adaptés. Les identifiants, dates relatives et hashes changent entre deux exécutions : le RNG ne rend pas toute la base identique. Les fixtures ne prouvent ni la totalité des règles d'inscription ni la conformité comptable d'une facture réelle. Les stages et leurs paiements nécessitent encore leur propre vérification.

## Validation

`seedSchool.test.js` exécute chaque seed sur PostgreSQL isolé, inspecte calendrier, droits, factures et échéances, puis utilise le service d'absence pour vérifier la restitution idempotente d'un débit. `seedSafety.test.js` vérifie les cibles refusées. Les résultats complets sont consignés séparément des anciens tests navigateur.
