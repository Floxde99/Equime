# ADR 012 — Numérotation des factures en concurrence

Date : 12 octobre 2026.

## Contexte

Les factures manuelles et celles des stages partagent une numérotation `FAC-année-compteur`. Une lecture du dernier numéro suivie d'une insertion ne protège pas contre deux créations simultanées. Les tests isolés reproduisent une violation d'unicité et une inscription de stage dont la facturation retourne silencieusement `null`. Un suffixe non numérique produit aussi un numéro `0NaN` ; un tri lexical ne représente plus l'ordre numérique au-delà de 9999.

## Options

- Réessayer les insertions après une collision : possible mais plus difficile à distinguer des collisions sur l'inscription de stage.
- Ajouter une table de compteurs : nécessite une migration et une reprise du compteur historique.
- Sérialiser l'allocation annuelle avec un verrou transactionnel PostgreSQL : compatible avec la base actuelle et sans migration.

## Décision appliquée localement

Tous les créateurs de factures passent par `nextInvoiceNumber`, dans la transaction qui insère la facture. Le helper acquiert un verrou consultatif transactionnel par année, puis recherche le maximum numérique des seuls numéros correspondant entièrement au format attendu. Le verrou reste détenu jusqu'au commit ou rollback. Les suffixes non numériques sont ignorés et le compteur continue au-delà de quatre chiffres.

La contrainte unique sur le numéro est conservée. Lors d'une collision `P2002` sur la facturation d'un stage, seule l'existence effective d'une facture pour la même inscription autorise un retour idempotent. Toute autre collision est propagée.

## Conséquences et limites

Les allocations d'une même année sont sérialisées. Le verrou fonctionne entre processus partageant PostgreSQL, sans dépendre de Redis. La transaction doit rester courte ; un timeout est une erreur explicite et ne doit pas être masqué. Les scripts ou imports créant directement des factures doivent également respecter ce protocole.

Cette correction ne transforme pas les brouillons en documents comptables définitifs : la numérotation à l'émission, les instantanés des mentions et les règles de suppression restent à traiter dans un chantier distinct. Le modèle mensuel existant n'est pas validé par ce changement ; les futurs contrats doivent être individuels par cavalier, avec facturation familiale groupée et échéancier indépendant de l'engagement.

## Validation

Les quatre tests de `apps/api/src/tests/billingConcurrency.test.js` passent sur PostgreSQL isolé : dix créations simultanées, dépassement de 9999 avec suffixe non numérique, deux inscriptions de stage distinctes simultanées et double traitement de la même inscription. Trois tests échouaient avant correction. Aucun service de production n'a été contacté.
