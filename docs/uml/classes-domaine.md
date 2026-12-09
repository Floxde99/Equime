# UML — Diagramme de classes du domaine

Depuis l'ADR 056, `StripeCheckoutRecovery` rattache une vérification réussie à `StripeCheckoutAttempt` et à son auteur `User`. `paymentService` exige l'acteur authentifié, relit son éligibilité et écrit les effets/journal dans la transaction financière. Le contrôleur ne prend pas l'auteur dans le corps client. La projection d'historique masque les noms des auteurs anonymisés et ne publie pas les paramètres Stripe. Voir [ADR 056](../adr/056-journal-des-verifications-stripe.md).

Depuis l'ADR 055, `StripeCheckoutAttempt` représente une intention Checkout immuable liée à une facture et éventuellement une échéance. `checkoutAttempt` prépare, valide et associe cette intention ; `paymentService` orchestre les deux transactions, le webhook et la reprise explicite par lecture Stripe. Le règlement reste la responsabilité d'`installmentService` ; une tentative seule ne crée ni encaissement ni droit aux séances. Ce modèle persistant ne constitue pas en lui-même une preuve de programmation objet métier. Voir [ADR 055](../adr/055-tentatives-stripe-durables.md).

Depuis l'ADR 050, `eventReadiness` rassemble la validation de l'organisation pour catalogue et opérations. Les services d'inscription et d'attribution relisent cet état à la frontière transactionnelle, sans le stocker comme nouveau booléen métier. Le catalogue public utilise une projection sans les données internes du responsable ; les seeds réutilisent les contrôles de ressources et l'émission transactionnelle de facture. Voir [ADR 050](../adr/050-evenements-prets-et-demonstration.md).

Depuis l'ADR 049, un événement référence facultativement un responsable utilisateur et un espace ; les nouveaux stages exigent les deux. `eventScheduling` contrôle les ressources avec le planning des cours et partage les plages quotidiennes de travail des chevaux. Le moniteur consulte uniquement ses événements ; la notification de réattribution utilise ce responsable actif, avec repli administration. Les historiques inconnus restent distincts d'une définition complète. Voir [ADR 049](../adr/049-ressources-des-stages.md).

Depuis l'ADR 048, le service de statut publie une intention persistante dans la transaction, puis un worker réutilise les services d'attribution sous les verrous métier. `HorseReassignmentTask` est un support technique de reprise, distinct des inscriptions et de leur quota. Le résultat et la notification sont enregistrés ensemble. Le worker attend la transaction engagée à l'arrêt. L'invalidation du cache après commit reste un effet séparé. Voir [ADR 048](../adr/048-reattribution-apres-indisponibilite.md).

Depuis l'ADR 047, `Cheval.chargeHebdo` représente une valeur calculée pour la semaine locale considérée depuis ses affectations datées, pas le compteur SQL historique. Le contrôle d'une proposition répartie sur plusieurs semaines vérifie chacune séparément. Voir [ADR 047](../adr/047-charge-des-chevaux-par-semaine.md).

## Extension du 14 octobre 2026 — objet valeur d'identité de facture

```mermaid
classDiagram
    class InvoiceIdentity {
        -Object value
        +constructor(value)
        +capture(recipient, issuer, issuedAt)$ InvoiceIdentity
        +toJSON() Object
    }
    Invoice "1" *-- "0..1" InvoiceIdentity : identité à émission
```

Cette classe réelle de `packages/shared/src/invoiceIdentity.js` valide le format et encapsule l'identité par champ privé `#value` et copies défensives. La composition désigne le document JSON persisté, réhydraté à la lecture ; Prisma ne persiste pas une instance JavaScript. Les services transactionnels orchestrent l'émission, l'objet valeur protège son propre état. Il complète le modèle historique de services ci-dessous et constitue une preuve POO métier partielle, sans garantir la compétence CDA complète. Voir [ADR 043](../adr/043-identite-figee-des-factures.md).

## Extension du 13 octobre 2026 — remboursement de stage

```mermaid
classDiagram
    class InvoiceRefund {
        +String id
        +String invoiceId
        +Int amountCents
        +Date occurredOn
        +String reference
        +String recordedById
        +DateTime createdAt
    }
    Invoice "1" --> "0..1" InvoiceRefund : conserve
    User "1" --> "0..*" InvoiceRefund : consigne
```

