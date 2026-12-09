# Démonstration seedée — 28 octobre 2026

Commande exécutée : `rtk npm run test:isolated:e2e -- --seeded`.

Les **16 tests passent en 49,010 secondes**, sans saut, échec ni reprise, à partir de `2026-10-28T09:45:32.074Z`. L'API et Vite utilisent les ports loopback 56903 et 56904. Les 32 migrations sont déjà appliquées dans PostgreSQL tmpfs de recette ; le seed et son nettoyage sont réservés à cette base. Les utilisateurs et inscriptions sont fictifs. Les intégrations réelles restent désactivées ; le scénario intitulé paiement n'est pas une preuve Stripe réelle.

[rapport-local.json](rapport-local.json) extrait les statistiques et les seize résultats du rapport Playwright source `test-results/seeded-isolated/report.json` ; son empreinte d'origine y figure aussi. [SHA256SUMS](SHA256SUMS) couvre l'extraction. Aucun résultat n'est déduit du seul marqueur de dernier lancement.

Après les recettes et le nettoyage du seed, une lecture SQL distincte vérifie **quatorze tables métier à zéro**, l'absence des trois contraintes de test `test_photo_update_failure`, `test_checkout_link_failure`, `test_recovery_audit_failure` et l'absence des bases `restore_source_%`/`restore_check_%`. Les quatre ports employés par les recettes autonome et seedée n'écoutent plus. Docker ne conserve que les deux dépendances de recette PostgreSQL/Redis ; aucun conteneur de fichiers de restauration ne reste présent. Ces contrôles ne prétendent pas compter toutes les tables de l'application.

Cette recette prouve aussi la propagation des nouveaux ports à la configuration seedée. Voir [ADR 059](../../adr/059-photos-chevaux-et-historique.md) et les limites de sauvegarde de l'[ADR 060](../../adr/060-maintenance-des-sauvegardes.md).
