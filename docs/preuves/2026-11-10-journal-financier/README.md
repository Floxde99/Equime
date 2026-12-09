# Journal financier — preuves locales du 10 novembre 2026

La migration `20261110100000_financial_events` est appliquée à la base PostgreSQL jetable. Les 127 tests ciblés passent en 74,24 secondes, sur cinq fichiers API. Ils exercent les mutations, la vérification de Stripe simulée, le masquage d'un auteur anonymisé et le refus d'accès pour la famille. [Résultats extraits](api-cible.json) · [ADR 066](../../adr/066-journal-financier-par-facture.md)

La régression API complète confirme **776 cas réussis sur 60 fichiers** en 341,07 secondes. [Résultat global extrait](api-global.json)

Le navigateur ouvre un brouillon avec un historique vide, émet la facture puis retrouve le changement d'état et l'auteur authentifié dans le détail. Le scénario passe sur desktop et mobile en 23,957 secondes au total. Les captures du panneau utilisent des données synthétiques. [Résultat Playwright extrait](navigateur-cible.json) · [Desktop](historique-desktop.png) · [Mobile](historique-mobile.png)

La recette complète sur le frontend compilé passe **78 cas en 266,095 secondes**, 39 par projet, sans reprise. Une lecture SQL retrouve zéro événement financier, utilisateur, facture ou événement de planning dans la base après fermeture. Le trigger du journal reste activé. Les 190 tests frontend passent en 4,94 secondes. [Résultat Playwright global extrait](navigateur-global.json)

Les **16 parcours de démonstration** passent en 42,443 secondes, sans reprise. Après nettoyage, les quatre compteurs contrôlés sont à zéro et le trigger reste actif. [Résultat démonstration extrait](demonstration.json)

La restauration de deux paires locales termine en 43,988 secondes. Les comparaisons couvrent 33 migrations, onze tables dont le journal, son compteur, les définitions et l'activation des triggers et deux fichiers par paire. La source reste inchangée et le nettoyage est vérifié. Le test utilise un conteneur de fichiers et PostgreSQL jetables. [Rapport de restauration](restauration.json)

Après ajout de la vérification dans `restore-check.sh`, l'exercice repasse en 47,009 secondes. Une troisième archive d'essai, syntaxiquement valide et dotée d'une empreinte recalculée, désactive le trigger du journal. Elle est refusée et la base de vérification est supprimée. [Rapport du contrôle renforcé](restauration-controle.json)

Les 21 tests du script de restauration passent aussi en 36,703 secondes. Ils couvrent le chemin des sauvegardes antérieures à la migration et le refus d'une protection désactivée.
