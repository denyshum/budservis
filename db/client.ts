import "dotenv/config";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { z } from "zod";

const connectionString = process.env.DATABASE_URL;
const local = connectionString ? null : z.object({
  POSTGRES_PORT: z.coerce.number().int().positive(),
  POSTGRES_USER: z.string().min(1),
  POSTGRES_PASSWORD: z.string().min(1),
  POSTGRES_DB: z.string().min(1),
}).parse(process.env);

export const pool = new Pool({
  ...(local ? {
    host: "127.0.0.1",
    port: local.POSTGRES_PORT,
    user: local.POSTGRES_USER,
    password: local.POSTGRES_PASSWORD,
    database: local.POSTGRES_DB,
  } : { connectionString }),
  connectionTimeoutMillis: 5000,
  max: 10,
});
export const db = drizzle(pool);
