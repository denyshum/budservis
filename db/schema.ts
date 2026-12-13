import { sql } from "drizzle-orm";
import {
  pgTable, pgEnum, boolean, integer, text, timestamp, foreignKey, unique, index, check, jsonb,
} from "drizzle-orm/pg-core";
import { type reportSteps, roles, statuses, systems } from "../shared/domain";

// IDs 1–99 are reserved for reproducible demo fixtures.
const id = () => integer().primaryKey().generatedByDefaultAsIdentity({ startWith: 100 });
const time = (name: string) => timestamp(name, { withTimezone: true });
export const role = pgEnum("role", roles);
export const workStatus = pgEnum("work_status", statuses);
export const system = pgEnum("system", systems);
export const eventType = pgEnum("event_type", [
  "schedule", "start", "submit", "revisit", "complete", "request_revisit", "link", "publish",
]);

export const users = pgTable("users", {
  id: id(),
  name: text().notNull(),
  login: text().notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  role: role().notNull(),
  telegramId: text("telegram_id").unique(),
  specialty: text().notNull().default(""), // Retain legacy free-form values for review.
  specialties: system().array().notNull().default(sql`'{}'::"system"[]`),
  available: boolean().notNull().default(true),
}, t => [check("technician_telegram", sql`${t.telegramId} is null or ${t.role} = 'technician'`)]);

export const sessions = pgTable("sessions", {
  tokenHash: text("token_hash").primaryKey(),
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  expiresAt: time("expires_at").notNull(),
}, t => [index("sessions_expiry").on(t.expiresAt)]);

