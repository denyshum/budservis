import { Bot, InlineKeyboard } from "grammy";
import { WorkflowError, getDraft, residentLocation } from "../../shared/workflow";
import { findTechnician } from "../../shared/staff";
import { note } from "../../shared/validation";
import { beginReport, saveDescription, savePhone } from "./draft";
import { clarificationHandlers, saveClarification } from "./clarifications";
import { residentHandlers } from "./resident";
import { technicianHandlers, workNote, showWorks } from "./technician";
import {
  card,
  chooseBuilding,
  chatState,
  mainKeyboard,
  menu,
  setInput,
  targetLabels,
  telegramId,
  type PrivateContext,
} from "./ui";

async function dashboard(ctx: PrivateContext) {
  const tg = telegramId(ctx);
  const [user, home, draft] = await Promise.all([
    findTechnician(tg),
    residentLocation(tg),
    getDraft(tg),
  ]);
  const labels = home && (await targetLabels(home));
  const address = labels && [labels.address, labels.entrance].filter(Boolean).join(" · ");
  const text = [
    "👋 <b>Вітаємо в «Будсервісі»!</b>\n",
    address
      ? "📍 " + address + "\nЗмінити адресу можна в розділі «Мій будинок»."
      : "Оберіть «Мій будинок», щоб зберегти адресу й під’їзд для наступних заявок.",
    user
      ? "\nУ «Моїх роботах» ви знайдете свої призначення й зможете передати результат диспетчеру."
      : "\nЩось не працює? Натисніть «Повідомити про проблему». Стежити за відповіддю можна в «Моїх заявках».",
    draft && "\nУ вас є чернетка. Продовжіть її в «Моїх заявках».",
  ]
    .filter(Boolean)
    .join("\n");
  if (!ctx.callbackQuery)
    return ctx.reply(text, { parse_mode: "HTML", reply_markup: mainKeyboard(!!user) });
  const buttons = new InlineKeyboard();
  if (user) buttons.text(menu.assigned, "works:0").row();
  return card(
    ctx,
    text,
    buttons
      .text(draft ? "Продовжити чернетку" : menu.report, "report")
      .row()
      .text(menu.requests, "requests:0")
      .text(menu.notices, "notices:0")
      .row()
      .text(menu.home, "home")
      .text(menu.settings, "settings"),
  );
}

export function createBot(token: string) {
  const bot = new Bot(token);
  const chat = bot.chatType("private");
  chat.use(async (ctx, next) => {
    try {
      if (ctx.callbackQuery) await ctx.answerCallbackQuery().catch(() => undefined);
      const { input } = await chatState(ctx);
      const text = ctx.message?.text;
      if (input && text && !text.startsWith("/") && !Object.values(menu).includes(text)) {
        if (input.expires < Date.now()) {
          await setInput(ctx, null);
          return ctx.reply("Час для відповіді минув. Відкрийте чернетку або роботу ще раз.");
        }
        const parsed = note.safeParse(text);
        if (!parsed.success) return ctx.reply("Надішліть від 1 до 2000 символів або /cancel.");
        if (input.kind === "address")
          return chooseBuilding(ctx, input.callback, undefined, input.back, parsed.data);
        if (input.kind === "answer" || input.kind === "ask") {
          if (!(await saveClarification(ctx, input.kind, input.id, parsed.data))) return;
        } else if (input.kind === "phone") {
          if (!(await savePhone(ctx, input.id, parsed.data))) return;
        } else if (input.kind === "draft") await saveDescription(ctx, input.id, parsed.data);
        else await workNote(ctx, input.id, input.kind, parsed.data);
        await setInput(ctx, null);
        return;
      }
      if (input && (text || ctx.callbackQuery)) await setInput(ctx, null);
      await next();
    } catch (error) {
      if (error instanceof WorkflowError) {
        await setInput(ctx, null);
        return ctx.reply(error.message, { reply_markup: new InlineKeyboard().text("До меню", "menu") });
      }
      throw error;
    }
  });
  chat.command("start", (ctx) =>
    ctx.match === "report" ? beginReport(ctx) : ctx.match === "works" ? showWorks(ctx) : dashboard(ctx),
  );
  chat.command(["menu", "cancel"], dashboard);
  chat.command("report", beginReport);
  chat.callbackQuery("menu", dashboard);
  technicianHandlers(chat);
  clarificationHandlers(chat);
  residentHandlers(chat);
  chat.on("message", (ctx) =>
    ctx.reply("Виберіть дію в меню. Для опису проблеми натисніть «Повідомити про проблему».", {
      reply_markup: new InlineKeyboard().text("До меню", "menu"),
    }),
  );
  chat.on("callback_query:data", dashboard);
  bot.catch(async ({ ctx }) => {
    console.error("Не вдалося обробити оновлення Telegram.");
    await ctx.reply("Не вдалося виконати дію. Перевірте стан через /menu.").catch(() => undefined);
  });
  return bot;
}
