import {
  and,
  eq,
  getPgErrorCode,
  gt,
  isNull,
  PgErrorCode,
  refreshTokens,
  users,
  type Database,
} from "@2d-metaverse/db";
import {
  HttpStatus,
  RefreshRequestSchema,
  SigninRequestSchema,
  SignupRequestSchema,
  toPublicUser,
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
import { parseJsonBody } from "../lib/helpers.ts";
import type { Logger } from "../lib/logger.ts";

export interface AuthRouterDeps {
  db?: Database;
  authConfig: AuthConfig;
  logger: Logger;
}

export function createAuthRouter({ db, authConfig, logger }: AuthRouterDeps) {
  const router = new Hono();

  router.post("/signup", async (context) => {
    if (!db) {
      logger.error("auth.signup.db_unconfigured");
      return context.json<ErrorResponse>(
        { error: "Database not configured" },
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }

    const body = await parseJsonBody(context);
    if (!body.ok) {
      logger.warn("auth.signup.invalid_json");
      return context.json<ErrorResponse>(
        { error: "Invalid JSON body" },
        HttpStatus.BAD_REQUEST,
      );
    }

    const parsed = SignupRequestSchema.safeParse(body.data);
    if (!parsed.success) {
      const reason = parsed.error.issues[0]?.message ?? "Invalid signup payload";
      logger.warn("auth.signup.validation_failed", { reason });
      return context.json<ErrorResponse>(
        { error: reason },
        HttpStatus.BAD_REQUEST,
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
      if (getPgErrorCode(error) === PgErrorCode.UNIQUE_VIOLATION) {
        logger.warn("auth.signup.conflict", { username });
        return context.json<ErrorResponse>(
          { error: "Username or email already exists" },
          HttpStatus.CONFLICT,
        );
      }
      throw error;
    }

    // Store only a SHA-256 hash of the 256-bit random refresh token; unexpected DB
    // failures bubble to the app's global `onError` handler and are logged as 500s.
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
    logger.info("auth.signup.succeeded", {
      userId: createdUser.id,
      username: createdUser.username,
    });

    return context.json<AuthResponse>(
      {
        user: toPublicUser(createdUser),
        accessToken,
        refreshToken,
      },
      HttpStatus.CREATED,
    );
  });

  router.post("/signin", async (context) => {
    if (!db) {
      logger.error("auth.signin.db_unconfigured");
      return context.json<ErrorResponse>(
        { error: "Database not configured" },
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }

    const body = await parseJsonBody(context);
    if (!body.ok) {
      logger.warn("auth.signin.invalid_json");
      return context.json<ErrorResponse>(
        { error: "Invalid JSON body" },
        HttpStatus.BAD_REQUEST,
      );
    }

    const parsed = SigninRequestSchema.safeParse(body.data);
    if (!parsed.success) {
      const reason = parsed.error.issues[0]?.message ?? "Invalid signin payload";
      logger.warn("auth.signin.validation_failed", { reason });
      return context.json<ErrorResponse>(
        { error: reason },
        HttpStatus.BAD_REQUEST,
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
      logger.warn("auth.signin.failed", {
        identifierType: email && username ? "both" : email ? "email" : "username",
      });
      return context.json<ErrorResponse>(
        { error: "Invalid credentials" },
        HttpStatus.UNAUTHORIZED,
      );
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
    logger.info("auth.signin.succeeded", {
      userId: user.id,
      username: user.username,
    });

    return context.json<AuthResponse>(
      {
        user: toPublicUser(user),
        accessToken,
        refreshToken,
      },
      HttpStatus.OK,
    );
  });

  router.post("/refresh", async (context) => {
    if (!db) {
      logger.error("auth.refresh.db_unconfigured");
      return context.json<ErrorResponse>(
        { error: "Database not configured" },
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }

    const body = await parseJsonBody(context);
    if (!body.ok) {
      logger.warn("auth.refresh.invalid_json");
      return context.json<ErrorResponse>(
        { error: "Invalid JSON body" },
        HttpStatus.BAD_REQUEST,
      );
    }

    const parsed = RefreshRequestSchema.safeParse(body.data);
    if (!parsed.success) {
      const reason = parsed.error.issues[0]?.message ?? "Invalid refresh payload";
      logger.warn("auth.refresh.validation_failed", { reason });
      return context.json<ErrorResponse>(
        { error: reason },
        HttpStatus.BAD_REQUEST,
      );
    }

    const incomingHash = hashRefreshToken(parsed.data.refreshToken);
    const now = new Date();
    const nextRefreshToken = generateRefreshToken();
    const nextExpiresAt = new Date(
      now.getTime() + authConfig.refreshTokenTtlSeconds * 1000,
    );

    // Atomically revoke the presented refresh token and issue a rotated replacement.
    // Checking `expiresAt > now` validates that the *refresh token* is still valid —
    // clients can proactively refresh at any time before their short-lived access token expires.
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
      logger.warn("auth.refresh.failed");
      return context.json<ErrorResponse>(
        { error: "Invalid or expired refresh token" },
        HttpStatus.UNAUTHORIZED,
      );
    }

    const accessToken = await signAccessToken(rotatedUser, authConfig);
    logger.info("auth.refresh.succeeded", { userId: rotatedUser.id });

    return context.json<RefreshResponse>(
      {
        accessToken,
        refreshToken: nextRefreshToken,
      },
      HttpStatus.OK,
    );
  });

  return router;
}
