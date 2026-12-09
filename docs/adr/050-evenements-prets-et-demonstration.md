# ADR 050 — Organisation des événements avant inscription et démonstration

## Défaut et comportement attendu

Les créations de stages étaient contrôlées par l'ADR 049, mais une ancienne ligne sans ressources pouvait encore recevoir une inscription et sa facture, puis échouer à l'attribution. Les seeds créaient aussi des séjours sans horaires/ressources et des inscriptions payantes sans facture liée. Une interface de création valide ne suffisait donc pas à garantir le parcours complet.

La nouvelle décision est calculée depuis les données courantes, sans drapeau persistant ni remplissage arbitraire des historiques. Un stage exige responsable actif, espace compatible, capacité et tarif valides, et plages quotidiennes valides. Les compétitions extérieures peuvent ne pas réserver de ressources internes ; leurs horaires et éventuelles ressources configurées restent contrôlés.

## Frontière serveur et transactions

`eventReadiness` centralise les défauts de configuration. Le catalogue expose `planningReady`, `registrationOpen` et un message générique ; ses projections retirent identifiants, état du responsable et détail interne des défauts. L'administration reçoit les points à compléter. Un événement complet est distingué d'un événement non organisé. La configuration du catalogue n'est pas une réservation : les conflits de ressources et de cavaliers sont toujours revérifiés au moment de l'opération.

Avant toute inscription, le parent est verrouillé, puis le mutex commun de programmation est pris. Le responsable est verrouillé en lecture partagée, puis relu avec l'espace : une suspension concurrente terminée avant la décision ne peut être ignorée. La validation précède inscription, création de facture et détachement de l'ancienne ligne d'une inscription annulée. `force` administrateur continue de concerner les documents du cavalier ; il ne contourne pas l'organisation du stage.

L'attribution automatique, les options et l'override utilisent le même contrôle. Les écritures d'attribution prennent parent → programmation → chevaux, puis le responsable avant leur validation. L'outbox de remplacement prend aussi le mutex de programmation pour un stage avant celui des chevaux ; ses verrous de tâche et sa notification atomique restent conservés. Une erreur métier clôt une demande avec intervention à prévoir, sans inventer une monture ni boucler comme une panne SQL.

Les inscriptions historiques restent consultables. Leur annulation demeure possible avant le début : facture impayée annulée, facture payée conservée pour remboursement manuel. Un échec de réinscription pour organisation incomplète ne détache ni ne recrée la facture précédente. L'administration régularise explicitement l'événement existant ; le catalogue se rouvre ensuite à la lecture suivante. Aucune migration ni correction automatique de données existantes n'est ajoutée.

## Expérience utilisateur

Le catalogue famille conserve les événements à venir avec un message compréhensible et désactive l'inscription tant qu'elle n'est pas ouverte. Le bouton « Actualiser les disponibilités » relit catalogue, cavaliers et inscriptions. La vitrine affiche aussi l'état au lieu de proposer une inscription ouverte pour un événement incomplet. L'administration distingue les ressources/horaires à compléter dans la liste et utilise son formulaire existant pour les réparer.

## Seeds et fixtures

`seed-events` prépare trois matinées dans une fermeture scolaire **déjà connue** de la saison de démonstration, avec neuf heures réellement travaillées et horaires de Marseille. En l'absence de trois jours futurs disponibles dans ces fermetures, il ne fabrique pas de stage ni le calendrier de la saison suivante. Le concours fictif utilise un dimanche et un espace de capacité suffisante, avec validation des conflits.

Le seed de recette ne crée des inscriptions que pour les cavaliers aux documents validés et aux comptes actifs, après contrôle des conflits. Les inscriptions payantes réutilisent l'émission transactionnelle de facture, avec leur lien unique et identité figée, sans appeler les notifications. Les préférences suivent la liste partagée des types. La réinitialisation dédiée efface aussi les intentions techniques de remplacement, après le garde-fou de cible locale et de confirmation.

Les fixtures nominales de tests ont désormais des ressources explicites et indépendantes, afin que les tests de finances/cavaliers ne reposent pas sur une organisation invalide. Les cas d'historique incomplet continuent de l'insérer explicitement et de vérifier son refus. Les nouvelles ressources des scénarios navigateur sont suivies dans leur nettoyage propre.

## Vérifications locales — 15 octobre 2026

Les **89 tests de régression sur quatre fichiers passent en 70,50 secondes** après intégration de la frontière. Les **18 tests ciblés sur deux fichiers passent en 26,67 secondes** : les nouveaux contrôles, absence d'écriture financière, refus de forçage, réparation, historique inchangé, annulations et suspension concurrente, ainsi que l'exécution des deux vrais seeds. Le test de suspension observe effectivement l'attente du verrou PostgreSQL avant de libérer la transaction ; il ne repose pas sur un sommeil arbitraire. Les seeds sont aussi vérifiés pour leurs ressources, leurs factures liées et le retrait d'une ancienne intention technique. Deux cas de tarif/capacité invalide sont ajoutés ensuite.

Le premier global termine **674/675** : une ancienne fixture de huit heures commençait à l'heure du lancement et traversait minuit après 16 h. La fixture est fixée le matin, sans assouplir la validation. La relance globale passe **675 tests/54 fichiers en 289,89 secondes**. Un autre départ API de deux heures et les départs des fixtures navigateur sont ensuite fixés en journée pour la même raison ; les **34 tests Phase 5 repassent en 33,14 secondes**. Aucune dépendance n'est installée ou modifiée.

Les **190 tests frontend/24 fichiers passent en 4,89 secondes**, puis en **4,48 secondes** sur le frontend final. Le nouveau navigateur ciblé passe **2/2 desktop/mobile en 28,3 secondes** : famille bloquée, réparation réelle par le formulaire admin, nouvelle inscription avec monture et facture unique, puis rechargement. Le scénario est renforcé ensuite pour vérifier la requête d'actualisation. Le build initial réussit en 2,94 secondes, puis le build final en **1,96 seconde** après messages de tarif/capacité invalides (principal 537,18 kB/gzip 161,95 kB, avertissement >500 kB conservé).

Premier global navigateur : **64/64 desktop/mobile en 6,0 minutes**. Les dix tables contrôlées ensuite (`users`, `families`, `riders`, `events`, `courses`, `horses`, `spaces`, `invoices`, `invoice_items`, `horse_reassignment_tasks`) sont vides dans PostgreSQL isolé. Après stabilisation des départs des fixtures en journée, la recette finale passe **64/64 en 5,5 minutes** ; les mêmes dix compteurs SQL sont à nouveau à zéro.

Les **16 parcours historiques sur le seed de développement passent en 49,0 secondes**, y compris inscription au stage, facture, paiement simulé, rôles, planning et santé. Les mêmes dix tables sont ensuite contrôlées vides après nettoyage automatique du seed. Aucun paiement distant ni message externe n'est utilisé. Un lanceur ESLint échoue en résolution npm (`lstat C:\\`) ; la vérification directe avec le binaire local réussit, puis le contrôle final ciblé complet réussit aussi. Les trente migrations existantes sont inchangées et ne concernent ici que PostgreSQL isolé.

## Limites

Les anciens événements restent à régulariser par le club ; leur fermeture aux nouvelles opérations prévient l'aggravation sans fabriquer d'historique. Le suivi proactif d'un responsable devenu indisponible pour des inscrits existants reste à compléter. Les contrôles locaux ne prouvent pas un déploiement Linux, une CI distante ou une validation CDA complète.
