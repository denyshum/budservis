import {
  GrammyError,
  InlineKeyboard,
  Keyboard,
  type ChatTypeContext,
  type Composer,
  type Context,
} from "grammy";
import { suggestions } from "../../shared/address";
import { eq } from "drizzle-orm";
import { db } from "../../db/client";
import { telegramChats, type TelegramInput } from "../../db/schema";
import { statusLabels, systemLabels, type System, type WorkStatus } from "../../shared/domain";
import { buildingAssets, listBuildings } from "../../shared/workflow";

export type PrivateContext = ChatTypeContext<Context, "private">;
export type PrivateChat = Composer<PrivateContext>;
export const telegramId = (ctx: PrivateContext) => String(ctx.from.id);
export const escapeHtml = (value: string) =>
  value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
export const menu = {
  home: "Мій будинок",
  report: "Повідомити про проблему",
  requests: "Мої заявки",
  notices: "Роботи в будинку",
  assigned: "Мої роботи",
  settings: "Сповіщення",
};

export function mainKeyboard(technician: boolean) {
  const keyboard = new Keyboard();
  if (technician) keyboard.text(menu.assigned).row();
  return keyboard
    .text(menu.report)
    .row()
    .text(menu.requests)
    .text(menu.notices)
    .row()
    .text(menu.home)
    .text(menu.settings)
    .resized()
    .persistent();
}

const kyiv = new Intl.DateTimeFormat("uk-UA", {
  timeZone: "Europe/Kyiv",
  dateStyle: "medium",
  timeStyle: "short",
});
export const kyivTime = (time: Date) => kyiv.format(time);
export const entranceLabel = (number: number) => "Під’їзд №" + number;
export const requestNumber = (id: number) => "З-" + id;
export function visit(item: { status: WorkStatus | "submitted"; scheduledAt: Date | null }) {
  if (item.status === "submitted") return "Подано";
  const label = statusLabels[item.status];
  if (item.status === "revisit_requested") return label + "\nНовий час виїзду уточнюється.";
  return item.scheduledAt ? label + "\nВиїзд · " + kyivTime(item.scheduledAt) : label;
}
export function outageLine(status: WorkStatus, from?: Date | null, to?: Date | null) {
  if (status === "completed" || !from || !to || +to <= Date.now()) return "";
  return "Відключення · " + kyivTime(from) + " — " + kyivTime(to);
}

export async function chatState(ctx: PrivateContext) {
  const chatId = telegramId(ctx);
  const [saved] = await db.select().from(telegramChats).where(eq(telegramChats.chatId, chatId));
  if (saved) return saved;
  await db.insert(telegramChats).values({ chatId }).onConflictDoNothing();
  return { chatId, personal: true, house: false, input: null };
}
export async function setInput(ctx: PrivateContext, input: TelegramInput | null) {
  await db
    .update(telegramChats)
    .set({ input: input && { ...input, expires: Date.now() + 30 * 60000 } })
    .where(eq(telegramChats.chatId, telegramId(ctx)));
}

// Inline steps update the same message. Older Telegram messages may no longer be editable.
export async function card(ctx: PrivateContext, text: string, ...buttons: InlineKeyboard[]) {
  const rows = buttons.flatMap((b) => b.inline_keyboard).filter((row) => row.length);
  const options = { parse_mode: "HTML" as const, reply_markup: new InlineKeyboard(rows) };
  if (ctx.callbackQuery?.message) {
    try {
      await ctx.editMessageText(text, options);
      return;
    } catch (e) {
      if (!(e instanceof GrammyError) || e.error_code !== 400) throw e;
      if (e.description.includes("message is not modified")) return;
    }
  }
  await ctx.reply(text, options);
}

export function pageOf<T>(items: T[], rawPage: string | undefined, callback: string) {
  const pageSize = 5;
  const page = Math.min(Number(rawPage) || 0, Math.max(0, Math.ceil(items.length / pageSize) - 1));
  const offset = page * pageSize;
  const navigation = new InlineKeyboard();
  if (page > 0) navigation.text("‹ Назад", callback + ":" + (page - 1));
  if (offset + pageSize < items.length) navigation.text("Далі ›", callback + ":" + (page + 1));
  return { items: items.slice(offset, offset + pageSize), navigation, page };
}

export async function chooseBuilding(
  ctx: PrivateContext,
  callback: string,
  page?: string,
  back = "menu",
  query?: string,
) {
  const all = await listBuildings();
  const buildings = pageOf(query ? suggestions(all, query) : all, page, callback + ":page");
  await setInput(ctx, { kind: "address", callback, back });
  const keyboard = new InlineKeyboard();
  for (const b of buildings.items) keyboard.text(b.address, callback + ":" + b.id).row();
  const prompt = buildings.items.length ? "<b>Оберіть будинок</b>" : "<b>Адресу не знайдено</b>";
  const footer = new InlineKeyboard();
  if (query) footer.text("Усі адреси", callback + ":page:0").row();
  return card(
    ctx,
    prompt + "\nМожна написати частину назви вулиці та номер будинку.",
    keyboard,
    buildings.navigation,
    footer.text("‹ Назад", back),
  );
}

export async function chooseEntrance(
  ctx: PrivateContext,
  buildingId: number,
  callback: string,
  page?: string,
  back = "menu",
) {
  const assets = await buildingAssets(buildingId);
  const building = (await listBuildings()).find((b) => b.id === buildingId)!;
  const entrances = pageOf(assets.entrances, page, callback + ":page");
  const keyboard = new InlineKeyboard();
  for (const entrance of entrances.items)
    keyboard.text(entranceLabel(entrance.number), callback + ":" + entrance.id).row();
  keyboard.text("Увесь будинок", callback + ":0");
  return card(
    ctx,
    "<b>" + escapeHtml(building.address) + "</b>\nОберіть під’їзд.",
    keyboard,
    entrances.navigation,
    new InlineKeyboard().text("‹ Назад", back),
  );
}
export async function targetLabels(target: {
  buildingId: number | null;
  entranceId: number | null;
  system?: System | null;
  equipmentId?: number | null;
}) {
  const building =
    target.buildingId && (await listBuildings()).find((item) => item.id === target.buildingId);
  const assets =
    building && (target.entranceId || target.equipmentId) ? await buildingAssets(building.id) : null;
  const entrance = assets?.entrances.find((item) => item.id === target.entranceId);
  const equipment = assets?.equipment.find((item) => item.id === target.equipmentId);
  return {
    address: building ? escapeHtml(building.address) : null,
    entrance: entrance ? entranceLabel(entrance.number) : null,
    system: target.system ? systemLabels[target.system] : null,
    equipment: equipment ? escapeHtml(equipment.name) : null,
  };
}
