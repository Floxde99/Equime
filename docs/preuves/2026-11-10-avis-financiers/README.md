# Avis financiers durables — recette du 10 novembre 2026

- **API** — 783 tests réussis sur 61 fichiers en 482,36 s. Sept scénarios dédiés vérifient le retour arrière si la file refuse une écriture, la concurrence au règlement et à la transmission, la reprise après un refus ou une réservation expirée, les préférences, la relance devenue obsolète, l’anonymisation et la purge. PostgreSQL de recette a reçu 34 migrations. [Tests d’intégration](../../../apps/api/src/tests/billingNotifications.test.js)
- **Navigateur** — deux réussites au premier essai en 41,595 s sur l’interface compilée. L’émission d’une facture ponctuelle fait apparaître le mouvement financier, crée une notification pour la famille et laisse la file vide après le traitement simulé. L’API utilise un compte PostgreSQL restreint. Le harnais confirme aussi le refus des sept opérations privilégiées de l’ADR 067. [Scénario Playwright](../../../playwright/isolated/booking-session.spec.js)
- **Restauration** — deux paires sauvegardées et restaurées en 61,888 s. Les 12 tables comparées incluent une demande d’e-mail et son état de reprise. Les deux fichiers synthétiques sont vérifiés. Les compteurs de la base de recette, dont les avis en attente, sont à zéro et les bases temporaires sont supprimées. [Rapport de restauration](restauration.json)

[Mesures et empreintes des entrées de recette](recette.json)

Le prestataire de messagerie et Stripe restent simulés dans cette recette. Une acceptation par le fournisseur suivie d’une interruption avant confirmation en base peut provoquer un e-mail répété. La preuve couvre les parcours financiers décrits dans la décision technique. [ADR 068](../../adr/068-avis-financiers-durables.md)
