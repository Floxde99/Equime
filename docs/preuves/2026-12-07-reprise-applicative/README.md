# Reprise applicative avec le lockfile du 7 décembre 2026

L’exercice local se termine en **167,823 secondes**. Après validation des archives, il faut **18,125 secondes** pour retrouver une API disponible et vérifier le parcours de reprise. Les 34 migrations sont à jour et les sept opérations SQL privilégiées contrôlées sont refusées au compte API. Le compte de démonstration restauré se connecte, retrouve la photo sauvegardée avec la même empreinte, puis la remplace. La lecture et le remplacement renvoient HTTP 200.

La sauvegarde inclut un remplacement de photo déjà engagé au moment de SIGTERM. Le harnais observe l’attente SQL, libère la transaction et vérifie que la paire restaurée contient la nouvelle photo et sa référence. La copie chiffrée locale publie le manifeste en dernier. Les trois fichiers téléchargés sont identiques aux originaux après déchiffrement.

La base de recette principale reste inchangée. Après fermeture, les recherches de conteneurs, volumes, bases et rôles temporaires reviennent vides. Le rapport d’origine dans `test-results/restoration/latest.json` porte l’empreinte SHA-256 `273ea53921f290f677f74308f2d8da547e388ae356d61dd8525b860d05fa29c4`. L’extrait joint omet les noms des deux fichiers photo de démonstration. [Rapport](restauration.json)

La mesure décrit cet exercice local. Le fournisseur hors site, la bascule de trafic et le délai de reprise sur l’infrastructure cible restent à vérifier. [Procédure](../../deploiement.md#reprendre-le-service)
