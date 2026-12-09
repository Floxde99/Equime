# MLD — Modèle Logique de Données

`FINANCIAL_EVENT(#sequence, invoiceId, kind, source, actorId?, amountCents?, before?, after, recordedAt)` conserve une transition d'une facture. L'identifiant de facture et l'identifiant d'auteur restent dans l'historique après disparition de leurs lignes d'origine. Le modèle conserve donc ces références sans clé étrangère ni suppression en cascade. Le nom d'auteur est résolu à la lecture et masqué si le compte est anonymisé. Le type distingue les changements d'état des montants encaissés ou remboursés. [ADR 066](../adr/066-journal-financier-par-facture.md)

Extension ADR 056 : `STRIPE_CHECKOUT_RECOVERY(id, #attemptId, #actorId, sessionId, sessionPaid, associationCreated, paymentRecorded, createdAt)`. La session doit être celle associée à la tentative ; un règlement enregistré implique une session observée payée. La FK auteur est restrictive et l'effacement de la tentative suit celui de la facture. Aucun instantané nominatif d'auteur ni donnée de carte n'est ajouté. Voir [ADR 056](../adr/056-journal-des-verifications-stripe.md).

Extension ADR 055 : `STRIPE_CHECKOUT_ATTEMPT(id, #invoiceId, #installmentId?, targetKey, generation, previousSessionId?, amountCents, currency, stripeAccountId?, livemode, request, sessionId?, createdAt)`. Unicités `(invoiceId,targetKey,generation)` et `sessionId`. `targetKey` vaut l'identifiant d'échéance ou `balance`, et l'échéance doit appartenir à la facture. Le JSON privé regroupe paramètres Stripe figés et empreinte de clé, sans stocker cette clé en clair. Voir [ADR 055](../adr/055-tentatives-stripe-durables.md).

Extension ADR 050 : aucune relation supplémentaire. `planningReady` et l'ouverture des inscriptions sont des projections calculées ; les données de `Event`, du responsable et de l'espace sont relues avant la mutation. Le refus précède l'inscription et sa ligne de facture. Le lien existant d'une inscription annulée n'est pas détaché si la nouvelle opération est refusée. Voir [ADR 050](../adr/050-evenements-prets-et-demonstration.md).

Extension du 15 octobre 2026 — `EVENT` reçoit les références facultatives `#instructorId → USER` et `#spaceId → SPACE`. L'API impose les deux pour une nouvelle ligne de type stage et conserve les nulls historiques. La disponibilité de ces ressources est calculée avec les mêmes `dailyWorkPeriods` que les chevaux. La consultation moniteur filtre sur l'utilisateur authentifié, sans paramètre permettant de choisir un autre responsable. Voir [ADR 049](../adr/049-ressources-des-stages.md).

Extension du 15 octobre 2026 — reprise des attributions : `HorseReassignmentTask(id, kind, parentId, sourceHorseId, reassign, revision, queuedAt, nextAttemptAt, attempts, lastErrorCode?, completedAt?, outcome?)` est une relation technique, unique sur `(kind, parentId)`. Ses références d'agrégats sont vérifiées par le consommateur sans FK : l'insertion sous mutex chevaux ne doit pas verrouiller un parent dans l'ordre inverse d'une attribution. Une suppression de parent clôt donc l'intention sans effet métier. Voir [ADR 048](../adr/048-reattribution-apres-indisponibilite.md).

Extension du 15 octobre 2026 — charge datée : les affectations `CourseEnrollment` et `EventRegistration` constituent la source de calcul hebdomadaire. L'ancien attribut persistant `Horse.weeklyLoadHours` est dormant, sans mise à jour ni lecture métier. L'API conserve son nom pour la valeur calculée et fournit `loadWeekStart`. Aucune réécriture de données historiques. Voir [ADR 047](../adr/047-charge-des-chevaux-par-semaine.md).

