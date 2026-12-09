# ADR 067 — Séparer le rôle PostgreSQL de l’API du propriétaire

**Statut** — Implémenté. Provisionnement requis pour chaque instance de préproduction ou production.

Le compte propriétaire était injecté dans l’API. Une exécution SQL avec ses privilèges pouvait désactiver le trigger du journal financier ou modifier le schéma. Le service `migrate` conserve ce compte. L’API reçoit un rôle `LOGIN` dédié via `DATABASE_APP_URL`. [ADR 066](066-journal-financier-par-facture.md) · [Procédure de provisionnement](../deploiement.md#35-compte-postgresql-de-lapi)

Avant migration, le script valide les deux connexions, l’identité du rôle et l’absence de rôle parent, de privilège d’administration ou d’objet possédé. Après Prisma, il applique des droits transactionnels et vérifie leur effet. L’API accède aux données métier et peut consulter ou alimenter les journaux financier, de récupération Stripe et d’administration. Elle ne peut pas les réécrire, les vider, modifier leur protection, réinitialiser la séquence financière ni consulter l’historique des migrations. Les nouvelles tables rejoignent le périmètre d’écriture ordinaire lors du prochain déploiement. Si une nouvelle table doit être protégée comme un journal, l’ajouter à la liste de ce script. [Configuration des droits](../../apps/api/scripts/deploy-database.js) · [Privilèges PostgreSQL 17](https://www.postgresql.org/docs/17/ddl-priv.html)

Les archives SQL omettent les permissions de l’instance source. Au démarrage d’une cible restaurée, le service `migrate` attribue les droits du rôle provisionné sur la cible. Une erreur de configuration Compose ou d’interrogation du service PostgreSQL bloque le déploiement avant le build. [Sauvegarde](../../scripts/backup-instance.sh) · [Déploiement](../../scripts/deploy-vps.sh)

Un accès au compte API permet encore des écritures métier et l’ajout d’entrées dans les journaux. Les autorisations par utilisateur restent contrôlées par l’application. Le propriétaire de la base conserve le pouvoir de modifier le schéma. La conservation, la purge et la rectification financière restent des décisions d’exploitation à documenter.

La recette `npm run test:isolated:e2e -- --restricted-db --production-web` crée un rôle temporaire sur le PostgreSQL jetable, applique le script de déploiement, teste les refus SQL puis lance l’API sous ce rôle. Les fixtures du navigateur utilisent le compte propriétaire de cette seule base de test. [Preuves et périmètre](../preuves/2026-11-10-roles-postgresql/README.md)
