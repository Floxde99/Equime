# ADR 011 — Réservation, absence et restitution d'une séance

- Statut : adopté pour les nouvelles réservations ; raccordement individuel décrit dans l'ADR 015.
- Date : 12 octobre 2026.
- Décision métier : toute absence annoncée avant le début rend la séance et libère place et cheval.

## Contexte

Une présence `excused` ne permettait pas de distinguer une absence annoncée à temps d'une justification enregistrée après le cours. Les places comptaient toutes les inscriptions, et le système ne conservait pas la distinction entre un débit et une inscription offerte par un administrateur.

Les inscriptions historiques sont exclusivement des données de démonstration, selon confirmation du porteur de projet. Aucun débit historique n'est supposé dans la migration.

## Décision

`CourseEnrollment.quotaDebited` conserve l'existence d'un débit pour la réservation active. `releasedAt` marque sa libération. La présence reste une information distincte. Les calculs d'occupation et les attributions n'utilisent que les inscriptions dont `releasedAt` est nul.

Les écritures de réservation, présence, annulation et attribution prennent un verrou PostgreSQL sur le cours dans la transaction. Les contrôles de capacité, de doublon, de statut et de date sont réévalués après ce verrou. Une série verrouille les cours dans l'ordre des identifiants, puis les chevaux et les contrats dans un ordre commun.

Avant le début, une absence libère la réservation, retire la monture et restitue uniquement un débit existant. Répéter l'opération ne produit aucun crédit supplémentaire. Après libération, une modification de présence ne réactive pas une réservation : une réinscription vérifie à nouveau les droits et la capacité, puis consomme une nouvelle séance. Une excuse enregistrée après le début par le personnel ne rend pas de séance.

L'annulation d'un cours applique la même restitution. L'annulation de série fonctionne depuis le parent ou un enfant et concerne les occurrences futures ouvertes ou en brouillon. Le statut `cancelled` envoyé seul par PATCH est dirigé vers cette opération métier. Une annulation mélangée à d'autres modifications est refusée pour éviter une écriture partielle.

## Conséquences et limites

La migration est additive ; elle ne supprime ni inscription ni historique de présence. Les fixtures créées directement en base n'imitent pas un débit. Les nouvelles réservations via le service mémorisent explicitement ce débit.

Le débit est désormais rattaché au contrat du cavalier : voir [ADR 015](015-debits-individuels-et-limites-scolaires.md). La saison publiée, les fermetures et l'expiration sont contrôlées par le moteur de réservation. Les échéances n'ajoutent aucun droit. Le retrait des anciennes opérations mensuelles et les paiements individuels des échéances restent à réaliser.

Le compteur historique `Horse.weeklyLoadHours` est diminué lors de la libération, avec un plancher à zéro. Son calcul par semaine réelle et l'exclusion des conflits entre cours et stages restent des travaux requis.

## Validation

Les tests d'intégration `bookingLifecycle.test.js` exercent les restitutions répétées et simultanées, la capacité concurrente, la réinscription, les inscriptions gratuites, les limites temporelles, l'annulation de cours et de séries, et l'impossibilité d'attribuer un cheval à une réservation libérée. Les suites historiques cours et attribution sont également exécutées sur PostgreSQL et Redis isolés.
