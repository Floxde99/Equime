# Déploiement — préproduction & production

Procédure d'installation et d'exploitation d'Equime sur un VPS Debian, avec
**Caddy déjà installé sur l'hôte** et servant éventuellement d'autres sites.

---

## 1. Architecture cible

```
Internet
   │ 443
┌──▼──────────────── VPS Debian ─────────────────────────┐
│  Caddy (hôte) — TLS automatique, plusieurs sites       │
│    equime.fr          /api/* → 127.0.0.1:3001          │
│                       /*     → 127.0.0.1:8081          │
│    preprod.equime.fr  /api/* → 127.0.0.1:3000          │
│                       /*     → 127.0.0.1:8080          │
│                                                         │
│  ┌ equime-prod ──────────┐  ┌ equime-preprod ─────────┐│
│  │ web · api             │  │ web · api               ││
│  │ postgres · redis      │  │ postgres · redis        ││
│  └───────────────────────┘  └─────────────────────────┘│
└─────────────────────────────────────────────────────────┘
```

Les deux stacks sont isolées : noms de projet Compose distincts
(`equime-prod`, `equime-preprod`) → réseaux, volumes et bases séparés.

### Plan de ports

| Environnement | web | api |
|---|---|---|
| Préproduction | `127.0.0.1:8080` | `127.0.0.1:3000` |
| Production | `127.0.0.1:8081` | `127.0.0.1:3001` |

Tout est publié **sur la loopback uniquement**. Docker insère ses propres
règles iptables (`DOCKER-USER`) qui court-circuitent ufw : sans le préfixe
`127.0.0.1:`, un port serait joignable depuis Internet malgré le pare-feu.

### Pourquoi Caddy attaque l'API en direct

