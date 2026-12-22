import { HealthResponseSchema } from "@2d-metaverse/shared";
import assert from "node:assert/strict";
import test from "node:test";
import { app } from "./app.ts";

test("GET /health returns 200 matching HealthResponse", async () => {
  const res = await app.request("/health");
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type") ?? "", /^application\/json\b/);

  const body = HealthResponseSchema.parse(await res.json());
  assert.equal(body.status, "ok");
});
