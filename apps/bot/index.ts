import "dotenv/config";
import { createBot } from "./bot";

const token = process.env.BOT_TOKEN?.trim();
if (token) {
  const bot = createBot(token);
  process.once("SIGINT", () => void bot.stop());
  process.once("SIGTERM", () => void bot.stop());
  await bot.start({ onStart: () => console.log("Бот запущено.") });
} else {
  console.log("Для запуску бота вкажіть BOT_TOKEN у .env.");
}
