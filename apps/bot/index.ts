import "dotenv/config";
import { Api } from "grammy";
import { createBot } from "./bot";
import { startDelivery } from "./delivery";
import { pool } from "../../db/client";

const token = process.env.BOT_TOKEN?.trim();
if (token) {
  const bot = createBot(token);
  const halt = () => void bot.stop().catch(() => {
    console.error("Не вдалося підтвердити останнє оновлення Telegram.");
    process.exitCode = 1;
  });
  process.once("SIGINT", halt);
  process.once("SIGTERM", halt);
  let stop: (() => Promise<void>) | undefined;
  try {
    await bot.start({
      onStart: () => {
        stop = startDelivery(new Api(token, { timeoutSeconds: 30 }));
        void bot.api
          .setMyCommands(
            [
              { command: "menu", description: "Головне меню" },
              { command: "report", description: "Повідомити про проблему" },
              { command: "requests", description: "Мої заявки" },
              { command: "works", description: "Мої роботи майстра" },
              { command: "settings", description: "Сповіщення" },
              { command: "cancel", description: "Вийти з поточного кроку" },
            ],
            { scope: { type: "all_private_chats" } },
          )
          .catch(() => console.error("Не вдалося оновити меню команд."));
        console.log("Бот запущено.");
      },
    });
  } catch {
    console.error("Не вдалося запустити Telegram. Перевірте підключення й токен.");
    process.exitCode = 1;
  } finally {
    await stop?.();
    await pool.end();
  }
} else {
  console.error("Для запуску бота вкажіть BOT_TOKEN.");
  process.exitCode = 1;
}
