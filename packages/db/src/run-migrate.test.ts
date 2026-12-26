import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { runMigrateCli } from "./run-migrate.ts";

const execFileAsync = promisify(execFile);
const cliEntrypoint = fileURLToPath(new URL("./run-migrate.ts", import.meta.url));

describe("run-migrate CLI unit tests", () => {
  it("exits with code 1 and logs to stderr when DATABASE_URL is missing", async () => {
    const stdout: string[] = [];
    const stderr: string[] = [];
    let called = false;

    const exitCode = await runMigrateCli({
      env: {},
      migrate: async () => {
        called = true;
      },
      stdout: (msg) => stdout.push(msg),
      stderr: (msg) => stderr.push(msg),
    });

    assert.equal(exitCode, 1);
    assert.equal(called, false);
    assert.equal(stdout.length, 0);
    assert.equal(stderr.length, 1);
    assert.match(stderr[0], /DATABASE_URL/);
  });

  it("exits with code 1 when DATABASE_URL is blank whitespace", async () => {
    const stderr: string[] = [];
    let called = false;

    const exitCode = await runMigrateCli({
      env: { DATABASE_URL: "   \t\n  " },
      migrate: async () => {
        called = true;
      },
      stdout: () => {},
      stderr: (msg) => stderr.push(msg),
    });

    assert.equal(exitCode, 1);
    assert.equal(called, false);
    assert.equal(stderr.length, 1);
    assert.match(stderr[0], /DATABASE_URL/);
  });

  it("trims DATABASE_URL, runs migrations, logs progress, and exits with code 0", async () => {
    const stdout: string[] = [];
    const stderr: string[] = [];
    let receivedUrl: string | undefined;

    const exitCode = await runMigrateCli({
      env: { DATABASE_URL: "  postgresql://user:secret@localhost:5432/metaverse  " },
      migrate: async (url) => {
        receivedUrl = url;
      },
      stdout: (msg) => stdout.push(msg),
      stderr: (msg) => stderr.push(msg),
    });

    assert.equal(exitCode, 0);
    assert.equal(receivedUrl, "postgresql://user:secret@localhost:5432/metaverse");
    assert.equal(stderr.length, 0);
    assert.ok(stdout.some((line) => /completed successfully/i.test(line)));
    assert.ok(stdout.every((line) => !line.includes("secret")));
  });

  it("logs failure with nested cause details to stderr and exits with code 1", async () => {
    const stderr: string[] = [];
    const cause = new Error("connection refused");
    const error = new Error("Failed query", { cause });

    const exitCode = await runMigrateCli({
      env: { DATABASE_URL: "postgresql://user:secret@localhost:5432/metaverse" },
      migrate: async () => {
        throw error;
      },
      stdout: () => {},
      stderr: (msg) => stderr.push(msg),
    });

    assert.equal(exitCode, 1);
    assert.equal(stderr.length, 1);
    assert.match(stderr[0], /Failed query/);
    assert.match(stderr[0], /connection refused/);
    assert.ok(!stderr[0].includes("secret"));
  });

  it("formats AggregateError with empty message clearly", async () => {
    const stderr: string[] = [];
    const aggError = new AggregateError(
      [new Error("connect ECONNREFUSED ::1:5432"), new Error("connect ECONNREFUSED 127.0.0.1:5432")],
      "",
    );

    const exitCode = await runMigrateCli({
      env: { DATABASE_URL: "postgresql://user:secret@localhost:5432/metaverse" },
      migrate: async () => {
        throw aggError;
      },
      stdout: () => {},
      stderr: (msg) => stderr.push(msg),
    });

    assert.equal(exitCode, 1);
    assert.equal(stderr.length, 1);
    assert.match(stderr[0], /ECONNREFUSED/);
  });

  it("exits with code 1 and clear error when executed directly without DATABASE_URL", async () => {
    const env = { ...process.env };
    delete env.DATABASE_URL;

    await assert.rejects(
      () => execFileAsync(process.execPath, [cliEntrypoint], { env }),
      (error: { code?: number | string; stderr?: string; stdout?: string }) => {
        assert.equal(error.code, 1);
        assert.equal(error.stdout, "");
        assert.match(error.stderr ?? "", /DATABASE_URL/);
        return true;
      },
    );
  });
});
