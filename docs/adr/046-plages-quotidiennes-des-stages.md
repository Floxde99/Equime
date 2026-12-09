# ADR 046 — Plages quotidiennes de travail des chevaux

## Règle confirmée et problème

Le 15 octobre 2026, le club confirme les mêmes horaires de travail chaque jour du stage. La différence entre début et fin d'un séjour comptait auparavant les nuits et pauses comme travail des chevaux. Elle rendait également la monture indisponible pendant toute cette période.

## Décision

`Event.dailyWorkPeriods` conserve une à quatre plages `HH:mm`, ordonnées et sans chevauchement, répétées chaque jour en heure de Marseille. Le formulaire admin permet de les ajouter/retirer, d'afficher les erreurs sans perdre la saisie et de les retrouver à la modification. Des plages séparées représentent les pauses. Chaque plage doit rester dans les bornes du séjour, y compris le premier et le dernier jour : aucune troncature implicite. Une fin à minuit exclut le jour suivant. La durée est bornée à un an et les heures inexistantes/doubles lors d'un changement d'heure sont refusées. L'horloge civile extraite est partagée avec les récurrences des cours.

La création d'un événement de plusieurs jours exige ces horaires. Pour une seule journée sans plage distincte, le créneau complet continue de compter. Le schéma partagé et les services contrôlent les horaires ; le PATCH vérifie l'état fusionné sous verrou de l'événement. Changer les horaires d'un stage avec chevaux attribués exige d'annuler les inscriptions concernées auparavant, pour ne pas modifier rétroactivement le débit.

Attribution automatique, options/override et annulation utilisent la somme des plages. Les conflits entre chevaux de cours/stages utilisent leurs intervalles de travail effectifs, dans les deux sens. Les limites demi-ouvertes restent contiguës. La présence du cavalier au stage reste distincte : son inscription réserve toujours la période complète du séjour.

## Données historiques

La migration `20261015090000_event_daily_work_periods` ajoute un JSON non nullable, vide par défaut. Aucun horaire réel n'est inventé. Un ancien séjour sur plusieurs jours sans horaires reste consultable, ses métadonnées peuvent être corrigées et ses inscriptions annulées. L'attribution de chevaux est refusée tant que les horaires ne sont pas renseignés ; leur saisie est possible si aucune inscription active ne porte de cheval. Une attribution historique existante conserve une disponibilité conservatrice sur le séjour entier et l'annulation restitue sa durée ancienne continue. Aucun compteur historique n'est réécrit.

## Vérification locale

Les **12 tests frontend ciblés passent** : trois jours avec pauses, changement d'heure, erreurs de bornes/ordre/format, historique inconnu et absence de valeurs par défaut dans un PATCH. Les **74 tests API sur quatre fichiers passent en 53,40 secondes** : persistance HTTP/SQL, six heures réellement ajoutées, réattribution idempotente, double annulation sans double restitution, refus de reprise d'un horaire attribué, renseignement d'un historique et disponibilité pendant travail/pause/nuit. Les tests existants de stages, de scoring et de récurrence restent réussis dans ce ciblage.

Le nouveau navigateur passe **2/2 desktop/mobile en 23,7 secondes** : refus du séjour incomplet sans écriture ni perte du titre, ajout des deux plages, HTTP 201, rechargement, édition des horaires conservés et absence de débordement horizontal sur ce parcours. Trois cas API supplémentaires vérifient le conflit dans l'ordre inverse et la restitution du débit continu d'une ancienne attribution. La suite complète passe ensuite **615 tests API sur 49 fichiers en 275,85 secondes** et **187 tests frontend sur 23 fichiers en 4,80 secondes**. Le build passe en 3,14 secondes, principal 536,31 kB/gzip 161,79 kB ; l'avertissement supérieur à 500 kB reste présent.

La migration a été appliquée uniquement sur PostgreSQL isolé, désormais 27 migrations ; aucun déploiement ou changement de dépendance. Le premier contrôle ESLint trouve un import partagé dupliqué et des avertissements d'ordre ; après correction, ESLint ciblé passe sans erreur/avertissement, ainsi que Prettier et `git diff --check`.

La recette complète passe ensuite **54/54 desktop/mobile en 5,8 minutes**, sans reprise ni hausse des délais. Le nouveau formulaire et les parcours antérieurs, dont récupération/profil/facture/effacement et changement de compte bénévolat, passent. Ce succès ne démontre pas la résolution des erreurs intermittentes de lecture de l'environnement observées dans le lot précédent.

Le contrôle SQL de nettoyage tenté après reprise ne s'exécute pas : les deux conteneurs isolés sont déjà arrêtés, code 0, sans OOM ni erreur d'état Docker. Aucun zéro résiduel n'est affirmé pour cette dernière recette. Ils ne sont pas redémarrés dans le seul but de reconstituer cette preuve.

## Limites

Le compteur `weeklyLoadHours` reste cumulatif : ce lot corrige la durée des stages et leurs disponibilités, sans prétendre calculer la charge par semaine civile. Un stage sur plusieurs semaines reste donc comparé globalement au plafond existant. La charge datée, les changements de profil des ressources après planification, les moniteurs/espaces structurés des stages et une mesure réelle de bien-être animal restent à traiter séparément. Les quatre plages sont une borne technique de saisie, pas une prescription de travail. Les preuves locales ne valent ni CI distante ni validation CDA complète.
