import { InlineKeyboard } from "grammy";
import { conversation } from "./clarifications";
import { markAnswerRead } from "../../shared/clarifications";
import { findTechnician, linkTelegram, staffWorks } from "../../shared/staff";
import { actOnWork, workDetails, WorkflowError } from "../../shared/workflow";
import {
  card,
  escapeHtml,
  mainKeyboard,
  menu,
  pageOf,
  setInput,
  targetLabels,
  telegramId,
  visit,
  type PrivateChat,
  type PrivateContext,
} from "./ui";

const linkHelp =
  "Відкрийте профіль на сайті й натисніть «Підключити Telegram». Скопіюйте команду разом із кодом і надішліть її в цей чат.";
async function technician(ctx: PrivateContext) {
  const user = await findTechnician(telegramId(ctx));
  if (!user) throw new WorkflowError("FORBIDDEN", linkHelp);
  return user;
}

export async function showWorks(ctx: PrivateContext, page?: string, archive = false) {
  const all = await staffWorks(await technician(ctx));
  const filtered = all.filter((w) => (w.status === "completed") === archive);
  if (archive) filtered.reverse();
  const list = pageOf(filtered, page, archive ? "archive" : "works");
  const lines = [archive ? "<b>Завершені роботи</b>" : "<b>Мої роботи · " + filtered.length + "</b>"];
  const keyboard = new InlineKeyboard();
  if (!filtered.length) lines.push(archive ? "Архів порожній." : "Призначених робіт немає.");
  for (const w of list.items) {
    lines.push(
      "<b>Р-" + w.id + " · " + escapeHtml(w.title) + "</b>\n" + escapeHtml(w.address) + "\n" + visit(w),
    );
    keyboard
      .text(
        "Р-" + w.id + " · " + w.title.slice(0, 36),
        "work:" + w.id + ":" + (archive ? "archive" : "works") + ":" + list.page,
      )
      .row();
  }
  const footer = new InlineKeyboard();
  if (archive) footer.text("‹ Мої роботи", "works:0");
  else if (all.length > filtered.length) footer.text("Завершені", "archive:0");
  footer.text("Оновити", (archive ? "archive:" : "works:") + list.page);
  return card(ctx, lines.join("\n\n"), keyboard, list.navigation, footer);
}
async function showWork(
  ctx: PrivateContext,
  w: Awaited<ReturnType<typeof workDetails>>,
  back = "works:0",
) {
  const l = await targetLabels(w);
  const key = "work:" + w.id;
  const keyboard = new InlineKeyboard();
  if (w.status === "scheduled") keyboard.text("Почати роботу", key + ":start:" + w.revision).row();
  if (w.status === "in_progress")
    keyboard
      .text("Передати на перевірку", key + ":submit:" + w.revision)
      .row()
      .text("Потрібен повторний виїзд", key + ":request_revisit:" + w.revision)
      .row();
  if (w.requests.length)
    keyboard.text("Заявки мешканців · " + w.requests.length, key + ":requests:0").row();
  keyboard.text("‹ До списку", back).text("Оновити", key + ":" + back);
  const complaints = w.requests
    .slice(0, 2)
    .map(
      (r) =>
        "З-" +
        r.id +
        " · " +
        escapeHtml(r.description.slice(0, 160)) +
        (r.description.length > 160 ? "…" : ""),
    );
  const reason = w.events.filter((e) => e.type === "revisit").at(-1)?.note;
  return card(
    ctx,
    [
      "<b>Р-" + w.id + " · " + escapeHtml(w.title) + "</b>",
      visit(w),
      w.status === "in_review" && "Результат надіслано. Диспетчер перевірить роботу.",
      w.status === "revisit_requested" &&
        "Причину надіслано диспетчеру. Дочекайтеся нового призначення.",
      "\n" + [l.address, l.entrance].filter(Boolean).join(" · "),
      l.system,
      w.status === "scheduled" && reason && "\nПовторний виїзд · " + escapeHtml(reason),
      w.result && "\n<b>Результат</b>\n" + escapeHtml(w.result),
      w.revisitReason && "\n<b>Причина</b>\n" + escapeHtml(w.revisitReason),
      complaints.length && "\n<b>Заявки · " + w.requests.length + "</b>\n" + complaints.join("\n"),
    ]
      .filter(Boolean)
      .join("\n"),
    keyboard,
  );
}

export async function workNote(
  ctx: PrivateContext,
  id: number,
  kind: "submit" | "request_revisit",
  revision: number,
  text: string,
) {
  const user = await technician(ctx);
  if (revision === undefined) throw new WorkflowError("INVALID_TRANSITION", "Відкрийте актуальну картку роботи.");
  const action = kind === "submit" ? { type: kind, result: text, expectedRevision: revision }
    : { type: kind, reason: text, expectedRevision: revision };
  await actOnWork(user, id, action);
  return showWork(ctx, await workDetails(user, id));
}

