# ADR 043 — Identité figée des factures

## Contexte

PDF, CSV et détail de facture utilisaient les coordonnées actuelles de la famille. Modifier ou supprimer le profil changeait donc le destinataire d'une facture déjà émise. Les coordonnées du club dans le PDF dépendaient aussi de la configuration actuelle.

## Décision

Une identité versionnée est capturée au même instant que l'émission, dans la transaction de création ou d'envoi : factures ponctuelles, contrats saisonniers et stages payants. Les seeds de démonstration suivent cette règle. Le champ nullable `Invoice.billingIdentity` contient les seules coordonnées imprimées du destinataire et du club ; naissance et données privées étrangères à la facture sont exclues.

`InvoiceIdentity`, dans `packages/shared/src/invoiceIdentity.js`, est un objet valeur métier : constructeur validant le schéma, fabrique `capture`, état privé et copies défensives à la sérialisation. PDF, CSV et dialogue utilisent un résolveur commun. Cette classe apporte une preuve concrète d'encapsulation métier ; elle ne démontre pas à elle seule toutes les compétences CDA ni la maîtrise du candidat.

La migration `20261014170000_invoice_identity` ajoute le JSONB et un trigger refusant le remplacement de l'identité d'une facture émise ou déjà figée, ainsi que la modification d'une date d'émission existante. Elle n'est appliquée qu'à la base de test isolée. Aucun historique réel n'est reconstruit à partir des profils actuels.

Un brouillon sans instantané reste une prévisualisation du profil courant. Une facture émise sans instantané, ou avec un instantané invalide, affiche une identité historique inconnue et un avertissement. L'export de portabilité inclut l'instantané. La suppression de compte conserve ces coordonnées comptables : le résultat n'est donc pas anonyme.

## Vérification

Les 76 tests API ciblés sur cinq fichiers passent, puis la suite globale passe **586 tests sur 48 fichiers en 225,38 secondes**. Les 25 migrations concernent uniquement PostgreSQL isolé. Les sept nouveaux tests de l'objet valeur contribuent aux **168 tests frontend sur 21 fichiers** réussis. Les cas SQL/HTTP couvrent modification du profil et de l'émetteur, effacement, interdiction de remplacement et historique inconnu. Après ajout explicite de la portabilité, les **10 tests d'invoiceCompliance** repassent en **17,04 secondes**. PDF : génération exercée, sans inspection visuelle ni extraction des coordonnées du fichier rendu.

Le parcours de profil/facture/suppression renforcé passe seul **2/2 desktop/mobile en 1,2 minute**. Il vérifie les coordonnées initiales dans le dialogue après changement de profil et la conservation SQL après effacement. Le build final passe en 5,35 secondes (bundle principal 533,58 kB, gzip 160,78 kB ; avertissement existant). ESLint ciblé, formatage JS/Markdown et `git diff --check` passent. Un contrôle de formatage utilise d'abord un chemin de test CSV erroné ; le contrôle du chemin réel réussit, sans modification du test.

La recette globale passe ensuite **44/44 desktop/mobile en 5,1 minutes**, sans hausse des délais ni reprises. Elle démarre après la sortie du ciblage API, sur la même base isolée. Ces preuves restent locales et ne constituent pas une certification de production ou du CDA complet.

## Limites

La lacune de complétude d'adresse décrite ci-dessous est traitée ensuite par [ADR 044](044-adresse-de-facturation-et-opposition.md), avec contrôle serveur et opposition explicite du particulier. Les autres limites restent ouvertes.

Une adresse absente reste capturée comme telle : le contrôle de complétude avant émission reste à réaliser. La capture est une lecture transactionnelle, sans verrou du compte propriétaire ; la concurrence des autres producteurs avec l'effacement nécessite un examen de l'ordre des verrous. Ce lot ne fige pas tous les champs comptables, ne crée pas d'avoir, de journal financier ou d'outbox et ne définit pas de durée de conservation juridique. Un administrateur PostgreSQL peut modifier les protections. La préparation à la production et le CDA complet restent à démontrer.
