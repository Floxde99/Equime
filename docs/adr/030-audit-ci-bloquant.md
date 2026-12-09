# ADR 030 — Audit des dépendances réellement bloquant

## Contexte

Le script acceptait une sortie JSON d'erreur sans `vulnerabilities` comme un rapport vide. Une exception expirée restait acceptée. Une vulnérabilité high sans advisory résolue pouvait disparaître pendant le parcours du graphe.

## Décision

Le processus doit terminer normalement en moins de 60 secondes, avec un code 0/1 et un rapport JSON version 2 complet. Erreur, interruption, erreur de registre, format inconnu, compteurs incohérents et lien de graphe absent bloquent. Le code de sortie doit correspondre au seuil high demandé. Aucun stdout/stderr brut n'est journalisé.

Les advisories directes/transitives sont dédupliquées par identifiant, avec leurs paquets et leur gravité la plus forte. Une vulnérabilité high/critical sans racine résolue bloque. Les cycles ne masquent pas ces vulnérabilités. Une source sans GHSA reste identifiable et bloquante.

Chaque exception exige une justification, un paquet et une date valide. Elle est valable jusqu'à la fin du jour UTC de réexamen, puis bloque si la vulnérabilité reste présente. Une exception devenue inutile est signalée pour suppression. Les six exceptions existantes et leurs échéances ne sont pas prolongées.

La logique est séparée de npm pour être testée hors réseau. `npm run test:tooling` utilise le runner natif Node et est ajouté à la CI avant son audit réel.

## Preuves et limites

Le 14 octobre 2026, 39 tests d'outillage passent localement. Ils couvrent refus, seuils, graphes, dates, sources, déduplication et code de sortie. Un cas vérifie qu'une advisory high ne promeut pas une advisory moderate du même paquet. Aucun audit réseau réel, installation, mise à jour ou workflow distant n'est exécuté. L'exposition des exceptions n'est pas réévaluée. Node local est en version 24 ; la CI utilise Node 22 et reste à observer.

Le format version 2 et les compteurs sont vérifiés dans le [code officiel npm Arborist](https://github.com/npm/cli/blob/latest/workspaces/arborist/lib/audit-report.js). La [documentation npm audit](https://docs.npmjs.com/cli/v11/commands/npm-audit/) confirme que le seuil de sortie ne filtre pas le rapport. Ce contrôle ne remplace pas les correctifs des dépendances.
