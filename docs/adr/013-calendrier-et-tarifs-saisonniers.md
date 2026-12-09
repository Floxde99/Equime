# ADR 013 — Calendrier du club et tarifs par période et par cavalier

Date : 12 octobre 2026, complété le 13 octobre 2026 pour les échéanciers. Mise en œuvre locale du calendrier et du catalogue ; raccordement aux contrats et réservations encore en cours.

## Contexte

Les règles métier confirmées remplacent le modèle historique d'une formule unique par famille et d'un quota `séances par semaine × 4` :

- Une formule et des droits sont associés à chaque cavalier inscrit.
- La famille reçoit une facturation groupée, avec les réductions configurées.
- L'engagement annuel est distinct de son paiement en dix ou trois fois.
- L'engagement trimestriel suit l'un des trois trimestres du club.
- La saison court de septembre à juin, hors vacances scolaires ; les rattrapages restent dans la même saison.
- Pour Marseille, la zone B est utilisée pour l'instant. La zone et les dates restent configurables.

Les trimestres ne possèdent pas de bornes nationales uniformes à déduire des vacances. Les anciens montants ne prouvent pas le tarif annuel ou trimestriel et ne doivent pas être convertis implicitement.

## Options

1. Multiplier le prix et le quota historiques par un nombre fixe de mois ou de semaines : rejeté, car cela inventerait les tarifs et les droits.
2. Hardcoder chaque saison : rejeté, car les dates du club, les vacances et les fermetures changent.
3. Déclarer un calendrier et des offres explicitement validés par le club avant création des contrats : retenu.

## Décision appliquée

`SchoolSeason` contient le nom, la zone scolaire, les dates civiles de début et de fin et la date de publication. `SchoolTerm` contient trois périodes continues couvrant cette saison. Les deux premières fins de trimestre sont saisies ; les débuts suivants et la fin du troisième sont dérivés des dates civiles déjà validées.

`SchoolClosure` contient le premier jour fermé inclus et le jour de reprise exclu. PostgreSQL stocke ces dates avec le type `DATE`. L'API retourne des chaînes `AAAA-MM-JJ`, sans transformation suivant le fuseau du navigateur. Les horaires de réservation sont ramenés au jour civil `Europe/Paris` pour appliquer ce calendrier (ADR 015).

`SeasonOffer` associe une formule au calendrier et à une période : `0` pour l'engagement annuel, `1` à `3` pour un trimestre. Le tarif total et le nombre exact de séances sont saisis par le club, pour un cavalier. La cadence `sessionsPerWeek` décrit la formule, sans générer implicitement quatre semaines de droits. Les montants historiques de `SubscriptionPlan.priceCents` ne sont pas utilisés pour ces offres.

Les saisies sont validées par Zod aux frontières HTTP, avec des contraintes SQL pour les valeurs élémentaires. Les écritures sont réservées aux administrateurs. Le remplacement d'un brouillon est atomique et conserve les tarifs ; leur clé `(seasonId, planId, period)` empêche les doublons.

La publication nécessite un calendrier avec trois trimestres, au moins une fermeture et un tarif actif, ainsi que la confirmation explicite de sa vérification. Les calendriers publiés et leurs tarifs sont figés. Un verrou transactionnel PostgreSQL empêche deux publications simultanées couvrant les mêmes dates. Les brouillons sont exclus du catalogue public, ainsi que les saisons terminées et les offres dont la formule est désactivée.

`SchoolPaymentSchedule` conserve les dates civiles de paiement en trois ou dix fois, décidées par le club. La validation impose le nombre exact de dates, leur existence, leur unicité et leur ordre chronologique. La contrainte SQL vérifie aussi la cardinalité du tableau et l'absence de date nulle. La publication d'une offre annuelle nécessite les deux échéanciers ; une saison ne proposant que des engagements trimestriels nécessite les trois dates trimestrielles. Les paiements ne renouvellent aucun droit et leurs dates ne modifient pas les périodes d'engagement.

L'interface permet de préparer dix mois depuis une première date choisie explicitement. Pour une date au 31, les mois courts sont bornés à leur dernier jour et les mois suivants retrouvent le jour choisi. Toutes les dates préparées restent modifiables avant sauvegarde et publication. Aucun échéancier n'est déduit d'un prix historique ou ajouté automatiquement aux anciens calendriers.

## Référence des vacances

L'aide de saisie pour Marseille 2026–2027 provient du [calendrier Service Public](https://www.service-public.gouv.fr/particuliers/actualites/A18563), consulté le 12 octobre 2026. Elle comprend Toussaint, Noël, hiver, printemps et la fermeture scolaire du 7 mai. Elle remplit uniquement une liste vide et ne remplace pas des fermetures déjà saisies.

Le calendrier scolaire fait débuter les vacances après les cours du jour indiqué. L'outil propose des jours entiers de fermeture ; le club doit donc adapter ses jours d'ouverture, ses jours fériés et ses exceptions avant publication. Aucun calendrier d'une autre année n'est importé silencieusement.

## Conséquences et travaux restants

Le club dispose d'un écran de configuration persistant, avec validation, feedback, états réseau et consultation après publication. Les contrats individuels, devis et factures groupées sont implémentés ([ADR 014](014-engagements-par-cavalier-et-facture-familiale.md)). Le moteur de réservation applique leurs droits, les fermetures et l'expiration ([ADR 015](015-debits-individuels-et-limites-scolaires.md)).

Le raccordement conserve un instantané du tarif et des droits, relie chaque débit et restitution au contrat d'origine et contrôle les fermetures et l'expiration. La facture groupée comporte les échéances dont la somme conserve exactement le total en centimes. Leur encaissement individuel idempotent reste à terminer ; les anciennes opérations de génération mensuelle doivent être retirées, sans créer dix factures mensuelles indépendantes.

L'administrateur peut reprendre la configuration en brouillon, la corriger puis la republier tant qu'aucun contrat ne dépend de la saison. Cette transition retire la saison du catalogue public et utilise les mêmes verrous de publication. La souscription partage le verrou de saison ; le contrôle transactionnel refuse la reprise après création d'un contrat. Les migrations restent additives ; aucune donnée de production n'est changée.

## Validation exécutée

Vingt-sept tests API vérifient la création et les dates, le remplacement atomique du brouillon, la validation des fermetures et tarifs, les droits admin, le catalogue public, les publications concurrentes, les échéanciers et la reprise en brouillon. Six tests frontend vérifient la préparation des dix dates, les changements d'année, les mois courts, le 29 février et les dates invalides. Un parcours navigateur desktop et mobile vérifie la saisie, la sauvegarde, les échéanciers, l'interdiction de publication de modifications non enregistrées, la persistance après rechargement puis la correction et la republication. Ces preuves portent sur la configuration, pas sur les contrats ou les droits saisonniers encore à raccorder.
