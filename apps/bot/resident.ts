import { InlineKeyboard } from "grammy";
import { eq } from "drizzle-orm";
import { db } from "../../db/client";
import { telegramChats } from "../../db/schema";
import { systemLabels } from "../../shared/domain";
import { listPublicWorks } from "../../shared/public-works";
import {
  residentLocation,
  residentRequest,
  residentRequests,
  saveResidentLocation,
  getDraft,
  WorkflowError,
} from "../../shared/workflow";
import { conversation } from "./clarifications";
import { draftHandlers } from "./draft";
import {
  card,
  chatState,
  chooseBuilding,
  chooseEntrance,
  entranceLabel,
  escapeHtml,
  menu,
  outageLine,
  pageOf,
  requestProgress,
  requestSummary,
  requestNumber,
  setInput,
  targetLabels,
  telegramId,
  houseProgress,
  visit,
  type PrivateChat,
  type PrivateContext,
} from "./ui";

async function showHome(ctx: PrivateContext) {
  const location = await residentLocation(telegramId(ctx));
  if (!location) return chooseBuilding(ctx, "home:building");
  const { address, entrance } = await targetLabels(location);
  return card(
    ctx,
    "<b>Мій будинок</b>\n" + address + "\n" + (entrance ?? "Увесь будинок"),
    new InlineKeyboard().text("Змінити адресу", "home:building:page:0"),
  );
}

export async function showRequests(ctx: PrivateContext, page?: string) {
  const tg = telegramId(ctx);
  const [all, draft] = await Promise.all([residentRequests(tg), getDraft(tg)]);
  const list = pageOf(all, page, "requests");
  const keyboard = new InlineKeyboard();
  const lines = ["<b>Мої заявки</b>"];
  if (draft)
    keyboard
      .text("Продовжити чернетку", "draft:" + draft.id + ":next")
      .row()
      .text("Видалити чернетку", "draft:" + draft.id + ":delete")
      .row();
  if (!list.items.length) lines.push("У вас ще немає поданих заявок.");
  for (const item of list.items) {
    const code = requestNumber(item.id);

    lines.push(
      "<b>" +
        code +
        " · " +
        systemLabels[item.system] +
        "</b>\n" +
        requestSummary(item.description, 86) +
        "\n" +
        visit(item),
    );
    keyboard
      .text(code + " · " + systemLabels[item.system], "request:" + item.id + ":" + list.page)
      .row();
  }
  if (!draft && !list.items.length) lines.push("Оберіть «Повідомити про проблему» в меню внизу чату.");
  return card(
    ctx,
    lines.join("\n\n"),
    keyboard,
    list.navigation,
    new InlineKeyboard().text("Оновити", "requests:" + list.page),
  );
}

async function showNotices(ctx: PrivateContext, page?: string) {
  const location = await residentLocation(telegramId(ctx));
  if (!location) return chooseBuilding(ctx, "notices:building");
  const { address } = await targetLabels(location);
  const works = await listPublicWorks(location.buildingId);
  const notices = pageOf(works, page, "notices");
  const lines = ["<b>Роботи в будинку</b>\n" + address];
  if (!works.length) lines.push("Зараз немає оголошень про роботи чи відключення.");
  for (const w of notices.items)
    lines.push(
      [
        "<b>" + escapeHtml(w.title!) + "</b>",
        systemLabels[w.system] +
          " · " +
          (w.entrance === null ? "Увесь будинок" : entranceLabel(w.entrance)),
        houseProgress(w),
        outageLine(w.status, w.outage?.from, w.outage?.to),
      ]
        .filter(Boolean)
        .join("\n"),
    );
  return card(
    ctx,
    lines.join("\n\n"),
    notices.navigation,
    new InlineKeyboard().text("Оновити", "notices:" + notices.page),
  );
}

async function settings(ctx: PrivateContext) {
  const state = await chatState(ctx);
  const location = await residentLocation(telegramId(ctx));
  const keyboard = new InlineKeyboard();
  const toggle = (on: boolean, label: string, key: string) =>
    keyboard.text((on ? "✓ " : "○ ") + label, "settings:" + key + ":" + (on ? "0" : "1")).row();
  toggle(state.personal, "Заявки й призначення", "personal");
  if (location) toggle(state.house, "Оголошення будинку", "house");
  else keyboard.text("Обрати будинок", "home").row();
  return card(
    ctx,
    "<b>Сповіщення</b>\n\nНатисніть на категорію, щоб увімкнути або вимкнути повідомлення. Позначка ✓ означає, що вони ввімкнені.",
    keyboard,
  );
}

