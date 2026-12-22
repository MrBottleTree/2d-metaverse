import { serve } from "@hono/node-server";
import { app } from "./app.ts";

const parsedPort = Number(process.env.PORT);
const port = Number.isInteger(parsedPort) && parsedPort > 0 ? parsedPort : 3000;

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
  server.close(() => {
    process.exit(0);
  });
};

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
