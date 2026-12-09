# Photos et historique des chevaux — recette locale du 28 octobre 2026

Commande exécutée : `rtk npm run test:isolated:e2e`.

Les **76 tests passent**, sans échec, saut ni reprise, en **537,656 secondes** (affichage Playwright : 9,0 minutes). Le rapport commence à `2026-10-28T09:33:24.625Z`. PostgreSQL/Redis appartiennent uniquement au projet tmpfs `equime-cda-tests`. L'API et Vite utilisent les ports loopback 51186 et 51187 attribués par Windows. Les intégrations Stripe/SendGrid sont désactivées ; aucune donnée client réelle n'est utilisée.

[rapport-local.json](rapport-local.json) est une extraction du rapport JSON Playwright : statistiques et les 76 résultats individuels avec source relative, projet, durée, statut et numéro de reprise. L'empreinte du rapport JSON d'origine est conservée dans `sourceSha256` ; ce dernier reste un artefact écrasable du harnais dans `test-results/isolated/report.json`. L'extraction ne prétend pas être une copie intégrale des métadonnées et chemins machine du rapport d'origine.

[desktop.png](desktop.png) et [mobile.png](mobile.png) sont les captures originales du scénario `playwright/isolated/horse-photos.spec.js`, copiées sans retouche après leur inspection. Le dialogue refuse de supprimer un cheval dont un suivi existe ; le nom et les observations sont artificiels. Les écrans mesurent respectivement 1280 × 800 et 375 × 812. Le scénario vérifie aussi échec/reprise de l'envoi, vrais octets WebP décodés, rechargement, remplacement, suppression des fichiers non référencés et retrait final. Ces deux captures ne prouvent pas à elles seules tous les états du scénario ni toute l'accessibilité.

Les trois fichiers sont couverts par [SHA256SUMS](SHA256SUMS). L'API globale 771/58 et les 190 unités frontend restent les exécutions vérifiées du 16 octobre, pas des tests relancés le 28. Voir [ADR 059](../../adr/059-photos-chevaux-et-historique.md).
