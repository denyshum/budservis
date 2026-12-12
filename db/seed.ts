import { z } from "zod";
import { db, pool } from "./client";
import { buildings, entrances, equipment, events, requests, users, works } from "./schema";
import { hashPassword } from "../apps/api/password";

const now = Date.now();
const hour = (offset: number) => new Date(now + offset * 3600000);
const water = { buildingId: 1, entranceId: 1, equipmentId: 1, system: "water" } as const;
const lift = { buildingId: 2, entranceId: 4, equipmentId: 6, system: "lift" } as const;
const power = { buildingId: 3, entranceId: 5, equipmentId: 8, system: "electricity" } as const;
const result = "Замінено реле освітлення, перевірено роботу датчика.";

async function seed() {
  if (process.env.NODE_ENV === "production") throw new Error("Демодані заборонено в production.");
  const password = z.string().min(12).max(128).parse(process.env.DEMO_PASSWORD);
  const accounts = [
    { id: 1, name: "Ірина Лісова", role: "dispatcher", login: "dispatcher" },
    { id: 2, name: "Олег Вербовий", role: "technician", login: "master1", specialties: ["water", "electricity", "lift", "ventilation"] as const },
    { id: 3, name: "Анна Кленова", role: "technician", login: "master2", specialties: ["lift", "ventilation"] as const },
  ] as const;
  const staff: (typeof users.$inferInsert)[] = [];
  for (const account of accounts) staff.push({
    ...account,
    specialties: "specialties" in account ? [...account.specialties] : [],
    passwordHash: await hashPassword(password),
  });

  await db.transaction(async tx => {
    await tx.insert(users).values(staff).onConflictDoNothing({ target: users.id });
    await tx.insert(buildings).values([
      { id: 1, address: "вул. Тихого Саду, 12" },
      { id: 2, address: "пров. Сонячних Дахів, 7" },
      { id: 3, address: "вул. Срібних Озер, 24" },
    ]).onConflictDoNothing({ target: buildings.id });
    await tx.insert(entrances).values([1, 2, 3].flatMap(buildingId =>
      [1, 2].map(number => ({ id: (buildingId - 1) * 2 + number, buildingId, number }))
    )).onConflictDoNothing({ target: entrances.id });
    await tx.insert(equipment).values([
      { id: 1, buildingId: 1, entranceId: 1, system: "water", name: "Водяний насос" },
      { id: 2, buildingId: 1, entranceId: 2, system: "lift", name: "Пасажирський ліфт" },
      { id: 3, buildingId: 1, system: "heating", name: "Тепловий пункт" },
      { id: 4, buildingId: 1, entranceId: 2, system: "sewage", name: "Стояк" },
      { id: 5, buildingId: 2, entranceId: 3, system: "lift", name: "Ліфт №1" },
      { id: 6, buildingId: 2, entranceId: 4, system: "lift", name: "Ліфт №2" },
      { id: 7, buildingId: 2, system: "water", name: "Водомірний вузол" },
      { id: 8, buildingId: 3, entranceId: 5, system: "electricity", name: "Щит освітлення" },
      { id: 9, buildingId: 3, entranceId: 6, system: "heating", name: "Теплолічильник" },
      { id: 10, buildingId: 3, system: "sewage", name: "Колектор" },
    ]).onConflictDoNothing({ target: equipment.id });
    await tx.insert(works).values([
      { id: 1, ...water, technicianId: 2, title: "Діагностика насоса", publicTitle: "Перевірка водопостачання",
        scheduledAt: hour(24), outageFrom: hour(24), outageTo: hour(26) },
      { id: 2, ...lift, technicianId: 3, title: "Ремонт ліфта №2", publicTitle: "Ремонт пасажирського ліфта",
        status: "in_progress", scheduledAt: hour(-1), outageFrom: hour(-1), outageTo: hour(3) },
      { id: 3, ...power, technicianId: 2, title: "Ремонт освітлення", scheduledAt: hour(-4),
        status: "in_review", result },
    ]).onConflictDoNothing({ target: works.id });
    await tx.insert(requests).values([
      { id: 1, ...water, workId: 1, residentTelegramId: "900000001", description: "Слабкий тиск холодної води." },
      { id: 2, ...water, workId: 1, residentTelegramId: "900000002", description: "На верхніх поверхах майже немає води." },
      { id: 3, ...lift, workId: 2, residentTelegramId: "900000003", description: "Ліфт не реагує на виклик." },
      { id: 4, ...power, workId: 3, residentTelegramId: "900000004", description: "Не вмикається світло." },
      { id: 5, buildingId: 3, entranceId: 6, system: "heating" as const, equipmentId: 9,
        residentTelegramId: "900000005", description: "Пошкоджено дисплей лічильника." },
    ].map(row => ({ ...row, createdAt: hour(-8) }))).onConflictDoNothing({ target: requests.id });
    await tx.insert(events).values([
      { id: 1, workId: 1, actorId: 1, type: "schedule", createdAt: hour(-7), scheduledAt: hour(24) },
      { id: 2, workId: 2, actorId: 1, type: "schedule", createdAt: hour(-7), scheduledAt: hour(-1) },
      { id: 3, workId: 3, actorId: 1, type: "schedule", createdAt: hour(-7), scheduledAt: hour(-4) },
      { id: 4, workId: 3, actorId: 2, type: "start", createdAt: hour(-4) },
      { id: 5, workId: 3, actorId: 2, type: "submit", createdAt: hour(-2), note: result },
      { id: 6, workId: 2, actorId: 3, type: "start", createdAt: hour(-1) },
    ]).onConflictDoNothing({ target: events.id });
  });
}

try {
  await seed();
  console.log("Демодані додано. Наявні записи збережено.");
} finally {
  await pool.end();
}
