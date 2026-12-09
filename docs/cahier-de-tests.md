# Cahier de tests — Equime

## Répétition de la séance CDA — 9 décembre 2026

La commande `rtk proxy npm run test:recette:locale` passe les **quatre scénarios** en 75 s, sans échec, répétition ni saut. Le jeu fictif permet de rejouer le devis recalculé après changement de tarif, la reprise d’une place après une absence, les deux annulations de stage et le parcours de remplacement, d’appel et de résolution d’incident. Le rapport local `test-results/acceptance-isolated/report.json` a pour empreinte SHA-256 `8c498836f73fca5456971b52e9b299fba8e61aa090544e2f6a233f973ccdc2ee`. Le contrôle clavier et mobile figure dans la régression navigateur ci-dessous. Le compte rendu des participants reste à renseigner. [Répétition automatisée](../playwright/e2e/acceptance-quote.spec.js) · [Fiche de compte rendu](cahier-de-recette.md#compte-rendu-à-renseigner-pendant-la-séance)

## Régression navigateur complète — 9 décembre 2026

La commande `rtk proxy npm run test:isolated:e2e -- --production-web --restricted-db` passe **100 exécutions Chromium**, soit 50 sur ordinateur et 50 sur mobile, en 10 min 24 s. Le rapport indique zéro échec, zéro saut et zéro répétition. La suite couvre notamment les indisponibilités de monture, l’absence avant un cours, la facturation familiale et le retour Checkout. Elle vérifie aussi la séparation des comptes sur le frontend compilé et l’API dotée du rôle PostgreSQL restreint. Le rapport local `test-results/isolated/report.json` a pour empreinte SHA-256 `bc8d821088681d7bc0717e0cd789f2a0b5e471b7f238ec72f83259bb3e3a4428`. Les contrôles ESLint et Prettier du dépôt passent. [Scénarios navigateur](../playwright/isolated/) · [Séance avec participants](cahier-de-recette.md#séance-dacceptation-avec-les-utilisateurs)

Les **106 tests d’outillage** passent en 131 s sous Windows avec Git Bash et `node --test --test-concurrency=1`, après la recette Chromium. Le premier lancement a été bloqué par l’initialisation MSYS. La première relance avec l’accès requis a dépassé les délais de deux tests Bash pendant l’exécution parallèle avec Chromium. Le passage séquentiel couvre les contrôles d’audit, le déploiement, la sauvegarde, la restauration et l’arrêt HTTP avec les outils externes simulés. [Commande CI](../package.json)

## Nouvelle tentative après un paiement en échec — 8 décembre 2026

La recette locale inscrit l’échec d’une échéance dans PostgreSQL pendant que la page de retour Checkout attend sa confirmation. L’interface indique l’échec, conserve les dix échéances impayées et permet de demander une nouvelle session pour l’échéance visée. Les huit exécutions Chromium ciblées passent sur ordinateur et mobile contre le frontend compilé et le rôle PostgreSQL API restreint. Le scénario simule la réponse de Stripe. [Scénario navigateur](../playwright/isolated/booking-session.spec.js)

Le 9 décembre, les 73 tests ciblés de paiement et de concurrence de facturation passent sur la base de recette isolée après application des 34 migrations. [Paiements](../apps/api/src/tests/payment.test.js) · [Concurrence de facturation](../apps/api/src/tests/billingConcurrency.test.js)

## Reprise de la vérification d’un paiement — 8 décembre 2026

L’écran famille désactive le paiement de l’échéance en cours de confirmation dans la liste et dans le détail. Les autres échéances restent disponibles. Après le délai, la famille peut demander une nouvelle vérification. Le test simule une réponse 503 à la confirmation et vérifie que la lecture de la facture retrouve néanmoins le paiement inscrit dans la base de recette. Les six scénarios de facturation Chromium passent sur ordinateur et mobile contre le frontend compilé et le rôle PostgreSQL API restreint. La suite frontend passe avec 193 tests. [Scénario navigateur](../playwright/isolated/booking-session.spec.js)

## Retour de Checkout côté famille — 8 décembre 2026

Le retour affiche la confirmation après lecture du règlement de la facture ou de l’échéance visée. Un lien de confirmation sans cible n’affiche aucun succès. Chromium simule un refus temporaire de la vérification, puis lit le règlement inscrit dans la base de recette. Le scénario vérifie une seule tentative de confirmation et l’affichage du règlement de l’échéance, tandis que le solde de la facture reste dû. Le premier lancement groupé a détecté une collision de saisons entre deux tests. Après séparation des données de test, les six scénarios sur ordinateur et mobile passent en 59,1 s. La remise d’un événement réel par Stripe reste à vérifier en préproduction. [Scénarios navigateur](../playwright/isolated/booking-session.spec.js)

## Disponibilité du paiement côté famille — 8 décembre 2026

Sans clé Stripe, une API démarrée en mode production annonce le paiement indisponible. Sur ordinateur et mobile, Chromium vérifie que la famille peut consulter la facture et que le paiement disparaît de la liste et du détail lorsque l’API annonce cet état. La recette vérifie aussi que les règlements partiels restent possibles dans l’environnement de simulation. Les quatre scénarios ciblés passent en 50,0 s et les 193 tests frontend passent. [Page de facturation](../apps/web/src/features/client/pages/ClientInvoicesPage.jsx) · [Scénarios navigateur](../playwright/isolated/booking-session.spec.js)

## Mode Stripe en préproduction — 8 décembre 2026

Le Compose de préproduction impose le refus des clés Stripe live. Avec des valeurs fictives, le rendu Compose impose ce réglage même si l’environnement parent autorise le mode live. Le chargement de la configuration API refuse alors `sk_live_` et accepte `sk_test_`. Les 76 tests ciblés de configuration et de paiement passent sur la base de recette isolée. Cette exécution utilise Stripe simulé et laisse la réception des webhooks du prestataire à vérifier sur la cible. [Compose](../docker-compose.preprod.yml) · [Tests de configuration](../apps/api/src/config/env.test.js)

## Démonstration de facturation pour la soutenance — 8 décembre 2026

Le scénario Chromium passe sur ordinateur et mobile en 39,0 s sur le frontend compilé et le compte PostgreSQL restreint. Le secrétariat crée une facture fictive de 27 €, l’émet et lit la transition dans l’historique. Le test ouvre ensuite une session famille et trouve la même référence dans les factures et dans l’avis de notification. Un premier essai du test étendu a gardé le dialogue d’historique ouvert et bloqué le changement de compte. Le scénario ferme désormais ce dialogue avant de poursuivre. Le minutage de la présentation reste à répéter à l’oral. [Scénario navigateur](../playwright/isolated/booking-session.spec.js) · [Conducteur de soutenance](soutenance-plan.md#3-démonstration-pendant-les-minutes-24-à-28)

## Images web et API derrière nginx — recette locale

Les cibles `prod` des deux Dockerfiles ont été construites depuis le dépôt. Le scénario démarre les images sur le réseau de test, sans ouvrir de port hôte, et applique les permissions du compte SQL temporaire. Via nginx, il vérifie la disponibilité de PostgreSQL et Redis, le chargement direct d’une route de la SPA, le cache immuable du JavaScript, le catalogue public (`200`) et le refus d’une requête sans session (`401`). Il vérifie aussi l’absence de deux marqueurs fictifs dans les journaux d’accès, puis retire les conteneurs et le compte SQL temporaires.

Après une recette isolée qui a préparé PostgreSQL et Redis, le contrôle se rejoue avec `rtk proxy node scripts/test-isolated-web-container.mjs`. Le workflow GitHub Actions reconstruit les images avant le contrôle et archive le rapport `test-results/web-container/latest.json` avec le SHA du job. L’exécution GitHub et le frontal Caddy de préproduction restent à vérifier sur la révision candidate. [Scénario](../scripts/test-isolated-web-container.mjs) · [Workflow](../.github/workflows/ci.yml)

## Confidentialité des liens de récupération — 7 décembre 2026

Les nouveaux liens transmettent le jeton au navigateur dans le fragment après `#`. Le scénario Chromium passe sur ordinateur et mobile en 33,3 s. Il observe l’URL de la requête du document sans jeton, recharge la page, vérifie la confirmation de mot de passe et termine la réinitialisation. Il contrôle ensuite le refus d’un jeton consommé et la réussite d’un ancien lien encore valide. Les 193 tests frontend et les 71 tests API ciblés passent. [Fragment d’URL](https://developer.mozilla.org/en-US/docs/Web/URI/Reference/Fragment)

Le fichier nginx du dépôt et le frontend compilé ont été montés dans un conteneur local `nginx:1.30-alpine` sans accès réseau. Le document SPA et son JavaScript répondent avec succès et leurs chemins figurent dans les journaux. Les deux marqueurs fictifs, placés dans la query string et dans `Referer`, en sont absents. Le filtre extrait de la procédure a ensuite passé `caddy validate` et le test de journalisation sous Caddy 2.11.9, avec conservation du paramètre de contrôle. Les journaux effectivement collectés sur la cible restent à vérifier. [Configuration nginx](../docker/nginx/web.conf) · [Procédure Caddy](deploiement.md) · [Recette de réception](cahier-de-recette.md#réception-des-e-mails-en-préproduction-hors-ci)

## Transport des e-mails de récupération et de facturation — 7 décembre 2026

Les **26 tests ciblés sur quatre fichiers** passent en 37,26 s sur la base de recette isolée. Deux de ces tests transmettent le JSON du SDK SendGrid à un récepteur HTTP éphémère sur `127.0.0.1`. Ils vérifient le destinataire fictif, l’expéditeur, les versions texte et HTML, le lien réellement généré et son usage unique. La requête de récupération désactive explicitement le suivi des clics et des ouvertures. Pour la facture, le récepteur répond `503` puis `202`. La file attend l’échéance prévue avant de réessayer, puis se vide après acceptation, avec une seule notification dans Equi Me. La remise dans une boîte contrôlée en préproduction reste à vérifier. [Test d’intégration](../apps/api/src/tests/mailDelivery.test.js) · [Recette de réception](cahier-de-recette.md#réception-des-e-mails-en-préproduction-hors-ci) · [API Mail Send](https://www.twilio.com/docs/sendgrid/api-reference/mail-send/mail-send)

Après ce changement, la régression API complète passe **799 tests sur 62 fichiers** en 714,96 s, sans échec ni test en attente. La couverture V8 est de 94,18 % des lignes et de 87,75 % des branches. Le rapport `apps/api/test-results/api-cda-mail-regression.json` a pour empreinte SHA-256 `99d705044463c6a18483d29563e6c921cd0867fd466e619d686f9ff410336144`. PostgreSQL confirme zéro utilisateur, jeton de récupération ou avis de facture restant.

## Formulaires d’accès au clavier — 7 décembre 2026

Les quatre scénarios ciblés passent dans Chromium en 30,5 s sur le frontend compilé et le rôle SQL restreint. Ils vérifient l’inscription à 320 px sans débordement horizontal, le focus sur le premier champ invalide, les descriptions d’erreur et le retour au clavier après les confirmations de récupération. Le contraste calculé à partir du CSS rendu dépasse le seuil de 4,5:1 pour le message d’erreur d’inscription et la confirmation de demande de lien. La confirmation reste neutre et la réinitialisation continue de révoquer les sessions et de refuser un lien utilisé. Les 193 tests frontend passent. La lecture vocale reste à exercer avec un lecteur d’écran. [Relations, WCAG 2.2](https://www.w3.org/WAI/WCAG22/Understanding/info-and-relationships.html) · [Contraste minimal, WCAG 2.2](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html)

Après ces changements aux composants partagés, la régression complète sous rôle restreint passe **96/96 scénarios** en 454,085 s, 48 sur ordinateur et 48 sur mobile. Le rapport Playwright compte zéro échec, saut ou résultat instable. PostgreSQL confirme zéro utilisateur, cavalier, cours ou rôle temporaire après la suite. Empreinte SHA-256 du rapport `45b4043ebc599f9b212dfdd16a8f1a0188777575fb51324f30ec7485380d067d`.

## Fermeture de la recette manuelle sous Windows — 7 décembre 2026

Le lancement interactif de `rtk proxy npm run recette:locale` a préparé les données fictives et ouvert le site compilé. Après correction de l'entrée partagée du terminal, Entrée a arrêté le lanceur avec un code de sortie de 0. Les deux ports locaux ont refusé les connexions après l'arrêt. PostgreSQL a confirmé zéro utilisateur, cavalier, cours et rôle API temporaire restant. Le même lanceur a ensuite exécuté les quatre scénarios automatisés de recette en 51,8 s, tous réussis. La séance avec les participants reste à conduire. [Cahier de recette](cahier-de-recette.md)

## Chargement mobile — 7 décembre 2026

Trois répétitions du chargement de la vitrine et du planning familial ont réussi sur Chromium, avec le frontend compilé, un réseau limité et le rôle SQL restreint. La première visite a transféré 377 212 octets. L’ouverture du planning a transféré 91 440 octets, puis 778 octets au retour. Le protocole et les rapports détaillent les points de mesure, les ressources et les limites de l'essai. [Preuves de mesure](preuves/2026-12-07-mesures-mobile/README.md)

## Régression locale avec couverture — 7 décembre 2026

La suite API complète passe **797 tests sur 61 fichiers**. La couverture V8 dans le périmètre défini atteint 94,08 % des lignes, 87,66 % des branches, 94,03 % des fonctions et 92,28 % des instructions. Les 106 tests d’outillage, le lint et le contrôle de formatage passent également. Le rapport API original a pour empreinte SHA-256 `1fae146eb5f90a196d0a32d61921199262a762e3ac4af446f74bb574bf7339d5`.

Les **16 parcours historiques** passent ensuite en 41,617 secondes et les **quatre répétitions d’acceptation** en 31,272 secondes, sans échec, répétition ni saut. Les 94 parcours Chromium sur ordinateur et mobile avaient déjà passé la régression sur ce code applicatif. Après la dernière exécution, les comptes, cours, incidents, factures et rôles temporaires contrôlés sont à zéro. La séance avec les participants et l’exécution GitHub sont des validations distinctes.

## Régression des parcours et vérification du contre-audit — 7 décembre 2026

Après les corrections de calendrier et d’accessibilité, la régression sur le site compilé et le compte PostgreSQL restreint passe **94/94 scénarios Chromium**, 47 sur ordinateur et 47 sur mobile, en 265,895 secondes. Le rapport compte zéro échec, saut ou reprise instable. Son empreinte SHA-256 est `73574fd78f9eb93de1c165b7f2f8ff576e8af571fca6043aacba1568cc9c42e5`.

Deux nouveaux cas API réussissent sur PostgreSQL. Un PATCH qui modifie seulement le titre d’un stage payant conserve ses horaires, ses ressources et le prix de 35 € effectivement facturé à la famille. Deux cours qui se chevauchent avec des ressources distinctes conservent une seule attribution pour l’unique monture disponible, y compris si le club tente une attribution manuelle au second cours. Cette exécution sélectionne ces deux tests et laisse 60 cas hors filtre. [Traçabilité du contre-audit](traceabilite.md#vérification-des-points-nommés-du-contre-audit--7-décembre-2026)

## Messages de validation de la fiche cheval — 7 décembre 2026

Les listes déroulantes relient leur erreur au champ et conservent les descriptions fournies par le formulaire. La fiche cheval rattache l’erreur de plage au niveau minimum, le champ qui reçoit le focus, et explique les saisies invalides pour l’année de naissance, la charge hebdomadaire et le seuil d’alerte. L’enregistrement affiche une confirmation accessible.

Quatre scénarios Chromium passent sur ordinateur et mobile en 20,5 secondes. La fiche vérifie le focus et la description accessible pour une plage de niveaux invalide et une charge de zéro, puis corrige et enregistre la fiche. Le formulaire de stage et le parcours de photo restent vérifiés dans cette exécution. Les 193 tests frontend passent. Une vérification vocale avec lecteur d’écran reste à faire. [Identification des erreurs, WCAG 2.2](https://www.w3.org/WAI/WCAG22/Understanding/error-identification.html)

## Reprise applicative dans la configuration CI — 7 décembre 2026

Les deux jobs de déploiement attendent le job E2E, qui reconstruit désormais les images API et migration et exerce `--api-recovery`. Le rapport de reprise est associé au SHA du job et conserve les empreintes des images et du lockfile. L’ordre des étapes et le refus d’un SHA mal formé ont été vérifiés localement. L’exécution GitHub du workflow modifié reste à observer.

La séquence locale avec les images reconstruites passe en **101,477 secondes**. Elle contrôle l’arrêt pendant un remplacement de photo, la récupération d’une paire chiffrée, les 34 migrations, les droits du compte API, le démarrage de l’API restaurée et le nettoyage. Le rapport local a pour empreinte SHA-256 `2a8f4755b02a1e030afda5aec88bb6f1f18429383b45e1d93c59c14eda49c54a`. Le contrôle de formatage global passe après exclusion des fichiers temporaires du générateur PDF. [Procédure et configuration](deploiement.md#reprendre-le-service)

## Devis familial au clavier — 7 décembre 2026

Après le calcul, le focus rejoint le titre du récapitulatif et son total. Un devis refusé place le focus sur le message explicatif. Si le catalogue doit être actualisé, le focus revient à ce message après disparition du bouton. Tab mène ensuite au recalcul. Après confirmation, le focus rejoint le message qui donne la référence de la facture. Une personne qui a déjà déplacé le focus garde sa position.

Les **six scénarios Chromium** passent en 23,9 secondes, trois sur ordinateur et trois sur mobile. Ils couvrent la souscription standard, un devis modifié et le même refus avec panne du catalogue. Le premier passage a détecté la perte de focus à la disparition du bouton d’actualisation. La relance réussie vérifie aussi la conservation des choix, l’absence d’écriture lors du refus et la création d’une seule facture après confirmation. Les **193 tests frontend** passent. La restitution vocale reste à vérifier avec un lecteur d’écran. [Ordre du focus, WCAG 2.2](https://www.w3.org/WAI/WCAG22/Understanding/focus-order.html)

## Réservation et absence au clavier — 7 décembre 2026

Chaque bouton de réservation expose le titre et la date du cours. Les actions de réservation et d’absence confirment la réussite dans une zone annoncée par les aides techniques. Lorsque le focus serait perdu ou reviendrait au bouton qui va disparaître, il rejoint la confirmation. Le bouton d’absence conserve son texte visible dans son nom accessible. Un refus de la demande d’absence est signalé dans le dialogue.

Le scénario Chromium passe sur ordinateur et mobile en **14,415 secondes**. Il réserve avec Entrée, annule une première ouverture du dialogue avec Échap, vérifie le retour au bouton, puis confirme au clavier. Il contrôle le focus sur les deux confirmations, le débit et la restitution de séance et la place de nouveau réservable. Le premier passage a détecté une erreur de montage du tableau de bord introduite par le changement. La correction est couverte par la relance réussie. Les 193 tests frontend et les quatre répétitions d’acceptation passent également. La restitution vocale avec un lecteur d’écran reste à exercer.

## Calendrier d’Aix-Marseille et préparation de la recette — 7 décembre 2026

Le préremplissage de la zone B couvre les saisons 2026–2027 et 2027–2028. Le nouveau calendrier reprend les vacances et le pont scolaire de mai publiés pour Aix-Marseille. Les 22 tests ciblés sur PostgreSQL passent et vérifient notamment que les deux jeux de démonstration démarrent en octobre 2027. Les 193 tests frontend passent. Le parcours de préremplissage et de publication du calendrier passe sur ordinateur et mobile en 34,196 secondes. [Calendrier officiel](https://www.legifrance.gouv.fr/loda/article_lc/LEGIARTI000054459736) · [Jeux de démonstration](contrats/jeux-demo.md)

La recette place le cours d’appel, le cours d’absence et le stage sur le prochain jour de cours ouvert du lundi au samedi. Les quatre répétitions passent en **32,765 secondes** sur la date courante. Les comptes, saisons, cours et rôles temporaires contrôlés sont à zéro après fermeture. Les cas futurs et hors saison sont couverts séparément par les tests des jeux. La recette par les participants reste à consigner.

## Reprise depuis une sauvegarde chiffrée — 7 décembre 2026

Les conteneurs API et migration reconstruits depuis le lockfile corrigé passent l’exercice `--api-recovery` sur les services locaux. La paire chiffrée inclut le dernier remplacement de photo. Le compte restauré se connecte, retrouve le fichier et peut le remplacer sur la nouvelle cible. Les 34 migrations sont à jour, les sept refus SQL attendus sont observés et toutes les ressources de l’exercice sont nettoyées. [Rapport de reprise](preuves/2026-12-07-reprise-applicative/README.md)

## Régression après les correctifs de dépendances — 7 décembre 2026

La recette isolée passe **94/94 scénarios Chromium en 361,702 secondes**, avec 47 cas ordinateur et 47 cas mobile. Le rapport compte zéro échec, saut ou reprise instable. Le frontend est compilé et le compte API PostgreSQL refuse les sept opérations privilégiées contrôlées. La CI est configurée pour lancer cette même commande. [Preuve et empreintes](preuves/2026-12-07-recette-dependances/README.md)

Une reprise après interruption avait trouvé deux échecs causés par des incidents et des contrats laissés par l’exécution précédente. Le lanceur efface maintenant les données fictives de la base dédiée avant et après la recette. La relance réussie a démarré avec ces résidus encore présents et les deux scénarios passent. À sa fermeture, les onze compteurs métier contrôlés et celui des rôles SQL temporaires étaient à zéro. Les deux ports du harnais étaient fermés.

Les 193 tests frontend, le build et les 106 tests d’outillage passent sur le lot de dépendances. Le premier passage global API comptait 790 réussites et deux échecs sur des dates de test devenues passées. Après correction des dates, les 112 tests ciblés passent, puis la suite complète réussit avec **792 tests sur 61 fichiers en 526,45 secondes**, sans échec ni saut. [Décision de sécurité et risque résiduel](adr/069-correctifs-dependances-decembre.md)

Le conteneur API local issu du même lockfile passe deux arrêts par SIGTERM et retrouve PostgreSQL et Redis après redémarrage. La répétition du jeu d’acceptation passe ensuite **4/4 en 84,717 secondes**, sans échec ni saut. Les compteurs des comptes, cours, incidents, factures et rôles temporaires reviennent à zéro. Le rapport Playwright de cette répétition porte l’empreinte SHA-256 `ed64be6e0e8819d0b67d827e67d35e037cd7bdc385e85afa6d76d053f95d5855`.

## Intégration de la répétition dans la CI — 7 décembre 2026

Le workflow E2E lance la répétition après les régressions et collecte `test-results/acceptance-isolated` dans l’artefact `acceptance-isolated`. La configuration Playwright conserve le rapport des seize scénarios historiques dans `test-results/seeded-isolated`. La liste de cette suite a été vérifiée. Le mode recette sélectionne les quatre parcours et passe localement en **57,018 secondes**, sans échec, saut ni scénario instable. Les compteurs contrôlés des comptes, inscriptions, incidents, factures et rôles temporaires sont à zéro après fermeture. ESLint ciblé, vérification du formatage et `git diff --check` passent. La configuration GitHub reste à exécuter à distance. [Workflow](../.github/workflows/ci.yml) · [Configuration Playwright](../playwright.seeded.isolated.config.js)

## Reconnexion et parcours du moniteur — 7 décembre 2026

La répétition a révélé qu’un cookie révoqué par suspension était traité comme une rotation concurrente pendant dix secondes, même après réactivation. Le serveur réserve désormais cette réponse aux familles de jetons disposant encore d’un successeur actif et non expiré. Le cookie définitivement révoqué est effacé pour permettre une nouvelle connexion. Les **50 tests d’authentification** passent, avec un cas de suspension puis réactivation immédiate. La première assertion du nouveau cas attendait une suppression de cookie par `Max-Age` et a été corrigée pour vérifier l’expiration effectivement produite par Express. [Contrôle de session](../apps/api/src/services/tokenService.js) · [Test API](../apps/api/src/tests/auth.test.js)

La commande `rtk proxy npm run test:recette:locale` passe **quatre scénarios Chromium en 51,7 secondes**. Sophie suspend Julien, affecte Camille au cours de recette et réactive Julien. Après reconnexion, Julien ne retrouve plus ce cours. Camille voit Emma et Étoile, saisit la présence sans changer les engagements, puis déclare un incident lié au même cours. Sophie le résout et retrouve le signalement résolu après rechargement. Le devis, l’absence et l’annulation du stage passent dans cette exécution. [Scénarios navigateur](../playwright/e2e/acceptance-quote.spec.js)

La pause a interrompu une exécution avant ses tests et laissé un rôle PostgreSQL sans connexion. Avant reprise, les deux anciens ports étaient fermés, le rôle temporaire a été retiré et le jeu fictif a été réinitialisé par le harnais. Après la dernière exécution, les compteurs contrôlés des comptes, cours, inscriptions, incidents, remboursements, événements financiers et rôles temporaires sont à zéro. L’acceptation par des participants reste à réaliser.

## Répétition du stage payé et impayé — 7 décembre 2026

La commande `rtk proxy npm run test:recette:locale` passe les **trois parcours Chromium en 46,5 secondes** sur le site compilé, avec le compte API PostgreSQL restreint. Lina annule l’inscription impayée d’Emma et sa facture devient annulée. Alex annule celle de Chloé et sa facture garde son statut payé. Le secrétariat consigne un remboursement fictif de 45 € avec une référence, puis Alex retrouve cette information après rechargement. Le devis familial et la restitution de séance passent dans la même exécution. [Scénarios navigateur](../playwright/e2e/acceptance-quote.spec.js)

Le rapport précédent avait deux réussites et un échec du scénario d’absence, où Chromium ne retrouvait plus le corps d’une réponse après navigation. Les contrôles de lecture utilisent désormais des requêtes authentifiées, en complément des actions et vérifications à l’écran. Docker Desktop était arrêté à la reprise et a été redémarré avant la relance. Après fermeture, les compteurs contrôlés des comptes, inscriptions aux cours et stages, factures, remboursements, événements financiers et rôles temporaires sont à zéro. La séance d’acceptation avec des participants reste à conduire.

## Répétition navigateur de l’absence d’Emma — 13 novembre 2026

Sur le jeu d’acceptation, deux sessions Chromium jouent Lina et Alex. Le cours complet est absent des propositions de Chloé. Lina confirme l’absence d’Emma. L’API enregistre l’absence excusée, libère l’inscription et la monture, et rend exactement une séance à son contrat. Les autres soldes contrôlés gardent leur valeur. Alex recharge les réservations et inscrit Chloé au cours. La commande `rtk proxy npm run test:recette:locale` passe les deux scénarios de répétition, devis et absence, en 23,4 secondes. [Scénarios Playwright](../playwright/e2e/acceptance-quote.spec.js)

## Répétition navigateur du devis d’acceptation — 13 novembre 2026

`rtk proxy npm run test:recette:locale` lance le jeu de la séance avec le site compilé et le compte API PostgreSQL restreint. Deux sessions Chromium jouent Lina et Sophie. Le tarif change de 600 € à 650 € depuis l’écran de facturation. L’ancien devis de 1 080 € est refusé, les choix en dix et trois fois restent saisis et le devis recalculé crée deux engagements avec une facture de 1 170 € dont les échéances totalisent 1 170 €. Le premier passage a atteint la confirmation et échoué sur un nom de propriété de l’assertion de facture. La relance corrigée passe en 16,1 secondes. L’exercice avec les participants reste à conduire. [Scénario Playwright](../playwright/e2e/acceptance-quote.spec.js)

## Préparation de l’absence et des annulations de stage — 13 novembre 2026

La commande de recette prépare une place prise par Emma, avec débit et monture attribuée. Le jeu vérifie que Chloé figure parmi les cavaliers éligibles avant que cette place soit occupée. Il prépare aussi les deux inscriptions au stage, vérifie la facture impayée d’Emma et règle celle de Chloé via le simulateur. La commande démarre, ferme normalement et laisse à zéro les compteurs contrôlés des utilisateurs, cours, inscriptions, stages, factures, événements financiers et rôles temporaires. Les annulations et l’absence restent à jouer avec les participants. [Parcours d’acceptation](cahier-de-recette.md#parcours-à-jouer)

## Préparation de l’appel et des incidents — 13 novembre 2026

Le jeu manuel crée « Recette appel et incident » dans la saison principale, inscrit Emma en débitant une séance et lui attribue Étoile de recette via les services métier. Camille Relais est disponible pour le remplacement. Le premier lancement a révélé une connexion Redis restée ouverte après préparation. Après fermeture explicite de cette connexion, la commande atteint l’écran de recette et se termine avec le code 0. Après fermeture, les comptes, cours, inscriptions, montures et rôles temporaires contrôlés sont à zéro. [Parcours à jouer](cahier-de-recette.md#parcours-à-jouer)

## Préparation du devis d’acceptation — 13 novembre 2026

La recette manuelle publie une saison fictive supplémentaire via le service de gestion des saisons. Le service de souscription a calculé le devis initial de 1 080 € pour Emma et Lucas avec les choix en dix et trois fois. La session locale démarre avec « Recette devis 2027–2028 » et la formule Découverte. Après fermeture, les compteurs contrôlés des comptes, saisons, factures et rôles temporaires reviennent à zéro. La modification du tarif et la confirmation par les participants restent à jouer. [Scénario d’acceptation](cahier-de-recette.md#parcours-à-jouer)

## Démarrage de la recette manuelle — 13 novembre 2026

La commande `rtk proxy npm run recette:locale` démarre le site compilé et l’API avec un compte PostgreSQL restreint. L’adresse locale sert douze cours et une saison fictive. La base contient deux comptes famille, un compte moniteur et un compte secrétariat. Un arrêt forcé du premier terminal a laissé un rôle temporaire sans connexion, retiré après vérification. La fermeture normale avec une entrée envoyée au terminal termine avec le code 0 et laisse les compteurs des utilisateurs, cours, événements financiers et rôles temporaires à zéro. La séance avec des participants reste à conduire. [Mode d’emploi](cahier-de-recette.md#séance-dacceptation-avec-les-utilisateurs)

## Remplacement et retrait du portrait d’un cheval — 13 novembre 2026

La fiche utilise le cycle de vie de l’image pour libérer son URL temporaire. Le scénario navigateur vérifie qu’après remplacement le nouveau portrait se charge et que l’ancienne URL est révoquée. Après retrait, le portrait disparaît et l’URL de remplacement est révoquée. Un premier passage a détecté que la fonction de nettoyage renvoyée par la référence n’était pas appelée avec React 18. Après correction, les **deux scénarios Chromium ciblés** passent sur ordinateur et mobile, ainsi que les **193 tests frontend**. [Scénario navigateur](../playwright/isolated/horse-photos.spec.js)

## Régression complète API et frontend — 13 novembre 2026

**791 tests API sur 61 fichiers** et **193 tests frontend sur 24 fichiers** passent. La couverture API mesurée atteint 94,02 % des lignes, 87,55 % des branches, 94,03 % des fonctions et 92,22 % des instructions. Le contrôle de formatage passe après remise au format de quatre fichiers. ESLint se termine sans erreur et signale encore la mise à jour d’état dans `HorsePortrait`. Le premier passage navigateur de 94 scénarios obtient 93 réussites. Sur le scénario de cavalerie mobile, Chromium ne rend plus disponible le corps d’une réponse capturée pendant la navigation. Le scénario vérifie désormais le JSON via une requête de test, puis l’affichage dans le navigateur. [Cahier de recette](cahier-de-recette.md) · [Scénario de cavalerie](../playwright/isolated/booking-session.spec.js)

La relance complète réussit **94 scénarios en 320,437 secondes**, 47 par profil Chromium, sans échec, saut ni scénario instable. Le site compilé et l’API avec droits PostgreSQL restreints tournent en recette locale. Après fermeture, les compteurs des utilisateurs, cours, stages, chevaux et rôles temporaires contrôlés sont à zéro. Empreinte SHA-256 du rapport local `cda0d2546b6cdebe7c90c1eb84a00a5e4472351ed6c53b3eb1b6630e29e38e81`.

## Charge locale du catalogue public — 13 novembre 2026

Le scénario envoie cinq lots de douze lectures simultanées, à parts égales entre cours et saisons publiés. Chaque réponse doit arriver sous cinq secondes, renvoyer HTTP 200 et contenir l’objet de démonstration attendu. Sur les 60 requêtes de chaque projet, le p95 observé lors de la relance est de **158 ms** pour le projet Playwright ordinateur et de **138 ms** pour le projet mobile, après **144 ms** et **148 ms** au premier passage. La durée inclut la lecture du JSON. Les deux projets lancent ces requêtes HTTP depuis le même ordinateur, sur le site compilé et la base isolée. Les résultats mesurent la tenue du catalogue sur ce jeu synthétique. La capacité de l’hébergement cible reste à mesurer. Le rapport Playwright contient les mesures sous `charge-locale`. [Scénario de charge](../playwright/isolated/booking-session.spec.js)

## Écrans de réservation ouverts à minuit — 13 novembre 2026

Playwright avance l’horloge du navigateur au-delà de minuit à Marseille. Le bouton de réservation d’un cours, puis le bouton d’inscription à un stage, se désactivent lorsque la licence du cavalier expire, sans rechargement. Les **deux scénarios Chromium** passent sur ordinateur et mobile, ainsi que les **193 tests frontend** et ESLint ciblé. Les données des cavaliers sont aussi redemandées au retour sur l’onglet et après un refus de réservation. [Scénario navigateur](../playwright/isolated/booking-session.spec.js)

## Expiration des justificatifs à minuit à Marseille — 13 novembre 2026

L’API et les formulaires de réservation de cours et de stage partagent le contrôle des justificatifs approuvés. Une validité reste acquise jusqu’à la fin de la date saisie à Marseille. Les tests contrôlent les deux côtés de minuit en août et en décembre, ainsi que le refus de réservation par l’API après expiration. **122 tests API ciblés sur quatre fichiers**, **193 tests frontend** et ESLint ciblé passent. [Règle commune](../packages/shared/src/riderDocuments.js) · [Tests de minuit](../apps/api/src/lib/riderDocuments.test.js)

## Bénévolat et dates de validité — 13 novembre 2026

Dans un navigateur réglé sur Los Angeles, le secrétariat rouvre une mission à l’heure de Marseille, renomme la mission et retire sa fin facultative. Le début conservé en base reste identique et la famille retrouve la même heure. Le second parcours vérifie qu’une date de validité médicale fixée au 31 décembre s’affiche le 31 décembre côté famille après validation du club. Les **quatre scénarios ciblés** passent sur Chromium, ordinateur et mobile, avec le site compilé et le compte PostgreSQL restreint. Les **193 tests frontend** et ESLint ciblé passent. [Scénarios navigateur](../playwright/isolated/booking-session.spec.js)

## Affichage du planning à l’heure de Marseille — 13 novembre 2026

Dans un navigateur réglé sur Los Angeles, la grille et le sélecteur du moniteur affichent à 10 h un cours de Marseille dont le bloc se termine à 11 h. La vue Structure conserve les mêmes commandes selon le responsable du cours. Les **193 tests frontend** et les **90 scénarios Chromium** passent sur la version compilée, dont 45 sur ordinateur et 45 sur mobile. Playwright termine en 301,205 secondes sans échec, saut ni scénario instable. Après fermeture, les comptes, cours, événements et rôles temporaires contrôlés sont à zéro. Empreinte SHA-256 du rapport local `0c9f1f1bfca99e96a14fe88bb1bb049a4563c9c12185fc97aec1b5f74794e857`. [Scénario navigateur](../playwright/isolated/booking-session.spec.js)

## Programmation des cours et stages à l’heure de Marseille — 13 novembre 2026

Avec un navigateur réglé sur Los Angeles, la création d’un stage enregistre les instants attendus et le formulaire rouvre les mêmes heures de Marseille. La série de cours créée à 10 h reste à 10 h après le changement d’heure et exclut les semaines de fermeture. Les tests unitaires vérifient le champ facultatif vide, les heures inexistantes ou répétées et la conservation d’un instant déjà enregistré à la seconde près.

Les **193 tests frontend** et les **90 scénarios Chromium** passent avec le site compilé et le compte PostgreSQL de recette restreint. Playwright termine en 314,617 secondes, sans échec, saut ni scénario instable. Après fermeture, les compteurs des comptes, cours, événements et rôles temporaires sont à zéro. L’empreinte SHA-256 du rapport Playwright local est `9596a244bcaca6401a672627e23cf6a8294c7a0efa5e6a3bce42b727ad17db3e`. [Scénarios navigateur](../playwright/isolated/booking-session.spec.js)

## Heure d’un incident à Marseille — 13 novembre 2026

Le scénario Playwright règle le navigateur sur Los Angeles. Le formulaire refuse 02 h 30 lors du passage à l’heure d’été et demande de préciser le passage lors du retour à l’heure d’hiver. Le second passage à 02 h 30 est enregistré à 01 h 30 UTC et le secrétariat lit 02 h 30 à Marseille. Le scénario poursuit la résolution de l’incident et vérifie l’historique après rechargement. Les **deux profils Chromium passent**, ainsi que les **190 tests frontend** et **91 tests API ciblés** sur les cours, les stages et les modules de phase 5. [Scénario navigateur](../playwright/isolated/booking-session.spec.js)

## Suites complètes API, frontend et navigateur — 13 novembre 2026

La suite API passe **790 tests sur 61 fichiers** en 346,34 secondes avec PostgreSQL et Redis de recette locale. La couverture V8 atteint **94,10 % des lignes**, **87,63 % des branches**, **94,04 % des fonctions** et **92,27 % des instructions** sur le périmètre instrumenté. Les quatre seuils de la CI sont franchis localement. La suite frontend passe **190 tests sur 24 fichiers** en 3,63 secondes. [Configuration de couverture](../apps/api/vitest.config.js)

La recette Playwright passe **90 scénarios en 267,651 secondes**, 45 sur le profil Chromium ordinateur et 45 sur le profil Chromium mobile. Aucun scénario n’a échoué, été sauté ou classé instable. Le site est compilé en mode production et le compte API PostgreSQL se voit refuser les sept opérations privilégiées contrôlées par le harnais. Après fermeture, les seize tables métier contrôlées sont vides et aucun rôle PostgreSQL temporaire ne subsiste. Le journal contient un avertissement de dépréciation `pg` sur les requêtes concurrentes. [Harnais de recette](../scripts/test-isolated-e2e.mjs)

Le rapport Playwright local est `test-results/isolated/report.json` au moment de l’exécution. Son empreinte SHA-256 est `0654ddaec6267cdfbaea8f651aa95463b969891a2bea3a128a5502590f769263`. Les résultats portent sur des données fictives et des intégrations simulées. [Séance d’acceptation à conduire](cahier-de-recette.md#séance-dacceptation-avec-les-utilisateurs)

Le contrôle ESLint du dépôt passe. La suite d’outillage passe **106 tests en 32,073 secondes** avec accès aux dossiers temporaires et aux ports de bouclage. La première exécution sous restrictions échoue sur les exercices qui lancent Bash ou ouvrent une écoute HTTP. La relance autorisée passe sans modification du code de l’outillage. [Configuration de la CI](../.github/workflows/ci.yml)

## Suivi administratif des incidents — 13 novembre 2026

Le scénario navigateur déclare un incident côté moniteur, puis passe à un compte du club. Il vérifie l’affichage de la séance, du cavalier et de la monture, le filtre de gravité, l’annulation de la confirmation, puis la résolution. Le signalement réapparaît dans le filtre « Résolu » après rechargement. La date affichée correspond à l’horodatage PostgreSQL. Les **deux scénarios Chromium passent** sur ordinateur et mobile avec un compte API PostgreSQL restreint. Le contrôle final ne retrouve aucun incident, utilisateur ou rôle temporaire. [Scénario navigateur](../playwright/isolated/booking-session.spec.js)

## Déclaration et résolution d’incident — 13 novembre 2026

Le serveur refuse le rattachement à un cours hors du périmètre du moniteur et un couple cavalier–monture qui ne correspond pas à l’inscription. Une déclaration cohérente est enregistrée. Deux résolutions simultanées et une relance conservent le premier horodatage. Les deux tests API ciblés passent. Sur Chromium, le moniteur sélectionne la séance, le cavalier et la monture par leur nom. Le formulaire permet aussi une déclaration sans cours. Les deux scénarios navigateur ciblés passent sur ordinateur et mobile. [Test API](../apps/api/src/tests/phase5.test.js) · [Scénario navigateur](../playwright/isolated/booking-session.spec.js)

## Changement de responsable et écran d’appel — 13 novembre 2026

La consultation d’un stage suit le responsable désigné et limite les données aux cavaliers actifs et à leurs montures. Le moniteur affecté reçoit HTTP 403 pour les opérations administratives de liste détaillée et d’attribution. Le club conserve son accès. Le remplacement transfère la consultation au nouveau moniteur avec les mêmes inscriptions. Les **16 tests API de ressources de stage passent**.

Sur l’écran d’appel, un moniteur qui sélectionne une séance après sa réattribution reçoit une indication d’accès retiré et peut actualiser ses séances. L’écran distingue ce refus d’une liste d’inscrits vide. Les **6 scénarios Chromium passent en 30,322 secondes** sur les profils ordinateur et mobile, dont les régressions du planning et de l’alerte de monture en stage. [Tests API](../apps/api/src/tests/eventResources.test.js) · [Scénario d’appel](../playwright/isolated/booking-session.spec.js)

## Périmètre des moniteurs et suite API avec couverture — 13 novembre 2026

La suite API de référence passe **788 tests sur 61 fichiers** en 361,76 secondes avant le correctif d’autorisation. La couverture V8 atteint 93,65 % des lignes, 87,31 % des branches, 93,26 % des fonctions et 91,77 % des instructions sur le périmètre mesuré. Les quatre seuils de la CI sont franchis en recette locale.

Après le correctif, **105 tests API ciblés** et **4 scénarios navigateur** passent. Le moniteur affecté et le club peuvent gérer la séance. Les lectures de la liste et des montures, la présence et les attributions sont refusées au moniteur hors périmètre. Après changement de responsable, les droits suivent la nouvelle affectation. Le planning général continue d’afficher les créneaux du club et le sélecteur d’attribution contient les séances du moniteur. Le contrôle final ne trouve aucun compte, cours, inscription ni rôle temporaire dans la base de recette. [Tests API](../apps/api/src/tests/bookingLifecycle.test.js) · [Recette navigateur](../playwright/isolated/booking-session.spec.js)

## Redémarrage avec un cache planning périmé — 13 novembre 2026

Une réservation est enregistrée alors que Redis refuse le changement de révision. Le test recrée ensuite le module de cache sans la mémoire de l’ancien processus, en conservant le même Redis. Il vérifie que l’ancienne valeur est encore présente et que la nouvelle instance du module lit PostgreSQL, retrouve la réservation et met ce résultat en cache sous ses propres clés. Les **80 tests ciblés passent en 40,58 secondes**. Le premier passage comptait aussi une clé d’un autre test. La relance initialise une révision dédiée avant la fixture. [Test de régression](../apps/api/src/tests/bookingLifecycle.test.js)

## Réservation pendant un refus du cache — 13 novembre 2026

Le test met en cache un cours vide, puis simule le refus de l’écriture de révision dans Redis. La réservation renvoie HTTP 201, débite une seule séance et crée l’avis de confirmation. Pendant le refus, la lecture reprend le résultat de PostgreSQL. Au rétablissement de Redis, la révision est publiée avant de relire le cache. Une deuxième tentative de réservation reçoit HTTP 409 et le solde reste inchangé. Les **109 tests ciblés passent sur cinq fichiers en 63,32 secondes**. [Code du test](../apps/api/src/tests/bookingLifecycle.test.js)

Le refus est simulé sur la commande de cache. Les autres usages de Redis, dont les contrôles de session, continuent de fonctionner. La reprise de publication est conservée en mémoire par le processus API. Depuis le correctif suivant, chaque démarrage utilise ses propres clés. Les anciennes clés expirent avec leur durée de vie habituelle. L’exploitation simultanée de plusieurs réplicas n’est pas couverte.

## Cohérence du planning et réservations indépendantes — 13 novembre 2026

Une lecture bloquée restitue son ancien résultat après invalidation. La lecture suivante retrouve la version actuelle et la met en cache pour les lectures suivantes. Un second test observe dans PostgreSQL une réservation bloquée sur son cours et confirme une réservation sur un autre cours avant la libération du verrou. Les deux contrats sont débités une seule fois. **78 tests ciblés passent** sur PostgreSQL et Redis locaux. [Scénarios et résultats](preuves/2026-11-13-cache-planning/README.md)

## Dernière place sous demandes simultanées — 13 novembre 2026

Douze familles demandent la dernière place d’un cours. Une seule obtient une réservation et un débit. Les onze autres reçoivent « Ce cours est complet » et gardent toutes leurs séances. L’absence déclarée avant le cours rend la séance. Les onze autres familles sollicitent à nouveau la place et une seule réservation reste active. PostgreSQL conserve la trace de la réservation libérée et confirme que seul le nouveau contrat est débité. Les deux vagues prennent 599 ms et 375 ms sur cette exécution locale. Les 48 tests du fichier de réservation passent. [Scénario et résultats](preuves/2026-11-13-reservation-simultanee/README.md)

## Navigation clavier du menu connecté — 13 novembre 2026

Le menu ouvert isole l’arrière-plan. À 320 px, Tab et Maj+Tab bouclent entre les commandes visibles. La fermeture par Échap, clic extérieur ou activation d’un lien rend le focus au bouton. Si l’écran s’élargit, le menu se ferme et le lien courant reçoit le focus dans la barre latérale. Les huit cas ciblés passent, ainsi que les 190 tests frontend. [Recette du menu](preuves/2026-11-13-menu-mobile/README.md)

## Recette navigateur complète avec rôle SQL restreint — 12 novembre 2026

Les 41 cas ordinateur et les 41 cas mobile passent sur le frontend compilé. La suite exerce les parcours famille, club et moniteur avec PostgreSQL et Redis de recette. Le contrôle après fermeture retrouve seize tables métier vides, zéro rôle de recette restant et les deux serveurs locaux arrêtés. [Rapport et portée de la recette](preuves/2026-11-12-recette-complete/README.md)

## Devis familial après republication du tarif — 12 novembre 2026

Le club reprend une saison sans contrat, modifie l’offre et la republie entre le devis et la confirmation. Le premier clic renvoie HTTP 409 sans créer d’engagement ni de facture. La famille conserve ses choix et l’interface actualise les prix et droits. Un second scénario simule l’indisponibilité du seul catalogue et vérifie le bouton d’actualisation. Les huit cas ciblés passent sur ordinateur et mobile avec le compte API PostgreSQL restreint. [Résultats et étapes](preuves/2026-11-12-devis-modifie/README.md)

## Sauvegarde pendant le remplacement d’une photo — 12 novembre 2026

L’API remplace une photo de cheval sur un volume Docker inscriptible. Le harnais retient la transaction jusqu’à l’observation de SIGTERM. Après la réponse HTTP 200 et la reprise de l’API, la restauration retrouve la nouvelle référence PostgreSQL et le fichier WebP à l’identique. L’ancienne photo est absente et le fichier témoin est intact. [Rapport de recette](preuves/2026-11-12-sauvegarde-photo/README.md)

## Sauvegarde pendant une écriture HTTP — 12 novembre 2026

L’API de l’image de production traite une modification authentifiée de cheval sur PostgreSQL jetable. Le harnais observe le verrou de la requête puis laisse le script de sauvegarde envoyer SIGTERM. Il libère le verrou après observation du signal. L’API répond 200, le producteur redémarre le même conteneur et la restauration retrouve la modification et les deux fichiers synthétiques. [Harnais et rapport de recette](preuves/2026-11-12-sauvegarde-ecriture/README.md)

## Avis financiers durables — 10 novembre 2026

Les sept tests d’intégration ciblent le refus SQL suivi d’un règlement concurrent, le refus simulé du fournisseur suivi d’une reprise, deux consommateurs simultanés, l’expiration d’une réservation abandonnée, la désactivation de l’e-mail et l’obsolescence d’une relance, l’anonymisation du compte, puis l’épuisement des tentatives et la purge. Le contrôle du refus SQL vérifie séparément la facture, la cloche et le journal. La recette API complète passe 783 tests sur 61 fichiers en 482,36 secondes avec 34 migrations sur la seule base jetable. [Tests d’intégration](../apps/api/src/tests/billingNotifications.test.js) · [ADR 068](adr/068-avis-financiers-durables.md)

La recette de facturation sur navigateur passe sur ordinateur et mobile avec un compte API PostgreSQL restreint. Deux restaurations comparent une demande d’e-mail en attente, son compteur et son échéance de reprise. L’envoi au fournisseur est simulé. [Preuves de recette](preuves/2026-11-10-avis-financiers/README.md)

## Journal financier du 10 novembre 2026

La migration numéro 33 ajoute l'historique par facture. Les 127 tests API ciblés passent en 74,24 secondes. Le scénario de refus SQL vérifie le rollback du règlement avant de rejouer deux demandes concurrentes. Les autres cas couvrent l'émission gratuite, les échéances, le paiement tardif, les remboursements, le curseur et l'anonymisation. Les deux parcours desktop et mobile passent en 23,957 secondes sur le frontend compilé. Les deux sauvegardes locales restaurées retrouvent le journal, son compteur et la protection SQL en 43,988 secondes. [Preuves et captures](preuves/2026-11-10-journal-financier/README.md)

## Recette du nouveau lockfile — 9 et 10 novembre 2026

Le lockfile `37bf42bb7a107ab1d9a29034f1ce83213f07be87384d93dbefbb8138c2b00468` résout Vitest 4.1.12, Vite 8.3.7 et les correctifs transitifs. Les 190 tests frontend passent en 5,97 secondes, puis la suite API complète passe **772/772 sur 59 fichiers en 542,53 secondes**. Les **103 tests d'outillage** passent en 48,238 secondes. L'audit complet conserve quatre entrées faibles SendGrid/deepmerge. Le contrôle CI passe sans exception et le lint termine avec l'avertissement existant de `HorsePortrait`. Le conteneur de recette correspondant passe son arrêt et sa reprise au repos en 23,123 secondes. [ADR 064](adr/064-correctifs-outillage-novembre.md)

Le 10 novembre, le build production passe en 17,12 secondes et la recette Playwright complète termine **78/78 en 362,490 secondes** sur le frontend compilé, avec 39 cas par projet desktop et mobile. Aucun saut, échec ni reprise. Quatorze tables métier sont contrôlées vides après fermeture. Cette exécution succède au global en échec du 9 novembre conservé ci-dessous. [Rapport extrait et preuves](preuves/2026-11-09-correctifs-outillage/README.md)

La recette de démonstration échoue d'abord avant tout scénario. Avec la date du 10 novembre, le concours et le stage sollicitent le même moniteur le 20 décembre. Le générateur corrige le créneau du concours en conservant le contrôle serveur. Les **5 tests d'intégration du fichier saisonnier** passent après ce changement. Les **16 parcours de démonstration** réussissent ensuite en 48,177 secondes et les quatorze tables contrôlées reviennent à zéro. [ADR 065](adr/065-conflit-calendrier-demonstration.md) · [Rapport extrait](preuves/2026-11-10-demonstration/README.md)

Les ciblages postérieurs au global navigateur ont passé : niveaux 2/2, calendrier/stage 4/4 et Checkout 4/4. L'injection d'une panne avant affectation de la fixture des niveaux produit exactement les deux erreurs attendues, puis quatorze tables contrôlées sont vides ; ces deux échecs injectés ne sont pas deux tests métier réussis. Voir [ADR 063](adr/063-preparation-prisma-et-isolation-des-fixtures.md). Aucun nouveau global navigateur n'est déduit de ces ciblages.

## Résultat navigateur global du 9 novembre

La recette sur frontend compilé termine **49 cas réussis, 13 en échec et 16 non exécutés en 1350,602 secondes**, sans reprise. Le ciblage antérieur de quatre cas ne valide pas cet ensemble. Les erreurs comprennent délais, lectures système de modules ou ressources de trace et différences de données à investiguer. Les [résultats extraits](preuves/2026-11-09-recette-globale/README.md) sont conservés. Trois comptes et un jeu de niveaux restent après nettoyage ; le setup partiel de ce fichier n'était pas couvert par son ancien nettoyage. Le correctif repose sur le tag initial, une transaction bornée aux fixtures et la fermeture en `finally`. Après contrôle du conteneur tmpfs et des seuls comptes synthétiques, la base jetable est vidée et le fichier de niveaux est relancé seul ; résultat à confirmer. Aucun succès global de recette n'est revendiqué pour l'état actuel.

## Dépendances corrigées — 9 novembre 2026

La suite API finale passe **772/772 sur 59 fichiers en 551,33 secondes**, avec Prisma/client/adaptateur PostgreSQL 7.10.1. Le global initial échoue (725/732 cas chargés, trois fichiers concernés), puis le ciblage passe 70/71 ; le dernier timeout vient du scénario de volume financier. Sa préparation utilise désormais un `INSERT … SELECT generate_series` paramétré pour 10 001 factures réelles au lieu de sérialiser autant d'objets Prisma. Les assertions 413 au-delà du seuil, CSV complet à 10 000 et contrôle du nombre inséré restent présents ; aucun délai n'est augmenté. Le ciblage financier passe 16/16 avant le global final.

Les 190 unités frontend passent en 9,20 secondes, build en 12,82 secondes (principal 557,50 kB/gzip 168,92 kB). Le contrôle sécurité production passe sans exception et ses 39 tests passent. Le global d'outillage passe 102/103 avec un lancement Bash en timeout ; la relance du fichier de restauration passe 20/20 en 39,847 secondes. L'image API corrigée passe le contrôle de processus réel au repos : readiness avant/après reprise, SIGTERM et sortie 0, 41,253 secondes, uploads éphémères et nettoyage du conteneur. Le paiement distant, la sauvegarde complète avec mutation en vol et la recette navigateur globale restent à vérifier. Voir [ADR 061](adr/061-correctifs-dependances-novembre.md) et [ADR 062](adr/062-confirmations-mobile-et-clavier.md).

## Maintenance et reprise des sauvegardes — 28 octobre 2026

`src/tests/shutdownPersistence.test.js` étend la vérification à Express et aux dépendances réelles : un PATCH administrateur est observé en attente d'un verrou de ligne PostgreSQL, puis le drain retire l'écoute HTTP. La libération permet réponse 200 et commit ; le worker engagé retient encore les déconnexions jusqu'à sa lecture SQL. Après son arrêt, PostgreSQL/Redis sont réellement fermés et la valeur est relue via une nouvelle connexion. **1/1 passe en 14,45 secondes**, avec nettoyage des fixtures et lint réussi. La tâche du worker reste synthétique ; le processus principal, le signal Docker et la reprise du conteneur ne sont pas testés ici. La régression API globale passe ensuite 772 tests sur 59 fichiers en 344,95 secondes ; résultat du lancement du 28 octobre récupéré le 9 novembre.

Après ajout des deux contrôles HTTP réels du drain, la commande complète `rtk npm run test:tooling` passe **103/103 en 41,854 secondes**, sans saut ni échec. L'inspection de `.github/workflows/ci.yml` confirme que le job Lint exécute cette même commande sous Node 22 sur Ubuntu. Cela confirme son inclusion dans la configuration CI, pas une exécution GitHub distante. Les dépendances métier du test HTTP restent simulées ; l'exercice API complète/PostgreSQL n'est pas considéré réalisé.

Les **101 tests d'outillage passent en 39,94 secondes** : vingt-sept cas producteur, vingt lecteur, garde de déploiement et contrôle d'audit. Arrêt forcé/OOM, signal TERM, changement d'état pendant capture, erreur de reprise/readiness et verrou abandonné refusent le succès ; le second producteur ne reprend pas le service du premier. Les outils Docker/rclone de ces tests sont simulés, les processus Bash et fichiers réels. La syntaxe des six scripts Bash passe.

Après résolution de l'indisponibilité transitoire de Git Bash et signal SIGTERM explicite de la fixture, l'exercice réel passe **43,284 secondes**, avec arrêt/reprise du conteneur de fichiers synthétiques, deux captures successives au même horodatage, refus concurrent, deux restaurations/comparaisons données-schéma-fichiers, refus des archives invalides, source inchangée et nettoyage complet. [Rapport original conservé](preuves/2026-10-28-maintenance-sauvegardes/README.md), cinq empreintes de scripts vérifiées. Un lancement contre la base occupée est refusé avant fixture. Pas de preuve de drain d'une requête métier en vol, d'API complète redémarrée, d'externalisation, de serveur neuf ou de RPO/RTO. Voir [ADR 060](adr/060-maintenance-des-sauvegardes.md).

## Photos et historique des chevaux — 16 et 28 octobre 2026

Le nouveau fichier API comporte seize cas. Les onze initiaux passent **1/11 sur l'ancien code**, avec orphelins et perte de monture historique reproduits. Après corrections, **42 tests ciblés/quatre fichiers passent en 29,19 secondes**, puis **771 tests API/58 fichiers en 313,83 secondes** le 16 octobre. Verrous et refus SQL réels, fichiers synthétiques et commit réel suivi d'une erreur de réponse simulée ; pas de panne réseau de commit réelle. Les **190 unités frontend/24 fichiers passent en 4,08 secondes**, build en **7,33 secondes**, principal 537,95 kB/gzip 162,19 kB, avertissement >500 kB existant.

Le ciblage navigateur du 16 passe **2/2 en 18,0 secondes**. La session globale antérieure n'étant plus accessible, seul son marqueur n'est pas présenté comme une preuve détaillée. Le 28, un nouveau lancement échoue avant tests à l'écoute du port Windows 55300. Attribution de ports loopback par le système, propagation aux deux configurations Playwright et passage du contrôle de révocation par le proxy corrigent le harnais. La recette complète passe **76/76 desktop/mobile en 537,656 secondes**, sans saut, échec ni reprise, avec rapport JSON. [Extraction des 76 résultats et captures originales inspectées](preuves/2026-10-28-photos-chevaux/README.md) conservées avec empreintes. Le lint global ne relève aucune erreur et conserve le seul avertissement `HorsePortrait`. Le formatage des fichiers pris en charge passe ; les Markdown sont ignorés par Prettier. Voir [ADR 059](adr/059-photos-chevaux-et-historique.md).

La seconde configuration est exécutée avec `--seeded` et passe **16/16 en 49,010 secondes**, sans saut ni reprise. [Rapport extrait conservé](preuves/2026-10-28-demonstration/README.md). Après son nettoyage, quatorze tables métier sont à zéro, les trois contraintes temporaires de refus SQL et les bases de restauration absentes, les quatre ports HTTP utilisés sans écoute. Seuls PostgreSQL/Redis de recette restent en service. Les liens locaux des documents contrôlés et toutes les empreintes des trois nouveaux dossiers de preuve sont vérifiés ; `git diff --check` et le formatage des nouveaux JSON/configurations passent.

## Publication des sauvegardes et deux producteurs simultanés — 16 octobre 2026

Les dix-huit premiers tests de production passent **3/18 sur l'ancien script**, reproduisant collision de `.part`, archives exposées avant fin du tar, échec après publication partielle, copie/rotation mal séquencées et rétention non bornée. Après première correction, **17/18** passent ; le gzip de texte sans entrée exploitable est encore accepté par le tar local. Le contrôle partagé refuse désormais une archive sans entrée, tandis qu'un répertoire uploads vide avec racine `./` reste accepté. Le lecteur ajoute un cas où un dump plus récent sans manifeste ne doit pas masquer la dernière paire complète.

Les **93 tests d'outillage passent en 29,33 secondes**, dont **19 du producteur** et **20 du lecteur**, ainsi que la syntaxe des cinq scripts Bash. Les appels Docker/rclone sont simulés, mais les deux producteurs du cas concurrent sont de vrais processus Bash synchronisés avec même horodatage, fichiers de sortie distincts et contenu/empreintes contrôlés. Les cas d'erreur vérifient absence de publication ou conservation de la paire locale selon la phase, absence de purge après échec et refus d'écraser une collision. Le transfert simulé vérifie trois `copyto --immutable`, manifeste en dernier.

Le harnais réel est renforcé par une barrière à l'entrée de deux vrais `pg_dump`. Il constate zéro fichier final avant leur libération puis exactement six fichiers après les deux sauvegardes réussies. Il restaure chaque paire et compare données de neuf tables métier plus les 32 migrations, schéma public et deux fichiers synthétiques. La recette finale passe en **28,222 secondes**, du **16 octobre 2026 à 14:34:25.923 UTC à 14:34:54.145 UTC**. Le nommage est gelé pour les deux processus ; il ne représente pas l'heure réelle de capture. Les cas sans schéma/altération restent refusés, la source identique et les quatorze compteurs à zéro. Bases, conteneur et répertoire temporaires sont supprimés avant le rapport.

Le [rapport conservé](preuves/2026-10-16-publication-sauvegardes/rapport-local.json) contient les quatre empreintes vérifiées, dont celle du nouveau contrôle partagé. ESLint ciblé passe. Les scripts applicatifs et migrations ne changent pas ; pas de nouvelle suite API/frontend/navigateur ou build revendiqués. Copie hors site réelle, cohérence SQL/fichiers sous écritures et reprise applicative restent distinctes. Voir [ADR 058](adr/058-publication-des-sauvegardes.md).

Le lint global passe sans erreur avec le seul avertissement connu de `HorsePortrait`. Le format global des fichiers couverts et `git diff --check` passent ; Markdown exclu du format global et contrôlé par liens. Le contrôle indépendant final compte zéro base temporaire et seulement PostgreSQL/Redis habituels.

## Restauration réellement exercée — 16 octobre 2026

Les cas nouveaux reproduisent sur l'ancien script les faux succès après erreur de comptage de la cible ou source, nettoyage refusé et archives non vérifiées. La première exécution sans élévation est empêchée par l'initialisation MSYS de Git Bash ; le harnais exige désormais un véritable code de sortie Bash pour ne pas compter un tel incident comme un refus métier. L'exécution avec outils simulés et Bash disponible permet ensuite de reproduire les défauts. Le contrôle est corrigé et l'ensemble de l'outillage passe **72/72 en 26,02 secondes**, avec les dix-huit cas de restauration et la syntaxe des quatre scripts. Après `template0`, le ciblage restauration passe **18/18 en 24,76 secondes**.

L'exercice réel utilise les scripts versionnés, de vrais `pg_dump`/`psql`/gzip/tar/empreintes, avec transport Compose adapté aux conteneurs fixes de recette. Un premier passage révèle le marqueur binaire des empreintes sous Windows ; script et lecture du harnais sont corrigés. Le lint identifie une levée d'erreur dans `finally` ; la remontée des erreurs est déplacée après les nettoyages, en conservant l'erreur initiale. Une dernière évolution copie uniquement schéma et métadonnées de migration, pas les données résiduelles d'autres modules.

La recette finale passe en **23,843 secondes**, du 16 octobre 2026 à 14:13:51.490 UTC à 14:14:15.333 UTC. Les données de neuf tables métier et de `_prisma_migrations` (32 migrations) sont identiques à la fixture source ; contraintes, index, triggers et fonctions également comparés. Deux fichiers extraits ont les empreintes originales. SQL sans schéma de hash correct et archive altérée sont refusés sans succès déclaré. Source inchangée, quatorze compteurs de base de recette à zéro, bases/dossier/conteneur temporaires nettoyés. Un contrôle indépendant relève zéro base temporaire et les deux seuls services habituels. Le [rapport conservé](preuves/2026-10-16-restauration/rapport-local.json) est rattaché aux trois scripts par empreintes vérifiées. Voir [ADR 057](adr/057-restauration-verifiee-base-et-fichiers.md).

ESLint ciblé passe ; pas de nouvelle suite API/frontend/navigateur ni de build exécuté pour ce lot d'exploitation. La CI est configurée pour cet exercice mais non exécutée à distance. La reprise sur serveur neuf, hors site, applicative et la cohérence temporelle de la paire restent non vérifiées. Le contrôle générique des tables clés n'est pas une comparaison exhaustive de toute future archive.

Le lint global passe sans erreur, avec l'avertissement connu `HorsePortrait` non modifié. Le `format:check` global passe ; `.prettierignore` exclut les Markdown, dont les liens et extraits sont contrôlés séparément. Les empreintes des trois scripts du rapport conservé correspondent aux fichiers finaux.

## Dossier de formation et captures du devis — 16 octobre 2026

Rédaction du [dossier de projet](dossier-projet-formation.md) à partir du contexte individuel RI7 confirmé et du référentiel officiel reconsulté. Les trois extraits JavaScript/Lua sont comparés au code courant ; les liens locaux sont contrôlés. Aucune maîtrise personnelle, expérience en équipe ou pagination finale n'est déduite de ces contrôles.

L'inspection des anciennes captures du devis familial révèle l'en-tête fixe déplacé au milieu de la page après le défilement automatique du clic. Le test revient en haut et attend `scrollY = 0` avant la capture pleine page. `rtk npm run test:isolated:e2e -- --grep "une famille souscrit pour deux cavaliers"` passe **2/2 desktop/mobile en 22,1 secondes**. Les captures finales sont inspectées et copiées sans retouche dans [les preuves datées](preuves/2026-10-16-contrats/README.md), avec SHA-256 et mention des fixtures synthétiques. ESLint ciblé passe. Le produit n'est pas modifié ; pas de nouvelle suite API, unités frontend ou build exécutés pour ce travail documentaire et cette capture. Les résultats globaux du lot 056 ci-dessous restent des preuves antérieures explicitement datées.

Contrôle final : **54 liens locaux** du dossier et de la notice de captures présents ; **trois extraits** conformes aux sources ; onze repères de compétences présents ; **deux empreintes SHA-256** conformes. Les quatorze tables SQL contrôlées sont vides, les contraintes temporaires absentes et les ports 55173/55300 sans écoute après cette recette. Prettier ciblé et `git diff --check` passent. Ces contrôles ne valident pas la pagination ni le rendu imprimé.

## Journal des vérifications administratives Stripe — 16 octobre 2026

**69 tests paiement en 30,11 secondes**, puis **100 tests sur deux fichiers en 35,86 secondes** après extension du masquage des auteurs anonymisés. Sept nouveaux cas : concurrence de deux auteurs avec un seul règlement/notification, refus SQL réel du journal suivi d'un rollback association/règlement puis reprise, auteur absent/client/suspendu/anonymisé refusé avant lecture Stripe, historique de vingt et une traces paginé, contrôles SQL et confidentialité. Le corps ne peut pas imposer un auteur. Migration 32 appliquée uniquement à la base isolée ; aucun historique inventé. **190 unités frontend/24 fichiers en 6,83 secondes**, build **2,50 secondes**, principal 537,95 kB/gzip 162,19 kB ; avertissement existant >500 kB. ESLint ciblé passe.

La régression complète passe **755 tests API/57 fichiers en 330,13 secondes**, puis **74/74 tests navigateur desktop/mobile en 6,4 minutes**, après le ciblage navigateur **4/4 en 38,9 secondes** et inspection de ses captures. Les vingt et une traces navigateur sont des fixtures artificielles, Stripe restant non configuré. Les quatorze tables contrôlées sont vides, les contraintes `test_checkout_link_failure` et `test_recovery_audit_failure` absentes, les ports 55173/55300 sans écoute. Lint global sans erreur, avec l'avertissement existant dans `HorsePortrait`. Voir [ADR 056](adr/056-journal-des-verifications-stripe.md).

## Tentatives Stripe durables et reprise — 16 octobre 2026

Premier ciblage **43/45** : deux attentes portent sur l'ancienne forme de clé ; elles sont adaptées au nouvel UUID de tentative, lié aux métadonnées et à la persistance. Puis **58 tests paiement en 20,50 secondes**, et **112 tests sur trois fichiers en 68,41 secondes** après extension (paiements, stages et mouvements). Les nouveaux cas provoquent deux véritables refus SQL après création Stripe simulée, puis rétablissent l'association par webhook sans double règlement/notification ; autres cas : paramètres figés, âge et clé API, sessions forgées, SQL immuable, pagination, reprise non payée et stage annulé conservé. La migration 31 est appliquée à la seule base isolée. Voir [ADR 055](adr/055-tentatives-stripe-durables.md).

Les **190 unités frontend/24 fichiers passent en 5,85 secondes**, build **4,36 secondes** (principal 537,95 kB/gzip 162,19 kB). Le nouveau navigateur passe **2/2 desktop/mobile en 17,7 secondes** : liste persistée, erreur Stripe non configuré, saisie conservée, largeur de champ et absence de débordement ; aucune reprise Stripe réussie dans le navigateur, cette branche étant testée par API avec SDK simulé. La revue ajoute la conservation du formulaire sur erreur de rafraîchissement avec données déjà chargées ; les **190 unités repassent en 5,92 secondes**, build **2,43 secondes**, principal 537,95 kB/gzip 162,20 kB. ESLint ciblé passe. La régression API complète est en cours, puis viendra le navigateur global renforcé. Les contrôles SQL d'échéance étrangère et les droits moniteur sont ajoutés à cette régression.

La suite API complète passe **748 tests sur 57 fichiers en 329,16 secondes**, dont les nouveaux contrôles SQL/RBAC. Le navigateur est renforcé pour conserver la référence sur panne de lecture puis reprise. Une capture intégrale de page vient compléter celle du panneau, partiellement recouverte par l'en-tête fixe sur mobile. Le lint du test relève `window` non déclaré dans le callback ; remplacement par `globalThis`.

La recette finale passe **72/72 desktop/mobile en 6,0 minutes**, sans hausse des délais ni reprise et après terminaison des suites API. La panne de lecture, sa reprise et le refus de vérification conservent la référence ; les captures finales du panneau et la page mobile complète sont inspectées. Les treize tables suivies sont vides après nettoyage, dont `stripe_checkout_attempts`. La contrainte temporaire de refus SQL est absente et les ports 55173/55300 sans serveur à l'écoute. Prettier ciblé et `git diff --check` passent. Le lint global termine sans erreur avec l'avertissement connu de `horse-portrait.jsx:29`, hors de ce lot. Aucun paiement ou appel Stripe réel, reprise après redémarrage réel ou conformité CDA complète n'est revendiqué.

## Tentatives Stripe durables et reprise — 16 octobre 2026

Premier ciblage **43/45** : deux attentes portent sur l'ancienne forme de clé ; elles sont adaptées au nouvel UUID de tentative, lié aux métadonnées et à la persistance. Puis **58 tests paiement en 20,50 secondes**, et **112 tests sur trois fichiers en 68,41 secondes** après extension (paiements, stages et mouvements). Les nouveaux cas provoquent deux véritables refus SQL après création Stripe simulée, puis rétablissent l'association par webhook sans double règlement/notification ; autres cas : paramètres figés, âge et clé API, sessions forgées, SQL immuable, pagination, reprise non payée et stage annulé conservé. La migration 31 est appliquée à la seule base isolée. Voir [ADR 055](adr/055-tentatives-stripe-durables.md).

Les **190 unités frontend/24 fichiers passent en 5,85 secondes**, build **4,36 secondes** (principal 537,95 kB/gzip 162,19 kB). Le nouveau navigateur passe **2/2 desktop/mobile en 17,7 secondes** : liste persistée, erreur Stripe non configuré, saisie conservée, largeur de champ et absence de débordement ; aucune reprise Stripe réussie dans le navigateur, cette branche étant testée par API avec SDK simulé. La revue ajoute la conservation du formulaire sur erreur de rafraîchissement avec données déjà chargées ; les **190 unités repassent en 5,92 secondes**, build **2,43 secondes**, principal 537,95 kB/gzip 162,20 kB. ESLint ciblé passe. La régression API complète est en cours, puis viendra le navigateur global renforcé. Les contrôles SQL d'échéance étrangère et les droits moniteur sont ajoutés à cette régression.

## Export par date de mouvement — 16 octobre 2026

Ciblage réussi : **38 tests API/3 fichiers en 29,67 secondes**, dont quatorze nouveaux cas : paiements d'échéances réels par API locale, idempotence, solde du forfait sans doublon, remboursement actuel de paiement ancien, bornes des changements d'heure, exclusions, références CSV malveillantes, refus de paramètres et accès client/moniteur/visiteur. Avec 10 001 mouvements réels, le serveur refuse l'export ; à 10 000, toutes les lignes sont présentes. Aucun paiement distant ni donnée de production utilisé.

Les **190 tests frontend/24 fichiers passent en 6,83 secondes** et le build en **5,81 secondes** (principal 537,71 kB/gzip 162,14 kB, avertissement existant >500 kB). Après remise en ordre de deux imports et ajout de l'import `Buffer` au navigateur, ESLint ciblé passe. Le nouveau parcours navigateur passe **2/2 desktop/mobile en 15,6 secondes** : vraie échéance réglée, remboursement de facture ancienne, dates invalides, erreur réseau puis reprise, contenu téléchargé et données financières inchangées. Captures inspectées sur les deux viewports. Voir [ADR 054](adr/054-export-des-mouvements-financiers.md).

La suite API globale passe **729 tests/57 fichiers en 315,61 secondes**. Deux cas supplémentaires règlent le fuseau d'une vraie transaction PostgreSQL sur New York ou Tokyo ; les bornes de Marseille restent exactes. Ce réglage est local à la transaction de test et ne modifie pas la configuration durable du serveur. Les **16 cas du module passent en 15,10 secondes** après ajout du client SQL injectable ; aucun changement de logique de date. ESLint ciblé repasse. Le lint global termine sans erreur, avec un avertissement `set-state-in-effect` dans `horse-portrait.jsx:29`, fichier non modifié par ce lot.

La recette navigateur finale passe **70/70 desktop/mobile en 5,7 minutes**, sans hausse de délais ni reprises ; les suites PostgreSQL ont été séquentielles. Les captures finales du nouvel export sont inspectées et les douze tables contrôlées sont vides après nettoyage, incluant cette fois `invoice_installments` et `invoice_refunds` en plus des dix compteurs antérieurs. Les ports 55173/55300 sont sans serveur à l'écoute. Prettier ciblé et `git diff --check` passent. La suite API globale n'est pas relancée après l'extension de fuseaux : global 729 puis seize ciblés sur l'état final, et non un global de 731 revendiqué sans exécution.

## Niveau corrigé et participations à vérifier — 16 octobre 2026

Premier ciblage **107/108** : une fixture libère directement une inscription débitée sans restituer son quota, et la contrainte SQL refuse cette incohérence. Le test utilise ensuite les vraies API d'absence et d'annulation ; **108/108 sur quatre fichiers en 63,26 secondes**. Après ajout des motifs dans l'audit d'attribution, le ciblage final passe **158/158 sur six fichiers en 86,77 secondes**. Les quatorze nouveaux cas d'intégration et trois cas unitaires contrôlent ordre SQL des niveaux, vrais débit/facture, conservation après modification, deux motifs sans doublon, exclusions, compatibilité restaurée, pagination, autorisations et anonymisation. Aucun garde-fou métier assoupli.

Les **190 unités frontend/24 fichiers passent en 5,59 secondes** ; build **5,13 secondes**, principal 537,38 kB/gzip 162,00 kB, avertissement existant >500 kB conservé. ESLint ciblé passe. Le ciblage navigateur passe **4/4 desktop/mobile en 41,7 secondes**, comprenant les deux anciens parcours responsables et les deux nouveaux parcours niveau : modification du profil, rechargement, changement de compte, consultation des deux participations et comparaison SQL des inscriptions, montures, quota et facture. Capture mobile inspectée, sans débordement ni motif masqué. Les suites globales restent à consigner après exécution. Voir [ADR 053](adr/053-niveaux-et-reservations-conservees.md).

La suite API globale passe ensuite **714 tests sur 56 fichiers en 287,06 secondes**. Une revue supplémentaire du cumul de motifs corrige le compteur de montures manquantes (distinct par inscription) et les clés React du rapport d'audit (identifiant et motif). Un quinzième cas d'intégration vérifie deux conflits pour une seule monture manquante, sans écriture. Le ciblage final passe **31/31 sur deux fichiers en 20,18 secondes**. Les **190 tests frontend repassent en 5,28 secondes**, le build en **2,00 secondes** (principal 537,38 kB/gzip 161,99 kB) et ESLint ciblé passe. La recette navigateur globale renforcée passe **68/68 desktop/mobile en 5,3 minutes**, avec les deux motifs du rapport du planning. Les captures finales sont inspectées sur les deux viewports ; les dix compteurs SQL de fixtures sont à zéro et les ports du harnais sans serveur à l'écoute. Prettier et `git diff --check` passent. Les suites PostgreSQL ont été séquentielles ; la preuve API finale est le global 714 avant ajustement, puis le ciblage 31 après celui-ci, sans nouvelle relance globale.

Recette manuelle complémentaire : réserver un cours avec plage de niveau et un stage avec monture, corriger le niveau dans le profil familial, vérifier sa persistance puis consulter « Niveau des cavaliers » au tableau de bord administrateur. Le compteur Participations doit signaler les inscriptions concernées même si Cours vaut zéro. Vérifier les deux motifs du cours, le motif cheval du stage, la conservation des réservations/quotas/factures, puis rétablir un niveau compatible et actualiser : l'alerte disparaît. Une séance commencée invite à contacter le moniteur ; elle n'est pas annulée. Cette procédure n'est pas une recette humaine déjà réalisée ; elle est détaillée dans le cahier de recette.

## Suivi des encadrements et remplacement — 16 octobre 2026

Premier ciblage API **96/98 en 59,16 secondes** : paramètre `kind[]` ignoré, puis fixture utilisant un type de compétition inexistant. Après schéma strict et fixture `competition_external`, les **98 tests sur quatre fichiers passent en 58,93 secondes**. Les seize nouveaux cas vérifient autorisations, paramètres, états incompatibles, cours exclus/commencés, compteur d'inscrits actifs, page suivante après vingt éléments, absence de données familiales, remplacement, conflit et réactivation. Les trente migrations existantes sont appliquées uniquement à la base de test éphémère ; aucun nouveau schéma SQL.

Frontend : **190 tests/24 fichiers en 4,63 secondes**, puis **3,89 secondes** sur l'état intermédiaire. Build initial **1,88 seconde**, puis **2,41 secondes** après lien vers les écrans complets et schéma strict ; principal 537,37 kB/gzip 162,00 kB, avertissement >500 kB conservé. ESLint ciblé et formatage réussis.

Le nouveau parcours navigateur passe **2/2 desktop/mobile en 20,7 secondes** : suspension via l'annuaire, signalement des deux types de séance, refus d'un remplaçant occupé, choix conservé, réparation par les vraies API, préservation des inscriptions et montures, rechargement et titre long sans débordement horizontal. Une capture du conflit est ajoutée ensuite pour la recette globale. Le démarrage Docker a nécessité de conserver un répertoire contenant uniquement un ancien socket vide inaccessible ; les détails sont dans [ADR 052](adr/052-suivi-encadrement-et-remplacement.md). Aucun volume ni donnée applicative réinitialisé par cette intervention ; les services de test restent éphémères.

La première suite API complète passe **697 tests sur 55 fichiers en 275,87 secondes**, avant la première recette navigateur globale, sans chevauchement sur la base partagée.

Le premier global navigateur passe **66/66 desktop/mobile en 5,1 minutes**. La revue UX ajoute ensuite les deux totaux simultanément pour rendre visible un stage seul derrière zéro cours. L'inspection des captures révèle aussi un sélecteur comprimé sur mobile malgré l'absence de débordement horizontal : le formulaire passe à une colonne et le test exige une largeur de sélecteur supérieure à 180 px. Le build final passe en **1,23 seconde**, principal 537,37 kB/gzip 162,00 kB. Les **697 tests API/55 fichiers repassent en 285,39 secondes**, puis les **190 unités frontend/24 fichiers en 3,83 secondes**.

La recette navigateur finale renforcée passe **66/66 desktop/mobile en 5,2 minutes**. Les captures finales ordinateur et mobile sont inspectées : les deux totaux, les titres longs, le sélecteur et le message de conflit sont lisibles ; le champ mobile est au-dessus du bouton et n'est plus comprimé. Les dix compteurs SQL suivis sont à zéro après nettoyage (`users`, `families`, `riders`, `events`, `courses`, `horses`, `spaces`, `invoices`, `invoice_items`, `horse_reassignment_tasks`). ESLint final ciblé, Prettier et `git diff --check` passent. Cette preuve locale ne constitue pas un audit d'accessibilité complet ni une validation de production.

## Encadrement des cours avant réservation — 15 octobre 2026

Avant correction, les trois cas de moniteur suspendu, anonymisé ou de rôle client échouent sur le catalogue qui propose encore le cours. Après correction, **78 tests/3 fichiers passent en 60,55 secondes**. Les nouvelles assertions HTTP refusent client et forçage administrateur sans inscription, notification de confirmation ni débit. Une réservation existante garde son débit puis peut signaler une absence et récupérer sa séance ; elle ne peut pas se réactiver tant que l'encadrement est invalide. Le remplacement par un moniteur actif via le CRUD rouvre la proposition. La concurrence observe une attente PostgreSQL `FOR SHARE OF u`, puis le refus après validation de la suspension et l'absence d'écriture.

Après retrait d'une relecture redondante sous le verrou du cours, premier global : **676/681 tests, 53/54 fichiers, en 996,71 secondes**. Les cinq échecs sont dans `core.test.js` : trois timeouts de test/préparation, dont une préparation mesurée à 649,158 secondes, puis deux collisions de fixtures. La cause de la durée inhabituelle n'est pas établie. Le fichier est rejoué seul, sans augmenter les délais ni modifier les assertions. Aucun frontend ni migration modifié ; aucun succès global annoncé. Voir [ADR 051](adr/051-encadrement-cours-avant-reservation.md).

Le fichier repasse seul **26/26 en 21,01 secondes**, sans changement de code, d'assertion ou de délai. La relance globale passe **681 tests sur 54 fichiers en 312,40 secondes**. ESLint ciblé, Prettier et `git diff --check` passent. Les tests frontend, build et navigateur du lot précédent ne sont pas réexécutés pour ce lot backend ; les propositions et les contrats HTTP sont contrôlés par intégration sur PostgreSQL isolé.

## Événements organisés avant réservation et démonstration — 15 octobre 2026

Les 89 régressions API/4 fichiers passent en 70,50 secondes, puis 18 tests de disponibilité/seeds sur deux fichiers en 26,67 secondes. Les cas vérifient refus avant facture, forçage sans contournement, historique inchangé, réparation, annulation malgré une organisation incomplète et suspension concurrente avec observation d'une attente de verrou réelle. Les deux seeds sont exécutés sur PostgreSQL isolé : ressources compatibles, neuf heures réelles pour le stage, documents/comptes des inscrits valides, factures liées, purge d'une ancienne intention de remplacement et calendrier sans extrapolation. Deux refus supplémentaires de tarif/capacité invalides sont ajoutés ensuite.

Premier global : **674/675**. Une ancienne fixture de huit heures commençait à l'heure courante et franchissait minuit après 16 h ; le nouveau contrôle la refusait correctement. La fixture utilise désormais un début le matin. La relance complète passe **675 tests/54 fichiers en 289,89 secondes**. Après stabilisation d'un autre départ API de deux heures, les **34 tests Phase 5 repassent en 33,14 secondes**. Les trente migrations existantes restent inchangées.

Frontend : **190 tests/24 fichiers**, passage intermédiaire en 4,89 secondes puis final en **4,48 secondes**. Nouveau navigateur ciblé : **2/2 desktop/mobile en 28,3 secondes**, famille bloquée puis réparation réelle, inscription avec monture et facture, rechargement sans doublon. L'actualisation manuelle est ajoutée au scénario après ce ciblage. Build initial 2,94 secondes, puis final **1,96 seconde** après messages de prix/capacité à confirmer (principal 537,18 kB/gzip 161,95 kB ; avertissement >500 kB conservé).

Premier global navigateur : **64/64 en 6,0 minutes**, puis les derniers départs des fixtures sont fixés en journée pour les exécutions nocturnes ; la recette finale passe **64/64 en 5,5 minutes**. Les **16 parcours historiques sur le seed de développement passent en 49,0 secondes**, avec paiement uniquement simulé. Après chacun de ces trois passages, les dix tables contrôlées sont vides (`users`, `families`, `riders`, `events`, `courses`, `horses`, `spaces`, `invoices`, `invoice_items`, `horse_reassignment_tasks`). ESLint final ciblé réussi avec le binaire local après une erreur de résolution du lanceur npm ; formatage/diff check réussis. Voir [ADR 050](adr/050-evenements-prets-et-demonstration.md).

## Ressources et responsable des stages — 15 octobre 2026

Les créations concurrentes cours/stage et stage/stage partagent les contrôles du moniteur et de l'espace. Nouveau ciblage initial 125/127, puis 127/127 après ordre de validation/fixture corrigés ; après confirmation du club sur les plages communes, deux réparations de stages historiques doivent renseigner aussi leurs ressources. Le ciblage final passe **39 tests API/2 fichiers en 32,58 secondes**. Les deux cas ajoutés ensuite contrôlent la comparaison des changements effectifs sur un historique et la concurrence stage/réduction de capacité. Premier global : 608 tests/52 fichiers réussis mais authentification non chargée (`debug` introuvable depuis Superagent) ; fichier et chargement vérifiés présents, aucune dépendance réinstallée. La relance globale passe **657 tests/53 fichiers en 253,10 secondes**. Trente migrations appliquées uniquement à PostgreSQL isolé, sans réécrire les anciennes lignes.

Le frontend passe **190 tests/24 fichiers en 6,61 secondes**, après correction d'une fixture de création sans ressources (189/190 au premier passage). Build initial réussi en 2,38 secondes, puis build final en **1,95 seconde** après styles de retour à la ligne des longs titres (principal 537,18 kB/gzip 161,96 kB, avertissement >500 kB conservé). Le navigateur ciblé passe **4/4 desktop/mobile en 56,2 secondes** : ressources et horaires conservés après rechargement, refus du créneau occupé sans perte de saisie, créneau contigu accepté, worker réel et notification du moniteur ouvrant ses inscrits/montures. Le scénario est ensuite renforcé avec un titre long sans espaces et contrôle de débordement dans les notifications et la fiche. La recette globale passe **62/62 desktop/mobile en 5,3 minutes**, sans délai ni reprise augmenté. Six compteurs SQL des fixtures suivies sont à zéro après recette ; la colonne d'horaires distincts est absente et les deux FK de ressources présentes. ESLint ciblé, Prettier et diff check passent. Voir [ADR 049](adr/049-ressources-des-stages.md).

## Réattribution après indisponibilité — 15 octobre 2026

Le premier ciblage termine 74/75 : l'attente historique de huit types de notification est corrigée pour suivre le référentiel partagé (neuf). Une relance échoue ensuite avant les tests pendant `prisma generate`, sans diagnostic exploitable ; aucune dépendance n'est réinstallée. Le ciblage suivant passe **77 tests sur sept fichiers en 45,49 secondes** : statut/file atomiques, quotas conservés, contraintes d'attribution, consommateurs concurrents, historique commencé, rollback notification, reprise, facture inchangée, destinataires/préférences et arrêt du worker. Un cas supplémentaire d'ancien stage sans horaires est ajouté après ce ciblage.

Les nouveaux parcours navigateur passent **4/4 desktop/mobile en 26,5 secondes**, avec le worker réel : statut changé depuis la fiche, remplacement observé en base, puis absence de candidat et notification consultable dans l'interface. Les fixtures sont supprimées par leur périmètre propre. La migration 28 est appliquée uniquement à PostgreSQL isolé. Voir [ADR 048](adr/048-reattribution-apres-indisponibilite.md).

La suite complète passe ensuite **641 tests API sur 52 fichiers en 252,01 secondes**, y compris le cas d'horaires manquants. Le premier frontend échoue avant tout test avec EPERM dans le répertoire temporaire du bac à sable Windows ; la relance hors de cette restriction passe **189 tests sur 24 fichiers en 3,48 secondes**. Build réussi en 2,34 secondes (principal 536,36 kB/gzip 161,82 kB ; avertissement >500 kB conservé), ESLint ciblé, Prettier et diff check réussis.

Premier global navigateur : **58/60 en 4,8 minutes**. Les deux échecs se produisent dans le `beforeEach` du nouveau fichier, avant l'action UI : la connexion Redis partagée a été fermée par le fichier précédent dans le même worker. Le fichier de remplacement possède désormais sa propre connexion et vérifie l'URL Redis isolée, sans augmenter délais ni reprises. La recette finale passe **60/60 en 4,7 minutes**. Cinq lectures SQL après recette retrouvent zéro utilisateur navigateur, cheval `Original`/`Remplaçant`, cours et espace de remplacement, et tâche de réattribution. Ces contrôles portent sur les fixtures identifiées, sans assertion de nettoyage exhaustif de toute donnée de test historique.

## Charge des chevaux par semaine — 15 octobre 2026

Le ciblage passe **156 tests API sur huit fichiers en 91,01 secondes** : ventilation locale, semaines de 167/169 heures, stage réparti sur deux semaines, plafond de chacune, ancien cumul ignoré, annulation/override et concurrence. Les 27 migrations existantes sont rejouées depuis zéro uniquement sur PostgreSQL isolé. Le nouveau navigateur passe **2/2 desktop/mobile en 18,5 secondes** : réponse HTTP avec 4 h et semaine identifiée, liste et fiche cohérentes après rechargement, sans les 5 h de la semaine suivante ni le compteur 9999, et sans débordement horizontal. Le contrôle SQL retrouve ensuite zéro famille navigateur et zéro cheval de cette fixture. Aucun délai ni nombre de reprises n'est augmenté. Voir [ADR 047](adr/047-charge-des-chevaux-par-semaine.md).

Après le ciblage de charge datée, la suite complète passe **625 tests API sur 50 fichiers en 246,33 secondes**, puis **189 tests frontend sur 24 fichiers en 4,63 secondes**. Les nouvelles unités de cache utilisent le vrai client TanStack et contrôlent relecture/isolation. Build réussi en 3,05 secondes (principal 536,36 kB/gzip 161,81 kB, avertissement >500 kB conservé), ESLint ciblé et `git diff --check` réussis. La recette globale passe **56/56 desktop/mobile en 4,9 minutes**, avec quatre contrôles SQL de nettoyage à zéro après recette. Deux écarts de formatage des callbacks moniteur sont corrigés ensuite sans modification de comportement.

## Plages quotidiennes des stages — 15 octobre 2026

Les 12 unités frontend ciblées passent. Les 74 tests API sur quatre fichiers passent en 53,40 secondes, avec migration uniquement sur PostgreSQL isolé (27 migrations). Le nouveau parcours navigateur passe **2/2 desktop/mobile en 23,7 secondes** : séjour incomplet refusé sans écriture ni perte du titre, ajout de deux plages, création HTTP 201, rechargement, horaires conservés dans l'éditeur et absence de débordement horizontal. Aucun délai ni nombre de reprises n'est augmenté. Après ajout des conflits dans l'autre ordre et de la restitution d'une attribution historique, la suite complète passe **615 tests API sur 49 fichiers en 275,85 secondes**, puis **187 tests frontend sur 23 fichiers en 4,80 secondes**. Build réussi en 3,14 secondes (principal 536,31 kB/gzip 161,79 kB, avertissement >500 kB conservé), ESLint ciblé et formatage réussis. La recette globale passe **54/54 desktop/mobile en 5,8 minutes**. La charge réellement hebdomadaire reste ouverte. Voir [ADR 046](adr/046-plages-quotidiennes-des-stages.md).

## Récupération et suspension sérialisées — 14–15 octobre 2026

Le contrôle SQL résiduel de la dernière recette est non vérifié : après reprise, les conteneurs de test sont arrêtés avec code 0, sans OOM ni erreur d'état Docker. Les zéros contrôlés lors du passage 51/52 ne sont pas extrapolés au passage 54/54.

La recette finale après le lot de plages quotidiennes passe **54/54 desktop/mobile en 5,8 minutes**, sans reprise ni hausse des délais. Le nouveau formulaire, la récupération, les trois scénarios profil/facture/effacement et le bénévolat passent. Cela ne démontre pas une résolution durable des erreurs intermittentes de lecture de l'environnement.

Les premiers ciblages passent 84 puis **86 tests sur quatre fichiers** ; quinze régressions utilisent PostgreSQL/Redis réels, dont attente effective derrière un verrou utilisateur, suppression concurrente, rollback de suspension après erreur SQL de révocation, invalidation des liens après réactivation et limite d'adresse normalisée répartie sur plusieurs IP fictives. Seule la sortie mail est interceptée ; le lien généré est réellement consommé par l'API. La recette navigateur utilise un lien fictif contrôlé pour représenter sa livraison, sans envoi externe.

Les unités frontend sont d'abord interrompues par une erreur de lecture de dépendance, puis passent **175 tests sur 22 fichiers en 4,80 secondes**, sans réinstallation. Build réussi en 4,60 secondes : principal 534,08 kB/gzip 160,92 kB, avertissement existant. ESLint et formatage ciblés passent. La première suite API globale échoue avec deux suites non chargées et un worker interrompu ; ses 542 tests réussis ne constituent pas une validation globale. La relance n'a pas de résultat récupérable. Le 15 octobre, après inventaire des processus en lecture seule, une nouvelle exécution isolée est lancée. Voir [ADR 045](adr/045-recuperation-et-suspension-serialisees.md).

La reprise du 15 octobre passe **605 tests API sur 49 fichiers en 288,24 secondes**, avec les 26 migrations depuis zéro sur la base jetable. Les deux dépendances locales sont saines. Aucun redémarrage du moteur Docker ni mise à jour de dépendance n'est effectué. L'environnement local Node 24 Windows diffère du Node 22 déclaré par la CI et les Dockerfiles ; la CI distante n'est pas exécutée. Le nouveau navigateur reste à vérifier.

Le nouveau navigateur passe seul **2/2 desktop/mobile en 22 secondes** : demande, confirmation discordante sans changement SQL, reset, retrait du jeton d'URL, révocation de l'accès ancien, reconnexion, réutilisation refusée et nouvelle demande accessible. Les délais et reprises restent inchangés. La recette globale reste à vérifier.

La première recette globale termine **47/48 en 11,8 minutes** : la récupération passe sur les deux formats, mais le long parcours profil/facture/effacement desktop dépasse les 30 secondes lors de la consultation de facture. Le serveur est sain depuis le contexte hôte ; la sonde sandboxée initiale ne prouvait pas son arrêt. Le parcours est réparti en trois scénarios autonomes, sans retrait d'assertions ni hausse de délais/reprises. Les préconditions des consultations et de l'effacement utilisent `updateMe` et des contrats réels, chaque scénario ayant sa famille. Ils passent seuls **6/6 en 1,5 minute**. La recette globale de 52 tests reste à vérifier ; la latence produit n'est pas déclarée corrigée.

La seconde recette globale termine **51/52 en 8,7 minutes**. La récupération et les trois scénarios profil/facture/effacement passent sur desktop/mobile. Le changement de compte bénévolat mobile affiche un overlay Vite `UNKNOWN: unknown error, open .../apps/web/index.html`, confirmé par le journal serveur ; le bouton attendu ne peut donc pas être trouvé. La cause système de cette erreur de lecture reste non démontrée. Aucun délai ni nombre de reprises n'est changé. Après recette, les contrôles SQL trouvent zéro famille navigateur et zéro saison de précondition restante. Aucun succès global n'est déduit de ces 51 réussites.

Le même scénario de bénévolat est ensuite rejoué sans modification : **2/2 desktop/mobile en une minute**. Ce succès ciblé ne démontre pas la correction de l'erreur de lecture de l'environnement ni une réussite globale.

## Adresse de facturation et opposition — 14 octobre 2026


L'émission refuse une adresse absente sans opposition explicite, avec rollback du brouillon, du contrat ou de l'inscription payante. La préférence de profil est conservée à l'émission et exclut l'adresse du document. Les anciens instantanés v1 restent lisibles sans inventer d'opposition. Les **171 unités frontend sur 21 fichiers passent en 6,53 secondes** ; le premier passage détecte une prévisualisation erronée, corrigée. Le ciblage API initial passe 117/118 et détecte un champ non enregistré par le parcours client ; après correction, la suite globale passe **590 tests sur 48 fichiers en 278,47 secondes**.

Les 26 migrations sont appliquées uniquement à PostgreSQL isolé. Prisma valide ; build réussi en 14,84 secondes, principal 533,89 kB/gzip 160,86 kB avec avertissement existant. ESLint rencontre une erreur système de lecture de dépendance, puis le contrôle relancé passe. Ciblage final des cas sans adresse et nouveau navigateur à vérifier. Voir [ADR 044](adr/044-adresse-de-facturation-et-opposition.md).

Les cas finaux passent **46/46 sur deux fichiers en 35,10 secondes**, dont le stage gratuit sans adresse et l'émission avec opposition et adresse null. Le nouveau navigateur passe seul **2/2 desktop/mobile en 31,6 secondes** : refus 400 sans écriture, sélection conservée, profil enregistré/rechargé, inscription 201 et détail de facture avec omission explicite. La recette globale reste à vérifier.

La première recette globale passe **45/46 en 7,5 minutes**. Réservation desktop échoue juste après le clic sur l'affichage du bouton d'absence ; la trace confirme pourtant création 201 et lecture 200 avec inscription active. Le test exige désormais la réponse réelle 201 avant l'assertion d'interface, sans hausse de délais ni reprises. Il passe ensuite seul **2/2 desktop/mobile en 18,3 secondes**. La cause de latence n'est pas établie et une nouvelle recette globale reste à vérifier.

La recette finale passe ensuite **46/46 desktop/mobile en 4,3 minutes**, sans hausse de délais ni reprises. Les contrôles ESLint/formatage relancés passent, ainsi que `git diff --check`. Le premier échec et la latence non expliquée restent documentés ; le dernier résultat n'est pas une preuve d'exécution distante ou de préparation complète à la production.

## Identité figée de facturation — 14 octobre 2026



Les nouvelles factures ponctuelles, saisonnières, de stage et de démonstration capturent les coordonnées imprimées à l'émission. Sept unités vérifient validation, copies défensives, sérialisation, prévisualisation et traitement des historiques inconnus/corrompus. Les **168 tests frontend sur 21 fichiers** passent en 3,95 secondes. Les **76 tests API ciblés sur cinq fichiers** passent en 49,69 secondes, puis la suite globale passe **586 tests sur 48 fichiers en 225,38 secondes**. La migration d'identité porte le total à 25, appliquées uniquement à PostgreSQL isolé.

Les régressions SQL/HTTP vérifient invariance après changement du profil/émetteur, conservation après effacement et refus de remplacement de l'identité/date d'émission. Après ajout de l'export de portabilité, les **dix tests d'invoiceCompliance** passent de nouveau en 17,04 secondes. Le PDF est testé en génération, sans inspection visuelle dédiée. Le parcours navigateur de profil/suppression est renforcé pour vérifier les coordonnées originales du contrat dans le dialogue. Voir [ADR 043](adr/043-identite-figee-des-factures.md).

Le parcours renforcé passe seul **2/2 desktop/mobile en 1,2 minute**, puis la recette globale passe **44/44 en 5,1 minutes**, sans hausse des délais ni reprises. Le build final passe en 5,35 secondes ; principal 533,58 kB, gzip 160,78 kB, avertissement existant. ESLint ciblé, formatage JS/Markdown et `git diff --check` passent. Ces validations n'incluent pas de déploiement réel ni de vérification juridique des mentions et conservations.

## Décisions documentaires et journal atomique — 14 octobre 2026


Téléversement admin et décisions médicales/licence écrivent désormais statut et journal dans la même transaction. L'acteur est requis. Le motif libre n'est pas recopié dans le journal ; celui-ci porte le résultat et une nouvelle action de licence. La migration `20261014160000_document_review_audit` ajoute cette action uniquement au PostgreSQL de test lors de la validation.

Les **76 tests ciblés sur trois fichiers** passent en 40,41 secondes. Six nouveaux cas couvrent les erreurs de clé étrangère réelles du journal, le rollback du statut/validité, la conservation de l'ancien fichier et le retrait du nouveau, l'approbation/refus de licence journalisés et le refus sans acteur. La suite API complète passe **582 tests sur 48 fichiers en 234,13 secondes** avec 24 migrations appliquées uniquement à la base isolée.

Le nouveau parcours navigateur passe seul desktop/mobile : **2 tests en 17,9 secondes**, validation médicale puis refus de licence, états UI/HTTP/SQL et deux traces attribuées à l'admin. La recette globale passe ensuite **44/44 en 3,8 minutes**, sans hausse de délais ni reprises. ESLint ciblé et `git diff --check` passent ; Prisma valide le schéma et Prettier valide JS/Markdown. Le premier contrôle Prettier incluant Prisma échoue faute de parseur, puis les contrôles sont séparés sans installation de plugin. Le harnais nettoie les seuls journaux des cavaliers de ses fixtures avant leurs parents. Aucun frontend produit ne change ; unités frontend et build précédemment réussis ne sont pas réexécutés pour ce lot backend. Voir [ADR 042](adr/042-decisions-documentaires-et-journal-atomique.md).

Après sortie normale de la recette, une lecture SQL agrégée confirme **0 compte navigateur, 0 journal associé aux admins navigateur et 0 saison `Précondition contrats`**. Le premier diagnostic de lecture échoue sur l'échappement d'un nom de colonne, puis la commande corrigée réussit. Le nettoyage après arrêt brutal reste non vérifié.

## Profils, effacement et coordonnées nullables — 14 octobre 2026

Les mutations de compte/cavalier/documents/préférences sont sérialisées avec l'effacement sous verrou utilisateur puis cavalier. Les files de justificatifs excluent les comptes supprimés. L'action admin sur une famille supprimée produit 409, sans expirer sa propre session. La compensation de fichier vérifie les références sous verrou avant retrait ; si l'issue n'est pas observable, le fichier est conservé et une reprise durable reste à prévoir. Les logs admin après commit restent un chantier distinct.

Les premières gardes passent 91 tests ciblés ; l'extension aux profils de compte passe 126 tests sur quatre fichiers. La suite complète passe ensuite **573 tests API sur 48 fichiers en 233,87 secondes**, incluant 24 nouveaux cas. Le premier navigateur échoue desktop/mobile sur sauvegarde HTTP 400 : le formulaire transforme téléphone/adresse vides en null mais le schéma API refuse ce null. ADR 041 corrige l'idempotence ; neuf tests d'aller-retour JSON et deux tests HTTP famille/admin sont ajoutés.

Les **161 tests frontend sur 20 fichiers** passent en 4,03 secondes ; build final réussi en 2,37 secondes (bundle principal 532,38 kB, gzip 160,30 kB ; avertissement existant). La suite complète passe alors **575 tests API sur 48 fichiers en 226,55 secondes**. La seconde tentative navigateur obtient 200 puis échoue sur le rôle recherché : la confirmation est `status`, le test cherchait `alert`. Le sélecteur est corrigé sans changement UI/délais.

La compensation est enfin renforcée pour préserver un fichier encore référencé en cas d'issue de commit inconnue. Les **74 tests ciblés sur deux fichiers** passent en 24,43 secondes, y compris ce contrôle supplémentaire. ESLint ciblé, Prettier et `git diff --check` passent sur ces modifications. La suite API complète finale et le navigateur restent à terminer. Aucun accusé de commit réellement perdu ni panne disque n'est simulé. Voir [ADR 040](adr/040-ecritures-de-profil-et-effacement.md) et [ADR 041](adr/041-coordonnees-de-profil-et-aller-retour-json.md).

Le nouveau parcours navigateur passe ensuite seul : **2 tests desktop/mobile en 25,2 secondes**. Il vérifie modification et rechargement de profil, suppression, effacement des cavaliers, révocation persistée, conservation de facture et refus de reconnexion. La suite API complète finale passe **576 tests sur 48 fichiers en 223,94 secondes**, incluant 25 cas de confidentialité et les deux tests HTTP de coordonnées. La recette navigateur complète passe ensuite **42/42 en 3,4 minutes**, sans hausse de délais ni reprises. Les suites sont exécutées successivement sur la base isolée et les autres chantiers restent ouverts.

Après sortie normale de la recette finale, une lecture SQL agrégée constate **0 compte navigateur, 0 compte de test effacé et 0 saison `Précondition contrats`**. Ce contrôle ne garantit pas le nettoyage après arrêt brutal ou l'absence d'anciens fichiers orphelins. Les limites sont conservées dans ADR 040.

## Calendrier des cours ponctuels — 14 octobre 2026

La création ponctuelle, le déplacement et les changements de statut ne contournent plus la saison publiée ni les fermetures. La reprise du calendrier refuse tous les cours non annulés le recouvrant, y compris les ponctuels/brouillons. Les corrections de libellés historiques restent possibles. Les frontières de calendrier partagent le verrou de publication/reprise et leurs écritures sont transactionnelles.

Après une tentative arrêtée avant tests faute de canal Docker, le moteur répond à nouveau. Le premier ciblage passe 92/93 ; une fixture historique fermée tentait encore une création API désormais interdite. Sa précondition est corrigée par insertion directe isolée et les **93 tests sur trois fichiers passent en 47,12 secondes**, incluant douze nouveaux cas et la concurrence création/reprise. Les **152 tests frontend sur 19 fichiers** passent en 3,72 secondes ; build réussi en 3,32 secondes (bundle principal 532,36 kB, gzip 160,28 kB, avertissement existant). ESLint ciblé, Prettier et `git diff --check` passent. La suite API globale et le parcours navigateur refus/conservation de saisie/jour de reprise restent à vérifier. Aucune migration nouvelle ni modification de données réelles. Voir [ADR 039](adr/039-calendrier-des-cours-ponctuels.md).

La suite API complète passe ensuite **549 tests sur 47 fichiers en 225,74 secondes**. Les tests navigateur sont lancés seulement après sa sortie. Le nouveau scénario passe seul desktop/mobile : **2 tests en 23 secondes**, avec refus 400, message et saisie conservée, absence de cours en SQL, puis création 201 au jour de reprise et heure Paris persistée. La suite navigateur complète passe ensuite **40/40 en 3,3 minutes**, sans modification des délais/reprises. Ce temps inférieur au passage précédent ne démontre pas une optimisation de performance du produit. Les avertissements Node/pg restent présents. Une lecture SQL agrégée après la sortie normale confirme zéro compte navigateur, zéro saison `Précondition contrats` et zéro cours `Cours ponctuel calendrier` ; le nettoyage après arrêt brutal reste non vérifié.

## Parcours autonomes de bénévolat et réservation — 14 octobre 2026

Les deux scénarios longs sont répartis en cinq parcours : souscription UI/facture/rechargement ; réservation/absence sur contrats propres ; inscription/désinscription bénévole ; changement de compte sur mission occupée ; refus de suppression admin/fermeture du dialogue. Les préconditions utilisent les services métier réels et sont nettoyées. Les assertions antérieures sont conservées, avec contrôles SQL de la mission et de l'inscription après refus admin. Les dix premiers cas desktop/mobile passent en 1,7 minute. Le changement de compte est renforcé pour remplir le cache avant déconnexion et passe seul : deux tests en 36,6 secondes.

La suite complète passe **38/38 en 7,3 minutes**. Délais, reprises, configurations et code produit restent inchangés. Le contrôle UI de restitution est ensuite précisé sur le cavalier effectivement débité, pour éviter un succès grâce au solde inchangé de l'autre cavalier. Son premier ciblage passe mobile mais échoue desktop avant réservation, dans le helper login : réponse 200 après environ 3,79 secondes, portail authentifié mais tableau de bord toujours en chargement au terme de l'assertion de cinq secondes.

Le helper attend désormais la réponse login réelle (200 ou 401 selon le cas), puis conserve l'assertion d'écran et le délai global. Les deux cas de restitution passent ensuite en 1,3 minute (29,1 s desktop / 17,0 s mobile). La proximité du délai reste un risque de stabilité. La suite globale finale passe **38/38 en 8,6 minutes**, avec helper commun et solde ciblé. ESLint ciblé repasse après une erreur de lecture locale de dépendance, et Prettier passe sur l'état final. Les avertissements Node/pg persistent et la latence produit n'est pas considérée corrigée par le seul découpage. Les suites API/frontend ne sont pas réexécutées pour ce lot portant uniquement sur la recette. Voir [ADR 038](adr/038-parcours-benevolat-et-reservation-autonomes.md).

Après sortie normale de la suite finale, les comptes agrégés sur PostgreSQL isolé sont **0 utilisateur `@browser-test.local`, 0 mission `Mission navigateur`, 0 saison `Précondition contrats`**. Le contrôle porte uniquement sur ces fixtures ; le nettoyage après arrêt brutal reste non vérifié.

## Dates civiles et reprise des validations — 14 octobre 2026

Docker Desktop est redémarré avec autorisation explicite et le moteur répond à nouveau. Les **73 tests API ciblés** `auth.test.js`/`core.test.js` passent en 58,95 secondes. Le rollback SQL avec conservation du justificatif fictif et les rejets HTTP de naissance d'ADR 036 sont vérifiés. Les nouveaux cas couvrent aussi les échéances impossibles, la déclaration sans naissance, la reprise après correction et la concurrence déclaration/effacement suivie d'une demande après suppression.

Les **152 tests frontend sur 19 fichiers** passent en 7,45 secondes. Le build réussit en 5,10 secondes (bundle principal 532,36 kB, gzip 160,30 kB ; avertissement existant supérieur à 500 kB). ESLint ciblé et `git diff --check` passent. La suite API complète et le navigateur restent à vérifier. Les 23 migrations concernent uniquement la base isolée recréée après redémarrage ; aucune donnée réelle n'est modifiée. Voir [ADR 037](adr/037-dates-civiles-et-declaration-sante.md).

La suite API complète passe ensuite **537 tests sur 47 fichiers** en 392,73 secondes après les corrections finales. Les avertissements Node sur `shell: true` et pg sur des requêtes concurrentes persistent ; aucun déploiement réel n'est exécuté.

Le parcours navigateur de naissance inconnue, correction et déclaration passe seul sur desktop/mobile : **2 tests en 30,4 secondes**. La recette complète passe ensuite **29 tests sur 32 en 8,6 minutes**. Les trois échecs dépassent le délai global de 30 secondes : bénévolat desktop/mobile et souscription mobile. Le parcours santé passe dans cette suite également. Aucun délai, retry ou assertion n'est modifié pour obtenir ces résultats.

La lecture des traces est limitée aux durées, noms d'actions, méthodes/chemins et statuts HTTP, sans en-têtes, tokens ou contenus. La souscription mobile reçoit 201 pour le contrat et 201 pour la réservation ; sa réservation dure environ 1,398 seconde. Les traces montrent aussi des coûts de préparation de fixture navigateur de 17,808 secondes pour le bénévolat desktop et 13,775 secondes pour la souscription mobile. Ces durées ne doivent pas être additionnées sans tenir compte des actions imbriquées. Le timeout desktop survient à la fermeture du dialogue après le refus attendu de supprimer une mission occupée. La cause de la lenteur et la granularité de ces scénarios restent ouvertes ; aucun succès global navigateur n'est revendiqué.

## Effacement des profils — 14 octobre 2026

Les **64 tests API ciblés** `auth.test.js`/`core.test.js` passent en 28,54 secondes après la première correction ; la migration 20261014120000 est appliquée uniquement à la base dédiée. Les **135 tests frontend sur 19 fichiers** passent en 12,51 secondes après validation du rejet des naissances implicites et compatibilité ISO.

Le rollback SQL réel avec justificatif fictif, les trois rejets HTTP de naissance et le scénario navigateur de date inconnue sont ajoutés ensuite. La suite API complète est interrompue après erreurs 500 du moteur Docker sur inspection du conteneur et info. Les processus identifiés de cette suite sont confirmés arrêtés. Les tests ajoutés et la validation API globale restent non vérifiés ; aucune autre suite ne démarre sur la base pendant cette exécution. Voir [ADR 036](adr/036-effacement-des-profils.md).

Le build frontend final réussit (532,47 kB, gzip 160,29 kB), avec l'avertissement de taille existant. ESLint ciblé et le contrôle des espaces Git passent. Aucun déploiement ou migration sur des données réelles n'est exécuté. La nullabilité du modèle Merise et la documentation de pseudonymisation sont mises à jour ; elles ne concluent pas à une conformité RGPD complète.

## Parcours de contrats autonomes — 14 octobre 2026

Le scénario de trente secondes cumulant calendrier, souscription, réservation, paiements et consultation admin est réparti en trois tests. Les assertions, captures et délais sont conservés. Chaque parcours familial possède ses compte/famille/cavaliers/saison, avec préconditions créées via les services métier réels. Les **six tests ciblés** passent sur desktop/mobile en 1,5 minute : publication 14,3/15,5 s, souscription/réservation 20,7/11,2 s, paiement/admin 12,9/5,9 s. Ce passage ne prouve pas encore l'exécution autonome du dernier test ni la réussite globale. Voir [ADR 035](adr/035-parcours-contrats-autonomes.md).

Le scénario paiement/admin passe ensuite **seul sur desktop et mobile**, deux tests en 24,8 secondes, sans exécuter publication ou souscription UI auparavant. La suite complète passe enfin **30 tests sur 30** en 2,9 minutes, quinze parcours sur desktop/mobile, sans augmentation des délais ni reprises. Les familles et saisons des deux nouveaux parcours sont propres à chacun et nettoyées en fin de suite. ESLint ciblé, Prettier et `git diff --check` passent. Aucun code applicatif ni migration n'est modifié dans ce lot ; les suites API/frontend et le build ne sont pas réexécutés. Les avertissements Node/pg du harnais restent présents.

## Vitrine publique fidèle au catalogue — 14 octobre 2026

Les **122 tests frontend sur 17 fichiers** passent en 4,87 secondes. Les quatre nouveaux cas contrôlent heure locale été/hiver, transition et jour civil différent du jour UTC. Les **quatre tests navigateur ciblés** passent en 17,3 secondes : deux scénarios sur desktop/mobile avec catalogue simulé et fuseau Los Angeles. Ils distinguent chargement/vide/erreur, vérifient le réessai et le jour/prix du résultat, sans événement de remplacement fictif. Un scénario UTC+14 est ensuite ajouté pour les dates civiles des offres. Voir [ADR 034](adr/034-vitrine-sans-evenements-fictifs.md).

La première suite complète donne **24 réussites sur 26** en 5,1 minutes ; les six nouveaux cas passent, mais le parcours de souscription dépasse son délai global sur desktop/mobile. Le helper de connexion conserve désormais le document lorsque le formulaire est déjà affiché après logout, sans changer assertions ni délais. La relance donne **25 réussites sur 26** en 3,8 minutes : tous les nouveaux cas et la souscription mobile passent ; la souscription desktop atteint la consultation finale admin puis dépasse 30 secondes. La trace n'identifie pas un refus métier. La fiabilité globale de ce long parcours reste à investiguer ; aucun résultat vert intégral n'est annoncé.

Le build réussit (bundle principal 532,45 kB, gzip 160,27 kB), avec l'avertissement de taille existant. ESLint ciblé, Prettier et `git diff --check` passent. Aucun backend ni schéma n'est modifié dans ce lot ; les 528 tests API du lot précédent ne sont pas réexécutés.

## Arrêt propre et readiness — 14 octobre 2026

Les **53 tests API ciblés** de shutdown/readiness/surface d'authentification passent en 33,52 secondes. Le test du **vrai point d'entrée** passe séparément : processus Node enfant, mode test, connexions PostgreSQL/Redis isolées, readiness 200, événements locaux SIGTERM/SIGINT et sortie 0. Ce premier smoke passe en 18,37 secondes, dont 6,78 secondes pour le cas ; la validation complète suit le durcissement des gardes d'environnement et du nettoyage des timers de test. Il ne prouve pas la livraison du signal par Docker Linux. Voir [ADR 033](adr/033-arret-et-retrait-readiness.md).

La suite API complète passe ensuite **528 tests sur 47 fichiers** en 286,52 secondes. Le smoke du point d'entrée est inclus après les gardes dotenv dans l'enfant et le nettoyage des timers de test. ESLint ciblé, Prettier et `git diff --check` passent. Les deux modèles Compose sont validés structurellement sans démarrage ni secrets privés (production sans interpolation). Les suites frontend/navigateur ne sont pas réexécutées pour ce lot serveur ; aucun schéma ni migration supplémentaire n'est ajouté.

## Readiness des dépendances — 14 octobre 2026

Les **45 tests API ciblés** de `healthProbe.test.js`, `healthReadiness.test.js`, `health.test.js` et `authSurface.test.js` passent en 23,38 secondes. Ils couvrent les réponses 200/503, la séparation liveness/readiness, les connexions réelles de test, la surface publique minimale, les erreurs sans détail sensible, les appels concurrents, le cache, les timers et le transport bloqué sans accumulation de requêtes. Les **54 tests d'outillage** passent, dont le refus de succès du déploiement après échec de readiness. Voir [ADR 032](adr/032-readiness-des-dependances.md).

La suite API complète passe ensuite **515 tests sur 44 fichiers**, en 351,79 secondes. Aucun schéma ni migration supplémentaire n'est ajouté. ESLint ciblé, Prettier et `git diff --check` passent. Les tests frontend et navigateur ne sont pas réexécutés dans ce lot de santé serveur ; leur dernier passage ne prouve pas les modifications du proxy.

Compose préproduction est validé avec le fichier exemple et `--no-env-resolution`. La validation production avec interpolation échoue sur les secrets laissés vides dans son exemple ; la validation structurelle avec `--no-interpolate --no-env-resolution --quiet` passe. Aucun env privé ni service distant n'est utilisé. Nginx n'est pas exécuté : son image n'est pas disponible localement, et aucun téléchargement n'est lancé.

## Déploiement de la révision testée — 14 octobre 2026

`npm run test:tooling` passe **53 tests** en environ 5,17 secondes : 39 cas d'audit et 14 cas Bash de déploiement. Les scripts réels sont exécutés dans des fixtures temporaires ; les commandes Git/Docker/curl/flock sont simulées. Le premier lancement ne démarre pas Bash normalement (permission MSYS du sandbox Windows). Après relance autorisée, tous les cas passent ; le harnais refuse désormais ces sorties système anormales afin de ne pas annoncer des faux succès de refus. Aucune opération réelle de déploiement, de changement de branche ou de réseau n'est exécutée. Voir [ADR 031](adr/031-deploiement-revision-testee.md).

## Garde-fou d'audit CI — 14 octobre 2026

`npm run test:tooling` passe **39 tests**, avec le runner natif Node, en environ 192 ms. Les réponses npm et dates sont simulées : processus interrompu, timeout, JSON d'erreur/tronqué, format/compteurs incohérents, gravités, exceptions expirées/invalides, graphe absent/cyclique, propagation/déduplication et code de sortie. Un cas empêche la promotion artificielle d'une advisory moderate par la gravité agrégée high de son paquet. Aucun accès réseau, installation ni écriture en base n'est nécessaire. La CI lance ces tests avant son audit réel. Les suites applicatives du lot précédent ne sont pas réexécutées pour ces scripts sans changement applicatif. Voir [ADR 030](adr/030-audit-ci-bloquant.md).

## Séries hors fermetures — 14 octobre 2026

Les trois fichiers ciblés `courseScheduling.test.js`, `core.test.js` et `seasons.test.js` passent **72 tests** après les sept nouveaux cas de calendrier. Deux cas supplémentaires contrôlent ensuite le déplacement d'une occurrence vide et la publication d'un brouillon historique pendant une fermeture. Les **118 tests frontend** passent en 4,46 secondes. Voir [ADR 029](adr/029-series-hors-fermetures.md).

La suite complète passe ensuite **503 tests API sur 42 fichiers**, en 223,66 secondes. Aucun schéma ni migration supplémentaire n'est ajouté. Les neuf nouveaux cas de calendrier passent, dont les écritures concurrentes. Les séries historiques restent conservées.

La suite navigateur complète passe **20 tests sur 20** en 2,8 minutes, sans reprise ni augmentation des délais. Le parcours de série vérifie sur desktop et mobile : parent du 11 octobre à 10 h de Marseille, absence des 18/25 octobre et 1er novembre, enfants des 8/15 novembre à 10 h malgré le changement d'offset, bilan de trois exclusions et formulaire réinitialisé. Ces dates sont une fixture explicite ; aucun calendrier n'est importé lors du test. ESLint ciblé, Prettier et `git diff --check` passent. Le build réussit avec l'avertissement existant de bundle supérieur à 500 kB. Les cours ponctuels et les séries historiques restent des limites ouvertes.

## Délais HTTP et reprise de session — 13–14 octobre 2026

Les **118 tests frontend sur 17 fichiers** passent en 2,59 secondes. Les nouveaux cas couvrent les délais JSON/refresh (15 s), upload (60 s), export (120 s), le corps bloqué après réception des en-têtes, le signal d'annulation et le nettoyage des timers. Ils vérifient aussi la conservation du token sur HTTP 500/503/429, `REFRESH_RACE` et réponse invalide, l'absence de rejeu et de déconnexion après une panne temporaire, et le message d'incertitude après interruption d'une mutation.

Le nouveau parcours navigateur passe **2 tests sur 2** en 28,8 secondes : un HTTP 503 injecté une seule fois au refresh initial affiche un message et un bouton de reprise, puis le vrai cookie permet de retrouver la famille et son quota sur desktop/mobile. Ce test ne simule pas une rotation dont la réponse serait perdue.

La première suite complète donne **14 réussites sur 20** en cinq minutes. Les six échecs concernent trois parcours qui changent de compte (stage, souscription, bénévolat), sur desktop et mobile : le test naviguait vers `/login` dès le clic de déconnexion. Les traces montrent la requête logout interrompue et l'attente du champ Email. Le helper attend désormais une réponse 204 puis l'écran Connexion avant toute navigation. Aucune assertion métier n'est retirée et les délais restent identiques. La relance du 14 octobre s'arrête initialement avant les tests : moteur Docker Desktop indisponible. Ce n'est ni une réussite ni un nouvel échec applicatif.

Après démarrage de Docker Desktop, la suite complète passe **20 tests sur 20**, dix parcours sur desktop et mobile 375 px, en trois minutes. Toutes les migrations existantes sont appliquées à la base de test neuve ; aucune migration supplémentaire n'est créée. Les changements de compte des parcours stage/souscription/bénévolat passent avec le helper synchronisé. Les dossiers d'artefacts transitoires pendant l'exécution ne constituent pas une preuve d'échec ; le résultat terminal fait foi. Aucun délai ni nombre de reprises n'est augmenté. La réussite de ce passage ne démontre pas la cause de la latence historique du calendrier.

Le build frontend réussit (bundle principal 532,45 kB, gzip 160,28 kB), avec l'avertissement de taille existant. ESLint ne relève aucun problème dans les fichiers de ce lot ; Prettier et `git diff --check` passent. Les avertissements Node/pg du harnais restent présents et ne sont pas attribués à un défaut précis sans diagnostic supplémentaire.

L'inspection de la trace de l'échec précédent de souscription montre que le POST calendrier répond 201 après environ 4,56 secondes. Le refresh initial répondait 200 en environ 67 ms. La cause de la latence et de l'attente de mise à jour UI reste non établie. Aucun délai ni nombre de reprises du harnais n'est augmenté. Aucun test API n'est réexécuté pour ce lot frontend ; la dernière suite backend reste celle des 494 tests du lot précédent. Voir [ADR 028](adr/028-delais-http-et-reprise-session.md).

## Séries à heure de Marseille — 13 octobre 2026

La suite complète passe **494 tests API sur 42 fichiers** en 190,41 secondes. Les six nouveaux cas unitaires vérifient les deux changements d'heure, le jour civil différent du jour UTC, les millisecondes, les heures inexistantes/doubles et la borne annuelle. Trois tests API supplémentaires vérifient les heures en base, le conflit à l'heure corrigée et le refus sans création partielle. Les **100 tests frontend sur 17 fichiers** passent, dont la validation de la borne annuelle dans le schéma partagé ; une saison de septembre à juin reste permise.

Le premier passage ciblé avait 42 réussites et 3 échecs liés aux anciennes fixtures UTC. La troisième occurrence dépassait la borne devenue plus tôt dans la journée locale ; deux conflits devenaient des créneaux contigus avec le nouvel offset. Les cas ordinaires de concurrence utilisent désormais une date fixe hors transition et les cas DST leurs propres dates explicites. Le test métier existant conserve sa couverture de trois occurrences grâce à une borne qui les inclut dans les deux offsets. La suite complète ci-dessus est exécutée après ces adaptations.

Le build web réussit, avec le bundle principal de 531,61 kB et l'avertissement de taille existant. ESLint conserve uniquement l'avertissement préexistant de `horse-portrait.jsx`. Aucune migration n'est ajoutée et aucune série historique n'est automatiquement déplacée. Les vacances et fermetures restent contrôlées à la réservation, pas encore filtrées à la génération. Voir [ADR 027](adr/027-recurrence-heure-du-club.md).

La suite navigateur complète donne **17 réussites sur 18**, en 2,7 minutes, sans reprise ni augmentation des délais. Le nouveau parcours de série à heure de Marseille réussit sur desktop et mobile : saisie de 10 h dans le fuseau explicite Europe/Paris, parent à 08 h UTC avant le passage d'automne, deux occurrences à 09 h UTC après, confirmation et réinitialisation du formulaire. Le seul échec concerne l'ancien parcours de souscription desktop, après « Enregistrer le calendrier » : le tarif n'est pas encore affiché au bout de cinq secondes. L'arbre accessible montre le formulaire désactivé, indiquant une mutation encore en attente. Aucun refus de validation ni erreur API n'est démontré par cette capture. La latence intermittente observée lors des passages antérieurs reste à diagnostiquer ; la réussite mobile et celle des nouvelles séries ne suffisent pas à la déclarer résolue.

## Ressources et séries du planning — 13 octobre 2026

Après protection transactionnelle des ressources, la suite complète passe **485 tests API sur 42 fichiers** en 177,11 secondes. Les seize tests de `courseScheduling.test.js` couvrent moniteurs/espaces concurrents, publications de brouillons, changements de moniteur, déplacements simultanés, séries atomiques et auto-chevauchantes, compte suspendu/anonymisé, capacité du lieu facultative, modifications concurrentes de capacité et préservation de l'historique. Avant le dernier cas de capacité absente, les quatre fichiers ciblés avaient passé 85 tests.

Le nouveau parcours admin passe **2 tests navigateur sur 2**, Chrome desktop et mobile 375 px, en 25,5 secondes : un cours dans un autre espace avec un moniteur déjà occupé est refusé en 409 avec message visible, le titre reste saisi, aucun cours n'est créé, puis le créneau contigu est accepté en 201 et le formulaire est réinitialisé. Le fuseau réel du navigateur est utilisé pour les champs `datetime-local`.

Toutes les écritures et migrations de préparation concernent uniquement PostgreSQL jetable ; aucune migration supplémentaire n'est ajoutée à ce lot. Cette validation ne prouve pas la disponibilité d'un moniteur/espace pour les stages, qui n'ont pas ces relations structurées. Elle ne vérifie pas non plus la performance du mutex sous charge. Voir [ADR 026](adr/026-ressources-du-planning.md).

La suite navigateur complète passe ensuite **16 tests sur 16** (huit parcours sur desktop et mobile), en 2,3 minutes, sans reprise automatique ni augmentation des délais. Le scénario de disponibilité cours/stages passe également dans ce lot. ESLint ne signale aucune erreur et conserve un avertissement préexistant dans `horse-portrait.jsx`. Prettier et `git diff --check` passent. L'instabilité de chargement/refresh observée dans les exécutions précédentes ne s'est pas manifestée dans ce passage ; sa cause reste à diagnostiquer.

## Disponibilité cours/stages — 13 octobre 2026

La suite complète passe **469 tests API sur 41 fichiers**, dont les dix scénarios de `scheduleConflicts.test.js`. Elle vérifie les chevauchements dans les deux sens, les stages entre eux, les bornes contiguës, la concurrence sur un cavalier ou un cheval, le déplacement d'un cours, la libération après absence, la durée projetée et le signalement des doubles affectations historiques. Aucun conflit n'est contournable par `force`.

Les **99 tests frontend sur 17 fichiers** passent et le build web réussit. Son avertissement de bundle principal supérieur à 500 kB subsiste. Le premier essai ciblé avait échoué sur la désérialisation du résultat SQL `void` du verrou consultatif ; l'appel corrigé via `$executeRaw` a permis les 108 tests ciblés, puis la suite complète avec un cas supplémentaire.

Les tests utilisent exclusivement PostgreSQL et Redis locaux jetables, sans appel de paiement réel. Le calcul de charge par semaine civile et les heures effectives des stages sur plusieurs jours restent non résolus. Voir [ADR 025](adr/025-conflits-cours-stages.md).

Le nouveau parcours navigateur conserve la navigation dans l'application : la réservation du cours disparaît après inscription au stage, puis revient après annulation. Le premier passage complet donne 10 réussites et 4 échecs : deux assertions confondaient l'historique de l'absence avec la proposition de réservation ; deux autres échecs concernaient les chargements mobiles, avec une transaction de refresh `P2028` dans le journal API. L'assertion vérifie désormais le bouton de réservation, en conservant l'historique. Le second passage donne **13 réussites sur 14** : le parcours ajouté passe sur mobile, mais son démarrage desktop reste sur le skeleton de planning au-delà du délai d'attente. Les délais et reprises du harnais n'ont pas été augmentés. La fiabilité intermittente de chargement/connexion reste à diagnostiquer ; ce lot ne prétend pas la résoudre.

La reprise ciblée du nouveau parcours passe ensuite **2 tests sur 2**, desktop et mobile, en 19,8 secondes au total. Elle démontre le retrait et le retour du bouton avec le cache conservé ; elle ne transforme pas le passage complet à 13/14 en une suite entièrement stable.

## Registre des remboursements manuels — 13 octobre 2026

La suite complète a passé **459 tests API sur 40 fichiers** après création de `InvoiceRefund`, et les **99 tests frontend** passent. La migration `20261013180000_manual_stage_refunds` a été exécutée uniquement sur la base jetable.

| Parcours | Preuve effectivement exécutée |
|---|---|
| Consignation concurrente | Un seul remboursement, même identifiant pour deux requêtes identiques ; référence contradictoire refusée ; auteur et montant conservés — `phase5.test.js` |
| Autorisation et validation | Famille/moniteur refusés ; confirmation, référence et date exigées ; jour antérieur au paiement ou futur refusé — `phase5.test.js` |
| Facture et réinscription | Facture initiale toujours payée, référence Stripe conservée, remboursement lié à l'ancienne facture, nouvelle facture lors de la réinscription — `phase5.test.js` |
| Solde mensuel | Brut et remboursements distingués ; remboursement d'un paiement antérieur donnant un net négatif — `phase5.test.js` |
| Calendrier comptable | Hiver, été et changements de mois à minuit Paris indépendants de la date UTC — quatre cas `parisCalendar.test.js` |
| Export CSV | Montants d'origine conservés, date et somme remboursées exportées, référence protégée contre l'injection de formule — `invoiceCsv.test.js` |
| PDF | Génération avec TVA et remboursement présent dans les données, buffer PDF valide — `invoicePdf.test.js` ; lisibilité visuelle non vérifiée |

Le registre affirme que l'administrateur a confirmé une opération effectuée ; il ne confirme pas le virement auprès d'une banque et ne génère pas un avoir. Aucun remboursement réel ou appel Stripe n'est exécuté. Le CSV existant filtre toujours les factures par leur date d'émission, ce qui ne remplace pas un journal des remboursements par date de mouvement. Voir [ADR 024](adr/024-registre-des-remboursements-manuels.md).

Les **12 parcours Chrome desktop/mobile passent** après extension du scénario de stage. Celui-ci vérifie le refus d'un formulaire incomplet sans écriture, la confirmation explicite, le montant et l'auteur enregistrés, l'affichage à la famille, puis une réinscription créant une facture distincte. Les cinq autres parcours restent réussis sur les deux formats. Le build réussit avec l'avertissement de bundle principal supérieur à 500 kB ; ESLint ne présente pas d'erreur et conserve l'avertissement antérieur de `horse-portrait.jsx`.

## Cycle de vie des stages — 13 octobre 2026

La suite complète API a passé **450 tests sur 39 fichiers** après la correction du cycle de vie des stages. Les **29 tests `phase5.test.js`** ont ensuite passé après ajout du cas d'effacement des textes facultatifs et correction de la normalisation de la chaîne vide. Les **99 tests frontend sur 17 fichiers** passent également. Build frontend réussi ; avertissement de bundle principal supérieur à 500 kB conservé. ESLint ne comporte pas d'erreur ; l'avertissement existant de `horse-portrait.jsx` reste présent.

| Parcours | Assertions effectivement exécutées | Preuve |
|---|---|---|
| Inscription payante | Facture et inscription dans la même transaction ; aucune inscription ni facture après erreur simulée du service de facturation | `phase5.test.js` |
| Annulations concurrentes | Deux réponses idempotentes ; charge du cheval retirée une seule fois, facture impayée annulée | `phase5.test.js` |
| Stage payé annulé | Statut payé, date et référence conservés ; inscription annulée visible à l'administration | `phase5.test.js` |
| Paiement tardif | Cible financière réglée une fois après annulation ; inscription jamais réactivée | `phase5.test.js`, appel du service de règlement dans une transaction PostgreSQL |
| Isolation familiale | Liste personnelle filtrée ; annulation d'autrui 404 ; utilisateur anonyme 401 | `phase5.test.js` |
| Annulation hors délai | Stage commencé refusé, inscription inchangée | `phase5.test.js` |
| Modification et suppression | Dates fusionnées, capacité, tarif d'un stage occupé, champs facultatifs et historique protégés | `phase5.test.js` |
| Nouvelle inscription | Nouvelle facture après annulation impayée, ancienne facture conservée ; tarif affiché périmé refusé | `phase5.test.js` |

Le paiement tardif de ce lot est testé au niveau du service de règlement ; les contrôles de session Stripe font l'objet des tests `payment.test.js`, sans appel réseau réel. Le remboursement manuel effectué, sa comptabilisation et la réinscription après régularisation ne sont pas encore implémentés. Voir [ADR 023](adr/023-cycle-de-vie-des-stages.md).

Les **12 parcours navigateur passent sur Chrome desktop et mobile 375 px**, dont le nouveau parcours de stage : prix visible, inscription conservée après rechargement, annulation de facture impayée, nouvelle inscription, paiement fictif déjà reçu conservé après annulation et signalement côté admin. Le scénario constate également l'absence de débordement horizontal sur son écran famille.

Le premier passage avait **8 réussites et 4 échecs** : deux provenaient du nouveau test cherchant `alert` au lieu du rôle réel `status` du message de succès ; deux autres concernaient des délais de chargement/connexion mobile. Un journal API montrait une transaction de renouvellement de session expirée après 16 secondes pour une limite de 5 secondes. La relance suivante s'est arrêtée en préparation avec `P1001` sur PostgreSQL jetable, malgré le healthcheck Docker sain. Après contrôle de disponibilité, les 12 scénarios ont réussi sans modification des délais applicatifs ou des seuils du harnais. La cause de l'instabilité locale n'est pas établie ; le passage réussi ne constitue pas une preuve de comportement sous charge ni de disparition de tout risque de timeout.

> Livrable Phase 1, **enrichi à chaque phase**. Scénarios fonctionnels par module, reliés aux
> user stories (`docs/backlog.md`). En Phase 6, ce cahier dérive le cahier de recette exécuté en
> préproduction (`docs/cahier-de-recette.md`).
>
> Statuts : ⬜ à exécuter · ✅ conforme · ❌ non conforme · ➖ non applicable à cette phase.
> Les colonnes « Automatisé » référencent les tests Vitest/Supertest/Playwright correspondants.

## Environnements d'exécution

| Type | Où | Quand |
|---|---|---|
| Tests unitaires / intégration | CI (GitHub Actions) + poste dev | À chaque commit |
| Tests fonctionnels manuels | Environnement Docker dev (seed `seed.js`) | Fin de chaque phase |
| Recette | Préproduction (seed `seed-recette.js`) | Phase 6, avant chaque mise en prod |

Comptes de test (seed dev) : `admin@equime.local` (admin) · `coach@equime.local` (moniteur) ·
`lina@equime.local`, `alex@equime.local` (clients) — mot de passe commun `Equime!2026`.

---

## Module 0 — Socle (Phase 0)

| ID | Scénario | Étapes | Résultat attendu | Auto | Statut |
|---|---|---|---|---|---|
| T-0.1 | Santé de l'API | GET /health | 200, `status: ok`, état Redis | ✅ Supertest | ✅ |
| T-0.2 | Route inconnue | GET /nope | 404, erreur structurée `NOT_FOUND`, pas de stack | ✅ Supertest | ✅ |
| T-0.3 | Config invalide | Démarrer l'API sans `DATABASE_URL` | Crash explicite listant la variable manquante | ✅ `env.test.js` / Zod boot | ✅ |
| T-0.4 | Vitrine placeholder | Ouvrir http://localhost:5173 | Thème navy/or, polices chargées, un seul CTA or | manuel | ✅ |

## Module 1 — Authentification (Phase 2)

| ID | Scénario | Étapes | Résultat attendu | Auto | Statut |
|---|---|---|---|---|---|
| T-1.1 | Inscription nominale | POST /auth/register (email neuf, mdp fort) | 201, famille créée, connexion automatique | ✅ intégration | ✅ |
| T-1.2 | Email déjà pris | Register avec email existant | Erreur générique, pas de fuite d'existence | ✅ intégration | ✅ |
| T-1.3 | Mot de passe faible | Register mdp < 12 caractères | 400 Zod avec message d'aide | ✅ intégration | ✅ |
| T-1.4 | Connexion OK | Login lina@equime.local | 200, access en mémoire, cookie refresh httpOnly | ✅ intégration | ✅ |
| T-1.5 | Connexion KO | Login mauvais mot de passe | 401 générique | ✅ intégration | ✅ |
| T-1.6 | Compte banni | Login utilisateur banni | 403, connexion refusée | ✅ intégration | ✅ |
| T-1.7 | Rotation du refresh | Attendre expiration access → appel API | Refresh silencieux, requête rejouée, ancien refresh révoqué | ✅ intégration + `apiClient.test.js` | ✅ |
| T-1.8 | Réutilisation détectée | Rejouer un refresh déjà rotaté | 401, **toute la famille révoquée**, session légitime déconnectée | ✅ intégration | ✅ |
| T-1.9 | Route protégée sans token | GET /api/v1/auth/me sans Bearer | 401 | ✅ intégration | ✅ |
| T-1.10 | Rôle insuffisant | Client sur route admin | 403 | ✅ intégration | ✅ |
| T-1.11 | Rate limiting | 11 logins ratés en 15 min même IP | 429 | ✅ intégration | ✅ |
| T-1.12 | Mot de passe oublié | Demande + reset via lien email | 200 systématique ; nouveau mdp actif ; sessions révoquées | ✅ intégration | ✅ |
| T-1.13 | Déconnexion | Logout puis rejeu de l'ancien access | 401 (blacklist Redis) | ✅ intégration | ✅ |
| T-1.14 | Suppression compte RGPD | DELETE /auth/me avec confirmation | 204, anonymisation, factures conservées, sessions révoquées | ✅ `auth.test.js` | ✅ |

## Module 2 — Famille & cavaliers (Phase 3)

| ID | Scénario | Étapes | Résultat attendu | Auto | Statut |
|---|---|---|---|---|---|
| T-2.1 | Ajout cavalier | Client ajoute un cavalier complet | 201, visible dans la liste famille | ✅ intégration | ✅ |
| T-2.2 | Isolation famille | Lina tente GET des cavaliers d'Alex | 403/404 — aucune fuite | ✅ `core.test.js` | ✅ |
| T-2.3 | Déclaration certificat médical (ADR 010) | Attestation sur l'honneur cochée + date de validité, sans fichier | Statut « en attente », date d'attestation enregistrée ; le club valide après avoir vu l'original | ✅ `core.test.js` | ✅ |
| T-2.4 | Upload invalide | .exe renommé en .pdf, ou 8 Mo | 400 — MIME réel et taille contrôlés | ✅ `core.test.js` | ✅ |
| T-2.5 | Aucune donnée de santé stockée | Déclaration sans attestation ; téléversement d'un fichier `medical_certificate` ; anciens fichiers au démarrage | 400 et 400 ; dossier des anciens certificats supprimé (idempotent) | ✅ `core.test.js`, `admin.test.js` | ✅ |
| T-2.6 | Affinités | Déclarer favori + à éviter | Persisté, unique par couple, visible en Phase 4 dans les scores | ✅ `horseAssignment.test.js` | ✅ |

## Module 3 — Cavalerie & espaces (Phase 3)

| ID | Scénario | Étapes | Résultat attendu | Auto | Statut |
|---|---|---|---|---|---|
| T-3.1 | CRUD cheval | Admin crée/modifie/supprime | Badges de statut conformes au design system | ✅ `horses.test.js` | ✅ |
| T-3.2 | Changement de statut | Passer Sultan `injured` → `fit` | Historique cohérent, cheval redevenu éligible | ✅ `horses.test.js` | ✅ |
| T-3.3 | Carnet de santé | Ajouter une entrée vétérinaire | Listée anti-chronologiquement ; moniteur lit, seul admin écrit | ✅ `horses.test.js` | ✅ |
| T-3.4 | Conflit d'espace | 2 cours simultanés même espace | Refus avec message explicite | ✅ intégration | ✅ |

## Module 4 — Cours & planning (Phase 3)

| ID | Scénario | Étapes | Résultat attendu | Auto | Statut |
|---|---|---|---|---|---|
| T-4.1 | Récurrence 8 semaines | Créer cours hebdo avec date de fin | 8 séances générées rattachées à la série | ✅ unit (recurrence.js) + intégration | ✅ |
| T-4.2 | Annulation d'une séance | Annuler séance 3 seulement | Les 7 autres inchangées ; notification `course_cancelled` aux inscrits | ✅ `core.test.js` | ✅ |
| T-4.3 | Inscription niveau OK | Emma (G3) sur cours G2-4 | 201, quota décrémenté | ✅ intégration | ✅ |
| T-4.4 | Inscription niveau KO | Lucas (initiation) sur cours G5+ | 400 avec raison | ✅ `core.test.js` / courses | ✅ |
| T-4.5 | Cours complet | Inscrire au-delà de la capacité | Refus explicite | ✅ `core.test.js` / phase5 | ✅ |
| T-4.6 | Présences | Moniteur pointe présent/absent/excusé | Persisté ; absence → notification famille | ✅ `core.test.js` + E2E-3 | ✅ |
| T-4.7 | Cache planning | 2 lectures puis mutation puis relecture | 2ᵉ lecture servie par Redis ; mutation invalide le cache | ✅ `core.test.js` / `planningCache.test.js` | ✅ |

## Module 5 — Attribution des chevaux (Phase 4) ⭐

| ID | Scénario | Étapes | Résultat attendu | Auto | Statut |
|---|---|---|---|---|---|
| T-5.1 | Cas nominal | Séance seed : Emma (favori Indigo disponible) | Indigo attribué (+10) ; la séance compte 1 h dans la charge de sa semaine | ✅ `horseAssignment.test.js` + phase4 | ✅ |
| T-5.2 | Affinité avoid | Seul cheval restant : « à éviter » | Attribué en dernier recours ou conflit signalé selon score −15 | ✅ unit | ✅ |
| T-5.3 | Cheval surchargé | Charge = max | Écarté de l'éligibilité | ✅ unit | ✅ |
| T-5.4 | Aucun éligible | Tous blessés/repos | 0 attribution, conflit par inscription, transaction propre | ✅ unit + intégration | ✅ |
| T-5.5 | Égalité de scores | Deux chevaux à score égal | Départage déterministe (documenté), résultat stable | ✅ unit | ✅ |
| T-5.6 | Cheval déjà pris | 2 cavaliers visent le même favori | Le 2ᵉ reçoit le suivant au classement | ✅ unit | ✅ |
| T-5.7 | Atomicité | Erreur simulée en cours d'attribution | ROLLBACK complet — aucune écriture partielle | ✅ intégration | ✅ |
| T-5.8 | Override manuel | Moniteur remplace le cheval | La séance passe dans la charge du nouveau cheval, plus dans celle de l’ancien (dérivée) | ✅ phase4 / phase5 | ✅ |
| T-5.9 | Audit batch | POST /admin/compatibility-audit | Rapport complet, **aucune écriture** | ✅ phase4 | ✅ |
| T-5.10 | Cavalier sous le niveau du cheval | Galop 1, seul cheval restant en galop 3–7 | **Non attribué** automatiquement (conflit) ; proposé en override avec avertissement (ADR 009) | ✅ unit | ✅ |
| T-5.11 | Cavalier au-dessus du niveau du cheval | Galop 4, poney initiation–galop 2 disponible | Pénalité −20 : un cheval adapté passe devant ; avertissement affiché | ✅ unit | ✅ |
| T-5.12 | Cavalier le plus contraint d'abord | Galop 4 inscrit avant un débutant, un seul poney | Le débutant reçoit le poney, le confirmé le cheval restant ; résultats dans l'ordre d'inscription | ✅ unit | ✅ |
| T-5.13 | Charge hebdo dérivée (ADR 010) | 11 h la semaine précédente, une séance annulée, un cavalier excusé | Aucune ne compte : la charge ne reprend que les séances actives de la semaine | ✅ `horses.test.js`, `phase5.test.js` | ✅ |
| T-5.14 | Semaine ISO, heure de Paris | Dimanche 23 h 30 et lundi 0 h 30, semaines de changement d'heure, 31 décembre | Semaine du lundi 00:00 au lundi suivant ; 167 h ou 169 h aux changements d'heure | ✅ `weeks.test.js` | ✅ |
| T-5.15 | Stage à cheval sur deux semaines | Stage du dimanche au lundi | Seule la part comprise dans chaque semaine est comptée | ✅ `horseLoad.test.js` | ✅ |

### Jeu d'essai — fonctionnalité la plus représentative : l'attribution des chevaux

> Exigé par le plan du dossier (RE CDA) : données en entrée, attendues, **obtenues**, et
> **analyse des écarts**. Exécuté sur la fonction réelle `simulateHorseAssignments`
> (`apps/api/src/services/horseAssignment.js`), sans base de données. Il est automatisé
> dans `horseAssignment.test.js` (« jeu d'essai »).

**Données en entrée**

| Cheval | Statut | Plage de niveau | Charge semaine | Rôle dans l'essai |
|---|---|---|---|---|
| Tornade | apte | galop 3 → galop 7 | 2 h / 10 | cheval confirmé |
| Caramel | apte | initiation → galop 2 | 1 h / 10 | poney débutant |
| Éclair | apte | galop 3 → galop 7 | 9 h / 10 | confirmé, très chargé |
| Brume | **indisponible** | galop 1 → galop 5 | 0 h | doit être écarté |
| Saphir | apte | galop 1 → galop 4 | **10 h / 10** | au plafond, doit être écarté |

Cavaliers, dans l'ordre d'inscription : **Emma** (galop 4, favori : Éclair), **Tom**
(galop 1), **Léa** (galop 5, évite Tornade), **Hugo** (initiation). Séance d'une heure.

**Première exécution — règle d'origine (niveau compatible = +5 seulement)**

| Cavalier | Attendu (logique métier) | Obtenu | Écart |
|---|---|---|---|
| Emma, galop 4 | Tornade | **Caramel** (−5 ; Tornade aussi à −5) | ❌ Égalité départagée par la charge : un poney débutant pour une cavalière confirmée |
| Tom, galop 1 | Caramel | **Tornade**, cheval galop 3–7 (−10) | ❌ **Débutant sur un cheval confirmé : risque de sécurité** |
| Léa, galop 5 | Éclair | Éclair (−40) | ✅ |
| Hugo, initiation | Caramel ou conflit | Conflit « aucun cheval éligible » | ⚠️ Caramel lui convenait, pris par Emma |
| Brume, Saphir | Écartés | Écartés | ✅ |

**Analyse des écarts**

1. Le bonus de niveau (+5) vaut exactement une heure de charge (−5) : un cheval
   inadapté mais moins chargé passe devant un cheval adapté.
2. L'attribution est gloutonne, dans l'ordre d'inscription : en prenant le poney, Emma
   prive les deux cavaliers suivants.
3. L'incompatibilité de niveau ne déclenchait aucun avertissement ; seule l'affinité
   « à éviter » en déclenchait un.

Le moniteur pouvait corriger à la main, mais l'algorithme proposait un choix dangereux.
Correction : **règle de niveau asymétrique** (ADR 009).

**Seconde exécution — après correction**

| Cavalier | Attendu | Obtenu | Écart |
|---|---|---|---|
| Emma, galop 4 | Tornade | **Tornade** (−5) ; Caramel à −25 avec l'avertissement « Cheval d'un niveau inférieur au cavalier » | ✅ |
| Tom, galop 1 | Caramel | **Caramel** (0) ; Tornade et Éclair exclus (sous-niveau) | ✅ |
| Léa, galop 5 | Éclair | **Éclair** (−40) | ✅ |
| Hugo, initiation | Conflit (3 chevaux éligibles pour 4 cavaliers) | **Conflit** | ✅ inévitable, signalé au moniteur |

Aucune attribution dangereuse. Tom et Hugo n'ont chacun qu'un cheval possible, le même
poney : à égalité de contrainte, l'ordre d'inscription les départage.

**Troisième correction — le cavalier le plus contraint choisit en premier** (ADR 009)

L'écart 2 (ordre glouton) subsistait dans d'autres configurations. Cas ajouté au jeu
d'essai : Emma (galop 4) inscrite avant Hugo (initiation) ; Tornade (galop 3–7, 6 h de
charge) et Caramel (poney, 0 h).

| Cavalier | Avant (ordre d'inscription) | Après (le moins de chevaux possibles d'abord) | Écart |
|---|---|---|---|
| Emma, galop 4 | Caramel (−20 contre −25 pour Tornade) | **Tornade** | ✅ |
| Hugo, initiation | Conflit : Tornade lui est interdite | **Caramel** | ✅ plus de conflit évitable |

Le jeu d'essai principal donne le même résultat qu'à la seconde exécution.

## Module 6 — Facturation & abonnements (Phase 4)

| ID | Scénario | Étapes | Résultat attendu | Auto | Statut |
|---|---|---|---|---|---|
| T-6.1 | Pricing | Famille 2 cavaliers, plan Classique | Prix = plan − 10 % (règle famille nombreuse) — `pricing.js` pur | ✅ `pricing.test.js` | ✅ |
| T-6.2 | Réductions cumulées | Cas 3 cavaliers | Meilleure règle appliquée (15 %), jamais de prix négatif | ✅ `pricing.test.js` | ✅ |
| T-6.3 | Cycle de facture | brouillon → envoyée → payée | Numérotation unique ; notifications `invoice_created`, `payment_confirmed` | ✅ `phase4.test.js` / `payment.test.js` | ✅ |
| T-6.4 | Paiement simulé client | Lina paie FAC-2026-0002 | Statut payé côté client ET admin | ✅ E2E `billing-flow.spec.js` | ✅ |
| T-6.5 | Relance impayé | Relancer FAC-2026-0004 (overdue) | Notification `invoice_reminder` selon préférences | ✅ `phase4.test.js` | ✅ |
| T-6.6 | Isolation | Alex tente GET facture de Lina | 403/404 | ✅ `phase4.test.js` | ✅ |
| T-6.7 | PDF facture | Admin GET `/invoices/:id/pdf` (brouillon OK) ; client GET après envoi ; autre famille 404 | `Content-Type: application/pdf`, magic `%PDF` | ✅ `invoicePdf.test.js`, `phase4.test.js` | ✅ |
| T-6.8 | Mentions obligatoires (ADR 010) | Club assujetti à 5,5 %, facture de 89 € TTC ; club non assujetti | 84,36 € HT + 4,64 € de TVA ; sinon mention « TVA non applicable, article 293 B du CGI » ; immatriculation, n° TVA et adresse du client imprimés | ✅ `vat.test.js`, `invoicePdf.test.js` | ✅ |
| T-6.9 | TVA figée à l'émission | Envoi d'une facture à 5,5 %, puis taux de l'instance changé à 20 % | La facture garde 5,5 % et 4,64 € | ✅ `invoiceCompliance.test.js` | ✅ |
| T-6.10 | Export comptable CSV | Période du 1er au 30 septembre ; brouillon et facture d'octobre présents | Seules les factures émises sur la période ; HT/TVA/TTC ; 403 pour un client ; 400 si période inversée ; formule neutralisée | ✅ `invoiceCompliance.test.js`, `invoiceCsv.test.js` | ✅ |
| T-6.11 | Stripe Connect | Instance reliée au compte `acct_club_pilote` | Session créée avec l'en-tête `Stripe-Account` ; commission seulement si configurée ; événement d'un autre compte ignoré | ✅ `payment.test.js` | ✅ |

## Module 7 — Événements (Phase 5)

| ID | Scénario | Étapes | Résultat attendu | Auto | Statut |
|---|---|---|---|---|---|
| T-7.1 | API publique | GET /api/v1/events sans auth | 200, stages à venir (vitrine) | ✅ `phase5.test.js` | ✅ |
| T-7.1b | Newsletter | POST /api/v1/public/newsletter email invalide / valide | 400 Zod ; 201 + consentement stocké | ✅ `newsletter.test.js` | ✅ |
| T-7.2 | Réservation | Inscrire Emma au stage | Confirmée si places, notification envoyée | ✅ `phase5.test.js` | ✅ |
| T-7.3 | Capacité épuisée | Inscrire au-delà de la capacité | Refus explicite | ✅ `phase5.test.js` | ✅ |

## Module 8 — Messagerie, incidents, bénévolat, notifications (Phase 5)

| ID | Scénario | Étapes | Résultat attendu | Auto | Statut |
|---|---|---|---|---|---|
| T-8.1 | Contacts filtrés | Client liste ses contacts | Moniteurs + admin seulement (jamais d'autres clients) | ✅ `phase5.test.js` | ✅ |
| T-8.2 | Fil de conversation | Envoyer/recevoir, marquer lu | `lastReadAt` par participant ; polling rafraîchit | ✅ `phase5.test.js` | ✅ |
| T-8.3 | Incident critique | Moniteur déclare `critical` | Visible en alerte dashboard admin | ✅ `phase5.test.js` | ✅ |
| T-8.4 | Bénévolat complet | S'inscrire sur mission pleine | Refus, places restantes exactes | ✅ `phase5.test.js` | ✅ |
| T-8.5 | Préférences respectées | Désactiver email `invoice_created` puis créer facture | In-app envoyée, email non envoyé | ✅ `phase5.test.js` | ✅ |

## Module 9 — Administration (Phases 4-5)

| ID | Scénario | Étapes | Résultat attendu | Auto | Statut |
|---|---|---|---|---|---|
| T-9.1 | KPIs dashboard | Charger le dashboard admin | Occupation, CA, charge chevaux exacts vs seed | ✅ `admin.test.js` | ✅ |
| T-9.2 | Ban immédiat | Bannir un client connecté | Sessions révoquées, reconnexion refusée | ✅ `admin.test.js` | ✅ |
| T-9.3 | Validation documents | Approuver/refuser un certificat | Statut mis à jour, motif obligatoire si refus | ✅ `admin.test.js` | ✅ |

## Parcours E2E (Phase 6 — Playwright)

**4 parcours métier critiques (E2E-1–4) + extension fumée/modules (E2E-5–13).**

Les règles métier trop lourdes (upload PDF, reset mot de passe, ban, refresh 15 min, XSS/SQL, attribution algorithmique) restent en Vitest/Supertest.

| ID | Parcours | Couvre | Auto | Statut |
|---|---|---|---|---|
| E2E-1 | Visiteur : inscription client puis déconnexion | T-1.1, T-1.13 | `auth.spec.js` | ✅ |
| E2E-2 | Client : ajout cavalier + réservation + consultation planning | T-2.1, T-4.3 | `client-flow.spec.js` | ✅ |
| E2E-3 | Moniteur : accès planning + appel (socle attribution/présences) | T-5.1, T-5.8, T-4.6 | `instructor-flow.spec.js` | ✅ |
| E2E-4 | Client : paiement facture + contrôle admin | T-6.4 | `billing-flow.spec.js` | ✅ |
| E2E-5 | Visiteur : vitrine (Accueil, Formules, Cours, CTA Connexion) | T-0.4, T-7.1 | `public.spec.js` | ✅ |
| E2E-6 | Isolation des rôles (client hors `/admin`, visiteur hors `/app`) | T-1.9, T-1.10 | `guards.spec.js` | ✅ |
| E2E-7 | Client : inscription aux stages | T-7.2 | `client-engagement.spec.js` | ✅ |
| E2E-8 | Admin : cavalerie (fiche cheval) | T-3.1 | `admin-flow.spec.js` | ✅ |
| E2E-9 | Fumée client : messages, bénévolat, compte, notifications | T-8.1, T-8.4 | `client-engagement.spec.js` | ✅ |
| E2E-10 | Fumée moniteur : carnet de santé, incidents | T-3.3, T-8.3 | `instructor-smoke.spec.js` | ✅ |
| E2E-11 | Fumée admin : vue d'ensemble, adhérents | T-9.1 | `admin-flow.spec.js` | ✅ |
| E2E-12 | Visiteur : page introuvable (404) | T-0.2 | `public.spec.js` | ✅ |
| E2E-13 | Visiteur : newsletter vitrine | T-7.1b | `public.spec.js` | ✅ |

Socle automatisé ajouté en Phase 6 :

- Configuration : `playwright.config.js`
- Dossier de specs : `playwright/e2e/`
- Préparation locale : `docker compose up -d postgres redis` puis `npm run e2e:prepare`
- Exécution locale (stack auto) : `npm run e2e`
- Exécution avec stack Docker : `npm run e2e:stack` puis `PLAYWRIGHT_EXTERNAL_STACK=1 npm run e2e`

Limite connue : les tests d'intégration auth saturent parfois le rate limiting Redis partagé ;
`playwright/clear-rate-limits.mjs` est exécuté avant la suite E2E (`e2e:prepare` / `start-stack.mjs`).

Le **refresh silencieux** n'est pas encore isolé en E2E robuste, car la durée
de vie nominale du token (15 min) n'est pas abaissée dans un environnement de test dédié. Il
reste couvert par les tests d'intégration API.

## Transverse — sécurité & accessibilité (audités en Phase 6)

| ID | Scénario | Résultat attendu | Statut |
|---|---|---|---|
| T-S.1 | Injection SQL sur champs de recherche | Neutralisée (Prisma paramétré) | Revue statique ; essais d'injection à compléter |
| T-S.2 | XSS dans un message | Échappé à l'affichage, CSP active | Revue statique ; scénario navigateur à compléter |
| T-S.3 | Headers de sécurité | helmet + Caddy/Nginx : CSP, X-Frame-Options, HSTS (préprod/prod) | Configuration inspectée ; proxy déployé non vérifié dans ce chantier |
| T-S.4 | IDOR | Tout ID d'une autre famille → 403/404 | Cas API automatisés présents ; matrice exhaustive des droits à compléter |
| T-A.1 | Navigation clavier complète | Tous les parcours principaux au clavier, focus visible | Vérification de tous les parcours à effectuer |
| T-A.2 | Lecteur d'écran | Labels, landmarks, badges avec texte (jamais couleur seule) | Test avec lecteur d'écran à effectuer |

## Régressions de fiabilisation — vérifiées le 12 octobre 2026

Ces preuves concernent la base locale jetable et des identités artificielles. Elles n'étendent pas la validation aux fonctionnalités qui ne figurent pas dans les scénarios.

| ID | Scénario | Résultat attendu | Preuve exécutée |
|---|---|---|---|
| R-BOOK-1 | Deux demandes simultanées pour la dernière place | Une inscription, un refus 409, un seul débit | `bookingLifecycle.test.js` |
| R-BOOK-2 | Absences répétées ou concurrentes avant le début | Un crédit pour le débit initial, place et cheval libérés | `bookingLifecycle.test.js` |
| R-BOOK-3 | Inscription offerte par un admin | Aucun crédit artificiel à l'absence | `bookingLifecycle.test.js` |
| R-BOOK-4 | Réinscription après une absence | Nouveau contrôle de capacité, nouveau débit | `bookingLifecycle.test.js` |
| R-BOOK-5 | Cours commencé ou fermé | Inscription refusée, y compris en mode forcé | `bookingLifecycle.test.js` |
| R-BOOK-6 | Annulation, série depuis un enfant, PATCH d'annulation | Restitution des débits des réservations libérées | `bookingLifecycle.test.js` |
| R-AUTH-1 | Rotation puis révocation des sessions | Les anciens access tokens sont refusés ; une nouvelle connexion reste possible | `auth.test.js` |
| R-WEB-1 | Réservation puis absence, desktop et mobile | Le quota passe de 7 à 6 puis revient à 7 ; la place est proposée à nouveau | `playwright/isolated/booking-session.spec.js` |
| R-WEB-2 | Mauvais mot de passe puis nouvelle tentative | Erreur affichée et adresse saisie conservée | `playwright/isolated/booking-session.spec.js` |
| R-WEB-3 | Connexion A, déconnexion, connexion B puis rechargement | Famille et quota de B ; aucun cavalier de A affiché | `playwright/isolated/booking-session.spec.js` |
| R-BILL-1 | Factures et inscriptions de stage créées simultanément | Numéros distincts, aucune inscription silencieusement non facturée, double traitement idempotent | `billingConcurrency.test.js`, quatre tests réussis |
| R-SEASON-1 | Dates, trimestres, fermetures et tarifs invalides | Refus 400 sans création partielle | `seasons.test.js` |
| R-SEASON-2 | Écritures client et brouillons publics | Refus 403 des écritures client ; brouillons absents du catalogue public | `seasons.test.js` |
| R-SEASON-3 | Publications concurrentes et modifications après publication | Une seule saison publiée pour les mêmes dates ; calendrier et tarifs figés | `seasons.test.js` |
| R-SEASON-4 | Configuration et publication desktop/mobile | Prix par cavalier et dates persistés ; modifications non enregistrées bloquant la publication ; consultation après rechargement | `playwright/isolated/booking-session.spec.js` |

Exécution : `npm run test:isolated:api` puis `npm run test:isolated:e2e`. Exécuter ces deux suites successivement car elles utilisent la même base de test. Résultats observés : 292 tests API, 87 tests frontend et quatre parcours navigateur réussis. Le module de réservation (14 tests) a été revérifié après uniformisation du contrôle de date. Le build frontend réussit. Ces nouveaux parcours sont ajoutés à la CI ; leur exécution distante reste à observer.

La règle de rattrapage dans la même saison et le contrat annuel/trimestriel restent à implémenter et tester. Le planning a été inspecté à 375 px et vérifié sans débordement horizontal ; cela ne vaut pas un audit d'accessibilité de tous les écrans.

Vérification ultérieure du 12 octobre 2026, après configuration des saisons : **316 tests API réussis sur 35 fichiers**, **90 tests frontend réussis sur 16 fichiers**, build frontend réussi et **six scénarios navigateur réussis** (trois parcours sur desktop et mobile). Vingt tests API concernent le calendrier et les offres. La migration `20261012190000_school_seasons` a été appliquée uniquement à PostgreSQL isolé. Le calendrier publié a été inspecté sur la capture mobile ; la vérification du formulaire et du préremplissage fait l'objet de la dernière itération navigateur. Les horaires de réservation ne sont pas encore contraints par ce calendrier, et les droits restent à déplacer de la famille vers les contrats individuels.

## Échéanciers et correction de configuration — 13 octobre 2026

- `seasons.test.js` : **27 tests réussis**, comprenant le retour en brouillon, la republication et les dates de paiement. Les échéanciers incomplets, dupliqués, désordonnés ou ayant un nombre incorrect de dates sont refusés. La publication exige les modes de paiement disponibles pour les offres proposées.
- `paymentSchedule.test.js` : **six tests réussis**, comprenant le changement d'année, le 31 du mois, les mois courts, le 29 février et les dates invalides. L'aide prépare des dates que le club peut ensuite corriger.
- Le parcours admin de `booking-session.spec.js` vérifie la sauvegarde des trois et dix échéances, la persistance après rechargement puis la correction et la republication. Il passe sur desktop et mobile. Les deux autres parcours passent également, soit **six scénarios réussis**.
- Régression complète : **323 tests API sur 35 fichiers**, **96 tests frontend sur 17 fichiers**, build réussi. La migration `20261013095000_school_payment_schedules` n'a été appliquée qu'à la base isolée.

À cette étape initiale, les échéanciers seuls ne créaient ni contrats, ni débits de séances, ni encaissements. L'étape suivante ci-dessous ajoute les contrats et la facture groupée ; les débits et paiements partiels restent à raccorder.

## Contrats par cavalier et facture groupée — 13 octobre 2026

| ID | Scénario | Résultat vérifié | Preuve exécutée |
|---|---|---|---|
| R-CONTRACT-1 | Deux enfants, paiement annuel en dix et trois fois | Deux contrats avec leurs droits, une facture et deux lignes ; échéances regroupées conservant le total exact | `contracts.test.js` et navigateur desktop/mobile |
| R-CONTRACT-2 | Prix indivisible par dix | Répartition des centimes sans perte ni surcoût | `contracts.test.js` |
| R-CONTRACT-3 | Réduction pour les enfants engagés simultanément | Application aux lignes individuelles ; un profil sans engagement ne compte pas ; les instantanés ne changent pas après modification des paramètres | `contracts.test.js` |
| R-CONTRACT-4 | Année ou trimestre | Engagement annuel indépendant de l'échelonnement ; trimestre limité à sa période ; expiration des rattrapages mémorisée en fin de saison | `contracts.test.js` ; l'application de l'expiration aux réservations reste à réaliser |
| R-CONTRACT-5 | Confirmation simultanée, chevauchement ou devis modifié | Refus sans contrat ni facture en double ; changement des droits refusé même si le total reste identique | `contracts.test.js` |
| R-CONTRACT-6 | Cavalier d'une autre famille ou route admin appelée par un client | Refus ; lecture limitée à sa famille et export limité à ses contrats et échéances | `contracts.test.js` |
| R-CONTRACT-7 | Reprise d'une saison avec contrat ou suppression de son cavalier | Refus 409 ; aucune perte de la relation métier | `contracts.test.js` |
| R-CONTRACT-8 | Forfait gratuit ou règlement intégral | Facture et toutes les échéances cohérentes dans la même transaction | `contracts.test.js` ; aucun paiement partiel vérifié |
| R-CONTRACT-9 | Récapitulatif puis confirmation, rechargement et consultation admin | Droits persistés par enfant, facture unique et engagements visibles au secrétariat ; pas de débordement à 375 px | `playwright/isolated/booking-session.spec.js` |

Résultats : **20 tests de contrats réussis**, puis **343 tests API sur 36 fichiers**, **96 tests frontend sur 17 fichiers**, **six scénarios navigateur**, build, ESLint ciblé, Prettier et `git diff --check` réussis. La suite API et la suite navigateur ont été exécutées successivement dans l'environnement local isolé. Les captures du récapitulatif se trouvent dans `test-results/isolated` ; la capture mobile a été inspectée.

Limites à cette étape : le solde individuel était stocké mais les réservations débitaient encore l'ancien quota familial. Le raccordement suivant est documenté ci-dessous. Le règlement de chaque échéance, les seeds métier finaux et le retrait de la génération mensuelle restent ouverts. Les résultats locaux n'attestent ni la CI distante ni l'exploitation en production.

## Réservations sur contrats individuels — 13 octobre 2026

| ID | Scénario | Résultat vérifié | Preuve |
|---|---|---|---|
| R-RIGHTS-1 | Ancien quota familial élevé, aucun contrat | Aucun droit fabriqué, réservation refusée et catalogue vide pour ce cavalier | `bookingLifecycle.test.js` |
| R-RIGHTS-2 | Un enfant épuisé, un autre ayant dix séances | Aucun emprunt ; seuls les droits du cavalier inscrit sont débités puis restitués | `bookingLifecycle.test.js` |
| R-RIGHTS-3 | Deux cours concurrents, dernière séance | Un seul débit, une seule inscription, aucun solde négatif | `bookingLifecycle.test.js` |
| R-RIGHTS-4 | Fermeture du club | Client et forçage gratuit refusés, cours non proposé à la réservation | `bookingLifecycle.test.js` |
| R-RIGHTS-5 | 23 h 30 UTC, jour suivant à Marseille | Fermeture déterminée selon `Europe/Paris` | `bookingLifecycle.test.js` |
| R-RIGHTS-6 | Jour de reprise ou séance débordant sur une fermeture | Reprise permise ; chevauchement du jour fermé refusé | `bookingLifecycle.test.js` |
| R-RIGHTS-7 | Rattrapage après trimestre ou après saison | Autorisé après la fin du trimestre, refusé après expiration saisonnière ; aucune utilisation dans une nouvelle saison | `bookingLifecycle.test.js` |
| R-RIGHTS-8 | Contrat d'un autre enfant injecté en base | Clé étrangère composée refusant l'écriture | `bookingLifecycle.test.js` |
| R-RIGHTS-9 | Ancienne inscription de démonstration sans débit identifié | Absence libérant la réservation, sans fabriquer de crédit | `bookingLifecycle.test.js` |
| R-RIGHTS-10 | Souscription, réservation et absence sur desktop/mobile | Contrat de la saison choisi ; 32 → 31 → 32, droits du frère ou de la sœur conservés, données persistées | `playwright/isolated/booking-session.spec.js` |

Le module de réservation comprend **24 tests**, dont les dix nouveaux cas de droits saisonniers. Le scénario navigateur passe sur desktop et mobile, ainsi que les deux autres parcours : **six scénarios réussis**. Le défaut de débordement de la liste des membres, révélé par ce parcours mobile, a été corrigé par le retour à la ligne des actions et des textes longs ; le clic normal et la largeur à 375 px sont vérifiés.

La migration `20261013113000_course_contract_debits` a été appliquée uniquement à PostgreSQL isolé. Elle retire l'indicateur des anciens débits familiaux de démonstration, sans inventer un contrat ou un crédit. Les nouvelles fixtures portent explicitement les droits individuels. Les tests de stages à venir utilisent désormais des dates relatives, après qu'une ancienne date fixe du 13 octobre était devenue passée pendant la régression ; le cas de refus d'un stage passé est conservé.

Régression complète après ces changements : **353 tests API sur 36 fichiers**, **96 tests frontend sur 17 fichiers**, **six scénarios navigateur**, build, ESLint ciblé, Prettier et `git diff --check` réussis. Les suites API et navigateur ont été exécutées successivement.

Le paiement des échéances, le retrait des opérations mensuelles historiques, les seeds généraux, les conflits de montures et les garanties d'exploitation restent ouverts. Les compteurs et réservations actuels ne constituent pas un journal comptable complet de tous les cycles de réinscription.

## Encaissement par échéance — 13 octobre 2026

| ID | Scénario | Résultat vérifié | Preuve exécutée |
|---|---|---|---|
| R-PAYMENT-1 | Paiement d'une seule échéance | Seule la cible est réglée ; prochaine date recalculée ; facture soldée seulement après la dernière | `payment.test.js`, `contracts.test.js` |
| R-PAYMENT-2 | Confirmation et webhook simultanés | Une écriture de règlement et une notification | `payment.test.js` |
| R-PAYMENT-3 | Échéance ou facture d'une autre famille | Refus 404 avant tout appel Stripe et aucune écriture | `payment.test.js`, `contracts.test.js` |
| R-PAYMENT-4 | Montant, devise, mode, environnement, session, référence, famille, échéance ou intent incohérent | Refus sans règlement ; même contrôle sur webhook signé simulé au mauvais montant | `payment.test.js` |
| R-PAYMENT-5 | Deux créations Checkout simultanées | Une session créée et réutilisée, montant limité à l'échéance, clé d'idempotence identique | `payment.test.js` |
| R-PAYMENT-6 | Session expirée, paiement différé en attente ou en échec | Nouvelle génération après expiration ou échec validé ; refus pendant l'attente | `payment.test.js` |
| R-PAYMENT-7 | Erreur de création distante | Reprise avec la même clé, sans incrément arbitraire de génération | `payment.test.js` ; fenêtre distante réelle non vérifiée |
| R-PAYMENT-8 | Appel des anciens paiements globaux sur une facture échelonnée | Refus, y compris dans le service interne | `payment.test.js`, `contracts.test.js` |
| R-PAYMENT-9 | Deux paiements simulés concurrents et règlement de toutes les échéances | Idempotence, droits inchangés, aucun emprunt à un autre enfant | `contracts.test.js` |
| R-PAYMENT-10 | Historique puis détail de facture sur desktop et mobile | 0 → 1 → 2 échéances réglées sur 10, deux lignes réglées, huit encore dues ; solde de séances inchangé à 32 ; absence de débordement horizontal à 375 px | `playwright/isolated/booking-session.spec.js` |

Les deux fichiers ciblés passent avec **67 tests** (45 paiements et 22 contrats). Les **six scénarios navigateur** passent avec le paiement partiel ajouté au parcours de souscription. Les **96 tests frontend**, le build, ESLint ciblé, Prettier et `git diff --check` passent. La migration `20261013140000_installment_checkout` est appliquée uniquement à la base isolée.

La suite API complète a ensuite été réexécutée sur l'état final : **373 tests réussis sur 36 fichiers**, le 13 octobre 2026. Aucune exécution simultanée de la suite API et des scénarios navigateur n'a été utilisée.

La première exécution ciblée a relevé une assertion utilisant un champ inexistant : elle a été corrigée pour contrôler le quota historique inchangé. Aucune correction de comportement n'a été dissimulée par l'assouplissement d'un contrôle Stripe.

Ces tests simulent Stripe et désactivent l'e-mail externe. Ils ne prouvent pas un paiement distant, un prélèvement automatique, une réconciliation après panne durable ou un remboursement. Voir [ADR 016](adr/016-paiements-par-echeance.md). Le retrait des opérations mensuelles est vérifié à l'étape suivante.

## Retrait du modèle mensuel et fiabilité de facturation — 13 octobre 2026

| ID | Scénario | Résultat vérifié | Preuve |
|---|---|---|---|
| R-BILLING-1 | Anciennes routes de souscription et génération mensuelle | Réponse 410 après authentification et contrôle de rôle ; aucune facture, aucun contrat ni remise à zéro des anciens quotas | `subscription.test.js` |
| R-BILLING-2 | Facture manuelle à plusieurs prestations | Famille explicite, total de 2 × 1 200 + 300 = 2 700 centimes ; aucun droit de réservation créé | API et navigateur desktop/mobile |
| R-BILLING-3 | Ancien prix transmis, lignes absentes ou total hors limite PostgreSQL | Rejet 400 avant persistance | `subscription.test.js` |
| R-BILLING-4 | Catalogue saisonnier | Offres publiées par cavalier ; exclusions des brouillons, saisons expirées et formules inactives ; aucun tarif mensuel historique exposé | API et navigateur desktop/mobile |
| R-BILLING-5 | Facture gratuite et deux émissions concurrentes | Gratuité marquée réglée à l'émission ; une seule émission et une seule notification | `subscription.test.js` |
| R-BILLING-6 | Paiement et relance concurrents ; relance d'une échéance future | Une facture payée ne redevient pas impayée ; la date future ne provoque pas un statut en retard | `subscription.test.js` |
| R-BILLING-7 | Encaissements partiels du mois | Somme des échéances réglées et des factures sans échéancier ; pas de double compte du forfait, exclusion des règlements futurs | `admin.test.js` |
| R-BILLING-8 | Vitrine et facture ponctuelle à 375 px | Aucun débordement horizontal dans les pages contrôlées ; formulaire utilisable, deux lignes conservées dans le détail | `playwright/isolated/booking-session.spec.js` |

Résultats sur l'état final : **382 tests API sur 36 fichiers**, **95 tests frontend sur 17 fichiers**, **huit scénarios Chrome** (quatre parcours à 1280 px et à 375 px), build, ESLint ciblé, Prettier ciblé et `git diff --check` réussis. API et navigateur ont été exécutés successivement. La migration `20261013160000_retire_monthly_pricing` n'a été appliquée qu'à PostgreSQL isolé.

Les parcours ont révélé un sélecteur de famille recevant des enfants au lieu de sa prop `options` : le formulaire était inutilisable. Ils ont aussi révélé un chevauchement du header et un débordement provoqué par un titre de cours long. Ces défauts sont corrigés ; les assertions de débordement sont conservées. Les titres de cours, événements et formules autorisent désormais la césure adaptée à Tailwind 4.

Le nombre frontend passe de 96 à 95 parce que le test du formatage mensuel retiré a été supprimé. Une première tentative frontend dans le bac à sable n'a exécuté aucun test en raison d'une erreur de renommage de cache temporaire ; l'exécution locale autorisée suivante a réellement réussi.

Limites : pas de preuve sur 320 px, tablette, lecteur d'écran ou contraste rendu. Les seeds généraux et leurs anciens scénarios ne sont pas validés. Identité comptable figée, notification durable après émission, réconciliation Stripe et limite mensuelle selon le fuseau de Paris restent à consolider. Aucun service de production ni paiement ou e-mail distant n'a été utilisé. Voir [ADR 017](adr/017-retrait-du-modele-mensuel.md).

## Cohérence des cours et créneaux individuels — 13 octobre 2026

| ID | Scénario | Résultat vérifié | Preuve |
|---|---|---|---|
| R-COURSE-1 | PATCH d'une seule date ou d'un seul niveau | Rejet de l'état final inversé, sans altérer la ligne ; renommage conservant les autres valeurs | `bookingLifecycle.test.js` |
| R-COURSE-2 | Baisse de capacité, inscriptions libérées et plage de niveaux | Capacité au moins égale aux inscriptions actives ; places libérées ignorées ; niveaux compatibles | `bookingLifecycle.test.js` |
| R-COURSE-3 | Retour en brouillon et changement de moniteur | Aucun masquage d'un cours réservé ; client ou référence inexistante rejetés comme moniteur | `bookingLifecycle.test.js` |
| R-COURSE-4 | Déplacement dans une fermeture, une autre saison ou avec cheval | Rejet sans déplacer le débit ni fausser la charge du cheval | `bookingLifecycle.test.js` |
| R-COURSE-5 | Deux PATCH incompatibles et inscription concurrente à une baisse de capacité | Ordre des dates et capacité conservés ; une seule opération incompatible réussit | `bookingLifecycle.test.js` |
| R-COURSE-6 | Deux cours chevauchants dans des espaces différents | Refus de la seconde réservation, même forcée ; aucune séance supplémentaire consommée | `bookingLifecycle.test.js` |
| R-COURSE-7 | Deux inscriptions simultanées sur des cours chevauchants | Une seule réussite ; verrou individuel et débit unique | `bookingLifecycle.test.js` |
| R-COURSE-8 | Absence libératrice, créneaux adjacents et liste de propositions | Réservation libérée ignorée, séances adjacentes autorisées, chevauchement exclu de la liste | `bookingLifecycle.test.js` |
| R-COURSE-9 | Déplacement compatible d'une séance de deux enfants | Contrats inchangés, une notification familiale ; répéter le même PATCH ne renotifie pas | `bookingLifecycle.test.js` |

La suite API complète a été réexécutée sur l'état final après le filtrage des propositions : **399 tests réussis sur 36 fichiers**. Les **95 tests frontend sur 17 fichiers**, le build, ESLint ciblé, Prettier ciblé et `git diff --check` réussissent. Le bundle principal reste au-dessus du seuil d'avertissement Vite, à 530,59 kB minifié ; aucun gain de performance n'est déduit de ce changement.

Les huit scénarios Chrome existants ont ensuite été réexécutés et réussissent, à 1280 px et 375 px. Ils vérifient la non-régression des réservations, absences, isolation de compte, contrats, paiements partiels, catalogue et factures ponctuelles. API et navigateur ont tourné successivement dans l'environnement isolé.

Les tests d'intégration couvrent 17 cas supplémentaires. Ils ne prouvent pas les conflits cours/stages, l'occupation du moniteur, les changements de profil postérieurs à l'inscription ou les transitions de statut selon l'heure réelle. Aucun parcours navigateur dédié à la modification d'un cours n'est ajouté : l'interface actuelle ne propose pas ce formulaire. Pour les séances avec chevaux, l'annulation et la recréation restent nécessaires pour changer les horaires. Voir [ADR 018](adr/018-coherence-des-cours-et-creneaux-individuels.md).

## Récupération de compte et révocation durable — 13 octobre 2026

| ID | Scénario | Résultat vérifié | Preuve |
|---|---|---|---|
| R-AUTH-1 | Deux resets simultanés avec le même lien | Un seul succès, seul le mot de passe du gagnant fonctionne ; version de session incrémentée une fois | `auth.test.js` |
| R-AUTH-2 | Second lien demandé avant le reset | Lien invalidé avec les autres liens du compte | `auth.test.js` |
| R-AUTH-3 | Rotation de refresh simultanée au reset | Aucun JWT ou refresh antérieur ne survit au reset | `auth.test.js` |
| R-AUTH-4 | Entrées de blacklist Redis supprimées après révocation globale | Ancien JWT refusé par la version en base ; nouvelle connexion autorisée | `auth.test.js` |
| R-AUTH-5 | Hash validé devenu obsolète avant émission | Émission rejetée sans créer de refresh token | `auth.test.js` |
| R-AUTH-6 | Reset d'un compte suspendu et levée de suspension | Aucun changement de mot de passe du compte suspendu ; nouvelle connexion utilisable après levée, anciennes sessions refusées | `auth.test.js` |
| R-AUTH-7 | JWT avec version absente, négative, fractionnaire, textuelle ou nulle | Rejet du claim ; version persistée valide conservée après signature et vérification | `tokenService.test.js` |

Les quatre fichiers ciblés passent avec **85 tests** avant ajout du cas de levée de suspension. La suite API complète finale passe avec **412 tests sur 36 fichiers** ; les **95 tests frontend sur 17 fichiers**, ESLint ciblé et `git diff --check` passent. La migration `20261013170000_durable_session_revocation` a été appliquée uniquement dans PostgreSQL isolé. Les tests middleware emploient maintenant de vrais comptes, avec des sessions persistées.

Les huit scénarios Chrome desktop/mobile ont ensuite réussi. Un premier passage a néanmoins affiché une erreur console TanStack sur `critical-incidents-count`. Le contrat API inspecté renvoie bien `{ count }`. Une assertion de fin de scénario détectant les résultats de requête indéfinis a été ajoutée ; les huit scénarios réexécutés avec cette assertion réussissent sans reproduire ce signal. Sa cause n'est pas confirmée et aucune correction arbitraire du compteur n'est revendiquée.

Ces résultats ne prouvent pas la livraison distante des e-mails ni la résistance d'une révocation ciblée de famille à une perte de Redis. La révocation globale dispose de la version PostgreSQL ; la blacklist ciblée reste un mécanisme distinct. La vérification de l'adresse, les requêtes déjà autorisées avant révocation et les autres défauts AppSec restent à traiter selon leur propre périmètre. Voir [ADR 019](adr/019-reinitialisation-atomique-et-revocation-durable.md).

## Bénévolat : capacité et parcours personnel — 13 octobre 2026

| ID | Scénario | Résultat vérifié | Preuve |
|---|---|---|---|
| R-VOLUNTEER-1 | Deux familles réservent la dernière place | Une réponse 201 et une 409 ; une seule inscription | `volunteerLifecycle.test.js` |
| R-VOLUNTEER-2 | Double inscription simultanée du même compte | Une réponse 201 et une 409 ; aucune erreur de contrainte 500 | `volunteerLifecycle.test.js` |
| R-VOLUNTEER-3 | PATCH d'une seule date, renommage et suppression de fin | État final validé ; dates incohérentes rejetées ; `null` supprime la fin facultative | `volunteerLifecycle.test.js` |
| R-VOLUNTEER-4 | Baisse de capacité et inscription concurrentes | Capacité au moins égale au nombre d'inscrits ; baisse possible après désinscription | `volunteerLifecycle.test.js` |
| R-VOLUNTEER-5 | Suppression avec inscrits ou mission absente | Conflit 409 explicite, sans perte d'inscription ; 404 pour une référence absente | `volunteerLifecycle.test.js` |
| R-VOLUNTEER-6 | Lecture par une autre famille et tentative de désinscription | Aucun identifiant ou e-mail d'autrui exposé ; seule l'inscription du compte courant est supprimable | `volunteerLifecycle.test.js` |
| R-VOLUNTEER-7 | Désinscriptions répétées et début de mission | Répétitions idempotentes, place rendue ; aucune inscription ou désinscription après le début | `volunteerLifecycle.test.js` |
| R-VOLUNTEER-8 | Appels sans session ou rôle incorrect | 401 ou 403 sur les écritures protégées | `volunteerLifecycle.test.js` |

Les trois fichiers ciblés passent avec **62 tests**. La suite API complète finale passe avec **425 tests sur 37 fichiers**, dont **13 nouveaux cas bénévolat**. Les **99 tests frontend sur 17 fichiers** passent, après ajout de quatre cas sur les réponses JSON illisibles ou interrompues. Aucune migration n'est nécessaire pour ce lot.

Les premières validations navigateur ont révélé une référence à une mutation avant sa déclaration dans la page bénévolat : elle est corrigée. Le scénario mobile a également atteint le limiteur de connexion, car plusieurs scénarios partageaient ses compteurs. Le harnais isolé les réinitialise désormais avant chaque scénario, sans modifier la protection de l'application. Une requête d'absence est restée sans réponse pendant la fenêtre d'assertion ; sa cause n'est pas établie par la trace et aucun délai n'a été augmenté.

Le signal TanStack « Query data cannot be undefined », non reproduit dans le lot précédent, est réapparu. Le client HTTP transformait une erreur de lecture JSON en objet vide, même sur un succès HTTP. Désormais, un succès illisible produit une erreur explicite et une interruption est propagée. Les tests contrôlent aussi les uploads et les erreurs HTTP non JSON ; aucun compteur fictif à zéro n'est retourné. Ces preuves ne constituent pas une validation générale des contrats de réponse API.

Les missions restent sans pagination ni notification de changement de créneau. Le parcours de désinscription n'est pas un remboursement de séances de cours. Les contrôles de concurrence utilisent PostgreSQL réel, mais uniquement dans l'environnement local isolé. Voir [ADR 020](adr/020-capacite-et-parcours-benevolat.md).

Après les corrections, les **dix scénarios Chrome passent** : cinq parcours à 1280 px et les mêmes à 375 px, avec l'assertion d'absence de résultat TanStack indéfini. Le scénario d'absence précédemment en attente passe sans augmentation de délai ; sa cause initiale reste non confirmée. Le build final et ESLint ciblé passent. Le bundle principal reste à **530,70 kB minifié**, avec l'avertissement Vite supérieur à 500 kB. Aucune métrique de performance utilisateur n'est déduite de cette taille.

## Garde-fous des seeds — 13 octobre 2026

`seed.js`, `seed-recette.js` et `resetDatabase()` vérifient désormais la configuration avant connexion ou suppression. Les seules cibles acceptées sont `equime_demo` sur localhost au port 5432 ou `equime_test` sur 127.0.0.1 au port isolé 55432. `NODE_ENV` doit être `development` ou `test`, et `SEED_CONFIRM_RESET` doit valoir `RESET_EQUI_ME_DEMO`. Les environnements de production, hôtes distants, autres noms de base et paramètres de connexion supplémentaires sont refusés. Les erreurs n'affichent pas l'URL.

Ces garde-fous ne remplacent pas le contrôle de l'instance : un tunnel ou un proxy local doit toujours être vérifié avant une réinitialisation. **Aucun seed n'a été exécuté pendant ce lot.** Leurs données mensuelles historiques restent à réécrire ; ces scripts ne constituent pas encore une recette du modèle saisonnier. L'ancien `e2e:prepare` ne peut plus effacer implicitement la base de développement ordinaire.

Les **14 tests ciblés de `seedSafety.test.js` passent** : deux configurations dédiées acceptées et douze configurations refusées. Ils n'exécutent aucune suppression. La suite API métier de 425 tests a été exécutée avant l'ajout de ce fichier ; aucun total de suite complète incluant ces 14 cas n'est revendiqué.

## Conversion des jeux de démonstration — 13 octobre 2026

Les deux seeds sont désormais saisonniers. `seedSchool.test.js` les exécute successivement sur la base isolée, puis vérifie la saison zone B publiée, les trois trimestres, les échéanciers 3/10, l'absence de quota familial, les cours hors fermeture, l'isolement des contrats, les débits et libérations, les sommes comptables et une restitution idempotente par le service métier. L'unicité d'un cheval dans une même séance est également contrôlée. Aucun prestataire de paiement ou d'e-mail n'est appelé.

La suite complète a passé **441 tests API sur 39 fichiers**. Après stabilisation de la référence temporelle au 13 octobre 2026, les **16 tests ciblés** ont de nouveau passé sur PostgreSQL isolé. Les tests de seed ne garantissent pas toutes les règles du produit et ne remplacent pas les anciens E2E généraux : ceux-ci utilisent encore des numéros de facture codés en dur et restent à adapter et réexécuter. Les dix E2E isolés précédemment réussis utilisent leurs propres fixtures ; ils n'ont pas été réexécutés pour ce lot sans modification d'interface.

Les comptes et données créés par ces tests sont supprimés à la fin. La base normale de développement et la production n'ont pas été touchées. Voir [ADR 021](adr/021-jeux-de-demonstration-saisonniers.md) et [le guide des fixtures](contrats/jeux-demo.md).

## Parcours historiques dans l'environnement isolé — 13 octobre 2026

Les **16 scénarios historiques passent** sur Chrome desktop avec le seed saisonnier, après adaptation de leur harnais. Le paiement lit le numéro de facture dans l'interface et vérifie le statut famille puis admin. La réservation et l'inscription au stage exigent une réponse API **201** ; le test de stage n'accepte plus « déjà inscrit » comme preuve d'une nouvelle inscription. Les autres scénarios couvrent inscription/déconnexion, profils, consultation admin et moniteur, garde des rôles, newsletter et navigation légale.

Le premier passage a passé 15 scénarios sur 16 : le paiement réussissait mais son sélecteur suivait le bouton « Payer », qui disparaît après succès. Le test suit désormais le numéro lu avant la mutation. Après correction, la suite entière passe, puis repasse avec les assertions de création API. Aucun délai augmenté, retry ajouté ou assertion retirée pour obtenir le succès.

Les **10 régressions desktop/mobile passent également**, exécutées séparément avec le harnais modifié. La base seedée est nettoyée après les tests ; une lecture PostgreSQL constate **0 utilisateur, 0 cours, 0 facture** après la suite historique. Les migrations ne concernent que la cible locale isolée et aucune nouvelle migration n'est ajoutée dans ce lot.

La configuration GitHub Actions cible désormais PostgreSQL 55432 et Redis 56379, et les E2E utilisent la stack jetable. Le workflow distant n'a pas été exécuté : aucun résultat CI ou déploiement distant n'est revendiqué. Les modes interactifs `--headed`, `--ui` et la préparation seule sont configurés mais non exécutés. Les résultats navigateur ne valident ni un prestataire réel ni la conformité des textes juridiques. Voir [ADR 022](adr/022-parcours-historiques-sur-stack-isolee.md).

Les **16 tests API ciblés des seeds** ont de nouveau passé après adaptation du jeu et du nettoyage. ESLint ciblé, Prettier ciblé et `git diff --check` passent. Le nettoyage après une interruption forcée n'a pas été testé ; les sorties normales et les échecs de scénario passent par le `finally`, tandis qu'un arrêt brutal peut laisser des fixtures dans la base jetable. Il ne faut pas confondre cette propriété du harnais avec une garantie de nettoyage d'une base réelle.
