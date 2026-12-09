# Fiabilisation fonctionnelle et preuves CDA

### Preuves de recette pour la soutenance — 9 décembre 2026

Le conducteur de soutenance pointe vers les 100 exécutions Chromium réussies et les quatre scénarios rejoués sur les données de démonstration. Les extraits conservés donnent l’intitulé, le fichier et le résultat de chaque exécution, ainsi que l’empreinte du rapport source. La régression API complète citée dans le dossier date du 7 décembre, après le lot e-mail. Pour les derniers changements de facturation, le cahier de tests fournit le contrôle ciblé de 73 cas API. Les résultats des participants, la CI distante et les vérifications de préproduction s’inscrivent dans le cahier de recette quand ils sont disponibles. [Conducteur](soutenance-plan.md) · [Régression navigateur](preuves/2026-12-09-recette-locale/regression.json) · [Répétition CDA](preuves/2026-12-09-recette-locale/acceptation.json) · [Critères de mise en service](cahier-de-recette.md#5-critères-de-passage-en-production)

### Dossier de formation — actualisation du 7 décembre 2026

Le PDF de travail contient 46 pages A4, dont 42 pages de dossier hors couverture, sommaire et références. Il intègre les répétitions de recette, les corrections de navigation au clavier, la vérification des risques du contre-audit et la reprise de l’API ajoutée au workflow CI. Les onze compétences restent reliées aux preuves du projet. Le référentiel officiel identifie le dossier professionnel, le diaporama et l’évaluation de la maîtrise par le jury comme des éléments distincts. [Dossier source](dossier-projet-formation.md) · [PDF](../output/pdf/equime-dossier-projet-cda.pdf) · [Référentiel officiel](https://www.francecompetences.fr/wp-json/api/v1/activity/export/24449/472502)

### Modèle de données — vérification du 13 novembre 2026

Les modèles Merise et les diagrammes UML décrivent désormais l’attestation de santé et le justificatif de licence comme deux parcours distincts. Le MCD rattache le journal financier à la facture. Le MPD précise ce que les clés étrangères garantissent pour les incidents et ce que le service contrôle dans la transaction. Pour la compétence 7, ces modèles se lisent avec les migrations, la preuve du rôle PostgreSQL restreint et l’exercice de restauration. [MCD](merise/mcd.md) · [MLD](merise/mld.md) · [MPD](merise/mpd.md) · [Cas d’utilisation](uml/cas-utilisation.md) · [Reprise applicative](preuves/2026-11-12-reprise-applicative/README.md) · [REAC CDA, compétence 7, page imprimée 31](https://www.francecompetences.fr/wp-json/api/v1/activity/export/24449/472502)

### Recette utilisateur — préparation du 13 novembre 2026

Le cahier de recette propose six parcours à faire jouer à des participants dans les rôles famille, moniteur et secrétariat. La séance reste à conduire. Le compte rendu prévu recueille les résultats observés, les écarts, les nouvelles exécutions et la décision des participants. Les résultats des suites automatisées du même jour figurent dans le cahier de tests. [Séance d’acceptation](cahier-de-recette.md#séance-dacceptation-avec-les-utilisateurs) · [Cahier de tests](cahier-de-tests.md) · [REAC CDA, compétence 9, page imprimée 35](https://www.francecompetences.fr/wp-json/api/v1/activity/export/24449/472502)

### Confirmation d’un devis modifié — 12 novembre 2026

Le devis recalculé et les options du formulaire affichent désormais le même tarif et les mêmes droits après republication. La famille conserve ses formules et échéances même si le rafraîchissement du catalogue échoue. La recette navigateur vérifie le refus initial sans écriture puis l’émission d’une seule facture pour deux engagements. [Preuve de recette](preuves/2026-11-12-devis-modifie/README.md)

### Dossier de formation — 12 novembre 2026

L’édition du 12 novembre comptait 44 pages physiques, dont 40 de dossier hors couverture, sommaire et références. Elle introduisait la maquette mobile de reprise du devis familial et la preuve de redémarrage de l’API depuis une sauvegarde chiffrée. Les maquettes d’origine, la confirmation des contributions personnelles, le dossier professionnel signé et la répétition de l’oral restent ouverts. [Dossier source](dossier-projet-formation.md) · [Référentiel officiel](https://www.francecompetences.fr/wp-json/api/v1/activity/export/24449/472502)

### Reprise de l’application — 12 novembre 2026

Une nouvelle instance locale démarre depuis une paire récupérée via rclone. Le service de migration valide les 34 migrations de la sauvegarde et rétablit les droits du rôle API. Le compte administrateur restauré se connecte et retrouve la photo avec la même empreinte. Le remplacement suivant vérifie que la nouvelle base et le nouveau volume restent inscriptibles via l’API. [Preuve de reprise applicative](preuves/2026-11-12-reprise-applicative/README.md)

### Sauvegarde, chiffrement et récupération — 12 novembre 2026

La recette part d’un remplacement de photo en cours sur l’API conteneurisée. Une fois l’API disponible, le script réel publie la paire dans un stockage de test chiffré par rclone. Les archives récupérées sont identiques aux originaux. La restauration retrouve le nouvel enregistrement PostgreSQL et le WebP associé. Le stockage externe et le délai de reprise sur une cible représentative restent à vérifier. [Rapport de recette](preuves/2026-11-12-copie-chiffree/README.md) · [Procédure de reprise](deploiement.md#récupérer-une-paire-depuis-le-stockage-hors-site)

### Journal financier et dossier professionnel — 10 novembre 2026

L'historique par facture relie les changements d'état, leur origine et les mouvements financiers. Les 776 tests API passent sur la base jetable. Les parcours ciblés desktop et mobile ouvrent l'historique après émission. La restauration retrouve le journal, sa séquence et les triggers. Les rôles PostgreSQL d'exploitation, la conservation et les opérations de rectification restent ouverts. [ADR 066](adr/066-journal-financier-par-facture.md) · [Preuves locales](preuves/2026-11-10-journal-financier/README.md)

La préparation du dossier professionnel repère deux situations possibles par activité-type dans le dépôt. Elle sépare les preuves techniques et la part que le candidat doit rédiger à partir de ses réalisations personnelles dans le modèle officiel. [Préparation du DP](preparation-dossier-professionnel.md)

### Correctifs d'outillage et recette — 9 et 10 novembre 2026

Les mises à jour autorisées de Vite, Vitest et des dépendances transitives ramènent l'audit complet à quatre entrées faibles dans la chaîne SendGrid/deepmerge. Le contrôle CI passe sans exception. Sur le nouveau lockfile, **190 tests frontend, 772 tests API et 103 tests d'outillage passent**. L'image correspondante passe le contrôle d'arrêt et de reprise au repos. Le 10 novembre, **78 parcours desktop/mobile passent en 362,490 secondes** sur le frontend compilé. Les quatorze tables métier contrôlées sont vides après fermeture. Le résultat du 9 novembre demeure archivé comme un échec. [ADR 064](adr/064-correctifs-outillage-novembre.md) · [Preuves locales](preuves/2026-11-09-correctifs-outillage/README.md)

### Mise en page du dossier — 10 novembre 2026

Le générateur ReportLab transforme le dossier Markdown en maquette PDF avec polices incorporées, sommaire, code et captures. La version du 10 novembre atteint **27 pages physiques, dont 24 à partir de l'introduction**, références comprises. Elle présente le devis familial, la récurrence des cours autour du changement d'heure, le journal financier, les tests de panne et la restauration. Les nouvelles pages du journal ont été contrôlées dans le rendu A4. Les 40 à 60 pages attendues, le diaporama et la rédaction personnelle du DP restent à finaliser. [Dossier de formation](dossier-projet-formation.md) · [Préparation du DP](preparation-dossier-professionnel.md)

### Maintenance et photos — 28 octobre 2026

La maintenance planifiée choisie par le club est implémentée : arrêt normal de l'API et des tâches exigé avant capture, lecteur de volumes sans réseau et en lecture seule, reprise du même conteneur et readiness avant publication/transfert. Un second propriétaire est refusé. Les **101 tests d'outillage passent en 39,94 secondes**. L'exercice réel passe en **43,284 secondes** : arrêt/reprise du conteneur de fichiers synthétiques, deux captures successives restaurées, données/schéma/fichiers comparés, source inchangée, archives invalides refusées et nettoyage complet. Le [rapport original et les cinq empreintes](preuves/2026-10-28-maintenance-sauvegardes/README.md) sont conservés. Voir [ADR 060](adr/060-maintenance-des-sauvegardes.md). Drain d'une API complète, exclusion des écrivains externes, récupération après coupure et reprise distante restent à exercer.

Les photos sont désormais réconciliées après transactions sérialisées ; un fichier encore référencé est préservé, même après un commit dont la réponse est perdue. L'historique de stage et les suivis empêchent une suppression destructive du cheval. La fiche explique les refus et permet de reprendre un envoi. Les preuves API du 16 sont **771/58**, unités frontend **190/24** et build réussi. La recette globale du 28 passe **76/76 desktop/mobile en 537,656 secondes**, sans saut ni reprise ; captures inspectées et [résultats conservés](preuves/2026-10-28-photos-chevaux/README.md). Voir [ADR 059](adr/059-photos-chevaux-et-historique.md). Le nettoyage durable après panne reste ouvert. Lint global : aucune erreur, avertissement existant dans `HorsePortrait` ; formatage des fichiers pris en charge validé, Markdown exclu par la configuration.

Les **16 parcours de démonstration passent en 49,010 secondes** sur les nouveaux ports, sans saut ni reprise ; [preuve conservée](preuves/2026-10-28-demonstration/README.md). Après nettoyage : quatorze tables métier vides, trois contraintes temporaires absentes, aucune base de restauration résiduelle, quatre ports de recette sans écoute et aucun conteneur de fichiers restant. La préparation CDA reste distincte d'une conformité complète et d'une reprise applicative distante prouvée.

### Producteur de sauvegardes et concurrence — 16 octobre 2026

Chaque sauvegarde utilise une préparation privée et un identifiant distinct ; les fichiers sont publiés par liens exclusifs sans remplacement, puis le manifeste marque la paire disponible. Le lecteur automatique ignore les ensembles incomplets et partage la politique d'archive avec le producteur. La rétention est bornée et suit la réussite locale et l'éventuel transfert ; un transfert refusé conserve la paire locale et les anciennes archives. Les **93 tests d'outillage passent en 29,33 secondes**. Le test réel final lance deux producteurs au même horodatage puis restaure les deux paires : **28,222 secondes**, source inchangée, données/schéma/fichiers comparés et nettoyage complet. Le [rapport et les quatre empreintes de scripts](preuves/2026-10-16-publication-sauvegardes/README.md) sont conservés. Voir [ADR 058](adr/058-publication-des-sauvegardes.md).

La copie distante reste simulée ; cohérence SQL/fichiers sous écritures, nettoyage après interruption non interceptable, copie hors site, serveur neuf et reprise applicative ne sont pas attestés. Pas de nouvelle suite applicative ou build pour ce lot de scripts.

### Restauration réelle de la base et des fichiers — 16 octobre 2026

Le contrôle de restauration ne masque plus les erreurs de comptage et ne réussit qu'après nettoyage. Il vérifie la paire d'archives et ses empreintes, refuse les types/chemins de fichiers dangereux, rejoue le SQL dans une base issue de `template0` et contrôle les tables/migrations. Les **72 tests d'outillage passent**, puis les **18 cas ciblés de restauration repassent** après le choix de `template0`. L'exercice réel final passe en **23,843 secondes** : 32 migrations, neuf tables métier plus leur table de migration, définitions du schéma et deux fichiers comparés, deux archives invalides refusées, source inchangée et nettoyage complet. Le rapport est conservé avec ses empreintes de scripts. Voir [ADR 057](adr/057-restauration-verifiee-base-et-fichiers.md).

La CI configure cet exercice après le navigateur isolé ; aucune exécution GitHub distante n'est déduite de la configuration. Copie hors site, reprise applicative, cohérence temporelle SQL/fichiers et sauvegardes simultanées restent ouverts. Les suites applicatives ne sont pas relancées pour ce lot de scripts ; leurs preuves antérieures restent datées.

### Dossier du projet de formation — 16 octobre 2026

Le candidat confirme école RI7, formation du 02/02/2026 au 18/12/2026 et projet individuel sans équipe. Le [dossier de projet](dossier-projet-formation.md) est désormais rédigé en version de travail : onze compétences reliées au dépôt, expression des besoins, environnement technique et réalisations expliquées, avec trois extraits vérifiés dans le code courant. Le RE officiel du titre complet est reconsulté ; le dossier est distinct du DP et du diaporama, et la pagination 40–60 pages n'est pas encore vérifiée. Backlog et Gantt ne présentent plus ces livrables ni le déploiement courant comme achevés.

Les captures du devis familial présentaient un en-tête fixe au milieu du récapitulatif après défilement automatique du clic. Le test revient maintenant en haut avant capture ; aucune logique applicative modifiée. Le ciblage navigateur passe **2/2 desktop/mobile en 22,1 secondes**. Les deux captures corrigées sont inspectées et conservées avec provenance et empreintes dans [les preuves](preuves/2026-10-16-contrats/README.md). Les chiffres globaux 755/190/74 restent ceux du lot 056, sans nouvelle régression complète revendiquée après cette seule modification de capture.

### Journal des vérifications Stripe — 16 octobre 2026

Chaque vérification administrative réussie conserve désormais son auteur authentifié et ses effets dans la transaction d'association/règlement. Le refus SQL du journal annule les autres écritures ; deux vérifications concurrentes ne doublent pas l'encaissement. L'historique paginé réserve la lecture au club, exclut les paramètres privés et masque les noms des auteurs anonymisés. Les **755 tests API globaux/57 fichiers**, **190 unités frontend**, le build et la recette globale **74/74 desktop/mobile en 6,4 minutes** passent. Quatorze tables de fixtures vides, deux contraintes temporaires retirées et serveurs du harnais arrêtés. Lint global sans erreur, avec l'avertissement connu de `HorsePortrait`. Ce journal ne couvre pas toutes les transitions financières ni une intégration Stripe réelle. Le contexte CDA confirmé est un **projet de formation**, sans entreprise ou expérience professionnelle inventée. Voir [ADR 056](adr/056-journal-des-verifications-stripe.md).

### Tentatives Checkout durables — 16 octobre 2026

La préparation est désormais commitée avant création de session Stripe : contexte et paramètres immuables, clé de reprise opaque, durée bornée et protection après changement de clé API. Un webhook accepté peut associer une session orpheline au bon règlement ; l'administration dispose d'une liste paginée et d'une reprise par lecture Stripe, sans nouveau prélèvement. Les **748 tests API globaux/57 fichiers**, **190 unités frontend**, le build et la recette finale **72/72 desktop/mobile en 6,0 minutes** passent, avec conservation de saisie après panne de rafraîchissement. Captures finales inspectées, treize tables de fixtures à zéro, contrainte temporaire retirée et serveurs du harnais arrêtés. Lint global sans erreur avec l'avertissement connu de `HorsePortrait` non modifié. Ce lot ne prouve pas un débit réel perdu ni un rapprochement automatique. Voir [ADR 055](adr/055-tentatives-stripe-durables.md).

### Export des mouvements enregistrés — 16 octobre 2026

L'administration exporte désormais encaissements, échéances réellement réglées et remboursements à leur propre date de Marseille, même si la facture est plus ancienne. Le forfait n'est pas recompté à son solde. Le CSV écarte noms et coordonnées et refuse un volume excessif sans produire de fichier partiel. Les **729 tests API globaux/57 fichiers**, puis **16 cas du module avec deux fuseaux PostgreSQL supplémentaires**, **190 unités frontend**, le build et la recette navigateur globale **70/70 desktop/mobile en 5,7 minutes** passent ; captures finales inspectées, douze compteurs SQL de fixtures à zéro, serveurs du harnais arrêtés. Lint global sans erreur, avec un avertissement dans `HorsePortrait` non modifié. Cet export reste confidentiel et ne remplace pas le rapprochement bancaire, les avoirs ou un registre immuable. Voir [ADR 054](adr/054-export-des-mouvements-financiers.md).

### Niveau corrigé et réservations conservées — 16 octobre 2026

La règle confirmée par le club conserve les inscriptions, montures, débits et factures après correction du niveau. Le tableau de bord signale les participations devenues incompatibles avec la plage du cours ou le minimum du cheval, sans annulation automatique. L'audit des attributions reprend ces motifs. La suite globale passe **714 tests API sur 56 fichiers**, puis **31 tests ciblés** valident le dernier ajustement de compteur pour les inscriptions cumulant plusieurs motifs. Les **190 unités frontend**, le build et la recette globale renforcée **68/68 desktop/mobile en 5,3 minutes** passent. Les captures finales sont inspectées ; les dix compteurs SQL de fixtures sont à zéro et les serveurs du harnais arrêtés. Le signalement ne prouve pas une prise en charge humaine. Voir [ADR 053](adr/053-niveaux-et-reservations-conservees.md).

### Signalement et remplacement des responsables — 16 octobre 2026

Le tableau de bord dispose d'une liste paginée de cours et événements dont le responsable est absent ou inéligible, avec les deux totaux visibles ensemble. L'administration choisit explicitement un remplaçant via les contrôles de planning existants. Une séance commencée reste signalée mais conserve son responsable historique. L'annuaire permet la suspension/réactivation des moniteurs avec explication des effets. Les **697 tests API globaux sur 55 fichiers**, **190 unités frontend**, le build et la recette finale **66/66 desktop/mobile en 5,2 minutes** passent. La revue des premières captures révèle un sélecteur comprimé sur mobile ; le formulaire est corrigé en colonne, le test renforcé et les captures finales inspectées. Dix compteurs SQL de fixtures sont à zéro après nettoyage. Ce signalement ne garantit pas qu'un opérateur l'a lu et ne remplace pas le suivi des autres changements de profil. Voir [ADR 052](adr/052-suivi-encadrement-et-remplacement.md).

### Encadrement des cours avant réservation — vérifié localement, 15 octobre 2026

La réservation relit maintenant le responsable du cours sous verrou partagé avant tout débit. Un moniteur suspendu, anonymisé ou de rôle incompatible retire le cours des propositions et bloque aussi le forçage administrateur. Les inscriptions existantes et leurs absences restent gérées normalement ; un remplacement explicite du responsable permet de réserver de nouveau. Les **78 tests ciblés sur trois fichiers passent** ; après un premier global 676/681 et une vérification du fichier concerné 26/26 sans changement, la relance passe **681 tests API sur 54 fichiers en 312,40 secondes**. Contrôles statiques ciblés réussis ; frontend et navigateur non réexécutés pour ce lot backend. L'alerte proactive du club pour les séances déjà programmées reste ouverte. Voir [ADR 051](adr/051-encadrement-cours-avant-reservation.md).

### Organisation des anciens événements et seeds — vérifié localement, 15 octobre 2026

L'inscription et l'attribution refusent maintenant un événement non organisé avant toute écriture financière, y compris avec le forçage administrateur. Le catalogue distingue attente d'organisation, inscriptions ouvertes et événement complet ; la famille peut actualiser ses disponibilités. Les annulations d'inscriptions existantes restent possibles. Les seeds ont des ressources et horaires explicites, des stages dans une fermeture connue et des factures liées aux inscriptions payantes. La suite complète passe **675 tests API/54 fichiers** après correction d'une fixture qui traversait minuit selon l'heure d'exécution ; **190 tests frontend** et le build passent. Premier navigateur global **64/64 en 6,0 minutes** ; après stabilisation des derniers horaires de fixtures, la recette finale passe **64/64 en 5,5 minutes**. Les **16 parcours historiques sur seed passent en 49,0 secondes**. Les dix tables contrôlées après chacune des trois recettes sont vides. Voir [ADR 050](adr/050-evenements-prets-et-demonstration.md).

### Ressources des stages — validations locales, 15 octobre 2026

Les nouveaux stages exigent un moniteur et un espace, contrôlés avec les cours et les autres événements sous un mutex commun. Le club confirme que ces deux ressources partagent les horaires quotidiens des chevaux, hors pauses et nuits. Le moniteur consulte ses événements et reçoit l'alerte de monture sur cet écran ; les historiques inconnus restent à compléter. La suite complète passe **657 tests API/53 fichiers**, après un premier passage où le fichier d'authentification ne chargeait pas un module pourtant présent (aucune dépendance réinstallée). Les **190 unités frontend**, le build et les contrôles ciblés passent. La recette globale passe **62/62 desktop/mobile en 5,3 minutes**, y compris les longs titres dans la notification et la fiche. Six contrôles SQL de fixtures retrouvent zéro ligne ; les deux contrôles de schéma confirment la colonne distincte retirée et les FK présentes. Voir [ADR 049](adr/049-ressources-des-stages.md).

### Remplacement après indisponibilité — validations locales, 15 octobre 2026

Le statut et l'intention de remplacement sont enregistrés atomiquement. Le worker réutilise les contrôles d'attribution, conserve les inscriptions et leurs débits, puis alerte le moniteur du cours si une monture manque. Les séances commencées gardent leur historique. La suite complète passe **641 tests API/52 fichiers**, puis **189 tests frontend/24 fichiers**. Build, ESLint ciblé, Prettier et diff check passent. Le navigateur ciblé passe **4/4 desktop/mobile en 26,5 secondes** ; la recette finale passe **60/60 en 4,7 minutes**, après un premier 58/60 dû à une connexion Redis partagée fermée entre fichiers de tests, désormais possédée par le nouveau fichier. Cinq contrôles SQL après recette retrouvent zéro fixture contrôlée. Les stages sans responsable structuré alertent l'administration : ce rattachement reste à compléter. Voir [ADR 048](adr/048-reattribution-apres-indisponibilite.md).

### Charge des chevaux par semaine civile — validations locales, 15 octobre 2026

Les décisions et indicateurs utilisent les affectations datées, ventilées du lundi au lundi à Marseille. Un stage est contrôlé semaine par semaine ; les semaines voisines et l'ancien cumul ne consomment plus le plafond. Le champ SQL historique reste intact sans lecture métier ni mise à jour. Les **625 tests API**, **189 tests frontend**, le build et ESLint ciblé passent, ainsi que le nouveau parcours cavalerie desktop/mobile (2/2 en 18,5 secondes). La recette complète passe **56/56 en 4,9 minutes** ; les quatre contrôles SQL de nettoyage après recette retrouvent zéro donnée de leurs fixtures. Voir [ADR 047](adr/047-charge-des-chevaux-par-semaine.md).

### Travail quotidien des chevaux en stage — 15 octobre 2026

Le club peut saisir des plages identiques chaque jour, avec pauses explicites et horaires de Marseille. Création, persistance, attribution/override, restitution et conflits de montures utilisent ces plages ; les nuits ne sont plus comptées lorsque les horaires sont renseignés. Un ancien séjour sans horaires n'obtient pas de nouvelle attribution implicite. Les **615 tests API**, **187 tests frontend**, le build et les contrôles ciblés passent, ainsi que le nouveau parcours desktop/mobile (2/2 en 23,7 secondes). La recette complète passe **54/54 desktop/mobile en 5,8 minutes**. Le compteur cumulatif n'est pas encore une charge par semaine civile. Voir [ADR 046](adr/046-plages-quotidiennes-des-stages.md).

### Récupération et suspension — état des validations au 15 octobre 2026

La recette finale après les plages quotidiennes passe **54/54 desktop/mobile en 5,8 minutes**, sans hausse des délais/reprises. Les suites complètes passent 615 tests API et 187 unités frontend, avec build réussi. L'erreur de lecture Vite observée auparavant ne se reproduit pas ; sa cause reste ouverte. Les paragraphes ci-dessous conservent les étapes et limites antérieures.

Les demandes de récupération relisent état et version sous verrou du compte ; suspension, invalidation des liens et révocation globale sont atomiques en SQL. La réactivation ne restaure pas d'anciens accès et les anciennes clés utilisateur Redis ne font plus autorité. La demande est bornée par IP et adresse normalisée, et le formulaire confirme le mot de passe puis retire le jeton de l'URL après succès. Les 86 tests ciblés, **605 tests API sur 49 fichiers**, **175 tests frontend** et le build passent. Le nouveau navigateur passe seul 2/2 et dans la dernière recette globale sur les deux formats. Celle-ci termine **51/52**, avec une erreur de lecture Vite de `index.html` dans le bénévolat mobile : aucune réussite globale n'est annoncée. Livraison durable, uniformité temporelle des réponses et stabilité de l'environnement restent ouvertes. Voir [ADR 045](adr/045-recuperation-et-suspension-serialisees.md).

### Adresse et opposition explicite — état du 14 octobre 2026

Le profil permet au particulier d'exprimer une opposition à la présence de son adresse sur les prochaines factures. Une absence de saisie ne vaut pas opposition ; les trois chemins d'émission refusent alors sans écriture partielle. Le document omet l'adresse lorsque l'opposition est exprimée, même si elle reste connue dans le profil. Les 171 tests frontend et 590 tests API passent après correction de deux oublis révélés par les premiers passages. Les derniers cas sans adresse et le navigateur restent à vérifier. Voir [ADR 044](adr/044-adresse-de-facturation-et-opposition.md).

Le ciblage final passe 46 tests API et le nouveau navigateur passe seul desktop/mobile. Après un passage global 45/46 et synchronisation de la réservation avec sa réponse HTTP réelle, le parcours historique passe seul 2/2 puis la recette globale passe **46/46 en 4,3 minutes**. Build, Prisma, ESLint et formatage réussissent ; la latence initiale reste non expliquée.

### Identité de facturation — état du 14 octobre 2026


Les nouvelles factures émises conservent les coordonnées du destinataire et du club pour PDF, CSV, détail et portabilité. Modification/suppression du profil ne les remplace plus ; les historiques inconnus sont signalés sans reconstitution. Objet valeur validé et protection SQL sont couverts par 168 tests frontend, 586 tests API et un dernier ciblage de dix tests incluant la portabilité. Complétude des adresses, concurrence des autres producteurs avec l'effacement et conservation juridique restent ouvertes. Voir [ADR 043](adr/043-identite-figee-des-factures.md).

La recette navigateur complète passe ensuite **44/44 en 5,1 minutes** ; build, ESLint ciblé et formatage passent. Ces preuves restent locales.

### Journal atomique des décisions documentaires — état du 14 octobre 2026


Décision et journal sont persistés ensemble pour les justificatifs médicaux/licences et téléversements admin. Les licences approuvées/refusées ont désormais une trace, et l'échec SQL du journal annule la modification. Les 582 tests API sur 48 fichiers passent ; le nouveau parcours admin passe seul desktop/mobile puis la recette globale passe 44/44. Les historiques non journalisés ne sont pas inventés et la reprise durable des fichiers reste ouverte. Voir [ADR 042](adr/042-decisions-documentaires-et-journal-atomique.md).

### Profils, effacement et coordonnées — état du 14 octobre 2026

Les écritures des profils de compte/cavaliers, documents et préférences sont sérialisées avec la suppression. Les fichiers de compensation sont retirés seulement s'ils ne sont plus référencés ; les comptes effacés sortent des files de justificatifs admin. Le texte de suppression expose la conservation de certaines données. Le navigateur a révélé un schéma non idempotent sur les coordonnées vides : null est désormais accepté sans supprimer les validations de format. Les 576 tests API sur 48 fichiers, 161 tests frontend sur 20 fichiers et 42 tests navigateur desktop/mobile passent ; build et contrôles ciblés réussis. Reprise durable des fichiers, logs admin atomiques et autres producteurs de données restent ouverts. Voir [ADR 040](adr/040-ecritures-de-profil-et-effacement.md) et [ADR 041](adr/041-coordonnees-de-profil-et-aller-retour-json.md).

### Calendrier des cours ponctuels — état du 14 octobre 2026

Création ponctuelle, déplacements et changements de statut appliquent désormais les saisons publiées/fermetures dans la transaction, sous verrou du calendrier. La reprise d'une saison tient compte aussi des cours ponctuels et brouillons non annulés. Les données historiques ne sont pas réécrites ; une correction de libellé seule reste possible. Les 549 tests API sur 47 fichiers et 152 tests frontend passent ; build et contrôles ciblés réussis. Le nouveau parcours calendrier passe seul desktop/mobile, puis la suite navigateur complète passe 40/40. Les profils après planification, charge des chevaux et audit historique restent ouverts. Voir [ADR 039](adr/039-calendrier-des-cours-ponctuels.md).

### Recette autonome de bénévolat et réservation — état du 14 octobre 2026

Les longs parcours de bénévolat et souscription/réservation sont répartis en cinq scénarios autonomes, avec préconditions par services réels et couverture conservée. Le changement de compte remplit puis vide le cache de la famille ; la restitution vérifie le cavalier effectivement débité. Le helper login contrôle la réponse HTTP avant l'écran. La suite finale passe **38/38 desktop/mobile en 8,6 minutes**, sans hausse des délais ni reprises ; ESLint et Prettier passent. Les trois timeouts du passage antérieur 29/32 ne se reproduisent pas dans les deux suites complètes de ce lot. La latence produit et la stabilité sous charge restent à étudier. Voir [ADR 038](adr/038-parcours-benevolat-et-reservation-autonomes.md).

### Dates civiles et déclarations de santé — état du 14 octobre 2026

Les dates impossibles/ambiguës et les échéances implicites sont refusées par les schémas partagés. La déclaration exige une naissance connue et prend les verrous compte/cavalier pour ne pas restaurer une donnée de santé après effacement. Les 73 tests API ciblés, puis la suite complète de 537 tests API sur 47 fichiers, passent après redémarrage Docker autorisé. Les 152 tests frontend, le build et ESLint ciblé réussissent. Le parcours navigateur de reprise de santé passe sur desktop/mobile, seul et dans la suite globale. Celle-ci passe 29/32, avec trois timeouts de bénévolat/souscription à résoudre. Voir [ADR 037](adr/037-dates-civiles-et-declaration-sante.md).

### Effacement des profils — état du 14 octobre 2026

Naissance/licence et métadonnées de sessions sont effacées, avec révocation globale dans la transaction. La création/PATCH refuse une naissance null et l'interface gère une date effacée explicitement. Après rétablissement Docker, le rollback SQL avec justificatif fictif et les rejets HTTP passent dans le ciblage de 73 tests ; la suite globale API passe 537 cas. Le parcours de naissance inconnue puis correction/déclaration passe sur desktop/mobile. La suppression complète de données personnelles reste ouverte, notamment historiques, textes libres, newsletter, fichiers et autres mutations concurrentes. Voir [ADR 036](adr/036-effacement-des-profils.md).

### Scénarios de contrats — état du 14 octobre 2026

Le long parcours dépassant trente secondes est réparti en trois scénarios aux préconditions autonomes, sans retirer d'assertions ou augmenter les délais. Le paiement/admin passe seul sur desktop et mobile. La suite complète passe **30 tests sur 30** en 2,9 minutes, sans reprises. Ce travail améliore le harnais ; il ne constitue pas une correction prouvée des latences du produit. Voir [ADR 035](adr/035-parcours-contrats-autonomes.md).

### Fidélité de la vitrine — état du 14 octobre 2026

Une liste d'événements vide ne produit plus de stages fictifs à prix/date fixes. Les états vide/chargement/erreur sont distincts et le réessai est conservé. Les heures, badges de date et bornes civiles des forfaits restent ceux du club, indépendamment du fuseau du visiteur. Les 122 tests frontend et les six scénarios de vitrine passent, dont UTC+14. La suite navigateur complète reste à 25/26, avec dépassement du délai global sur la consultation finale admin du long parcours desktop de souscription. Aucun délai ni nombre de reprises n'est augmenté. Voir [ADR 034](adr/034-vitrine-sans-evenements-fictifs.md).

### Arrêt du service — état du 14 octobre 2026

Le point d'entrée retire la readiness, arrête les purges périodiques, attend les requêtes/tâches engagées puis ferme Prisma et Redis. Les signaux répétés partagent le même arrêt et le délai de dix secondes ne peut pas être masqué par un succès tardif. La suite complète passe **528 tests API sur 47 fichiers**, dont le processus enfant réel. Le signal Docker Linux et le délai Compose ne sont pas exercés en production. Voir [ADR 033](adr/033-arret-et-retrait-readiness.md).

### Readiness — état du 14 octobre 2026

La readiness contrôle PostgreSQL et Redis, avec une réponse 503 en cas d'indisponibilité, des sondes bornées/partagées et une réponse publique minimale. Déploiement et Compose utilisent ce contrôle ; la liveness reste distincte. Les **515 tests API sur 44 fichiers** et **54 tests d'outillage** passent. Le proxy réel et le démarrage Compose restent non exécutés. Voir [ADR 032](adr/032-readiness-des-dependances.md).

### Révision de livraison — état vérifié du 14 octobre 2026

Le workflow transmet le SHA du pipeline au lieu d'un `git pull` de branche. La préparation verrouille le checkout et refuse les modifications locales ; le script final contrôle la révision avant toute reconstruction. Les **53 tests d'outillage passent**, avec les outils externes simulés. Aucun déploiement distant n'est effectué. Images immuables, readiness, rollback et restauration restent à vérifier. Voir [ADR 031](adr/031-deploiement-revision-testee.md).

### Contrôle d'audit CI — état vérifié du 14 octobre 2026

Un audit npm indisponible/invalide et une exception expirée ne produisent plus un succès. Le graphe et les compteurs sont contrôlés avant la décision. Les **39 tests d'outillage locaux** passent et sont intégrés au job CI. L'audit réseau réel et l'exécution distante restent non observés ; les exceptions existantes ne sont pas prolongées ni réévaluées. Voir [ADR 030](adr/030-audit-ci-bloquant.md).

### Séries hors fermetures — état du 14 octobre 2026

La génération hebdomadaire utilise une saison publiée, refuse un premier cours fermé et exclut les occurrences pendant les fermetures. Le bilan est affiché dans le formulaire. La reprise du calendrier et les déplacements/publications d'occurrences sont protégés. La suite complète passe **503 tests API**, **118 tests frontend** et **20 tests navigateur desktop/mobile**. Les séries historiques restent à contrôler, et les cours ponctuels ne sont pas encore contraints au calendrier lors de leur création. Voir [ADR 029](adr/029-series-hors-fermetures.md).

### Délais HTTP et reprise de session — état vérifié du 14 octobre 2026

Les appels du navigateur et la lecture de leurs réponses ont un délai borné. Une mutation interrompue prévient qu'elle peut avoir été enregistrée ; les erreurs de transport n'entraînent aucun rejeu automatique. Les pannes temporaires de refresh ne sont plus assimilées à une expiration de session. Au démarrage, un bouton permet de réessayer avec le cookie existant.

Les **118 tests frontend** passent. Le nouveau parcours de reprise après un HTTP 503 injecté passe sur desktop et mobile. La cause de la latence intermittente du calendrier reste ouverte : sa trace montre une création 201 après environ 4,56 secondes, sans preuve d'un refus de validation. Voir [ADR 028](adr/028-delais-http-et-reprise-session.md). Ces vérifications ne démontrent pas une application intégralement fonctionnelle ni une conformité CDA complète.

La suite navigateur complète passe **20 tests sur 20** le 14 octobre, dix parcours sur desktop et mobile, en trois minutes. Le helper attend maintenant la réponse 204 et l'écran Connexion avant de changer de compte ; la première suite avait six échecs liés à cette navigation prématurée. Les délais et reprises restent inchangés. Build, formatage et vérifications des fichiers du lot passent. La base et les migrations utilisées restent exclusivement celles de l'environnement de test.

### Séries à heure locale — état vérifié du 13 octobre 2026

La génération hebdomadaire conserve désormais le jour et l'heure de Marseille aux changements d'heure, la durée réelle et les millisecondes. Les heures civiles inexistantes ou doubles sont refusées sans création partielle, avec une erreur actionnable. Une limite annuelle empêche une expansion sans borne, dans le schéma partagé et le service. Les conflits sont contrôlés sur les instants effectivement générés.

La suite complète passe **494 tests API sur 42 fichiers**, les **100 tests frontend** passent et le build réussit. Les séries historiques ne sont pas réécrites. Le filtrage des vacances et fermetures pendant la génération reste à réaliser, de même que la charge réellement hebdomadaire. Voir [ADR 027](adr/027-recurrence-heure-du-club.md).

Le nouveau parcours de série réussit sur desktop et mobile avec le fuseau Europe/Paris explicitement fixé. La suite complète donne **17/18** : une mutation d'enregistrement de calendrier reste en attente au-delà de cinq secondes dans le parcours de souscription desktop. Les captures ne démontrent pas sa cause. La stabilité globale reste ouverte ; aucun délai ni nombre de reprises n'est augmenté.

### Ressources du planning — état vérifié du 13 octobre 2026

La vérification du moniteur et de l'espace ainsi que l'écriture du cours et de sa série sont désormais dans une transaction protégée par un verrou commun aux mutations du planning. La publication d'un brouillon contrôle ces ressources ; une série conflictuelle ne laisse pas d'occurrence partielle. Les capacités renseignées sont respectées et une modification d'espace ne peut rendre un cours actif à venir incompatible. Les références historiques empêchent une suppression d'espace avec une réponse explicite.

La suite complète passe **485 tests API sur 42 fichiers**. Le nouveau parcours admin passe sur Chrome desktop et mobile : refus, conservation de la saisie et création du créneau contigu. Le modèle des stages ne comporte pas de moniteur/espace structuré ; leur disponibilité entre modules reste à cadrer. Les changements de profil après programmation et la charge réellement hebdomadaire restent ouverts. Voir [ADR 026](adr/026-ressources-du-planning.md).

La suite navigateur complète passe **16 scénarios sur 16**, huit parcours exécutés sur desktop et mobile 375 px, sans modification des délais ou reprises automatiques. Ce résultat inclut le retrait et le retour de la réservation après inscription/annulation d'un stage. Les chargements intermittents observés auparavant restent un risque à investiguer, sans reproduction dans ce passage.

### Disponibilité cours/stages — état vérifié du 13 octobre 2026

Les cavaliers et chevaux disposent désormais d'un contrôle commun entre cours et stages. Les réservations concurrentes verrouillent le cavalier ; les affectations concurrentes utilisent un mutex transactionnel commun à la cavalerie. Les propositions de cours et leur cache excluent les stages actifs. Les doubles affectations historiques sont signalées sans suppression automatique. La durée projetée protège le maximum du compteur existant.

La suite API passe **469 tests sur 41 fichiers**, les **99 tests frontend** passent et le build réussit. Les créneaux contigus restent autorisés. Aucun schéma ni migration supplémentaire n'est ajouté. Le vrai calcul hebdomadaire, les heures des stages sur plusieurs jours, les contraintes moniteur/espace et les changements de profil restent ouverts. Voir [ADR 025](adr/025-conflits-cours-stages.md).

Document de suivi commencé le 12 octobre 2026. Il distingue les décisions métier, les corrections vérifiées et les travaux restant à réaliser. Il ne constitue ni une certification de sécurité ni une validation par un jury CDA.

## Périmètre autorisé

Les modifications et les tests locaux isolés ont été autorisés après l'audit initial en lecture seule. Aucun déploiement, changement de données de production ou appel de paiement réel n'est prévu. Les modifications locales antérieures sont conservées.

## Règles métier confirmées

- L'engagement annuel porte sur l'année, indépendamment du mode de paiement.
- L'engagement trimestriel porte sur un trimestre scolaire ; les trois trimestres suivent ceux des collèges et lycées.
- Le paiement du forfait annuel peut être échelonné en dix ou trois fois. Il ne faut pas assimiler cet échéancier à un abonnement mensuel renouvelant les droits chaque mois.
- La saison va de septembre à juin, hors vacances scolaires.
- Une séance rendue doit être rattrapée pendant la même saison.
- Toute absence signalée avant le début du cours doit rendre la séance et libérer la place et le cheval, une seule fois.
- Pour un stage annulé avant son début : annuler la facture impayée ; conserver un paiement reçu et traiter le remboursement manuellement.
- Pour un stage sur plusieurs jours, le club renseigne les mêmes horaires de travail chaque jour (confirmation du 15 octobre 2026). Des plages distinctes excluent pauses et nuits du travail des chevaux ; les anciens séjours sans horaires doivent être complétés avant nouvelle attribution (ADR 046). La charge est ventilée par semaine civile pour les plafonds et indicateurs (ADR 047).
- Lorsqu'un cheval devient indisponible ou passe au repos, l'application essaie de choisir une autre monture disponible et prévient le moniteur responsable si elle n'en trouve pas (confirmation du 15 octobre 2026, ADR 048/049). Le repli administration concerne les responsables manquants ou inactifs. Pour un stage, moniteur, espace et chevaux partagent les mêmes plages quotidiennes (précision du club du 15 octobre 2026).
- La formule et ses droits aux séances concernent chaque cavalier inscrit. Une famille peut inscrire plusieurs enfants avec des formules individuelles, regroupées sur une facture familiale ; des réductions peuvent s'appliquer.
- Le club utilise pour l'instant la zone scolaire B (académie d'Aix-Marseille), confirmée par le [calendrier officiel 2026–2027](https://www.service-public.gouv.fr/particuliers/actualites/A18563). Ce choix doit rester configurable. Le lien PDF initialement trouvé dans les résultats de recherche renvoyait une erreur 404 à l'ouverture ; la source textuelle officielle a été vérifiée à sa place.

Les dates exactes, la zone scolaire, les jours fériés et fermetures particulières sont configurables. Aucun tarif ni nombre de séances réel ne doit être inventé. Les droits de réservation sont désormais portés par le contrat du cavalier, avec facturation groupée. Les anciennes opérations mensuelles sont retirées (ADR 017) ; les seeds généraux restent à remplacer. La reprise des inscriptions existantes distingue les nouveaux débits identifiés des anciens exemples dont aucun débit individuel ne peut être déduit.

Confirmation complémentaire : les inscriptions existantes sont exclusivement des données de démonstration. La migration de réservation ne leur invente pas un débit. Les nouvelles réservations conservent explicitement cette information.

## Corrections et preuves disponibles

| Sujet | État | Preuve locale |
|---|---|---|
| Valeurs par défaut injectées par les PATCH cours et événements | Corrigé ; validation de l'état fusionné des cours et événements | Tests de schémas frontend, `bookingLifecycle.test.js` et `phase5.test.js` |
| Cache privé après changement de compte | Corrigé au niveau unitaire ; parcours famille validé dans le navigateur | `apps/web/src/stores/sessionIsolation.test.js` et `playwright/isolated/booking-session.spec.js` |
| Réponses HTTP tardives après changement de session | Corrigé au niveau unitaire | Cas JSON, fichiers, upload, ancien 401 et refresh tardif dans `apiClient.test.js` |
| Tests frontend dans la CI | Étape ajoutée ; exécution distante non vérifiée | `.github/workflows/ci.yml` |
| Environnement API jetable | Opérationnel | PostgreSQL et Redis locaux dédiés, stockage temporaire, intégrations de paiement et d'e-mail désactivées |
| Absence annoncée avant le cours | Corrigé sur le contrat individuel, avec limites saisonnières | Restitution unique du débit, libération de la place et du cheval ; `bookingLifecycle.test.js`, [ADR 015](adr/015-debits-individuels-et-limites-scolaires.md) |
| Capacité et doublons concurrents | Corrigé pour les réservations de cours | Verrou PostgreSQL et contrôle dans la transaction ; une seule réussite pour la dernière place |
| Annulation de cours et de série | Corrigé pour les séances futures | Restitution idempotente, série depuis un enfant, PATCH d'annulation dirigé vers le service métier |
| Droits aux séances dans l'interface | Soldes individuels et actualisation après réservation et absence | Relecture de `rider-contracts` ; accueil, compte et facturation ; parcours navigateur 32 → 31 → 32 |
| Échec de connexion | Feedback corrigé | Le 401 d'une connexion publique conserve la saisie et l'erreur ; test HTTP et parcours navigateur |
| Collisions de numéros et stage silencieusement non facturé | Corrigé sur PostgreSQL isolé | Quatre tests dans `apps/api/src/tests/billingConcurrency.test.js`, dont trois échouaient avant correction ; [ADR 012](adr/012-numerotation-factures-concurrentes.md) |
| PATCH réactivant une formule ou réduction inactive | Corrigé dans les schémas partagés | Neuf tests dans `apps/web/src/lib/patchSchemas.test.js`, dont trois échecs supplémentaires reproduits avant correction |
| Calendrier et offres saisonnières par cavalier | Configuration, contrats, réservations et paiement par échéance raccordés localement | `seasons.test.js`, `contracts.test.js`, `bookingLifecycle.test.js`, `payment.test.js`, parcours desktop/mobile ; ADR 013 à 016 |

Vérifications réellement exécutées : 86 tests frontend réussis, build frontend réussi, puis 19 tests API de `core.test.js` réussis sur la base isolée. Ces résultats portent sur cet état de travail ; ils ne prouvent pas la réussite des modifications ultérieures. Le build signale un chunk principal supérieur à 500 ko, sans mesure utilisateur permettant encore d'en déduire un problème de réactivité.

## Ordre de remédiation restant

### Vérifications complémentaires

La première suite API complète a exécuté 276 tests : 273 réussites et trois échecs liés à des dates fixes devenues passées dans des fixtures de séances futures. Après correction, les suites `phase4.test.js` et `phase5.test.js` passent (33 tests). Les autres fixtures datées restent à rendre durables lorsque leur comportement dépend du temps.

Deux nouveaux tests ont reproduit l'utilisation d'anciens access tokens après rotation puis révocation : réponse 200 au lieu de 401. La sélection des jetons à révoquer inclut désormais les refresh tokens récemment créés même s'ils ont déjà été consommés. Les 38 tests d'authentification passent après correction, y compris la possibilité de se reconnecter après révocation des anciennes sessions. La concurrence entre émission et révocation demeure à examiner séparément. ESLint et le contrôle de formatage passent sur ces changements.

Vérification ultérieure après le cycle de réservation : **292 tests API réussis** sur les 33 fichiers de test, **87 tests frontend réussis** sur 16 fichiers, et **quatre parcours navigateur réussis**, sur desktop et viewport mobile 375 × 812. La migration additive de réservation a été appliquée à la base de test uniquement. Les scénarios navigateur vérifient également l'erreur de mot de passe, la conservation de l'adresse saisie et l'absence de débordement horizontal du planning. Cette preuve ne couvre pas encore tous les écrans ni toutes les dimensions mobiles. Le build frontend a également réussi après la dernière correction HTTP. L'authentification a été revérifiée (38 tests réussis) avec les variables imposées par l'environnement partagé de test. Le planning mobile capturé a été inspecté visuellement ; les autres écrans restent à vérifier.

Voir [ADR 011](adr/011-reservation-restitution-seances.md) pour les invariants et les limites de ce changement. Les parcours isolés sont ajoutés à la CI ; aucune exécution distante de cette nouvelle étape n'est encore observée.

Après les correctifs de numérotation et de PATCH de facturation : **296 tests API réussis sur 34 fichiers** et **90 tests frontend réussis sur 16 fichiers**, le 12 octobre 2026. Les quatre parcours navigateur précédemment validés n'ont pas été réexécutés pour ces changements de service et de schéma. Le modèle de contrats par cavalier et l'expiration saisonnière des droits restent à implémenter ; les tests historiques de souscription mensuelle décrivent encore le comportement existant et ne valident pas les règles métier corrigées.

Après ajout de la configuration des saisons : **316 tests API réussis sur 35 fichiers**, **90 tests frontend réussis sur 16 fichiers**, build réussi et **six scénarios navigateur réussis** (trois parcours sur desktop et mobile). Le nouveau parcours vérifie la saisie, le blocage de publication des changements non enregistrés et la consultation après rechargement. Les calendriers publiés sont figés et les brouillons ne sont pas publics. La migration a été appliquée à la base isolée uniquement. Cette configuration prépare les contrats individuels ; elle ne remplace pas encore les quotas familiaux ni la facturation mensuelle historique.

Le **13 octobre 2026**, la suite API complète passe avec **323 tests sur 35 fichiers**, la suite frontend avec **96 tests sur 17 fichiers**, et les **six scénarios navigateur** passent. Les dates de paiement en trois ou dix fois sont désormais configurées explicitement, avec validation des dates, de leur nombre et de leur ordre. Le parcours navigateur couvre leur sauvegarde ainsi que la reprise en brouillon, la correction et la republication du calendrier. Le build frontend réussit ; ESLint ciblé et Prettier passent. Les migrations ont été appliquées uniquement à la base locale isolée. Les paiements échelonnés d'une facture de forfait, les contrats individuels et le remplacement du quota familial restent à réaliser : ces résultats ne prouvent pas encore ce raccordement.

Après ajout des contrats individuels, le **13 octobre 2026** : **343 tests API réussis sur 36 fichiers**, **96 tests frontend réussis sur 17 fichiers**, **six scénarios navigateur réussis**, build réussi, ESLint ciblé et Prettier réussis. Les vingt nouveaux tests portent sur les engagements, les devis, les réductions, les instantanés, les échéances et leurs frontières de confiance. Le parcours navigateur couvre désormais la publication, la souscription de deux enfants avec paiements différents, une facture familiale unique, la persistance des droits après rechargement et leur consultation par le secrétariat. Le formulaire à 375 px est vérifié sans débordement horizontal et sa capture a été inspectée. La migration `20261013102000_rider_contracts` a été appliquée seulement à la base isolée. Le bundle principal minifié est de 530,35 kB (159,70 kB gzip) ; l'avertissement Vite au-dessus de 500 kB reste ouvert.

Cette preuve ne termine pas le parcours saisonnier : les réservations utilisent encore le quota historique de la famille et ne débitent pas les nouveaux contrats. Le paiement intégral synchronise les échéances, mais leur paiement individuel n'est pas encore disponible. L'ancien moteur de génération mensuelle et ses routes restent à retirer lors du raccordement. Aucun état « prêt pour la production » n'est déduit de ces tests.

Après raccordement des réservations, le **13 octobre 2026** : **353 tests API sur 36 fichiers**, **96 tests frontend sur 17 fichiers**, **six scénarios navigateur**, build, ESLint ciblé, Prettier et vérification des espaces Git réussis. Les 24 tests de réservation couvrent désormais les droits individuels, les limites scolaires et les restitutions. Le navigateur vérifie une nouvelle souscription puis 32 → 31 → 32 sur son contrat. Le débordement mobile de l'annuaire admin a été corrigé et vérifié à 375 px. Le bundle principal est de 530,40 kB minifié (159,74 kB gzip) ; l'avertissement de taille reste ouvert. Le premier lancement E2E a échoué dans la préparation Prisma sans diagnostic précis ; le lancement suivant a démarré normalement, a révélé le défaut mobile, puis les six scénarios ont passé après correction. Aucun serveur ni base de production n'a été utilisé.

Après raccordement des paiements par échéance, le **13 octobre 2026** : **373 tests API sur 36 fichiers**, **96 tests frontend sur 17 fichiers**, **six scénarios navigateur**, build, ESLint ciblé, Prettier et `git diff --check` réussis. Les suites API et navigateur ont été exécutées successivement. Les fichiers de paiement et contrats passent séparément avec 67 tests. Le navigateur vérifie deux règlements partiels, huit échéances encore dues et les droits inchangés à 32 séances, sur desktop et mobile. Les contrôles Stripe utilisent des réponses simulées, sans appel financier externe. La migration `20261013140000_installment_checkout` a été appliquée uniquement à la base isolée. Le bundle principal est de 530,43 kB minifié (159,74 kB gzip), avec le même avertissement Vite. Voir [ADR 016](adr/016-paiements-par-echeance.md) pour les garanties, le compromis du verrou pendant l'appel distant et les limites de reprise après panne.

La génération mensuelle historique, les seeds et la vitrine tarifaire restent à aligner. Les prélèvements automatiques, la réconciliation Stripe durable, les remboursements et la livraison réelle des notifications ne sont pas validés par ces tests. L'objectif global de fiabilisation et les preuves CDA restent en cours.

1. Réservations : invariants de modification des cours et chevauchements entre cours d'un cavalier raccordés (ADR 018). Restent les conflits avec les événements, les changements de profil après inscription et la gestion complète des transitions de statut. Les débits individuels, limites saisonnières, vacances, absences et capacités concurrentes sont couverts.
2. Autorisations et sessions : concurrence entre émission et révocation, consommation atomique des réinitialisations de mot de passe, anonymisation des données résiduelles.
3. Intégrité : conflits de chevaux entre cours et stages, charge calculée par semaine, annulations de cours et de séries, contrôles des modifications partielles.
4. Contrats saisonniers : retirer la logique mensuelle historique et remplacer les seeds généraux. Les réservations et paiements par échéance utilisent les contrats individuels, les vacances et la fin de saison ; contrats, devis et facture groupée avec réduction configurée et répartition exacte des échéances sont implémentés. Les bornes exactes des trois trimestres sont propres au club, sans les déduire arbitrairement des vacances scolaires nationales.
5. Facturation et paiement : numérotation, sérialisation Checkout et contrôle des données Stripe vérifiés localement ; restent les instantanés des factures, la concurrence entre règlement et relance, la reprise durable des notifications, la réconciliation après panne et la validation Stripe distante.
6. Parcours et accessibilité : suivi des remboursements manuels des stages, erreurs réseau des autres modules, navigation mobile au clavier, contrastes.
7. Exploitation et preuves : contrôles de dépendances fiables, déploiement de la révision testée, readiness des services, restauration incluant les médias, documentation conforme au code.

### Retrait du modèle mensuel — état vérifié du 13 octobre 2026

Les anciennes opérations mensuelles répondent 410 sans modifier les droits ou créer de factures. Les formules n'exposent plus les anciens prix ; le catalogue affiche les offres saisonnières par cavalier. La facture ponctuelle exige des prestations explicites. Les encaissements du tableau de bord comptent les échéances réglées sans compter deux fois le forfait.

Sur l'état final : **382 tests API sur 36 fichiers**, **95 tests frontend sur 17 fichiers**, **huit scénarios navigateur** sur desktop et mobile, build et contrôles ciblés de code réussis. La diminution d'un test frontend correspond au retrait du formatage mensuel obsolète. L'émission gratuite, la double émission et la concurrence paiement/relance sont couvertes. Le formulaire de facture et les débordements mobiles détectés pendant les tests sont corrigés. Voir [ADR 017](adr/017-retrait-du-modele-mensuel.md) et le cahier de tests pour les preuves et limites.

La migration a été appliquée uniquement à la base isolée. Les seeds généraux, les snapshots comptables et la reprise durable des opérations financières restent ouverts, ainsi que les autres chantiers du contre-audit et la consolidation des preuves CDA. Ces résultats locaux ne démontrent pas une conformité complète ni une aptitude à la production.

### Cohérence du planning — état vérifié du 13 octobre 2026

Les PATCH de cours valident désormais les dates et niveaux après fusion avec l'état verrouillé. Capacité, inscriptions actives, brouillon et contrats débités sont contrôlés. Les chevauchements entre cours d'un même cavalier sont refusés, y compris en concurrence et en mode forcé. La réservation relit son dossier sous verrou ; les propositions excluent les conflits. Un déplacement compatible préserve les soldes et notifie chaque famille une fois.

L'état final passe **399 tests API sur 36 fichiers**, **95 tests frontend sur 17 fichiers**, **huit scénarios navigateur desktop/mobile**, build et contrôles ciblés de code. Les 17 nouveaux cas sont des tests API ; l'interface de modification de cours n'est pas encore présente. Les déplacements avec chevaux exigent actuellement une annulation puis recréation. Voir [ADR 018](adr/018-coherence-des-cours-et-creneaux-individuels.md) et le cahier de tests pour le périmètre exact et les limites.

### Récupération de compte — état vérifié du 13 octobre 2026

Le reset consomme le lien une fois sous verrou utilisateur, change le hash, invalide les autres liens et révoque les sessions dans une transaction unique. La version de session persistée invalide durablement les JWT antérieurs. Connexion et rotation relisent le compte sous le même verrou ; une connexion validant un ancien hash ne peut pas émettre une nouvelle session après son changement. La levée de suspension permet une nouvelle connexion sans réactiver les anciennes.

La suite finale passe **412 tests API sur 36 fichiers**, **95 tests frontend sur 17 fichiers**, **huit scénarios navigateur desktop/mobile**, avec ESLint ciblé, Prettier ciblé et `git diff --check`. Le navigateur vérifie aussi l'absence de résultat de requête indéfini, après un signal console non reproduit et consigné dans le cahier de tests. La migration a été appliquée uniquement à PostgreSQL isolé. Voir [ADR 019](adr/019-reinitialisation-atomique-et-revocation-durable.md), les séquences UML actualisées et les limites du cahier de tests. La révocation globale durable ne prouve pas la durabilité d'une blacklist Redis ciblée ni la livraison d'un e-mail de récupération.

### Bénévolat — état API vérifié du 13 octobre 2026

Le verrou de mission garantit la dernière place et la cohérence des modifications avec les inscriptions. La lecture indique le statut du compte courant sans exposer les autres bénévoles. La désinscription personnelle libère une place avant le début. Les erreurs réseau et de suppression disposent d'un retour explicite dans l'interface.

La suite API passe **425 tests sur 37 fichiers** et le frontend **99 tests sur 17 fichiers**. Les 13 nouveaux cas API couvrent concurrence, dates, suppression, isolement et désinscription. Quatre cas frontend vérifient qu'un JSON illisible ou interrompu ne devient plus un faux succès. Voir [ADR 020](adr/020-capacite-et-parcours-benevolat.md) et le cahier de tests pour les résultats navigateur et leurs limites. Annulation de mission, notifications de déplacement et pagination restent ouvertes.

Les **dix scénarios navigateur desktop/mobile** passent après correction du parcours bénévolat et de l'isolation des limiteurs du harnais. Le build réussit avec un avertissement de taille du bundle principal. Les seeds disposent maintenant de garde-fous contre une suppression implicite sur une base ordinaire ; aucun seed n'a été exécuté et leur contenu saisonnier reste à reprendre.

### Données de démonstration — état vérifié du 13 octobre 2026

Les deux seeds créent désormais une saison zone B, des contrats par cavalier, des factures familiales à trois ou dix échéances et des réservations avec débit traçable. Les cours évitent les vacances ; les dossiers incomplets ne reçoivent pas d'inscription artificielle. Les tarifs sont fictifs, sans conversion des anciens prix mensuels. La suite complète a passé **441 tests API sur 39 fichiers**, puis les **16 tests ciblés** ont passé après stabilisation de l'horloge de fixture. Voir [ADR 021](adr/021-jeux-de-demonstration-saisonniers.md). Les anciens E2E généraux et la configuration de démonstration navigable restent à adapter ; aucune validation distante ou conformité CDA globale n'en est déduite.

### Stages — état API vérifié du 13 octobre 2026

La règle confirmée annule une facture impayée et conserve un paiement reçu pour remboursement manuel. Inscription et facture sont atomiques ; annulation, modifications et attribution de chevaux partagent le verrou de l'événement. Les inscriptions personnelles restent visibles après rechargement, le tarif est affiché et vérifié au moment de confirmer. L'administration conserve les inscriptions annulées et signale les remboursements à traiter. Un encaissement Stripe tardif reste enregistré sans réactiver l'inscription.

La suite complète a passé **450 tests API sur 39 fichiers**, puis les **29 tests du module relationnel** ont passé après la normalisation finale des textes facultatifs vides. Les **99 tests frontend** passent. Le registre des remboursements réalisés, les recettes nettes, la réinscription après régularisation, l'outbox et les conflits entre cours et stages restent ouverts. Voir [ADR 023](adr/023-cycle-de-vie-des-stages.md).

Les **12 parcours navigateur desktop/mobile** passent après correction du rôle accessible dans le test de stage. Le nouveau parcours couvre les deux règles d'annulation et la visibilité du remboursement manuel chez l'admin. Des timeouts mobiles et une indisponibilité ponctuelle de PostgreSQL isolé ont été observés lors de passages précédents ; ils ne se sont pas reproduits à la dernière exécution, leur cause reste indéterminée et ils sont décrits dans le cahier de tests.

### Remboursements manuels — état API vérifié du 13 octobre 2026

Le registre d'un remboursement intégral réalisé est désormais implémenté : date réelle, référence, montant imposé par le serveur et auteur administrateur. Les requêtes identiques sont idempotentes, les contradictions refusées, et la réinscription devient possible avec une nouvelle facture après régularisation. Le paiement original est conservé. Le dashboard distingue reçus, remboursés et net selon le mois Europe/Paris ; un remboursement de paiement antérieur peut produire un net négatif.

La migration a été appliquée uniquement à PostgreSQL jetable. La suite complète passe **459 tests API sur 40 fichiers**, avec **99 tests frontend** réussis et un build réussi. CSV et détails/PDF de facture portent le remboursement ; le PDF n'a fait l'objet que d'un test de génération, sans inspection visuelle dédiée. L'export conserve son filtre par date d'émission : un journal exportable par date de mouvement reste nécessaire. Les avoirs comptables, remboursements partiels et rectifications restent à traiter selon les besoins métier. Voir [ADR 024](adr/024-registre-des-remboursements-manuels.md).

Les **12 parcours navigateur desktop/mobile** passent avec le scénario étendu de consignation et réinscription. Le registre, le net mensuel et la réinscription signalés comme ouverts dans l'état antérieur sont traités par ce lot. L'outbox, les conflits entre modules, le journal financier exportable et les instantanés de facturation restent distincts.

## Correspondance CDA à consolider

Les anciens parcours navigateur ont maintenant été adaptés au harnais jetable et passent avec **16 scénarios Chrome desktop**, en complément des **10 régressions desktop/mobile** également réussies. Réservation et stage vérifient une création API ; le paiement suit le numéro de facture lu à l'écran. Les fixtures seedées sont nettoyées et leur absence contrôlée en lecture SQL. La CI utilise les mêmes cibles dédiées dans sa configuration, mais aucun workflow GitHub distant n'a été exécuté. Voir [ADR 022](adr/022-parcours-historiques-sur-stack-isolee.md).

Référence officielle identifiée : [RNCP37873 — Concepteur développeur d'applications](https://www.francecompetences.fr/recherche/RNCP/37873/). La période d'enregistrement annoncée est du 18 décembre 2023 au 18 décembre 2028. Le référentiel et les modalités d'évaluation doivent être relus lors de la consolidation du dossier.

Le [RE officiel, millésime 04](https://www.francecompetences.fr/wp-json/api/v1/activity/export/24449/472502) a été consulté le 13 octobre 2026, section du titre complet, pages internes 4–12. Les durées et volumes du dossier indiqués dans `soutenance-plan.md` sont confirmés. Son plan entreprise est désormais présenté comme un choix enrichi, distinct du plan prévu pour un projet de formation. Le critère POO métier demeure à démontrer ; les tests locaux seuls ne prouvent pas l'exécution distante de la CI ni la maîtrise personnelle du candidat.

Les preuves doivent couvrir : environnement de travail, interfaces, composants métier, gestion de projet, besoins et maquettes, architecture, base relationnelle, accès aux données SQL et NoSQL, tests, documentation du déploiement et contribution DevOps. La présence d'un écran ou d'un diagramme ne suffit pas à démontrer une compétence.

Restent notamment à vérifier sur pièces : l’architecture et la configuration de l’hébergement cible, la traçabilité de la dernière recette et les pièces personnelles du dossier CDA. Les comptes rendus historiques conservent le périmètre et la date de leur propre validation.

## Exécution isolée des tests API

Depuis la racine : `npm run test:isolated:api`, éventuellement suivi de `-- src/tests/core.test.js`.

Le script utilise exclusivement PostgreSQL sur `127.0.0.1:55432` et Redis sur `127.0.0.1:56379`, dans le projet Compose `equime-cda-tests`. Il régénère le client Prisma local et applique les migrations uniquement à la base de test. Les services restent disponibles pour les itérations ; arrêter ce projet supprime les données temporaires en mémoire. Ne pas substituer une URL de production aux URL de test.

## Tests navigateur isolés

`npm run test:isolated:e2e` utilise les mêmes dépendances de test et, depuis le 28 octobre 2026, attribue des ports libres sur `127.0.0.1` à l'API et à Vite. Les anciennes valeurs fixes 55300/55173 pouvaient être refusées par Windows. Les URL sont propagées aux serveurs et aux deux configurations Playwright ; un port repris entre la sélection et le démarrage provoque un échec, sans réutilisation silencieuse. Les fixtures utilisent des identités artificielles et sont supprimées après le scénario. Les processus HTTP et navigateur lancés pour ce test sont arrêtés à la fin ; le rapport autonome JSON se trouve dans `test-results/isolated/report.json`.

Chrome installé est utilisé sur Windows lorsqu'il est disponible ; ailleurs, le navigateur Chromium Playwright doit être installé. Aucun navigateur ni dépendance n'a été installé pendant la validation locale. Les captures et traces se trouvent dans `test-results/isolated`. Les suites API et navigateur utilisent la même base dédiée et doivent être exécutées successivement, afin d'éviter qu'un nettoyage API efface une fixture navigateur.
