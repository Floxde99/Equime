# Dialogue de remboursement et parcours de stage

Recette locale du 9 novembre 2026, frontend compilé et API PostgreSQL/Redis isolés. Commande : `rtk npm run test:isolated:e2e -- --production-web --grep "le stage conserve|le dialogue de remboursement"`.

Les quatre cas passent sans reprise, saut ni échec en 250,601 secondes pour le processus Playwright : parcours complet desktop 23,7 s, dialogue desktop 11,6 s, parcours complet mobile 27,2 s et dialogue mobile 11,7 s. Les temps du processus incluent les fixtures et leur nettoyage ; ce ne sont pas des latences utilisateur.

Les captures à 320 × 640, issues des deux projets, sont inspectées : titre et contenu lisibles, actions dans le panneau, focus visible. Le test vérifie également Maj+Tab depuis le panneau, Échap, retour du focus au déclencheur et absence de remboursement après fermeture. Le parcours complet conserve les assertions métier et les vérifications SQL du remboursement réalisé puis de la réinscription.

`rapport-local.json` est une extraction des statistiques et résultats du rapport Playwright ; son empreinte source est conservée. Les chemins machine, secrets, contenus de requêtes et traces complètes ne sont pas recopiés. `SHA256SUMS` couvre cette extraction et les deux captures. Les données affichées sont des fixtures fictives.

Le même parcours desktop dépassait le délai en mode serveur de développement, même après réduction du film JPEG. Le passage du frontend compilé ne démontre pas à lui seul une cause unique ni une performance de production. La recette globale, les autres tailles et la conformité WCAG complète restent distinctes. Voir [ADR 062](../../adr/062-confirmations-mobile-et-clavier.md).
