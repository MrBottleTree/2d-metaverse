import type { User } from "@2d-metaverse/db";
import type { PublicUser } from "@2d-metaverse/shared";
import type { Context } from "hono";

export function toPublicUser(user: User): PublicUser {
  return {
    id: user.id,
    username: user.username,
    email: user.email,
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
  };
}

export function getPgErrorCode(error: unknown): string | undefined {
  if (!error || typeof error !== "object") {
    return undefined;
  }
  const err = error as { code?: unknown; cause?: unknown };
  if (typeof err.code === "string") {
    return err.code;
  }
  if (err.cause && typeof err.cause === "object") {
    const causeCode = (err.cause as { code?: unknown }).code;
    if (typeof causeCode === "string") {
      return causeCode;
    }
  }
  return undefined;
}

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
