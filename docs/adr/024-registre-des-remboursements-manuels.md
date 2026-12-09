# ADR 024 — Registre des remboursements manuels de stages

Date : 13 octobre 2026. Statut : implémentation locale.

## Problème

Le signalement introduit par l'ADR 023 ne permettait pas de consigner un remboursement réalisé. Une inscription payée annulée restait bloquée pour toute réinscription et les encaissements bruts incluaient des sommes rendues à la famille.

## Décision

Le club rembourse par son moyen habituel. Une action exclusivement administrative enregistre ensuite le remboursement intégral, une référence interne, le jour réel de l'opération et l'auteur. L'interface exige une confirmation explicite que l'argent a déjà été rendu ; le bouton ne provoque aucun appel Stripe ni transfert de fonds.

`InvoiceRefund` possède une facture unique, un montant positif, une date civile, une référence et un auteur. Le montant est celui de la facture, imposé par le serveur. La facture doit correspondre à une inscription annulée et être intégralement payée, sans échéancier ni autres lignes. La date ne peut précéder le paiement ni être future, selon le calendrier Europe/Paris. Le verrou événement puis facture sérialise la consignation avec annulation, réinscription et encaissement. Deux demandes identiques produisent le même enregistrement ; des informations contradictoires sont refusées.

La facture originale conserve son statut payé, sa date, son montant TTC et sa référence de paiement. Après remboursement consigné, une nouvelle inscription crée une nouvelle facture, y compris lorsque l'ancienne avait une session Checkout. L'ancien remboursement reste lié à l'ancienne facture. Un webhook répété sur le paiement original demeure idempotent.

Le dashboard distingue encaissements bruts, remboursements réalisés et solde net du mois. La date du remboursement détermine son mois, même lorsque le paiement est antérieur. Un solde mensuel négatif est possible et n'est pas artificiellement ramené à zéro. Les bornes mensuelles des paiements utilisent désormais Europe/Paris, indépendamment du fuseau du serveur.

Les détails de facture, l'export CSV et le PDF indiquent le remboursement sans réécrire les montants et taxes d'origine. Le CSV neutralise les références pouvant être interprétées comme des formules par un tableur.

## Migration et limites

La migration crée une table sans modifier les factures ni inventer un remboursement historique. Elle est exécutée uniquement sur PostgreSQL jetable pour la validation locale. La relation facture supprime ses remboursements lors du nettoyage des fixtures ; aucune suppression de facture payée n'est proposée dans l'application. L'auteur doit être conservé, y compris sous son compte anonymisé.

Ce registre est une preuve d'enregistrement manuel, pas une confirmation bancaire indépendante. Il ne produit pas d'avoir comptable et ne conclut pas à une conformité fiscale. Les remboursements partiels, la rectification d'une saisie, le journal de toutes les transitions et le rapprochement avec Stripe restent à traiter. L'export existant reste filtré par date d'émission de facture : un journal autonome filtré par date de remboursement est encore nécessaire pour une extraction mensuelle exhaustive des mouvements. Les instantanés immuables des identités sur les factures restent également un chantier distinct.