Extension du 15 octobre 2026 : `Event.dailyWorkPeriods` conserve une liste ordonnée de couples début/fin `HH:mm`, identiques chaque jour. Une à quatre plages sans chevauchement, intégralement dans le séjour ; liste vide seulement pour une journée entière ou un historique à compléter. Voir [ADR 046](../adr/046-plages-quotidiennes-des-stages.md).

## Extension du 14 octobre 2026 — choix d'adresse de facturation

`User.billingAddressOpposed BOOLEAN NOT NULL DEFAULT false` distingue une opposition explicite du particulier d'une adresse oubliée. Le choix du profil est mutable ; sa copie dans l'identité de facture appartient au document émis et reste figée. Voir [ADR 044](../adr/044-adresse-de-facturation-et-opposition.md).

## Extension du 14 octobre 2026 — identité de facture

`Invoice.billingIdentity` est un document versionné nullable appartenant à la facture, indépendant des coordonnées courantes de la famille. Null signifie brouillon non figé ou historique inconnu ; aucune identité historique n'est déduite du profil actuel. Voir [ADR 043](../adr/043-identite-figee-des-factures.md).

## Extension du 13 octobre 2026 — remboursements manuels

`invoice_refunds(#id, invoiceId UNIQUE → invoices(id), amountCents > 0, occurredOn DATE, reference, recordedById → users(id), createdAt)`

Une facture possède zéro ou un remboursement manuel intégral de stage ; un auteur consigne zéro à plusieurs remboursements. Le remboursement n'efface pas le paiement ni les lignes de facture. L'unicité garantit un enregistrement maximal par facture ; les invariants métier de date, d'état payé et d'inscription annulée sont contrôlés par le service sous verrou. Voir [ADR 024](../adr/024-registre-des-remboursements-manuels.md).

> Livrable Phase 1 (Merise). Transposition relationnelle du MCD (`mcd.md`) :
> les associations n-n deviennent des relations, les cardinalités deviennent des clés étrangères.
> Notation : **clé primaire soulignée** = `#`, clé étrangère = `→ table(clé)`.

## Règles de passage appliquées

