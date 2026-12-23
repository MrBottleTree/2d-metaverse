import {
  createDb,
  eq,
  refreshTokens,
  runMigrations,
  type DatabaseClient,
} from "@2d-metaverse/db";
import {
  AuthResponseSchema,
  ErrorResponseSchema,
  HealthResponseSchema,
  PublicUserSchema,
  RefreshResponseSchema,
} from "@2d-metaverse/shared";
import { Hono } from "hono";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { after, before, beforeEach, describe, it } from "node:test";
import { app, createApp } from "./app.ts";
import { loadAuthConfig, type AuthConfig } from "./auth/config.ts";
import { hashPassword, verifyPassword } from "./auth/password.ts";
import {
  hashRefreshToken,
  signAccessToken,
  verifyAccessToken,
} from "./auth/tokens.ts";
import {
  createAuthMiddleware,
  type AuthVariables,
} from "./middleware/auth.ts";

const TEST_AUTH_CONFIG: AuthConfig = {
  jwtSecret: "test-jwt-secret-key-for-unit-and-integration-tests",
  accessTokenTtlSeconds: 900,
  refreshTokenTtlSeconds: 604800,
};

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
    const res = await app.request("/health");
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-type") ?? "", /^application\/json\b/);

    const body = HealthResponseSchema.parse(await res.json());
    assert.equal(body.status, "ok");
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

  it("auth middleware verifies Bearer JWT without a database", async () => {
    const protectedApp = new Hono<{ Variables: AuthVariables }>();
    protectedApp.use("*", createAuthMiddleware(TEST_AUTH_CONFIG.jwtSecret));
    protectedApp.get("/me", (context) => {
      return context.json(context.get("authUser"));
    });

    const missingRes = await protectedApp.request("/me");
    assert.equal(missingRes.status, 401);

    const invalidRes = await protectedApp.request("/me", {
      headers: { authorization: "Bearer not-a-jwt" },
    });
    assert.equal(invalidRes.status, 401);

    const subject = {
      id: randomUUID(),
      username: "alice",
      email: "alice@example.com",
    };
    const token = await signAccessToken(subject, TEST_AUTH_CONFIG);
    const validRes = await protectedApp.request("/me", {
      headers: { authorization: `Bearer ${token}` },
    });
    assert.equal(validRes.status, 200);
    const body = (await validRes.json()) as { sub: string; username: string };
    assert.equal(body.sub, subject.id);
    assert.equal(body.username, subject.username);
  });

  it("loadAuthConfig reads env overrides and falls back to sensible defaults", () => {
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
  });

  it("returns 503 on database-backed routes when db is omitted", async () => {
    const noDbApp = createApp({ authConfig: TEST_AUTH_CONFIG });

    const signupRes = await noDbApp.request(
      jsonRequest("/auth/signup", {
        username: "alice",
        email: "alice@example.com",
        password: "password123",
      }),
    );
    assert.equal(signupRes.status, 503);

    const token = await signAccessToken(
      { id: randomUUID(), username: "alice", email: "alice@example.com" },
      TEST_AUTH_CONFIG,
    );
    const userRes = await noDbApp.request(`/users/${randomUUID()}`, {
      headers: { authorization: `Bearer ${token}` },
    });
    assert.equal(userRes.status, 503);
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
      testApp = createApp({ db: dbClient.db, authConfig: TEST_AUTH_CONFIG });
    });

    beforeEach(async () => {
      await dbClient!.pool.query(`TRUNCATE TABLE "users" CASCADE`);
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

    it("POST /auth/signup creates a user, hashes password, persists refresh token, and rejects duplicates", async () => {
      const res = await testApp.request(
        jsonRequest("/auth/signup", {
          username: "alice",
          email: "Alice@Example.com",
          password: "password123",
        }),
      );
      assert.equal(res.status, 201);

      const rawBody = (await res.json()) as Record<string, unknown>;
      const body = AuthResponseSchema.parse(rawBody);
      assert.equal(body.user.username, "alice");
      assert.equal(body.user.email, "alice@example.com");
      assert.equal("passwordHash" in (rawBody.user as object), false);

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
      assert.equal(duplicateUsername.status, 409);

      const duplicateEmail = await testApp.request(
        jsonRequest("/auth/signup", {
          username: "bob",
          email: "alice@example.com",
          password: "password123",
        }),
      );
      assert.equal(duplicateEmail.status, 409);

      const invalidPayload = await testApp.request(
        jsonRequest("/auth/signup", {
          username: "ab",
          email: "not-an-email",
          password: "short",
        }),
      );
      assert.equal(invalidPayload.status, 400);
      ErrorResponseSchema.parse(await invalidPayload.json());
    });

    it("POST /auth/signin authenticates by email or username and rejects invalid credentials", async () => {
      const signupRes = await testApp.request(
        jsonRequest("/auth/signup", {
          username: "alice",
          email: "alice@example.com",
          password: "password123",
        }),
      );
      assert.equal(signupRes.status, 201);

      const byEmail = await testApp.request(
        jsonRequest("/auth/signin", {
          email: "ALICE@example.com",
          password: "password123",
        }),
      );
      assert.equal(byEmail.status, 200);
      const emailBody = AuthResponseSchema.parse(await byEmail.json());
      assert.equal(emailBody.user.username, "alice");

      const byUsername = await testApp.request(
        jsonRequest("/auth/signin", {
          username: "alice",
          password: "password123",
        }),
      );
      assert.equal(byUsername.status, 200);
      const usernameBody = AuthResponseSchema.parse(await byUsername.json());
      assert.equal(usernameBody.user.email, "alice@example.com");

      const wrongPassword = await testApp.request(
        jsonRequest("/auth/signin", {
          email: "alice@example.com",
          password: "wrong-password",
        }),
      );
      assert.equal(wrongPassword.status, 401);

      const missingUser = await testApp.request(
        jsonRequest("/auth/signin", {
          username: "nobody",
          password: "password123",
        }),
      );
      assert.equal(missingUser.status, 401);

      const missingIdentifier = await testApp.request(
        jsonRequest("/auth/signin", {
          password: "password123",
        }),
      );
      assert.equal(missingIdentifier.status, 400);
    });

    it("POST /auth/refresh rotates refresh tokens and rejects reused, unknown, revoked, or expired tokens", async () => {
      const signupRes = await testApp.request(
        jsonRequest("/auth/signup", {
          username: "alice",
          email: "alice@example.com",
          password: "password123",
        }),
      );
      const signupBody = AuthResponseSchema.parse(await signupRes.json());

      const refreshRes = await testApp.request(
        jsonRequest("/auth/refresh", {
          refreshToken: signupBody.refreshToken,
        }),
      );
      assert.equal(refreshRes.status, 200);
      const refreshBody = RefreshResponseSchema.parse(await refreshRes.json());
      assert.notEqual(refreshBody.refreshToken, signupBody.refreshToken);

      const verified = await verifyAccessToken(
        refreshBody.accessToken,
        TEST_AUTH_CONFIG.jwtSecret,
      );
      assert.equal(verified.sub, signupBody.user.id);

      // Reusing the rotated (now revoked) refresh token must fail
      const replayRes = await testApp.request(
        jsonRequest("/auth/refresh", {
          refreshToken: signupBody.refreshToken,
        }),
      );
      assert.equal(replayRes.status, 401);

      // Unknown refresh token must fail
      const unknownRes = await testApp.request(
        jsonRequest("/auth/refresh", {
          refreshToken: "unknown-refresh-token",
        }),
      );
      assert.equal(unknownRes.status, 401);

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
      assert.equal(expiredRes.status, 401);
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
      assert.equal(unauthRes.status, 401);

      // Authenticated request -> 200 with public user details
      const authRes = await testApp.request(`/users/${signupBody.user.id}`, {
        headers: { authorization: `Bearer ${signupBody.accessToken}` },
      });
      assert.equal(authRes.status, 200);
      const rawUser = (await authRes.json()) as Record<string, unknown>;
      const userBody = PublicUserSchema.parse(rawUser);
      assert.equal(userBody.id, signupBody.user.id);
      assert.equal(userBody.username, "alice");
      assert.equal(userBody.email, "alice@example.com");
      assert.equal("passwordHash" in rawUser, false);

      // Invalid UUID -> 400
      const invalidIdRes = await testApp.request("/users/not-a-uuid", {
        headers: { authorization: `Bearer ${signupBody.accessToken}` },
      });
      assert.equal(invalidIdRes.status, 400);

      // Unknown valid UUID -> 404
      const missingRes = await testApp.request(`/users/${randomUUID()}`, {
        headers: { authorization: `Bearer ${signupBody.accessToken}` },
      });
      assert.equal(missingRes.status, 404);
    });
  },
);
