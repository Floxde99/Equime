# ADR 023 — Inscription, facture et annulation des stages

Date : 13 octobre 2026. Statut : implémentation locale, validations dans le cahier de tests.

## Décision métier

Le club a confirmé : avant le début du stage, annuler la facture impayée ; si le paiement a déjà été reçu, conserver sa trace et traiter le remboursement manuellement. L'application n'effectue aucun remboursement Stripe.

## Mise en œuvre

Le verrou PostgreSQL sur l'événement sérialise inscription, annulation, modification, suppression et attribution de chevaux. L'inscription et sa facture sont créées dans la même transaction ; une erreur de facturation annule l'inscription. Les notifications et l'attribution automatique interviennent après commit : leurs erreurs sont journalisées sans transformer une inscription enregistrée en échec HTTP.

L'annulation vérifie la famille propriétaire et l'heure de début, relit l'inscription sous verrou, libère la place et retire la charge du cheval une seule fois. Elle verrouille ensuite la facture : une facture impayée devient annulée, une facture payée reste payée. L'administration conserve les inscriptions annulées et signale les paiements à rembourser manuellement. La famille consulte uniquement ses propres inscriptions, y compris après rechargement, et confirme l'annulation dans un dialogue.

Une session Checkout déjà ouverte peut être encaissée après l'annulation. Le traitement existant vérifie toujours l'identifiant de session, le montant, la devise, le compte, l'environnement et la facture ; le règlement d'une facture annulée liée à une inscription annulée est enregistré, sans réactiver celle-ci. Cela permet le traitement manuel du remboursement. Une nouvelle session ne peut pas être créée sur la facture annulée.

Après une annulation impayée sans session Checkout, une nouvelle inscription crée une nouvelle facture et conserve l'ancienne facture annulée. La ligne historique n'est plus liée à l'inscription réactivée. Une inscription ayant un paiement reçu ou une session Checkout reste bloquée pour éviter la réutilisation d'une facture à régulariser ; le message demande l'intervention du club.

Un PATCH valide l'état complet fusionné, interdit une capacité inférieure aux inscriptions actives et refuse les changements de dates ou tarif tant qu'il reste des inscrits. La suppression d'un événement ayant un historique d'inscriptions est refusée explicitement. Les champs texte facultatifs peuvent être effacés. L'interface transmet le tarif affiché et le serveur refuse l'inscription s'il a changé entre affichage et confirmation.

## Limites et suites

Le remboursement manuel est signalé mais ne dispose pas encore d'un registre permettant de saisir sa réalisation, son montant, sa référence et son auteur. Il faut ajouter ce suivi avant de permettre une réinscription après remboursement ou de calculer des recettes nettes. Aucun remboursement réel n'est testé.

L'événement conserve son historique, mais l'inscription réactivée ne constitue pas un journal de toutes ses transitions. Un journal métier durable et une outbox de notifications restent à prévoir. Les conflits entre cours et stages et la charge calculée par semaine restent hors de cette correction. Le verrou de l'événement empêche les doubles retraits au sein d'un stage, sans résoudre tous les conflits entre plusieurs événements.
