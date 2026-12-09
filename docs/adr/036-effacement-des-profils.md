# ADR 036 — Effacement des champs de profil

## Contexte

La suppression de compte conservait naissance et numéro de licence des cavaliers, ainsi que IP/user-agent des sessions. L'effacement SQL et la révocation globale étaient dans deux transactions. Les justificatifs étaient supprimés avant confirmation SQL. Enfin, le schéma pouvait convertir une naissance null en date de 1970.

## Décision

La naissance stockée peut être NULL pour représenter son effacement ; la création/PATCH API refuse null, booléens et nombres. Les dates ISO déjà acceptées restent compatibles. Les réponses historiques conservent NULL. L'interface ne classe pas une date inconnue comme majeure, ne plante pas à l'édition et bloque sa déclaration de santé.

L'effacement prend le verrou utilisateur utilisé par les sessions, relit rôle/famille/cavaliers, efface naissance/licence et métadonnées de sessions, puis révoque dans la même transaction. Les tokens sont invalidés par l'état et la version persistés, sans blacklist post-commit obligatoire. Les justificatifs sont retirés seulement après confirmation SQL.

La migration 20261014120000 relâche la nullabilité et efface naissance/licence uniquement pour les comptes déjà marqués supprimés. Elle est appliquée uniquement à PostgreSQL de test dans cette session ; toute application ultérieure à des données réelles doit être revue.

## Preuves et limites

Les 64 tests API ciblés passent après la première modification. Les 135 tests frontend passent ensuite, dont les dates inconnues et la validation de naissance. Un cas SQL supplémentaire provoque un débordement réel de sessionVersion pour vérifier le rollback des profils, sessions et d'un justificatif entièrement fictif. Trois cas API de rejet de naissance et un scénario navigateur de date inconnue sont ajoutés.

La suite API complète est interrompue après indisponibilité du moteur Docker : deux diagnostics renvoient 500 sur les routes conteneur/info. Les processus identifiés de cette suite sont confirmés arrêtés. Aucun succès global, rollback nouveau ou scénario navigateur nouveau n'est annoncé sans relance. La validation Prisma du schéma, le build frontend, ESLint ciblé, Prettier ciblé et `git diff --check` passent hors Docker.

L'effacement reste partiel : factures/libellés, textes libres, newsletter et certaines écritures concurrentes nécessitent un traitement distinct. Le helper de fichiers ignore actuellement les erreurs de suppression ; une file durable de reprise reste à prévoir. Les relations permettent encore des corrélations : il ne s'agit pas d'une anonymisation complète au sens décrit par la [CNIL](https://www.cnil.fr/fr/technologies/lanonymisation-de-donnees-personnelles).

Après redémarrage Docker autorisé, les 73 tests ciblés `auth.test.js`/`core.test.js` passent, incluant le rollback et les rejets HTTP ajoutés, ainsi que la déclaration de santé protégée par ADR 037. La suite API complète passe ensuite 537 tests sur 47 fichiers. Le parcours navigateur de date inconnue passe sur desktop et mobile, avec correction de naissance puis déclaration et vérification SQL. Cette vérification remplace l'état non vérifié de ces cas ; la suite navigateur globale passe 29/32, avec trois timeouts de bénévolat/souscription documentés dans le cahier de tests.
