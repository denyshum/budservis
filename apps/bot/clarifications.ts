import { GrammyError, InlineKeyboard, type Api } from "grammy";
import { and, eq, sql, isNull, isNotNull } from "drizzle-orm";
import { db } from "../../db/client";
import { questions, requests, telegramChats } from "../../db/schema";
import { askResident, replyToStaff, residentQuestion } from "../../shared/clarifications";
import type { residentRequest } from "../../shared/requests";
import { findTechnician } from "../../shared/staff";
import { WorkflowError } from "../../shared/errors";
import {
  card,
  escapeHtml,
  requestNumber,
  setInput,
  telegramId,
  type PrivateChat,
  type PrivateContext,
} from "./ui";

// One exchange per page keeps long conversations within Telegram's message limit.
export function conversation(
  ctx: PrivateContext,
  requestId: number,
  q: NonNullable<Awaited<ReturnType<typeof residentRequest>>["clarification"]>,
  index: number,
  prefix: string,
  back: string,
) {
  const item = q.history[index];
  if (!item) throw new WorkflowError("NOT_FOUND");
  const buttons = new InlineKeyboard();
  if (index > 0) buttons.text("‹ Раніше", prefix + (index - 1));
  if (index + 1 < q.history.length) buttons.text("Далі ›", prefix + (index + 1));
  const who = item.author === "dispatcher" ? "Диспетчер" : "Майстер";
  return card(
    ctx,
    "<b>Заявка " +
      requestNumber(requestId) +
      " · " +
      (index + 1) +
      " з " +
      q.history.length +
      "</b>\n\n<b>" +
      who +
      "</b>\n" +
      escapeHtml(item.question) +
      "\n\n<b>Мешканець</b>\n" +
      escapeHtml(item.answer),
    buttons.row().text("‹ До заявки", back),
  );
}
export function clarificationHandlers(chat: PrivateChat) {
  chat.callbackQuery(/^answer:(\d+)$/, async (ctx) => {
    const id = Number(ctx.match[1]);
    const q = await residentQuestion(telegramId(ctx), id);
    await setInput(ctx, { kind: "answer", id });
    return card(
      ctx,
      "<b>Заявка " +
        requestNumber(q.requestId) +
        "</b>\n" +
        escapeHtml(q.question) +
        "\n\nНапишіть відповідь одним повідомленням до 600 символів. Її побачать диспетчер і призначений майстер.",
      new InlineKeyboard().text("Скасувати", "request:" + q.requestId),
    );
  });
}
export async function saveClarification(
  ctx: PrivateContext,
  kind: "ask" | "answer",
  id: number,
  text: string,
) {
  if (!text.trim() || text.trim().length > 600) {
    await ctx.reply("Скоротіть повідомлення до 600 символів і надішліть ще раз або натисніть /cancel.");
    return false;
  }
  const tg = telegramId(ctx);
  if (kind === "answer") {
    const { requestId } = await replyToStaff(tg, id, text);
    await card(
      ctx,
      "Дякуємо! Відповідь додано до заявки " + requestNumber(requestId) + ".",
      new InlineKeyboard().text("Переглянути заявку", "request:" + requestId),
    );
  } else {
    const user = await findTechnician(tg);
    if (!user) throw new WorkflowError("FORBIDDEN");
    await askResident(user, id, { question: text });
    await card(
      ctx,
      "Запитання для мешканця додано до черги. Відповідь з’явиться в заявці " + requestNumber(id) + ".",
      new InlineKeyboard().text("Мої роботи", "works:0"),
    );
  }
  return true;
}

// Each question has its own delivery lease, independent of work status updates.
export async function deliverQuestion(api: Api) {
  const [q] = await db
    .update(questions)
    .set({ attempts: sql`attempts+1`, due: sql`now()+interval '2 minutes'` })
    .where(
      sql`id = (select id from request_questions where due <= now() order by due,id for update skip locked limit 1)`,
    )
    .returning();
  if (!q) return false;
  const current = and(eq(questions.id, q.id), isNull(questions.answer));
  const [owner] = await db
    .select({ tg: requests.residentTelegramId, input: telegramChats.input })
    .from(requests)
    .innerJoin(questions, eq(requests.id, questions.requestId))
    .leftJoin(telegramChats, eq(telegramChats.chatId, requests.residentTelegramId))
    .where(and(current, isNotNull(requests.telegram)));
  if (!owner) return true;
  const who = q.author === "dispatcher" ? "Диспетчер" : "Майстер";
  let sent;
  try {
    const busy = owner.input && owner.input.expires > Date.now();
    sent = await api.sendMessage(
      Number(owner.tg),
      "💬 <b>" +
        who +
        " уточнює деталі заявки " +
        requestNumber(q.requestId) +
        "</b>\n\n" +
        escapeHtml(q.question) +
        "\n\n" +
        (busy
          ? "Завершіть поточний крок, потім поверніться до цього запитання."
          : "Напишіть відповідь тут одним повідомленням до 600 символів.") +
        " Відповідь побачать диспетчер і призначений майстер.",
      {
        parse_mode: "HTML",
        reply_markup: busy
          ? new InlineKeyboard().text("Відповісти на запитання", "answer:" + q.id)
          : {
              force_reply: true,
              input_field_placeholder: "Відповідь до заявки " + requestNumber(q.requestId),
            },
      },
    );
  } catch (error) {
    const failed =
      q.attempts >= 12 || (error instanceof GrammyError && [400, 403].includes(error.error_code));
    const seconds =
      (error instanceof GrammyError && error.parameters.retry_after) ||
      Math.min(3600, 5 * 2 ** q.attempts);
    await db
      .update(questions)
      .set({ failed, due: failed ? null : new Date(Date.now() + seconds * 1000) })
      .where(current);
    return true;
  }
  await db
    .update(questions)
    .set({ due: null, deliveredAt: new Date(), messageId: sent.message_id })
    .where(current);
  return true;
}
