import type { Database } from "@2d-metaverse/db";
import { Hono } from "hono";
import { resolveAuthConfig, type AuthConfig } from "./auth/config.ts";
import { createAuthRouter } from "./routes/auth.ts";
import { createHealthRouter } from "./routes/health.ts";
import { createUsersRouter } from "./routes/users.ts";

export interface AppDeps {
  db?: Database;
  authConfig?: Partial<AuthConfig>;
}

export function createApp(deps: AppDeps = {}) {
  const authConfig = resolveAuthConfig(deps.authConfig);
  const app = new Hono();

  app.route("/health", createHealthRouter());
  app.route("/auth", createAuthRouter({ db: deps.db, authConfig }));
  app.route("/users", createUsersRouter({ db: deps.db, authConfig }));

  return app;
}

export const app = createApp();
