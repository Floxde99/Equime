# ADR 042 — Décisions documentaires et journal atomique

## Contexte

Le téléversement admin et la validation médicale modifiaient le cavalier dans une transaction, puis écrivaient le journal après commit. Un échec SQL du journal laissait donc une décision validée sans trace et une erreur remontée à l'interface. La validation/refus de licence ne produisait pas de journal.

## Décision

Le journal utilise le client transactionnel de la décision. Téléversement admin, validation/refus médical et validation/refus de licence écrivent statut et trace ensemble. Un acteur est requis par le service de décision ; les routes admin continuent de fournir l'identité authentifiée. Le journal garde le type d'action et le résultat, sans recopier le motif libre de refus.

La migration `20261014160000_document_review_audit` ajoute l'action `license_document_reviewed`. Elle est appliquée uniquement à PostgreSQL isolé lors des tests ; aucune application aux données réelles n'est effectuée. Les anciennes décisions non journalisées ne sont pas reconstituées artificiellement.

En cas d'échec du journal d'un téléversement, le rollback conserve l'ancienne référence et l'ancien fichier. Le nouveau fichier non référencé est traité par la compensation d'ADR 040. Les fichiers restent hors transaction SQL ; l'atomicité concerne la décision persistée et sa trace, pas une transaction distribuée avec le stockage.

## Vérification

Les **76 tests ciblés sur trois fichiers** passent en 40,41 secondes. Six nouveaux cas couvrent : erreurs de clé étrangère réelles du journal pour les deux types de décision, rollback d'un téléversement avec ancien fichier conservé et nouveau retiré, approbation/refus de licence journalisés et refus d'une décision sans acteur. Les tests ne mockent pas le journal ni le stockage.

ESLint ciblé et `git diff --check` passent. La suite API complète et le nouveau parcours navigateur restent à vérifier. La recette ajoute le nettoyage des seuls journaux liés aux cavaliers de ses fixtures avant suppression de leurs parents.

La suite API complète passe ensuite **582 tests sur 48 fichiers en 234,13 secondes**. Les 24 migrations concernent uniquement la base isolée. Le navigateur est lancé après sa sortie, sans chevauchement sur la base partagée. Les avertissements Node/pg existants persistent.

Le nouveau scénario navigateur passe seul desktop/mobile : **2 tests en 17,9 secondes**. Il valide la santé, refuse la licence avec un motif fictif, vérifie les réponses 200, la disparition de la file en attente, les statuts et deux journaux SQL attribués au même admin. La recette globale reste à vérifier.

La recette complète passe ensuite **44/44 en 3,8 minutes**, vingt-deux parcours sur desktop/mobile, sans hausse de délais ni reprises. Prisma valide le schéma et Prettier passe pour JS/Markdown ; Prisma n'est pas traité par le parseur Prettier du dépôt. Les validations restent locales et isolées ; le titre CDA complet n'est pas déclaré atteint.

Après sortie normale, une lecture SQL agrégée constate zéro compte navigateur, zéro journal associé aux admins navigateur et zéro saison `Précondition contrats`. Le premier diagnostic échoue sur l'échappement PowerShell d'un nom de colonne ; la lecture corrigée réussit. Ces contrôles ne garantissent pas le nettoyage après arrêt brutal.

## Limites

Les historiques sans trace ne sont pas reconstruits. Le journal actuel reste modifiable par un administrateur de base ; ce lot n'ajoute pas de stockage immuable ni de politique de conservation juridique. Reprise durable des fichiers, autres producteurs de données après effacement et preuves CDA globales restent ouverts.
