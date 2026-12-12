import { InlineKeyboard } from "grammy";
import { statusLabels } from "../../shared/domain";
import { findTechnician, linkTelegram, staffWorks } from "../../shared/staff";
import { note } from "../../shared/validation";
import { actOnWork, workDetails, WorkflowError } from "../../shared/workflow";
import {
  askForNote, inlineMarkup, kyivTime, mainKeyboard, menu, pageOf, targetLabels, telegramId,
  type PrivateChat, type PrivateContext,
} from "./ui";

const linkHelp = "Отримайте код у кабінеті майстра й надішліть /link код.";
const notePrompt = /^(Опишіть результат|Укажіть причину повторного виїзду) для роботи №(\d+)\.$/;

async function technician(ctx: PrivateContext) {
  const user = await findTechnician(telegramId(ctx));
  if (!user) throw new WorkflowError("FORBIDDEN", linkHelp);
  return user;
}

async function showWorks(ctx: PrivateContext, page?: string) {
  const works = pageOf(await staffWorks(await technician(ctx)), page, "works");
  if (!works.items.length) return ctx.reply("Призначених робіт немає.");
  const keyboard = new InlineKeyboard();
  for (const work of works.items) keyboard.text(`№${work.id}`, `work:${work.id}`);
  const text = works.items.map(work => [
    `№${work.id} · ${work.title}`, work.address, statusLabels[work.status],
    work.status === "revisit_requested" ? "Новий час виїзду уточнюється." : kyivTime(work.scheduledAt),
  ].join("\n")).join("\n\n");
  return ctx.reply(text, inlineMarkup(keyboard, works.navigation));
}

async function showWork(ctx: PrivateContext, work: Awaited<ReturnType<typeof workDetails>>) {
  const { entrance, system, equipment } = await targetLabels(work);
  const keyboard = new InlineKeyboard();
  const callback = `work:${work.id}`;
  if (work.status === "scheduled") keyboard.text("Почати роботу", `${callback}:start`).row();
  if (work.status === "in_progress") {
    keyboard.text("Передати на перевірку", `${callback}:submit`).row()
      .text("Потрібен повторний виїзд", `${callback}:request_revisit`).row();
  }
  keyboard.text("До моїх робіт", "works:0");
  return ctx.reply([
    `Робота №${work.id} · ${work.title}`,
    [work.address, entrance].filter(Boolean).join(" · "), system, equipment, statusLabels[work.status],
    work.status === "revisit_requested" ? "Новий час виїзду уточнюється." : `Виїзд · ${kyivTime(work.scheduledAt)}`,
    work.result && `Результат · ${work.result}`, work.revisitReason && `Причина · ${work.revisitReason}`,
  ].filter(Boolean).join("\n"), { reply_markup: keyboard });
}

export function technicianHandlers(chat: PrivateChat) {
  chat.command("link", async ctx => {
    let linked = false;
    try {
      linked = await linkTelegram(ctx.match.trim(), telegramId(ctx));
    } catch (error) {
      if ((error as { cause?: { code?: string } }).cause?.code !== "23505") throw error;
    }
    if (!linked) return ctx.reply("Код недійсний або профіль уже прив’язано.");
    return ctx.reply("Профіль прив’язано. Перегляньте «Мої роботи» або /works.", { reply_markup: mainKeyboard(true) });
  });
  chat.command("works", ctx => showWorks(ctx));
  chat.hears(menu.assigned, ctx => showWorks(ctx));
  chat.callbackQuery(/^works:(\d+)$/, ctx => showWorks(ctx, ctx.match[1]));
  chat.callbackQuery(/^work:(\d+)(?::(start|submit|request_revisit))?$/, async ctx => {
    const user = await technician(ctx);
    const workId = Number(ctx.match[1]);
    const action = ctx.match[2];
    if (action === "start") await actOnWork(user, workId, { type: action });
    const work = await workDetails(user, workId);
    if (!action || action === "start") return showWork(ctx, work);
    if (work.status !== "in_progress") throw new WorkflowError("INVALID_TRANSITION");
    const prompt = action === "submit" ? "Опишіть результат" : "Укажіть причину повторного виїзду";
    return askForNote(ctx, `${prompt} для роботи №${workId}.`);
  });
}

export function workReplyHandler(chat: PrivateChat) {
  chat.on("message:text", async (ctx, next) => {
    const prompt = ctx.message.reply_to_message;
    const match = prompt?.from?.id === ctx.me.id && prompt.text?.match(notePrompt);
    if (!match) return next();
    const user = await technician(ctx);
    const workId = Number(match[2]);
    const content = note.safeParse(ctx.message.text);
    if (!content.success) {
      await workDetails(user, workId);
      return askForNote(ctx, prompt.text!);
    }
    const action = match[1] === "Опишіть результат"
      ? { type: "submit", result: content.data }
      : { type: "request_revisit", reason: content.data };
    await actOnWork(user, workId, action);
    await showWork(ctx, await workDetails(user, workId));
  });
}
