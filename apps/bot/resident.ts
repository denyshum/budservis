import { InlineKeyboard } from "grammy";
import { statusLabels, systemLabels } from "../../shared/domain";
import { listPublicWorks } from "../../shared/public-works";
import { residentLocation, residentRequest, residentRequests, saveResidentLocation } from "../../shared/workflow";
import { draftHandlers } from "./draft";
import {
  chooseBuilding, chooseEntrance, entranceLabel, inlineMarkup, kyivTime, menu, pageOf, requestNumber,
  targetLabels, telegramId,
  type PrivateChat, type PrivateContext,
} from "./ui";

async function showHome(ctx: PrivateContext) {
  const location = await residentLocation(telegramId(ctx));
  if (!location) return chooseBuilding(ctx, "home:building");
  const { address, entrance } = await targetLabels(location);
  await ctx.reply([address, entrance ?? "Під’їзд не уточнено"].join("\n"), {
    reply_markup: new InlineKeyboard().text("Змінити будинок або під’їзд", "home:building:page:0"),
  });
}

type Request = Awaited<ReturnType<typeof residentRequest>>;
function requestStatus(request: Request) {
  const { status, scheduledAt } = request;
  const label = status === "submitted" ? "Подано" : statusLabels[status];
  if (status === "revisit_requested") return `${label}\nНовий час виїзду уточнюється.`;
  return scheduledAt ? `${label}\nВиїзд · ${kyivTime(scheduledAt)}` : label;
}

async function showRequests(ctx: PrivateContext, page?: string) {
  const requests = pageOf(await residentRequests(telegramId(ctx)), page, "requests");
  if (!requests.items.length) return ctx.reply("У вас ще немає поданих заявок.");
  const keyboard = new InlineKeyboard();
  for (const request of requests.items) keyboard.text(requestNumber(request.id), `request:${request.id}`);
  const text = requests.items.map(request => `${requestNumber(request.id)} · ${requestStatus(request)}`).join("\n\n");
  return ctx.reply(text, inlineMarkup(keyboard, requests.navigation));
}

async function showNotices(ctx: PrivateContext, page?: string) {
  const location = await residentLocation(telegramId(ctx));
  if (!location) return chooseBuilding(ctx, "home:building");
  const { address } = await targetLabels(location);
  const notices = pageOf(await listPublicWorks(location.buildingId), page, "notices");
  if (!notices.items.length) return ctx.reply(`${address}\nОприлюднених робіт і перебоїв немає.`);
  const text = notices.items.map(work => [
    work.title,
    `${systemLabels[work.system]} · ${work.entrance === null ? "Увесь будинок" : entranceLabel(work.entrance)}`,
    statusLabels[work.status],
    work.status === "revisit_requested" ? "Новий час виїзду уточнюється." : `Виїзд · ${kyivTime(work.scheduledAt)}`,
    work.status !== "completed" && work.outage &&
      `Перебій · ${kyivTime(work.outage.from)} — ${kyivTime(work.outage.to)}`,
  ].filter(Boolean).join("\n")).join("\n\n");
  return ctx.reply(`${address}\n\n${text}`, inlineMarkup(notices.navigation));
}

export function residentHandlers(chat: PrivateChat) {
  chat.hears(menu.home, showHome);
  chat.callbackQuery(/^home:building:page:(\d+)$/, ctx => chooseBuilding(ctx, "home:building", ctx.match[1]));
  chat.callbackQuery(/^home:building:(\d+)$/, ctx => {
    const buildingId = Number(ctx.match[1]);
    return chooseEntrance(ctx, buildingId, `home:entrance:${buildingId}`);
  });
  chat.callbackQuery(/^home:entrance:(\d+):page:(\d+)$/, ctx => {
    const buildingId = Number(ctx.match[1]);
    return chooseEntrance(ctx, buildingId, `home:entrance:${buildingId}`, ctx.match[2]);
  });
  chat.callbackQuery(/^home:entrance:(\d+):(\d+)$/, async ctx => {
    await saveResidentLocation(telegramId(ctx), {
      buildingId: Number(ctx.match[1]), entranceId: Number(ctx.match[2]) || null,
    });
    await showHome(ctx);
  });
  chat.hears(menu.requests, ctx => showRequests(ctx));
  chat.callbackQuery(/^requests:(\d+)$/, ctx => showRequests(ctx, ctx.match[1]));
  chat.callbackQuery(/^request:(\d+)$/, async ctx => {
    const request = await residentRequest(telegramId(ctx), Number(ctx.match[1]));
    const { address, entrance, system, equipment } = await targetLabels(request);
    await ctx.reply([
      `Заявка ${requestNumber(request.id)}`, requestStatus(request),
      [address, entrance].filter(Boolean).join(" · "), system, equipment, request.description,
    ].filter(Boolean).join("\n"), { reply_markup: new InlineKeyboard().text("До моїх заявок", "requests:0") });
  });
  chat.hears(menu.notices, ctx => showNotices(ctx));
  chat.callbackQuery(/^notices:(\d+)$/, ctx => showNotices(ctx, ctx.match[1]));
  draftHandlers(chat);
}
