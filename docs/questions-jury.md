# Questions anticipées du jury — Equime

Préparation actualisée le 12 novembre 2026 pour le titre complet RNCP37873. Pour chaque réponse, expliquer une décision, retrouver la preuve correspondante et préciser le périmètre de la vérification. [Référentiel d’évaluation](https://www.francecompetences.fr/wp-json/api/v1/activity/export/24449/472502) · [Traçabilité](traceabilite.md) · [Cahier de tests](cahier-de-tests.md)

## Technique

1. **Pourquoi pas TypeScript ?** Le code actuel est en JavaScript : Zod valide les entrées à l'exécution, les schémas sont partagés front/back, JSDoc documente les contrats et ESLint réalise des contrôles statiques. Cela ne constitue pas une vérification TypeScript de l'ensemble du projet ; expliquer les compromis et les tests (ADR 004).
2. **Comment fonctionnent vos sessions ?** Démontrer émission JWT, rotation du refresh, détection de réutilisation, version de session persistée en SQL et révocation ciblée complétée par Redis. La fédération OAuth/OIDC n'est pas implémentée ; ne pas la confondre avec le format JWT utilisé par le projet. Voir ADR 019/045 et `tokenService.js`.
3. **Comment évitez-vous les IDOR ?** Filtrage par `familyId` / rôle dans les services ; tests T-S.4 (`phase4` / `phase5` / `core`).
4. **Attribution des chevaux ?** Score dans `horseAssignment.js` (niveau, affinités, charge, statut cheval) — tests unitaires + stages (Excel 11.2). **Règle de niveau asymétrique** (ADR 009) : un cavalier n'est jamais placé automatiquement sur un cheval exigeant un niveau supérieur ; écart découvert grâce au jeu d'essai. Le cavalier qui a le moins de chevaux possibles est servi en premier (heuristique « le plus contraint d'abord »).
5. **Cache planning ?** Chaque mutation change la révision Redis. Les lectures suivantes utilisent la révision courante et les clés sont segmentées par périmètre utilisateur et par démarrage de l’API. Une ancienne entrée expire sous cinq minutes. Après redémarrage, la première lecture recharge PostgreSQL même si une invalidation avait échoué. [Cahier de tests](cahier-de-tests.md)
6. **Paiement Stripe ?** Checkout hébergé, validation de signature par le SDK puis contrôles de cible, montant, devise, compte, mode et métadonnées ; le retour navigateur seul ne prouve pas un paiement. Intention durable avant création, reprise bornée et association vérifiée (ADR 055), auteur/effets des vérifications administratives journalisés dans la transaction (ADR 056). Les tests actuels simulent Stripe ; l'intégration réelle reste à valider.

## Sécurité & RGPD

7. **Justificatifs et santé ?** Le certificat médical n'est plus téléversé : attestation, statut et validité sont traités dans le profil, avec contrôles et journal des décisions. La licence reste un fichier protégé. Ne pas prétendre que l'absence de PDF signifie absence de données personnelles ou de données liées à la santé. Voir ADR 037/040/042 et `rgpd.md`.
8. **Suppression de compte ?** Anonymisation + conservation factures — `docs/rgpd.md` ; export portabilité JSON depuis « Mon compte ».
9. **Rate limiting ?** Compteurs Redis et comportement fail-closed sur l'authentification. La confiance accordée au proxy doit correspondre aux relais réellement déployés, avec API non exposée en contournement : une valeur `trust proxy` dans le code ne prouve pas à elle seule que l'IP client est correcte en production.
10. **Headers / HSTS ?** Présenter les configurations Helmet, CSP et proxy du dépôt, puis des résultats observés sur la révision réellement déployée. Les anciennes mentions de validation du 23 septembre ne prouvent pas ces garanties sur le worktree actuel ; aucun nouveau contrôle de production n'est revendiqué.

## Méthode & qualité

11. **Organisation Git ?** Le workflow cible `develop` pour la préproduction et `main` pour la production, avec environnement d'approbation configuré. Présenter l'historique et les pratiques effectivement suivies ; les lots de fiabilisation locaux non commités ne sont pas des versions déployées ou des PR fusionnées.
12. **Traçabilité exigences → tests ?** `docs/traceabilite.md` + backlog MoSCoW + cahiers de tests / recette.
13. **CI ?** Le workflow configure Node 22/Linux, lint/format, tests d'outillage, audit des dépendances, tests API avec couverture, tests frontend, build et deux suites navigateur, puis déploiement conditionnel. Distinguer cette configuration des exécutions locales Windows/Node 24 et d'un workflow distant effectivement réussi. Les effectifs historiques E2E-1–13 ne décrivent plus toute la recette actuelle.

## Métier

14. **Règles de facturation ?** Engagement par cavalier à l'année ou sur un des trois trimestres scolaires, facture familiale groupée et réductions éventuelles. Le paiement en trois ou dix échéances ne transforme pas le forfait annuel en abonnement mensuel. Les droits aux séances et les paiements restent distincts ; anciennes routes mensuelles retirées. Voir ADR 016/017 et services de contrats/échéances.
15. **Cours récurrents ?** `recurrence.js` — génération des occurrences ; annulation séance ≠ série.
16. **Documents bloquants ?** Le serveur contrôle le statut et la validité de la déclaration de santé ainsi que de la licence. Le club peut utiliser le forçage réservé à l’administration dans les parcours prévus. Expliquer l’écart entre l’attestation conservée par Equi Me et le document original consulté par le club. [Minimisation et données conservées](rgpd.md)

## Conformité & veille

17. **Où est le NoSQL ?** Redis : compteurs de rate limiting avec script Lua atomique, liste noire ciblée des JWT et cache du planning. Montrer structures de clés, accès et expirations. La révocation globale durable utilise aussi la version de session SQL ; la présence de Redis ne prouve pas à elle seule tous les critères de maîtrise des accès NoSQL.
18. **Votre code est-il orienté objet ?** Une grande partie du domaine utilise des services et fonctions. `InvoiceIdentity` est un exemple concret d'objet valeur métier : état privé, construction validée, capture de l'identité à l'émission et copies défensives à la sérialisation. Montrer son utilisation et ses tests. L'héritage technique d'`AppError`, la présence de modèles Prisma ou d'un diagramme ne suffisent pas à déclarer tous les critères de POO métier satisfaits ; voir ADR 043 et `uml/classes-domaine.md`.
19. **Éco-conception ?** Présenter les choix réellement implémentés et des mesures reproductibles avec date, URL/révision et protocole. Les chiffres historiques d'EcoIndex ne sont pas des mesures du worktree actuel. Le 9 novembre, le build avec `NODE_ENV=production` explicite produit un principal de 384,95 kB (gzip 120,62 kB), tandis qu'un build précédent dans un autre environnement produisait 557,50 kB. Le candidat doit expliquer cette différence de protocole avant toute comparaison ; ni le poids seul ni l'absence d'avertissement de bundle ne mesurent l'expérience utilisateur.
20. **Quelle veille sécurité ?** Relier chaque avis aux versions et chemins d'exécution réels du projet, puis documenter priorité, correction ou exception nominative/datée. Le lot 061 fournit un exemple du 9 novembre : présence des paquets vérifiée dans l'image, conditions différentes des avis proxy-addr/Multer et chemin de décompression body-parser pertinent, puis mises à jour autorisées et audit production sans exception. Les six anciennes exceptions ont été retirées ; les alertes de l'outillage restent distinctes. La suite API finale passe 772 tests et le conteneur corrigé passe SIGTERM/reprise ; cela ne prouve ni un audit réseau ni une mise en production. Les anciennes analyses de versions ou d'atteignabilité ne valent pas automatiquement pour le lockfile actuel.
21. **Mentions légales ?** Les pages et variables d'instance existent, mais leur présence ne prouve pas l'exactitude des coordonnées, des mentions ou de leur qualification juridique. Vérifier la configuration réelle du club et les sources officielles applicables avant une exploitation ; ne pas présenter les valeurs de démonstration comme des informations d'entreprise.
22. **Différence tests d'intégration, système, acceptation ?** Composants ensemble (Supertest + vraie base) / application déployée (Playwright sur la stack) / recette en préproduction validée par le commanditaire.

## Évolution SaaS (ADR 010)

23. **Plusieurs clubs ?** L'architecture documente une instance par club avec base, fichiers et configuration distincts. Une base partagée avec `tenantId`/RLS n'est pas implémentée. L'isolation opérationnelle, les sauvegardes et la capacité d'exploitation doivent être démontrées ; aucun nombre de clubs ou verdict commercial n'est déduit des seuls tests locaux.
24. **Pourquoi ne plus stocker le certificat médical ?** Le choix actuel limite les fichiers collectés : la famille atteste et le club vérifie l'original, tandis que l'application conserve des états et dates. Expliquer cette minimisation sans en déduire automatiquement une qualification juridique ou une exemption de contraintes d'hébergement ; ce point nécessite une analyse adaptée au traitement réel.
25. **Quel compte Stripe est utilisé ?** Le serveur passe l'option `stripeAccount` lorsque le compte Connect est configuré, et contrôle le compte des webhooks. Sans cette option, il utilise le compte porté par sa clé API. Montrer la configuration attendue et les tests de routage, sans prétendre qu'un compte bancaire réel a été vérifié ou relié durant les recettes simulées.
26. **Vos factures sont-elles conformes ?** Démontrer les garanties implémentées : identité/taux figés, adresse ou opposition explicite, paiements par échéance, remboursement manuel et exports. Les coordonnées réelles d'émetteur, les avoirs, la conservation et les obligations applicables restent à vérifier. Un CSV ou un PDF valide techniquement n'est pas une preuve de conformité comptable/juridique complète.
27. **Et si le serveur est perdu ?** Partir d’une paire publiée et de son manifeste. Récupérer et déchiffrer les archives, vérifier leurs empreintes, les restaurer sur une base et un volume neufs, rétablir les droits d’exécution et vérifier un parcours métier. La recette locale retrouve une photo et son lien en base et permet un nouveau téléversement. Les 46 secondes mesurées commencent avec les archives déjà validées. La récupération chez le fournisseur hors site et la bascule du trafic restent à exercer. [Rapport de reprise](preuves/2026-11-12-reprise-applicative/README.md)

28. **Comment prouvez-vous la traçabilité d'une reprise Stripe ?** Auteur issu de la session authentifiée, administrateur actif relu sous verrou, session relue chez Stripe puis association/règlement/journal dans une transaction. Un test provoque un vrai refus SQL du journal : tout est annulé localement, sans confirmation de paiement. Deux vérifications concurrentes conservent deux auteurs mais un seul encaissement. Voir ADR 056 ; Stripe y reste simulé.

29. **Comment garantir que la photo référencée par SQL est dans la sauvegarde ?** Expliquer qu’une ancienne référence peut rester dans le dump si le fichier est supprimé avant l’archive. Le club a choisi une courte maintenance. Le producteur attend la fin de l’API et de ses tâches avant de capturer le SQL et les fichiers. La recette impose un verrou pendant un vrai remplacement, observe SIGTERM, libère la ligne puis retrouve la photo dans la paire restaurée. Les autres écrivains PostgreSQL doivent être suspendus pendant la fenêtre. [Recette du remplacement de photo](preuves/2026-11-12-sauvegarde-photo/README.md)

30. **Que se passe-t-il si le club modifie un devis en cours de lecture ?** La confirmation recalcule et compare le total et l’empreinte. Une différence déclenche HTTP 409 sans engagement ni facture. Le formulaire conserve les choix et actualise le catalogue. Si la lecture du catalogue échoue, la famille peut réessayer. Le cas vérifie ensuite la création des deux engagements et d’une seule facture au nouveau montant. [Recette du devis](preuves/2026-11-12-devis-modifie/README.md)

## Pièges à préparer

- Différence **préprod** vs **prod** (ports, Basic Auth éventuel préprod, compose + Caddy TLS).
- Limites connues : abonnements Stripe récurrents / SEPA hors v1 (Checkout one-shot livré) ; pas de WebSocket ; pas de PWA (Excel 4.7) ; KPIs sans ML (Excel 5.1).
- **Paiement** : aucune CB dans React ; confirmation via webhook signé ; carte test `4242…` ; bandeau « Mode test ».
- **Menu mobile.** Montrer l’ouverture au clavier, le bouclage du focus et la fermeture avec Échap. L’essai à 320 px couvre aussi la navigation vers une autre page et le passage à la barre latérale desktop. [Recette du menu](preuves/2026-11-13-menu-mobile/README.md)

## Questionnaire professionnel blanc — 30 minutes

Lire en anglais les sections *SQL Dump* et *Restoring the Dump* avant l’exercice. Garder la documentation ouverte hors ligne ou imprimée pendant la simulation. Répondre aux deux choix uniques puis rédiger deux réponses courtes en anglais. [Documentation PostgreSQL 17](https://www.postgresql.org/docs/17/backup-dump.html) · [Format de l’épreuve, page 4 du RE](https://www.francecompetences.fr/wp-json/api/v1/activity/export/24449/472502)

1. Quel outil sert à produire le dump SQL texte d’une base PostgreSQL ? **A.** `psql` **B.** `pg_dump` **C.** `createdb`
2. Dans `psql`, quel réglage interrompt la restauration dès la première erreur SQL ? **A.** `--single-transaction` **B.** `--no-owner` **C.** `ON_ERROR_STOP=on`
3. **Why must the target database exist before running `psql -X target < dumpfile` on a dump created by default with `pg_dump source`?**
4. **How does a single transaction change the result when an error stops the restore?**

### Correction à consulter après la simulation

1. **B.** `pg_dump` peut écrire les commandes SQL qui reconstruisent une base.
2. **C.** `ON_ERROR_STOP=on` demande à `psql` de s’arrêter dès qu’une commande SQL échoue.
3. **Sample answer.** Psql needs a database to connect to. The plain dump recreates the objects and data inside that database.
4. **Sample answer.** If the transaction fails, the changes made by that restore are rolled back, so the target does not keep a partial restore.
