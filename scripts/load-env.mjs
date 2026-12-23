import { existsSync } from "node:fs";
import path from "node:path";

const rootDir = path.resolve(import.meta.dirname, "..");
const cwd = process.cwd();

// process.loadEnvFile never overrides already-set environment variables,
// so load highest-precedence files first (shell/containerEnv > pkg > root).
const candidates = [
  path.join(cwd, ".env.local"),
  path.join(cwd, ".env"),
  path.join(rootDir, ".env.local"),
  path.join(rootDir, ".env"),
];

for (const file of new Set(candidates)) {
  if (existsSync(file)) {
    process.loadEnvFile(file);
  }
}
