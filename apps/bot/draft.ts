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

type Step = NonNullable<Draft["step"]>;
const keyFor = (id: number) => "draft:" + id + ":";
const heading = (n: number, label: string) => "Крок " + n + " з 5 · " + label + "\n\n";
function channels(ctx: PrivateContext, phone?: string | null) {
  const telegram = ctx.from.username ? "у Telegram за @" + escapeHtml(ctx.from.username) : null;
  if (!phone) return telegram ? telegram + " або через бота" : "через бота";
  return (telegram ? telegram + ", " : "") + "через бота або телефоном";
}

function resume(d: Draft): Step {
  if (!d.buildingId || d.step === "address" || (!d.step && !d.system)) return "address";
  if (!d.system || d.step === "system") return "system";
  if (!d.description || d.step === "describe") return "describe";
  return d.step ?? (d.contact ? "review" : "contact");
}

async function reportStep(ctx: PrivateContext, d: Draft) {
  const key = keyFor(d.id);
  const step = resume(d);
  if (step === "address" && !d.buildingId)
    return chooseBuilding(ctx, key + "building", undefined, "menu");
  const labels = await targetLabels(d);
  const where = "📍 " + labels.address + "\n" + (labels.entrance ?? "Увесь будинок");
  const back = (field: string) =>
    new InlineKeyboard().text("‹ Назад", key + field).text("До меню", "menu");
  switch (step) {
    case "address":
      return card(
        ctx,
        heading(1, "Адреса") + "<b>Це ваш будинок?</b>\n\n" + where,
        new InlineKeyboard()
          .text("Так, усе правильно", key + "yes")
          .row()
          .text("Змінити під’їзд", key + "entrance")
          .row()
          .text("Інший будинок", key + "building")
          .row()
          .text("До меню", "menu"),
      );
    case "system": {
      const keyboard = new InlineKeyboard();
      systems.forEach((s, i) => {
        if (i && i % 2 === 0) keyboard.row();
        keyboard.text(names[s], key + "system:" + s);
      });
      return card(
        ctx,
        heading(2, "Категорія") + "<b>Чого стосується проблема?</b>\n\n" + where,
        keyboard,
        back("address"),
      );
    }
    case "describe":
      await setInput(ctx, { kind: "draft", id: d.id });
      return card(
        ctx,
        [
          heading(3, labels.system!) + "<b>Опишіть проблему одним повідомленням</b>",
          "Напишіть, де саме й що сталося.",
          "\nНаприклад, «" + examples[d.system!] + "».",
          d.description && "\nВаш опис\n" + escapeHtml(d.description),
        ]
          .filter(Boolean)
          .join("\n"),
        ...(d.description ? [new InlineKeyboard().text("Залишити цей опис", key + "keep")] : []),
        back("system"),
      );
    case "contact":
      return card(
        ctx,
        heading(4, "Зв’язок") +
          "<b>Бажаєте додати номер телефону?</b>\n\nЯкщо знадобляться уточнення, диспетчер зв’яжеться з вами " +
          channels(ctx) +
          ".",
        new InlineKeyboard()
          .text("Так, додати номер", key + "phone")
          .row()
          .text("Ні, без телефону", key + "clear"),
        back("describe"),
      );
    case "phone":
      await setInput(ctx, { kind: "phone", id: d.id });
      return card(
        ctx,
        heading(4, "Зв’язок") +
          "<b>Введіть свій номер телефону</b>\n\nНадішліть його одним повідомленням у форматі 0XX XXX XX XX або +380 XX XXX XX XX.",
        new InlineKeyboard().text("Продовжити без телефону", key + "clear"),
        back("contact"),
      );
    case "review":
      return card(
        ctx,
        [
          heading(5, "Перевірка") + "<b>Усе правильно?</b>",
          "\n" + where,
          "\n<b>" + labels.system + "</b>",
          escapeHtml(d.description!),
          "\n<b>Для зв’язку</b>",
          escapeHtml(ctx.from.first_name) + (d.contact ? " · " + escapeHtml(d.contact) : ""),
          "Диспетчер зв’яжеться з вами " +
            channels(ctx, d.contact) +
            ". Дані побачать диспетчер і призначений майстер.",
        ].join("\n"),
        new InlineKeyboard()
          .text("Подати заявку", key + "submit:" + d.updatedAt.getTime())
          .row()
          .text("Змінити дані", key + "edit")
          .row()
          .text("Видалити чернетку", key + "delete")
          .text("До меню", "menu"),
      );
  }
}

async function advance(ctx: PrivateContext, d: Draft, step: Step, patch: Partial<Draft> = {}) {
  return reportStep(ctx, await updateDraft(telegramId(ctx), { ...patch, step }, d.id));
}

// A draft created before the resident saved a home must also pick up the new address.
async function openDraft(ctx: PrivateContext, d: Draft) {
  if (!d.system && !d.description && (!d.buildingId || d.step !== "system")) {
    const home = await residentLocation(telegramId(ctx));
    if (home) return advance(ctx, d, "address", home);
  }
  return reportStep(ctx, d);
}

export async function beginReport(ctx: PrivateContext) {
  const tg = telegramId(ctx);
  return openDraft(ctx, (await getDraft(tg)) ?? (await createDraft(tg)));
}

export async function saveDescription(ctx: PrivateContext, id: number, text: string) {
  const d = await getDraft(telegramId(ctx), id);
  if (!d) throw new WorkflowError("NOT_FOUND");
  return advance(ctx, d, d.contact || d.step === "review" ? "review" : "contact", { description: text });
}

