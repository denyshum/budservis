import { GrammyError, InlineKeyboard, type Api } from "grammy";
import { and, eq, sql } from "drizzle-orm";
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
import { findTechnician } from "../../shared/staff";
import { residentLocation } from "../../shared/requests";
import { systemLabels } from "../../shared/domain";
import {
  escapeHtml,
  visit,
  outageLine,
  entranceLabel,
  requestProgress,
  requestSummary,
  requestNumber,
} from "./ui";

type Job = typeof telegramQueue.$inferSelect;

async function notification(job: Job) {
  const [item] = await db
    .select({ work: works, address: buildings.address, chat: telegramChats, event: events })
    .from(works)
    .innerJoin(buildings, eq(works.buildingId, buildings.id))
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
        !work.publicTitle ||
        location?.buildingId !== work.buildingId ||
        (location.entranceId && work.entranceId && location.entranceId !== work.entranceId)
      )
        return;
      heading = "🏠 Роботи у вашому будинку";
      detail = [
        escapeHtml(work.publicTitle),
        info,
        outageLine(work.status, work.outageFrom, work.outageTo),
      ]
        .filter(Boolean)
        .join("\n");
      keyboard.text("Роботи в будинку", "notices:0");
      break;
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
  if (!job) return false;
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
  async function poll() {
    let delay = 2000;
    try {
      if (await deliverNext(api)) delay = 100;
    } catch {
      console.error("Черга сповіщень тимчасово недоступна.");
      delay = 5000;
    }
    if (!stopped) timer = setTimeout(poll, delay);
  }
  void poll();
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}
