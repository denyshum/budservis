import { GrammyError, InlineKeyboard, type Api } from "grammy";
import { and, eq, sql, lt, desc } from "drizzle-orm";
import { db } from "../../db/client";
import {
  telegramQueue,
  telegramChats,
  events,
  works,
  buildings,
  requests,
  entrances,
} from "../../db/schema";
import { deliverQuestion } from "./clarifications";
import { findTechnician } from "../../shared/staff";
import { residentLocation } from "../../shared/requests";
import { systemLabels } from "../../shared/domain";
import {
  escapeHtml,
  houseProgress,
  visit,
  outageLine,
  entranceLabel,
  requestProgress,
  requestSummary,
  requestNumber,
} from "./ui";

type Job = typeof telegramQueue.$inferSelect;

async function announcementChange(event: typeof events.$inferSelect) {
  const [previous] = await db
    .select({ publication: events.publication })
    .from(events)
    .where(and(eq(events.workId, event.workId), eq(events.type, "publish"), lt(events.id, event.id)))
    .orderBy(desc(events.id))
    .limit(1);
  const before = previous?.publication;
  const after = event.publication;
  if (!before?.publicTitle) return "Нове оголошення про роботи";
  if (before.outage && !after?.outage) return "З оголошення прибрали час відключення";
  if (!before.outage && after?.outage) return "Додано час відключення";
  if (before.outage?.from !== after?.outage?.from || before.outage?.to !== after?.outage?.to)
    return "Час відключення змінено";
  return "Оновлено опис робіт";
}

async function notification(job: Job) {
  const [item] = await db
    .select({
      work: works,
      address: buildings.address,
      entrance: entrances.number,
      chat: telegramChats,
      event: events,
    })
    .from(works)
    .innerJoin(buildings, eq(works.buildingId, buildings.id))
    .leftJoin(entrances, eq(entrances.id, works.entranceId))
    .innerJoin(events, eq(events.id, job.eventId))
    .innerJoin(telegramChats, eq(telegramChats.chatId, job.chatId))
    .where(eq(works.id, job.workId));
  if (!item) return;
  const { work, address, chat, event } = item;
  if (job.topic === "house" ? !chat.house : !chat.personal) return;
  const keyboard = new InlineKeyboard();
  let heading: string;
  let detail: string;
  const info = visit(work);
  switch (job.topic) {
    case "requests": {
      const own = await db
        .select({
          id: requests.id,
          description: requests.description,
          entrance: entrances.number,
          system: requests.system,
        })
        .from(requests)
        .leftJoin(entrances, eq(entrances.id, requests.entranceId))
        .where(and(eq(requests.workId, work.id), eq(requests.residentTelegramId, job.chatId)))
        .orderBy(requests.id);
      if (!own.length) return;
      const lines = [requestProgress(work, event.type), "📍 " + escapeHtml(address)];
      if (work.entranceId === null) {
        lines.push(
          "Роботи охоплюють увесь будинок." +
            (work.publicTitle ? "\n" + escapeHtml(work.publicTitle) : ""),
        );
        const outage = work.publicTitle && outageLine(work.status, work.outageFrom, work.outageTo);
        if (outage) lines.push(outage);
      }
      for (const r of own.slice(0, 3)) {
        const name = [
          "Заявка " + requestNumber(r.id),
          systemLabels[r.system],
          r.entrance && entranceLabel(r.entrance),
        ]
          .filter(Boolean)
          .join(" · ");
        lines.push("<b>" + name + "</b>\n«" + requestSummary(r.description) + "»");
      }
      if (own.length > 3) lines.push("Решта заявок — у розділі «Мої заявки».");
      keyboard.text(
        own.length === 1 ? "Переглянути заявку" : "Мої заявки",
        own.length === 1 ? "request:" + own[0]!.id : "requests:0",
      );
      if (work.status === "completed") keyboard.row().text("Подати нову заявку", "report");
      return { text: lines.join("\n\n"), keyboard };
    }
    case "job": {
      const tech = await findTechnician(job.chatId);
      if (!tech) return;
      if (tech.id !== work.technicianId) {
        return {
          text:
            "Роботу Р-" +
            work.id +
            " передано іншому майстру. Вам більше не потрібно виїжджати за цією заявкою.",
          keyboard: keyboard.text("Мої роботи", "works:0"),
        };
      }
      if (event.type !== "complete" && work.status !== "scheduled") return;
      heading =
        (event.type === "revisit"
          ? "📅 Вам призначено повторний виїзд"
          : event.type === "complete"
            ? "✅ Диспетчер прийняв роботу"
            : "📅 Вам призначено роботу") +
        " · Р-" +
        work.id;
      detail =
        escapeHtml(work.title) +
        (work.status === "completed"
          ? "\nДякуємо! Роботу закрито."
          : "\n" + info + "\n\nНа місці відкрийте картку й натисніть «Почати роботу».");
      if (event.type === "revisit" && event.note) detail += "\n" + escapeHtml(event.note);
      keyboard.text("Відкрити роботу", "work:" + work.id);
      break;
    }
    case "house": {
      const location = await residentLocation(job.chatId);
      if (
        location?.buildingId !== work.buildingId ||
        (location.entranceId && work.entranceId && location.entranceId !== work.entranceId)
      )
        return;
      const scope = item.entrance === null ? "Увесь будинок" : entranceLabel(item.entrance);
      if (!work.publicTitle) {
        if (event.type !== "publish" || event.publication?.publicTitle !== null) return;
        return {
          text: "🏠 <b>Оголошення знято з публікації</b>\n📍 " + escapeHtml(address)
            + "\n" + scope + " · " + systemLabels[work.system],
          keyboard: keyboard.text("Усі роботи в будинку", "notices:0"),
        };
      }
      const lines = [
        houseProgress(work, event.type),
        "<b>" +
          escapeHtml(work.publicTitle) +
          "</b>\n📍 " +
          escapeHtml(address) +
          "\n" +
          scope +
          " · " +
          systemLabels[work.system],
        outageLine(work.status, work.outageFrom, work.outageTo),
      ];
      if (event.type === "publish") lines.unshift("🏠 <b>" + (await announcementChange(event)) + "</b>");
      if (work.status === "completed") {
        lines.push("Якщо проблема залишилася, повідомте нам про це.");
        keyboard.text("Повідомити про проблему", "report").row();
      }
      keyboard.text("Усі роботи в будинку", "notices:0");
      return { text: lines.filter(Boolean).join("\n\n"), keyboard };
    }
  }
  return { text: "<b>" + heading + "</b>\n" + escapeHtml(address) + "\n\n" + detail, keyboard };
}

