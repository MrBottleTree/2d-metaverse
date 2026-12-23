# 2D Metaverse

A multiplayer 2D Metaverse where players move around a shared 2D map using `WASD` keys and automatically share audio and video when two or more players get close together over the internet.

## Structure
- `apps/http` — HTTP API server (Hono + `@hono/node-server`) organized into sub-routers: `/health` (`GET /health`), `/auth` (`POST /auth/signup`, `POST /auth/signin`, `POST /auth/refresh`), and JWT-protected `/users` (`GET /users/:id`). Accepts optional `DATABASE_URL` and auth env overrides (`JWT_SECRET`, `JWT_ACCESS_TOKEN_TTL_SECONDS`, `REFRESH_TOKEN_TTL_SECONDS`) and wires `createApp({ db, authConfig })` via dependency injection.
- `packages/db` — Shared PostgreSQL database package (`@2d-metaverse/db`) using Drizzle ORM + `pg`, exposing URL-only `createDb(databaseUrl)`, `runMigrations(databaseUrl)`, and the `users` and `refresh_tokens` schemas with committed SQL migrations under `packages/db/drizzle/`.
- `packages/shared` — Shared TypeScript types, Zod schemas, and API contracts.
- `compose.yaml` — Standalone PostgreSQL 17 Docker Compose service (also reused automatically by `.devcontainer/compose.yaml`).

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
