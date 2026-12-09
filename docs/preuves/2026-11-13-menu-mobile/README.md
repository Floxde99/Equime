# Navigation clavier du menu mobile — 13 novembre 2026

Les espaces connectés utilisent une boîte de dialogue native qui rend l’arrière-plan inactif. Le test à 320 × 568 ouvre le menu au clavier, vérifie le focus initial, le bouclage dans les deux sens et l’accès au dernier bouton par défilement. Échap, le clic extérieur et le choix d’un lien ferment le menu. Au passage à une largeur desktop, la barre latérale reçoit le focus sur le lien courant. [Comportement clavier attendu](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/)

La première exécution montre que Maj+Tab depuis le bouton de fermeture ne focalise pas le dernier bouton. Docker s’arrête ensuite pendant les régressions mobiles. Après ajout du bouclage et redémarrage de Docker, **8 cas ciblés passent en 39,473 secondes**, sur les deux projets Playwright. Les **190 tests frontend** passent également. La validation utilise Chromium et des données synthétiques locales. Les lecteurs d’écran natifs restent à tester.

```powershell
rtk proxy npm run test:isolated:e2e -- --production-web --restricted-db --grep 'menu mobile garde le focus|déconnexion, autre compte|dialogue de remboursement reste utilisable|suspendre un moniteur signale'
```