export function technicianHandlers(chat: PrivateChat) {
  chat.command("link", async (ctx) => {
    if (!ctx.match.trim()) return ctx.reply(linkHelp);
    let linked = false;
    try {
      linked = await linkTelegram(ctx.match.trim(), telegramId(ctx));
    } catch (e) {
      if ((e as { cause?: { code?: string } }).cause?.code !== "23505") throw e;
    }
    if (!linked)
      return ctx.reply(
        "Код недійсний або профіль уже прив’язано. Отримайте новий код у кабінеті майстра.",
      );
    return ctx.reply(
      "✅ Профіль прив’язано! У розділі «Мої роботи» вже можна переглянути час виїзду, почати роботу й передати результат диспетчеру.",
      {
        reply_markup: mainKeyboard(true),
      },
    );
  });
  chat.command("works", (ctx) => showWorks(ctx));
  chat.hears(menu.assigned, (ctx) => showWorks(ctx));
  chat.callbackQuery(/^(works|archive):(\d+)$/, (ctx) =>
    showWorks(ctx, ctx.match[2], ctx.match[1] === "archive"),
  );
  chat.callbackQuery(/^ask:(\d+):(\d+)$/, async (ctx) => {
    const work = await workDetails(await technician(ctx), Number(ctx.match[1]));
    const id = Number(ctx.match[2]);
    const index = work.requests.findIndex((r) => r.id === id && r.telegram);
    if (index < 0) throw new WorkflowError("NOT_FOUND");
    await setInput(ctx, { kind: "ask", id });
    return card(
      ctx,
      "<b>Уточнення до заявки З-" +
        id +
        "</b>\nНадішліть одне запитання до 600 символів. Мешканець отримає його в боті.",
      new InlineKeyboard().text("Скасувати", "work:" + work.id + ":requests:" + index),
    );
  });
  chat.callbackQuery(/^staffthread:(\d+):(\d+):(\d+)$/, async (ctx) => {
    const work = await workDetails(await technician(ctx), Number(ctx.match[1]));
    const position = work.requests.findIndex((r) => r.id === Number(ctx.match[2]));
    const request = work.requests[position];
    if (!request?.clarification) throw new WorkflowError("NOT_FOUND");
    return conversation(
      ctx,
      request.id,
      request.clarification,
      Number(ctx.match[3]),
      "staffthread:" + work.id + ":" + request.id + ":",
      "work:" + work.id + ":requests:" + position,
    );
  });
  chat.callbackQuery(/^work:(\d+):requests:(\d+)$/, async (ctx) => {
    const work = await workDetails(await technician(ctx), Number(ctx.match[1]));
    const position = Math.min(Number(ctx.match[2]), work.requests.length - 1);
    const request = work.requests[position];
    if (!request) return showWork(ctx, work);
    const key = "work:" + work.id;
    const keyboard = new InlineKeyboard();
    if (position > 0) keyboard.text("‹ Попередня", key + ":requests:" + (position - 1));
    if (position < work.requests.length - 1)
      keyboard.text("Наступна ›", key + ":requests:" + (position + 1));
    const q = request.clarification;
    if (q?.answer) await markAnswerRead(await technician(ctx), request.id, q.id);
    const labels = await targetLabels(request);
    return card(
      ctx,
      [
        "<b>Заявка З-" + request.id + " · " + (position + 1) + " з " + work.requests.length + "</b>",
        [labels.address, labels.entrance].filter(Boolean).join(" · "),
        labels.system,
        "\n" + escapeHtml(request.description),
        request.telegram &&
          "\n<b>Для зв’язку</b>\n" +
            escapeHtml(request.telegram.name) +
            (request.telegram.username
              ? " · @" + escapeHtml(request.telegram.username)
              : " · через бота"),
        request.contact && escapeHtml(request.contact),
        q &&
          "\n<b>Уточнення</b>\n" +
            escapeHtml(q.question) +
            "\n" +
            (q.answer
              ? "Відповідь · " + escapeHtml(q.answer)
              : work.status === "completed"
                ? "Заявку закрито без відповіді"
                : q.failed
                  ? "Не вдалося доставити"
                  : q.due
                    ? "У черзі на відправлення"
                    : "Очікуємо на відповідь"),
      ]
        .filter(Boolean)
        .join("\n"),
      ...(q?.history.length
        ? [
            new InlineKeyboard().text(
              "Попередні уточнення · " + q.history.length,
              "staffthread:" + work.id + ":" + request.id + ":" + (q.history.length - 1),
            ),
          ]
        : []),
      ...(request.telegram?.username
        ? [new InlineKeyboard().url("Написати в Telegram", "https://t.me/" + request.telegram.username)]
        : []),
      ...(request.telegram && (!q || q.answer || q.failed)
        ? [new InlineKeyboard().text("Запитати через бота", "ask:" + work.id + ":" + request.id)]
        : []),
      keyboard,
      new InlineKeyboard().text("До роботи Р-" + work.id, key),
    );
  });
  chat.callbackQuery(
    /^work:(\d+)(?::(?:(start|submit|request_revisit)(?::(\d+))?|(works:\d+|archive:\d+)))?$/,
    async (ctx) => {
      const user = await technician(ctx);
      const id = Number(ctx.match[1]);
      const action = ctx.match[2];
      const work = await workDetails(user, id);
      if (!action || !ctx.match[3] || Number(ctx.match[3]) !== work.revision)
        return showWork(ctx, work, ctx.match[4]);
      if (action === "start") {
        await actOnWork(user, id, { type: action, expectedRevision: work.revision });
        return showWork(ctx, await workDetails(user, id));
      }
      if (action !== "submit" && action !== "request_revisit") return showWork(ctx, work);
      if (work.status !== "in_progress") throw new WorkflowError("INVALID_TRANSITION");
      await setInput(ctx, { kind: action, id, revision: work.revision });
      const prompt =
        action === "submit"
          ? "Що виконано? Надішліть результат одним повідомленням для перевірки диспетчером."
          : "Чому потрібен ще один виїзд? Напишіть причину. Диспетчер призначить новий час.";
      return card(
        ctx,
        "<b>Р-" +
          id +
          " · " +
          escapeHtml(work.title) +
          "</b>\n" +
          escapeHtml(work.address) +
          "\n\n" +
          prompt,
        new InlineKeyboard().text("Скасувати", "work:" + id),
      );
    },
  );
}