export function residentHandlers(chat: PrivateChat) {
  chat.command("settings", settings);
  chat.command("requests", (ctx) => showRequests(ctx));
  chat.hears(menu.settings, settings);
  chat.callbackQuery("settings", settings);
  chat.callbackQuery(/^settings:(personal|house):([01])$/, async (ctx) => {
    await db
      .update(telegramChats)
      .set({ [ctx.match[1]!]: ctx.match[2] === "1" })
      .where(eq(telegramChats.chatId, telegramId(ctx)));
    return settings(ctx);
  });
  chat.hears(menu.home, showHome);
  chat.callbackQuery("home", showHome);
  chat.callbackQuery(/^(home|notices):building:page:(\d+)$/, (ctx) =>
    chooseBuilding(ctx, ctx.match[1] + ":building", ctx.match[2]),
  );
  chat.callbackQuery(/^(home|notices):building:(\d+)$/, (ctx) =>
    chooseEntrance(
      ctx,
      Number(ctx.match[2]),
      ctx.match[1] + ":entrance:" + ctx.match[2],
      undefined,
      ctx.match[1] + ":building:page:0",
    ),
  );
  chat.callbackQuery(/^(home|notices):entrance:(\d+):page:(\d+)$/, (ctx) =>
    chooseEntrance(
      ctx,
      Number(ctx.match[2]),
      ctx.match[1] + ":entrance:" + ctx.match[2],
      ctx.match[3],
      ctx.match[1] + ":building:page:0",
    ),
  );
  chat.callbackQuery(/^(home|notices):entrance:(\d+):(\d+)$/, async (ctx) => {
    await saveResidentLocation(telegramId(ctx), {
      buildingId: Number(ctx.match[2]),
      entranceId: Number(ctx.match[3]) || null,
    });
    return ctx.match[1] === "notices" ? showNotices(ctx) : showHome(ctx);
  });
  chat.callbackQuery(/^thread:(\d+):(\d+)$/, async (ctx) => {
    const r = await residentRequest(telegramId(ctx), Number(ctx.match[1]));
    if (!r.clarification) throw new WorkflowError("NOT_FOUND");
    return conversation(
      ctx,
      r.id,
      r.clarification,
      Number(ctx.match[2]),
      "thread:" + r.id + ":",
      "request:" + r.id,
    );
  });
  chat.hears(menu.requests, (ctx) => showRequests(ctx));
  chat.callbackQuery(/^requests:(\d+)$/, (ctx) => showRequests(ctx, ctx.match[1]));
  chat.callbackQuery(/^request:(\d+)(?::(\d+))?$/, async (ctx) => {
    const r = await residentRequest(telegramId(ctx), Number(ctx.match[1]));
    const l = await targetLabels(r);
    const q = r.clarification;
    const open = q && !q.answer && r.status !== "completed";
    if (open) await setInput(ctx, { kind: "answer", id: q.id });
    return card(
      ctx,
      [
        "<b>Заявка " + requestNumber(r.id) + " · " + l.system + "</b>",
        "\n" + requestProgress(r),
        "\n" + [l.address, l.entrance].filter(Boolean).join(" · "),
        "\n" + escapeHtml(r.description),
        r.contact && "\nТелефон · " + escapeHtml(r.contact),
        q &&
          "\n<b>Уточнення</b>\n" +
            escapeHtml(q.question) +
            (q.answer
              ? "\nВаша відповідь · " + escapeHtml(q.answer)
              : open
                ? "\n\nНапишіть відповідь тут одним повідомленням до 600 символів."
                : "\nЗаявку закрито без відповіді."),
      ]
        .filter(Boolean)
        .join("\n"),
      ...(q?.history.length
        ? [
            new InlineKeyboard().text(
              "Попередні уточнення · " + q.history.length,
              "thread:" + r.id + ":" + (q.history.length - 1),
            ),
          ]
        : []),
      ...(r.status === "completed" ? [new InlineKeyboard().text("Подати нову заявку", "report")] : []),
      new InlineKeyboard()
        .text("‹ Мої заявки", "requests:" + (ctx.match[2] ?? 0))
        .text("Оновити", ctx.callbackQuery.data),
    );
  });
  chat.hears(menu.notices, (ctx) => showNotices(ctx));
  chat.callbackQuery(/^notices:(\d+)$/, (ctx) => showNotices(ctx, ctx.match[1]));
  draftHandlers(chat);
}
