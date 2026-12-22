import { eq, getTableColumns, getTableName } from "drizzle-orm";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { after, before, beforeEach, describe, it } from "node:test";
import { Pool } from "pg";
import {
  createDb,
  runMigrations,
  users,
  type DatabaseClient,
} from "./index.ts";

function getPgErrorCode(error: unknown): string | undefined {
  if (!error || typeof error !== "object") {
    return undefined;
  }
  const err = error as { code?: unknown; cause?: unknown };
  if (typeof err.code === "string") {
    return err.code;
  }
  if (err.cause && typeof err.cause === "object") {
    const causeCode = (err.cause as { code?: unknown }).code;
    if (typeof causeCode === "string") {
      return causeCode;
    }
  }
  return undefined;
}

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
});

const integrationUrl =
  process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;

describe(
  "users table (Postgres integration)",
  {
    skip: integrationUrl
      ? false
      : "Set TEST_DATABASE_URL or DATABASE_URL to run Postgres integration tests",
  },
  () => {
    let adminPool: Pool;
    let tempDbName: string;
    let tempDbCreated = false;
    let dbClient: DatabaseClient | undefined;

    before(async () => {
      const adminUrl = new URL(integrationUrl!);
      adminUrl.pathname = "/postgres";

      tempDbName = `metaverse_test_${randomBytes(6).toString("hex")}`;
      const tempUrl = new URL(integrationUrl!);
      tempUrl.pathname = `/${tempDbName}`;

      adminPool = new Pool({ connectionString: adminUrl.toString() });
      await adminPool.query(`CREATE DATABASE "${tempDbName}"`);
      tempDbCreated = true;

      await runMigrations(tempUrl.toString());
      dbClient = createDb(tempUrl.toString());
    });

    beforeEach(async () => {
      await dbClient!.pool.query(`TRUNCATE TABLE "${getTableName(users)}"`);
    });

    after(async () => {
      if (dbClient) {
        await dbClient.close();
      }
      if (tempDbCreated) {
        await adminPool.query(
          `DROP DATABASE IF EXISTS "${tempDbName}" WITH (FORCE)`,
        );
      }
      if (adminPool) {
        await adminPool.end();
      }
    });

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
        (err) => getPgErrorCode(err) === "23505",
      );

      await assert.rejects(
        () =>
          dbClient!.db.insert(users).values({
            username: "bob",
            email: "alice@example.com",
            passwordHash: "hashed-password",
          }),
        (err) => getPgErrorCode(err) === "23505",
      );
    });
  },
);
