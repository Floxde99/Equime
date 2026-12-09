# ADR 017 — Retirer le modèle mensuel historique

Date : 13 octobre 2026. Statut : implémentation locale, validations consignées dans le cahier de tests.

## Contexte

Les engagements annuels et trimestriels par cavalier, leurs droits et leur facture familiale sont disponibles. L'ancien modèle familial pouvait encore créer des quotas « séances par semaine × quatre », générer une facture indépendante chaque mois et publier un prix mensuel. Ces opérations contredisaient les règles confirmées du club.

## Décision

Le moteur de souscription familiale et la génération mensuelle sont retirés du service. Les anciennes routes, derrière leurs contrôles d'authentification et de rôle, répondent 410 avec un message indiquant le parcours saisonnier. Elles ne lisent pas un prix pour facturer, ne créent aucun contrat ou facture et ne modifient pas les quotas. Le frontend n'appelle plus ces routes.

Une formule décrit son nom, sa présentation, sa cadence et son activation. Son tarif et ses droits sont définis explicitement dans les offres de saison. La création et la modification d'une formule refusent désormais un prix mensuel transmis par une ancienne interface.

Les colonnes historiques `SubscriptionPlan.priceCents`, `Family.subscriptionPlanId` et `Family.sessionQuota` sont conservées pour éviter une suppression arbitraire des données. Le prix historique n'est ni converti en prix annuel ni exposé comme tarif opérationnel. Sa valeur par défaut devient zéro pour les nouvelles formules ; seule une offre saisonnière publiée permet d'afficher un prix. Les droits de réservation proviennent exclusivement des contrats.

Le catalogue public regroupe les offres des saisons publiées encore valables. Les formules inactives, brouillons, saisons expirées et trimestres terminés sont exclus. Chaque offre présente le prix total par cavalier, les dates d'engagement, le nombre de séances et les modalités de paiement. Aucun libellé « prix par mois » n'est conservé.

Une facture ponctuelle exige des prestations explicites : libellé, quantité et prix unitaire TTC. Elle n'utilise plus automatiquement une formule familiale ni une réduction basée sur les profils. Le formulaire sélectionne une famille par son nom, permet plusieurs prestations et affiche le total. Ces factures n'accordent aucun droit aux séances.

Le tableau de bord mesure les encaissements du mois : factures sans échéancier réellement réglées et échéances effectivement payées. Il ne compte pas à nouveau le forfait entier quand sa dernière échéance est réglée. Le nombre de factures entièrement payées reste un indicateur distinct.

## Conséquences et limites

Un client utilisant une ancienne API obtient une réponse explicite plutôt qu'une opération commerciale incorrecte. Les nouveaux engagements passent par le devis serveur et le contrat de chaque cavalier.

Les anciens seeds et les scénarios qui en dépendent restent à remplacer. Aucun seed général n'a été exécuté sur la base du projet. Les prix de démonstration ne constituent pas les tarifs réels du club.

Le retrait du moteur mensuel ne termine pas les contrôles comptables : identité des parties figée sur facture, reprise durable des encaissements, remboursements, gestion des impayés et réconciliation externe restent à consolider.

## Validation

Les tests vérifient l'absence d'écriture via les anciennes routes, leurs autorisations, les factures manuelles, le refus des montants hors limite, la création des formules sans ancien prix et le filtrage du catalogue. Les parcours navigateur couvrent les offres publiques et la saisie explicite d'une facture à plusieurs prestations. Les résultats réellement exécutés et les défauts révélés pendant ces parcours sont consignés dans le cahier de tests.
