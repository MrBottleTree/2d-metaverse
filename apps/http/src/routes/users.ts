import { eq, users, type Database } from "@2d-metaverse/db";
import {
  HttpStatus,
  toPublicUser,
  UserIdParamSchema,
  type ErrorResponse,
  type PublicUser,
} from "@2d-metaverse/shared";
import { Hono } from "hono";
import type { AuthConfig } from "../auth/config.ts";
import type { Logger } from "../lib/logger.ts";
import {
  createAuthMiddleware,
  type AuthVariables,
} from "../middleware/auth.ts";

export interface UsersRouterDeps {
  db?: Database;
  authConfig: AuthConfig;
  logger: Logger;
}

export function createUsersRouter({ db, authConfig, logger }: UsersRouterDeps) {
  const router = new Hono<{ Variables: AuthVariables }>();

  router.use("*", createAuthMiddleware(authConfig.jwtSecret, logger));

  router.get("/:id", async (context) => {
    if (!db) {
      logger.error("users.get.db_unconfigured");
      return context.json<ErrorResponse>(
        { error: "Database not configured" },
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }

    const parsedParams = UserIdParamSchema.safeParse({
      id: context.req.param("id"),
    });
    if (!parsedParams.success) {
      logger.warn("users.get.invalid_id", {
        requestedBy: context.get("authUser").sub,
      });
      return context.json<ErrorResponse>(
        { error: "Invalid user ID" },
        HttpStatus.BAD_REQUEST,
      );
    }

    const [user] = await db
      .select()
      .from(users)
      .where(eq(users.id, parsedParams.data.id))
      .limit(1);

    if (!user) {
      logger.warn("users.get.not_found", {
        targetUserId: parsedParams.data.id,
        requestedBy: context.get("authUser").sub,
      });
      return context.json<ErrorResponse>(
        { error: "User not found" },
        HttpStatus.NOT_FOUND,
      );
    }

    logger.info("users.get.succeeded", {
      targetUserId: user.id,
      requestedBy: context.get("authUser").sub,
    });

    // Always project through `toPublicUser` so `passwordHash` is never exposed.
    return context.json<PublicUser>(toPublicUser(user), HttpStatus.OK);
  });

  return router;
}
