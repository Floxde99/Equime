# MPD — Modèle Physique de Données

La migration 33 crée `financial_events`. La clé `BIGSERIAL` fournit l'ordre de pagination et l'index `(invoiceId, sequence)` borne le parcours à une facture. Les instantanés avant et après sont en `JSONB`. Une contrainte exige un montant positif pour un règlement ou un remboursement et un montant nul au sens SQL pour une transition sans mouvement. Un trigger au niveau de l'instruction refuse `UPDATE`, `DELETE` et `TRUNCATE`. Le harnais restaure les données et vérifie la séquence ainsi que l'état du trigger. [Migration et preuve](../adr/066-journal-financier-par-facture.md)

Les clés étrangères de `incidents` contrôlent l’existence du déclarant et des références facultatives vers le cours, le cavalier et le cheval. La cohérence de ces références avec une inscription et le droit du moniteur sont vérifiés par le service dans une transaction. La résolution cible uniquement les lignes encore ouvertes pour conserver le premier horodatage. [Schéma Prisma](../../apps/api/prisma/schema.prisma) · [Service des incidents](../../apps/api/src/services/incidentService.js)

Extension ADR 056 : migration 32 `20261016153000_checkout_recovery_audit`, table `stripe_checkout_recoveries`, FK auteur restrictive et tentative en cascade, index de date/identifiant et des deux FK. CHECK d'effet de paiement et trigger de correspondance de session/refus d'UPDATE. Écriture atomique avec association/règlement ; acteur actif sous `FOR SHARE`, facture verrouillée avant auteur, tentative rechargée après le verrou de facture. Le journal reste supprimable par une opération privilégiée ou une cascade, sans prétention de stockage inviolable. Voir [ADR 056](../adr/056-journal-des-verifications-stripe.md).

Extension ADR 055 : migration 31 `20261016130000_durable_checkout_attempts`, table `stripe_checkout_attempts`, FK en cascade vers facture et échéance, deux index uniques et index de date. CHECK de cible/génération/montant, trigger d'appartenance de l'échéance et d'immutabilité du contexte, puis association de session à écriture unique. Préparation et association sont deux transactions distinctes, chacune verrouillant d'abord la facture ; l'intention est commitée avant création distante. Migration appliquée uniquement à la base isolée, sans réécriture des précédentes. Voir [ADR 055](../adr/055-tentatives-stripe-durables.md).

Extension ADR 050 : aucune migration ajoutée. Les écritures de stage utilisent le verrou du parent et le mutex de programmation ; la décision d'éligibilité relit le responsable après verrou `FOR SHARE`, incompatible avec sa suspension concurrente. Les attributions ajoutent le mutex chevaux avant cette lecture du responsable. Les tests observent l'attente dans `pg_stat_activity`. Les refus ne créent ni inscription ni facture, et les seeds gardés par la cible dédiée nettoient aussi l'outbox technique. Voir [ADR 050](../adr/050-evenements-prets-et-demonstration.md).

Extension du 15 octobre 2026 — migrations 29/30 : `events.instructorId` et `events.spaceId` nullables, FK restrictives vers `users`/`spaces`, index `(instructorId,startAt)` et `(spaceId,startAt)`. La colonne préparatoire d'horaires distincts est retirée par la migration suivante après confirmation des plages communes ; seul `dailyWorkPeriods` reste source métier. Les conflits cours/stages et la capacité des lieux utilisent le même verrou transactionnel de programmation. Les nulls anciens ne sont pas remplis automatiquement. Voir [ADR 049](../adr/049-ressources-des-stages.md).

Extension du 15 octobre 2026 — migration `20261015140000_horse_reassignment_outbox` : table `horse_reassignment_tasks`, PK opaque `id`, unicité `(kind, parentId)`, index `(completedAt, nextAttemptAt)`, CHECK `kind IN ('course','event')` et parent non vide. Les références sont scalaires sans FK pour respecter l'ordre des verrous parent → chevaux du consommateur ; le producteur n'a que le mutex chevaux. Statut, retrait des montures futures et intention sont atomiques. Résultat, notification et clôture sont ensuite atomiques ; reprise technique après 30 secondes, purge des tâches terminées après 30 jours, sans expiration des tâches en attente. L'enum `NotificationType` reçoit `horse_assignment_attention`. Voir [ADR 048](../adr/048-reattribution-apres-indisponibilite.md).

Extension du 15 octobre 2026 — charge datée : aucune migration additionnelle. La colonne héritée `horses.weeklyLoadHours` est conservée sans consommation métier ni écriture ; deux lectures groupées des affectations, bornées aux chevaux et semaines concernés, alimentent le calcul. La cohérence des nouvelles attributions utilise le mutex transactionnel existant, pas une remise à zéro périodique. Voir [ADR 047](../adr/047-charge-des-chevaux-par-semaine.md).

