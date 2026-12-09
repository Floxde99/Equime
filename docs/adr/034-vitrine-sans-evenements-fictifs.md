# ADR 034 — Vitrine sans événements fictifs

## Contexte

Les formules et cours affichent déjà les données API avec leurs états de chargement et d'erreur. La section événements remplaçait une liste vide par deux événements de démonstration avec dates/prix fixes, présentés comme « à venir ». Les erreurs API étaient déjà cachées par QueryState ; le défaut concernait une réponse vide réussie.

Les horaires et badges de date dépendaient du fuseau du navigateur. Les dates civiles de forfaits, converties à midi UTC sans fuseau explicite, pouvaient même être décalées d'un jour pour un visiteur à UTC+14.

## Décision

La vitrine ne fabrique plus d'événement. Une réponse vide affiche un message explicite sans lien d'inscription à un événement inexistant. Chargement et erreur/réessai restent distincts. Les événements retournés par l'API conservent la présentation existante.

Les dates et heures publiques de cours/événements sont affichées dans Europe/Paris, conformément au fuseau actuel du club. Les bornes civiles des forfaits utilisent également ce fuseau. Aucune règle de réservation, tarification ou identité visuelle n'est modifiée.

## Preuves et limites

Les 122 tests frontend passent, dont quatre nouveaux cas d'heure/date du club en été, hiver et transition. Les quatre premiers tests navigateur passent sur desktop et mobile : chargement retenu, liste vide, erreur 503 puis réessai, prix issu de la réponse, date du club depuis Los Angeles et absence de débordement horizontal du scénario. Un scénario supplémentaire à Kiritimati est ajouté pour les bornes civiles des forfaits.

Les six scénarios de vitrine réussissent dans les deux passages complets. La suite complète passe successivement 24/26 puis 25/26. Le helper de connexion retire les rechargements redondants après logout ; toutes les assertions et tous les délais sont conservés. Le dépassement de 30 secondes du parcours desktop de souscription reste ouvert à son étape finale de consultation admin. Build, lint ciblé et formatage passent. La suite n'est pas déclarée intégralement verte.

Les réponses du catalogue sont simulées dans ces nouveaux tests : elles prouvent le rendu et la reprise, pas la persistance serveur. Les ressources visuelles et textes éditoriaux restent inchangés. L'audit visuel complet, les autres écrans et une configuration de club dans un autre fuseau restent à vérifier. Aucun service distant n'est appelé.
