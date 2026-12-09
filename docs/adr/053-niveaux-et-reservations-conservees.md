# ADR 053 — Niveau corrigé et réservations conservées

## Règle confirmée

Le club demande d'enregistrer le niveau corrigé du cavalier et de lui signaler les séances devenues incompatibles, sans annulation automatique. L'inscription, son cheval et son éventuel débit restent conservés. Le club vérifie ensuite la situation avec la famille ; ce lot ne décide pas d'une désinscription, d'un remboursement ou d'un remplacement.

## Décision

Le suivi administrateur `GET /api/v1/admin/planning-attention` accepte une troisième catégorie `kind=rider`. Le tableau de bord affiche simultanément les totaux cours, événements et participations à vérifier. Le dernier compteur compte les participations concernées, pas les cavaliers distincts. Un même cavalier peut avoir plusieurs séances à examiner.

La liste est dérivée des profils et inscriptions courants. Elle signale un niveau hors de la plage du cours, ou inférieur au minimum du cheval attribué, pour les cours programmés/en cours et les événements non annulés dont la fin n'est pas passée. Une inscription libérée ou annulée est exclue. Une séance commencée reste signalée avec consigne d'organiser la prise en charge sur place. Aucune plage de niveau n'est inventée pour les événements, qui n'en possèdent pas dans le modèle. Un cavalier au-dessus du maximum du cheval ne déclenche pas à lui seul cette alerte de sécurité, conformément à la règle asymétrique existante.

Une requête SQL paramétrée réunit cours et événements, sans dupliquer une participation qui cumule deux motifs. La pagination reste bornée à vingt, avec tri début/source/identifiant. Les trois totaux et la page sont lus dans le même snapshot `RepeatableRead`. Les comparaisons utilisent l'ordre natif du type PostgreSQL `RiderLevel`, partagé par les trois entités. Cet ordre suit la déclaration du type, selon la [documentation officielle PostgreSQL 17](https://www.postgresql.org/docs/17/datatype-enum.html#DATATYPE-ENUM-ORDERING). Un test interroge réellement `pg_enum` et compare cet ordre à la liste de niveaux partagée : un changement incompatible ne doit pas passer silencieusement.

L'accès reste réservé à l'administration. La réponse contient le nom et le niveau actuels du cavalier, les références de séance et les motifs nécessaires à la prise en charge ; elle ne contient ni coordonnées familiales, ni naissance, ni données médicales ou financières. Elle ne reconstitue pas un ancien nom après anonymisation. Il n'y a pas de nouvelle table, migration ou notification externe.

L'audit d'attribution existant emploie les mêmes règles pour signaler une inscription hors plage du cours et une monture trop exigeante, y compris lorsqu'elle est déjà attribuée. La simulation conserve cette attribution. Le formulaire familial confirme l'enregistrement du profil et la conservation des réservations, et invalide les caches concernés. Il ne prétend pas qu'un email a été livré au club.

## Vérifications locales du 16 octobre 2026

Le premier ciblage passe 107/108 : une fixture tente de libérer directement une inscription réellement débitée sans restituer son quota. La contrainte SQL refuse correctement cette incohérence. Le test est corrigé en utilisant les vraies API d'absence et d'annulation ; aucun garde-fou n'est assoupli. Le ciblage repasse **108/108 sur quatre fichiers en 63,26 secondes**. Après extension de l'audit d'attribution, le ciblage final passe **158/158 sur six fichiers en 86,77 secondes**.

Les quatorze nouveaux cas d'intégration vérifient notamment une vraie réservation débitée, une vraie inscription payante avec facture, la modification HTTP du niveau, les deux motifs, les exclusions historiques, le niveau redevenu compatible, les vingt-trois lignes paginées, les refus inter-familles et les identités anonymisées. Trois cas unitaires supplémentaires vérifient l'audit des montures existantes sans nouvelle attribution. Les tests comparent inscriptions, montures, contrat et facture avant/après ; ils n'utilisent pas un simple état UI comme preuve de conservation.

Les **190 tests frontend sur 24 fichiers passent en 5,59 secondes**. Le build passe en **5,13 secondes**, principal 537,38 kB/gzip 162,00 kB ; l'avertissement existant au-delà de 500 kB reste ouvert. ESLint ciblé passe. Les deux parcours navigateur du suivi des responsables et les deux nouveaux parcours de niveau passent **4/4 desktop/mobile en 41,7 secondes**. Le nouveau parcours modifie réellement le profil familial, recharge le niveau, change de compte, consulte les deux participations et vérifie la conservation du débit et de la facture. La capture mobile est inspectée : motifs et titres longs restent lisibles, sans débordement horizontal.

La première suite API complète passe **714 tests sur 56 fichiers en 287,06 secondes**. La revue du cumul de motifs relève ensuite deux effets dans l'audit existant : le compteur de montures manquantes peut compter deux fois une inscription sans cheval, et la liste React réutilise sa clé pour deux messages. Le compteur devient distinct par inscription et la clé comprend le motif. Un quinzième cas d'intégration contrôle les deux conflits, une seule monture manquante et aucune écriture ; les **31 tests ciblés sur deux fichiers passent en 20,18 secondes**. Le parcours navigateur vérifie désormais aussi les deux messages dans le rapport d'audit du planning.

Après cette correction, les **190 unités frontend/24 fichiers repassent en 5,28 secondes**, le build en **2,00 secondes** (principal 537,38 kB/gzip 161,99 kB) et ESLint ciblé passe. La recette navigateur globale renforcée passe **68/68 desktop/mobile en 5,3 minutes**, sans hausse des délais ni reprise. Elle vérifie notamment les deux messages du rapport d'audit après correction du niveau. Les captures finales ordinateur et mobile du suivi sont inspectées : motifs lisibles et titres longs renvoyés à la ligne.

Après la recette finale, les dix compteurs SQL sont à zéro : `users`, `families`, `riders`, `events`, `courses`, `horses`, `spaces`, `invoices`, `invoice_items`, `horse_reassignment_tasks`. Les ports du harnais 55173/55300 n'ont plus de serveur à l'écoute. Prettier et `git diff --check` passent. Les suites partageant PostgreSQL ont été exécutées séquentiellement. La suite API globale n'est pas relancée après le dernier ajustement : sa preuve de 714 cas est complétée par les 31 cas ciblés sur l'état final, comprenant le quinzième nouveau cas d'intégration.

## Limites

L'alerte apparaît à la consultation/actualisation du tableau de bord, avec son rafraîchissement existant. Elle n'est pas une preuve de lecture ou de prise en charge humaine. Les autres modifications de profil, les documents devenus invalides et les autres contraintes d'affinité restent des sujets distincts. Aucun test local ne démontre la conformité CDA complète ni une préparation à la production.
