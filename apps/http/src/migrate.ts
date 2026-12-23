import { runMigrations } from "@2d-metaverse/db";

const databaseUrl = process.env.DATABASE_URL?.trim();
if (!databaseUrl) {
  console.error("DATABASE_URL is required to run database migrations");
  process.exit(1);
}

try {
  await runMigrations(databaseUrl);
  console.log("Database migrations applied successfully");
} catch (error) {
  console.error("Failed to apply database migrations:", error);
  process.exit(1);
}