export async function savePhone(ctx: PrivateContext, id: number, text: string) {
  let phone = text.replace(/[ ()-]/g, "");
  if (/^0\d{9}$/.test(phone)) phone = "+38" + phone;
  if (/^380\d{9}$/.test(phone)) phone = "+" + phone;
  if (!/^\+[1-9]\d{7,14}$/.test(phone) || (phone.startsWith("+380") && phone.length !== 13)) {
    await card(
      ctx,
      "Перевірте номер і спробуйте ще раз. Введіть 10 цифр, починаючи з 0, або міжнародний номер із «+».",
      new InlineKeyboard()
        .text("Продовжити без телефону", keyFor(id) + "clear")
        .row()
        .text("‹ Назад", keyFor(id) + "contact"),
    );
    return false;
  }
  await reportStep(ctx, await updateDraft(telegramId(ctx), { contact: phone, step: "review" }, id));
  return true;
}

export function draftHandlers(chat: PrivateChat) {
  chat.hears(menu.report, beginReport);
  chat.callbackQuery("report", beginReport);
  chat.callbackQuery(/^draft:(\d+):(\w+)(?::([\w:]+))?$/, async (ctx) => {
    const tg = telegramId(ctx);
    const [, rawId, action, arg] = ctx.match;
    const d = await getDraft(tg, Number(rawId));
    if (!d)
      throw new WorkflowError(
        "NOT_FOUND",
        "Чернетка вже недоступна. Відкрийте «Мої заявки» або почніть нову.",
      );
    const key = keyFor(d.id);
    const updatedAt = d.updatedAt.getTime();
    const editing = resume(d) === "review";
    const back = editing ? "edit" : "address";
    switch (action) {
      case "next":
        return openDraft(ctx, d);
      case "view":
        return reportStep(ctx, d);
      case "edit":
        if (!editing) return reportStep(ctx, d);
        const editButtons = new InlineKeyboard()
          .text("Будинок", key + "building")
          .text("Під’їзд", key + "entrance")
          .row()
          .text("Категорія", key + "system")
          .text("Редагувати опис", key + "describe")
          .row()
          .text(d.contact ? "Змінити телефон" : "Додати телефон", key + "phone");
        if (d.contact) editButtons.text("Прибрати телефон", key + "clear");
        return card(
          ctx,
          "<b>Що хочете змінити?</b>",
          editButtons.row().text("‹ До перевірки", key + "view"),
        );
      case "building": {
        if (!arg || arg.startsWith("page:"))
          return chooseBuilding(
            ctx,
            key + "building",
            arg?.split(":")[1],
            d.buildingId ? key + back : "menu",
          );
        return chooseEntrance(ctx, Number(arg), key + "place:" + arg, undefined, key + "building");
      }
      case "entrance":
        if (!d.buildingId) return openDraft(ctx, d);
        return chooseEntrance(ctx, d.buildingId, key + "local", undefined, key + back);
      case "place":
      case "local": {
        if (!arg) return reportStep(ctx, d);
        const parts = arg.split(":");
        const buildingId = action === "place" ? Number(parts.shift()) : d.buildingId;
        if (!buildingId) return openDraft(ctx, d);
        if (parts[0] === "page")
          return chooseEntrance(
            ctx,
            buildingId,
            action === "place" ? key + "place:" + buildingId : key + "local",
            parts[1],
            action === "place" ? key + "building" : key + back,
          );
        const location = { buildingId, entranceId: Number(parts[0]) || null };
        const updated = await updateDraft(
          tg,
          { ...location, step: editing ? "review" : "system" },
          d.id,
        );
        if (!(await residentLocation(tg))) await saveResidentLocation(tg, location);
        return reportStep(ctx, updated);
      }
      case "yes":
        if (resume(d) !== "address" || !d.buildingId) return openDraft(ctx, d);
        return advance(ctx, d, "system");
      case "system":
        if (arg)
          return advance(ctx, d, editing ? "review" : "describe", { system: arg as Draft["system"] });
        if (editing) return reportStep(ctx, { ...d, step: "system" });
        return advance(ctx, d, "system");
      case "keep":
        if (!d.description) return reportStep(ctx, d);
        return advance(ctx, d, editing || d.contact ? "review" : "contact");
      case "clear":
        return advance(ctx, d, "review", { contact: null });
      case "address":
      case "contact":
      case "phone":
      case "describe":
        if (editing) return reportStep(ctx, { ...d, step: action });
        return advance(ctx, d, action);
      case "delete":
        return card(
          ctx,
          "<b>Видалити чернетку?</b>\nВведені дані буде втрачено.",
          new InlineKeyboard().text("Так, видалити", key + "confirm:" + updatedAt).text("Скасувати", key + "view"),
        );
      case "confirm":
        if (Number(arg) !== updatedAt) return reportStep(ctx, d);
        await deleteDraft(tg, d.id, updatedAt);
        return card(
          ctx,
          "Чернетку видалено.",
          new InlineKeyboard().text("Нова заявка", "report").text("До меню", "menu"),
        );
      case "submit": {
        if (!editing || Number(arg) !== updatedAt) return reportStep(ctx, d);
        const request = await submitDraft(tg, d.id, {
          name: ctx.from.first_name,
          username: ctx.from.username ?? null,
        }, updatedAt);
        const number = requestNumber(request.id);
        return card(
          ctx,
          "📨 <b>Заявку " +
            number +
            " подано</b>\n" +
            systemLabels[request.system] +
            "\n\nДякуємо! Якщо знадобляться уточнення, диспетчер зв’яжеться з вами " +
            channels(ctx, request.contact) +
            ".\n\nЧас виїзду з’явиться в «Моїх заявках», щойно його погодять.",
          new InlineKeyboard().text("Переглянути " + number, "request:" + request.id),
        );
      }
      default:
        return reportStep(ctx, d);
    }
  });
}
