# ADR 026 — Ressources et séries du planning

Date : 13 octobre 2026. Statut : implémentation locale.

## Problème

La création vérifiait l'occupation d'un espace avant la transaction d'écriture. Deux demandes concurrentes pouvaient donc créer deux cours dans le même espace. Aucun contrôle ne vérifiait l'occupation du moniteur entre deux espaces. Une série pouvait chevaucher ses propres occurrences ; la capacité du lieu et ses modifications ultérieures n'étaient pas reliées aux cours programmés.

## Décision

Les créations, publications et modifications de cours prennent un mutex transactionnel PostgreSQL commun au planning du club pilote. Une modification verrouille d'abord son cours, puis le planning. Les contrôles et l'écriture de toutes les occurrences restent dans la même transaction. Aucun verrou de cours concurrent n'est pris par le contrôle de disponibilité ; il lit les occupations après acquisition du mutex.

Le moniteur doit exister, être administrateur ou moniteur, et ne pas être suspendu ou anonymisé. L'espace doit permettre l'équitation. Lorsqu'une capacité est renseignée sur l'espace, celle du cours ne peut la dépasser ; une capacité de lieu absente ne devient pas implicitement zéro.

Un cours actif ne peut chevaucher un autre cours actif du même moniteur ou du même espace. Les bornes contiguës sont autorisées. Les brouillons et cours annulés n'occupent pas les ressources ; publier un brouillon vérifie la disponibilité. Toutes les occurrences d'une série sont contrôlées, y compris entre elles : un refus ne laisse aucune création partielle.

Les modifications et suppressions d'espace utilisent le même mutex. Une réduction de capacité ou une transformation en box ne peut rendre incompatible un cours actif dont la fin est future. Un espace référencé par un cours, même annulé, n'est pas supprimable : son historique est conservé et l'API renvoie un conflit explicite, plutôt qu'une erreur de clé étrangère.

## Périmètre et limites

Les événements/stages ne possèdent actuellement ni relation d'espace ni relation de moniteur ; leur `location` est un texte libre. Aucune disponibilité de ces ressources ne peut donc être déduite de leur titre ou de leur localisation. Cette modélisation reste à cadrer avant de prétendre couvrir les ressources entre tous les modules. Les conflits cavalier/cheval entre cours et stages restent couverts par l'ADR 025.

Ce verrou sérialise les écritures de planning dans le club pilote ; il ne constitue pas une architecture multi-clubs ni une preuve de performance sous charge. Les mutations directes de base, l'évolution du profil d'un moniteur après programmation, la charge hebdomadaire des chevaux et le calendrier des séries à heure locale lors des changements d'heure restent des chantiers distincts. Aucune migration ou réparation arbitraire de données historiques n'est introduite.

## Vérification

`courseScheduling.test.js` vérifie la concurrence sur espace et moniteur, la publication, les déplacements concurrents, les séries atomiques et auto-chevauchantes, les indisponibilités de compte, les capacités facultatives, les modifications concurrentes d'espace et la conservation de l'historique. Le parcours navigateur admin vérifie le refus dans un autre espace, la conservation du formulaire et la création sur le créneau suivant. Les résultats effectivement exécutés sont consignés dans le cahier de tests.

La suite complète passe 485 tests API sur 42 fichiers. Le parcours ajouté passe dans Chrome desktop et mobile en reprise ciblée, deux tests réussis. Aucune réussite de production ou certification CDA n'est déduite de ces contrôles locaux.

La suite navigateur complète passe ensuite 16 tests sur 16 en 2,3 minutes, sans augmenter les délais ni activer de reprise. L'instabilité locale observée précédemment ne se manifeste pas lors de ce passage ; sa cause n'est pas établie.
