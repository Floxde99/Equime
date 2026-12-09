# ADR 014 — Engagements par cavalier et facture familiale

Date : 13 octobre 2026. Statut : implémentation locale ; réservations raccordées dans l'ADR 015 et paiements par échéance dans l'ADR 016.

## Contexte

La famille peut inscrire plusieurs enfants ayant chacun leur formule. L’engagement annuel reste annuel avec paiement en dix ou trois fois. Un engagement trimestriel porte sur un des trois trimestres scolaires configurés par le club. Les droits sont calculés pour la saison, sans renouvellement à chaque échéance. Les rattrapages expirent à la fin de cette saison.

Le modèle historique, formule et quota mensuel sur `Family`, ne porte pas ces règles. Les données existantes sont uniquement des démonstrations ; aucun débit historique ne peut être déduit de leur présence.

## Options

1. Multiplier le quota familial par le nombre d’enfants : rejeté, car les droits resteraient transférables entre enfants et la période d’engagement serait perdue.
2. Émettre une facture indépendante à chaque paiement : rejeté, car cela confond échéance et engagement et contredit la facture familiale du forfait.
3. Conserver un contrat individuel avec instantané et une facture familiale comportant ses lignes et échéances : retenu.

## Décision

`RiderContract` porte le cavalier, la saison, l’offre, la période d’engagement, les dates d’expiration, le prix initial, la réduction appliquée, le net, la cadence et les droits aux séances. Ces valeurs sont figées à la souscription : une modification ultérieure du nom de formule ou des réductions ne réécrit pas le contrat.

Un devis est calculé côté serveur à partir des cavaliers appartenant à la famille authentifiée et des offres actives d’une saison publiée. Aucun prix, quota ou pourcentage transmis par le client n’est accepté. La confirmation contient le total et l’empreinte SHA-256 du récapitulatif complet ; le serveur le recalcule et refuse un changement de droits, de dates ou de prix. Cette empreinte sert à détecter les changements, pas à autoriser l’accès.

Une transaction verrouille la saison puis la famille, vérifie les chevauchements d’engagement pour chaque cavalier, puis crée tous les contrats, une facture et ses lignes et échéances. Une confirmation simultanée du même cavalier ne peut pas créer deux engagements. La reprise d’une saison en brouillon utilise le même verrou et est refusée dès qu’un contrat en dépend.

La facture contient une ligne par nouveau contrat. `InvoiceInstallment` porte les échéances de cette facture. Les centimes indivisibles sont répartis sur les premières échéances de chaque ligne, puis les montants sont regroupés par jour de paiement. Leur somme égale exactement le total de la facture, y compris lorsque deux enfants choisissent des modalités différentes. Chaque règlement cible une échéance ; la facture est soldée après la dernière. Une facture avec échéancier refuse les anciennes routes de paiement global : voir ADR 016.

Pour un trimestre, un paiement utilise la date du trimestre correspondant dans l’échéancier en trois fois. Pour une année, trois ou dix paiements utilisent l’échéancier publié. Aucun prix historique mensuel n’est converti. Les échéances peuvent être antérieures à la date de souscription tardive ; une politique de report n’a pas été inventée.

Les réductions configurées sont calculées sur les cavaliers ayant un engagement chevauchant la période du nouveau contrat, parmi les contrats existants et ceux du récapitulatif. Un enfant possédant seulement un profil ne déclenche pas de réduction. Les anciens contrats ne sont pas remisés rétroactivement. Une évolution de cette règle commerciale exige une décision du club, pas une modification implicite des factures émises.

Le client et le secrétariat utilisent le même composant de récapitulatif, avec routes distinctes et autorisations serveur. Un cavalier lié à un contrat ne peut pas être supprimé ; l’anonymisation du compte reste un traitement distinct. L’export de portabilité contient les contrats et échéances de sa famille, sans identifiants Stripe.

## Conséquences et limites actuelles

Les migrations sont additives et ont été appliquées uniquement à la base locale isolée. Aucun ancien engagement ni débit n’est fabriqué. Les écrans de compte et d’administration des membres utilisent les engagements par cavalier.

Le moteur de réservation débite désormais les contrats individuels et restitue leur débit d'origine, avec contrôle des fermetures et de l'expiration : voir [ADR 015](015-debits-individuels-et-limites-scolaires.md). Les paiements ciblent chaque échéance et contrôlent les données Stripe, avec intégration distante encore non vérifiée : voir [ADR 016](016-paiements-par-echeance.md). Le moteur mensuel est retiré et le catalogue utilise les offres publiées : voir [ADR 017](017-retrait-du-modele-mensuel.md). Les seeds généraux, les instantanés comptables des parties et les garanties d'exploitation restent à terminer.

## Vérifications

Les vingt tests d’intégration `contracts.test.js` vérifient les contrats par enfant, les périodes, les réductions et instantanés, l’arrondi des échéances, la facture groupée, les confirmations concurrentes, le changement du devis, les droits d’accès, la reprise de saison, le règlement intégral, l’export et la suppression protégée. Les suites de contrats, saisons, paiements et numérotation ont passé ensemble avec 78 tests le 13 octobre 2026. Les autres preuves datées sont consignées dans `docs/fiabilisation-cda.md` après leur exécution.
