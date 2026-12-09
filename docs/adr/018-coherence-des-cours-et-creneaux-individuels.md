# ADR 018 — Cohérence des cours et créneaux individuels

Date : 13 octobre 2026. Statut : implémentation locale ; résultats dans le cahier de tests.

## Problème

Le schéma PATCH validait chaque champ indépendamment. Une heure de début pouvait dépasser la fin conservée ; un niveau minimum pouvait dépasser le maximum conservé. Deux PATCH valides séparément pouvaient aussi produire ensemble une durée négative. La capacité et les niveaux n'étaient pas confrontés aux inscriptions actives. Les réservations de cours distincts n'excluaient pas les chevauchements d'un même cavalier.

## Décision

La modification verrouille la ligne du cours, relit son état et valide la fusion avec les seuls champs transmis. Le schéma partagé d'état complet vérifie les dates et niveaux ; les valeurs par défaut restent réservées à la création. La capacité ne peut pas devenir inférieure aux inscriptions actives. Un cours réservé ne peut pas être masqué en brouillon ni devenir incompatible avec les niveaux de ses cavaliers. Une référence de moniteur modifiée doit désigner un compte de personnel disponible.

Le déplacement d'une séance inscrite reste possible avant son début, dans une saison ouverte et dans les limites des contrats effectivement débités. Le contrôle porte sur le contrat d'origine, sans transférer le débit vers un nouveau contrat. Il ne change pas les soldes. Une séance avec des chevaux attribués doit être annulée puis recréée pour changer ses horaires : ce parcours restitue les droits et libère les chevaux. Une correction de durée ne doit pas fausser leur charge ni déplacer une attribution sans contrôler ses conflits.

L'ordre des verrous est cours, puis cavaliers par identifiant, puis contrat lors du débit. Chaque réservation relit le dossier du cavalier après acquisition du verrou, puis recherche une inscription active dont les horaires se chevauchent. Deux demandes simultanées sur des cours différents ne peuvent ainsi inscrire le même cavalier aux deux créneaux. Le forçage admin ne contourne pas cette contrainte physique. Des séances adjacentes restent possibles ; une réservation libérée ne bloque plus un créneau. Les déplacements utilisent le même verrou individuel. La liste des cours réservables exclut les conflits par cavalier, tout en gardant le contrôle serveur comme autorité.

Après un changement effectif de lieu ou d'horaires, chaque famille inscrite reçoit au plus une notification pour l'opération, même si plusieurs enfants participent. Le canal utilise la préférence existante des notifications de cours. Une notification échouée est journalisée sans transformer une modification enregistrée en erreur HTTP. Le planning est invalidé.

## Limites et suites

Ce changement ne prouve pas l'absence de conflit entre cours et événements, ni la charge hebdomadaire réelle des chevaux. Les contraintes de moniteur partagé, la concurrence de création dans un même espace et les modifications de profil après inscription restent à consolider. Les notifications ne disposent pas encore d'une boîte d'envoi durable. Une évolution du déplacement des cours avec chevaux devra contrôler les occupations et recalculer la charge dans la même transaction, avant de remplacer la procédure d'annulation et de recréation.

## Validation

Les tests d'intégration couvrent les dates et niveaux partiels invalides, le renommage, les inscriptions libérées, la baisse de capacité, les références de moniteur, la protection des engagements et des chevaux, les PATCH concurrents, la concurrence inscription/capacité, les chevauchements individuels, les séances adjacentes et les notifications familiales. Les résultats exécutés, les scénarios navigateur et leurs limites sont consignés dans le cahier de tests.
