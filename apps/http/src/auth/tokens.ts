import { JwtPayloadSchema, type JwtPayload } from "@2d-metaverse/shared";
import { sign, verify } from "hono/jwt";
import { createHash, randomBytes } from "node:crypto";
import type { AuthConfig } from "./config.ts";

export interface AccessTokenSubject {
  id: string;
  username: string;
  email: string;
}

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

export async function verifyAccessToken(
  token: string,
  jwtSecret: string,
): Promise<JwtPayload> {
  const rawPayload = await verify(token, jwtSecret, "HS256");
  return JwtPayloadSchema.parse(rawPayload);
}

export function generateRefreshToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashRefreshToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}
