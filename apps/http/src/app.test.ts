import {
  createDb,
  eq,
  refreshTokens,
  runMigrations,
  type Database,
  type DatabaseClient,
} from "@2d-metaverse/db";
import {
  AuthResponseSchema,
  ErrorResponseSchema,
  HealthResponseSchema,
  HttpStatus,
  PublicUserSchema,
  RefreshResponseSchema,
} from "@2d-metaverse/shared";
import { Hono } from "hono";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { after, before, beforeEach, describe, it } from "node:test";
import { createApp } from "./app.ts";
import {
  loadAuthConfig,
  resolveAuthConfig,
  type AuthConfig,
} from "./auth/config.ts";
import { hashPassword, verifyPassword } from "./auth/password.ts";
import {
  hashRefreshToken,
  signAccessToken,
  verifyAccessToken,
} from "./auth/tokens.ts";
import { createLogger, type LogEntry, type LogLevel } from "./lib/logger.ts";
import {
  createAuthMiddleware,
  type AuthVariables,
} from "./middleware/auth.ts";
import { createRequestLoggerMiddleware } from "./middleware/logger.ts";

const TEST_AUTH_CONFIG: AuthConfig = {
  jwtSecret: "test-jwt-secret-key-for-unit-and-integration-tests",
  accessTokenTtlSeconds: 900,
  refreshTokenTtlSeconds: 604800,
};

function createTestLogger() {
  const entries: LogEntry[] = [];
  const rawLines: string[] = [];
  const logger = createLogger((_level: LogLevel, line: string) => {
    rawLines.push(line);
    entries.push(JSON.parse(line) as LogEntry);
  });
  return { logger, entries, rawLines };
}

