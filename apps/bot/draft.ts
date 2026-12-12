import { InlineKeyboard } from "grammy";
import { systemLabels, systems } from "../../shared/domain";
import {
  buildingAssets,
  createDraft,
  deleteDraft,
  getDraft,
  residentLocation,
  saveResidentLocation,
  submitDraft,
  updateDraft,
  WorkflowError,
} from "../../shared/workflow";
import {
  card,
  chooseBuilding,
  chooseEntrance,
  escapeHtml,
  menu,
  pageOf,
  requestNumber,
  targetLabels,
  telegramId,
  setInput,
  type PrivateChat,
  type PrivateContext,
} from "./ui";

type Draft = NonNullable<Awaited<ReturnType<typeof getDraft>>>;
function ready(d: Draft) {
  return !!(d.buildingId && d.system && d.description);
}
const names = {
  water: "Вода",
  electricity: "Електрика",
  lift: "Ліфт",
  sewage: "Каналізація",
  heating: "Опалення",
  ventilation: "Вентиляція",
};

async function review(ctx: PrivateContext, d: Draft) {
  const labels = await targetLabels(d);
  const prefix = "draft:" + d.id + ":";
  const buttons = new InlineKeyboard();
  if (ready(d)) buttons.text("Подати заявку", prefix + "submit").row();
  else buttons.text("Продовжити", prefix + "next").row();
  buttons.text("Будинок", prefix + "building");
  if (d.buildingId) buttons.text("Під’їзд", prefix + "entrance");
  buttons.row().text("Система", prefix + "system");
  if (d.buildingId && d.system) buttons.text("Обладнання", prefix + "equipment");
  buttons
    .row()
    .text(d.description ? "Редагувати опис" : "Додати опис", prefix + "describe")
    .row()
    .text("Видалити чернетку", prefix + "delete")
    .text("До меню", "menu");
  return card(
    ctx,
    [
      "<b>Чернетка заявки</b>",
      [labels.address, labels.entrance].filter(Boolean).join(" · "),
      [labels.system, labels.equipment].filter(Boolean).join(" · "),
      d.description && "\n" + escapeHtml(d.description),
      ready(d) && "\nПеревірте дані перед поданням.",
    ]
      .filter(Boolean)
      .join("\n"),
    buttons,
  );
}

async function step(ctx: PrivateContext, d: Draft, field?: string, page?: string): Promise<void> {
  const key = "draft:" + d.id + ":";
  const next =
    field ?? (!d.buildingId ? "building" : !d.system ? "system" : !d.description ? "describe" : "view");
  const back = new InlineKeyboard().text("До чернетки", key + "view");
  if (next === "building") return chooseBuilding(ctx, key + "building", page, key + "view");
  if (next === "entrance" && d.buildingId)
    return chooseEntrance(ctx, d.buildingId, key + "entrance", page, key + "building");
  if (next === "view") return review(ctx, d);
  const labels = await targetLabels(d);
  const where = [labels.address, labels.entrance].filter(Boolean).join(" · ");
  if (next === "system") {
    const keyboard = new InlineKeyboard();
    systems.forEach((s, i) => {
      if (i % 2 === 0 && i) keyboard.row();
      keyboard.text(names[s], key + "system:" + s);
    });
    return card(
      ctx,
      "<b>Що сталося?</b>\n" + where + "\n\nВиберіть систему, якої стосується проблема.",
      keyboard,
      new InlineKeyboard().text("Змінити адресу", key + "building").text("До чернетки", key + "view"),
    );
  }
  if (next === "equipment" && d.buildingId && d.system) {
    const { equipment, entrances } = await buildingAssets(d.buildingId);
    const choices = pageOf(
      equipment.filter(
        (a) =>
          a.system === d.system && (!d.entranceId || !a.entranceId || a.entranceId === d.entranceId),
      ),
      page,
      key + "equipment:page",
    );
    if (!choices.items.length) return d.description ? review(ctx, d) : step(ctx, d, "describe");
    const keyboard = new InlineKeyboard();
    for (const a of choices.items) {
      const entrance = entrances.find((e) => e.id === a.entranceId);
      const suffix = !d.entranceId && entrance ? " · під’їзд №" + entrance.number : "";
      keyboard.text(a.name + suffix, key + "equipment:" + a.id).row();
    }
    keyboard.text("Пропустити", key + "equipment:0");
    return card(
      ctx,
      "<b>" + labels.system + " · обладнання</b>\n" + where + "\n\nЯкщо знаєте, виберіть обладнання.",
      keyboard,
      choices.navigation,
      new InlineKeyboard().text("‹ Назад", key + "system"),
      back,
    );
  }
  if (next === "describe") {
    await setInput(ctx, { kind: "draft", id: d.id });
    const example =
      d.system === "lift"
        ? "Наприклад, «Ліфт стоїть на п’ятому поверсі, двері не відчиняються»."
        : "Вкажіть місце й опишіть, що саме не працює.";
    return card(
      ctx,
      [
        "<b>Опишіть проблему одним повідомленням</b>",
        where,
        labels.equipment ?? labels.system,
        "\n" + example,
        d.description && "\nПоточний опис\n" + escapeHtml(d.description),
      ]
        .filter(Boolean)
        .join("\n"),
      new InlineKeyboard()
        .text("‹ Назад", key + (labels.equipment ? "equipment" : "system"))
        .text("До чернетки", key + "view"),
    );
  }
  return review(ctx, d);
}

