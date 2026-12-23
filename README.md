# 2D Metaverse

A multiplayer 2D Metaverse where players move around a shared 2D map using `WASD` keys and automatically share audio and video when two or more players get close together over the internet.

## Structure
- `apps/http` — HTTP API server (Hono + `@hono/node-server`), exposing `GET /health` (`PORT`, default `3000`). Accepts an optional `DATABASE_URL` and wires `createApp({ db })` via dependency injection.
- `packages/db` — Shared PostgreSQL database package (`@2d-metaverse/db`) using Drizzle ORM + `pg`, exposing URL-only `createDb(databaseUrl)`, `runMigrations(databaseUrl)`, and the `users` schema with committed SQL migrations under `packages/db/drizzle/`.
- `packages/shared` — Shared TypeScript types and API contracts.
- `compose.yaml` — Standalone PostgreSQL 17 Docker Compose service (also reused automatically by `.devcontainer/compose.yaml`).
- `k8s/` — Kubernetes Kustomize base, `staging`/`prod` overlays, and Flux GitOps manifests.
- `docs/deployment.md` — Ubuntu Server laptop tuning, `k3s` + Flux setup, and production promotion guide.

## Quick Start
```bash
pnpm install
pnpm dev
```

## Database & Migrations
Inside the devcontainer, PostgreSQL starts automatically and `DATABASE_URL` is configured via `containerEnv` (`postgresql://postgres:postgres@postgres:5432/metaverse`).

Outside the devcontainer, start PostgreSQL from the repo root and copy `.env.example` to `.env` (`.env` and `.env.local` at the repo root or package directory are loaded automatically by `test`, `dev`, `start`, and `db:*` scripts via `scripts/load-env.mjs`, without overriding already-set environment variables):
```bash
cp .env.example .env
pnpm db:up
pnpm db:migrate
```

Useful database commands:
```bash
pnpm db:up         # Start PostgreSQL container
pnpm db:down       # Stop containers
pnpm db:logs       # Tail PostgreSQL logs
pnpm db:reset      # Wipe volume and recreate PostgreSQL
pnpm db:generate   # Generate SQL migration from schema changes
pnpm db:migrate    # Apply committed migrations to DATABASE_URL
pnpm db:studio     # Open Drizzle Studio
```

## Testing with Databases
- **Functionality / unit tests**: Pass a stub/fake `db` (or omit it) into `createApp({ db })`.
- **Integration tests**: Set `TEST_DATABASE_URL` (or `DATABASE_URL`) and run `pnpm --filter @2d-metaverse/db test`. The test suite creates an isolated temporary database on that server, applies migrations via `runMigrations(url)`, runs assertions, and drops it on teardown.

## Deployment (Continuous Deployment)
Merging to `main` runs tests, builds the multi-stage container image (`apps/http/Dockerfile`), pushes it to GHCR (`ghcr.io/mrbottletree/2d-metaverse-http:sha-<short-sha>`), and updates the `gitops-staging` branch for pull-based reconciliation by Flux on `k3s`. Use the **Promote to Production** GitHub Action to promote a tested staging release to `gitops-prod`. See [`docs/deployment.md`](docs/deployment.md) for server setup and operations.
