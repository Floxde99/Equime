# Recette globale du frontend compilé

Commande : `rtk npm run test:isolated:e2e -- --production-web`. Le 9 novembre 2026, le global termine code 1 : **49 attendus, 13 inattendus, 16 non exécutés**, sans reprise, en 1350,602 secondes (22,5 minutes).

`rapport-local.json` extrait les statistiques, intitulés, projets, durées et premières lignes des erreurs du rapport Playwright. Les traces complètes, cookies et corps de requêtes ne sont pas recopiés. Le ciblage antérieur de quatre cas réussi reste une preuve distincte ; il ne valide pas ce global.

Les échecs comprennent délais, erreurs système de lecture de modules/ressources de trace et différences métier à investiguer. Après recette, le contrôle SQL retrouve trois utilisateurs et une ligne dans chacun des ensembles cavalier/cours/inscription/stage/participation/saison/cheval. Le scénario des niveaux peut laisser un setup partiel car son nettoyage dépendait de la construction complète de `fixture`.

Le correctif utilise le tag du scénario disponible dès son démarrage, une transaction de nettoyage bornée à ses noms/comptes exacts et un `finally` pour fermer les connexions. Il reste à valider. Avant le ciblage, les résidus sont effacés uniquement après vérification du projet Docker de test, du stockage tmpfs, de l'absence de bind et des domaines synthétiques des comptes ; les compteurs utilisateurs/cavaliers/cours/stages/saisons reviennent à zéro. La première garde refuse sans écriture parce que les options tmpfs sont une chaîne vide valide ; la garde corrigée vérifie la présence de la clé, sans assouplir la cible. Aucun nettoyage de développement ou de production n'est exécuté.

Le ciblage `rider-planning-attention.spec.js` sur frontend compilé passe ensuite **2/2**, desktop 13,2 s et mobile 12,2 s, code 0 (1,2 minute avec préparation/nettoyage). Cela valide le scénario et le chemin normal du nouveau nettoyage ; une panne injectée au milieu du setup n'a pas encore été exercée. Ce ciblage ne remplace pas le global en échec.
