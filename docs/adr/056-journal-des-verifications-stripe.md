# ADR 056 — Auteur et effets des vérifications Stripe

## Défaut observé

L'ADR 055 associe une session vérifiée à sa cible et peut enregistrer un règlement, mais ne conserve pas l'auteur de la reprise administrative. Une vérification répétée ne précise pas non plus, dans un historique consultable, si elle a ajouté une association, enregistré un paiement ou seulement confirmé un état déjà connu.

## Décision

`StripeCheckoutRecovery` enregistre chaque vérification administrative réussie : tentative, auteur authentifié, session relue chez Stripe, état payé observé, association créée ou déjà présente, règlement nouvellement enregistré ou déjà connu, horodatage. Une nouvelle vérification constitue une nouvelle trace, jamais un nouveau paiement par elle-même. Les refus ne produisent pas de fausse vérification réussie. Les webhooks ne s'attribuent pas un auteur humain.

Le contrôleur transmet l'identifiant de l'utilisateur authentifié ; le corps reste strictement limité à la référence de session et refuse un `actorId` fourni par le client. Le service relit l'auteur sous verrou partagé et exige un administrateur actif, non suspendu et non anonymisé, avant lecture Stripe. Le verrou de facture reste acquis en premier. La tentative est relue après ce verrou : deux reprises concurrentes ne travaillent plus sur une association périmée lue avant l'attente.

Association, éventuel règlement et trace sont écrits dans la même transaction. Le refus SQL du journal annule les deux autres écritures et n'émet pas de confirmation de paiement. L'intention durable antérieure reste disponible pour réessayer après résolution de l'incident. Ce comportement ne remet pas en cause un paiement déjà reçu par Stripe : il évite de prétendre que sa reprise locale a été enregistrée sans trace.

La migration 32 `20261016153000_checkout_recovery_audit` ajoute table, FK et index. L'auteur ne peut être physiquement supprimé tant que ses traces sont conservées ; l'anonymisation existante garde son identifiant. Les traces suivent la tentative en cas de suppression de la facture par une opération de base autorisée. Un trigger refuse les modifications et les références de session ne correspondant pas à la tentative ; un CHECK interdit de déclarer un paiement enregistré si la session n'est pas observée payée.

Il ne s'agit pas d'un stockage inviolable : une suppression privilégiée ou en cascade reste possible. Aucune API d'édition/suppression de trace n'est exposée. Aucun nom, email ou adresse n'est figé dans le journal. L'historique consulte les profils courants ; un auteur marqué anonymisé reçoit des noms nuls dans la réponse, même si une ancienne valeur restait techniquement présente sur son profil. L'interface affiche alors « Compte supprimé ».

## Consultation par le club

`GET /api/v1/admin/checkout-recoveries?page=…` est réservé aux administrateurs, avec `no-store`, pagination bornée à vingt et total/page dans le même snapshot `RepeatableRead`. Le tri date/identifiant descendant est stable. La réponse exclut email, coordonnées, requête Stripe privée et empreinte de clé.

La carte « Historique des vérifications Stripe » de la facturation affiche auteur, date de Marseille, facture/session et les effets réels. Elle distingue un nouveau règlement d'une simple confirmation, conserve les dernières données après erreur de rafraîchissement et propose de réessayer. Une reprise réussie invalide aussi cet historique. Une liste vide ne signifie pas qu'aucune opération n'a jamais eu lieu : les anciennes vérifications ne sont pas reconstituées.

## Preuves locales du 16 octobre 2026

Le premier ciblage passe **69 tests de paiement en 30,11 secondes** ; migration appliquée uniquement à PostgreSQL isolé, sans réécriture des trente et une précédentes. Après projection des profils anonymisés, les **100 tests ciblés sur deux fichiers passent en 35,86 secondes** : paiement et confidentialité des cavaliers.

Les sept nouveaux cas vérifient deux reprises concurrentes avec deux auteurs mais un seul règlement/une seule notification, un véritable refus SQL du journal avec rollback complet puis reprise, quatre états d'auteur refusés sans lecture Stripe, et historique protégé/paginé. Le dernier cas comprend vingt et une traces de fixture, refus d'accès client/visiteur, données privées exclues, acteur anonymisé masqué, corps tentant d'imposer un auteur refusé, UPDATE SQL et session étrangère rejetés. Les anciennes reprises directes de tests fournissent désormais un véritable administrateur de fixture.

Les **190 tests frontend/24 fichiers passent en 6,83 secondes**. Le build passe en **2,50 secondes**, principal 537,95 kB/gzip 162,19 kB ; l'avertissement existant >500 kB reste ouvert. ESLint ciblé passe. Le navigateur ciblé passe **4/4 desktop/mobile en 38,9 secondes** : liste de vingt éléments puis un, auteur et effets distincts, panne de lecture conservant les derniers résultats et reprise, facture/tentative inchangées. Les captures sont inspectées sur les deux viewports : titres et références longues restent lisibles. Ses vingt et une traces sont des fixtures explicitement artificielles, pas des vérifications Stripe réelles ni un historique métier reconstruit. Le lint global termine sans erreur, avec l'avertissement connu `set-state-in-effect` dans `horse-portrait.jsx:29`, non modifié par ce lot.

La régression API complète passe **755 tests sur 57 fichiers en 330,13 secondes**. Après sa terminaison, la recette navigateur globale passe **74/74 desktop/mobile en 6,4 minutes**. Les quatorze tables de fixtures contrôlées sont vides ; les deux contraintes temporaires de panne sont retirées et les ports 55173/55300 n'ont plus de serveur à l'écoute. Les tests partageant PostgreSQL ont été séquentiels ; aucun appel ou paiement Stripe réel n'est lancé.

## Limites

Ce journal couvre les vérifications administratives réussies, pas toutes les transitions financières, les refus de sécurité, les webhooks ou les mouvements bancaires. La conservation, la protection contre les administrateurs de base, la sauvegarde/restauration, les traces de refus et le rapprochement automatique restent distincts. Les profils d'auteurs sont courants, pas des instantanés nominatifs historiques. Aucune conformité juridique/CDA globale, intégration Stripe réelle ou capacité sous charge n'est déduite de ce lot.
