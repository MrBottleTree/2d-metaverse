import { createDb } from "@2d-metaverse/db";
import { serve } from "@hono/node-server";
import { createApp } from "./app.ts";
import { loadAuthConfig } from "./auth/config.ts";

const parsedPort = Number(process.env.PORT);
const port = Number.isInteger(parsedPort) && parsedPort > 0 ? parsedPort : 3000;

const databaseUrl = process.env.DATABASE_URL?.trim();
const dbClient = databaseUrl ? createDb(databaseUrl) : undefined;
const authConfig = loadAuthConfig(process.env);
const app = createApp({ db: dbClient?.db, authConfig });

const server = serve(
  {
    fetch: app.fetch,
    port,
  },
  (info) => {
    console.log(`HTTP server listening on http://localhost:${info.port}`);
  },
);

const shutdown = (signal: NodeJS.Signals) => {
  console.log(`Received ${signal}, shutting down HTTP server`);
  server.close(async () => {
    if (dbClient) {
      try {
        await dbClient.close();
      } catch (error) {
        console.error("Error closing database pool:", error);
        process.exitCode = 1;
      }
    }
    process.exit();
  });
};

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
