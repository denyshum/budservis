import { GrammyError, InlineKeyboard, type Api } from "grammy";
import { and, eq, sql, isNull } from "drizzle-orm";
import { db } from "../../db/client";
import { questions, requests } from "../../db/schema";
import { askResident, replyToStaff, residentQuestion } from "../../shared/clarifications";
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
  if (text.length > 600) {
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
    .select({ tg: requests.residentTelegramId })
    .from(requests)
    .innerJoin(questions, eq(requests.id, questions.requestId))
    .where(current);
  if (!owner) return true;
  const who = q.author === "dispatcher" ? "Диспетчер" : "Майстер";
  try {
    await api.sendMessage(
      Number(owner.tg),
      "💬 <b>" +
        who +
        " уточнює деталі заявки " +
        requestNumber(q.requestId) +
        "</b>\n\n" +
        escapeHtml(q.question),
      {
        parse_mode: "HTML",
        reply_markup: new InlineKeyboard()
          .text("Відповісти", "answer:" + q.id)
          .row()
          .text("Переглянути заявку", "request:" + q.requestId),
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
  await db.update(questions).set({ due: null }).where(current);
  return true;
}
