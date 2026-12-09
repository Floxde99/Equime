# ADR 022 — Parcours historiques sur stack isolée

Date : 13 octobre 2026. Statut : implémentation locale ; preuves dans le cahier de tests.

## Problème

Le lancement E2E historique migrait et réinitialisait par défaut la base de développement. Il pouvait réutiliser des serveurs externes et installer Chromium implicitement. Les fixtures et le numéro de facture codé en dur ne correspondaient plus au modèle saisonnier. La cible PostgreSQL du job CI ne satisfaisait pas les garde-fous de seed.

## Décision

Les commandes `e2e`, `e2e:headed` et `e2e:ui` passent par le harnais isolé. Le mode `--seeded` exécute les seize scénarios historiques sur les fixtures saisonnières. Les dix régressions de réservation, sessions, facturation et bénévolat gardent leur configuration desktop/mobile distincte. Les suites partagent une base jetable et s'exécutent successivement.

Le harnais impose PostgreSQL 55432, Redis 56379, API 55300 et Vite 55173, les clés de prestataires vides et la confirmation du seed. Il refuse les ports HTTP occupés avant préparation. Il utilise Chrome installé ou Chromium Playwright préinstallé, sans installation implicite. Les processus lancés sont arrêtés à la fin. Les données seedées sont nettoyées uniquement si la préparation a réellement commencé. Le mode explicite `--prepare-only` conserve les fixtures dans la base isolée sans démarrer l'interface.

La fixture commune remet à zéro les compteurs de connexion du Redis isolé entre scénarios ; elle ne change pas le limiteur de l'application. Le paiement suit le numéro de facture lu à l'écran, puis son statut chez la famille et l'admin. Réservation et inscription au stage constatent une réponse de création API, sans accepter un simple message « déjà inscrit ». Le seed conserve un créneau libre et laisse le stage libre pour ces actions.

La CI est configurée pour les mêmes ports et cibles. L'installation de Chromium reste explicite dans son job. Aucun workflow distant ou déploiement n'a été déclenché pendant la validation locale.

## Limites

Un scénario de consultation d'écran ne démontre pas la complétude du module. Le paiement est simulé localement. La conformité juridique, les prestataires réels, l'accessibilité exhaustive et le workflow GitHub distant restent à vérifier séparément. La préparation manuelle ne rend pas à elle seule la démonstration navigable.
