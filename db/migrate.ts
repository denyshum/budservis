import { migrate } from "drizzle-orm/node-postgres/migrator";
import { db, pool } from "./client";

try {
  await migrate(db, { migrationsFolder: "./db/migrations" });
  console.log("Міграції застосовано.");
} finally {
  await pool.end();
}
