# 2D Metaverse

A minimalist, multiplayer 2D Metaverse where players explore a shared 2D map using `WASD` keys and automatically connect over audio and video when they move close to one another across the internet.

## Architecture (Planned)

This repository is a `pnpm` + Turborepo monorepo designed for simplicity, AI-friendly development, and horizontal scalability:

```text
2d-metaverse/
├── apps/                 # Deployable applications (web, http, ws)
├── packages/             # Shared libraries (shared types/schemas, db)
├── .devcontainer/        # Minimal Debian Linux + Node 22 devcontainer
├── .agents/rules/        # Antigravity workspace rules
├── AGENTS.md             # AI agent guidelines for this repository
├── pnpm-workspace.yaml
└── turbo.json
```

## Getting Started

### Option 1: Devcontainer (Recommended on Windows)
1. Install Docker Desktop and VS Code with the **Dev Containers** extension.
2. Open this repository in VS Code and run **Dev Containers: Reopen in Container**.
3. The container starts with Debian Linux, Node 22, Corepack/`pnpm`, and automatically runs `pnpm install`.

### Option 2: Local Environment
Requires **Node.js >= 22** and **pnpm** (`corepack enable`).

```bash
pnpm install
```

## Scripts

Run from the repository root (orchestrated by Turborepo):

| Command | Description |
| :--- | :--- |
| `pnpm dev` | Start all apps in development mode |
| `pnpm build` | Build all apps and packages |
| `pnpm typecheck` | Run TypeScript typechecking across workspaces |
| `pnpm lint` | Run linters across workspaces |
| `pnpm clean` | Clean build outputs |
