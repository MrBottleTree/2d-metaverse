import { HttpStatus, type HealthResponse } from "@2d-metaverse/shared";
import { Hono } from "hono";

export function createHealthRouter() {
  const router = new Hono();

  router.get("/", (context) => {
    return context.json<HealthResponse>({ status: "ok" }, HttpStatus.OK);
  });

  return router;
}
