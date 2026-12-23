import { eq, getTableColumns, getTableName } from "drizzle-orm";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { after, before, beforeEach, describe, it } from "node:test";
import { Pool } from "pg";
import {
  createDb,
  getPgErrorCode,
  PgErrorCode,
  refreshTokens,
  runMigrations,
  users,
  type DatabaseClient,
} from "./index.ts";

describe("packages/db unit tests", () => {
  it("createDb throws when databaseUrl is missing or blank", () => {
    assert.throws(() => createDb(""), /DATABASE_URL is required/);
    assert.throws(() => createDb("   "), /DATABASE_URL is required/);
  });

  it("users schema defines a table with a primary key", () => {
    assert.equal(getTableName(users), "users");
    const columns = Object.values(getTableColumns(users));
    assert.ok(columns.length > 0);
    assert.ok(columns.some((col) => col.primary));
  });

  it("refresh_tokens schema defines a table with a primary key", () => {
    assert.equal(getTableName(refreshTokens), "refresh_tokens");
    const columns = Object.values(getTableColumns(refreshTokens));
    assert.ok(columns.length > 0);
    assert.ok(columns.some((col) => col.primary));
  });

  it("getPgErrorCode extracts codes from direct and Drizzle-wrapped errors", () => {
    assert.equal(
      getPgErrorCode({ code: PgErrorCode.UNIQUE_VIOLATION }),
      PgErrorCode.UNIQUE_VIOLATION,
    );
    assert.equal(
      getPgErrorCode({ cause: { code: PgErrorCode.FOREIGN_KEY_VIOLATION } }),
      PgErrorCode.FOREIGN_KEY_VIOLATION,
    );
    assert.equal(getPgErrorCode(new Error("generic")), undefined);
    assert.equal(getPgErrorCode(null), undefined);
    assert.equal(getPgErrorCode("23505"), undefined);
  });
});

const integrationUrl =
  process.env.TEST_DATABASE_URL?.trim() || process.env.DATABASE_URL?.trim();