export async function deliverNext(api: Api) {
  // A lease lets a second worker recover messages after a crash, without holding a lock during network I/O.
  const [job] = await db
    .update(telegramQueue)
    .set({
      attempts: sql`attempts+1`,
      due: sql`now()+interval '2 minutes'`,
    })
    .where(
      sql`id = (select id from telegram_queue where due <= now() order by due,id for update skip locked limit 1)`,
    )
    .returning();
  if (!job) return deliverQuestion(api);
  const current = and(eq(telegramQueue.id, job.id), eq(telegramQueue.eventId, job.eventId));
  try {
    const message = await notification(job);
    if (message)
      await api.sendMessage(Number(job.chatId), message.text, {
        parse_mode: "HTML",
        reply_markup: message.keyboard,
      });
  } catch (error) {
    const permanent = error instanceof GrammyError && [400, 403].includes(error.error_code);
    if (!permanent && job.attempts < 12) {
      const retry = error instanceof GrammyError && error.parameters.retry_after;
      const seconds = retry || Math.min(3600, 5 * 2 ** job.attempts);
      await db
        .update(telegramQueue)
        .set({ due: new Date(Date.now() + seconds * 1000) })
        .where(current);
      return true;
    }
    console.error("Не вдалося доставити повідомлення", job.id);
  }
  await db.delete(telegramQueue).where(current);
  return true;
}

export function startDelivery(api: Api) {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout>;
  let active: Promise<void>;
  async function poll() {
    let delay = 2000;
    try {
      if (await deliverNext(api)) delay = 100;
    } catch {
      console.error("Черга сповіщень тимчасово недоступна.");
      delay = 5000;
    }
    if (!stopped) timer = setTimeout(() => { active = poll(); }, delay);
  }
  active = poll();
  return async () => {
    stopped = true;
    clearTimeout(timer);
    await active;
  };
}