export const linkCodes = pgTable("telegram_link_codes", {
  userId: integer("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  codeHash: text("code_hash").notNull().unique(),
  expiresAt: time("expires_at").notNull(),
});

export const buildings = pgTable("buildings", {
  id: id(),
  address: text().notNull().unique(),
});

export const entrances = pgTable("entrances", {
  id: id(),
  buildingId: integer("building_id").notNull().references(() => buildings.id),
  number: integer().notNull(),
}, t => [unique().on(t.buildingId, t.number), unique().on(t.buildingId, t.id)]);

export const residentLocations = pgTable("resident_locations", {
  residentTelegramId: text("resident_telegram_id").primaryKey(),
  buildingId: integer("building_id").notNull().references(() => buildings.id),
  entranceId: integer("entrance_id"),
}, t => [
  foreignKey({ columns: [t.buildingId, t.entranceId], foreignColumns: [entrances.buildingId, entrances.id] }),
  index("resident_locations_by_building").on(t.buildingId, t.entranceId),
]);

const location = () => ({
  buildingId: integer("building_id").notNull().references(() => buildings.id),
  entranceId: integer("entrance_id"),
  system: system().notNull(),
});

export const works = pgTable("works", {
  id: id(),
  ...location(),
  title: text().notNull(),
  technicianId: integer("technician_id").notNull().references(() => users.id),
  scheduledAt: time("scheduled_at").notNull(),
  status: workStatus().notNull().default("scheduled"),
  result: text(),
  revisitReason: text("revisit_reason"),
  publicTitle: text("public_title"),
  outageFrom: time("outage_from"),
  outageTo: time("outage_to"),
}, t => [
  foreignKey({ columns: [t.buildingId, t.entranceId], foreignColumns: [entrances.buildingId, entrances.id] }),
  unique().on(t.buildingId, t.system, t.id),
  check("outage_interval", sql`(${t.outageFrom} is null and ${t.outageTo} is null) or
    (${t.outageFrom} is not null and ${t.outageTo} is not null and ${t.outageTo} > ${t.outageFrom})`),
  check("result_required", sql`${t.status} not in ('in_review','completed') or coalesce(trim(${t.result}), '') <> ''`),
  index("similar_works").on(t.buildingId, t.system, t.status),
  index("assigned_works").on(t.technicianId, t.scheduledAt),
]);

export const drafts = pgTable("request_drafts", {
  id: id(),
  residentTelegramId: text("resident_telegram_id").notNull().unique(),
  buildingId: integer("building_id").references(() => buildings.id),
  entranceId: integer("entrance_id"),
  system: system(),
  description: text(),
  contact: text(),
  step: text().$type<typeof reportSteps[number]>(),
  updatedAt: time("updated_at").notNull().defaultNow(),
}, t => [
  foreignKey({ columns: [t.buildingId, t.entranceId], foreignColumns: [entrances.buildingId, entrances.id] }),
]);

export const requests = pgTable("requests", {
  id: id(),
  ...location(),
  residentTelegramId: text("resident_telegram_id").notNull(),
  description: text().notNull(),
  contact: text(),
  telegram: jsonb().$type<{ name: string; username: string | null }>(),
  createdAt: time("created_at").notNull().defaultNow(),
  workId: integer("work_id"),
}, t => [
  foreignKey({ columns: [t.buildingId, t.entranceId], foreignColumns: [entrances.buildingId, entrances.id] }),
  foreignKey({ columns: [t.buildingId, t.system, t.workId], foreignColumns: [works.buildingId, works.system, works.id] }),
  index("requests_by_work").on(t.workId),
  index("requests_by_resident").on(t.residentTelegramId, t.createdAt),
]);

export const questions = pgTable("request_questions", {
  id: id(),
  requestId: integer("request_id").notNull().unique().references(() => requests.id, {onDelete:"cascade"}),
  author: role().notNull(),
  question: text().notNull(),
  answer: text(),
  seenBy: integer("seen_by").array().notNull().default([]),
  messageId: integer("message_id"),
  deliveredAt: time("delivered_at"),
  history: jsonb().$type<{ author: typeof roles[number]; question: string; answer: string }[]>().notNull().default([]),
  due: time("due").defaultNow(),
  attempts: integer().notNull().default(0),
  failed: boolean().notNull().default(false),
}, t => [index("request_questions_due").on(t.due, t.id).where(sql`${t.due} is not null`)]);

export const events = pgTable("work_events", {
  id: id(),
  workId: integer("work_id").notNull().references(() => works.id),
  actorId: integer("actor_id").notNull().references(() => users.id),
  type: eventType().notNull(),
  createdAt: time("created_at").notNull().defaultNow(),
  scheduledAt: time("scheduled_at"),
  note: text(),
  technicianId: integer("technician_id").references(() => users.id),
  requestIds: integer("request_ids").array(),
  publication: jsonb().$type<{
    publicTitle: string | null;
    outage: { from: string; to: string } | null;
  }>(),
}, t => [
  check("visit_time", sql`${t.type} not in ('schedule','revisit') or ${t.scheduledAt} is not null`),
  check("event_note", sql`${t.type} not in ('submit','revisit') or coalesce(trim(${t.note}), '') <> ''`),
  index("work_timeline").on(t.workId, t.createdAt),
]);

export type TelegramInput =
  | { kind: "draft" | "phone" | "answer" | "ask"; id: number }
  | { kind: "submit" | "request_revisit"; id: number; revision: number }
  | { kind: "address"; callback: string; back: string };

export const telegramChats = pgTable("telegram_chats", {
  chatId: text("chat_id").primaryKey(),
  personal: boolean().notNull().default(true),
  house: boolean().notNull().default(false),
  input: jsonb().$type<TelegramInput & { expires: number }>(),
});

export const telegramQueue = pgTable("telegram_queue", {
  id: id(),
  chatId: text("chat_id").notNull().references(() => telegramChats.chatId),
  eventId: integer("event_id").notNull().references(() => events.id),
  workId: integer("work_id").notNull().references(() => works.id),
  topic: text().$type<"requests" | "job" | "house">().notNull(),
  attempts: integer().notNull().default(0),
  due: time("due").notNull().defaultNow(),
}, t => [unique().on(t.chatId, t.workId, t.topic), index("telegram_due").on(t.due)]);