Extension du 15 octobre 2026 : migration `20261015090000_event_daily_work_periods`, colonne `events.dailyWorkPeriods JSONB NOT NULL DEFAULT '[]'`. Les horaires sont validés à la frontière partagée et dans les services ; le JSON n'a pas de contrainte SQL de forme. Aucun backfill d'horaires réels ni réécriture de compteur. Migration observée uniquement sur la base de test isolée. Voir [ADR 046](../adr/046-plages-quotidiennes-des-stages.md).

## Extension du 14 octobre 2026 — opposition sur l'adresse

Migration `20261014180000_billing_address_opposition` : colonne `users.billingAddressOpposed BOOLEAN NOT NULL DEFAULT false`. Pas d'inférence depuis une adresse null. L'émission contrôle la présence d'une adresse ou ce choix dans la capture transactionnelle ; aucune contrainte globale n'empêche de créer un compte sans adresse. Voir [ADR 044](../adr/044-adresse-de-facturation-et-opposition.md).

## Extension du 14 octobre 2026 — identité de facture

Migration `20261014170000_invoice_identity` : colonne nullable `invoices.billingIdentity JSONB`. Le trigger `immutable_invoice_identity` refuse le remplacement du document après émission ou capture, et toute modification d'une date d'émission existante. Pas de backfill. Le format versionné est validé dans l'objet valeur partagé ; le trigger ne valide pas le schéma JSON d'une insertion directe. Voir [ADR 043](../adr/043-identite-figee-des-factures.md).

## Extension du 13 octobre 2026 — `invoice_refunds`

Migration `20261013180000_manual_stage_refunds` : PK texte, FK `invoiceId` vers `invoices` avec unicité et cascade pour le nettoyage des fixtures ; FK `recordedById` vers `users` avec restriction. Montant entier strictement positif, référence de 3 à 120 caractères et index sur `occurredOn` de type PostgreSQL `DATE`. Les comptes utilisés comme auteurs restent conservés/anonymisés. Aucune route de suppression de facture payée n'est ajoutée. Voir [ADR 024](../adr/024-registre-des-remboursements-manuels.md).

> Livrable Phase 1 (Merise). Modèle physique **PostgreSQL 17**, implémenté par
> le [schéma Prisma](../../apps/api/prisma/schema.prisma) et la [suite des migrations](../../apps/api/prisma/migrations).
> Les migrations contiennent aussi les contraintes et déclencheurs SQL complémentaires.

## Choix physiques transverses