export async function beginReport(ctx: PrivateContext) {
  const tg = telegramId(ctx);
  const draft = await getDraft(tg);
  if (draft) return review(ctx, draft);
  return step(ctx, await createDraft(tg, (await residentLocation(tg)) ?? {}));
}

export async function saveDescription(ctx: PrivateContext, id: number, text: string) {
  return review(ctx, await updateDraft(telegramId(ctx), { description: text }, id));
}

export function draftHandlers(chat: PrivateChat) {
  chat.hears(menu.report, beginReport);
  chat.callbackQuery("report", beginReport);
  chat.callbackQuery(
    /^draft:(\d+):(next|view|building|entrance|system|equipment|describe|submit|delete|confirm)(?::(page))?(?::([\w]+))?$/,
    async (ctx) => {
      const tg = telegramId(ctx);
      const draft = await getDraft(tg, Number(ctx.match[1]));
      if (!draft)
        throw new WorkflowError(
          "NOT_FOUND",
          "Чернетка вже недоступна. Відкрийте «Мої заявки» або почніть нову.",
        );
      const [, , field, paging, value] = ctx.match;
      const key = "draft:" + draft.id + ":";
      if (paging) return step(ctx, draft, field, value);
      switch (field) {
        case "next":
          return step(ctx, draft);
        case "building":
          if (!value) return step(ctx, draft, field);
          return step(
            ctx,
            await updateDraft(
              tg,
              { buildingId: Number(value), entranceId: null, equipmentId: null },
              draft.id,
            ),
            "entrance",
          );
        case "entrance": {
          if (!value) return step(ctx, draft, field);
          const updated = await updateDraft(
            tg,
            { entranceId: Number(value) || null, equipmentId: null },
            draft.id,
          );
          if (!(await residentLocation(tg)))
            await saveResidentLocation(tg, {
              buildingId: updated.buildingId,
              entranceId: updated.entranceId,
            });
          return step(ctx, updated);
        }
        case "system":
          if (!value) return step(ctx, draft, field);
          return step(
            ctx,
            await updateDraft(tg, { system: value, equipmentId: null }, draft.id),
            "equipment",
          );
        case "equipment":
          if (!value) return step(ctx, draft, field);
          return step(ctx, await updateDraft(tg, { equipmentId: Number(value) || null }, draft.id));
        case "delete":
          return card(
            ctx,
            "<b>Видалити чернетку?</b>\nЗбережений опис і вибір обладнання буде втрачено.",
            new InlineKeyboard().text("Так, видалити", key + "confirm").text("Скасувати", key + "view"),
          );
        case "confirm":
          await deleteDraft(tg, draft.id);
          return card(
            ctx,
            "Чернетку видалено.",
            new InlineKeyboard().text("Нова заявка", "report").text("До меню", "menu"),
          );
        case "submit": {
          const request = await submitDraft(tg, draft.id);
          const number = requestNumber(request.id);
          return card(
            ctx,
            "<b>Заявку " +
              number +
              " подано</b>\n" +
              systemLabels[request.system] +
              "\n\nДиспетчер отримав звернення. Час виїзду з’явиться після призначення майстра.",
            new InlineKeyboard()
              .text("Переглянути " + number, "request:" + request.id)
              .text("Мої заявки", "requests:0"),
          );
        }
        default:
          return step(ctx, draft, field);
      }
    },
  );
}
