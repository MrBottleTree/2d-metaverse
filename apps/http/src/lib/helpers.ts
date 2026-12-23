import type { Context } from "hono";

/**
 * Safely parses a JSON request body without throwing on malformed payloads.
 */
export async function parseJsonBody(
  context: Context,
): Promise<{ ok: true; data: unknown } | { ok: false }> {
  try {
    const data = await context.req.json();
    return { ok: true, data };
  } catch {
    return { ok: false };
  }
}
