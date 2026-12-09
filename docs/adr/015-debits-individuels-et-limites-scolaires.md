# ADR 015 — Débits individuels et limites scolaires

Date : 13 octobre 2026. Statut : implémenté localement ; preuves dans le cahier de tests.

## Contexte

Les contrats par cavalier et les factures familiales groupées existent. Un débit sur `Family.sessionQuota` resterait incompatible avec les droits individuels : un enfant pourrait utiliser les séances d’un autre et des droits pourraient traverser les saisons. Le client demande qu’une absence annoncée avant le cours rende la séance, la place et le cheval.

Les anciennes inscriptions sont uniquement des démonstrations. Elles ne permettent pas d’identifier un contrat réellement débité ; les migrations ne doivent pas leur attribuer un crédit inventé.

## Options

1. Recopier le total des contrats sur la famille : rejeté, car cela maintient un solde transférable entre enfants.
2. Déduire le contrat au moment de l’absence : rejeté, car il peut y avoir plusieurs trimestres ou saisons et le contrat remboursé serait ambigu.
3. Conserver le contrat réellement débité sur chaque réservation et restituer ce même débit : retenu.

## Décision

`CourseEnrollment.riderContractId` conserve la source des droits. Une clé étrangère composée avec `riderId` interdit en base de référencer le contrat d’un autre cavalier. La contrainte SQL impose une source de contrat pour tout débit actif et interdit qu’une réservation libérée garde un débit actif.

Le verrou du cours protège la capacité, le doublon et la libération. Le débit du contrat utilise une mise à jour conditionnelle `remainingSessions > 0`, dans la même transaction que l’inscription. Deux cours concurrents ne peuvent pas consommer deux fois la dernière séance. Aucun quota familial ni nouvelle échéance de paiement ne crée un droit.

Le cours entier doit appartenir à une saison publiée et ne chevaucher aucune fermeture. Ses instants sont ramenés au jour civil `Europe/Paris`, indépendamment du fuseau du serveur. Une fermeture inclut son premier jour et exclut son jour de reprise ; une séance finissant exactement à minuit ne consomme pas le lendemain.

Le contrat sélectionné appartient au cavalier et à cette même saison. Son début doit précéder la séance et son expiration couvrir sa fin. Les séances restantes d’un trimestre peuvent être utilisées pour un rattrapage jusqu’à la fin de cette saison. Entre plusieurs contrats disponibles, les droits les plus anciens sont utilisés d’abord, à expiration identique. Les droits ne traversent pas la saison et ne sont pas renouvelés à chaque paiement.

L’absence avant le début ou l’annulation restitue exactement une séance au contrat mémorisé, puis libère place et cheval. Le compteur est borné au nombre initial de séances : une incohérence provoque un refus explicite et le rollback de la transaction. Une annulation de série verrouille les cours, chevaux puis contrats dans un ordre commun. Une présence excusée enregistrée après le début ne restitue pas une séance.

Le forçage gratuit autorisé au secrétariat ne débite aucun contrat et ne crée donc aucun crédit lors de l’absence. Il permet les exceptions de justificatifs et de droits, mais ne contourne ni capacité, ni statut, ni début du cours, ni calendrier scolaire.

Le catalogue de réservation est calculé par lots à partir des calendriers et contrats, sans requête par cours. Il retourne les identifiants des cavaliers éligibles ; l’interface limite les propositions au cavalier choisi. Les validations définitives restent côté serveur dans la transaction. L’accueil, la facturation et le compte affichent les soldes individuels et les dates d’utilisation, avec chargement, erreur et nouvelle tentative. Une mutation de réservation ou d’absence invalide ces soldes.

## Migration et limites

La migration ajoute la source de contrat, réinitialise l’indicateur des anciens débits familiaux de démonstration et ne crée aucun contrat ni crédit historique. Les inscriptions et présences sont conservées. Elle a été appliquée uniquement à PostgreSQL local isolé.

Les fixtures API et navigateur créent des droits individuels explicites. Les scripts de seed généraux ont leur ordre de suppression adapté aux nouvelles relations, mais leurs données mensuelles restent à remplacer avant d’être considérées comme des exemples valides du modèle final. Les anciennes routes de souscription familiale et de génération mensuelle restent également à retirer. Les paiements par échéance, la charge des chevaux par semaine et les conflits entre cours et stages restent des chantiers distincts.

Les compteurs stockent le solde courant et les réservations actives leur source ; ils ne constituent pas une comptabilité exhaustive de tous les cycles historiques de réinscription. La cadence hebdomadaire est descriptive ; le nombre exact de séances est celui configuré dans l’offre, sans générer arbitrairement quatre semaines de droits.

## Vérifications

Les tests de réservation couvrent les droits par enfant, les confirmations simultanées sur un ou plusieurs cours, les restitutions répétées, la place et le cheval libérés, les inscriptions gratuites, les annulations de série, les limites de début, les fermetures, le fuseau de Marseille, le jour de reprise, les séances débordant sur un jour fermé et les rattrapages limités à la saison. Une tentative de relier le contrat d’un autre enfant est refusée par PostgreSQL.

Le scénario navigateur vérifie une nouvelle souscription puis une réservation : le solde passe de 32 à 31 et l’absence le rend à 32 sur le contrat de cette même saison. Le parcours passe sur desktop et mobile. Les résultats exacts et dates de régression complète sont consignés dans `docs/cahier-de-tests.md`.