function jsonRequest(
  path: string,
  body: unknown,
  headers: Record<string, string> = {},
): Request {
  return new Request(`http://localhost${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...headers,
    },
    body: JSON.stringify(body),
  });
}

describe("apps/http unit tests", () => {
  it("GET /health returns 200 matching HealthResponse", async () => {
    const { logger } = createTestLogger();
    const testApp = createApp({ logger });
    const res = await testApp.request("/health");
    assert.equal(res.status, HttpStatus.OK);
    assert.match(res.headers.get("content-type") ?? "", /^application\/json\b/);

    const body = HealthResponseSchema.parse(await res.json());
    assert.equal(body.status, "ok");
  });

  it("createLogger emits structured JSON log entries for info, warn, and error", () => {
    const { logger, entries } = createTestLogger();

    logger.info("server.started", { port: 3000 });
    logger.warn("auth.failed", { reason: "invalid" });
    logger.error("db.down", { code: "ECONNREFUSED" });

    assert.equal(entries.length, 3);
    assert.equal(entries[0].level, "info");
    assert.equal(entries[0].event, "server.started");
    assert.equal(entries[0].port, 3000);
    assert.ok(Date.parse(entries[0].timestamp) > 0);

    assert.equal(entries[1].level, "warn");
    assert.equal(entries[1].event, "auth.failed");

    assert.equal(entries[2].level, "error");
    assert.equal(entries[2].event, "db.down");
  });

  it("request logger middleware logs 2xx as info, 4xx as warn, and 5xx as error", async () => {
    const { logger, entries } = createTestLogger();
    const loggedApp = new Hono();
    loggedApp.use("*", createRequestLoggerMiddleware(logger));
    loggedApp.get("/ok", (c) => c.json({ ok: true }, HttpStatus.OK));
    loggedApp.get("/bad", (c) =>
      c.json({ error: "bad" }, HttpStatus.BAD_REQUEST),
    );
    loggedApp.get("/boom", (c) =>
      c.json({ error: "boom" }, HttpStatus.INTERNAL_SERVER_ERROR),
    );

    await loggedApp.request("/ok");
    await loggedApp.request("/bad");
    await loggedApp.request("/boom");

    assert.equal(entries.length, 3);
    assert.equal(entries[0].level, "info");
    assert.equal(entries[0].event, "http.request");
    assert.equal(entries[0].status, HttpStatus.OK);
    assert.equal(entries[0].path, "/ok");
    assert.equal(typeof entries[0].durationNs, "string");
    assert.match(entries[0].durationNs as string, /^\d+$/);
    assert.ok(BigInt(entries[0].durationNs as string) >= 0n);

    assert.equal(entries[1].level, "warn");
    assert.equal(entries[1].status, HttpStatus.BAD_REQUEST);

    assert.equal(entries[2].level, "error");
    assert.equal(entries[2].status, HttpStatus.INTERNAL_SERVER_ERROR);
  });

  it("global onError handler logs unhandled errors and returns 500 without leaking internals", async () => {
    const { logger, entries } = createTestLogger();
    const failingDb = {
      select: () => {
        throw new Error("simulated database connection failure");
      },
    } as unknown as Database;

    const testApp = createApp({
      db: failingDb,
      authConfig: TEST_AUTH_CONFIG,
      logger,
    });

    const res = await testApp.request(
      jsonRequest("/auth/signin", {
        email: "alice@example.com",
        password: "password123",
      }),
    );

    assert.equal(res.status, HttpStatus.INTERNAL_SERVER_ERROR);
    const body = ErrorResponseSchema.parse(await res.json());
    assert.equal(body.error, "Internal server error");

    const errorLog = entries.find((e) => e.event === "http.unhandled_error");
    assert.ok(errorLog);
    assert.equal(errorLog.level, "error");
    assert.equal(errorLog.message, "simulated database connection failure");
  });

  it("hashes and verifies passwords with unique salts", async () => {
    const hash1 = await hashPassword("correct-horse-battery-staple");
    const hash2 = await hashPassword("correct-horse-battery-staple");

    assert.notEqual(hash1, hash2);
    assert.equal(
      await verifyPassword("correct-horse-battery-staple", hash1),
      true,
    );
    assert.equal(await verifyPassword("wrong-password", hash1), false);
    assert.equal(await verifyPassword("anything", "malformed-hash"), false);
  });

  it("signs and verifies JWT access tokens statelessly", async () => {
    const subject = {
      id: randomUUID(),
      username: "alice",
      email: "alice@example.com",
    };

    const token = await signAccessToken(subject, TEST_AUTH_CONFIG);
    const payload = await verifyAccessToken(token, TEST_AUTH_CONFIG.jwtSecret);

    assert.equal(payload.sub, subject.id);
    assert.equal(payload.username, subject.username);
    assert.equal(payload.email, subject.email);
    assert.equal(
      payload.exp - payload.iat,
      TEST_AUTH_CONFIG.accessTokenTtlSeconds,
    );

    await assert.rejects(() => verifyAccessToken(token, "wrong-secret"));

    const expiredToken = await signAccessToken(subject, {
      jwtSecret: TEST_AUTH_CONFIG.jwtSecret,
      accessTokenTtlSeconds: -10,
    });
    await assert.rejects(() =>
      verifyAccessToken(expiredToken, TEST_AUTH_CONFIG.jwtSecret),
    );
  });

  it("auth middleware verifies Bearer JWT without a database and logs outcomes", async () => {
    const { logger, entries } = createTestLogger();
    const protectedApp = new Hono<{ Variables: AuthVariables }>();
    protectedApp.use(
      "*",
      createAuthMiddleware(TEST_AUTH_CONFIG.jwtSecret, logger),
    );
    protectedApp.get("/me", (context) => {
      return context.json(context.get("authUser"));
    });

    const missingRes = await protectedApp.request("/me");
    assert.equal(missingRes.status, HttpStatus.UNAUTHORIZED);

    const emptyTokenRes = await protectedApp.request("/me", {
      headers: { authorization: "Bearer   " },
    });
    assert.equal(emptyTokenRes.status, HttpStatus.UNAUTHORIZED);

    const invalidRes = await protectedApp.request("/me", {
      headers: { authorization: "Bearer not-a-jwt" },
    });
    assert.equal(invalidRes.status, HttpStatus.UNAUTHORIZED);

    const subject = {
      id: randomUUID(),
      username: "alice",
      email: "alice@example.com",
    };
    const token = await signAccessToken(subject, TEST_AUTH_CONFIG);
    const validRes = await protectedApp.request("/me", {
      headers: { authorization: `Bearer ${token}` },
    });
    assert.equal(validRes.status, HttpStatus.OK);
    const body = (await validRes.json()) as { sub: string; username: string };
    assert.equal(body.sub, subject.id);
    assert.equal(body.username, subject.username);

    assert.deepEqual(
      entries.map((e) => e.event),
      [
        "auth.middleware.missing_header",
        "auth.middleware.missing_header",
        "auth.middleware.invalid_token",
        "auth.middleware.authenticated",
      ],
    );
  });

  it("loadAuthConfig and resolveAuthConfig apply overrides and fall back to defaults on invalid values", () => {
    const defaults = loadAuthConfig({});
    assert.ok(defaults.jwtSecret.length > 0);
    assert.equal(defaults.accessTokenTtlSeconds, 900);
    assert.equal(defaults.refreshTokenTtlSeconds, 604800);

    const custom = loadAuthConfig({
      JWT_SECRET: "custom-secret",
      JWT_ACCESS_TOKEN_TTL_SECONDS: "300",
      REFRESH_TOKEN_TTL_SECONDS: "86400",
    });
    assert.equal(custom.jwtSecret, "custom-secret");
    assert.equal(custom.accessTokenTtlSeconds, 300);
    assert.equal(custom.refreshTokenTtlSeconds, 86400);

    const invalid = loadAuthConfig({
      JWT_SECRET: "   ",
      JWT_ACCESS_TOKEN_TTL_SECONDS: "-5",
      REFRESH_TOKEN_TTL_SECONDS: "not-a-number",
    });
    assert.equal(invalid.accessTokenTtlSeconds, 900);
    assert.equal(invalid.refreshTokenTtlSeconds, 604800);

    const resolved = resolveAuthConfig({
      jwtSecret: "override",
      accessTokenTtlSeconds: 0,
    });
    assert.equal(resolved.jwtSecret, "override");
    assert.equal(resolved.accessTokenTtlSeconds, 900);
  });

  it("returns 503 on database-backed routes when db is omitted", async () => {
    const { logger } = createTestLogger();
    const noDbApp = createApp({ authConfig: TEST_AUTH_CONFIG, logger });

    const signupRes = await noDbApp.request(
      jsonRequest("/auth/signup", {
        username: "alice",
        email: "alice@example.com",
        password: "password123",
      }),
    );
    assert.equal(signupRes.status, HttpStatus.SERVICE_UNAVAILABLE);

    const signinRes = await noDbApp.request(
      jsonRequest("/auth/signin", {
        email: "alice@example.com",
        password: "password123",
      }),
    );
    assert.equal(signinRes.status, HttpStatus.SERVICE_UNAVAILABLE);

    const refreshRes = await noDbApp.request(
      jsonRequest("/auth/refresh", { refreshToken: "tok" }),
    );
    assert.equal(refreshRes.status, HttpStatus.SERVICE_UNAVAILABLE);

    const token = await signAccessToken(
      { id: randomUUID(), username: "alice", email: "alice@example.com" },
      TEST_AUTH_CONFIG,
    );
    const userRes = await noDbApp.request(`/users/${randomUUID()}`, {
      headers: { authorization: `Bearer ${token}` },
    });
    assert.equal(userRes.status, HttpStatus.SERVICE_UNAVAILABLE);
  });
});

const integrationUrl =
  process.env.TEST_DATABASE_URL?.trim() || process.env.DATABASE_URL?.trim();

describe(
  "apps/http auth and users endpoints (Postgres integration)",
  { skip: !integrationUrl },
  () => {
    let adminClient: DatabaseClient | undefined;
    let dbClient: DatabaseClient | undefined;
    let tempDbName: string;
    let tempDbCreated = false;
    let testApp: ReturnType<typeof createApp>;
    let logCapture: ReturnType<typeof createTestLogger>;

    before(async () => {
      const adminUrl = new URL(integrationUrl!);
      adminUrl.pathname = "/postgres";

      tempDbName = `metaverse_http_test_${randomBytes(6).toString("hex")}`;
      const tempUrl = new URL(integrationUrl!);
      tempUrl.pathname = `/${tempDbName}`;

      adminClient = createDb(adminUrl.toString());
      await adminClient.pool.query(`CREATE DATABASE "${tempDbName}"`);
      tempDbCreated = true;

      await runMigrations(tempUrl.toString());
      dbClient = createDb(tempUrl.toString());
    });

    beforeEach(async () => {
      await dbClient!.pool.query(`TRUNCATE TABLE "users" CASCADE`);
      logCapture = createTestLogger();
      testApp = createApp({
        db: dbClient!.db,
        authConfig: TEST_AUTH_CONFIG,
        logger: logCapture.logger,
      });
    });

    after(async () => {
      if (dbClient) {
        await dbClient.close();
      }
      if (tempDbCreated && adminClient) {
        await adminClient.pool.query(
          `DROP DATABASE IF EXISTS "${tempDbName}" WITH (FORCE)`,
        );
      }
      if (adminClient) {
        await adminClient.close();
      }
    });

    it("POST /auth/signup creates a user, hashes password, persists refresh token, logs safely, and rejects duplicates", async () => {
      const res = await testApp.request(
        jsonRequest("/auth/signup", {
          username: "alice",
          email: "Alice@Example.com",
          password: "password123",
        }),
      );
      assert.equal(res.status, HttpStatus.CREATED);

      const rawBody = (await res.json()) as Record<string, unknown>;
      const body = AuthResponseSchema.parse(rawBody);
      assert.equal(body.user.username, "alice");
      assert.equal(body.user.email, "alice@example.com");
      assert.equal("passwordHash" in (rawBody.user as object), false);

      // Verify structured logs recorded signup without leaking password or tokens
      assert.ok(
        logCapture.entries.some((e) => e.event === "auth.signup.succeeded"),
      );
      const joinedLogs = logCapture.rawLines.join("\n");
      assert.equal(joinedLogs.includes("password123"), false);
      assert.equal(joinedLogs.includes(body.refreshToken), false);
      assert.equal(joinedLogs.includes(body.accessToken), false);

      const payload = await verifyAccessToken(
        body.accessToken,
        TEST_AUTH_CONFIG.jwtSecret,
      );
      assert.equal(payload.sub, body.user.id);
      assert.equal(payload.username, "alice");
      assert.equal(payload.email, "alice@example.com");

      const duplicateUsername = await testApp.request(
        jsonRequest("/auth/signup", {
          username: "alice",
          email: "other@example.com",
          password: "password123",
        }),
      );
      assert.equal(duplicateUsername.status, HttpStatus.CONFLICT);

      const duplicateEmail = await testApp.request(
        jsonRequest("/auth/signup", {
          username: "bob",
          email: "alice@example.com",
          password: "password123",
        }),
      );
      assert.equal(duplicateEmail.status, HttpStatus.CONFLICT);

      const invalidPayload = await testApp.request(
        jsonRequest("/auth/signup", {
          username: "ab",
          email: "not-an-email",
          password: "short",
        }),
      );
      assert.equal(invalidPayload.status, HttpStatus.BAD_REQUEST);
      ErrorResponseSchema.parse(await invalidPayload.json());

      const malformedJson = await testApp.request("/auth/signup", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{bad-json",
      });
      assert.equal(malformedJson.status, HttpStatus.BAD_REQUEST);
    });

    it("POST /auth/signin authenticates by email or username and rejects invalid credentials", async () => {
      const signupRes = await testApp.request(
        jsonRequest("/auth/signup", {
          username: "alice",
          email: "alice@example.com",
          password: "password123",
        }),
      );
      assert.equal(signupRes.status, HttpStatus.CREATED);

      const byEmail = await testApp.request(
        jsonRequest("/auth/signin", {
          email: "ALICE@example.com",
          password: "password123",
        }),
      );
      assert.equal(byEmail.status, HttpStatus.OK);
      const emailBody = AuthResponseSchema.parse(await byEmail.json());
      assert.equal(emailBody.user.username, "alice");

      const byUsername = await testApp.request(
        jsonRequest("/auth/signin", {
          username: "alice",
          password: "password123",
        }),
      );
      assert.equal(byUsername.status, HttpStatus.OK);
      const usernameBody = AuthResponseSchema.parse(await byUsername.json());
      assert.equal(usernameBody.user.email, "alice@example.com");

      const wrongPassword = await testApp.request(
        jsonRequest("/auth/signin", {
          email: "alice@example.com",
          password: "wrong-password",
        }),
      );
      assert.equal(wrongPassword.status, HttpStatus.UNAUTHORIZED);

      const missingUser = await testApp.request(
        jsonRequest("/auth/signin", {
          username: "nobody",
          password: "password123",
        }),
      );
      assert.equal(missingUser.status, HttpStatus.UNAUTHORIZED);

      const missingIdentifier = await testApp.request(
        jsonRequest("/auth/signin", {
          password: "password123",
        }),
      );
      assert.equal(missingIdentifier.status, HttpStatus.BAD_REQUEST);
    });

    it("POST /auth/refresh allows proactive refresh while access token is still valid and rotates refresh tokens", async () => {
      const signupRes = await testApp.request(
        jsonRequest("/auth/signup", {
          username: "alice",
          email: "alice@example.com",
          password: "password123",
        }),
      );
      const signupBody = AuthResponseSchema.parse(await signupRes.json());

      // Confirm initial access token is still valid before refreshing proactively
      const initialPayload = await verifyAccessToken(
        signupBody.accessToken,
        TEST_AUTH_CONFIG.jwtSecret,
      );
      assert.equal(initialPayload.sub, signupBody.user.id);

      // Proactively refresh before the access token expires
      const refreshRes = await testApp.request(
        jsonRequest("/auth/refresh", {
          refreshToken: signupBody.refreshToken,
        }),
      );
      assert.equal(refreshRes.status, HttpStatus.OK);
      const refreshBody = RefreshResponseSchema.parse(await refreshRes.json());
      assert.notEqual(refreshBody.refreshToken, signupBody.refreshToken);

      const verified = await verifyAccessToken(
        refreshBody.accessToken,
        TEST_AUTH_CONFIG.jwtSecret,
      );
      assert.equal(verified.sub, signupBody.user.id);

      // Newly issued access token works on protected routes
      const userRes = await testApp.request(`/users/${signupBody.user.id}`, {
        headers: { authorization: `Bearer ${refreshBody.accessToken}` },
      });
      assert.equal(userRes.status, HttpStatus.OK);

      // Reusing the rotated (now revoked) refresh token must fail
      const replayRes = await testApp.request(
        jsonRequest("/auth/refresh", {
          refreshToken: signupBody.refreshToken,
        }),
      );
      assert.equal(replayRes.status, HttpStatus.UNAUTHORIZED);

      // Unknown refresh token must fail
      const unknownRes = await testApp.request(
        jsonRequest("/auth/refresh", {
          refreshToken: "unknown-refresh-token",
        }),
      );
      assert.equal(unknownRes.status, HttpStatus.UNAUTHORIZED);

      // Expire the newly issued refresh token in DB and verify rejection
      const nextTokenHash = hashRefreshToken(refreshBody.refreshToken);
      await dbClient!.db
        .update(refreshTokens)
        .set({ expiresAt: new Date(Date.now() - 1000) })
        .where(eq(refreshTokens.tokenHash, nextTokenHash));

      const expiredRes = await testApp.request(
        jsonRequest("/auth/refresh", {
          refreshToken: refreshBody.refreshToken,
        }),
      );
      assert.equal(expiredRes.status, HttpStatus.UNAUTHORIZED);
    });

    it("GET /users/:id requires valid JWT and returns user details without passwordHash", async () => {
      const signupRes = await testApp.request(
        jsonRequest("/auth/signup", {
          username: "alice",
          email: "alice@example.com",
          password: "password123",
        }),
      );
      const signupBody = AuthResponseSchema.parse(await signupRes.json());

      // Unauthenticated request -> 401
      const unauthRes = await testApp.request(`/users/${signupBody.user.id}`);
      assert.equal(unauthRes.status, HttpStatus.UNAUTHORIZED);

      // Authenticated request -> 200 with public user details
      const authRes = await testApp.request(`/users/${signupBody.user.id}`, {
        headers: { authorization: `Bearer ${signupBody.accessToken}` },
      });
      assert.equal(authRes.status, HttpStatus.OK);
      const rawUser = (await authRes.json()) as Record<string, unknown>;
      const userBody = PublicUserSchema.parse(rawUser);
      assert.equal(userBody.id, signupBody.user.id);
      assert.equal(userBody.username, "alice");
      assert.equal(userBody.email, "alice@example.com");
      assert.equal("passwordHash" in rawUser, false);
      assert.ok(
        logCapture.entries.some((e) => e.event === "users.get.succeeded"),
      );

      // Invalid UUID -> 400
      const invalidIdRes = await testApp.request("/users/not-a-uuid", {
        headers: { authorization: `Bearer ${signupBody.accessToken}` },
      });
      assert.equal(invalidIdRes.status, HttpStatus.BAD_REQUEST);

      // Unknown valid UUID -> 404
      const missingRes = await testApp.request(`/users/${randomUUID()}`, {
        headers: { authorization: `Bearer ${signupBody.accessToken}` },
      });
      assert.equal(missingRes.status, HttpStatus.NOT_FOUND);
    });
  },
);
