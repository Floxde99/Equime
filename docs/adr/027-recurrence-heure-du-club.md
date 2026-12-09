# ADR 027 — Séries hebdomadaires à heure de Marseille

Date : 13 octobre 2026. Statut : implémentation locale.

## Problème

La génération ajoutait sept jours en UTC. Un cours de 10 h à Marseille changeait donc d'heure locale au passage à l'heure d'été ou d'hiver. Les contrôles de disponibilité portaient ensuite sur ce mauvais créneau. Les séries pouvaient également s'étendre jusqu'à une date extrêmement lointaine, sans borne de coût.

## Décision

La série conserve le jour et l'heure civils du premier cours en `Europe/Paris`, indépendamment du fuseau du serveur. Les composantes civiles avancent d'une semaine, puis chaque occurrence est convertie en instant UTC à partir du calendrier `Intl` du runtime. La durée réelle du premier cours, secondes et millisecondes comprises, est conservée.

La fin de récurrence reste un instant inclusif : seuls les débuts d'occurrence inférieurs ou égaux sont générés. La conversion refuse une heure civile inexistante au printemps ou double à l'automne, avec une erreur 400 compréhensible. L'administrateur choisit un autre horaire ; aucune heure n'est déplacée arbitrairement. La transaction de création ne laisse ni parent ni enfant en cas de refus.

Une série est bornée à 366 jours depuis son premier début. Cette limite couvre une année scolaire et empêche une expansion sur des milliers d'années. Elle est contrôlée par le schéma partagé, avant l'envoi du formulaire et à la frontière API, puis par le service de génération. Les conflits moniteur/espace sont vérifiés sur les instants corrigés, avant toute écriture (ADR 026).

## Vérification et limites

Les tests unitaires couvrent les changements d'heure de printemps et d'automne, le jour local différent du jour UTC, les millisecondes, les heures inexistantes/doubles et la borne annuelle. Les tests API vérifient les dates effectivement persistées, le refus d'un conflit après changement d'heure et l'absence de création partielle. Le test navigateur utilise explicitement `Europe/Paris` et saisit les horaires civils dans le formulaire.

Le premier passage ciblé a révélé trois fixtures fondées sur l'ancien ajout UTC : la troisième occurrence était hors borne de fin, et des conflits devenaient contigus après correction de l'offset. Les tests de concurrence ordinaires ont désormais une date fixe hors transition ; les tests DST portent des dates et heures explicites. La borne du test métier existant inclut volontairement sa troisième occurrence dans les deux offsets. Les résultats exécutés sont consignés dans le cahier de tests.

Les séries historiques ne sont pas déplacées automatiquement. Le filtrage des vacances et fermetures lors de la génération reste un chantier distinct : les réservations vérifient déjà la saison publiée et ses fermetures, mais la création peut encore programmer une occurrence non réservable. Les stages sur plusieurs jours, la charge réellement hebdomadaire et un fuseau configurable pour un autre club restent ouverts. Aucune migration n'est ajoutée.

La suite API complète passe 494 tests sur 42 fichiers, les 100 tests frontend passent et le build réussit. Le parcours ajouté réussit sur desktop et mobile. La suite navigateur complète reste à 17/18 lors de ce passage, avec une attente de mutation calendrier dans l'ancien parcours de souscription ; l'instabilité est consignée sans la considérer résolue.
