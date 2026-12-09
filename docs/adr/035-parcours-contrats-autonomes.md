# ADR 035 — Parcours navigateur de contrats autonomes

## Contexte

Le scénario de souscription regroupait la configuration complète d'une saison, sa reprise/republication, deux engagements, une réservation/absence, deux paiements et une consultation admin dans un seul budget de trente secondes. Les derniers passages finissaient à 25/26 avec un dépassement à la consultation finale, sans refus métier identifié. Retirer les rechargements de login ne suffisait pas sur desktop.

## Décision

Le scénario est réparti en trois parcours : publication/reprise du calendrier ; souscription familiale et restitution après absence ; paiements partiels et consultation admin. Les assertions existantes sont conservées, dont les captures, la persistance après reload, la facture groupée, les échéances, les droits et le débordement horizontal. Aucun délai ni retry n'est augmenté.

Les deux parcours familiaux utilisent chacun un nouveau compte, une famille, deux cavaliers et une saison propres. Les calendriers de précondition passent par les services réels de création/tarif/publication. Le scénario de paiement crée ses engagements via un devis et une confirmation réels, avec leur empreinte ; il ne dépend pas du test de souscription UI. Ces préconditions ne sont pas présentées comme une preuve de passage par l'interface de publication dans ces deux tests.

Les ressources supplémentaires sont enregistrées pour nettoyage, y compris les saisons. Seuls PostgreSQL et Redis locaux de test sont utilisés ; Stripe/SendGrid restent désactivés.

## Preuves et limites

Les six tests ciblés passent, trois parcours sur desktop/mobile, en 1,5 minute. Le scénario paiement/admin passe ensuite seul sur desktop et mobile, deux tests en 24,8 secondes. La suite complète passe 30/30 en 2,9 minutes le 14 octobre 2026, avec quinze parcours sur desktop/mobile et sans hausse des délais ni reprises. ESLint ciblé, Prettier et `git diff --check` passent. Aucun code applicatif, schéma ou migration n'est modifié.

Ce découpage mesure des parcours bornés. Il ne démontre pas une optimisation des latences du produit ni une absence de panne future. La configuration réelle du club, les intégrations financières et la CI distante restent distinctes.
