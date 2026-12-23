import type { ErrorResponse, JwtPayload } from "@2d-metaverse/shared";
import type { MiddlewareHandler } from "hono";
import { verifyAccessToken } from "../auth/tokens.ts";

export interface AuthVariables {
  authUser: JwtPayload;
}

export function createAuthMiddleware(
  jwtSecret: string,
): MiddlewareHandler<{ Variables: AuthVariables }> {
  return async (context, next) => {
    const authHeader = context.req.header("authorization");
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return context.json<ErrorResponse>(
        { error: "Missing or invalid authorization header" },
        401,
      );
    }

    const token = authHeader.slice("Bearer ".length).trim();
    if (!token) {
      return context.json<ErrorResponse>(
        { error: "Missing or invalid authorization header" },
        401,
      );
    }

    try {
      const payload = await verifyAccessToken(token, jwtSecret);
      context.set("authUser", payload);
    } catch {
      return context.json<ErrorResponse>(
        { error: "Invalid or expired access token" },
        401,
      );
    }

    await next();
  };
}
