import {
  HttpStatus,
  type ErrorResponse,
  type JwtPayload,
} from "@2d-metaverse/shared";
import type { MiddlewareHandler } from "hono";
import { verifyAccessToken } from "../auth/tokens.ts";
import type { Logger } from "../lib/logger.ts";

export interface AuthVariables {
  authUser: JwtPayload;
}

/**
 * Verifies the Bearer JWT signature and expiry statelessly (no database lookup)
 * and attaches the verified claims to `context.get("authUser")`.
 */
export function createAuthMiddleware(
  jwtSecret: string,
  logger?: Logger,
): MiddlewareHandler<{ Variables: AuthVariables }> {
  return async (context, next) => {
    const authHeader = context.req.header("authorization");
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      logger?.warn("auth.middleware.missing_header", {
        method: context.req.method,
        path: context.req.path,
      });
      return context.json<ErrorResponse>(
        { error: "Missing or invalid authorization header" },
        HttpStatus.UNAUTHORIZED,
      );
    }

    const token = authHeader.slice("Bearer ".length).trim();
    if (!token) {
      logger?.warn("auth.middleware.missing_header", {
        method: context.req.method,
        path: context.req.path,
      });
      return context.json<ErrorResponse>(
        { error: "Missing or invalid authorization header" },
        HttpStatus.UNAUTHORIZED,
      );
    }

    try {
      const payload = await verifyAccessToken(token, jwtSecret);
      context.set("authUser", payload);
      logger?.info("auth.middleware.authenticated", {
        userId: payload.sub,
        path: context.req.path,
      });
    } catch {
      logger?.warn("auth.middleware.invalid_token", {
        method: context.req.method,
        path: context.req.path,
      });
      return context.json<ErrorResponse>(
        { error: "Invalid or expired access token" },
        HttpStatus.UNAUTHORIZED,
      );
    }

    await next();
  };
}
