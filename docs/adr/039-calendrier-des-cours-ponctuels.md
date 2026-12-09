# ADR 039 — Calendrier des cours ponctuels

## Contexte

Les séries hebdomadaires respectaient déjà les saisons publiées et fermetures. Les créations ponctuelles et les déplacements de cours ponctuels sans inscription contournaient cette frontière. La reprise d'une saison ne vérifiait que les séries, permettant de retirer le calendrier d'un cours ponctuel actif. La réservation refusait ensuite le créneau, produisant un planning contradictoire.

## Décision

La création ponctuelle, même brouillon, vérifie une saison publiée et l'absence de fermeture dans la transaction de création. Le contrôle utilise le verrou de calendrier partagé avec publication/reprise. Les déplacements et changements de statut non annulés sont vérifiés ; la réactivation d'un historique annulé ou brouillon ne contourne pas la règle. La correction de libellé historique seule reste possible, sans déplacement ni republication. L'annulation garde son parcours distinct.

La reprise d'une saison vérifie tous les cours non annulés qui la recouvrent, y compris les ponctuels/brouillons, sous le même verrou. Les règles existantes sur offres et contrats restent appliquées. Les données historiques ne sont ni déplacées ni supprimées automatiquement. Les cours déjà réalisés peuvent donc conserver un calendrier publié ; ce lot ne crée pas de mécanisme de réécriture de leur historique.

Les bornes restent civiles Europe/Paris. Une fin exactement à minuit ne consomme pas le jour suivant ; le jour de reprise est ouvert. Le formulaire rappelle la règle et conserve la saisie après refus. Les stages conservent leur modèle distinct, sans assimiler leurs dates à celles des cours.

## Validation et limites

Douze cas API supplémentaires couvrent création publiée/brouillon fermée ou sans saison, déplacement, réactivation, conservation de libellé, bornes, reprise après annulation et concurrence création/reprise. Le premier ciblage passe 92/93 : l'échec vient d'une fixture de cours historique fermé encore créée via l'API. Après correction de cette précondition en insertion historique directe dans la base isolée, les **93 tests ciblés sur trois fichiers passent en 47,12 secondes**, sans assouplir le produit. La suite API complète reste à vérifier.

Les 152 tests frontend sur 19 fichiers passent ; le build réussit en 3,32 secondes (bundle principal 532,36 kB, gzip 160,28 kB, avertissement existant). ESLint ciblé passe. Un parcours navigateur desktop/mobile est ajouté pour le refus, la conservation de saisie et la création au jour de reprise ; il reste à exécuter. Aucune nouvelle migration ni intervention sur des données réelles n'est effectuée.

La première tentative API s'arrête avant les tests faute de canal Docker local. Après contrôle et demande de démarrage dans le cadre de l'autorisation existante, Docker indique être déjà en cours d'exécution et le moteur répond à nouveau. Les validations SQL restent exclusivement sur PostgreSQL 55432 et Redis 56379.

La couverture ne prouve pas l'état des cours historiques en base réelle, la disponibilité des profils après planification, la charge hebdomadaire des chevaux, ni une conformité CDA complète.

La suite API complète passe ensuite **549 tests sur 47 fichiers en 225,74 secondes**. Les parcours navigateur sont exécutés après la sortie de l'API, sans chevauchement sur leur base partagée. Les avertissements Node/pg persistent.

Le nouveau scénario navigateur passe seul desktop/mobile : deux tests en 23 secondes. Il vérifie le refus HTTP 400, le message, les champs conservés et l'absence de cours en SQL, puis la création HTTP 201 au jour de reprise avec heure Paris persistée. La suite navigateur globale reste à vérifier.

La suite complète navigateur passe ensuite **40/40 en 3,3 minutes**, avec vingt parcours sur desktop/mobile, sans modification des délais/reprises. Le passage plus rapide que la recette précédente ne prouve pas une amélioration de performance due au code ; les conditions de l'environnement diffèrent. Les vérifications restent locales et isolées.

Une lecture SQL agrégée après la sortie normale constate zéro compte navigateur, zéro saison `Précondition contrats` et zéro cours `Cours ponctuel calendrier`. Ce contrôle ne garantit pas le nettoyage après arrêt brutal. Le contrôle final de formatage et `git diff --check` passent.