describe("packages/db (Postgres integration)", () => {
  let adminPool: Pool | undefined;
  let tempDbName: string;
  let tempDbCreated = false;
  let dbClient: DatabaseClient | undefined;

  before(async () => {
    if (!integrationUrl) {
      throw new Error(
        "Missing required env var: set TEST_DATABASE_URL or DATABASE_URL to run Postgres integration tests",
      );
    }

    const adminUrl = new URL(integrationUrl);
    adminUrl.pathname = "/postgres";

    tempDbName = `metaverse_test_${randomBytes(6).toString("hex")}`;
    const tempUrl = new URL(integrationUrl);
    tempUrl.pathname = `/${tempDbName}`;

    adminPool = new Pool({ connectionString: adminUrl.toString() });
    await adminPool.query(`CREATE DATABASE "${tempDbName}"`);
    tempDbCreated = true;

    await runMigrations(tempUrl.toString());
    dbClient = createDb(tempUrl.toString());
  });

  beforeEach(async () => {
    await dbClient!.pool.query(
      `TRUNCATE TABLE "${getTableName(users)}" CASCADE`,
    );
  });

  after(async () => {
    if (dbClient) {
      await dbClient.close();
    }
    if (tempDbCreated && adminPool) {
      await adminPool.query(
        `DROP DATABASE IF EXISTS "${tempDbName}" WITH (FORCE)`,
      );
    }
    if (adminPool) {
      await adminPool.end();
    }
  });

  describe("users table", () => {
    it("migrated table columns match the Drizzle schema definition", async () => {
      const { rows } = await dbClient!.pool.query<{ column_name: string }>(
        `SELECT column_name
         FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = $1`,
        [getTableName(users)],
      );

      const dbColumns = rows.map((row) => row.column_name).sort();
      const schemaColumns = Object.values(getTableColumns(users))
        .map((col) => col.name)
        .sort();

      assert.deepEqual(dbColumns, schemaColumns);
    });

    it("inserts and fetches a user with database defaults", async () => {
      const [inserted] = await dbClient!.db
        .insert(users)
        .values({
          username: "alice",
          email: "alice@example.com",
          passwordHash: "hashed-password",
        })
        .returning();

      assert.ok(inserted);
      assert.match(
        inserted.id,
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
      );
      assert.equal(inserted.username, "alice");
      assert.equal(inserted.email, "alice@example.com");
      assert.equal(inserted.passwordHash, "hashed-password");
      assert.ok(inserted.createdAt instanceof Date);
      assert.ok(inserted.updatedAt instanceof Date);

      const [found] = await dbClient!.db
        .select()
        .from(users)
        .where(eq(users.username, "alice"));
      assert.equal(found?.id, inserted.id);
    });

    it("enforces unique constraints on username and email", async () => {
      await dbClient!.db.insert(users).values({
        username: "alice",
        email: "alice@example.com",
        passwordHash: "hashed-password",
      });

      await assert.rejects(
        () =>
          dbClient!.db.insert(users).values({
            username: "alice",
            email: "other@example.com",
            passwordHash: "hashed-password",
          }),
        (err) => getPgErrorCode(err) === PgErrorCode.UNIQUE_VIOLATION,
      );

      await assert.rejects(
        () =>
          dbClient!.db.insert(users).values({
            username: "bob",
            email: "alice@example.com",
            passwordHash: "hashed-password",
          }),
        (err) => getPgErrorCode(err) === PgErrorCode.UNIQUE_VIOLATION,
      );
    });
  });

  describe("refresh_tokens table", () => {
    it("migrated table columns match the Drizzle schema definition", async () => {
      const { rows } = await dbClient!.pool.query<{ column_name: string }>(
        `SELECT column_name
         FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = $1`,
        [getTableName(refreshTokens)],
      );

      const dbColumns = rows.map((row) => row.column_name).sort();
      const schemaColumns = Object.values(getTableColumns(refreshTokens))
        .map((col) => col.name)
        .sort();

      assert.deepEqual(dbColumns, schemaColumns);
    });

    it("inserts and fetches a refresh token with database defaults", async () => {
      const [user] = await dbClient!.db
        .insert(users)
        .values({
          username: "alice",
          email: "alice@example.com",
          passwordHash: "hashed-password",
        })
        .returning();

      const expiresAt = new Date(Date.now() + 60_000);
      const [token] = await dbClient!.db
        .insert(refreshTokens)
        .values({
          userId: user.id,
          tokenHash: "sha256-token-hash",
          expiresAt,
        })
        .returning();

      assert.ok(token);
      assert.match(
        token.id,
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
      );
      assert.equal(token.userId, user.id);
      assert.equal(token.tokenHash, "sha256-token-hash");
      assert.equal(token.revokedAt, null);
      assert.ok(token.createdAt instanceof Date);
    });

    it("enforces unique constraint on token_hash and foreign key on user_id", async () => {
      const [user] = await dbClient!.db
        .insert(users)
        .values({
          username: "alice",
          email: "alice@example.com",
          passwordHash: "hashed-password",
        })
        .returning();

      const expiresAt = new Date(Date.now() + 60_000);
      await dbClient!.db.insert(refreshTokens).values({
        userId: user.id,
        tokenHash: "sha256-token-hash",
        expiresAt,
      });

      await assert.rejects(
        () =>
          dbClient!.db.insert(refreshTokens).values({
            userId: user.id,
            tokenHash: "sha256-token-hash",
            expiresAt,
          }),
        (err) => getPgErrorCode(err) === PgErrorCode.UNIQUE_VIOLATION,
      );

      await assert.rejects(
        () =>
          dbClient!.db.insert(refreshTokens).values({
            userId: randomUUID(),
            tokenHash: "other-token-hash",
            expiresAt,
          }),
        (err) => getPgErrorCode(err) === PgErrorCode.FOREIGN_KEY_VIOLATION,
      );
    });
  });

  describe("users and refresh_tokens relationships", () => {
    it("cascades delete from users to refresh_tokens", async () => {
      const [user] = await dbClient!.db
        .insert(users)
        .values({
          username: "alice",
          email: "alice@example.com",
          passwordHash: "hashed-password",
        })
        .returning();

      await dbClient!.db.insert(refreshTokens).values({
        userId: user.id,
        tokenHash: "cascade-token-hash",
        expiresAt: new Date(Date.now() + 60_000),
      });

      await dbClient!.db.delete(users).where(eq(users.id, user.id));

      const remaining = await dbClient!.db
        .select()
        .from(refreshTokens)
        .where(eq(refreshTokens.userId, user.id));
      assert.equal(remaining.length, 0);
    });

    it("updating user details does not alter or revoke existing refresh tokens", async () => {
      const [user] = await dbClient!.db
        .insert(users)
        .values({
          username: "alice",
          email: "alice@example.com",
          passwordHash: "hashed-password",
        })
        .returning();

      const [originalToken] = await dbClient!.db
        .insert(refreshTokens)
        .values({
          userId: user.id,
          tokenHash: "stable-token-hash",
          expiresAt: new Date(Date.now() + 60_000),
        })
        .returning();

      await dbClient!.db
        .update(users)
        .set({ username: "alice_renamed", email: "alice2@example.com" })
        .where(eq(users.id, user.id));

      const [afterUpdate] = await dbClient!.db
        .select()
        .from(refreshTokens)
        .where(eq(refreshTokens.id, originalToken.id));

      assert.ok(afterUpdate);
      assert.equal(afterUpdate.userId, originalToken.userId);
      assert.equal(afterUpdate.tokenHash, originalToken.tokenHash);
      assert.equal(afterUpdate.revokedAt, null);
      assert.equal(
        afterUpdate.expiresAt.getTime(),
        originalToken.expiresAt.getTime(),
      );
    });
  });
});
