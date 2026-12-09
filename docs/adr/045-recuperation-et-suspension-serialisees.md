# ADR 045 — Récupération et suspension sérialisées

## Contexte

Une demande de mot de passe oublié lisait le compte puis insérait son jeton sans verrou commun avec l'effacement. Elle pouvait donc recréer un jeton après la suppression des anciens liens. La réinitialisation effective refusait déjà un compte effacé : cela ne prouvait pas l'absence de données recréées. Une suspension puis réactivation laissait aussi les anciens liens inutilisés disponibles. Enfin, suspension SQL et révocation globale étaient deux commits indépendants, suivis d'une clé utilisateur Redis pouvant entrer en course avec la réactivation.

## Décision

La demande lit seulement un candidat et sa version de session, puis prend le verrou utilisateur dans une transaction. Elle relit état, adresse de récupération et version avant création du jeton. Un compte disparu, effacé, suspendu ou une version devenue obsolète ne produit pas de nouveau lien. Les demandes réellement nouvelles après un reset restent possibles. Le jeton aléatoire est toujours stocké hashé ; la sortie mail n'est appelée qu'après commit, hors transaction.

Suspension, invalidation des liens inutilisés, incrément de version et révocation des refresh tokens sont une transaction sous le même verrou. Un échec SQL annule l'ensemble. La réactivation relit aussi le compte sous verrou et refuse un compte effacé ; elle ne réactive ni anciens JWT ni anciens liens. L'autorisation lit l'état/version PostgreSQL pour la suspension globale et conserve Redis pour la révocation individuelle par JTI. Les anciennes clés `blacklist:user` ne font plus autorité et ne peuvent pas rétablir une suspension après réactivation SQL. Aucun nettoyage distant de Redis n'est exécuté.

La demande est limitée par IP et par adresse normalisée, cinq requêtes par heure dans chaque fenêtre. La clé d'adresse utilise SHA-256 plutôt qu'une adresse en clair, avec expiration. Cela réduit la présence de données lisibles dans Redis ; ce hash reste une donnée pseudonymisée devinable, pas une anonymisation. Une adresse inexistante suit les mêmes compteurs et réponses.

Le formulaire de reset demande une confirmation, garde le contrat API `token + password`, permet de redemander un lien et retire le jeton de l'URL après succès. La reconnexion reste explicite, sans émission automatique de session. Ces choix s'appuient sur les recommandations de la [fiche OWASP Forgot Password](https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html), consultée le 14 octobre 2026 ; aucune conformité complète OWASP n'est déduite de ce lot.

## Vérification

Le premier ciblage passe **84 tests sur quatre fichiers en 29,57 secondes**. Après ajout de la limite par adresse, **86 tests sur quatre fichiers passent en 28,59 secondes**. Les quinze nouvelles régressions couvrent les états indisponibles, le lien réellement généré, les demandes effectivement bloquées en SQL avant changement d'état/version, l'effacement concurrent réel, les liens après suspension/réactivation, le rollback SQL par dépassement de l'entier de version, la clé Redis historique et les demandes réparties sur des IP fictives. Seule la sortie mail est interceptée ; PostgreSQL et Redis sont réels et isolés.

Les unités frontend sont d'abord interrompues par un worker incapable de charger un fichier `pathe` : ce passage n'est pas réussi. Le fichier est ensuite présent à la relecture et la suite passe **175 tests sur 22 fichiers en 4,80 secondes**, sans réinstallation. Le build passe en 4,60 secondes, principal 534,08 kB/gzip 160,92 kB avec avertissement existant. ESLint ciblé et formatage passent. Aucune migration supplémentaire.

La recette insère un lien fictif contrôlé pour représenter sa livraison ; elle ne prétend pas tester SendGrid. L'interception mail en intégration vérifie séparément le jeton effectivement généré.