`apps/api/src/app.js` configure `app.set('trust proxy', 1)` : Express ne fait
confiance qu'à **un seul intermédiaire** pour déterminer `req.ip`. Or
`req.ip` est la clé du rate limiting Redis (`middlewares/rateLimit.js`,
OWASP A07, fail-closed sur les routes d'auth).

Si la chaîne comportait deux proxys (`Caddy → nginx frontal → api`), `req.ip`
vaudrait l'IP du proxy pour **tous** les visiteurs : un compteur unique
partagé, transformant la protection anti-brute-force en déni de service
global. Mesure réalisée sur la stack :

| Chaîne | 10 échecs depuis IP A | 1ʳᵉ requête depuis IP B |
|---|---|---|
| 1 saut (Caddy → api) | `401 ×10` puis `429` | `401` ✅ compteur isolé |
| 2 sauts | `401 ×10` | `429` ❌ victime collatérale |

Caddy réécrit systématiquement `X-Forwarded-For` / `-Proto` / `-Host` et
ignore les valeurs entrantes (anti-spoofing) : il est bien le premier proxy
de la chaîne, et `trust proxy 1` reste correct sans modifier le code.

Le service `nginx` frontal des compose a donc été supprimé. Les contrôles
qu'il portait sont assurés ailleurs :

| Contrôle | Emplacement |
|---|---|
| TLS, HSTS, Permissions-Policy | Caddyfile de l'hôte |
| CSP, X-Frame-Options, nosniff, Referrer-Policy | `docker/nginx/web.conf` (image web) + Helmet (API) |
| Rate limiting `/api/v1/auth/*` | `apps/api/src/middlewares/rateLimit.js` (Redis, fail-closed) |

`docker/nginx/prod.conf` et `preprod.conf` sont conservés à titre
documentaire mais ne sont plus montés.

---

## 2. Prérequis

### 2.1 DNS

Deux enregistrements **A** vers l'IP du VPS :

| Nom | Type | Valeur |
|---|---|---|
| `equime.fr` (ou `@`) | A | `<IP_VPS>` |
| `preprod` | A | `<IP_VPS>` |

```bash
dig +short equime.fr preprod.equime.fr
```

### 2.2 Audit de l'existant

```bash
sudo ss -tlnp                 # ports déjà occupés
docker --version              # Docker présent ?
docker compose version
caddy version                 # < 2.8 ⇒ directive `basicauth` au lieu de `basic_auth`
sudo cat /etc/caddy/Caddyfile # structure de la config existante
sudo ufw status verbose
```

Si l'un des ports 8080 / 8081 / 3000 / 3001 est pris, choisir un port libre
et l'adapter dans le compose **et** dans le Caddyfile.

Sauvegarde obligatoire avant toute modification :

```bash
sudo cp /etc/caddy/Caddyfile /etc/caddy/Caddyfile.bak-$(date +%F)
```

---

## 3. Installation

### 3.1 Pare-feu

```bash
sudo ufw allow OpenSSH && sudo ufw allow 80/tcp && sudo ufw allow 443/tcp
sudo ufw default deny incoming && sudo ufw default allow outgoing && sudo ufw --force enable
```

Aucun port applicatif à ouvrir : tout est en loopback derrière Caddy.

### 3.2 Docker (si absent)

```bash
sudo apt update && sudo apt install -y ca-certificates curl git
sudo install -m 0755 -d /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/debian/gpg -o /etc/apt/keyrings/docker.asc
sudo chmod a+r /etc/apt/keyrings/docker.asc
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/debian $(. /etc/os-release && echo $VERSION_CODENAME) stable" | sudo tee /etc/apt/sources.list.d/docker.list
sudo apt update && sudo apt install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo usermod -aG docker $USER
```

Se déconnecter / reconnecter pour que le groupe prenne effet.

### 3.3 Clonage (deux checkouts distincts)

```bash
ssh-keygen -t ed25519 -f ~/.ssh/equime_deploy -N ""
cat ~/.ssh/equime_deploy.pub   # → GitHub, Settings > Deploy keys (lecture seule)
printf 'Host github-equime\n  HostName github.com\n  User git\n  IdentityFile ~/.ssh/equime_deploy\n  IdentitiesOnly yes\n' >> ~/.ssh/config
chmod 600 ~/.ssh/config
mkdir -p ~/apps
git clone git@github-equime:<compte>/<repo>.git ~/apps/equime-prod
git clone git@github-equime:<compte>/<repo>.git ~/apps/equime-preprod
cd ~/apps/equime-prod && git checkout main
cd ~/apps/equime-preprod && git checkout develop
```

### 3.4 Secrets

```bash
openssl rand -base64 48 | tr -d '\n'                      # JWT_ACCESS_SECRET
openssl rand -base64 32 | tr -dc 'A-Za-z0-9' | head -c 32  # POSTGRES_PASSWORD
openssl rand -base64 32 | tr -dc 'A-Za-z0-9' | head -c 32  # REDIS_PASSWORD
```

Un jeu par environnement, conservé dans un gestionnaire de mots de passe.
`config/env.js` refuse toute valeur commençant par `change_me` en production.

**Redis (préprod / prod)** : `REDIS_PASSWORD` active `requirepass` sur le service
Redis Compose ; l'API reçoit `REDIS_URL=redis://:${REDIS_PASSWORD}@redis:6379`
(injecté par `docker-compose.*.yml`, pas besoin de la définir à la main).
Préférer un mot de passe URL-safe (`A-Za-z0-9`) pour éviter l'encodage dans l'URL.
Le Redis de développement local reste sans AUTH.

### 3.5 Compte PostgreSQL de l’API

Renseigner `DATABASE_APP_URL` en préproduction et en production avec un compte `LOGIN` dédié et un mot de passe distinct de `POSTGRES_PASSWORD`. Utiliser des comptes et des secrets distincts entre instances. Le service de migration utilise toujours le propriétaire de la base. Le conteneur API ne reçoit que l’URL du compte dédié.

À l’installation ou avant la première mise à jour vers cette configuration, remplir le fichier d’environnement de l’instance avec l’URL choisie. Démarrer uniquement PostgreSQL si nécessaire, puis ouvrir `psql` avec le propriétaire. Exemple pour la production à adapter à la préproduction avec `.env.preprod`, `docker-compose.preprod.yml` et `equime_preprod_api`.

```bash
docker compose -f docker-compose.prod.yml --env-file .env.prod config --quiet
docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --wait postgres
docker compose -f docker-compose.prod.yml --env-file .env.prod exec postgres \
  sh -lc 'exec psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
```

```sql
CREATE ROLE equime_prod_api LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE
  NOINHERIT NOREPLICATION NOBYPASSRLS;
\password equime_prod_api
\quit
```

Saisir à l’invite le mot de passe enregistré dans `DATABASE_APP_URL`. Une valeur hexadécimale aléatoire évite l’encodage des caractères réservés dans l’URL. Si le rôle existe déjà, vérifier ses attributs et ses appartenances avant de poursuivre. Il ne doit posséder aucun objet de la base ni appartenir à un autre rôle. Pour une instance déjà en service, effectuer la transition pendant une fenêtre de maintenance et contrôler le démarrage, la disponibilité et un parcours de recette après la migration.

Un retour à une ancienne révision peut réinjecter le compte propriétaire dans l’API. Vérifier la configuration de la révision cible dans la procédure de retour arrière.

---

## 4. Démarrage des stacks

### 4.1 Préproduction

```bash
cd ~/apps/equime-preprod
cp .env.preprod.example .env.preprod && chmod 600 .env.preprod
$EDITOR .env.preprod
# Provisionner le compte PostgreSQL de l’API selon la section 3.5 avant le démarrage complet.
docker compose -f docker-compose.preprod.yml --env-file .env.preprod up -d --build
```

Les seeds de recette sont désormais réservés à une base locale dédiée avec confirmation explicite. Ils refusent la configuration de préproduction ci-dessus ; ne pas y réintroduire la commande historique qui effaçait la base. Les données sont fictives et saisonnières. Voir [les jeux de démonstration](contrats/jeux-demo.md) pour les cibles admises et leur validation isolée. Aucun chargement de données en préproduction distante n'est validé par ce lot.

Vérification :

```bash
curl -s http://127.0.0.1:3000/health && curl -so /dev/null -w '%{http_code}\n' http://127.0.0.1:8080/
```

### 4.2 Production

```bash
cd ~/apps/equime-prod
cp .env.prod.example .env.prod && chmod 600 .env.prod
$EDITOR .env.prod
# Provisionner le compte PostgreSQL de l’API selon la section 3.5 avant le démarrage complet.
docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build
curl -s http://127.0.0.1:3001/health && curl -so /dev/null -w '%{http_code}\n' http://127.0.0.1:8081/
```

La production n'est **jamais** seedée : le premier administrateur est créé
manuellement (§ 6).

### 4.3 Migrations

Le service `migrate` (cible `api-build`) vérifie les deux connexions et les attributs du rôle API, exécute `prisma migrate deploy`, puis applique et contrôle les droits PostgreSQL. L’API attend la réussite du service (`condition: service_completed_successfully`). Un échec de validation du rôle ou de ses permissions bloque ce démarrage. Une fois le rôle provisionné, cette vérification se répète automatiquement à chaque exécution du service de migration. [ADR 067](adr/067-separation-roles-postgresql.md)

---

## 5. Configuration Caddy

L'application est ajoutée **à côté** de la configuration existante, sans la
modifier : un seul `import` est ajouté en fin de Caddyfile.

```bash
sudo mkdir -p /etc/caddy/conf.d
grep -n "import" /etc/caddy/Caddyfile          # ligne déjà présente ?
echo '
import /etc/caddy/conf.d/*.caddy' | sudo tee -a /etc/caddy/Caddyfile
```

Mot de passe de la préproduction :

```bash
caddy hash-password --plaintext '<mot de passe recette>'
```

Puis `/etc/caddy/conf.d/equime.caddy` :

```caddyfile
# ---------------- PRODUCTION ----------------
equime.fr, www.equime.fr {
	encode zstd gzip

	header {
		Strict-Transport-Security "max-age=31536000; includeSubDomains"
		Permissions-Policy "camera=(), microphone=(), geolocation=()"
		-Server
	}

	request_body {
		max_size 8MB
	}

	handle /api/* {
		reverse_proxy 127.0.0.1:3001
	}

	@health path /health /health/*
	handle @health {
		reverse_proxy 127.0.0.1:3001
	}

	handle {
		reverse_proxy 127.0.0.1:8081
	}

	log {
		output file /var/log/caddy/equime-prod.log
		format filter {
			request>uri query {
				delete token
			}
			request>headers>Referer delete
		}
	}
}

# ---------------- PRÉPRODUCTION ----------------
preprod.equime.fr {
	encode zstd gzip

	# Seuls les documents HTML sont proteges. Les exclusions ne sont pas
	# facultatives (voir 5.1) : la liste couvre l'API, le build Vite et
	# apps/web/public/, qui ne contient que images/.
	@ui not path /api/* /health /health/* /assets/* /images/*
	basic_auth @ui {
		recette <hash bcrypt>
	}

	header {
		Strict-Transport-Security "max-age=31536000; includeSubDomains"
		Permissions-Policy "camera=(), microphone=(), geolocation=()"
		X-Robots-Tag "noindex, nofollow"
		-Server
	}

	request_body {
		max_size 8MB
	}

	handle /api/* {
		reverse_proxy 127.0.0.1:3002
	}

	@health path /health /health/*
	handle @health {
		reverse_proxy 127.0.0.1:3002
	}

	handle {
		reverse_proxy 127.0.0.1:8080
	}

	log {
		output file /var/log/caddy/equime-preprod.log
		format filter {
			request>uri query {
				delete token
			}
			request>headers>Referer delete
		}
	}
}
```

Notes :

- Le filtre Caddy supprime le paramètre `token` de l’URI journalisée et écarte `Referer`. Le nginx de l’image journalise le chemin original sans sa query string ni `Referer`. Les nouveaux liens utilisent un fragment, que le navigateur conserve côté client. Vérifier les journaux réellement collectés à l’aide du parcours de recette. [Filtre Caddy](https://caddyserver.com/docs/caddyfile/directives/log#filter) · [Recette de réception](cahier-de-recette.md#réception-des-e-mails-en-préproduction-hors-ci)
- `max_size 8MB` reproduit le `client_max_body_size 8m` des confs nginx
  (upload des documents cavaliers).
- CSP, X-Frame-Options et Referrer-Policy ne sont **pas** redéfinis ici :
  `web.conf` les pose sur le statique et Helmet sur l'API. Les redéclarer
  dans Caddy les écraserait.
### 5.1 Pourquoi le `basic_auth` ne protège que les documents

Trois raisons distinctes imposent les exclusions du matcher `@ui` — sans
elles, la fenêtre d'authentification resurgit en boucle :

| Chemin | Raison |
|---|---|
| `/api/*`, `/health` | Basic Auth et le Bearer JWT se disputent le **même en-tête `Authorization`** ; il n'y en a qu'un par requête. Dès que l'utilisateur est connecté, le `Bearer` écrase le `Basic` et Caddy renvoie un 401. |
| `/assets/*` | Vite émet ses modules avec l'attribut `crossorigin` (donc `anonymous`) : le navigateur les charge **sans transmettre les identifiants**. Le code-splitting aggrave le cas — une vingtaine de chunks au lieu d'un seul. |
| `/images/*` | Le navigateur n'envoie pas non plus les identifiants au premier appel de ces sous-ressources : chaque image produit un 401 avant reprise. |

Ce qui reste protégé : les documents HTML. Sans eux, l'application est
inutilisable, donc la préproduction reste fermée aux visiteurs de passage et
`X-Robots-Tag: noindex, nofollow` la garde hors des moteurs de recherche.

Ce qui devient accessible : les bundles JS/CSS (code client identique à la
production, sans secret), les images de la vitrine, et l'API — laquelle
conserve son authentification JWT et son rate limiting, au même niveau
d'exposition que la production. Le Basic Auth masque l'interface ; ce sont
l'authentification applicative et le rate limiting qui protègent les données.

Si un fichier est ajouté à `apps/web/public/`, penser à étendre le matcher :
il ne couvre aujourd'hui que `images/`, seul contenu de ce dossier.

Validation **avant** rechargement — c'est ce qui protège les autres sites :

```bash
sudo caddy fmt --overwrite /etc/caddy/conf.d/equime.caddy
sudo caddy validate --config /etc/caddy/Caddyfile
sudo systemctl reload caddy
sudo journalctl -u caddy -f      # suivi de l'émission des certificats
```

Rollback :

```bash
sudo cp /etc/caddy/Caddyfile.bak-<date> /etc/caddy/Caddyfile && sudo systemctl reload caddy
```

---

## 6. Premier administrateur (production)

```bash
cd ~/apps/equime-prod
docker compose -f docker-compose.prod.yml --env-file .env.prod exec -T \
  -e ADMIN_EMAIL='admin@equime.fr' -e ADMIN_PASSWORD='<mot de passe>' \
  api node --input-type=module <<'EOF'
import { prisma } from '/app/apps/api/src/lib/prisma.js';
import { hashPassword } from '/app/apps/api/src/lib/passwords.js';

const passwordHash = await hashPassword(process.env.ADMIN_PASSWORD);
const user = await prisma.user.create({
  data: {
    email: process.env.ADMIN_EMAIL,
    passwordHash,
    firstName: 'Admin',
    lastName: 'Equime',
    role: 'admin',
  },
});
console.log('Administrateur créé :', user.email);
process.exit(0);
EOF
history -d $((HISTCMD-1))
```

---

## 7. Recette de déploiement

À exécuter après chaque mise en production.

| # | Contrôle | Commande | Attendu |
|---|---|---|---|
| 1 | Site existant intact | `curl -sI https://<autre-domaine>/` | `200` |
| 2 | Front prod | `curl -sI https://equime.fr/` | `200` + HSTS |
| 3 | API prod | `curl -s https://equime.fr/health` | `{"status":"ok",…,"redis":"up"}` |
| 4 | Préprod protégée | `curl -so /dev/null -w '%{http_code}' https://preprod.equime.fr/` | `401` |
| 5 | Préprod authentifiée | `curl -s -u recette:<mdp> https://preprod.equime.fr/health` | `{"status":"ok",…}` |
| 6 | Fallback SPA | `curl -sI https://equime.fr/connexion` | `200` |
| 7 | Rate limiting sur IP réelle | voir ci-dessous | `401` ×10 puis `429` |

Contrôle 7, **depuis un poste externe** (pas depuis le VPS) :

```bash
for i in $(seq 1 12); do
  curl -so /dev/null -w "%{http_code} " -X POST https://equime.fr/api/v1/auth/login \
    -H 'Content-Type: application/json' \
    -d '{"email":"inexistant@test.fr","password":"MauvaisMotDePasse1!"}'
done; echo
```

Un `429` dès les premières requêtes alors que le site est inutilisé signale
une chaîne de proxys trop longue : vérifier que Caddy pointe bien sur
`127.0.0.1:3001` **en direct** et non sur le conteneur web.

---

## 8. Exploitation

### Déployer

Le SHA complet doit provenir d'un pipeline validé. Le workflow transmet `github.sha`, pas la tête actuelle de la branche. `prepare-deployment.sh` exige un checkout propre, prend un verrou `flock`, récupère ce commit et passe en HEAD détachée avant le script de déploiement. Bash, Git et `flock` doivent être disponibles sur le VPS. Les fichiers `.env.*` restent locaux et ignorés par Git. Les commandes suivantes sont une procédure opérateur ; elles ne sont pas exécutées par la fiabilisation locale.

```bash
# Remplacer par le SHA complet d'un pipeline validé (40 caractères hexadécimaux).
SHA_DEPLOIEMENT="<SHA complet testé>"

# Préproduction : dossier configuré dans le workflow
cd /apps/projects/equime-preprod
bash scripts/prepare-deployment.sh preprod "$SHA_DEPLOIEMENT" "$PWD"

# Production : le script effectue la sauvegarde préalable avant reconstruction.
cd /apps/projects/equime-prod
bash scripts/prepare-deployment.sh prod "$SHA_DEPLOIEMENT" "$PWD"
```

`build --pull` récupère la dernière version des images de base (`node:22-alpine`,
`nginx:1.30-alpine`). Sans lui, le VPS réutilise son cache et les correctifs de sécurité
publiés depuis ne sont jamais intégrés (`docs/veille-securite.md`).

### Superviser

À l'arrêt, `/health/ready` devient 503 et expose `draining: true`. Les dépendances non sondées sont `unknown`. Le point d'entrée attend HTTP et tâches de fond, ferme Prisma/Redis, puis termine. Le garde-fou interne est de dix secondes ; `stop_grace_period: 15s` laisse une marge dans Compose préproduction/production. Les signaux répétés ne relancent pas le nettoyage. Voir [ADR 033](adr/033-arret-et-retrait-readiness.md) pour les preuves locales et les limites Docker.

`/health` vérifie la vie du processus. Pour la disponibilité métier de base, utiliser `/health/ready` : 200 exige PostgreSQL et Redis disponibles, sinon 503. Les sondes sont bornées à 500 ms et partagées, avec cache interne d'une seconde et `Cache-Control: no-store`. Le script de déploiement et les healthchecks API Compose utilisent cette route ; le démarrage du web attend l'API healthy. Cela ne prouve pas la réussite des migrations ou d'un paiement distant. Voir [ADR 032](adr/032-readiness-des-dependances.md).

```bash
docker compose -f docker-compose.prod.yml --env-file .env.prod ps
docker compose -f docker-compose.prod.yml --env-file .env.prod logs -f api
docker image prune -af     # nettoyage, sans toucher aux volumes
```

### Sauvegardes (RGPD — art. 32, intégrité et disponibilité)

Le script est **versionné** : `scripts/backup-instance.sh` sauvegarde n'importe
quelle instance (une par club, ADR 010) à partir de son compose et de son `.env`.

| Élément | Détail |
|---|---|
| Base | `pg_dump --no-owner --no-acl` compressé, intégrité vérifiée (`gzip -t`) |
| Fichiers | licences et photos de chevaux, lus dans un conteneur éphémère de la même image avec les volumes API en lecture seule (aucun nom de volume codé en dur) |
| Contrôle | empreintes `sha256` de chaque archive |
| Emplacement | `~/backups/<projet compose>/` par défaut ; `BACKUP_DIRECTORY` ou argument explicite ; fichiers privés, préparation dans un sous-dossier privé de cette destination |
| Publication | secondes + suffixe unique ; liens physiques exclusifs sans remplacement ; manifeste publié en dernier |
| Rotation | 14 jours par défaut (`BACKUP_RETENTION_DAYS`, entier de 1 à 3650) ; anciennes paires complètes du projet, après réussite locale et éventuelle copie distante |
| Hors VPS | optionnel : `BACKUP_RCLONE_REMOTE` (remote rclone de type *crypt* → archives chiffrées) |

Le déploiement de production l'appelle avant toute reconstruction et s'arrête
s'il échoue. Depuis l'[ADR 060](adr/060-maintenance-des-sauvegardes.md), chaque capture impose une **maintenance planifiée** : arrêt propre de l'API et des tâches, copie base/fichiers, puis reprise du même conteneur et readiness avant publication. Les consultations API sont aussi indisponibles pendant cette fenêtre ; le transfert distant commence après reprise. L'arrêt doit être normal (code 0, sans OOM), sinon aucune capture n'est publiée. Le healthcheck du service API est requis.

Exemple de planification quotidienne, à annoncer au club, et de test de restauration hebdomadaire ; ces lignes ne sont pas installées par cet audit :

```bash
crontab -e
# 0 3 * * *  cd /apps/projects/equime-prod && bash scripts/backup-instance.sh docker-compose.prod.yml .env.prod >> ~/backups/backup.log 2>&1
# 30 3 * * 1 cd /apps/projects/equime-prod && bash scripts/restore-check.sh docker-compose.prod.yml .env.prod >> ~/backups/restore-check.log 2>&1
```

`scripts/restore-check.sh` exige désormais la paire SQL/fichiers et son manifeste SHA-256, vérifie gzip, refuse les chemins et types d'uploads dangereux, puis restaure dans une base issue de `template0` et un répertoire temporaires. `psql -X`/`ON_ERROR_STOP` et les comptages séquentiels propagent les erreurs. Le contrôle vérifie les tables clés et l'état des migrations, affiche les comptes actuels à titre indicatif et ne réussit qu'après nettoyage. Aucune écriture de restauration n'est dirigée vers la base en service ; le rôle utilisé doit toutefois avoir CREATE/DROP DATABASE. Les dumps SQL doivent être de confiance.

L'exercice du 16 octobre 2026 utilise les vrais outils avec une fixture locale isolée, compare neuf tables métier plus les migrations, le schéma et deux fichiers, puis refuse un SQL sans schéma et une archive altérée. Le transport Compose est adapté à deux conteneurs de recette, pas à une production. Voir [ADR 057](adr/057-restauration-verifiee-base-et-fichiers.md). Les résultats historiques du 23 septembre ne remplacent pas cette preuve sur le schéma courant.

Pour reproduire localement, après préparation de la base dédiée avec les migrations courantes et sans recette API/navigateur concurrente : `rtk npm run test:isolated:restoration`. Le harnais refuse une base occupée ou une cible autre que le conteneur de recette attendu. Bash/GNU tar/gzip/sha256sum sont nécessaires ; Git Bash est utilisé sous Windows. Le rapport est écrit dans `test-results/restoration/latest.json` uniquement après réussite et nettoyage.

Pour exercer aussi la reprise de l’API, construire les deux images de recette à partir de la révision à vérifier. Le mode complet utilise l’image locale `rclone/rclone:1.76.0` pour chiffrer et relire la paire dans un répertoire temporaire. Il contrôle l’empreinte des images et crée une base et un volume dédiés à la reprise.

```powershell
rtk proxy docker build --load --target prod -f apps/api/Dockerfile -t equime-cda-api:local .
rtk proxy docker build --load --target api-build -f apps/api/Dockerfile -t equime-cda-migrate:local .
rtk proxy npm run test:isolated:restoration -- --api-recovery
```

Le job E2E de GitHub Actions reconstruit ces images et exécute ce mode complet avant les jobs de déploiement. Le rapport du job porte le SHA fourni par GitHub et les empreintes des images et du lockfile contrôlés. Il est publié sous `restoration-isolated-<SHA>` après l’exercice. La procédure locale peut réutiliser l’image rclone déjà disponible.

L'[ADR 058](adr/058-publication-des-sauvegardes.md) apporte les préparations et noms distincts et la publication du manifeste en dernier après contrôles communs avec le lecteur. Son exercice historique lançait deux producteurs simultanés. L'ADR 060 refuse désormais le second pendant la maintenance pour empêcher une reprise prématurée de l'API. Les captures successives conservent leurs noms distincts. La recherche automatique ignore les SQL sans paire publiée ; les anciens noms à la minute restent lus. Un échec de production ne laisse pas de paire annoncée complète ; un échec distant conserve la paire locale et empêche la rotation.

`BACKUP_DIRECTORY` est une variable de processus commune aux deux scripts, pas une valeur automatiquement lue dans le `.env` passé à Compose. Un argument de destination au producteur ou une archive explicite au lecteur reste prioritaire. Les fichiers sont préparés dans la destination afin que les liens physiques restent sur le même système de fichiers ; les outils/options GNU et ce support sont nécessaires. En cas de copie distante configurée, SQL et fichiers sont envoyés par `rclone copyto --immutable`, puis le manifeste. La recette avec rclone réel vérifie cet ordre, le chiffrement, le téléchargement et la restauration sur une destination locale isolée. La configuration du fournisseur cible reste à valider. [Recette de copie chiffrée](preuves/2026-11-12-copie-chiffree/README.md)

Le dump SQL et le tar sont pris séparément. L’API reste arrêtée entre ces captures. Le verrou par projet et compte utilise un répertoire privé (`BACKUP_LOCK_DIRECTORY`, sinon `$XDG_STATE_HOME/equime-backups` ou `~/.local/state/equime-backups`) commun à toutes les destinations et à tous les lanceurs du même projet. Pendant la fenêtre, suspendre les déploiements, migrations et autres écrivains qui accèdent directement à la base. Les appels Docker n’ont pas de délai global. Les recettes locales du 12 novembre couvrent une écriture HTTP en cours et le remplacement d’une photo sur un volume nommé. Les durées de maintenance et de reprise restent à mesurer sur l’instance cible. [Écriture HTTP](preuves/2026-11-12-sauvegarde-ecriture/README.md) · [Remplacement de photo](preuves/2026-11-12-sauvegarde-photo/README.md)

Après SIGKILL/coupure, un verrou, une préparation cachée ou des fichiers sans manifeste peuvent subsister. Ne pas purger un verrou sur son seul âge ou PID : vérifier les processus de l'hôte, l'identité et l'état du service API et l'absence de capture active ; reprendre le service et contrôler sa readiness avant retrait du seul verrou abandonné identifié. La reprise après coupure, la copie hors site et la restauration sur serveur neuf restent à exercer. Le script ne répare pas ces interruptions automatiquement.

**À faire avant un club réel** : externaliser les archives hors du VPS. Un
incendie de datacenter ou une compromission du VPS détruirait aussi les
sauvegardes locales. Piste retenue : OVH Object Storage + remote rclone *crypt*,
puis `BACKUP_RCLONE_REMOTE=equime-crypt:` dans la crontab.

### Restaurer

#### Récupérer une paire depuis le stockage hors site

Depuis l’hôte de recette ou de reprise, charger la configuration rclone de secours qui donne accès au préfixe en lecture et contient les paramètres du remote `crypt`. Conserver cette configuration et sa clé séparément du VPS sauvegardé. La configuration rclone qui contient les mots de passe obscurcis doit être protégée comme un secret. [Documentation rclone crypt](https://rclone.org/crypt/)

Lister les manifestes du projet dans une session Bash dédiée.

```bash
set -euo pipefail
remote='equime-crypt:'
project='<nom Compose du projet sauvegardé>'
prefix="${remote%/}/$project"
rclone lsf --files-only --max-depth 1 "$prefix" --include '*.sha256'
```

Dans la même session, renseigner l’horodatage et le suffixe du manifeste choisi. Récupérer le manifeste et les deux archives associées dans un répertoire privé neuf.

```bash
stamp='<horodatage et suffixe du manifeste choisi>'
umask 077
staging="$(mktemp -d)"
manifest="${project}_${stamp}.sha256"
database="${project}_db_${stamp}.sql.gz"
uploads="${project}_uploads_${stamp}.tar.gz"
for name in "$manifest" "$database" "$uploads"; do
  rclone copyto --immutable "$prefix/$name" "$staging/$name"
done

# Cible de recette isolée. Le nom Compose doit correspondre au projet sauvegardé.
bash scripts/restore-check.sh '<compose de recette>' '<env de recette>' "$staging/$database"
```

Le contrôle vérifie les empreintes et les archives avant de restaurer dans une base temporaire. Il faut ensuite retirer le répertoire privé selon la procédure de conservation du club. Pour mesurer le délai de reprise, relever le début de la récupération, la fin de la validation des archives, la disponibilité de l’API restaurée et la réussite des parcours prioritaires. Comparer ce délai à l’objectif convenu pour le club.

#### Reprendre le service

La commande de contrôle ci-dessus crée puis supprime une cible de vérification ; elle ne bascule pas l'application. Pour une reprise réelle, préparer une **nouvelle base vide issue de `template0`** et un **stockage d'uploads neuf**, avec les rôles/extensions nécessaires, plutôt que rejouer le dump dans une base déjà peuplée ou fusionner les fichiers avec le volume actif. Vérifier d'abord la provenance, la paire et les empreintes ; rejouer le SQL avec `psql -X -v ON_ERROR_STOP=1`, puis extraire les fichiers contrôlés. Les options sont décrites dans la [documentation PostgreSQL 17](https://www.postgresql.org/docs/17/backup-dump.html).

Les sauvegardes produites avec `--no-acl` omettent les droits spécifiques à l’instance. Provisionner le compte API de la cible, puis exécuter son service `migrate` avec le propriétaire avant de démarrer l’API. Pour une archive plus ancienne, vérifier au préalable les rôles éventuellement référencés par ses commandes `GRANT` et `REVOKE`.

Avant bascule, comparer les données attendues, les relations et les fichiers, démarrer la révision applicative compatible en environnement séparé et exécuter la recette. Prévoir le maintien de la source, la fenêtre sans écritures, les paramètres et secrets ainsi que le retour arrière avant toute modification de configuration ou trafic. La recette locale du 7 décembre a restauré une nouvelle base et un nouveau volume, appliqué les permissions du rôle API, puis vérifié la connexion, la lecture de la photo restaurée et un nouveau téléversement. La bascule, la reprise sur l’hôte cible et ses mesures restent à exercer. [Rapport de reprise applicative](preuves/2026-12-07-reprise-applicative/README.md)

### Durcissement de l'hôte

```bash
sudo apt install -y fail2ban unattended-upgrades
sudo systemctl enable --now fail2ban
sudo dpkg-reconfigure -plow unattended-upgrades
sudo sed -i 's/^#\?PermitRootLogin.*/PermitRootLogin no/; s/^#\?PasswordAuthentication.*/PasswordAuthentication no/' /etc/ssh/sshd_config
sudo systemctl restart ssh   # vérifier la reconnexion dans un second terminal AVANT de fermer
```

---

## 9. Points d'attention connus

- **`prisma.config.js` résout `env('DATABASE_URL')` au chargement.** Prisma 7
  échoue si la variable est absente, y compris pour `generate` qui ne se
  connecte à rien. Les stages `dev` et `api-build` du Dockerfile passent donc
  une valeur factice au moment du build ; la vraie vient de l'environnement au
  runtime.
- **Le client Prisma est généré dans `apps/api/generated`**, exclu par
  `.dockerignore`. Le stage `api-build` le régénère et l'image `prod` le
  recopie — ne pas retirer la ligne `COPY --from=api-build`.
- **`/app/uploads` doit appartenir à `node`** dans l'image : un volume nommé
  monté sur un chemin inexistant serait créé en `root:root` et l'API,
  non-root, ne pourrait pas y écrire.
- **`.dockerignore` : les motifs non préfixés ne matchent que la racine.**
  `.env` seul laissait passer `apps/api/.env` dans les images ; les variantes
  `**/.env` sont indispensables.
- **Deux URL de base en préproduction et production.** Compose injecte l’URL propriétaire dans `migrate` et `DATABASE_APP_URL` dans `api` sous le nom `DATABASE_URL`.

---

## 9bis. Paiement Stripe (Checkout + webhook)

Variables dans `.env.preprod` / `.env.prod` (voir `.env.*.example`) :

| Variable | Exemple | Rôle |
|---|---|---|
| `STRIPE_SECRET_KEY` | `sk_test_…` en préproduction, `sk_live_…` en production | API Stripe |
| `STRIPE_WEBHOOK_SECRET` | `whsec_…` | Signature des webhooks |
| `STRIPE_CURRENCY` | `eur` | Devise Checkout |
| `APP_URL` | URL du front | `success_url` / `cancel_url` |

**Endpoint webhook** (public, sans JWT) : `POST /api/v1/webhooks/stripe`.
Le body doit arriver **brut** (pas de rebuffering qui casse la signature) —
Caddy → API en direct est OK.

### Dev local (Stripe CLI)

Sous **PowerShell**, ne pas passer `--events a,b` sans guillemets :
PowerShell coupe à la virgule et le listener ne reçoit pas
`checkout.session.completed`. Préférer `--all-snapshot`, ou des guillemets :

```powershell
stripe login
# Recommandé (PowerShell / Windows) :
stripe listen --all-snapshot --forward-to localhost:3000/api/v1/webhooks/stripe
# Ou avec liste d’événements quotée :
# stripe listen --events "checkout.session.completed,checkout.session.async_payment_succeeded" --forward-to localhost:3000/api/v1/webhooks/stripe
# Copier le whsec_… affiché dans .env → STRIPE_WEBHOOK_SECRET
# Relancer l'API (ex. docker compose up -d --force-recreate api), renseigner aussi STRIPE_SECRET_KEY=sk_test_…
```

Sous bash / Git Bash, `--events a,b` sans guillemets fonctionne aussi.

Carte test : `4242 4242 4242 4242`, date future, CVC quelconque.

Au retour Checkout, le front appelle `POST /api/v1/client/invoices/:id/confirm-checkout` pour une facture ou `POST /api/v1/client/invoices/:id/installments/:installmentId/confirm-checkout` pour une échéance. L’API interroge Stripe et applique les mêmes contrôles de règlement que lors de la livraison d’un événement. Le règlement reste unique si les deux chemins s’exécutent. Après expiration du délai de confirmation côté famille, le bouton **Vérifier le règlement** permet de consulter à nouveau son état.

### Préprod / prod (Dashboard)

1. Dans Stripe Workbench, créer une destination pour `https://<hôte-de-préproduction>/api/v1/webhooks/stripe` dans l’environnement de test. Utiliser une destination dédiée dans l’environnement live pour une mise en service autorisée.
2. Sélectionner `checkout.session.completed`, `checkout.session.async_payment_succeeded` et `checkout.session.async_payment_failed`. Pour un compte configuré par `STRIPE_CONNECTED_ACCOUNT_ID`, choisir les événements des comptes connectés.
3. Renseigner `STRIPE_WEBHOOK_SECRET` avec le secret de signature de cette destination. Le Compose de préproduction refuse les clés API live. En production, renseigner la clé API et le secret de signature live dans l’environnement de production.
4. En préproduction, suivre la recette de livraison et de règlement sur la révision candidate. [Cahier de recette](cahier-de-recette.md#recette-manuelle-stripe-hors-ci) · [Configuration des destinations Stripe](https://docs.stripe.com/webhooks)

Sans `STRIPE_SECRET_KEY`, le paiement simulé reste actif uniquement si `NODE_ENV` est `development` ou `test` (CI Playwright).

---

## 9ter. Emails transactionnels (SendGrid)

Variables dans `.env` / `.env.preprod` / `.env.prod` (voir les fichiers `.env*.example`) :

| Variable | Exemple | Rôle |
|---|---|---|
| `SENDGRID_API_KEY` | `SG.…` | Clé API SendGrid |
| `MAIL_FROM` | `no-reply@equime.fr` | Expéditeur **vérifié** (Sender Authentication) |
| `APP_URL` | URL du front | Liens CTA dans les emails |

**Sans `SENDGRID_API_KEY`** (dev, CI) : aucun envoi réel — l’API journalise
`[mailer] email simulé (dev)` et le flux métier (notifications in-app) continue.

**Avec clé** : les notifications concernées (facture, paiement, inscription
cours/événement, absence, abonnement, reset mot de passe, newsletter) partent
via SendGrid. `MAIL_FROM` doit être un domaine/adresse **authentifié** dans
SendGrid ; une adresse fictive du type `no-reply@equime.local` est refusée
par les FAI.

Les e-mails d’émission, de relance et de règlement de facture sont traités en arrière-plan. Sur un environnement `NODE_ENV=production` sans clé, la cloche continue de fonctionner et les demandes d’e-mail restent en attente jusqu’à leur expiration de sept jours. Le mode développement simule la transmission. [ADR 068](adr/068-avis-financiers-durables.md)

En cas d’incident, vérifier les journaux applicatifs pour `Avis financier non transmis` et observer l’état global de la file depuis la base de l’instance. Cette lecture ne révèle ni le destinataire ni le texte des avis.

```sql
SELECT count(*) FILTER (WHERE "failedAt" IS NULL) AS en_attente,
       min("createdAt") FILTER (WHERE "failedAt" IS NULL) AS plus_ancien,
       count(*) FILTER (WHERE "failedAt" IS NOT NULL) AS en_echec
FROM billing_emails;
```

Après restauration, les demandes sauvegardées redeviennent traitables. Contrôler la file et l’historique du fournisseur avant de réactiver les envois sur la cible, notamment si la source a continué à transmettre après la sauvegarde.

---

## 9quater. Informations légales de l'instance

Les pages `/mentions-legales`, `/confidentialite` et `/cgv` affichent l'identité lue
**à l'exécution** dans la configuration de l'API (`GET /api/v1/public/legal`). Une même
image sert donc tous les clubs (modèle SaaS, une instance par club), sans reconstruction.

**À ajouter dans `.env.preprod` et `.env.prod` du VPS** (voir `.env.prod.example`) :

| Variable | Instance de démonstration | Club réel (go-live) |
|---|---|---|
| `LEGAL_DEMO_INSTANCE` | `true` | `false` |
| `CLUB_LEGAL_NAME`, `CLUB_LEGAL_FORM`, `CLUB_REGISTRATION` | vides | raison sociale, forme et capital, RCS ou SIRET |
| `CLUB_PUBLICATION_DIRECTOR` | vide | nom du directeur de la publication |
| `CLUB_MEDIATOR` | vide | médiateur de la consommation (C. consom. L612-1) |
| `HOST_NAME`, `HOST_ADDRESS`, `HOST_PHONE` | OVH SAS, 2 rue Kellermann 59100 Roubaix, 1007 | hébergeur de l'instance |
| `SOFTWARE_PROVIDER` | nom du logiciel et de son fournisseur | idem |

En mode démonstration, les mentions légales s'appuient sur l'article 1-1, II de la LCEN
(éditeur non professionnel identifié auprès de l'hébergeur). **Dès qu'une vente réelle a
lieu (clés Stripe `sk_live_`), cette exception ne s'applique plus** : passer
`LEGAL_DEMO_INSTANCE=false` et renseigner l'identité complète du club.

Une variable absente n'empêche pas le démarrage : la page affiche « non renseigné par
l'éditeur de l'instance ».

## 9quinquies. Mise en service d'un club pilote (ADR 010)

Variables supplémentaires, toutes facultatives (valeurs par défaut sûres) :

| Variable | Défaut | Club pilote |
|---|---|---|
| `CLUB_VAT_RATE_BP` | `0` (non assujetti) | `550` pour 5,5 %, `2000` pour 20 % |
| `CLUB_VAT_NUMBER` | vide | numéro de TVA intracommunautaire si assujetti |
| `CLUB_VAT_EXEMPTION_MENTION` | `TVA non applicable, article 293 B du CGI` | mention adaptée au régime du club |
| `STRIPE_CONNECTED_ACCOUNT_ID` | vide (compte Stripe direct) | `acct_…` du club |
| `STRIPE_APPLICATION_FEE_BPS` | `0` | commission de la plateforme, en points de base |

**Stripe Connect, pas à pas** (tableau de bord Stripe de la plateforme) :

1. *Connect → Comptes → Créer* : compte avec accès au tableau de bord Stripe
   complet ; envoyer le lien d'inscription au club, qui renseigne lui-même son
   identité et son IBAN (aucune donnée bancaire ne transite par Equime).
2. Reporter l'identifiant `acct_…` dans `STRIPE_CONNECTED_ACCOUNT_ID`.
3. *Développeurs → Webhooks → Ajouter* : URL
   `https://<instance>/api/v1/webhooks/stripe`, **événements des comptes connectés**,
   types `checkout.session.completed`, `checkout.session.async_payment_succeeded`,
   `checkout.session.async_payment_failed` ; son secret `whsec_…` va dans
   `STRIPE_WEBHOOK_SECRET`.
4. `STRIPE_SECRET_KEY` reste la clé de **la plateforme** : chaque appel porte
   l'en-tête `Stripe-Account` du club, et l'API ignore les événements des autres
   comptes connectés (un endpoint Connect les reçoit tous).

**Premier démarrage après la mise à jour** : l'API supprime d'elle-même le dossier
`uploads/riders/medical_certificate` (certificats médicaux antérieurs à la
minimisation) et le journalise une fois.

---

## 10. Déploiement continu (GitHub Actions)

Une fois configuré, `develop` déploie automatiquement en préproduction, et
`main` déclenche un déploiement de production **en attente d'approbation**.

Les deux jobs (`.github/workflows/ci.yml`) dépendent de `lint`, `test`,
`build-web` et `e2e` : rien ne part sur le VPS sans que la chaîne complète
soit verte. Ils se connectent en SSH et exécutent `scripts/deploy-vps.sh`,
qui reconstruit les images, attend le health check de l'API **et** du front,
et échoue en affichant les logs si le service ne répond pas.

La production est sauvegardée avant toute reconstruction par
`scripts/backup-instance.sh` ; un échec de sauvegarde annule le déploiement.

### 10.1 Clé de déploiement (sur le VPS)

Une clé dédiée, distincte de celle qui sert à cloner depuis GitHub :

```bash
ssh-keygen -t ed25519 -f ~/.ssh/github_deploy -N "" -C "github-actions"
```

Autoriser cette clé, en la restreignant au strict nécessaire :

```bash
printf 'restrict,pty %s\n' "$(cat ~/.ssh/github_deploy.pub)" >> ~/.ssh/authorized_keys
chmod 600 ~/.ssh/authorized_keys
```

`restrict` désactive port forwarding, agent forwarding et X11 ; `pty` reste
nécessaire pour que `docker compose` produise une sortie exploitable.

Récupérer la clé privée (à coller dans GitHub) et l'empreinte de l'hôte :

```bash
cat ~/.ssh/github_deploy
ssh-keyscan -t ed25519 <IP_VPS>
```

### 10.2 Secrets GitHub

*Settings → Secrets and variables → Actions → New repository secret* :

| Secret | Valeur |
|---|---|
| `VPS_HOST` | l'IP ou le FQDN du VPS |
| `VPS_USER` | l'utilisateur de déploiement (ex. `debian`) |
| `VPS_SSH_KEY` | contenu **complet** de `~/.ssh/github_deploy`, lignes `BEGIN`/`END` comprises |
| `VPS_KNOWN_HOSTS` | sortie de `ssh-keyscan -t ed25519 <IP_VPS>` |

`VPS_KNOWN_HOSTS` n'est pas optionnel : sans lui, la CI accepterait n'importe
quelle clé d'hôte et un détournement DNS suffirait à rediriger le
déploiement — clé privée comprise — vers une machine tierce.

### 10.3 Environnements GitHub

*Settings → Environments* :

- **`preproduction`** — aucune protection, déploiement automatique.
- **`production`** — cocher *Required reviewers* et s'y ajouter. Le job reste
  en attente jusqu'à validation explicite, et GitHub conserve la trace de qui
  a approuvé quelle mise en production.

### 10.4 Vérification

Pousser sur `develop` : le job *Déploiement préproduction* doit passer au vert
après les E2E. Pousser sur `main` : le job *Déploiement production* attend une
approbation avant de démarrer.

En cas d'échec, les logs du job contiennent les 60 dernières lignes du service
`api` et 30 de `migrate` — dans la plupart des cas, l'erreur y est visible sans
avoir à se connecter au VPS.

### 10.5 Limites connues

- Les images sont **construites sur le VPS**. Le coût CPU/RAM et la durée réelle
  restent à mesurer. Construire les images dans la CI et les
  pousser vers un registre supprimerait cette charge, au prix d'un registre à
  héberger.
- La préparation récupère le SHA testé et garde le checkout en HEAD détachée.
  Une modification locale ou un autre déploiement en cours bloque la préparation.
  Le helper est envoyé par SSH depuis le checkout du pipeline ; il peut donc préparer
  un serveur dont la version précédente ne possédait pas encore ce helper.
- Il n'y a pas de rollback automatique. Un retour à un SHA antérieur doit passer
  par la même préparation et être validé avec les migrations déjà appliquées.
  Revenir au code précédent ne restaure pas automatiquement la base. La restauration
  de sauvegarde nécessite une procédure distincte et vérifiée.
- Le SHA exact du code ne garantit pas des images identiques à celles de la CI :
  la reconstruction et `--pull` sur le serveur restent utilisés. Les tests locaux
  simulent Git/Docker/curl/flock ; SSH n'est pas exécuté et aucun déploiement ni verrou Linux réel n'est validé ici.
