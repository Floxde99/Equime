# Equime

Equestrian center management web application — full rewrite (v3) built as part of the French **CDA professional certification** (Concepteur Développeur d'Applications, RNCP37873).

Equime helps an equestrian center run its daily operations: families and riders, horse stable management, recurring course planning, **automatic horse-to-rider assignment**, event registrations, invoicing, volunteering and messaging — with four roles: visitor, client, instructor, admin.

Training context confirmed by the candidate: RI7 school, 2 February–18 December 2026, individual project. The [formation project dossier](docs/dossier-projet-formation.md) is a sourced working draft with dated local evidence; final pagination, the professional dossier and the slide deck are not yet verified deliverables.

## Stack

**JavaScript (ESM, Node 22 target) — no TypeScript.** Zod provides runtime validation, JSDoc documents business contracts, and ESLint checks code quality. These tools do not replace global static type checking; recent local evidence uses Windows/Node 24 and is distinguished from the configured Linux/Node 22 CI.

| Layer | Technologies |
|---|---|
| Frontend (`apps/web`) | React 18, Vite, React Router v7, TanStack Query v5, Zustand, Tailwind CSS 4, shadcn/ui |
| Backend (`apps/api`) | Node.js 22, Express 5, Prisma 7, PostgreSQL 17, Redis 7, custom JWT auth (argon2id, refresh token rotation) |
| Shared (`packages/shared`) | Zod schemas, enums and French labels — single source of truth |
| Infrastructure | Docker Compose (dev / preprod / prod), Nginx, GitHub Actions CI/CD, GitFlow |

## Monorepo layout

```
apps/api          Express 5 REST API (layered: route → validation → controller → service → Prisma)
apps/web          React SPA (feature-based structure)
packages/shared   Zod schemas, enums, labels shared by front and back
docker/nginx      Nginx configurations (dev / preprod / prod)
docs              Project documentation (French): architecture, ADRs, backlog, security, RGPD…
```

## Prerequisites

- Docker Desktop (Compose v2+)
- Node.js ≥ 22 and npm ≥ 10 (for linting, tests and tooling outside containers)

## Quickstart (development)

```bash
cp .env.example .env
npm install
npm run prisma:generate   # generate the Prisma client (transpiled to plain JS)
npm run dev               # or: make dev — starts postgres, redis, api (hot reload), web (vite)
npm run migrate           # apply database migrations
# Seeds require a dedicated local demo database and explicit reset confirmation.
# See docs/contrats/jeux-demo.md; never seed the ordinary development database.
```

- Web app: http://localhost:5173
- API health check: http://localhost:3000/health

## Scripts

| Command | Description |
|---|---|
| `npm run dev` / `make dev` | Start the full dev environment (Docker Compose) |
| `npm run down` / `make down` | Stop and remove containers |
| `npm run logs` / `make logs` | Follow container logs |
| `npm run lint` | Lint the whole monorepo (ESLint flat config) |
| `npm test` | Run tests in all workspaces (Vitest) |
| `npm run migrate` / `make migrate` | Apply Prisma migrations (from Phase 1) |
| `npm run seed` / `make seed` | Reset an explicitly confirmed, dedicated local demo database; see the demo guide |

For the local acceptance session, run `rtk proxy npm run recette:locale` with Docker Desktop available. Open the printed address and follow the [acceptance scenarios](docs/cahier-de-recette.md). Press Enter in the terminal to stop the session and clean its demonstration data. This uses the dedicated local test database.

`rtk proxy npm run test:recette:locale` rehearses the quote, absence, stage cancellation and instructor journeys automatically. Its report is written to `test-results/acceptance-isolated`, alongside the existing seeded and regression suite reports. The CI workflow runs these suites in sequence.

Run the isolated API and browser suites one at a time. They share the dedicated `equime_test` database. The browser runner clears the test data before and after each run so that fixtures from an interrupted run cannot affect the next one.

## Environments

| Environment | Compose file | Purpose |
|---|---|---|
| Development | `docker-compose.yml` | Hot reload, local volumes |
| Preproduction | `docker-compose.preprod.yml` | Production-identical images, acceptance testing |
| Production | `docker-compose.prod.yml` | Multi-stage images, non-root user, Caddy (host) for TLS |

## Documentation

All project documentation lives in [`docs/`](docs/) (in French). Key references:

| Document | Purpose |
|---|---|
| [`architecture.md`](docs/architecture.md) | System overview and layering |
| [`backlog.md`](docs/backlog.md) | Agile backlog (MoSCoW user stories) |
| [`cahier-de-tests.md`](docs/cahier-de-tests.md) | Test catalog |
| [`cahier-de-recette.md`](docs/cahier-de-recette.md) | Acceptance test book (Phase 6) |
| [`deploiement.md`](docs/deploiement.md) | VPS deployment and operations runbook (preprod + prod) |
| [`traceabilite.md`](docs/traceabilite.md) | Requirements → modules → tests matrix |
| [`rgpd.md`](docs/rgpd.md) | GDPR processing, consent, retention |
| [`securite.md`](docs/securite.md) | OWASP controls mapping |
| [`soutenance-plan.md`](docs/soutenance-plan.md) | Demo script for the oral defense |
| [`questions-jury.md`](docs/questions-jury.md) | Anticipated jury Q&A |
| [`design-system.md`](docs/design-system.md) | UI tokens and components |
| [`adr/`](docs/adr/) | Architecture decision records |

## License

Educational project — all rights reserved.

