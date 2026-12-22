import type { HealthResponse } from "@2d-metaverse/shared";
import { Hono } from "hono";

export const app = new Hono();

app.get("/health", (context) => {
  return context.json<HealthResponse>({ status: "ok" });
});