`eventService.recordStageRefund` enregistre une opération déjà réalisée, sous verrou événement puis facture. La facture initiale reste payée ; une réinscription après remboursement produit une autre facture. Ce diagramme complète le modèle historique ci-dessous sans prétendre que toutes ses opérations anciennes sont encore actuelles. Voir [ADR 024](../adr/024-registre-des-remboursements-manuels.md).

> Livrable Phase 1, **aligné sur le code livré** (Phase 7). Vue objet du domaine métier
> (indépendante de la persistance — voir `docs/merise/` pour les modèles de données).
> Les entités ne portent que des **données** ; les comportements sont portés par les
> **services** (`<<service>>`), avec les noms réels des fonctions de `apps/api/src/services/`.
> Ce choix est expliqué en fin de document.

```mermaid
classDiagram
    direction LR

    class Utilisateur {
        +String id
        +String email
        +String prénom
        +String nom
        +Role rôle
        +Boolean banni
        +Int versionSession
    }

    class Famille {
        +String id
        +Int quotaSéances
    }

    class Cavalier {
        +String id
        +String prénom
        +Date? dateNaissance
        +NiveauCavalier niveau
        +StatutDocument certificatMédical
        +Date? déclarationMédicaleLe
        +Date? certificatMédicalExpireLe
        +StatutDocument licence
        +String? numéroLicence
    }

    class Cheval {
        +String id
        +String nom
        +StatutCheval statut
        +NiveauCavalier niveauMin
        +NiveauCavalier niveauMax
        +Float chargeHebdo(semaine) // dérivée, ADR 010
        +Float chargeMax
    }

    class Affinité {
        +TypeAffinité type
    }

    class Espace {
        +String id
        +String nom
        +TypeEspace type
        +Int capacité
    }

    class Cours {
        +String id
        +String titre
        +DateTime débutLe
        +DateTime finLe
        +Int capacité
        +StatutCours statut
        +RègleRécurrence? récurrence
    }

    class InscriptionCours {
        +StatutPrésence présence
        +DateTime? chevalAttribuéLe
    }

    class ServiceAttribution {
        <<service>>
        +levelFit(niveau, cheval) Adéquation
        +scoreRiderHorse(cavalier, cheval, affinité) Int
        +rankCandidateHorses(cavalier, chevaux) Candidat[]
        +simulateHorseAssignments(cours, inscriptions) Résultat
        +assignHorsesForSession(coursId) Résultat
        +runCompatibilityAudit() Rapport
        +overrideAssignedHorse(coursId, inscriptionId, chevalId)
    }

    class Événement {
        +String id
        +TypeÉvénement type
        +Int prixCentimes
        +Int capacité
        +PlageHoraire[] dailyWorkPeriods
    }

    class InscriptionÉvénement {
        +StatutInscription statut
    }

    class PlanAbonnement {
        +String nom
        +Int prixCentimes
        +Int séancesParSemaine
    }

    class RègleRéduction {
        +Int pourcentage
        +Int? minCavaliers
    }

    class Facture {
        +String numéro
        +StatutFacture statut
        +Int totalCentimes
        +String? stripeCheckoutSessionId
    }

    class LigneFacture {
        +String libellé
        +Int quantité
        +Int totalCentimes
    }

    class ServiceFacturation {
        <<service>>
        +generateSubscriptionInvoices() Facture[]
        +applyBestDiscount(prix, nbCavaliers, règles) Int
        +sendInvoice(factureId) Facture
        +remindInvoice(factureId) Facture
        +markInvoicePaidFromPayment(factureId) Facture
    }

    class Incident {
        +Gravité gravité
        +StatutIncident statut
    }

    class Conversation {
        +String? sujet
    }

    class Message {
        +String contenu
        +DateTime envoyéLe
    }

    class Notification {
        +TypeNotification type
        +DateTime? luLe
    }

    class JetonRafraîchissement {
        +String hash
        +String familleId
        +DateTime expireLe
        +DateTime? révoquéLe
    }

    class ServiceJetons {
        <<service>>
        +issueTokenPair(utilisateur) PaireJetons
        +rotateRefreshToken(jeton) PaireJetons
        +revokeFamily(familleId) void
        +isBlacklisted(payload) Boolean
    }

    class Error {
        <<built-in>>
        +String message
    }

    class AppError {
        +Int statusCode
        +String code
        +Boolean isOperational
        +badRequest(message)$ AppError
        +unauthorized(message)$ AppError
        +forbidden(message)$ AppError
        +notFound(message)$ AppError
        +conflict(message)$ AppError
    }

    class ApiError {
        <<front>>
        +Int status
        +String code
    }

    Error <|-- AppError
    Error <|-- ApiError

    Utilisateur "1" --> "0..1" Famille : possède
    Famille "1" --> "1..*" Cavalier : compte
    Famille "0..*" --> "0..1" PlanAbonnement : souscrit
    Cavalier "1" --> "0..*" Affinité
    Affinité "0..*" --> "1" Cheval
    Cours "1" --> "0..*" InscriptionCours
    InscriptionCours "0..*" --> "1" Cavalier
    InscriptionCours "0..*" --> "0..1" Cheval : monté par
    Cours "0..*" --> "1" Espace : se déroule dans
    Cours "0..*" --> "1" Utilisateur : encadré par
    Cours "0..*" --> "0..1" Cours : occurrence de
    Événement "1" --> "0..*" InscriptionÉvénement
    InscriptionÉvénement "0..*" --> "1" Cavalier
    Famille "1" --> "0..*" Facture
    Facture "1" --> "1..*" LigneFacture
    Conversation "1" --> "0..*" Message
    Conversation "1" --> "2..*" Utilisateur : réunit
    Utilisateur "1" --> "0..*" Notification
    Utilisateur "1" --> "0..*" JetonRafraîchissement
    Incident "0..*" --> "0..1" Cheval : concerne
    Incident "0..*" --> "0..1" Cavalier : concerne

    ServiceAttribution ..> Cours
    ServiceAttribution ..> Cheval
    ServiceAttribution ..> Affinité
    ServiceFacturation ..> Facture
    ServiceFacturation ..> RègleRéduction
    ServiceJetons ..> JetonRafraîchissement
```

