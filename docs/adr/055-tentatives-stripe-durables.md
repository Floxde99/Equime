# ADR 055 — Tentatives Checkout durables et association récupérable

## Problème confirmé dans le code

La création de session Stripe se déroule dans une transaction SQL. Stripe peut créer la session, puis l'écriture locale de sa référence échouer et être annulée. Cela ne démontre pas qu'un client a déjà été débité : une création Checkout n'est pas en elle-même un encaissement. En revanche, la référence distante devient difficile à retrouver, et l'ancien webhook refuse une session inconnue de la cible SQL. La reprise réutilise une clé calculée, mais ne conserve pas les paramètres exacts et n'en borne pas la durée.

Stripe documente que les paramètres d'une même clé doivent rester identiques et que les clés peuvent être supprimées après au moins vingt-quatre heures ; leur réutilisation peut alors créer une nouvelle requête. La clé n'est donc pas une garantie de reprise indéfinie. Sources officielles consultées le 16 octobre 2026 : [requêtes idempotentes](https://docs.stripe.com/api/idempotent_requests), [création d'une session Checkout et métadonnées](https://docs.stripe.com/api/checkout/sessions/create). Aucun conseil d'installation proposé par ces pages n'a été exécuté.

## Décision

### Intention commitée avant création distante

Une première transaction verrouille la facture puis sa cible, vérifie droits et état, réutilise une session existante quand elle convient et, si nécessaire, persiste une `StripeCheckoutAttempt`. Elle contient cible, génération, ancienne session, montant, devise, compte Connect et mode, paramètres exacts de la requête et date de préparation. Un UUID opaque est envoyé dans les métadonnées et sert de clé de reprise, sans nom ni email.

Le JSON privé conserve également une empreinte SHA-256 de la clé API, jamais la clé en clair. Cette empreinte n'est ni envoyée à Stripe ni publiée par la liste administrative. Elle empêche de rejouer automatiquement une tentative ambiguë avec une autre clé, potentiellement rattachée à un autre compte. Un changement d'URL ou de commission ne reconstruit pas les paramètres d'une tentative existante.

La transaction de préparation est commitée avant la création Checkout. Une seconde transaction relit l'intention sous le même verrou de facture, réutilise l'association si un concurrent l'a déjà réalisée, ou appelle Stripe avec les paramètres figés avant d'associer sa réponse. Les appels distants restent bornés à cinq secondes, sans retry du SDK, dans une transaction bornée à vingt secondes. Ce lot conserve ce choix de sérialisation ; il ne prétend pas avoir supprimé tous les appels réseau sous verrou.

La migration `20261016130000_durable_checkout_attempts` ajoute uniquement la table, ses relations et protections. Elle impose unicité facture/cible/génération, unicité de session, montant positif, correspondance de la cible et appartenance de l'échéance à la facture. Paramètres et contexte deviennent immuables en SQL ; la référence de session ne peut être associée qu'une fois. Les factures et échéances conservent leurs champs existants. Aucun historique de tentative n'est inventé pour les anciennes sessions.

### Reprise bornée et validation des associations

Une intention ambiguë est rejouable pendant moins de vingt-trois heures depuis sa préparation, avec la même clé et les mêmes paramètres. Cette marge est volontairement plus prudente que les vingt-quatre heures minimales de conservation annoncées par Stripe. Au-delà, ou si la clé API change ou que l'empreinte est inconnue, la création est refusée et demande une vérification par le club. Une nouvelle clé aléatoire ne contourne pas cette incertitude.

Un webhook accepté par le vérificateur Stripe peut rétablir une association absente : UUID de tentative connu, facture/famille/échéance exactes, ancienne association et génération attendues, montant/devise/mode/compte valides. Il ne se contente pas d'un identifiant de facture contrôlable. Association et encaissement sont commités ensemble ; une erreur de montant ou un échec SQL annule les deux. Les sessions historiques déjà associées continuent d'utiliser le contrôle antérieur ; aucune métadonnée nouvelle n'est exigée rétroactivement.

L'idempotence de règlement existante est conservée. Une session non payée ne devient pas un encaissement, une erreur différée peut être associée sans solder, et un paiement tardif de stage annulé est enregistré sans réactiver l'inscription ni déclencher automatiquement un remboursement.

### Reprise explicite du club

`GET /admin/checkout-attempts?page=…` retourne les intentions sans session, avec total et vingt lignes dans le même snapshot SQL, tri stable, référence de facture, montant/devise et date de Marseille. Les paramètres privés ne sortent pas du backend. La réponse est réservée aux administrateurs et porte `no-store`. Une tentative récente peut simplement être en cours d'association.

Dans la facturation, le club consulte « Paiements Stripe à vérifier », retrouve une session chez Stripe, puis renseigne sa référence `cs_…`. `POST /admin/checkout-attempts/:attemptId/recover` ne crée aucune session et ne déclenche aucun prélèvement : le serveur relit la session par le SDK Stripe et applique les mêmes validations. Une session déjà payée peut solder sa cible une seule fois ; une session non payée est seulement associée. Une erreur conserve la saisie et reste visible. Les montants utilisent la devise de la tentative ; le formulaire passe en colonne sur mobile.

## Vérifications locales du 16 octobre 2026

Le premier ciblage historique passe **43/45** : les deux échecs attendent encore l'ancienne forme de clé, contenant les identifiants de facture/échéance. Les assertions vérifient désormais le nouvel UUID de tentative et son rattachement aux métadonnées. Après ajout des premiers scénarios de reprise, les **58 tests de paiement passent en 20,50 secondes**.

Après protection contre le changement de clé et extension des scénarios, les **112 tests ciblés sur trois fichiers passent en 68,41 secondes** : paiement, cycle des stages et export des mouvements. Dix-sept nouveaux cas de paiement couvrent intention visible avant l'appel distant, deux véritables refus SQL d'association (facture et échéance), reprise par webhook et répétition sans deuxième notification, paramètres figés après changement d'URL, fenêtre dépassée, changement de clé, sessions étrangères/inconnues/montant/devise incorrects, échec différé, protections SQL, vingt et une intentions paginées, reprise non payée et stage annulé. Le contrôle des droits moniteur et l'insertion SQL d'une échéance étrangère sont renforcés ensuite pour la régression globale.

Les **190 tests frontend/24 fichiers passent en 5,85 secondes**, et le build en **4,36 secondes** (principal 537,95 kB/gzip 162,19 kB ; avertissement existant >500 kB). ESLint ciblé passe après remise en ordre d'un import. Le schéma génère correctement le client Prisma ; la seule nouvelle migration est appliquée uniquement à PostgreSQL isolé, sans réécrire les trente précédentes.

Le nouveau navigateur passe **2/2 desktop/mobile en 17,7 secondes** : tentative persistée de fixture, affichage et pagination, refus HTTP 503 quand Stripe n'est pas configuré, saisie conservée, champ supérieur à 180 px et absence de débordement horizontal, facture/tentative inchangées. Les captures sont inspectées pour les champs et le message d'erreur ; la capture mobile du panneau est partiellement recouverte en haut par l'en-tête fixe. Le navigateur n'exerce pas une reprise Stripe réussie : cette branche est testée par API avec SDK simulé. Aucun paiement, webhook ou appel Stripe réel n'est exécuté.

La régression API complète passe **748 tests sur 57 fichiers en 329,16 secondes**, y compris l'insertion SQL d'une échéance étrangère refusée et les accès moniteur rejetés. La revue UX identifie ensuite qu'une erreur de rafraîchissement avec données déjà chargées pourrait démonter le formulaire et perdre la saisie. Le panneau conserve désormais ces données et le champ, avec avertissement explicite. Le navigateur est renforcé pour provoquer la panne de lecture puis réessayer ; une capture de page complète est ajoutée pour compléter celle du panneau. Les **190 unités frontend repassent en 5,92 secondes**, le build en **2,43 secondes**, principal 537,95 kB/gzip 162,20 kB. ESLint signale un `window` non déclaré dans le callback navigateur ; celui-ci utilise désormais `globalThis`.

La recette navigateur finale passe **72/72 desktop/mobile en 6,0 minutes**, sans hausse des délais ni reprise, après fin de toutes les suites API. Elle vérifie notamment la conservation de saisie après une panne de lecture et après le refus de reprise. Les captures finales du panneau et la page mobile complète sont inspectées : champs, messages et titres longs restent lisibles ; la capture intégrale montre aussi le titre masqué par l'en-tête dans le cadrage local du panneau.

Les treize tables de fixtures contrôlées sont vides : `users`, `families`, `riders`, `events`, `courses`, `horses`, `spaces`, `invoices`, `invoice_items`, `invoice_installments`, `invoice_refunds`, `horse_reassignment_tasks`, `stripe_checkout_attempts`. La contrainte temporaire `test_checkout_link_failure` est absente après les tests. Les ports 55173/55300 n'ont plus de serveur à l'écoute. Prettier ciblé et `git diff --check` passent. Le lint global termine sans erreur, avec le seul avertissement existant `set-state-in-effect` dans `horse-portrait.jsx:29`, non modifié par ce lot.

## Limites restantes

Complément du 16 octobre 2026 : l'auteur et les effets des vérifications administratives réussies sont ajoutés par [ADR 056](056-journal-des-verifications-stripe.md). Cela ne transforme pas cet historique ciblé en journal de toutes les transitions financières.

Il n'y a pas encore de rapprochement automatique après perte de webhook ni de parcours prouvant qu'aucune session distante n'existe. Une intention ancienne sans session retrouvée demeure bloquée pour éviter une recréation ambiguë ; elle n'est pas déclarée résolue sans preuve. La préparation ne garantit pas une livraison de notification après règlement ; le journal complet des transitions et l'auteur des reprises administratives restent à consolider dans le chantier financier. Le tableau n'est pas un relevé exhaustif des doubles paiements distants déjà rattachés à d'autres sessions.

La signature réelle et le comportement réseau Stripe, la reprise après véritable redémarrage de processus, les changements de compte/mode/devise, les performances sous charge et le déploiement distant restent à valider. Les mocks démontrent la logique locale et les transactions, pas la conformité de l'intégration en production. Aucun verdict global de sécurité, de conformité juridique/CDA ou de disponibilité de production n'est déduit de ce lot.