1. Chaque entité devient une relation avec une clé primaire technique `id` (identifiant opaque, généré par l'application).
2. Association 1-n → clé étrangère côté « n » (ex. CAVALIER porte `famille_id`).
3. Association 0,1-1 → clé étrangère **unique** côté porteur (FAMILLE porte `utilisateur_id` UNIQUE).
4. Association n-n → relation dédiée portant les deux clés étrangères + attributs de l'association, avec contrainte d'unicité sur le couple (ex. AFFINITÉ(cavalier_id, cheval_id) UNIQUE).
5. Association réflexive de récurrence → clé étrangère `cours_parent_id` sur COURS (nullable).
6. Les ressources modifiables portent des dates de création et de modification selon leur besoin de traçabilité. Les calendriers et certaines associations techniques n'en portent pas systématiquement.

## Engagements, calendrier et débit des séances

Ces relations utilisent les noms de modèles et de champs du schéma actuel. La section suivante conserve les noms logiques francisés du modèle général. Les champs historiques du forfait familial y figurent encore pour décrire leur présence en base. [Schéma Prisma](../../apps/api/prisma/schema.prisma)

```text
SchoolSeason(#id, name UNIQUE, schoolZone, startOn, endOn, publishedAt?)
SchoolTerm(#id, seasonId → SchoolSeason.id, position, startOn, endOn,
           UNIQUE(seasonId, position))
SchoolClosure(#id, seasonId → SchoolSeason.id, label, startOn, resumeOn)
SchoolPaymentSchedule(#id, seasonId → SchoolSeason.id, installments, dueDays[],
                      UNIQUE(seasonId, installments))
SeasonOffer(#id, seasonId → SchoolSeason.id, planId → SubscriptionPlan.id,
            period, priceCents, sessionCount, UNIQUE(seasonId, planId, period))
RiderContract(#id, riderId → Rider.id, seasonId → SchoolSeason.id,
              offerId → SeasonOffer.id, period, planName, sessionsPerWeek,
              startsOn, endsOn, expiresOn, priceCents, discountCents, totalCents,
              discountLabel?, discountPercent?, sessionCount, remainingSessions,
              paymentCount, UNIQUE(riderId, seasonId, period), UNIQUE(id, riderId))
InvoiceInstallment(#id, invoiceId → Invoice.id, dueOn, amountCents, paidAt?,
                   UNIQUE(invoiceId, dueOn))
```

`InvoiceItem.riderContractId` est nullable et unique. Une facture familiale peut donc comporter plusieurs lignes d'engagement distinctes. Une échéance appartient à cette facture. Le service de paiement met à jour l'état de l'échéance et de la facture sous verrou de facture. Le nombre de séances reste porté par l'engagement. [Migrations des engagements et échéances](../../apps/api/prisma/migrations/20261013102000_rider_contracts/migration.sql)

`CourseEnrollment` conserve `quotaDebited`, `releasedAt` et la clé étrangère composée `(riderContractId, riderId) → RiderContract(id, riderId)`. Lorsque le lien est présent, la base empêche de référencer le contrat d'un autre cavalier. La contrainte de débit exige un contrat et une inscription non libérée. Le service choisit le droit applicable à la date de la séance et décrémente sous condition d'un solde positif. Les contraintes d'engagement bornent aussi `remainingSessions` entre zéro et `sessionCount`. [Migration des débits](../../apps/api/prisma/migrations/20261013113000_course_contract_debits/migration.sql) · [Service des droits](../../apps/api/src/services/sessionRights.js)

Les unicités empêchent deux offres pour la même formule et période d'une saison, et deux engagements pour le même cavalier, la même saison et la même période. La compatibilité entre périodes d'engagement, offre et dates relève également des services. Les clés étrangères individuelles décrivent l'existence des ressources référencées. [Service des contrats](../../apps/api/src/services/contractService.js)

## Relations

```
utilisateurs(#id, email UNIQUE, mot_de_passe_hash, version_session, prénom, nom, téléphone?, rôle, banni, banni_le?, anonymisé_le?)

familles(#id, utilisateur_id UNIQUE → utilisateurs(id), plan_abonnement_id? → plans_abonnement(id), quota_séances)

cavaliers(#id, famille_id → familles(id), prénom, nom, date_naissance?, niveau,
          déclaration_médicale_le?, certificat_médical_statut, certificat_médical_expire_le?, motif_refus_médical?,
          licence_url?, licence_numéro?, licence_statut, licence_expire_le?, motif_refus_licence?)

chevaux(#id, nom, race?, année_naissance?, photo_url?, statut, niveau_min, niveau_max,
        charge_hebdo_max, seuil_alerte_heures)
        -- charge hebdo courante : dérivée des affectations de la semaine (ADR 010)

affinités_chevaux(#id, cavalier_id → cavaliers(id), cheval_id → chevaux(id), affinité,
                  UNIQUE(cavalier_id, cheval_id))

espaces(#id, nom UNIQUE, type, capacité?)

carnets_santé(#id, cheval_id → chevaux(id), auteur_id? → utilisateurs(id), type, notes, survenu_le)

cours(#id, titre, description?, moniteur_id → utilisateurs(id), espace_id → espaces(id),
      début_le, fin_le, capacité, niveau_min, niveau_max, statut,
      règle_récurrence?, fin_récurrence?, cours_parent_id? → cours(id))

inscriptions_cours(#id, cours_id → cours(id), cavalier_id → cavaliers(id), cheval_id? → chevaux(id),
                   présence, cheval_attribué_le?, UNIQUE(cours_id, cavalier_id))

événements(#id, titre, description?, type, début_le, fin_le, capacité, prix_centimes, lieu?)

inscriptions_événements(#id, événement_id → événements(id), cavalier_id → cavaliers(id), statut,
                        UNIQUE(événement_id, cavalier_id))

plans_abonnement(#id, nom UNIQUE, description?, prix_centimes, séances_par_semaine, actif)

règles_réduction(#id, libellé, description?, pourcentage, min_cavaliers?, actif)

factures(#id, famille_id → familles(id), numéro UNIQUE, statut, émise_le?, échéance_le?,
         total_centimes, payée_le?, identité_facturation_JSON?)

lignes_facture(#id, facture_id → factures(id), libellé, quantité, prix_unitaire_centimes, total_centimes)

incidents(#id, déclarant_id → utilisateurs(id), cours_id? → cours(id), cheval_id? → chevaux(id),
          cavalier_id? → cavaliers(id), gravité, description, statut, survenu_le, résolu_le?)

missions_bénévolat(#id, titre, description?, début_le, fin_le?, places)

inscriptions_bénévolat(#id, mission_id → missions_bénévolat(id), utilisateur_id → utilisateurs(id),
                       UNIQUE(mission_id, utilisateur_id))

conversations(#id, sujet?)

participants_conversation(#id, conversation_id → conversations(id), utilisateur_id → utilisateurs(id),
                          dernier_lu_le?, UNIQUE(conversation_id, utilisateur_id))

messages(#id, conversation_id → conversations(id), expéditeur_id → utilisateurs(id), contenu, envoyé_le)

notifications(#id, utilisateur_id → utilisateurs(id), type, titre, corps?, lien_url?, lu_le?)

préférences_notification(#id, utilisateur_id → utilisateurs(id), type, email_activé, in_app_activé,
                         UNIQUE(utilisateur_id, type))

inscriptions_newsletter(#id, email UNIQUE, consenti_le)

jetons_rafraîchissement(#id, utilisateur_id → utilisateurs(id), jeton_hash UNIQUE, famille_id,
                        expire_le, révoqué_le?, user_agent?, ip?)

jetons_réinitialisation(#id, utilisateur_id → utilisateurs(id), jeton_hash UNIQUE, expire_le, utilisé_le?)
```

## Diagramme logique

```mermaid
erDiagram
    utilisateurs ||--o| familles : "utilisateur_id UNIQUE"
    plans_abonnement |o--o{ familles : "plan_abonnement_id"
    familles ||--o{ cavaliers : "famille_id"
    familles ||--o{ factures : "famille_id"
    factures ||--|{ lignes_facture : "facture_id"

    cavaliers ||--o{ affinités_chevaux : "cavalier_id"
    chevaux ||--o{ affinités_chevaux : "cheval_id"
    chevaux ||--o{ carnets_santé : "cheval_id"
    utilisateurs |o--o{ carnets_santé : "auteur_id"

    utilisateurs ||--o{ cours : "moniteur_id"
    espaces ||--o{ cours : "espace_id"
    cours |o--o{ cours : "cours_parent_id"
    cours ||--o{ inscriptions_cours : "cours_id"
    cavaliers ||--o{ inscriptions_cours : "cavalier_id"
    chevaux |o--o{ inscriptions_cours : "cheval_id?"

    événements ||--o{ inscriptions_événements : "événement_id"
    cavaliers ||--o{ inscriptions_événements : "cavalier_id"

    utilisateurs ||--o{ incidents : "déclarant_id"
    missions_bénévolat ||--o{ inscriptions_bénévolat : "mission_id"
    utilisateurs ||--o{ inscriptions_bénévolat : "utilisateur_id"

    conversations ||--|{ participants_conversation : "conversation_id"
    utilisateurs ||--o{ participants_conversation : "utilisateur_id"
    conversations ||--o{ messages : "conversation_id"
    utilisateurs ||--o{ messages : "expéditeur_id"

    utilisateurs ||--o{ notifications : "utilisateur_id"
    utilisateurs ||--o{ préférences_notification : "utilisateur_id"
    utilisateurs ||--o{ jetons_rafraîchissement : "utilisateur_id"
    utilisateurs ||--o{ jetons_réinitialisation : "utilisateur_id"
```
