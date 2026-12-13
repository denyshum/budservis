import { InlineKeyboard } from "grammy";
import { systemLabels, systems } from "../../shared/domain";
import {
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

const examples = {
  lift: "Ліфт стоїть на п’ятому поверсі, двері не відчиняються",
  ventilation: "У ванній від учора немає тяги, у квартирі відчувається запах із кухні сусідів",
  heating: "Зранку холодні батареї у всьому під’їзді",
  electricity: "На сходах між другим і третім поверхами не вмикається світло",
  water: "Біля входу в підвал тече вода з труби",
  sewage: "З підвалу чути запах каналізації, біля дверей зібралася вода",
};

async function review(ctx: PrivateContext, d: Draft) {
  const labels = await targetLabels(d);
  const prefix = "draft:" + d.id + ":";
  const buttons = new InlineKeyboard();
  if (ready(d)) buttons.text("Подати заявку", prefix + "submit").row();
  else buttons.text("Продовжити", prefix + "next").row();
  buttons.text(d.contact ? "Змінити телефон" : "Додати телефон", prefix + "phone");
  if (d.contact) buttons.text("Прибрати телефон", prefix + "clear");
  buttons.row();
  buttons.text("Будинок", prefix + "building");
  if (d.buildingId) buttons.text("Під’їзд", prefix + "entrance");
  buttons.row().text("Категорія", prefix + "system");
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
      labels.system,
      d.description && "\n" + escapeHtml(d.description),
      contactInfo(ctx, d),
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
      "<b>Що сталося?</b>\n" + where + "\n\nВиберіть категорію, а далі опишіть проблему своїми словами.",
      keyboard,
      new InlineKeyboard().text("Змінити адресу", key + "building").text("До чернетки", key + "view"),
    );
  }
  if (next === "describe") {
    await setInput(ctx, { kind: "draft", id: d.id });
    const example = d.system
      ? "Наприклад, «" + examples[d.system] + "»."
      : "Вкажіть місце й опишіть, що саме не працює.";
    return card(
      ctx,
      [
        "<b>Опишіть проблему одним повідомленням</b>",
        where,
        labels.system,
        "\n" + example,
        d.description && "\nПоточний опис\n" + escapeHtml(d.description),
      ]
        .filter(Boolean)
        .join("\n"),
      new InlineKeyboard().text("‹ Назад", key + "system").text("До чернетки", key + "view"),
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

function contactInfo(ctx: PrivateContext, d: Draft) {
  const username = ctx.from.username ? " · @" + ctx.from.username : " · через бота";
  return (
    "\n<b>Для зв’язку</b>\n" +
    escapeHtml(ctx.from.first_name + username) +
    (d.contact ? "\n" + escapeHtml(d.contact) : "") +
    "\nДиспетчер і призначений майстер побачать ці дані й зможуть написати вам у Telegram. Телефон додавати необов’язково."
  );
}
export async function savePhone(ctx: PrivateContext, id: number, text: string) {
  let phone = text.replace(/[ ()-]/g, "");
  if (/^0\d{9}$/.test(phone)) phone = "+38" + phone;
  if (/^380\d{9}$/.test(phone)) phone = "+" + phone;
  if (!/^\+[1-9]\d{7,14}$/.test(phone) || (phone.startsWith("+380") && phone.length !== 13)) {
    await card(
      ctx,
      "Перевірте номер і спробуйте ще раз. Введіть 10 цифр, починаючи з 0, або міжнародний номер із «+».",
      new InlineKeyboard().text("‹ До чернетки", "draft:" + id + ":view"),
    );
    return false;
  }
  await review(ctx, await updateDraft(telegramId(ctx), { contact: phone }, id));
  return true;
}

export function draftHandlers(chat: PrivateChat) {
  chat.hears(menu.report, beginReport);
  chat.callbackQuery("report", beginReport);
  chat.callbackQuery(
    /^draft:(\d+):(next|view|building|entrance|system|describe|phone|clear|submit|delete|confirm)(?::(page))?(?::([\w]+))?$/,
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
            await updateDraft(tg, { buildingId: Number(value), entranceId: null }, draft.id),
            "entrance",
          );
        case "entrance": {
          if (!value) return step(ctx, draft, field);
          const updated = await updateDraft(tg, { entranceId: Number(value) || null }, draft.id);
          if (!(await residentLocation(tg)))
            await saveResidentLocation(tg, {
              buildingId: updated.buildingId,
              entranceId: updated.entranceId,
            });
          return step(ctx, updated);
        }
        case "system":
          if (!value) return step(ctx, draft, field);
          return step(ctx, await updateDraft(tg, { system: value }, draft.id));
        case "clear":
          return review(ctx, await updateDraft(tg, { contact: null }, draft.id));
        case "phone":
          await setInput(ctx, { kind: "phone", id: draft.id });
          return card(
            ctx,
            "<b>Ваш номер телефону</b>\nНадішліть його одним повідомленням у форматі 0XX XXX XX XX або +380 XX XXX XX XX.\n\nПеред поданням заявки ви зможете перевірити номер.",
            new InlineKeyboard().text("‹ Назад", key + "view"),
          );
        case "delete":
          return card(
            ctx,
            "<b>Видалити чернетку?</b>\nВведені дані буде втрачено.",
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
          const request = await submitDraft(tg, draft.id, {
            name: ctx.from.first_name,
            username: ctx.from.username ?? null,
          });
          const number = requestNumber(request.id);
          return card(
            ctx,
            "📨 <b>Заявку " +
              number +
              " подано</b>\n" +
              systemLabels[request.system] +
              "\n\nДякуємо! Диспетчер отримав ваше звернення. Час виїзду з’явиться в «Моїх заявках», щойно його погодять.",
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
