# ADR 038 — Parcours autonomes de bénévolat et réservation

## Contexte

La recette du lot précédent passe 29/32 : bénévolat desktop/mobile et souscription mobile dépassent le délai global de trente secondes. Les traces montrent des coûts de préparation et d'interactions cumulés ; la souscription et la réservation mobile ont répondu 201 avant le timeout. Le scénario bénévolat rassemble quatre connexions, un rechargement, une inscription, un refus de suppression et une désinscription. La souscription continue jusqu'à une réservation et une absence dans le même budget.

## Décision

Séparer les responsabilités de recette sans changer les délais, reprises ou assertions métier : souscription avec facture/rechargement ; réservation et restitution sur contrats existants ; inscription/désinscription bénévole ; visibilité personnelle après changement de compte ; refus de suppression admin avec fermeture du dialogue.

Les saisons et contrats sont propres à chaque parcours. Les préconditions de contrat et d'inscription bénévole utilisent les services métier réels et leurs transactions. Chaque mission est distincte, enregistrée pour le nettoyage avant inscription. Aucun scénario ne dépend du succès ou de l'exécution du précédent. Le scénario de souscription continue de créer les engagements par l'interface et vérifie ses lignes, total et échéancier en SQL. La réservation utilise une autre famille/saison déjà souscrite, puis passe par l'interface pour le débit et la restitution.

## Validation et limites

Les dix premiers scénarios ciblés passent sur desktop/mobile en 1,7 minute. Le changement de compte est ensuite renforcé pour remplir d'abord le cache du premier compte ; il passe seul sur desktop/mobile, deux tests en 36,6 secondes. Une assertion UI du solde restitué est ajoutée après le contrôle SQL. La suite complète passe **38 tests sur 38 en 7,3 minutes**, sans modification des délais/reprises. Le contrôle UI de solde est ensuite ciblé sur Camille, pour ne pas réussir grâce au solde inchangé de Léa ; cette dernière précision nécessite une exécution ciblée supplémentaire. ESLint, Prettier et `git diff --check` passent sur les premières modifications. Aucun code produit, délai de test, retry ou configuration de base n'est modifié par ce lot.

Cette organisation améliore la localisation des échecs et l'autonomie des tests. Elle ne corrige ni ne mesure à elle seule la latence de l'application ou de Docker/navigateur. Les tests utilisant un contrat précréé ne remplacent pas la preuve de souscription UI, conservée séparément. La conformité CDA complète reste à démontrer avec les autres preuves du projet.

Le premier contrôle renforcé de restitution passe mobile mais échoue desktop avant réservation, dans le helper de connexion. La trace constate une réponse login 200 après environ 3,79 secondes ; le snapshot montre ensuite le portail authentifié avec le tableau de bord encore en chargement. Le helper attend désormais explicitement le statut HTTP réel (200 pour succès, 401 pour le mot de passe incorrect) avant l'assertion d'écran. Les assertions d'écran et le délai global sont conservés. Cela sépare les phases réseau et affichage sans corriger la lenteur du produit ; le résultat doit être revérifié sur cet état final.

Le scénario de restitution avec solde ciblé passe ensuite desktop/mobile, deux tests en 1,3 minute (29,1/17,0 secondes). Le desktop reste proche du délai global : ce résultat ne garantit pas la stabilité sous charge. Une nouvelle suite globale est nécessaire après la modification du helper commun. Une exécution ESLint a échoué sur une erreur de lecture locale de dépendance, sans diagnostic de code ; sa relance doit être consignée.

La suite globale finale passe **38/38 en 8,6 minutes**, incluant le helper commun et le contrôle de solde ciblé. Les deux suites complètes réussies concernent donc deux états successifs, le dernier étant celui livré. ESLint repasse après l'erreur transitoire et Prettier passe sur cet état. Aucun résultat de charge, CI distante ou production n'est revendiqué ; des parcours restent proches de la limite de trente secondes.

Après la sortie normale de la suite finale, une lecture SQL agrégée sur la base isolée constate zéro compte `@browser-test.local`, zéro mission `Mission navigateur` et zéro saison `Précondition contrats`. Ce contrôle ciblé ne couvre pas le nettoyage après arrêt brutal ni toutes les données de l'environnement de test.
