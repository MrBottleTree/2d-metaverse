# AGENTS.md

Guidelines for AI coding agents working in `MrBottleTree/2d-metaverse`.

## Project Goal
Build a multiplayer **2D Metaverse** where users move around a 2D map with `WASD` keys and share proximity-based audio & video when two or more players get close together over the internet.

## Core Principles
1. **Simplicity & minimalism first**: Prefer small, readable modules and minimal dependencies over heavy frameworks, premature abstractions, or boilerplate.
2. **TypeScript end-to-end**: Keep shared types, validation schemas, and WebSocket/HTTP message contracts in a shared workspace package (`packages/shared`) so frontend and backend stay strictly in sync.
3. **Clean separation for scaling**: Keep stateless HTTP APIs, stateful real-time WebSocket servers, frontend UI, and database access cleanly separated under `apps/` and `packages/`.
4. **URL-only database access & DI**: `packages/db` (`createDb(databaseUrl)`, `runMigrations(databaseUrl)`) never reads global env vars or holds module singletons. Pass `{ db }` via dependency injection (e.g., `createApp({ db })`) so unit/functionality tests can stub or omit `db` and integration tests can target isolated temporary databases.
5. **Zero-downtime / backward-compatible DB migrations (Expand-and-Contract)**: Pre-rollout migration Jobs (`k8s/jobs/db-migrate.yaml`) update PostgreSQL *before* old pods are terminated. No two consecutive rollouts may have conflicting schema access patterns—older servers running the previous Drizzle schema must continue operating cleanly while new servers roll out. Split breaking changes (column/table drops, renames, non-null or constraint tightening) across at least two releases (`Expand` → deploy → `Contract`).

## Repository Structure
- `apps/http` — Stateless HTTP API server (`@2d-metaverse/http`) using **Hono** with `@hono/node-server`, organized into sub-routers (`src/routes/health.ts`, `src/routes/auth.ts`, `src/routes/users.ts`) with stateless JWT verification middleware (`src/middleware/auth.ts`). `DATABASE_URL` is optional at startup in `src/index.ts`.
- `apps/*` — Standalone applications (e.g., `web` frontend, `http` API server, `ws` WebSocket server).
- `packages/db` — Shared PostgreSQL schema, Drizzle ORM client factory (`createDb`), programmatic migrator (`runMigrations`), and SQL migrations (`drizzle/`), referenced via `workspace:*`.
- `packages/shared` — Internal shared TypeScript types and API contracts (`@2d-metaverse/shared`), referenced via `workspace:*`.
- `compose.yaml` — Root Docker Compose config defining the `postgres` service (reused by `.devcontainer/compose.yaml`).
- `k8s/` — Kubernetes and Kustomize manifests (`k8s/kustomization.yaml`) for the `metaverse` namespace, including PostgreSQL, `apps/*` services, `k8s/secrets.example.env`, and the pre-rollout migration Job template (`k8s/jobs/db-migrate.yaml`).
- `.github/workflows/cd.yml` — Continuous Deployment workflow that auto-discovers `apps/*/Dockerfile`, pushes images to public GHCR (`ghcr.io/mrbottletree/2d-metaverse/<service>`), runs pre-rollout DB migrations, and deploys to a Linux laptop running `minikube` via Tailscale + OpenSSH and Kustomize.
- `scripts/load-env.mjs` — Zero-dependency Node 22 preload script (`node --import ../../scripts/load-env.mjs`) that silently loads `.env` / `.env.local` (precedence: shell/`containerEnv` > package `.env.local` > package `.env` > root `.env.local` > root `.env`). Reuse this in new apps' `dev`/`start`/`test` scripts and keep `turbo.json` `inputs`/`env` updated.
- `.devcontainer/` — Compose-based Debian Bookworm + Node 22 Linux environment with PostgreSQL for Windows/macOS/Linux hosts.
- `.agents/rules/` — Antigravity workspace-specific rules.
- `.agents/skills/` — Antigravity workspace skills (e.g., `resolve-github-issue` for end-to-end issue resolution with unit commits, PR creation, and CI watching).

## Toolchain & Commands
- **Runtime**: Node.js `>= 22.18` (native TypeScript execution for `dev`/`test` scripts)
- **Package manager**: `pnpm` only (never commit `package-lock.json` or `yarn.lock`).
- **Task runner**: Turborepo (`turbo.json`).
- **HTTP framework**: Hono (`@hono/node-server`).
- **Database & ORM**: PostgreSQL + Drizzle ORM (`drizzle-orm`, `pg`, `drizzle-kit`).
- **Validation**: Zod (schemas defined in `packages/shared`, types inferred via `z.infer`).
- **Testing**: Built-in Node.js test runner (`node --test`).

Common root commands:
```bash
pnpm install       # Install workspace dependencies
pnpm dev           # Run all apps in dev mode
pnpm build         # Build all workspaces
pnpm typecheck     # Typecheck all workspaces
pnpm test          # Run tests across workspaces
pnpm lint          # Lint all workspaces
pnpm db:up         # Start PostgreSQL container via Docker Compose
pnpm db:down       # Stop Docker Compose containers
pnpm db:logs       # Follow PostgreSQL container logs
pnpm db:reset      # Reset PostgreSQL volume and restart
pnpm db:generate   # Generate Drizzle SQL migrations from schema
pnpm db:migrate    # Apply Drizzle SQL migrations using DATABASE_URL
pnpm db:studio     # Launch Drizzle Studio
```

## Git & Workflow Conventions
- Follow the branch name, commit message, and pull request templates in `.agents/rules/git-conventions.md`.
- Never push directly to `main`; create a feature branch and open a Pull Request.
- Keep commits small, logical, and focused (Conventional Commits style, e.g., `feat(...)`, `fix(...)`, `chore(...)`, `docs(...)`).
- Maintain `LF` line endings (`.gitattributes` enforces `eol=lf`).
- Run relevant verification commands (`pnpm build`, `pnpm typecheck`, tests) before committing or opening a PR.
- Update `README.md` and `AGENTS.md` when adding new apps, packages, or architectural conventions.
