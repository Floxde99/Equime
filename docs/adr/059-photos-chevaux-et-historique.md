# ADR 059 — Propriété des photos et historique des chevaux

Date : 16 octobre 2026, suivi de recette le 28 octobre. Statut : implémenté localement ; API et unités vérifiées le 16, recette navigateur globale vérifiée le 28.

## Défauts observés

La photo d'un cheval était écrite avant une mise à jour SQL indépendante. Un refus SQL laissait le fichier sans référence, contrairement au mécanisme de compensation déjà présent pour les licences. Deux remplacements lisaient la même ancienne photo avant leurs écritures : le remplacement intermédiaire ne se trouvait jamais nettoyé. Upload et suppression concurrents présentaient le même défaut. Une écriture disque partielle n'était pas compensée dans `persistHorsePhoto`.

La suppression d'un cheval ne contrôlait que les cours. Une attribution de stage dont la FK autorise `SET NULL` perdait silencieusement sa monture : le nouveau test attend un refus 409 mais l'ancien code répond 204 et altère l'historique. Le carnet de santé lié produisait pour sa part un refus SQL 500 sans explication métier. Une photo partagée par deux lignes, possible dans l'état de données existant, était supprimée dès la disparition d'un seul cheval.

La fiche d'administration n'affichait pas les erreurs des mutations photo ou suppression du cheval. Le champ d'envoi restait actif pendant un autre envoi et le retrait pouvait se chevaucher avec lui. Ces lacunes empêchaient de comprendre un refus ou de reprendre proprement.

## Décision serveur

La conversion et l'écriture de la nouvelle photo restent hors transaction afin de ne pas maintenir un verrou SQL pendant le traitement de l'image. Après cette préparation, la transaction verrouille la ligne du cheval et relit sa photo courante avant remplacement. Retrait de photo et suppression du cheval utilisent ce même verrou. La suppression complète prend d'abord le verrou global d'attribution et les lignes chevaux dans l'ordre commun aux autres services.

La photo précédente n'est plus déduite d'une lecture périmée avant l'attente. Le nettoyage post-transaction, dans `horseFiles.js`, attend à nouveau le verrou de ce cheval et ne retire que les chemins sans référence dans `Horse.photoUrl`, y compris sur les autres chevaux. Une erreur de réponse de transaction ne prouve pas un rollback : le nouveau chemin et l'ancien chemin connus sont réconciliés après l'issue SQL, sans retirer le fichier encore référencé. Les suppressions dont la réponse de commit est perdue suivent la même règle. L'erreur initiale reste remontée ; aucune mutation n'est rejouée automatiquement.

Si PostgreSQL ne permet pas cette réconciliation, les fichiers sont conservés et le nettoyage non confirmé est journalisé sans données nominatives. C'est un choix de préservation de la référence potentiellement validée, pas la preuve d'un nettoyage durable. Le `deleteStoredFile` existant reste un nettoyage au mieux, sans reprise persistante. La compensation d'une écriture disque partielle est ajoutée à la photo, comme pour une licence ; une erreur de suppression physique n'est pas assimilée à un mécanisme de reprise garanti.

La suppression complète refuse désormais les cours et stages, y compris historiques, ainsi que carnet de santé, affinités et incidents liés. Un conflit de FK résiduel est traduit en 409. Le message propose de changer le statut plutôt que supprimer un suivi. Aucune désinscription, suppression d'incident ou réécriture de monture n'est déclenchée pour permettre le DELETE.

## Décision interface

La fiche affiche les erreurs photo et la confirmation d'enregistrement/retrait. Envoi et retrait se désactivent mutuellement ; la suppression complète ne peut pas commencer pendant une mutation photo. Le champ conserve son retour d'erreur et peut réutiliser le même fichier après échec. Le contrôle de fichier reçoit un focus visible sur son label. Le dialogue de suppression affiche le refus métier et reste refermable pour revenir à la fiche.

Les invalidations existantes de la fiche, de l'annuaire et du blob de portrait sont conservées. Le mécanisme `HorsePortrait` et son avertissement ESLint existant ne sont pas réécrits dans ce lot. Aucune refonte esthétique n'est introduite.

## Vérifications ciblées

