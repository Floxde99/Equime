# ADR 020 — Capacité et parcours de bénévolat

Date : 13 octobre 2026. Statut : implémentation locale ; résultats dans le cahier de tests.

## Problème

La transaction d'inscription lisait le nombre d'inscrits sans verrouiller la mission. Deux comptes pouvaient prendre simultanément la dernière place. Un PATCH pouvait réduire les places sous le nombre d'inscrits ou inverser les dates après fusion. Une suppression avec inscriptions se heurtait à la clé étrangère et produisait une erreur serveur. La page ne distinguait pas les erreurs réseau d'une liste vide et ne montrait pas l'inscription personnelle persistée.

## Décision

Inscription, modification, suppression et désinscription prennent le même verrou PostgreSQL sur la mission. Chaque opération relit ses données après acquisition du verrou. Une seule inscription peut prendre la dernière place. Les doublons retournent 409 avant création. Une mission commencée n'accepte plus d'inscription.

Le PATCH valide l'état fusionné, sans appliquer de valeurs par défaut aux champs absents. Les places restent au moins égales au nombre de bénévoles inscrits. La fin facultative peut être effacée explicitement avec `null`. Le formulaire admin transmet cette intention lorsqu'il est vidé. Une mission réservée ne peut pas être supprimée ; le conflit est affiché dans le dialogue. Une mission absente retourne 404.

La lecture expose le statut du compte courant, les places restantes et les actions permises. Elle n'expose ni la liste ni l'identité des autres bénévoles. La famille peut se désinscrire avant le début via une route liée à son identité authentifiée, sans identifiant de compte tiers. La désinscription est idempotente et libère la place sous le même verrou. Cette règle de fonctionnement du bénévolat reste distincte des droits de cours : aucune séance n'est débitée ou restituée.

La page distingue chargement, erreur avec réessai et liste réellement vide. Elle affiche l'inscription après rechargement, désactive les actions pendant une mutation et actualise le cache après inscription ou désinscription. Les titres longs peuvent se répartir sur plusieurs lignes. Le composant de confirmation accepte un contenu optionnel pour rendre une erreur visible dans la fenêtre active.

## Limites

Les missions sont encore chargées sans pagination. La gestion d'une annulation de mission, de notifications lors d'un déplacement, d'une liste nominative administrative et de conflits avec d'autres activités reste à cadrer et implémenter. Aucun envoi externe n'est ajouté. Ce lot ne prétend pas valider tous les critères d'accessibilité du dialogue partagé.

## Validation

Les tests API couvrent la dernière place, les doublons simultanés, le PATCH partiel, l'effacement de fin, la baisse de capacité concurrente, les erreurs de suppression, les statuts personnels, l'isolement des comptes et le début de mission. Un parcours Chrome desktop/mobile vérifie inscription, rechargement, autre famille, suppression refusée dans le dialogue et désinscription libératrice. Les résultats réellement exécutés sont consignés dans le cahier de tests.
