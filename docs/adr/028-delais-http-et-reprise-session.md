# ADR 028 — Délais HTTP et reprise de session

## Contexte

Les appels du navigateur pouvaient rester en attente sans limite. Une erreur réseau ou un HTTP 503 pendant le refresh était assimilé à une session expirée. Au chargement initial, cette erreur renvoyait vers la connexion plutôt que de proposer une reprise.

La trace de l'échec de souscription desktop du lot précédent montre une création de calendrier réussie (201), reçue après environ 4,56 secondes. L'interface attendait encore sa mise à jour à l'échéance du test. Cette observation ne permet pas d'attribuer la latence au refresh, à PostgreSQL ou au rendu.

## Décision

Le client HTTP borne la requête et la lecture du corps : 15 secondes pour le JSON et le refresh, 60 secondes pour un upload, 120 secondes pour un export binaire. Il annule le transport et nettoie son timer. Une interruption de mutation signale que l'écriture a pu réussir et demande de vérifier avant de réessayer ; aucun rejeu automatique n'est ajouté pour les erreurs réseau ou délais dépassés.

Le refresh conserve le token en mémoire sur les erreurs temporaires, les réponses invalides et `REFRESH_RACE`. Les refus définitifs 401/403 continuent à terminer la session. Une réponse réussie doit contenir un token non vide, un identifiant utilisateur textuel non vide et un rôle reconnu. Le refresh reste partagé entre les appels concurrents et protégé contre une réponse d'une ancienne session.

Au chargement initial, une erreur récupérable affiche un message et « Réessayer la connexion ». Le cookie reste httpOnly ; aucun token n'est écrit dans un stockage persistant. Le rejeu existant après `TOKEN_EXPIRED` reste limité à une fois, après un refresh réussi.

## Validation et limites

Les tests unitaires couvrent les délais pendant les en-têtes et le corps, l'annulation du transport, le nettoyage des timers, l'ambiguïté d'une mutation, les réponses de session invalides et l'absence de déconnexion/rejeu sur panne temporaire. Le test navigateur injecte un seul HTTP 503 au refresh puis vérifie la reprise avec le vrai cookie de test, sur desktop et mobile.

La suite frontend passe 118 tests. La suite navigateur complète passe 20 tests sur 20 le 14 octobre 2026, après correction d'une course du harnais : navigation vers la connexion avant la fin du logout. Le helper attend désormais le HTTP 204 et l'écran Connexion. Les assertions métier, délais et reprises sont conservés.

Un délai navigateur n'annule pas une transaction déjà exécutée par le serveur. Une rotation dont la réponse est perdue peut encore nécessiter une reconnexion. Ce lot améliore la gestion de l'attente et de l'erreur ; il ne résout ni ne démontre la cause de la latence intermittente. Aucun changement de backend, de migration ou de délai du harnais navigateur n'est nécessaire.
