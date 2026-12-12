import "dotenv/config";
import { createBot } from "./bot";
import { startDelivery } from "./delivery";

const token = process.env.BOT_TOKEN?.trim();
if (token) {
  const bot = createBot(token);
  process.once("SIGINT", () => void bot.stop());
  process.once("SIGTERM", () => void bot.stop());
  let stop: (() => void) | undefined;
  try {
    await bot.start({
      onStart: () => {
        stop = startDelivery(bot.api);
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
    stop?.();
  }
} else {
  console.log("Для запуску бота вкажіть BOT_TOKEN у .env.");
}
