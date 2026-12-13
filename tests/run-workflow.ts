import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { pool } from "../db/client";

// Only use the local Compose connection. Never seed the application's database.
if (process.env.DATABASE_URL || process.env.NODE_ENV === "production") {
  throw new Error("Для тесту потрібен локальний PostgreSQL з POSTGRES_* без DATABASE_URL.");
}
const name = "budservis_test_" + randomBytes(10).toString("hex");
const scenario = process.argv[2] === "smoke" ? "tests/smoke.ts" : "tests/workflow.ts";
try {
  await pool.query(`CREATE DATABASE "${name}"`);
  try {
    for (const script of ["db/migrate.ts", "db/seed.ts", scenario]) {
      execFileSync(process.execPath, ["--import", "tsx", script], {
        stdio: "inherit", env: { ...process.env, POSTGRES_DB: name },
      });
    }
  } finally {
    await pool.query(`DROP DATABASE "${name}"`);
  }
} finally {
  await pool.end();
}
