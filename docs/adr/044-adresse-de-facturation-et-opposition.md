# ADR 044 — Adresse de facturation et opposition explicite

## Contexte

ADR 043 figeait fidèlement les coordonnées, mais autorisait une nouvelle émission avec une adresse absente. Une adresse manquante ne permet pas de déduire une opposition du client. Le [ministère de l'Économie](https://www.economie.gouv.fr/entreprises/gerer-son-entreprise-au-quotidien/gerer-sa-comptabilite-et-ses-demarches/mentions-obligatoires-dune-facture-tout-savoir), consulté le 14 octobre 2026, distingue l'adresse du client de l'exception en cas d'opposition d'un particulier. Le produit gère actuellement des familles de particuliers ; cette exception ne définit pas un régime de facturation B2B.

## Décision

Le profil du client connecté peut enregistrer `billingAddressOpposed`, booléen facultatif au PATCH. Omission signifie conserver le choix existant, false signifie retirer l'opposition. La migration `20261014180000_billing_address_opposition` crée la colonne avec défaut false, sans attribuer rétroactivement une opposition aux anciens comptes. La suppression de compte remet le choix à false ; les documents déjà émis conservent leur instantané. Le profil public et l'export de portabilité exposent le choix au propriétaire. Le formulaire explique son effet uniquement sur les nouvelles factures.

La capture commune refuse une adresse vide/absente sans opposition explicite. Les factures ponctuelles restent en brouillon après refus ; souscription et inscription payante sont annulées dans leur transaction. Les stages gratuits restent accessibles sans adresse, puisqu'ils n'émettent pas de facture. Pas d'exemption technique des démonstrations : leurs fixtures renseignent des adresses explicitement fictives.

Quand le client s'oppose, la capture omet l'adresse même si elle reste connue dans son profil. Le booléen est conservé dans le document et PDF/CSV/détail affichent une omission demandée par le client. Une prévisualisation de brouillon respecte aussi le choix actuel. Le format v1 accepte les anciens instantanés sans booléen en le lisant comme false ; aucune opposition historique n'est inventée. Les factures déjà émises ne sont pas réécrites.

Les pages de contrats et stages payants orientent vers les informations du compte. La sélection du cavalier reste présente après erreur d'inscription. L'administration affiche désormais une erreur d'envoi au lieu de laisser l'échec sans retour visible. Ces indications ne remplacent pas le contrôle serveur.

## Vérification

Les premiers passages identifient deux omissions : prévisualisation d'un brouillon affichant encore l'adresse, puis préférence retournée mais non enregistrée par `updateMe`. Elles sont corrigées ; les **171 unités frontend sur 21 fichiers passent en 6,53 secondes**. Le premier ciblage API passe 117/118 et déclenche la seconde correction ; ce résultat n'est pas un succès global. Le schéma Prisma valide. Le build passe en 14,84 secondes, bundle principal 533,89 kB/gzip 160,86 kB avec avertissement existant. Un contrôle ESLint échoue sur une erreur système `lstat` d'une dépendance locale, sans installation ni modification de dépendance.

Le nouveau navigateur vérifie refus HTTP/SQL, conservation de la sélection, choix explicite enregistré et rechargé, puis inscription et mention d'omission dans le détail de facture. Les suites API/navigateur partagent une base isolée et sont exécutées successivement.

Après correction, la suite API complète passe **590 tests sur 48 fichiers en 278,47 secondes**, avec 26 migrations appliquées uniquement à la base de test. Le contrôle ESLint relancé sur les points concernés passe.

Le ciblage final passe **46 tests sur deux fichiers en 35,10 secondes**, incluant la facture sans adresse avec opposition et le stage gratuit sans adresse. Le nouveau parcours navigateur passe seul **2/2 desktop/mobile en 31,6 secondes**, avec assertions HTTP, UI et SQL. Aucune inspection visuelle du PDF n'est revendiquée.

Le parcours de réservation synchronisé passe seul **2/2 en 18,3 secondes**, puis la recette finale passe **46/46 desktop/mobile en 4,3 minutes**, sans hausse de délais ni reprises. Le premier échec reste consigné ci-dessous ; le dernier résultat ne prouve pas la résolution de sa latence. Les contrôles de formatage et ESLint relancés passent après les erreurs de lecture locales.

La première recette globale passe **45/46 en 7,5 minutes**. Le nouveau parcours d'adresse/opposition passe sur les deux formats. Le parcours historique de réservation desktop échoue sur le bouton d'absence immédiatement après le clic, avant navigation/rechargement. La trace contient un POST 201 et une lecture 200 contenant la nouvelle inscription active ; elle ne démontre ni perte SQL ni cause racine de latence. Le test attend désormais le POST réel et exige 201 avant l'assertion UI ; délais et reprises restent inchangés. La seconde vérification globale réussie ne démontre pas une correction de performance du produit.

Après sortie normale du harnais, les lectures SQL agrégées constatent zéro compte `browser-test.local` et zéro saison `Précondition contrats`. Ce constat ne garantit pas un nettoyage après arrêt brutal.

## Limites

Une chaîne non vide n'est pas une preuve de validité postale. Les coordonnées légales du club, autres mentions réglementaires, facturation électronique, conservation et rectifications demandent une vérification distincte. La concurrence de l'émission avec l'effacement du compte reste ouverte selon ADR 043. Ce lot n'établit pas une conformité juridique générale, la préparation à la production ou le CDA complet.
