# Jeux de démonstration — Equime

Les données de `seed.js` et `seed-recette.js` sont entièrement fictives. Les cours réguliers utilisent la saison **2026–2027 ou 2027–2028, zone B**, selon la date de référence. Ils ont lieu de septembre à juin hors vacances. Les engagements sont par cavalier avec facture familiale groupée. Les stages de vacances utilisent leurs horaires propres. La création du jeu se fait sans paiement ni e-mail distant.

Les tarifs de démonstration annuels sont 600 €, 1 100 € et 1 500 € ; les tarifs par trimestre sont 200 €, 370 € et 500 €. Ils ne sont pas les tarifs d'un club réel. La réduction fictive est de 10 % pour deux cavaliers et de 15 % à partir de trois. Les offres contiennent un nombre explicite de séances, basé pour ce jeu sur les mercredis ouverts de la saison, multiplié par la fréquence de la formule.

Le dépôt reprend les vacances officielles d’Aix-Marseille. Les fins de trimestre et les échéances des deux saisons restent des choix du club fictif. Le calendrier et les tarifs doivent être revérifiés avant d’adapter ces données à une autre saison. [Calendrier officiel 2026–2027](https://www.service-public.gouv.fr/particuliers/actualites/A18563) · [Calendrier officiel 2027–2028](https://www.legifrance.gouv.fr/loda/article_lc/LEGIARTI000054459736)

Les tests utilisent `SEED_REFERENCE_INSTANT` pour exercer octobre 2026 et octobre 2027 sans modifier l’horloge de l’API. Sans cette variable, les scripts utilisent la date d’exécution. Ils refusent avant l’effacement toute date hors des saisons connues, y compris pendant la coupure estivale. La recette manuelle place ses trois créneaux sur le premier jour de cours disponible du lundi au samedi.

Depuis l'ADR 050, le stage fictif utilise trois matinées de 9 h à 12 h dans une fermeture future connue : neuf heures de travail, avec moniteur et espace explicitement réservés. Sans trois jours disponibles dans ces fermetures, il n'est pas créé. Le concours utilise un dimanche, des ressources compatibles et une capacité de seize places. Le seed de recette n'inscrit que des cavaliers aux documents validés et des comptes actifs, sans conflit ; les inscriptions payantes possèdent une facture liée par l'émetteur transactionnel, sans notification ni paiement distant. Les préférences suivent la liste partagée et le reset dédié nettoie aussi les intentions techniques de remplacement.

## Validation sans toucher aux données de travail

Depuis la racine :

```powershell
rtk npm run test:isolated:api -- src/tests/seedSchool.test.js src/tests/seedSafety.test.js
```

Le harnais utilise PostgreSQL au port 55432 et Redis au port 56379. Il exécute successivement les deux seeds dans `equime_test`, inspecte leurs invariants et nettoie les données après les tests. Cette commande ne laisse donc pas un jeu de démonstration navigable. Ne pas lancer ce test simultanément avec les autres suites qui partagent cette base isolée.

## Exécution manuelle sur une base dédiée

Les scripts exigent `NODE_ENV=development` ou `test`, `SEED_CONFIRM_RESET=RESET_EQUI_ME_DEMO` et une cible autorisée : `equime_demo` locale au port 5432, ou `equime_test` sur 127.0.0.1 au port 55432 avec `NODE_ENV=test`. Vérifier l'instance, appliquer ses migrations et générer le client Prisma avant l'exécution. Aucune procédure ne doit pointer vers la base ordinaire de travail, un tunnel distant ou une base hébergeant des données réelles.

Le seed remplace toutes les données de la cible dédiée. Son exécution manuelle n'a pas été effectuée sur `equime_demo` pendant cette validation. La configuration Docker historique utilise une autre base : l'ancienne commande de seed automatique y est volontairement refusée.

## Parcours navigateur sur les fixtures

`rtk npm run e2e` prépare le seed de développement dans la base isolée et exécute les parcours historiques de `playwright/e2e`. Il démarre puis arrête ses propres API et frontend ; il nettoie les données seedées à la fin, y compris après échec. Le navigateur doit déjà être installé. `rtk npm run test:isolated:e2e` exécute séparément les régressions desktop/mobile avec leurs propres fixtures ; leur dernier nombre vérifié est indiqué dans le cahier de tests. Ces commandes doivent se suivre, jamais s'exécuter simultanément.

`e2e:prepare` conserve un seed dans la base isolée sans démarrer les services HTTP. Les variantes `e2e:headed` et `e2e:ui` utilisent le même harnais isolé. Leur utilisation interactive et le workflow GitHub distant n'ont pas été vérifiés pendant cette validation. Voir [ADR 022](../adr/022-parcours-historiques-sur-stack-isolee.md).

Pour une séance humaine, `rtk proxy npm run recette:locale` charge le seed et les données des six parcours du cahier de recette, démarre le site compilé et l’API avec un rôle PostgreSQL restreint, puis affiche l’adresse locale. Le navigateur s’ouvre manuellement. Le terminal attend Entrée avant l’arrêt et le nettoyage de la base. [Cahier de recette](../cahier-de-recette.md#séance-dacceptation-avec-les-utilisateurs)
