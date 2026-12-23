/**
 * Named PostgreSQL SQLSTATE error codes used across database tests and API handlers.
 * Reference: https://www.postgresql.org/docs/current/errcodes-appendix.html
 */
export const PgErrorCode = {
  UNIQUE_VIOLATION: "23505",
  FOREIGN_KEY_VIOLATION: "23503",
} as const;

export type PgErrorCodeValue = (typeof PgErrorCode)[keyof typeof PgErrorCode];

/**
 * Extracts a PostgreSQL SQLSTATE error code from a `pg` or Drizzle-wrapped error.
 * Drizzle ORM wraps driver errors in a `DrizzleQueryError` whose `.cause` holds the original `pg` error.
 */
export function getPgErrorCode(error: unknown): string | undefined {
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
