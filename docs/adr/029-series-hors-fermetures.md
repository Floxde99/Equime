# ADR 029 — Séries de cours hors fermetures scolaires

## Contexte

La réservation utilisait le calendrier publié, mais la génération hebdomadaire créait aussi les occurrences pendant les vacances. L'administrateur pouvait donc publier des cours impossibles à réserver. La reprise d'une saison sans contrat pouvait modifier les fermetures après génération.

## Décision

Toute nouvelle série hebdomadaire, même brouillon, exige un premier cours entièrement dans une saison publiée et hors fermeture. La fin de récurrence reste dans cette saison. Une durée qui ferait dépasser la fin de saison est refusée sans écriture. Les occurrences suivantes sont générées à heure civile Europe/Paris, puis celles qui intersectent une fermeture sont exclues. La date de reprise est ouverte ; une fin de cours à minuit ne consomme pas le jour suivant. Les conflits de ressources sont contrôlés uniquement sur les occurrences conservées.

Le parent et ses enfants sont créés atomiquement. La réponse inclut un bilan du nombre de cours créés et d'occurrences exclues ; le formulaire l'affiche et explique l'exigence de calendrier. Aucun calendrier n'est importé ni publié automatiquement.

La décision prend le même verrou transactionnel que la publication/reprise de saison. La reprise est refusée lorsqu'une série non annulée utilise les dates de cette saison, même sans contrat. Les brouillons comptent aussi. L'annulation de toute la série permet la reprise si aucun contrat ne bloque déjà cette opération. Le déplacement ou la publication d'une occurrence vérifie une date ouverte dans sa saison publiée d'origine, même sans inscription.

## Validation

Le 14 octobre 2026 : 503 tests API sur 42 fichiers, 118 tests frontend et 20 tests navigateur desktop/mobile réussissent. Les suites API et navigateur sont exécutées successivement sur la stack locale isolée.

Les tests API couvrent l'exclusion d'une semaine, la reprise incluse, une ressource occupée uniquement pendant une semaine exclue, le premier cours fermé, la saison non publiée, le dépassement de saison par la borne ou la durée, la reprise après annulation, la concurrence création/reprise et les contournements par PATCH/publication. Le test navigateur combine une fermeture Toussaint explicite avec le changement d'heure : les trois dimanches fermés sont absents et les cours de novembre restent à 10 h de Marseille.

## Limites

Les séries historiques ne sont ni déplacées ni supprimées. Elles doivent être contrôlées et annulées/recréées explicitement si elles contiennent des cours fermés. Aucun schéma ni migration supplémentaire n'est ajouté. Le lien de calendrier est déduit des dates de la saison publiée ; aucun rattachement persistant n'est créé dans ce lot. Les cours ponctuels conservent leur comportement existant : leur réservation contrôle le calendrier, mais leur création ne le contraint pas encore. Les stages restent distincts et peuvent se tenir pendant les vacances.
