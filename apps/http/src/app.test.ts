import type { HealthResponse } from "@2d-metaverse/shared";
import assert from "node:assert/strict";
import test from "node:test";
import { app } from "./app.ts";

function isHealthResponse(value: unknown): value is HealthResponse {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }

  const keys = Object.keys(value);
  return (
    keys.length === 1 &&
    keys[0] === "status" &&
    (value as Record<string, unknown>).status === "ok"
  );
}

test("GET /health returns 200 matching HealthResponse", async () => {
  const res = await app.request("/health");
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type") ?? "", /^application\/json\b/);

  const body: unknown = await res.json();
  assert.ok(
    isHealthResponse(body),
    "Response body must implement HealthResponse",
  );

  const expected: HealthResponse = { status: "ok" };
  assert.deepEqual(body, expected);
});
