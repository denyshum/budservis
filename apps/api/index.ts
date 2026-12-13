import express, { type ErrorRequestHandler } from "express";
import { rateLimit } from "express-rate-limit";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../../db/client";
import { parse, pathId } from "../../shared/validation";
import {
  actOnWork, buildingEntrances, createWork, linkRequests, listBuildings, patchWork, similarWorks,
  staffRequest, staffRequests, technicians, workDetails, WorkflowError,
} from "../../shared/workflow";
import { askResident, markAnswerRead } from "../../shared/clarifications";
import { issueLinkCode, staffWorks } from "../../shared/staff";
import { listPublicWorks } from "../../shared/public-works";
import type { Profile } from "../../shared/domain";
import { authenticate, fail, login, logout } from "./auth";

import { subscribe } from "./updates";
import { workspace, createTechnician, editTechnician } from "./cabinet";
export const app = express();
app.disable("x-powered-by");
const proxies = process.env.TRUST_PROXY?.trim();
if (proxies) app.set("trust proxy", proxies);
app.use((_req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});
app.use((req, res, next) => {
  if ((req.method === "POST" || req.method === "PATCH") && !req.is("application/json")) {
    return fail(res, 415, "JSON_REQUIRED", "Очікується JSON.");
  }
  next();
});
app.use(express.json({ limit: "16kb" }));

app.get("/api/health", async (_req, res) => {
  try {
    await db.execute(sql`select 1 from request_questions, telegram_queue limit 0`);
    res.json({ status: "ok" });
  } catch {
    fail(res, 503, "DB_UNAVAILABLE", "Перевірте підключення та міграції.");
  }
});

app.get("/api/public/buildings", async (_req, res) => {
  res.json({ items: await listBuildings() });
});

app.get("/api/public/works", async (req, res) => {
  const id = pathId.safeParse(req.query.buildingId);
  if (!id.success) return fail(res, 400, "INVALID_INPUT", "Виберіть будинок.");
  res.json({ items: await listPublicWorks(id.data) });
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
  res.status(201).json(await issueLinkCode(user.id));
});

app.get("/api/buildings/:id/entrances", authenticate, async (req, res) => {
  res.json(await buildingEntrances(parse(pathId, req.params.id)));
});
app.get("/api/workspace/events", authenticate, subscribe);
app.get("/api/workspace", authenticate, async (_req, res) => {
  res.json(await workspace(res.locals.user));
});
app.post("/api/technicians", authenticate, async (req, res) => {
  res.status(201).json(await createTechnician(res.locals.user, req.body));
});
app.patch("/api/technicians/:id", authenticate, async (req, res) => {
  res.json(await editTechnician(res.locals.user, parse(pathId, req.params.id), req.body));
});
app.get("/api/technicians", authenticate, async (_req, res) => {
  res.json({ items: await technicians(res.locals.user) });
});
app.get("/api/requests", authenticate, async (req, res) => {
  const query = parse(z.strictObject({ unassigned: z.enum(["true", "false"]).optional() }), req.query);
  res.json({ items: await staffRequests(res.locals.user, query.unassigned === "true") });
});
app.get("/api/requests/:id", authenticate, async (req, res) => {
  res.json(await staffRequest(res.locals.user, parse(pathId, req.params.id)));
});
app.post("/api/requests/:id/question/:questionId/read", authenticate, async (req, res) => {
  await markAnswerRead(res.locals.user, parse(pathId, req.params.id), parse(pathId, req.params.questionId));
  res.sendStatus(204);
});
app.post("/api/requests/:id/question", authenticate, async (req, res) => {
  res.status(201).json(await askResident(res.locals.user, parse(pathId, req.params.id), req.body));
});
app.get("/api/requests/:id/similar-works", authenticate, async (req, res) => {
  res.json({ items: await similarWorks(res.locals.user, parse(pathId, req.params.id)) });
});
app.post("/api/works", authenticate, async (req, res) => {
  res.status(201).json(await createWork(res.locals.user, req.body));
});
app.get("/api/works/:id", authenticate, async (req, res) => {
  res.json(await workDetails(res.locals.user, parse(pathId, req.params.id)));
});
app.patch("/api/works/:id", authenticate, async (req, res) => {
  res.json(await patchWork(res.locals.user, parse(pathId, req.params.id), req.body));
});
app.post("/api/works/:id/requests", authenticate, async (req, res) => {
  res.json(await linkRequests(res.locals.user, parse(pathId, req.params.id), req.body));
});
app.post("/api/works/:id/actions", authenticate, async (req, res) => {
  res.json(await actOnWork(res.locals.user, parse(pathId, req.params.id), req.body));
});

app.use((_req, res) => fail(res, 404, "NOT_FOUND", "Маршрут не знайдено."));
const onError: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof WorkflowError) return fail(res, err.status, err.code, err.message);
  if (err.status === 400) return fail(res, 400, "INVALID_INPUT", "Некоректний JSON.");
  if (err.status === 413) return fail(res, 413, "BODY_TOO_LARGE", "Завеликий запит.");
  const code = (err.cause ?? err).code;
  if (typeof code === "string" && /^(08\d{3}|57P0[123]|ECONN\w+|ETIMEDOUT|EHOSTUNREACH|ENETUNREACH)$/.test(code)) {
    return fail(res, 503, "DB_UNAVAILABLE", "Сервіс тимчасово недоступний. Спробуйте пізніше.");
  }
  console.error("Помилка API", err.name, err.cause?.code);
  fail(res, 500, "INTERNAL_ERROR", "Внутрішня помилка сервера.");
};
app.use(onError);
