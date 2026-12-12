import express, { type ErrorRequestHandler } from "express";
import { rateLimit } from "express-rate-limit";
import { and, asc, eq, isNotNull, sql } from "drizzle-orm";
import { z } from "zod";
import { db, pool } from "../../db/client";
import { buildings, entrances, users, works } from "../../db/schema";
import { issueLinkCode, staffWorks } from "../../shared/staff";
import type { Profile } from "../../shared/domain";
import { authenticate, fail, login, logout } from "./auth";

const app = express();
app.disable("x-powered-by");
app.use((_req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});
app.use((req, res, next) => {
  if (req.method === "POST" && !req.is("application/json")) {
    return fail(res, 415, "JSON_REQUIRED", "Очікується JSON.");
  }
  next();
});
app.use(express.json({ limit: "16kb" }));

app.get("/api/health", async (_req, res) => {
  try {
    await db.execute(sql`select 1 from buildings limit 1`);
    res.json({ status: "ok" });
  } catch {
    fail(res, 503, "DB_UNAVAILABLE", "Перевірте підключення та міграції.");
  }
});

app.get("/api/public/buildings", async (_req, res) => {
  res.json({ items: await db.select().from(buildings).orderBy(asc(buildings.id)) });
});

app.get("/api/public/works", async (req, res) => {
  const id = z.string().regex(/^[1-9]\d*$/).transform(Number).pipe(z.int().max(2147483647))
    .safeParse(req.query.buildingId);
  if (!id.success) return fail(res, 400, "INVALID_INPUT", "Виберіть будинок.");
  const rows = await db.select({
    id: works.id, title: works.publicTitle, system: works.system, entrance: entrances.number,
    status: works.status, scheduledAt: works.scheduledAt, from: works.outageFrom, to: works.outageTo,
  }).from(works).leftJoin(entrances, eq(works.entranceId, entrances.id))
    .where(and(eq(works.buildingId, id.data), isNotNull(works.publicTitle)))
    .orderBy(asc(works.scheduledAt), asc(works.id));
  res.json({ items: rows.map(({ from, to, ...work }) => ({ ...work, outage: from && to ? { from, to } : null })) });
});

app.post("/api/auth/login", rateLimit({
  windowMs: 60_000, limit: 10, skipSuccessfulRequests: true,
  handler: (_req, res) => fail(res, 429, "RATE_LIMIT", "Спробуйте знову через хвилину."),
}), login);
app.post("/api/auth/logout", logout);
app.get("/api/auth/me", authenticate, (_req, res) => res.json({ user: res.locals.user }));
app.get("/api/works", authenticate, async (_req, res) => {
  res.json({ items: await staffWorks(res.locals.user) });
});
app.post("/api/auth/telegram-code", authenticate, async (_req, res) => {
  const user: Profile = res.locals.user;
  if (user.role !== "technician") return fail(res, 403, "FORBIDDEN", "Лише для майстрів.");
  const [account] = await db.select({ telegramId: users.telegramId }).from(users).where(eq(users.id, user.id));
  if (account?.telegramId) return fail(res, 409, "ALREADY_LINKED", "Telegram уже прив’язано.");
  res.status(201).json(await issueLinkCode(user.id));
});

app.use((_req, res) => fail(res, 404, "NOT_FOUND", "Маршрут не знайдено."));
const onError: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err.status === 400) return fail(res, 400, "INVALID_INPUT", "Некоректний JSON.");
  if (err.status === 413) return fail(res, 413, "BODY_TOO_LARGE", "Завеликий запит.");
  console.error("Помилка API", err.name, err.cause?.code);
  fail(res, 500, "INTERNAL_ERROR", "Внутрішня помилка сервера.");
};
app.use(onError);

const server = app.listen(3000, "127.0.0.1", () => console.log("API http://127.0.0.1:3000/api/health"));
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.once(signal, () => server.close(() => void pool.end()));
}
