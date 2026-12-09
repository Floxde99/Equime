# Recette du devis familial — 16 octobre 2026

Deux captures originales, non retouchées, provenant de la recette locale isolée :

- [Desktop](devis-familial-desktop.png), viewport 1280 × 800, capture pleine page 1280 × 2856.
- [Mobile](devis-familial-mobile.png), viewport 375 × 812, capture pleine page 375 × 3108.

Scénario : « une famille souscrit pour deux cavaliers et conserve sa facture après rechargement », dans [booking-session.spec.js](../../../playwright/isolated/booking-session.spec.js). Commande exécutée : `rtk npm run test:isolated:e2e -- --grep "une famille souscrit pour deux cavaliers"`. Résultat : **2/2 en 22,1 secondes**, sans reprise. Captures inspectées sur les deux formats ; retour en haut de page avant capture pour que l'en-tête fixe ne masque pas le récapitulatif.

Les personnes, adresses, identifiants et saisons affichés sont des fixtures synthétiques ; les dates futures de saison ne sont pas la date de capture. Les UUID et comptes temporaires ne sont pas des données de clients. Le devis totalise 1 998,00 € pour deux engagements à 999,00 €, avec paiement annuel en dix et trois échéances selon le cavalier. L'échéancier familial regroupe les échéances dues à la même date ; il ne renouvelle pas les droits aux séances.

La capture est prise avant confirmation. Le test confirme ensuite, vérifie une facture groupée, deux lignes, dix échéances totalisant le montant attendu et la persistance après rechargement. L'image seule ne démontre donc pas cette persistance ; c'est l'exécution du test qui l'exerce. Stripe et SendGrid restent désactivés et aucune carte bancaire n'est utilisée.

Les fichiers sont copiés sans transformation depuis `test-results/isolated/`. [SHA256SUMS](SHA256SUMS) permet de vérifier qu'ils n'ont pas changé après cette copie ; ce manifeste n'est pas une signature ou un horodatage tiers. Le dossier complet et sa pagination imprimée restent à finaliser.
