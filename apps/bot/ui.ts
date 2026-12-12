import { InlineKeyboard, Keyboard, type ChatTypeContext, type Composer, type Context } from "grammy";
import { systemLabels, type System } from "../../shared/domain";
import { buildingAssets, listBuildings } from "../../shared/workflow";

export type PrivateContext = ChatTypeContext<Context, "private">;
export type PrivateChat = Composer<PrivateContext>;
export const telegramId = (ctx: PrivateContext) => String(ctx.from.id);

export const menu = {
  home: "Мій будинок",
  report: "Повідомити про проблему",
  requests: "Мої заявки",
  notices: "Роботи в будинку",
  assigned: "Мої роботи",
};

export function mainKeyboard(technician: boolean) {
  const keyboard = new Keyboard().text(menu.home).text(menu.report).row()
    .text(menu.requests).text(menu.notices);
  if (technician) keyboard.row().text(menu.assigned);
  return keyboard.resized().persistent();
}

const kyiv = new Intl.DateTimeFormat("uk-UA", {
  timeZone: "Europe/Kyiv", dateStyle: "medium", timeStyle: "short",
});
export const kyivTime = (time: Date) => kyiv.format(time);
export const entranceLabel = (number: number) => `Під’їзд №${number}`;
export const requestNumber = (id: number) => `З-${id}`;

export function pageOf<T>(items: T[], rawPage: string | undefined, callback: string) {
  const pageSize = 5;
  const page = Math.min(Number(rawPage) || 0, Math.max(0, Math.ceil(items.length / pageSize) - 1));
  const offset = page * pageSize;
  const navigation = new InlineKeyboard();
  if (page > 0) navigation.text("‹ Назад", `${callback}:${page - 1}`);
  if (offset + pageSize < items.length) navigation.text("Далі ›", `${callback}:${page + 1}`);
  return { items: items.slice(offset, offset + pageSize), navigation };
}

export function inlineMarkup(...keyboards: InlineKeyboard[]) {
  const rows = keyboards.flatMap(keyboard => keyboard.inline_keyboard).filter(row => row.length);
  return rows.length ? { reply_markup: { inline_keyboard: rows } } : undefined;
}

export async function chooseBuilding(ctx: PrivateContext, callback: string, page?: string) {
  const buildings = pageOf(await listBuildings(), page, `${callback}:page`);
  const keyboard = new InlineKeyboard();
  for (const building of buildings.items) keyboard.text(building.address, `${callback}:${building.id}`).row();
  await ctx.reply(buildings.items.length ? "Виберіть будинок." : "У переліку немає будинків.",
    inlineMarkup(keyboard, buildings.navigation));
}

export async function chooseEntrance(ctx: PrivateContext, buildingId: number, callback: string, page?: string) {
  const assets = await buildingAssets(buildingId);
  const entrances = pageOf(assets.entrances, page, `${callback}:page`);
  const keyboard = new InlineKeyboard();
  for (const entrance of entrances.items) {
    keyboard.text(entranceLabel(entrance.number), `${callback}:${entrance.id}`).row();
  }
  keyboard.text("Без уточнення під’їзду", `${callback}:0`).row();
  await ctx.reply("Виберіть під’їзд.", inlineMarkup(keyboard, entrances.navigation));
}

export async function targetLabels(target: {
  buildingId: number | null; entranceId: number | null; system?: System | null; equipmentId?: number | null;
}) {
  const building = target.buildingId && (await listBuildings()).find(item => item.id === target.buildingId);
  const assets = building && (target.entranceId || target.equipmentId) ? await buildingAssets(building.id) : null;
  const entrance = assets?.entrances.find(item => item.id === target.entranceId);
  const equipment = assets?.equipment.find(item => item.id === target.equipmentId);
  return {
    address: building ? building.address : null,
    entrance: entrance ? entranceLabel(entrance.number) : null,
    system: target.system ? systemLabels[target.system] : null,
    equipment: equipment?.name ?? null,
  };
}

export function askForNote(ctx: PrivateContext, prompt: string) {
  return ctx.reply(prompt, { reply_markup: { force_reply: true, input_field_placeholder: "До 2000 символів" } });
}
