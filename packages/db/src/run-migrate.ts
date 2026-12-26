import { realpathSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runMigrations } from "./migrate.ts";

export interface RunMigrateCliDeps {
  env?: NodeJS.ProcessEnv;
  migrate?: (databaseUrl: string) => Promise<void>;
  stdout?: (message: string) => void;
  stderr?: (message: string) => void;
}

function formatError(error: unknown, depth = 0): string {
  if (error instanceof AggregateError && !error.message) {
    const details = error.errors
      .map((entry) => formatError(entry, depth + 1))
      .filter(Boolean);
    if (details.length > 0) {
      return details.join("; ");
    }
  }
  if (error instanceof Error) {
    const base = error.message || error.name;
    if (depth < 2 && error.cause !== undefined) {
      const causeMessage = formatError(error.cause, depth + 1);
      if (causeMessage) {
        return `${base} (cause: ${causeMessage})`;
      }
    }
    return base;
  }
  return String(error);
}

/**
 * Runs Drizzle database migrations using `DATABASE_URL` and returns a process exit code.
 * Designed for production container entrypoints (e.g. Kubernetes pre-rollout Jobs)
 * without requiring `drizzle-kit` at runtime.
 */
export async function runMigrateCli({
  env = process.env,
  migrate = runMigrations,
  stdout = console.log,
  stderr = console.error,
}: RunMigrateCliDeps = {}): Promise<number> {
  const databaseUrl = env.DATABASE_URL?.trim();
  if (!databaseUrl) {
    stderr(
      "Error: DATABASE_URL environment variable is required to run database migrations.",
    );
    return 1;
  }

  try {
    stdout("Running database migrations...");
    await migrate(databaseUrl);
    stdout("Database migrations completed successfully.");
    return 0;
  } catch (error) {
    stderr(`Database migrations failed: ${formatError(error)}`);
    return 1;
  }
}

function isMainModule(): boolean {
  const entryPath = process.argv[1];
  if (!entryPath) {
    return false;
  }
  const currentPath = fileURLToPath(import.meta.url);
  try {
    return realpathSync(entryPath) === realpathSync(currentPath);
  } catch {
    return resolve(entryPath) === currentPath;
  }
}

if (isMainModule()) {
  const exitCode = await runMigrateCli();
  process.exitCode = exitCode;
}
