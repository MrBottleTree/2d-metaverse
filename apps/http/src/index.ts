import { createDb } from "@2d-metaverse/db";
import { serve } from "@hono/node-server";
import { createApp } from "./app.ts";
import { loadAuthConfig } from "./auth/config.ts";
import { createLogger } from "./lib/logger.ts";

const logger = createLogger();

const parsedPort = Number(process.env.PORT);
const port = Number.isInteger(parsedPort) && parsedPort > 0 ? parsedPort : 3000;

const databaseUrl = process.env.DATABASE_URL?.trim();
const dbClient = databaseUrl ? createDb(databaseUrl) : undefined;
const authConfig = loadAuthConfig(process.env);
const app = createApp({ db: dbClient?.db, authConfig, logger });

const server = serve(
  {
    fetch: app.fetch,
    port,
  },
  (info) => {
    logger.info("http.server.started", {
      port: info.port,
      databaseConfigured: Boolean(dbClient),
    });
  },
);

const shutdown = (signal: NodeJS.Signals) => {
  logger.info("http.server.shutting_down", { signal });
  server.close(async () => {
    if (dbClient) {
      try {
        await dbClient.close();
        logger.info("http.server.db_closed");
      } catch (error) {
        logger.error("http.server.db_close_failed", {
          message: error instanceof Error ? error.message : String(error),
        });
        process.exitCode = 1;
      }
    }
    process.exit();
  });
};

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
