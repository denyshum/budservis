import { InlineKeyboard } from "grammy";
import { systemLabels, systems } from "../../shared/domain";
import { note } from "../../shared/validation";
import {
  buildingAssets, createDraft, deleteDraft, getDraft, residentLocation, submitDraft, updateDraft, WorkflowError,
} from "../../shared/workflow";
import {
  askForNote, chooseBuilding, chooseEntrance, inlineMarkup, menu, pageOf, requestNumber, targetLabels, telegramId,
  type PrivateChat, type PrivateContext,
} from "./ui";

type Draft = NonNullable<Awaited<ReturnType<typeof getDraft>>>;
const draftPrompt = /^Опишіть проблему для чернетки №(\d+)\.$/;

async function showDraft(ctx: PrivateContext, draft: Draft) {
  const labels = await targetLabels(draft);
  const callback = `draft:${draft.id}`;
  const keyboard = new InlineKeyboard().text("Змінити будинок", `${callback}:building`);
  if (draft.buildingId) keyboard.text("Змінити під’їзд", `${callback}:entrance`);
  keyboard.row().text("Змінити систему", `${callback}:system`);
  if (draft.buildingId && draft.system) keyboard.text("Обладнання", `${callback}:equipment`);
  keyboard.row().text(draft.description ? "Редагувати опис" : "Додати опис", `${callback}:describe`);
  keyboard.row();
  if (draft.buildingId && draft.system && draft.description) keyboard.text("Подати заявку", `${callback}:submit`);
  keyboard.text("Видалити чернетку", `${callback}:delete`);
  await ctx.reply([
    "Чернетка заявки",
    `Будинок · ${labels.address ?? "виберіть будинок"}`,
    `Під’їзд · ${labels.entrance ?? "не уточнено"}`,
    `Система · ${labels.system ?? "виберіть систему"}`,
    labels.equipment && `Обладнання · ${labels.equipment}`,
    draft.description ?? "Додайте опис проблеми.",
  ].filter(Boolean).join("\n"), { reply_markup: keyboard });
}

export function draftHandlers(chat: PrivateChat) {
  chat.hears(menu.report, async ctx => {
    const tg = telegramId(ctx);
    const existing = await getDraft(tg);
    await showDraft(ctx, existing ?? await createDraft(tg, (await residentLocation(tg)) ?? {}));
  });

  chat.callbackQuery(/^draft:(\d+):(view|building|entrance|system|equipment|describe|submit|delete|confirm)(?::(page))?(?::([\w]+))?$/, async ctx => {
    const tg = telegramId(ctx);
    const draft = await getDraft(tg, Number(ctx.match[1]));
    if (!draft) throw new WorkflowError("NOT_FOUND", "Чернетка вже недоступна. Відкрийте меню «Повідомити про проблему».");
    const [, , field, paging, value] = ctx.match;
    if (paging && (!value || !/^\d+$/.test(value))) throw new WorkflowError("INVALID_INPUT");
    const prefix = `draft:${draft.id}`;
    const callback = `${prefix}:${field}`;
    const update = async (input: unknown) => showDraft(ctx, await updateDraft(tg, input, draft.id));

    switch (field) {
      case "view":
        return showDraft(ctx, draft);
      case "building":
        return value && !paging
          ? update({ buildingId: Number(value), entranceId: null, equipmentId: null })
          : chooseBuilding(ctx, callback, value);
      case "entrance":
        if (!draft.buildingId) throw new WorkflowError("INVALID_INPUT", "Спочатку виберіть будинок.");
        return value && !paging
          ? update({ entranceId: value === "0" ? null : Number(value), equipmentId: null })
          : chooseEntrance(ctx, draft.buildingId, callback, value);
      case "system": {
        if (value) return update({ system: value, equipmentId: null });
        const keyboard = new InlineKeyboard();
        for (const system of systems) keyboard.text(systemLabels[system], `${callback}:${system}`).row();
        return ctx.reply("Виберіть систему.", inlineMarkup(keyboard));
      }
      case "equipment": {
        if (!draft.buildingId || !draft.system) throw new WorkflowError("INVALID_INPUT", "Спочатку виберіть будинок і систему.");
        if (value && !paging) return update({ equipmentId: value === "0" ? null : Number(value) });
        const { equipment } = await buildingAssets(draft.buildingId);
        const choices = pageOf(equipment.filter(asset => asset.system === draft.system &&
          (!draft.entranceId || !asset.entranceId || asset.entranceId === draft.entranceId)), value, `${callback}:page`);
        const keyboard = new InlineKeyboard();
        for (const asset of choices.items) keyboard.text(asset.name, `${callback}:${asset.id}`).row();
        keyboard.text("Без уточнення обладнання", `${callback}:0`).row();
        return ctx.reply("Виберіть обладнання.", inlineMarkup(keyboard, choices.navigation));
      }
      case "describe":
        return askForNote(ctx, `Опишіть проблему для чернетки №${draft.id}.`);
      case "submit": {
        const request = await submitDraft(tg, draft.id);
        return ctx.reply(`Заявку ${requestNumber(request.id)} подано. Статус можна переглянути в розділі «Мої заявки».`);
      }
      case "delete":
        return ctx.reply("Видалити чернетку?", { reply_markup: new InlineKeyboard()
          .text("Так, видалити", `${prefix}:confirm`).text("Скасувати", `${prefix}:view`) });
      case "confirm":
        await deleteDraft(tg, draft.id);
        return ctx.reply("Чернетку видалено.");
    }
  });
}

export function draftReplyHandler(chat: PrivateChat) {
  chat.on("message:text", async (ctx, next) => {
    const prompt = ctx.message.reply_to_message;
    const match = prompt?.from?.id === ctx.me.id && prompt.text?.match(draftPrompt);
    if (!match) return next();
    const description = note.safeParse(ctx.message.text);
    if (!description.success) {
      return askForNote(ctx, prompt.text!);
    }
    await showDraft(ctx, await updateDraft(telegramId(ctx), { description: description.data }, Number(match[1])));
  });
}
