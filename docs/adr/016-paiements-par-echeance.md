# ADR 016 — Encaisser les échéances d'une facture familiale

Date : 13 octobre 2026. Statut : implémenté localement ; validation Stripe distante et exploitation restent à réaliser.

## Contexte

Le forfait annuel reste un engagement annuel, réglé en trois ou dix fois. La facture peut regrouper plusieurs enfants et les montants de leurs échéances à la même date. Les séances sont accordées à la souscription ; un encaissement ne doit jamais créer de nouveaux droits.

Le chemin historique de paiement portait sur le total de la facture. Il ne pouvait donc pas servir à encaisser une échéance sans solder prématurément le forfait.

## Décision

- Une cible de paiement est une facture sans échéancier ou une échéance précisément identifiée.
- Les routes `POST /client/invoices/:id/installments/:installmentId/{checkout,confirm-checkout,pay}` contrôlent la famille propriétaire et l'appartenance de l'échéance à la facture.
- Une facture avec échéancier refuse les anciennes routes de paiement global, y compris le service interne d'encaissement global. Aucun encaissement volontaire du solde intégral n'est proposé dans cette version.
- Chaque transaction verrouille d'abord la facture parent, puis relit la cible. Une échéance payée est idempotente avec le même PaymentIntent. Un second PaymentIntent distinct provoque un conflit demandant une vérification du club.
- Après paiement, le statut et la date d'échéance de la facture proviennent des échéances encore impayées. La facture devient payée seulement après la dernière. Les droits du cavalier restent identiques.
- La confirmation serveur et le webhook vérifient la session associée, le montant exact en centimes, la devise, le mode, l'environnement Stripe, la référence de facture et les métadonnées de cible. Le webhook vérifie également la signature et le compte Connect.
- Une session ouverte est réutilisée. Une session terminée avec paiement différé encore impayé bloque une seconde création. Une expiration ou un échec différé vérifié autorise une nouvelle génération de Checkout.
- La création utilise une clé d'idempotence déterministe par facture, cible et génération. Une erreur réseau ou un rollback local reprend la même clé. La session est enregistrée même en l'absence d'URL de redirection.
- Le réseau Stripe est appelé sous le verrou parent pour sérialiser les créations. Délai maximal du SDK : cinq secondes, sans reprise automatique ; délai maximal de la transaction : vingt secondes. C'est un compromis proportionné au club pilote, avec contention possible sur une même facture.
- La notification et le reçu par e-mail sont demandés après commit. Leur échec est journalisé sans transformer un encaissement réussi en échec de paiement. Un mécanisme durable de reprise des notifications n'est pas encore implémenté.
- Le paiement simulé garde exactement les mêmes transitions métier, mais reste limité aux environnements development/test sans Stripe.

## Interface

L'historique affiche le nombre d'échéances réglées et le montant de la prochaine échéance impayée. Le détail présente chaque date, montant, règlement et solde restant. Il permet de choisir une échéance impayée. Pendant l'appel de paiement, les autres actions de règlement sont désactivées. Les erreurs sont visibles et le détail provient du même cache que l'historique.

Le retour Checkout transporte l'identifiant d'échéance. La confirmation cesse dès que cette échéance est payée, sans attendre le règlement de toute la facture. L'attente reste bornée à deux minutes.

## Limites et vérifications restantes

Les tests utilisent des réponses Stripe simulées et une base PostgreSQL isolée. Ils ne prouvent pas l'encaissement réel, la livraison des webhooks, le fonctionnement d'un moyen différé ou le reçu SendGrid.

L'idempotence Stripe conserve les clés pendant au moins vingt-quatre heures. Une panne durable après création distante mais avant persistance exige une réconciliation avec Stripe avant nouvelle tentative après cette fenêtre ; cette récupération n'est pas automatisée. Il n'y a pas encore de journal durable des tentatives ni de remboursements automatiques. Les anciens moteurs de facturation mensuelle sont désormais retirés conformément à l'ADR 017 ; les seeds généraux restent à remplacer.

Les prélèvements automatiques aux dates configurées ne sont pas implémentés : l'échéancier expose les sommes à régler et le client déclenche chaque règlement Checkout.

## Références officielles

- [Idempotence Stripe](https://docs.stripe.com/api/idempotent_requests) : même clé et mêmes paramètres pour reprendre une création ; durée de conservation limitée.
- [Objet Checkout Session](https://docs.stripe.com/api/checkout/sessions/object) : montant, devise, référence, mode, environnement, statut de session et statut de paiement.

Les résultats effectivement exécutés sont consignés dans le cahier de tests et le suivi de fiabilisation.
