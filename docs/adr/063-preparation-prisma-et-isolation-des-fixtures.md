# ADR 063 — Préparation Prisma et isolation des fixtures

Date : 9 novembre 2026. Statut : corrections locales, validation ciblée partielle.

## Génération locale sans npx

Un ciblage navigateur s'arrête avant tout test avec une erreur système `UNKNOWN lstat` dans un fichier interne de npm arborist. Le script de génération effaçait déjà le client précédent avant d'appeler `npx prisma generate` avec `shell: true`.

La CLI installée est désormais résolue par son export explicite `prisma/build/index.js` avant le nettoyage. Elle est exécutée avec le même `process.execPath` et des arguments séparés, sans shell ni résolution npx susceptible de chercher un paquet. L'export racine du paquet Prisma correspond à ses types et n'est pas l'entrée CLI : un premier ciblage de résolution le confirme avant toute nouvelle suppression. L'export CLI est vérifié dans le `package.json` installé.

La commande de génération passe ensuite : Prisma 7.10.1, 46 fichiers transpilés. ESLint ciblé passe. Cela supprime cette dépendance à npx dans ce script ; cela ne répare pas les autres erreurs système Windows de lecture de fichiers ni toutes les invocations npm du dépôt. La génération complète atomique dans un dossier temporaire reste une amélioration distincte.

## Nettoyage du scénario des niveaux

Après le global navigateur en échec (49 réussites, 13 échecs, 16 non exécutés), trois comptes et un jeu cavalier/cours/inscription/stage/participation/saison/cheval subsistent. Le setup du scénario des niveaux n'attribuait `fixture` qu'à la fin de toutes ses écritures et appels API ; son teardown ne faisait rien si cet objet n'existait pas encore. Une panne intermédiaire pouvait donc conserver ses écritures.

Le tag UUID est maintenant conservé dès le début. Le teardown retrouve uniquement les trois emails exacts de ce tag et supprime ses données avec des prédicats bornés, dans une transaction. Les connexions sont fermées en `finally`, même si le nettoyage échoue. La transaction empêche une suppression partielle du lot de nettoyage ; elle ne garantit pas son exécution après une interruption forcée du processus.

Après vérification explicite du conteneur PostgreSQL de test, du stockage tmpfs sans bind et de comptes exclusivement synthétiques, les anciens résidus sont retirés de la seule base jetable. Le ciblage du scénario passe **2/2** : desktop 13,2 s et mobile 12,2 s. Les huit compteurs SQL contrôlés sont ensuite à zéro. Cette preuve couvre le scénario et le teardown normal ; l'arrêt à mi-setup doit encore être injecté pour vérifier directement ce chemin.

Le global affichait également une série traversant des fermetures et un autre cheval que la fixture attendue. Une saison ou une monture laissée par un ancien scénario peut changer ces résultats : les services consultent les ressources publiées/disponibles de toute l'instance. Ce lien reste une hypothèse à vérifier, sans modifier les attentes métier pour accepter des données résiduelles. Les scénarios calendrier et organisation du stage sont relancés seuls sur données propres après restauration de la génération Prisma. Leur résultat est en attente.

Le ciblage final de ces scénarios passe **4/4 en 2,0 minutes**, sans reprise ni changement de délai ou d'assertion : série desktop 18,3 s, stage desktop 12,1 s, série mobile 4,5 s et stage mobile 9,5 s. La génération du client utilise bien la nouvelle invocation directe ; la préparation n'émet plus l'avertissement `shell: true` de cet appel. Les écarts calendrier/monture du global ne se reproduisent donc pas sur ces données propres. Cela ne démontre pas une cause exclusive et ne remplace pas un nouveau global ; les autres échecs de la recette restent à vérifier.

## Vérification du setup interrompu

Le fichier de niveaux dispose d'une injection opt-in `E2E_RIDER_SETUP_FAILURE=after-event`, après création des comptes, famille, cavalier, ressources, saison, offre, contrat, cours et stage, avant affectation de l'objet `fixture`. Le fichier conserve ses gardes PostgreSQL/Redis exactes de recette. Cette injection est exécutée séparément : Playwright termine volontairement code 1 avec deux résultats inattendus en 18,364 secondes. Le rapport est vérifié pour exiger exactement le message d'injection sur les deux projets et aucune erreur supplémentaire. Ces échecs ne sont pas déclarés comme deux tests métier réussis.

Après teardown, les quatorze tables contrôlées sont vides : utilisateurs, familles, cavaliers, espaces, cours, inscriptions, stages, participations, saisons, offres, contrats, formules, factures et chevaux. Cela exerce le chemin qui restait non vérifié dans les observations précédentes. Une interruption forcée avant l'exécution du teardown reste hors garantie. Le flag n'est pas activé dans les recettes ordinaires.

Voir les [résultats globaux conservés](../preuves/2026-11-09-recette-globale/README.md). Aucun résultat ciblé n'est additionné pour annoncer un nouveau global réussi.

## Photos et historique de reprise

Le ciblage des fichiers photos et tentatives Checkout termine **5/6** : les deux cas photos passent (desktop 4,5 s, mobile 3,2 s), de même que la recherche sans Stripe et l'historique mobile. L'historique desktop ne présente pas ses données avant expiration de l'assertion initiale de cinq secondes. La trace enregistre pourtant une réponse 200 de `checkout-recoveries`, 1,232 seconde après son lancement. L'assertion débute à 14,875 s dans la trace, la requête à 17,925 s et sa fin vers 19,157 s, avant expiration de l'assertion à 19,949 s. Cette proximité ne démontre pas à elle seule une erreur métier ou un rendu bloqué permanent.

Le test s'abonne désormais à la première réponse d'historique avant la navigation, vérifie statut 200, total 21 et première page de 20 éléments, puis contrôle les mêmes lignes/auteurs/effets dans le DOM. Cela synchronise les assertions avec la requête réellement exercée, sans délai fixe ni hausse de timeout. La pagination, la panne simulée et les vérifications d'absence de double encaissement restent présentes. Le fichier est relancé seul, résultat à confirmer.

La relance finale de `checkout-attempts.spec.js` passe **4/4 en 1,7 minute** : 9,5 s et 11,9 s sur desktop, 6,1 s et 5,8 s sur mobile. Les délais et le code applicatif sont inchangés. Les deux cas photos avaient déjà passé dans le ciblage précédent. Le global demeure en échec tant qu'il n'est pas réellement rejoué ; ces résultats ne sont pas additionnés à ses 49 réussites.