Le premier passage API global est interrompu : 542 tests passent, deux suites ne chargent aucun test et un worker Node échoue notamment sur l'initialisation native du générateur aléatoire ; des lectures de fichiers temporaires/dépendances échouent également. Ce passage n'est pas un succès global. Les fichiers de dépendances sont présents à la relecture, sans réinstallation. La relance suivante perd son handle avant récupération du résultat ; aucun succès n'en est déduit. Le 15 octobre, l'inventaire ne trouve aucun ancien test actif et la suite API est relancée seule. Le premier diagnostic de processus échoue sur une interpolation PowerShell ; le filtre corrigé réussit en lecture seule.

La première recette globale termine **47/48 en 11,8 minutes**. La récupération passe sur desktop/mobile ; le long parcours profil/facture/effacement desktop dépasse son délai global de 30 secondes lors de l'accès au détail de facture. Une sonde sandboxée ne rejoint pas le port ; la sonde depuis le contexte hôte réussit et le worker est confirmé actif. Aucun service n'est redémarré pendant l'attente.

Le parcours est réparti en trois scénarios indépendants : édition UI/rechargement ; identité de facture après modification ; effacement, facture conservée et révocation. Chaque scénario conserve sa propre famille, ses cavaliers et son contrat réel. Les deux derniers préparent la modification via `updateMe`, le formulaire étant vérifié dans le premier. Les contrôles d'origine sont conservés et les délais/reprises inchangés. Cette séparation du harnais ne démontre pas une correction de latence produit.

Le nouveau parcours navigateur passe seul **2/2 desktop/mobile en 22 secondes** : demande HTTP réelle, confirmation discordante refusée sans changer le hash, reset 200, jeton retiré de l'URL, anciens accès 401, reconnexion puis réutilisation 400 et retour vers une nouvelle demande. Aucun délai ni nombre de reprises n'est augmenté. La recette globale reste à vérifier.

La reprise du 15 octobre passe finalement **605 tests API sur 49 fichiers en 288,24 secondes**. Les 26 migrations sont appliquées depuis zéro uniquement sur PostgreSQL jetable, sans migration supplémentaire pour ce lot. PostgreSQL/Redis sont contrôlés sains pendant l'attente ; aucun redémarrage du moteur Docker n'est déclenché pour une simple absence de sortie. L'écart Node 24 Windows local / Node 22 déclaré en CI et images reste une limite de validation. Le navigateur reste à vérifier.

Les trois parcours autonomes passent seuls **6/6 desktop/mobile en 1,5 minute**. Le profil vérifie aussi explicitement nom et adresse après rechargement. La recette globale compte désormais 52 tests et reste à vérifier.

La seconde recette globale termine **51/52 en 8,7 minutes**. La récupération et les trois parcours profil/facture/effacement passent sur les deux formats. L'échec mobile de changement de compte dans le bénévolat affiche l'overlay Vite : `UNKNOWN: unknown error, open .../apps/web/index.html`, également présent dans le journal serveur. Cela explique l'absence du bouton attendu sur cette capture, sans démontrer la cause système de l'erreur de lecture. Aucune assertion, reprise ou limite de temps n'est modifiée pour la masquer. Les contrôles SQL après recette trouvent zéro famille navigateur et zéro saison de précondition restante. Ce passage ne vaut pas réussite globale.

Après le lot de plages quotidiennes ADR 046, la recette complète passe **54/54 desktop/mobile en 5,8 minutes**, dont la récupération, les trois scénarios profil/facture/effacement et le changement de compte bénévolat. Les suites complètes passent alors 615 tests API et 187 unités frontend. L'erreur de lecture Vite ne se reproduit pas pendant ce passage ; sa cause système reste ouverte. Aucun délai ni nombre de reprises n'est augmenté.

## Limites

Une suppression après commit de la demande peut encore précéder l'envoi de l'email préparé : le lien est invalidé, mais ce lot ne garantit pas l'absence d'envoi tardif. Une outbox et une politique de livraison restent nécessaires pour une reprise durable. Les temps de réponse connu/inconnu ne sont pas démontrés identiques ; le contenu HTTP uniforme et les limites n'établissent pas l'absence d'énumération temporelle. L'email de confirmation après changement de mot de passe, les scénarios de compromission plus larges et le journal admin hors transaction restent distincts. Ces tests locaux ne prouvent pas production, CI distante ou CDA complet.
