import type { Database } from "@2d-metaverse/db";
import type { HealthResponse } from "@2d-metaverse/shared";
import { Hono } from "hono";

export interface AppDeps {
  db?: Database;
}

export function createApp(_deps: AppDeps = {}) {
  const app = new Hono();

  app.get("/health", (context) => {
    return context.json<HealthResponse>({ status: "ok" });
  });

  return app;
}

export const app = createApp();
