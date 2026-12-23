import {
  and,
  eq,
  gt,
  isNull,
  refreshTokens,
  users,
  type Database,
} from "@2d-metaverse/db";
import {
  RefreshRequestSchema,
  SigninRequestSchema,
  SignupRequestSchema,
  type AuthResponse,
  type ErrorResponse,
  type RefreshResponse,
} from "@2d-metaverse/shared";
import { Hono } from "hono";
import type { AuthConfig } from "../auth/config.ts";
import { hashPassword, verifyPassword } from "../auth/password.ts";
import {
  generateRefreshToken,
  hashRefreshToken,
  signAccessToken,
} from "../auth/tokens.ts";
import {
  getPgErrorCode,
  parseJsonBody,
  toPublicUser,
} from "../lib/helpers.ts";

export interface AuthRouterDeps {
  db?: Database;
  authConfig: AuthConfig;
}

export function createAuthRouter({ db, authConfig }: AuthRouterDeps) {
  const router = new Hono();

  router.post("/signup", async (context) => {
    if (!db) {
      return context.json<ErrorResponse>(
        { error: "Database not configured" },
        503,
      );
    }

    const body = await parseJsonBody(context);
    if (!body.ok) {
      return context.json<ErrorResponse>({ error: "Invalid JSON body" }, 400);
    }

    const parsed = SignupRequestSchema.safeParse(body.data);
    if (!parsed.success) {
      return context.json<ErrorResponse>(
        { error: parsed.error.issues[0]?.message ?? "Invalid signup payload" },
        400,
      );
    }

    const { username, email, password } = parsed.data;
    const passwordHash = await hashPassword(password);

    let createdUser;
    try {
      const [inserted] = await db
        .insert(users)
        .values({ username, email, passwordHash })
        .returning();
      createdUser = inserted;
    } catch (error) {
      if (getPgErrorCode(error) === "23505") {
        return context.json<ErrorResponse>(
          { error: "Username or email already exists" },
          409,
        );
      }
      throw error;
    }

    const refreshToken = generateRefreshToken();
    const expiresAt = new Date(
      Date.now() + authConfig.refreshTokenTtlSeconds * 1000,
    );

    await db.insert(refreshTokens).values({
      userId: createdUser.id,
      tokenHash: hashRefreshToken(refreshToken),
      expiresAt,
    });

    const accessToken = await signAccessToken(createdUser, authConfig);

    return context.json<AuthResponse>(
      {
        user: toPublicUser(createdUser),
        accessToken,
        refreshToken,
      },
      201,
    );
  });

  router.post("/signin", async (context) => {
    if (!db) {
      return context.json<ErrorResponse>(
        { error: "Database not configured" },
        503,
      );
    }

    const body = await parseJsonBody(context);
    if (!body.ok) {
      return context.json<ErrorResponse>({ error: "Invalid JSON body" }, 400);
    }

    const parsed = SigninRequestSchema.safeParse(body.data);
    if (!parsed.success) {
      return context.json<ErrorResponse>(
        { error: parsed.error.issues[0]?.message ?? "Invalid signin payload" },
        400,
      );
    }

    const { email, username, password } = parsed.data;
    const condition =
      email && username
        ? and(eq(users.email, email), eq(users.username, username))
        : email
          ? eq(users.email, email)
          : eq(users.username, username!);

    const [user] = await db.select().from(users).where(condition).limit(1);

    if (!user || !(await verifyPassword(password, user.passwordHash))) {
      return context.json<ErrorResponse>({ error: "Invalid credentials" }, 401);
    }

    const refreshToken = generateRefreshToken();
    const expiresAt = new Date(
      Date.now() + authConfig.refreshTokenTtlSeconds * 1000,
    );

    await db.insert(refreshTokens).values({
      userId: user.id,
      tokenHash: hashRefreshToken(refreshToken),
      expiresAt,
    });

    const accessToken = await signAccessToken(user, authConfig);

    return context.json<AuthResponse>(
      {
        user: toPublicUser(user),
        accessToken,
        refreshToken,
      },
      200,
    );
  });

  router.post("/refresh", async (context) => {
    if (!db) {
      return context.json<ErrorResponse>(
        { error: "Database not configured" },
        503,
      );
    }

    const body = await parseJsonBody(context);
    if (!body.ok) {
      return context.json<ErrorResponse>({ error: "Invalid JSON body" }, 400);
    }

    const parsed = RefreshRequestSchema.safeParse(body.data);
    if (!parsed.success) {
      return context.json<ErrorResponse>(
        { error: parsed.error.issues[0]?.message ?? "Invalid refresh payload" },
        400,
      );
    }

    const incomingHash = hashRefreshToken(parsed.data.refreshToken);
    const now = new Date();
    const nextRefreshToken = generateRefreshToken();
    const nextExpiresAt = new Date(
      now.getTime() + authConfig.refreshTokenTtlSeconds * 1000,
    );

    const rotatedUser = await db.transaction(async (tx) => {
      const [revoked] = await tx
        .update(refreshTokens)
        .set({ revokedAt: now })
        .where(
          and(
            eq(refreshTokens.tokenHash, incomingHash),
            isNull(refreshTokens.revokedAt),
            gt(refreshTokens.expiresAt, now),
          ),
        )
        .returning({ userId: refreshTokens.userId });

      if (!revoked) {
        return undefined;
      }

      const [user] = await tx
        .select()
        .from(users)
        .where(eq(users.id, revoked.userId))
        .limit(1);

      if (!user) {
        return undefined;
      }

      await tx.insert(refreshTokens).values({
        userId: user.id,
        tokenHash: hashRefreshToken(nextRefreshToken),
        expiresAt: nextExpiresAt,
      });

      return user;
    });

    if (!rotatedUser) {
      return context.json<ErrorResponse>(
        { error: "Invalid or expired refresh token" },
        401,
      );
    }

    const accessToken = await signAccessToken(rotatedUser, authConfig);

    return context.json<RefreshResponse>(
      {
        accessToken,
        refreshToken: nextRefreshToken,
      },
      200,
    );
  });

  return router;
}
