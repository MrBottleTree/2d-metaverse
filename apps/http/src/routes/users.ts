import { eq, users, type Database } from "@2d-metaverse/db";
import {
  UserIdParamSchema,
  type ErrorResponse,
  type PublicUser,
} from "@2d-metaverse/shared";
import { Hono } from "hono";
import type { AuthConfig } from "../auth/config.ts";
import { toPublicUser } from "../lib/helpers.ts";
import {
  createAuthMiddleware,
  type AuthVariables,
} from "../middleware/auth.ts";

export interface UsersRouterDeps {
  db?: Database;
  authConfig: AuthConfig;
}

export function createUsersRouter({ db, authConfig }: UsersRouterDeps) {
  const router = new Hono<{ Variables: AuthVariables }>();

  router.use("*", createAuthMiddleware(authConfig.jwtSecret));

  router.get("/:id", async (context) => {
    if (!db) {
      return context.json<ErrorResponse>(
        { error: "Database not configured" },
        503,
      );
    }

    const parsedParams = UserIdParamSchema.safeParse({
      id: context.req.param("id"),
    });
    if (!parsedParams.success) {
      return context.json<ErrorResponse>({ error: "Invalid user ID" }, 400);
    }

    const [user] = await db
      .select()
      .from(users)
      .where(eq(users.id, parsedParams.data.id))
      .limit(1);

    if (!user) {
      return context.json<ErrorResponse>({ error: "User not found" }, 404);
    }

    return context.json<PublicUser>(toPublicUser(user), 200);
  });

  return router;
}
