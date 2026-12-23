import { JwtPayloadSchema, type JwtPayload } from "@2d-metaverse/shared";
import { sign, verify } from "hono/jwt";
import { createHash, randomBytes } from "node:crypto";
import type { AuthConfig } from "./config.ts";

export interface AccessTokenSubject {
  id: string;
  username: string;
  email: string;
}

/**
 * Issues a short-lived HS256 JWT access token that downstream routes and servers
 * can verify statelessly without querying PostgreSQL.
 */
export async function signAccessToken(
  user: AccessTokenSubject,
  config: Pick<AuthConfig, "jwtSecret" | "accessTokenTtlSeconds">,
): Promise<string> {
  const iat = Math.floor(Date.now() / 1000);
  const exp = iat + config.accessTokenTtlSeconds;

  const payload: JwtPayload = {
    sub: user.id,
    username: user.username,
    email: user.email,
    iat,
    exp,
  };

  return sign(payload, config.jwtSecret, "HS256");
}

/**
 * Verifies the HS256 signature and `exp` claim, then validates the payload shape
 * against `JwtPayloadSchema`.
 */
export async function verifyAccessToken(
  token: string,
  jwtSecret: string,
): Promise<JwtPayload> {
  const rawPayload = await verify(token, jwtSecret, "HS256");
  return JwtPayloadSchema.parse(rawPayload);
}

/**
 * Generates a 256-bit cryptographically random opaque refresh token for the client.
 */
export function generateRefreshToken(): string {
  return randomBytes(32).toString("base64url");
}

/**
 * Hashes a refresh token with SHA-256 before storing or querying in PostgreSQL
 * so raw refresh tokens are never persisted at rest.
 */
export function hashRefreshToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}
