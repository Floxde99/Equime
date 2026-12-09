# ADR 041 — Coordonnées de profil et aller-retour JSON

## Contexte

Le parcours navigateur de modification/suppression ajouté avec ADR 040 révèle un refus HTTP 400 de la sauvegarde sur desktop/mobile. Le formulaire transforme le téléphone vide en null ; l'API revalide avec le même schéma qui refuse ce null. L'adresse vide se transforme également en null refusé à la seconde validation. Le contrat n'est donc pas stable après sérialisation, malgré son partage entre front et API.

## Décision

Le schéma de modification accepte les coordonnées nullables. Une chaîne vide signifie effacement ; une omission conserve la valeur. Le format des téléphones non vides et la longueur d'adresse restent contrôlés. L'alias utilisé par la fiche membre admin bénéficie de la même correction. Le schéma d'inscription ne change pas.

## Preuves et limites

Neuf tests frontend supplémentaires couvrent la validation du formulaire suivie de JSON et de la revalidation API, les omissions/effacements et les téléphones invalides. Les **161 tests frontend sur 20 fichiers passent en 4,03 secondes**. Deux tests HTTP passent pour famille et admin, avec vérification des coordonnées nulles persistées. Le ciblage `auth.test.js`/`riderPrivacy.test.js` passe **73 tests en 30,69 secondes**. La suite API complète finale et le navigateur sont encore à vérifier.

Le build final réussit en 2,37 secondes (bundle principal 532,38 kB, gzip 160,30 kB ; avertissement existant). Aucun délai, retry ou assertion n'est assoupli. Cette correction ne règle pas les instantanés de facturation ni toutes les règles de conservation de données personnelles.

La suite API complète finale passe **575 tests sur 48 fichiers en 226,55 secondes**, incluant les deux régressions HTTP famille/admin. Le navigateur est relancé seulement après sa sortie, sur la même base isolée. Son résultat reste à confirmer.

Après renforcement complémentaire de compensation dans ADR 040, la suite finale passe **576 tests API sur 48 fichiers** et **42 tests navigateur desktop/mobile en 3,4 minutes**. La sauvegarde de profil vide en téléphone est vérifiée dans le parcours réel de modification/rechargement/suppression ; les deux effacements de coordonnées restent couverts par les régressions HTTP famille/admin et les tests partagés.