Les onze cas initiaux du nouveau fichier donnent **1/11** sur l'ancien code : orphelins, suppression d'un fichier partagé, effacement de la monture historique de stage et refus de carnet non expliqué sont reproduits. Les tests du nouveau chemin transactionnel simulent ensuite une réponse perdue **après un vrai commit PostgreSQL** ; ce n'est pas une panne réseau réelle.

Le premier ciblage passe **23 tests sur trois fichiers en 15,23 secondes**. Après extension aux suppressions à réponse perdue et aux suivis liés, le ciblage passe **42 tests sur quatre fichiers en 29,19 secondes**, comprenant les réattributions existantes. Le fichier photo comporte seize cas. Les courses utilisent de vrais verrous PostgreSQL et observent les sessions effectivement bloquées avant de libérer la transaction de contrôle ; elles ne reposent pas sur un délai choisi au hasard. Un vrai CHECK SQL temporaire refuse l'update puis est retiré en nettoyage. Les fichiers sont synthétiques et leurs octets/présence sont contrôlés.

Les **190 tests frontend/24 fichiers passent en 4,08 secondes** après un premier lancement empêché avant import par un renommage de cache Vite refusé dans le sandbox. Le build passe en **7,33 secondes**, principal 537,95 kB/gzip 162,19 kB ; avertissement existant >500 kB. Le lint ciblé relève l'import `Buffer` manquant dans le nouveau test navigateur puis son ordre ; ils sont corrigés.

La suite API globale du 16 octobre passe **771 tests sur 58 fichiers en 313,83 secondes**. Le scénario navigateur ciblé passe ensuite **2/2 desktop/mobile en 18,0 secondes** : échec réseau annoncé, commandes désactivées pendant l'envoi, reprise, vraie image WebP décodée après upload et rechargement, remplacement/nettoyage, refus de supprimer le suivi, fermeture du dialogue et retrait final. Les deux captures du dialogue sont inspectées et lisibles. ESLint ciblé repasse après correction des imports du test.

La session de régression globale du 16 n'est plus disponible ; son marqueur `passed` seul ne permet pas d'en annoncer durée et nombre détaillé. Le 28 octobre, un nouveau lancement s'arrête avant tests sur un port Windows refusé. Le harnais utilise désormais des ports loopback attribués par le système et garde `strictPort` ; les configurations autonome et seedée reçoivent la même URL. Le contrôle du jeton révoqué passe par le proxy de recette au lieu d'un port API codé en dur. Un rapport JSON accompagne désormais la liste des tests autonomes.

La régression globale du 28 passe **76/76 desktop/mobile en 537,656 secondes**, sans saut, échec ni reprise. Le nouveau parcours photo passe dans les deux projets, comme la réinitialisation/révocation à travers le proxy. Les deux captures sont inspectées et [conservées sans retouche avec les 76 résultats et empreintes](../preuves/2026-10-28-photos-chevaux/README.md). Les anciennes durées API/frontend ne sont pas présentées comme de nouvelles exécutions. La configuration seedée passe ensuite **16/16 en 49,010 secondes** sur les nouveaux ports ; ses [résultats sont conservés](../preuves/2026-10-28-demonstration/README.md). Quatorze tables métier vides, trois contraintes temporaires absentes, aucune base de restauration résiduelle et quatre ports de recette sans écoute sont vérifiés après nettoyage.

## Périmètre et limites

Cette correction sécurise la propriété et la compensation des photos dans les opérations courantes. Elle ne synchronise pas une sauvegarde SQL avec les suppressions de fichiers : un instantané SQL peut encore précéder un remplacement puis son tar suivre le nettoyage de l'ancienne photo. La coordination de sauvegarde est traitée séparément dans l'[ADR 060](060-maintenance-des-sauvegardes.md), ainsi que les limites de sa preuve ; le nettoyage durable après indisponibilité DB, échec d'unlink ou interruption du processus reste ouvert. Aucune migration n'est ajoutée.

La conservation des suivis n'est pas une politique légale de rétention. Les anciens orphelins ou historiques déjà altérés ne sont pas reconstruits à partir de suppositions. Les tests de verrous ne constituent pas un essai de charge, et les confirmations de commit simulées ne démontrent pas tous les effets d'une déconnexion réelle.