| Choix | Justification |
|---|---|
| Clés primaires `TEXT` (cuid) | Identifiants opaques non séquentiels (pas d'énumération de ressources par ID — OWASP), générés côté application, compatibles avec la réplication |
| Montants en `INTEGER` centimes | Aucune arithmétique flottante sur l'argent |
| Énumérations en types `ENUM` PostgreSQL | Intégrité au niveau base + valeurs partagées avec le front via `packages/shared` |
| `TIMESTAMP(3)` UTC partout | Précision milliseconde, conversion de fuseau à l'affichage uniquement |
| `created_at DEFAULT now()` / `updated_at` géré par Prisma | Traçabilité uniforme |
| Suppressions logiques pour les données de facturation | RGPD : anonymisation du compte, jamais de hard delete des factures |

## Types énumérés

| Type | Valeurs |
|---|---|
| `Role` | client, instructor, admin |
| `RiderLevel` | initiation, galop_1 … galop_7 |
| `DocumentStatus` | missing, pending, approved, rejected |
| `HorseStatus` | fit, rest, unavailable, injured |
| `AffinityType` | favorite, neutral, avoid |
| `SpaceType` | indoor, outdoor, paddock |
| `CourseStatus` | draft, scheduled, ongoing, completed, cancelled |
| `RecurrenceFrequency` | weekly |
| `AttendanceStatus` | pending, present, absent, excused |
| `EventType` | stage, competition_internal, competition_external |
| `RegistrationStatus` | pending, confirmed, cancelled |
| `InvoiceStatus` | draft, sent, paid, overdue, cancelled |
| `HealthLogType` | veterinarian, farrier, dentist, care, observation |
| `IncidentSeverity` | low, medium, high, critical |
| `IncidentStatus` | open, resolved |
| `NotificationType` | subscription_confirmed, invoice_created, payment_confirmed, invoice_reminder, registration_confirmed, course_enrolled, course_cancelled, rider_absence, horse_assignment_attention |

## Tables (extrait des colonnes discriminantes)

| Table | Colonnes clés | Contraintes & index |
|---|---|---|
| `users` | email TEXT, password_hash TEXT, `sessionVersion` INTEGER NOT NULL DEFAULT 0, role Role, banned BOOL, anonymized_at TIMESTAMP? | UNIQUE(email) · INDEX(role) |
| `families` | user_id TEXT, subscription_plan_id TEXT?, session_quota INT | UNIQUE(user_id) · FK users, subscription_plans · INDEX(subscription_plan_id) |
| `riders` | `familyId`, `birthdate?`, `level`, `medicalDeclaredAt?`, `medicalCertificateStatus`, `medicalCertificateExpiresAt?`, `medicalCertificateRejectionReason?`, `licenseUrl?`, `licenseNumber?`, `licenseStatus`, `licenseExpiresAt?`, `licenseRejectionReason?` | FK vers `families`, index sur `familyId`. Naissance requise à la création API, effacée à la suppression du compte. La migration de déclaration médicale supprime `medicalCertificateUrl`. |
| `horses` | status HorseStatus, min_level, max_level, weekly_load_hours FLOAT, max_weekly_load_hours FLOAT, alert_threshold_hours FLOAT | INDEX(status) |
| `horse_affinities` | rider_id, horse_id, affinity AffinityType | UNIQUE(rider_id, horse_id) · FK riders, horses · INDEX(horse_id) |
| `spaces` | name, type SpaceType, capacity INT? | UNIQUE(name) |
| `horse_health_logs` | horse_id, author_id?, type HealthLogType, occurred_at | FK horses, users · INDEX(horse_id, occurred_at) |
| `courses` | instructor_id, space_id, start_at, end_at, capacity, min/max_level, status CourseStatus, recurrence_rule?, recurrence_end_date?, parent_course_id? | FK users, spaces, courses(self) · INDEX(start_at), (instructor_id, start_at), (space_id, start_at), (parent_course_id) |
| `course_enrollments` | course_id, rider_id, horse_id?, attendance AttendanceStatus, horse_assigned_at? | UNIQUE(course_id, rider_id) · FK courses, riders, horses · INDEX(rider_id), (horse_id) |
| `events` | type EventType, start_at, end_at, capacity, price_cents INT | INDEX(start_at) |
| `event_registrations` | event_id, rider_id, status RegistrationStatus | UNIQUE(event_id, rider_id) · FK events, riders · INDEX(rider_id) |
| `subscription_plans` | name, price_cents INT, sessions_per_week INT, active BOOL | UNIQUE(name) |
| `discount_rules` | label, percentage INT, min_riders INT?, active BOOL | — |
| `invoices` | family_id, number, status InvoiceStatus, issued_at?, due_at?, total_cents INT, paid_at? | UNIQUE(number) · FK families · INDEX(family_id, status) |
| `invoice_items` | invoice_id, label, quantity INT, unit_cents INT, total_cents INT | FK invoices · INDEX(invoice_id) |
| `incidents` | reported_by_id, course_id?, horse_id?, rider_id?, severity, status, occurred_at, resolved_at? | FK users, courses, horses, riders · INDEX(status, severity), (horse_id) |
| `volunteer_missions` | title, start_at, end_at?, slots INT | INDEX(start_at) |
| `volunteer_signups` | mission_id, user_id | UNIQUE(mission_id, user_id) · FK missions, users |
| `conversations` | subject? | — |
| `conversation_participants` | conversation_id, user_id, last_read_at? | UNIQUE(conversation_id, user_id) · FK conversations, users · INDEX(user_id) |
| `messages` | conversation_id, sender_id, body TEXT | FK conversations, users · INDEX(conversation_id, created_at) |
| `notifications` | user_id, type NotificationType, title, body?, link_url?, read_at? | FK users · INDEX(user_id, read_at) |
| `notification_preferences` | user_id, type, email_enabled BOOL, in_app_enabled BOOL | UNIQUE(user_id, type) · FK users |
| `refresh_tokens` | user_id, token_hash, family_id TEXT, expires_at, revoked_at?, user_agent?, ip? | UNIQUE(token_hash) · FK users · INDEX(family_id), (user_id) |
| `password_reset_tokens` | user_id, token_hash, expires_at, used_at? | UNIQUE(token_hash) · FK users · INDEX(user_id) |

## Index de performance — justification

| Index | Requête servie |
|---|---|
| `courses(start_at)` | Planning global par période (cache Redis) |
| `courses(instructor_id, start_at)` | « Mon planning » moniteur |
| `courses(space_id, start_at)` | Détection de conflit d'espace à la création d'un cours |
| `course_enrollments(horse_id)` | Charge d'un cheval, chevaux déjà pris dans une séance (attribution) |
| `invoices(family_id, status)` | Facturation côté client + relances admin (impayés) |
| `messages(conversation_id, created_at)` | Pagination chronologique d'une conversation (polling) |
| `notifications(user_id, read_at)` | Badge « non lues » du dashboard |
| `refresh_tokens(family_id)` | Révocation en cascade d'une famille de jetons |
| `incidents(status, severity)` | File des incidents ouverts triés par gravité (admin) |

## Volumétrie estimée (dimensionnement)

| Table | Volume à 3 ans | Remarque |
|---|---|---|
| users / families / riders | ~500 / ~350 / ~600 | Centre de taille moyenne |
| courses | ~15 000 | ~30 séances/semaine expansées sur 3 ans |
| course_enrollments | ~120 000 | ~8 cavaliers/séance |
| invoices / invoice_items | ~12 000 / ~20 000 | Mensualités + événements |
| messages | ~50 000 | Polling, pas de temps réel |

Aucune table ne justifie de partitionnement à cet horizon ; les index ci-dessus suffisent.
