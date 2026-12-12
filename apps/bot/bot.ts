import { Bot } from "grammy";
import { WorkflowError } from "../../shared/errors";
import { findTechnician } from "../../shared/staff";
import { draftReplyHandler } from "./draft";
import { residentHandlers } from "./resident";
import { technicianHandlers, workReplyHandler } from "./technician";
import { mainKeyboard, telegramId } from "./ui";

export function createBot(token: string) {
  const bot = new Bot(token);
  const chat = bot.chatType("private");
  chat.use(async (ctx, next) => {
    try {
      await next();
    } catch (error) {
      if (!(error instanceof WorkflowError)) throw error;
      await ctx.reply(error.message);
    }
  });
  chat.on("callback_query:data", async (ctx, next) => {
    await ctx.answerCallbackQuery();
    await next();
  });
  chat.command("start", async ctx => {
    const user = await findTechnician(telegramId(ctx));
    await ctx.reply("Вітаємо у Будсервісі! Виберіть дію в меню.", { reply_markup: mainKeyboard(!!user) });
  });
  // These replies carry the draft or work ID in the bot-authored prompt.
  draftReplyHandler(chat);
  workReplyHandler(chat);
  technicianHandlers(chat);
  residentHandlers(chat);
  bot.catch(() => console.error("Не вдалося обробити повідомлення."));
  return bot;
}
