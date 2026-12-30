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

## Continuous Deployment (Local `minikube`)
Pushes to `main` (or manual `workflow_dispatch` runs) trigger [`.github/workflows/cd.yml`](.github/workflows/cd.yml) to deploy services to a Linux laptop running `minikube` in the `metaverse` namespace (no public ingress yet):

```text
Push to main / workflow_dispatch
  → Auto-discover apps/*/Dockerfile & build multi-stage Docker images (context: .)
  → Push changed images to Public GHCR (ghcr.io/mrbottletree/2d-metaverse/<service>:sha-<7-char-sha> + latest)
  → Join Tailscale & OpenSSH to laptop
  → Sync metaverse-secrets from ~/.config/2d-metaverse/secrets.env
  → Run pre-rollout DB migration Job (k8s/jobs/db-migrate.yaml → node /app/packages/db/dist/run-migrate.js)
  → Update image tags in k8s/kustomization.yaml & kubectl apply -k k8s/ + verify rollout status
```

> **Backward-Compatible Migrations (Expand-and-Contract):** Because `db-migrate` runs *before* old pods are terminated, schema changes must remain compatible with the previously deployed server. Split breaking changes (column/table drops, renames, non-null tightening) across at least two releases (`Expand` → deploy → `Contract`).

### Required GitHub Actions Repository Secrets
Configure these secrets under **Settings → Secrets and variables → Actions**:
- `TS_AUTHKEY` — Tailscale auth key (ephemeral/reusable) allowing the GitHub Actions runner to join your tailnet.
- `LAPTOP_HOST` — Tailscale IP or MagicDNS hostname of the Linux laptop.
- `LAPTOP_USER` — Linux username for OpenSSH on the laptop.
- `SSH_PRIVATE_KEY` — Private SSH key whose public key is in `~/.ssh/authorized_keys` on the laptop.

### One-Time Linux Laptop Bootstrap
1. **Prerequisites**: Install Tailscale, OpenSSH server, `minikube`, `kubectl`, and `kustomize` (recommended; the workflow falls back to `awk` if standalone `kustomize` is absent), then start the cluster:
   ```bash
   minikube start
   ```
2. **Create laptop-local secrets** from [`k8s/secrets.example.env`](k8s/secrets.example.env) (do not wrap values in quotes, and keep `POSTGRES_*` consistent with `DATABASE_URL`):
   ```bash
   mkdir -p ~/.config/2d-metaverse
   cp k8s/secrets.example.env ~/.config/2d-metaverse/secrets.env
   chmod 600 ~/.config/2d-metaverse/secrets.env
   ```
   Edit `~/.config/2d-metaverse/secrets.env` with real values for `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, `DATABASE_URL`, and `JWT_SECRET`. Each deploy idempotently syncs this file into Kubernetes Secret `metaverse-secrets`.
3. **Make GHCR packages public**: After the first push to `main` creates `ghcr.io/mrbottletree/2d-metaverse/http`, change its package visibility to **Public** in GitHub Packages settings so `minikube` can pull images without `imagePullSecrets`.

### Accessing Services Locally (Load Testing)
Forward the `http` service (`port 80` → container `port 3000`) to your laptop and verify health:
```bash
kubectl -n metaverse port-forward svc/http 3000:80
curl http://localhost:3000/health   # -> 200 {"status":"ok"}
```

### Manual Re-Deploy (`workflow_dispatch`)
If the laptop was asleep or offline during a push to `main`, trigger `.github/workflows/cd.yml` manually from the **Actions → CD → Run workflow** button (or `gh workflow run cd.yml`) with `services` set to `all` or a comma-separated list (e.g., `http`).

### Adding a New Service (`apps/ws`, `apps/web`) to CD
- Add a multi-stage `apps/<service>/Dockerfile` built with repo root `.` as context (`.github/workflows/cd.yml` auto-discovers every `apps/*/Dockerfile` automatically).
- Add Kubernetes manifests under `k8s/<service>/` (`deployment.yaml`, `service.yaml`, and optional `configmap.yaml`) targeting namespace `metaverse` and image `ghcr.io/mrbottletree/2d-metaverse/<service>:latest`.
- Register the manifests under `resources:` and the image under `images:` in [`k8s/kustomization.yaml`](k8s/kustomization.yaml).
- If new secrets are needed, add placeholders to [`k8s/secrets.example.env`](k8s/secrets.example.env) and real values to `~/.config/2d-metaverse/secrets.env` on the laptop.
- After the first push to `main`, set the new GHCR package (`ghcr.io/mrbottletree/2d-metaverse/<service>`) visibility to **Public**.
