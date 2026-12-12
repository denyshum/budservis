import { Bot } from "grammy";
import { findTechnician, linkTelegram, staffWorks } from "../../shared/staff";
import { statusLabels } from "../../shared/domain";

export function createBot(token: string) {
  const bot = new Bot(token);
  const chat = bot.chatType("private");
  chat.command("start", ctx => ctx.reply(
    "Вітаємо у Будсервісі! Подання заявок ще в розробці. Майстрам доступні /link код і /works."
  ));
  chat.command("link", async ctx => {
    let linked = false;
    try {
      linked = await linkTelegram(ctx.match.trim(), String(ctx.from.id));
    } catch (error) {
      if ((error as { cause?: { code?: string } }).cause?.code !== "23505") throw error;
    }
    await ctx.reply(linked ? "Профіль прив’язано. Перегляньте /works." :
      "Код недійсний або профіль уже прив’язано.");
  });
  chat.command("works", async ctx => {
    const user = await findTechnician(String(ctx.from.id));
    if (!user) return ctx.reply("Отримайте код у кабінеті майстра й надішліть /link код.");
    const items = await staffWorks(user);
    if (!items.length) return ctx.reply("Призначених робіт немає.");
    for (const work of items) {
      const date = work.scheduledAt.toLocaleString("uk-UA", { timeZone: "Europe/Kyiv" });
      await ctx.reply(`№${work.id} · ${work.title}\n${work.address}\n${date} · ${statusLabels[work.status]}`);
    }
  });
  bot.catch(() => console.error("Не вдалося обробити повідомлення."));
  return bot;
}
