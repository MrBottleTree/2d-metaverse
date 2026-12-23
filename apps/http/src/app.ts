import type { Database } from "@2d-metaverse/db";
import { HttpStatus, type ErrorResponse } from "@2d-metaverse/shared";
import { Hono } from "hono";
import { resolveAuthConfig, type AuthConfig } from "./auth/config.ts";
import { createLogger, type Logger } from "./lib/logger.ts";
import { createRequestLoggerMiddleware } from "./middleware/logger.ts";
import { createAuthRouter } from "./routes/auth.ts";
import { createHealthRouter } from "./routes/health.ts";
import { createUsersRouter } from "./routes/users.ts";

export interface AppDeps {
  db?: Database;
  authConfig?: Partial<AuthConfig>;
  logger?: Logger;
}

export function createApp(deps: AppDeps = {}) {
  const authConfig = resolveAuthConfig(deps.authConfig);
  const logger = deps.logger ?? createLogger();
  const app = new Hono();

  app.use("*", createRequestLoggerMiddleware(logger));

  // Catch any unhandled route/DB errors so they are logged and never leak stack traces.
  app.onError((error, context) => {
    logger.error("http.unhandled_error", {
      method: context.req.method,
      path: context.req.path,
      message: error.message,
    });
    return context.json<ErrorResponse>(
      { error: "Internal server error" },
      HttpStatus.INTERNAL_SERVER_ERROR,
    );
  });

  app.route("/health", createHealthRouter());
  app.route("/auth", createAuthRouter({ db: deps.db, authConfig, logger }));
  app.route("/users", createUsersRouter({ db: deps.db, authConfig, logger }));

  return app;
}

export const app = createApp();
