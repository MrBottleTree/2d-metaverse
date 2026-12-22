import { eq, getTableColumns, getTableName } from "drizzle-orm";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import { Pool } from "pg";
import { createDb, runMigrations, users } from "./index.ts";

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

test("createDb throws when databaseUrl is missing or blank", () => {
  assert.throws(() => createDb(""), /DATABASE_URL is required/);
  assert.throws(() => createDb("   "), /DATABASE_URL is required/);
});

test("users table defines expected minimal columns", () => {
  assert.equal(getTableName(users), "users");
  const columns = getTableColumns(users);
  assert.deepEqual(
    Object.values(columns).map((col) => col.name),
    ["id", "username", "email", "password_hash", "created_at", "updated_at"],
  );
});

const integrationUrl =
  process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;

test("migrations and users CRUD work on an isolated database", async (t) => {
  if (!integrationUrl) {
    t.skip(
      "Set TEST_DATABASE_URL or DATABASE_URL to run Postgres integration tests",
    );
    return;
  }

  const adminUrl = new URL(integrationUrl);
  adminUrl.pathname = "/postgres";

  const tempDbName = `metaverse_test_${randomBytes(6).toString("hex")}`;
  const tempUrl = new URL(integrationUrl);
  tempUrl.pathname = `/${tempDbName}`;

  const adminPool = new Pool({ connectionString: adminUrl.toString() });
  let tempDbCreated = false;
  let dbClient: ReturnType<typeof createDb> | undefined;

  try {
    await adminPool.query(`CREATE DATABASE "${tempDbName}"`);
    tempDbCreated = true;

    await runMigrations(tempUrl.toString());
    dbClient = createDb(tempUrl.toString());

    const [inserted] = await dbClient.db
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

    const [found] = await dbClient.db
      .select()
      .from(users)
      .where(eq(users.username, "alice"));
    assert.equal(found?.id, inserted.id);

    // Duplicate username must fail with Postgres unique_violation (23505)
    await assert.rejects(
      () =>
        dbClient!.db.insert(users).values({
          username: "alice",
          email: "other@example.com",
          passwordHash: "hashed-password",
        }),
      (err) => getPgErrorCode(err) === "23505",
    );

    // Duplicate email must fail with Postgres unique_violation (23505)
    await assert.rejects(
      () =>
        dbClient!.db.insert(users).values({
          username: "bob",
          email: "alice@example.com",
          passwordHash: "hashed-password",
        }),
      (err) => getPgErrorCode(err) === "23505",
    );
  } finally {
    if (dbClient) {
      await dbClient.close();
    }
    if (tempDbCreated) {
      await adminPool.query(
        `DROP DATABASE IF EXISTS "${tempDbName}" WITH (FORCE)`,
      );
    }
    await adminPool.end();
  }
});
