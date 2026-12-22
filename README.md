# 2D Metaverse

A multiplayer 2D Metaverse where players move around a shared 2D map using `WASD` keys and automatically share audio and video when two or more players get close together over the internet.

## Structure
- `apps/http` — HTTP API server (Hono + `@hono/node-server`), exposing `GET /health` (`PORT`, default `3000`).
- `packages/shared` — Shared TypeScript types and API contracts.

## Quick Start
```bash
pnpm install
pnpm dev
```
