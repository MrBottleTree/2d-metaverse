import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { describe, it } from "node:test";
import {
  HttpStatus,
  PublicUserSchema,
  RefreshRequestSchema,
  SigninRequestSchema,
  SignupRequestSchema,
  toPublicUser,
} from "./index.ts";

describe("packages/shared unit tests", () => {
  it("HttpStatus exposes expected numeric HTTP status codes", () => {
    assert.equal(HttpStatus.OK, 200);
    assert.equal(HttpStatus.CREATED, 201);
    assert.equal(HttpStatus.BAD_REQUEST, 400);
    assert.equal(HttpStatus.UNAUTHORIZED, 401);
    assert.equal(HttpStatus.FORBIDDEN, 403);
    assert.equal(HttpStatus.NOT_FOUND, 404);
    assert.equal(HttpStatus.CONFLICT, 409);
    assert.equal(HttpStatus.INTERNAL_SERVER_ERROR, 500);
    assert.equal(HttpStatus.SERVICE_UNAVAILABLE, 503);
  });

  it("toPublicUser converts Date timestamps to ISO strings and strips extra fields", () => {
    const id = randomUUID();
    const createdAt = new Date("2026-01-01T00:00:00.000Z");
    const updatedAt = new Date("2026-01-02T12:30:00.000Z");

    const rawUser = {
      id,
      username: "alice",
      email: "alice@example.com",
      passwordHash: "scrypt$secret",
      createdAt,
      updatedAt,
    };

    const result = toPublicUser(rawUser);
    assert.deepEqual(PublicUserSchema.parse(result), {
      id,
      username: "alice",
      email: "alice@example.com",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-02T12:30:00.000Z",
    });
    assert.equal("passwordHash" in result, false);
  });

  it("toPublicUser preserves already-serialized ISO string timestamps", () => {
    const id = randomUUID();
    const result = toPublicUser({
      id,
      username: "bob",
      email: "bob@example.com",
      createdAt: "2026-03-01T00:00:00.000Z",
      updatedAt: "2026-03-01T01:00:00.000Z",
    });

    assert.equal(result.createdAt, "2026-03-01T00:00:00.000Z");
    assert.equal(result.updatedAt, "2026-03-01T01:00:00.000Z");
  });

  it("validates SignupRequestSchema, SigninRequestSchema, and RefreshRequestSchema", () => {
    const signup = SignupRequestSchema.parse({
      username: "  alice_01 ",
      email: "  Alice@Example.COM ",
      password: "password123",
    });
    assert.equal(signup.username, "alice_01");
    assert.equal(signup.email, "alice@example.com");

    assert.equal(
      SignupRequestSchema.safeParse({
        username: "bad name!",
        email: "alice@example.com",
        password: "password123",
      }).success,
      false,
    );

    assert.equal(
      SigninRequestSchema.safeParse({ password: "password123" }).success,
      false,
    );
    assert.equal(
      SigninRequestSchema.safeParse({
        email: "alice@example.com",
        password: "password123",
      }).success,
      true,
    );
    assert.equal(
      SigninRequestSchema.safeParse({
        username: "alice",
        password: "password123",
      }).success,
      true,
    );

    assert.equal(
      RefreshRequestSchema.safeParse({ refreshToken: "" }).success,
      false,
    );
    assert.equal(
      RefreshRequestSchema.safeParse({ refreshToken: "tok" }).success,
      true,
    );
  });
});