## Notes de conception

### Un domaine « anémique », choisi et assumé

Les entités sont de simples structures de données (objets renvoyés par Prisma) ; toute
la logique vit dans des **services**. Martin Fowler appelle ce style un *modèle de
domaine anémique*, par opposition à un *modèle riche* où chaque entité porte ses règles
(`cheval.estÉligible()`). C'est un choix délibéré :

- les objets manipulés sont ceux de Prisma : les enrichir de méthodes imposerait une
  couche de conversion à chaque lecture ;
- l'architecture en couches d'Express (route → validation → contrôleur → service) place
  naturellement les règles dans les services ;
- les règles clés sont des **fonctions pures** (`scoreRiderHorse`, `levelFit`,
  `applyBestDiscount`, `expandWeeklyRecurrence`), testables sans base de données.

Où se trouvent les comportements qu'un modèle riche aurait portés :

| Responsabilité (modèle riche) | Fonction réelle |
|---|---|
| `Cheval.estÉligible()`, `niveauCompatible()` | `horseAssignment.isEligibleHorse`, `levelFit` (ADR 009) |
| `Cavalier.documentsValides()` | `lib/riderDocuments.assertRiderDocumentsApproved` |
| `Cours.duréeHeures()`, `expanserRécurrence()` | `durationHoursFromRange`, `recurrence.expandWeeklyRecurrence` |
| `Famille.réductionApplicable()` | `pricing.applyBestDiscount` |
| `Facture.émettre()`, `marquerPayée()` | `billingService.sendInvoice`, `markInvoicePaidFromPayment` |
| `JetonRafraîchissement.estValide()` | `tokenService.rotateRefreshToken` |
| `Utilisateur.peutAccéder()` | middlewares `requireAuth` / `requireRole` |

### Ce qui relève réellement de l'objet

- **Héritage** : `AppError extends Error` (API) et `ApiError extends Error` (front).
- **Méthodes de fabrique statiques** : `AppError.notFound()`, `AppError.conflict()`… Un seul
  constructeur, des fabriques qui nomment l'intention et fixent le code HTTP.
- **Polymorphisme** : le gestionnaire d'erreurs traite toute `AppError` de la même façon
  (code et message maîtrisés) et toute autre erreur comme un bug (500 générique).
- **Encapsulation par module** : chaque module n'exporte que son interface publique ; les
  détails (`isEligibleHorse`, `rotateRefreshTokenUnlocked`, la garde `inflightRotations`)
  restent privés au module.
- **Responsabilité unique** : une couche, un rôle ; aucun service ne connaît `req`/`res`.

### Autres points

- Les services (`<<service>>`) sont sans dépendance à Express et orchestrent les écritures
  dans `prisma.$transaction` quand plusieurs tables changent ensemble.
- Les énumérations (`Role`, `NiveauCavalier`, `StatutCheval`…) sont définies une seule fois
  dans `packages/shared/src/constants.js` et réutilisées par le front, l'API et Prisma.
