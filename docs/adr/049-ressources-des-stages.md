# ADR 049 — Moniteur, espace et horaires des stages

## Règle métier confirmée

Le 15 octobre 2026, le club confirme que le moniteur et l'espace sont réservés sur les **mêmes plages quotidiennes que les chevaux**. `dailyWorkPeriods` reste donc l'unique source d'horaires. Les pauses et les nuits ne réservent pas ces ressources. Sur une journée sans plages distinctes, le créneau de l'événement est utilisé. Un nouveau séjour sur plusieurs jours doit renseigner ses horaires.

## Modèle et historiques

`Event.instructorId` et `Event.spaceId` sont des références facultatives en base, avec clés étrangères restrictives et index par ressource/date. Les créations de stages exigent les deux dans le schéma partagé et le service serveur. Une compétition extérieure peut conserver son lieu libre et ne pas réserver de ressource interne. La vitrine ne reçoit ni identifiants de moniteur/espace, ni listes de cavaliers.

Les anciennes lignes gardent leurs références nulles : un libellé ne prouve pas quel moniteur ou espace était responsable. Le formulaire affiche les ressources à renseigner ; une nouvelle définition de ressources ou d'horaires d'un ancien stage doit être complétée explicitement. Les modifications effectives sont comparées à l'état verrouillé : renvoyer les mêmes dates et ressources pour corriger un libellé ne réécrit pas l'historique d'une séance passée. Un changement réel de ressources après démarrage est refusé.

La migration préparatoire `20261015160000_event_resources` a été appliquée uniquement à PostgreSQL isolé avec une colonne d'horaires distincts. Après la précision du club, `20261015170000_event_shared_work_periods` retire cette colonne. L'historique de migration déjà appliqué n'est pas réécrit. Le modèle final ne conserve aucune seconde série d'horaires. Les trente migrations sont uniquement locales à cette validation ; aucun déploiement n'a été effectué.

## Disponibilité et intégrité

Les créations, modifications et suppressions d'événements utilisent le mutex transactionnel partagé avec le planning des cours et les modifications d'espaces. Les modifications prennent d'abord le verrou du parent. Les cours vérifient désormais les événements ; les événements vérifient cours et autres événements. Les créneaux sont demi-ouverts : une fin égale au début suivant ne crée pas de conflit. Le moniteur doit avoir un rôle d'encadrement actif ; un box ou une capacité de lieu insuffisante est refusé.

Le contrôle d'un stage lit les cours concernés en une fois et les événements concernés en une fois, puis compare les plages triées. Il ne déclenche pas une lecture SQL pour chaque jour/plage. Les séries de cours restent atomiques si une occurrence rencontre un stage. Une réduction de capacité ou un passage en box ne peut rendre un événement futur incompatible ; un espace référencé par l'historique ne peut être supprimé.

## Consultation et alerte du moniteur

`GET /events/teaching` exige un compte moniteur ou administrateur et filtre côté serveur sur l'identifiant de l'utilisateur authentifié. Les événements à venir/en cours renvoient leurs inscrits actifs et leurs montures, sans compte familial, coordonnées ni facture. Le nouvel écran `/moniteur/evenements` est accessible dans la navigation et gère chargement, erreur/réessai et état vide.

L'outbox de l'ADR 048 adresse désormais l'alerte de monture au responsable actif d'un stage. Le lien conduit à cet écran pour un moniteur ; l'administration reste le repli si le responsable est absent, suspendu ou effacé. Les préférences in-app restent respectées. Le moniteur consulte les attributions ; les actions d'administration des stages ne lui sont pas ouvertes par ce lot.

## Vérifications locales

Le premier ciblage termine 125/127 : l'ordre d'une validation masquait le conflit de capacité et une fixture de création n'avait pas les nouvelles ressources requises. Après correction, 127/127 passent avant la précision sur les horaires. Le ciblage de la règle finale révèle ensuite deux réparations d'anciens stages sans ressources : les fixtures fournissent explicitement moniteur et espace, sans assouplissement du service. Les **39 tests ciblés sur deux fichiers passent en 32,58 secondes**. Deux cas supplémentaires vérifient depuis la comparaison des changements effectifs sur un historique et la concurrence stage/réduction de capacité.

Le premier global API passe **608 tests/52 fichiers**, avec un fichier d'authentification non exécuté à cause de `Cannot find module 'debug'` à l'import de Superagent. Le chemin résolu depuis Superagent, la taille du fichier et son chargement comme fonction sont vérifiés ensuite, sans réinstallation ni modification de dépendances. La relance passe **657 tests sur 53 fichiers en 253,10 secondes** ; le premier passage n'est pas compté comme un succès global.

Le premier frontend termine 189/190 : la fixture du prix gratuit par défaut manque des ressources désormais obligatoires. Après ajout de celles-ci, les **190 tests frontend sur 24 fichiers passent en 6,61 secondes**. Le premier build passe en 2,38 secondes. Après prise en charge du retour à la ligne des longs titres sur la fiche moniteur et dans les notifications, le build final passe en **1,95 seconde** (principal 537,18 kB/gzip 161,96 kB, avertissement >500 kB conservé).

Le navigateur ciblé passe **4/4 desktop/mobile en 56,2 secondes** : choix et persistance des ressources/horaires après rechargement ; refus d'un moniteur/espace occupé avec saisie conservée ; acceptation du créneau contigu ; mise au repos, worker réel, notification chez le responsable et ouverture de ses cavaliers/montures. Le scénario renforcé avec un titre long sans espaces vérifie l'absence de débordement dans la notification et la fiche moniteur. La recette globale passe **62/62 desktop/mobile en 5,3 minutes**. Aucun délai ni nombre de tentatives n'est augmenté.

Après recette, six lectures SQL retrouvent zéro utilisateur navigateur, événement de ressources/horaires, cheval, cours, espace et tâche de réattribution des périmètres de fixtures contrôlés. Deux lectures de schéma confirment l'absence de `dailyResourcePeriods` et les deux FK de ressources. Ces compteurs ne prouvent pas le nettoyage exhaustif de toute donnée de test historique. ESLint ciblé, Prettier et `git diff --check` passent. Ces résultats restent locaux et ne valent pas CI distante ou validation CDA complète.

## Limites restantes

Les anciennes lignes sans ressources et les seeds généraux doivent encore être complétés ou explicitement retirés des nouvelles réservations ; aucune référence ne doit être inventée. La suspension d'un moniteur déjà programmé relève toujours du suivi des changements de profil après programmation. Les contrôles locaux ne prouvent ni le comportement sous charge, ni le fonctionnement Linux/CI distante, ni la conformité CDA complète.
