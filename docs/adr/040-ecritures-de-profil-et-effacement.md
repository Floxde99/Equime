# ADR 040 — Écritures de profil et effacement

## Contexte

La suppression du compte prenait déjà un verrou utilisateur et effaçait les cavaliers dans sa transaction. Plusieurs mutations de profil/documents vérifiaient l'appartenance ou la suppression avant une écriture séparée. Une requête déjà authentifiée pouvait donc écrire après effacement, notamment création/modification de cavalier, licence famille/admin et identité du compte. Deux décisions admin sur un document pouvaient également lire le même état pending.

## Décision

Les mutations de cavaliers prennent le verrou utilisateur partagé avec l'effacement, relisent l'état du compte, puis verrouillent le cavalier dans sa famille avant écriture. Création, modification, suppression, déclaration de santé, licence famille/admin, décision documentaire et préférences cavalier-cheval sont protégées. Les profils personnels et fiches membre admin sont aussi relus et modifiés sous verrou utilisateur ; leur réponse publique est construite dans la transaction.

Une action famille déjà authentifiée est refusée si son compte n'est plus actif. L'admin peut traiter une famille bannie, mais un compte famille supprimé produit un conflit 409 et ne doit pas expirer sa propre session admin. Le scope famille reste appliqué avant toute écriture de fichier. Les files de justificatifs ne proposent plus les comptes effacés.

Les fichiers sont créés après acquisition des verrous ; un échec de persistance/transaction tente de retirer le nouveau fichier seulement après vérification de l'absence de référence, sous verrou du cavalier. Une erreur de commit ne prouve pas un rollback : si la base est indisponible, le fichier est conservé. L'ancien fichier n'est retiré qu'après commit. Une écriture de fichier interrompue tente aussi de retirer son fichier partiel. Ces compensations restent au mieux : elles ne constituent pas une transaction distribuée ni une reprise durable après crash.

L'effacement supprime aussi les préférences cavalier-cheval et parcourt les cavaliers par identifiant croissant. L'interface n'affirme plus que toutes les données/factures sont anonymisées : elle précise les champs de profil effacés, les sessions fermées et les historiques pouvant conserver des données personnelles.

## Validation

Les 91 premiers tests ciblés passent après les gardes de cavaliers. Après extension aux profils de compte/préférences, 126 tests ciblés sur quatre fichiers passent en 42,82 secondes. Le dernier filtre des files admin est inclus dans la suite complète : **573 tests sur 48 fichiers réussis en 233,87 secondes**, dont 24 nouveaux cas de confidentialité.

Les cas couvrent les appels de service après effacement, des écritures concurrentes avec le service réel d'effacement, deux décisions admin simultanées, le compte banni administrable, le scope famille et la compensation de fichiers après une erreur réelle de validation Prisma. Ce dernier cas ne simule pas une panne de disque ni un crash ; il vérifie le retrait du nouveau fichier et la conservation de l'ancien.

Les **152 tests frontend sur 19 fichiers** passent en 4,10 secondes, build réussi en 4,12 secondes (bundle principal 532,36 kB, gzip 160,30 kB ; avertissement existant). ESLint ciblé passe. Le scénario navigateur modification/rechargement/suppression/refus de reconnexion reste à vérifier, ainsi que la suite navigateur globale.

## Limites

La suppression reste une pseudonymisation partielle : factures/libellés, historiques, textes libres, newsletter et relations conservées nécessitent un traitement distinct. Les gardes ne couvrent pas tous les autres producteurs de données du compte, par exemple notifications, messagerie, inscriptions et contrats. À la livraison de ce lot, les logs admin restaient écrits après commit ; ADR 042 traite ensuite leur atomicité avec les décisions. La suppression physique des fichiers peut échouer sans reprise durable et la durée d'écriture sous verrou n'est pas mesurée sous charge.

Aucune migration nouvelle, donnée réelle, paiement ou message externe n'est traité. Les tests utilisent uniquement PostgreSQL/Redis locaux isolés et des justificatifs entièrement fictifs. Ces vérifications ne prouvent pas une conformité RGPD juridique ou une conformité CDA complète.

Le premier passage navigateur échoue desktop/mobile sur la sauvegarde de profil HTTP 400, avant suppression. Il révèle un contrat de coordonnées non stable : le formulaire émet null après transformation mais la validation API le refuse. Ce défaut est corrigé et testé dans ADR 041 ; les validations globales finales restent à reprendre après cette correction.

Après ADR 041, la suite complète finale passe **575 tests API sur 48 fichiers en 226,55 secondes**, et **161 tests frontend sur 20 fichiers** passent. Le build et ESLint ciblé réussissent ; la validation navigateur finale reste en cours.

La compensation est ensuite renforcée contre la suppression d'un fichier encore référencé après issue de commit inconnue. Les **74 tests ciblés** `riderPrivacy.test.js`/`auth.test.js` passent en 24,43 secondes, avec le nouveau cas de conservation du document référencé. Une perte réelle d'accusé de commit ou une panne disque n'est pas simulée. La nouvelle suite complète reste à vérifier. Le second passage navigateur a atteint la sauvegarde 200 puis échoué sur un sélecteur de test `alert` au lieu de `status`, corrigé sans changement du comportement UI ni des délais.

Le parcours navigateur final ciblé passe desktop/mobile : **deux tests en 25,2 secondes**, avec modification/rechargement du profil, suppression, identité des cavaliers effacée, sessions révoquées, facture conservée et reconnexion 401. La recette globale finale reste à exécuter.

La suite API complète finale passe ensuite **576 tests sur 48 fichiers en 223,94 secondes**, incluant 25 cas du fichier de confidentialité et les deux régressions HTTP de coordonnées. La recette navigateur complète est lancée après sa sortie ; son résultat reste à consigner.

La recette navigateur finale passe **42/42 en 3,4 minutes**, vingt et un parcours sur desktop/mobile, sans hausse de délais ni reprises. Le code final de profils, compensation et coordonnées est donc couvert par les suites complètes API et navigateur. Ces succès ne suppriment pas les limites de conservation/reprise et les autres chantiers CDA.

Après sortie normale, la lecture SQL agrégée sur PostgreSQL isolé constate zéro compte navigateur, zéro compte de test effacé et zéro saison `Précondition contrats`. Ce contrôle ne prouve pas le nettoyage après arrêt brutal ni l'absence de fichiers orphelins historiques.
