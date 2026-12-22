---
description: Minimalism, pnpm workspace discipline, and verification standards for 2d-metaverse
---

# Antigravity Workspace Rules

- **Minimalism gate**: Before adding a new dependency, framework, or config file, verify that a simpler built-in or lightweight alternative is not sufficient.
- **Package manager**: Always use `pnpm` (e.g. `pnpm add`, `pnpm --filter <pkg> ...`). Never run `npm install` or `yarn` inside this repository.
- **Shared contracts**: Any HTTP payload or WebSocket event shared between client and server must live in `packages/shared` once created—never duplicate types across `apps/`.
- **Verification**: Always run `pnpm build` (and `pnpm typecheck` / tests when present) after code changes and confirm zero errors before committing.
- **Devcontainer hygiene**: Keep `.devcontainer/` minimal (standard Linux Node 22 + default terminal) and preserve `LF` line endings across all files.
