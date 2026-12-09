# ADR 019 — Réinitialisation atomique et révocation durable

Date : 13 octobre 2026. Statut : implémentation locale ; preuves datées dans le cahier de tests.

## Contexte

Le lien de réinitialisation était lu avant le calcul Argon2, puis marqué utilisé sans condition. Deux requêtes pouvaient toutes deux changer le mot de passe. La révocation des sessions intervenait ensuite, séparément. Une connexion ayant déjà vérifié l'ancien mot de passe ou une rotation déjà engagée pouvait encore persister une nouvelle session.

## Décision

`User.sessionVersion` est un entier initialisé à zéro. Chaque révocation globale l'incrémente dans la même transaction que la révocation des refresh tokens. Les access tokens signés contiennent cette version ; chaque requête protégée compare la version, le rôle et l'état du compte à la ligne utilisateur courante. Les JWT antérieurs à une révocation restent inutilisables même si les entrées Redis ont disparu. Redis conserve la blacklist ciblée par JTI et le rate limiting.

La réinitialisation calcule le nouveau hash hors transaction, puis verrouille l'utilisateur. Elle consomme le lien par mise à jour conditionnelle : encore inutilisé et strictement non expiré. Une seule requête peut réussir. Elle change le hash, invalide les autres liens déjà demandés et révoque toutes les sessions dans une transaction PostgreSQL unique. Un compte suspendu ou supprimé n'est pas réactivé. L'opération n'émet pas de session : l'utilisateur se reconnecte.

L'émission de session verrouille le même utilisateur et relit son état. Une connexion transmet le hash réellement vérifié ; s'il a changé pendant Argon2, aucune session n'est émise. La rotation consomme l'ancien refresh et persiste son remplacement dans une transaction unique sous ce verrou. Elle conserve la famille et la fenêtre anti-course de dix secondes. La révocation d'une famille prend aussi le verrou utilisateur, afin de ne pas omettre un remplacement concurrent.

La levée d'une suspension retire la blacklist Redis du compte. Les nouvelles connexions sont utilisables immédiatement ; les anciennes restent invalidées par la version persistée et leurs refresh révoqués.

## Conséquences

Une lecture indexée de l'utilisateur est ajoutée par requête protégée. Aucun cache de cette version n'est introduit, afin de ne pas créer un délai de révocation. PostgreSQL devient nécessaire à l'authentification de chaque requête ; Redis reste nécessaire aux contrôles ciblés et aux limites d'abus.

Les JWT sans version sont refusés. Lors d'une future livraison autorisée, il faut appliquer la migration avant d'utiliser le nouveau code. Les refresh encore valides peuvent produire un JWT au nouveau format ; un navigateur présentant un ancien JWT peut devoir se reconnecter. Aucun déploiement n'est effectué dans ce lot.

## Limites

La révocation ciblée des access tokens d'une famille reste fondée sur Redis : sa perte ne doit pas être confondue avec la révocation globale durable. Une requête déjà autorisée avant le changement peut terminer ; les mutations sensibles doivent appliquer leurs propres contrôles transactionnels. Livraison des e-mails, délai uniforme de réponse aux demandes de récupération, vérification d'adresse et gestion durable des notifications ne sont pas prouvés par ces tests locaux.

## Validation

Les tests couvrent deux resets concurrents, l'invalidation des autres liens, la concurrence reset/refresh, la disparition des entrées de blacklist après révocation globale, un hash vérifié devenu obsolète, un compte suspendu, la levée de suspension et les claims JWT invalides. Les tests de middleware utilisent maintenant de vrais comptes et sessions de test, plutôt que des JWT désignant des utilisateurs inexistants. Le cahier de tests distingue ces preuves des intégrations externes non exécutées.
