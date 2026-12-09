# ADR 025 — Disponibilité commune aux cours et stages

Date : 13 octobre 2026. Statut : implémentation locale.

## Problème

Un cavalier ou un cheval pouvait occuper simultanément un cours et un stage, les contrôles de disponibilité étant séparés par module.

## Décision

Un service partagé recherche les inscriptions actives aux cours et événements. Les intervalles sont demi-ouverts : une fin égale au début suivant est autorisée. Une absence libérée ou une inscription annulée cesse d'occuper le créneau. La ressource modifiée est exclue de sa propre vérification.

La réservation, l'inscription au stage et le déplacement d'un cours inscrit contrôlent cette disponibilité après verrouillage du cavalier. Une demande forcée ne contourne pas le contrôle. Les propositions de cours excluent les stages des cavaliers ; les mutations de stage invalident leur cache dans le navigateur.

Les affectations automatiques et manuelles excluent les chevaux occupés dans les deux modules. Après le verrou de la séance, un verrou consultatif transactionnel PostgreSQL commun sérialise les choix ; les lignes chevaux sont ensuite verrouillées dans l'ordre des identifiants. Ce mutex couvre toute la cavalerie du club pilote, sans découpage multi-clubs.

La durée projetée ne peut dépasser le maximum du compteur existant. Conserver la même monture ne compte pas deux fois sa durée. L'audit signale aussi les doubles affectations déjà présentes, sans réparation arbitraire ni classement d'un cheval présent comme manquant. Le retour administratif parle de conflits à vérifier.

## Validation et limites

`scheduleConflicts.test.js` couvre les deux sens cours/stage, les stages entre eux, les bornes contiguës, les réservations et affectations concurrentes, le déplacement, la libération après absence, la durée projetée et les conflits historiques. La suite API complète passe 469 tests sur 41 fichiers dans PostgreSQL et Redis jetables. Les 99 tests frontend passent et le build réussit, avec l'avertissement existant de bundle principal supérieur à 500 kB.

Le premier essai ciblé a révélé que `$queryRaw` ne désérialise pas le résultat PostgreSQL `void` du verrou consultatif. L'appel utilise `$executeRaw` ; les 108 tests ciblés ont ensuite passé, puis le cas historique supplémentaire et la suite complète ont passé. Aucune migration n'est ajoutée pour ce lot.

`weeklyLoadHours` reste un compteur persistant : ces protections ne constituent pas un calcul par semaine civile. La durée actuelle d'un stage est son intervalle complet, ce qui demande un modèle des heures travaillées pour les stages sur plusieurs jours. L'occupation concurrente des moniteurs, les contraintes d'espace entre modules et les changements de profil après inscription restent distincts. Les anciens conflits sont signalés, sans réparation automatique.

Le nouveau parcours navigateur passe sur desktop et mobile en reprise ciblée : retrait de la proposition après inscription au stage, puis retour après annulation, sans rechargement de l'application. La suite complète reste à 13/14 lors du dernier passage, avec un chargement desktop intermittent au démarrage ; des erreurs de refresh avaient aussi été observées au passage précédent. Voir le cahier de tests pour les résultats successifs, sans garantie de stabilité globale.
