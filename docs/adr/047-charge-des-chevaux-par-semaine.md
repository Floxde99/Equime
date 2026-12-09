# ADR 047 — Charge des chevaux par semaine civile

## Problème et règle

Le compteur `Horse.weeklyLoadHours` augmentait à chaque attribution sans frontière de semaine. Une activité ancienne pouvait bloquer une séance future, tandis qu'un stage sur deux semaines était comparé en entier à un seul plafond. La règle quotidienne confirmée dans l'ADR 046 ne suffisait donc pas à rendre le plafond hebdomadaire fiable.

La semaine du club va du lundi 00:00 inclus au lundi suivant exclu, en heure de Marseille (`Europe/Paris`). La charge représente les heures **planifiées avec une monture attribuée**, pas une mesure du travail réellement effectué ni une prescription vétérinaire.

## Décision

La source devient l'affectation datée : inscriptions actives aux cours hors brouillons/annulations, et inscriptions de stages non annulées avec un cheval. Les plages quotidiennes du stage excluent pauses et nuits. Une ancienne affectation de séjour sans horaires conserve une estimation conservatrice sur sa durée continue ; aucun horaire réel n'est reconstitué.

Les intervalles sont ventilés à chaque lundi local, en temps écoulé réel : les semaines de changement d'heure peuvent avoir 167 ou 169 heures. Chaque semaine touchée par la proposition est contrôlée séparément, avec les autres affectations de cette semaine. Les activités d'une autre semaine ne consomment pas son plafond. Le parent en cours d'attribution est exclu du chargement puis ajouté comme proposition, pour ne pas débiter deux fois un override identique. Une monture déjà attribuée dépassant son plafond est signalée dans l'audit.

Les mutations conservent le verrou parent puis le mutex commun aux affectations de chevaux. Deux attributions sur des créneaux disjoints de la même semaine ne peuvent pas franchir ensemble le plafond. Les annulations, absences et overrides changent seulement les affectations : aucun compteur de charge n'est incrémenté ou décrémenté. Les modifications de dates d'un cours avec chevaux attribués restent refusées, comme avant ce lot.

L'ancien champ SQL est conservé sans lecture métier, mise à jour ni backfill. Le contrat API `weeklyLoadHours` est calculé pour la semaine courante et accompagné de `loadWeekStart`. Les écrans de cavalerie et le dashboard indiquent une charge planifiée de la semaine en cours à Marseille. Liste, fiche, alertes et KPI utilisent le même calcul. Les opérations techniques sur les photos/documents n'exécutent pas inutilement ces agrégations.

Le chargement utilise deux requêtes groupées cours/stages, bornées aux montures et semaines concernées ; aucune requête par cheval. Une même monture affectée plusieurs fois au même parent n'est pas comptée plusieurs fois dans la durée, mais le conflit d'attribution reste signalé séparément. Les décisions d'attribution utilisent les valeurs non arrondies.

## Vérification locale

Le premier ciblage passe **156 tests sur huit fichiers en 91,01 secondes**, dont limites UTC/locales, changement dimanche/lundi, semaines de changement d'heure, stage de quinze heures réparti 9 h/6 h, surcharge dans une seule semaine, ancien compteur à 9999 ignoré et laissé intact, absence sans report entre semaines et attributions concurrentes. Les tests de cours, stages, cavalerie, dashboard, réservation et scoring sont inclus. Les fixtures d'alertes créent des affectations datées au lieu d'injecter seulement un compteur.

Les 27 migrations existantes sont appliquées depuis zéro sur PostgreSQL jetable, après démarrage des deux services de test précédemment arrêtés. Aucune migration supplémentaire, modification de dépendance ou opération de production. Les changements de requêtes internes de fiche et l'heure stable de la fixture de concurrence sont postérieurs au premier ciblage et inclus dans la suite complète ci-dessous.

Le nouveau parcours navigateur passe **2/2 desktop/mobile en 18,5 secondes** : la liste et la fiche affichent 4 h de la semaine courante après rechargement, sans les 5 h d'une autre semaine ni l'ancien compteur 9999. La réponse HTTP donne la semaine de référence ; aucun débordement horizontal n'est détecté dans ce parcours. Les contrôles SQL après recette retrouvent zéro famille navigateur et zéro cheval de cette fixture.

La découverte d'un cache frais pendant trente secondes ajoute une invalidation commune des charges, fiches, alertes, KPI, options de monture et planning après les mutations concernées. Deux unités utilisent le véritable client TanStack pour vérifier la relecture malgré la fraîcheur et l'isolation entre clients de session. Les photos continuent d'invalider seulement leurs données propres.

La suite complète passe **625 tests API sur 50 fichiers en 246,33 secondes**, puis **189 tests frontend sur 24 fichiers en 4,63 secondes**, dont les unités de cache. Le build passe en 3,05 secondes ; principal 536,36 kB/gzip 161,81 kB, avec avertissement supérieur à 500 kB conservé. ESLint ciblé passe sans erreur/avertissement, ainsi que `git diff --check`. Deux écarts Prettier des callbacks moniteur sont ensuite corrigés sans changement de comportement. Aucun délai ni nombre de reprises n'est augmenté.

La recette globale passe **56/56 desktop/mobile en 4,9 minutes**. Le contrôle SQL post-recette trouve zéro famille navigateur, cheval de charge datée, stage de cette fixture et saison de précondition restante. Les parcours antérieurs restent réussis. Le dernier contrôle Prettier passe sur tous les fichiers du lot après correction des deux callbacks. Le choix complémentaire de remplacement automatique après mise au repos est confirmé par le club, mais n'est pas implémenté par ce lot.

## Limites

La disponibilité des moniteurs et espaces structurés des stages, les changements de profil des ressources après planification, les incohérences historiques et la suppression ultérieure du champ SQL dormant restent distincts. Les données historiques ne permettent pas d'inventer les heures réellement effectuées. Les preuves restent locales ; elles ne démontrent ni la CI distante, ni une validation complète du CDA.
