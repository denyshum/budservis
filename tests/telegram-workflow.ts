import assert from "node:assert/strict";
import type { ForceReply, InlineKeyboardMarkup, Message, ReplyKeyboardMarkup, Update } from "grammy/types";
import { createBot } from "../apps/bot/bot";

type Api = (path: string, body?: unknown, expected?: number, method?: string) => Promise<any>;
type Markup = ForceReply | InlineKeyboardMarkup | ReplyKeyboardMarkup;
type Reply = { message: Message.TextMessage & { reply_to_message: undefined }; markup?: Markup };

function telegram() {
  const me = {
    id: 1, username: "test_bot", first_name: "Будсервіс", is_bot: true,
    can_join_groups: false, can_read_all_group_messages: false, supports_inline_queries: false,
    can_connect_to_business: false, has_main_web_app: false, supports_guest_queries: false,
    needs_inline_query_location: false, has_topics_enabled: false, allows_users_to_create_topics: false,
    has_topic_sidebar: false, can_manage_bots: false, supports_join_request_queries: false,
  } as const;
  let sequence = 0;
  let bot: ReturnType<typeof createBot>;
  let responses: Reply[];

  function restart() {
    bot = createBot("1:offline");
    bot.botInfo = me;
    bot.api.config.use(async (_prev, method, payload) => {
      if (method === "answerCallbackQuery") return { ok: true, result: true as never };
      assert.equal(method, "sendMessage");
      assert.ok("chat_id" in payload && typeof payload.chat_id === "number" && "text" in payload);
      const message: Reply["message"] = {
        message_id: ++sequence, date: 1, from: me, text: String(payload.text),
        chat: { id: payload.chat_id, type: "private", first_name: "Тест" },
        reply_to_message: undefined,
      };
      const markup = "reply_markup" in payload ? payload.reply_markup as Markup : undefined;
      responses.push({ message, markup });
      return { ok: true, result: message as never };
    });
  }

  function person(id: number) {
    const from = { id, is_bot: false, first_name: "Тест" };
    const chat = { id, type: "private", first_name: "Тест" } as const;
    let last: Reply;
    async function send(update: Update) {
      responses = [];
      await bot.handleUpdate(update);
      assert.equal(responses.length, 1);
      last = responses[0]!;
      return last.message.text;
    }
    return {
      async say(text: string, prompt?: Reply) {
        const message_id = ++sequence;
        const entities = text.startsWith("/") ? [
          { type: "bot_command" as const, offset: 0, length: text.split(" ")[0]!.length },
        ] : undefined;
        return send({ update_id: sequence, message: {
          message_id, chat, from, text, date: 1, entities, reply_to_message: prompt?.message,
        } });
      },
      async callback(data: string) {
        return send({ update_id: ++sequence, callback_query: {
          id: String(sequence), from, chat_instance: String(id), message: last.message, data,
        } });
      },
      async press(label: string) {
        const markup = last.markup;
        assert.ok(markup && "inline_keyboard" in markup, last.message.text);
        const button = markup.inline_keyboard.flat().find(button => button.text === label);
        assert.ok(button && "callback_data" in button, label);
        return this.callback(button.callback_data);
      },
      get last() { return last; },
    };
  }

  restart();
  return { person, restart };
}

export async function testTelegramWorkflows(dispatch: Api, master: Api) {
  const bot = telegram();
  const alice = bot.person(920000001), bob = bot.person(920000002), tech = bot.person(920000003);
  for (const resident of [alice, bob]) {
    await resident.say("/start");
    const markup = resident.last.markup;
    assert.ok(markup && "keyboard" in markup);
    assert.deepEqual(markup.keyboard.flat().map(button => typeof button === "string" ? button : button.text), [
      "Мій будинок", "Повідомити про проблему", "Мої заявки", "Роботи в будинку",
    ]);
    await resident.say("Мій будинок");
    await resident.press("вул. Тихого Саду, 12");
    assert.match(await resident.press("Під’їзд №2"), /Тихого Саду.*\nПід’їзд №2/);
  }

  await alice.say("Повідомити про проблему");
  await alice.press("Видалити чернетку");
  assert.match(await alice.press("Скасувати"), /Чернетка заявки/);
  await alice.press("Видалити чернетку");
  const confirm = alice.last.markup as InlineKeyboardMarkup;
  const [deleteButton] = confirm.inline_keyboard.flat();
  assert.ok(deleteButton && "callback_data" in deleteButton);
  assert.match(await alice.press("Так, видалити"), /Чернетку видалено/);
  await alice.say("Повідомити про проблему");
  assert.match(await alice.callback(deleteButton.callback_data), /Чернетка вже недоступна/);

  const requests = [];
  for (const [resident, description] of [[alice, "Ліфт зупинився"], [bob, "Ліфт не реагує"]] as const) {
    assert.match(await resident.say("Повідомити про проблему"), /Тихого Саду.*\n.*Під’їзд №2/);
    await resident.press("Змінити систему");
    await resident.press("Ліфт");
    await resident.press("Обладнання");
    await resident.press("Пасажирський ліфт");
    await resident.press("Додати опис");
    const prompt = resident.last;
    assert.ok(prompt.markup && "force_reply" in prompt.markup);
    bot.restart();
    assert.match(await resident.say(description, prompt), new RegExp(description));
    bot.restart();
    assert.match(await resident.say("Повідомити про проблему"), new RegExp(description));
    if (resident === alice) {
      await resident.press("Редагувати опис");
      assert.match(await resident.say("Ліфт зупинився між поверхами", resident.last), /між поверхами/);
    }
    const submitted = await resident.press("Подати заявку");
    const id = Number(submitted.match(/З-(\d+) подано/)?.[1]);
    assert.ok(id);
    requests.push(id);
  }
  const [first, second] = requests as [number, number];
  assert.equal(await alice.say("Мої заявки"), `З-${first} · Подано`);
  assert.equal(await bob.say("Мої заявки"), `З-${second} · Подано`);
  assert.match(await alice.callback(`request:${second}`), /Запис не знайдено/);
  for (const id of requests) {
    const request = await dispatch(`requests/${id}`);
    assert.equal(request.entranceId, 2);
    assert.equal(request.equipmentId, 2);
  }

  const future = (hours: number) => new Date(Date.now() + hours * 3600000).toISOString();
  const kyiv = new Intl.DateTimeFormat("uk-UA", { timeZone: "Europe/Kyiv", dateStyle: "medium", timeStyle: "short" });
  const scheduledAt = future(24);
  const title = "Діагностика ліфта · внутрішня назва";
  const publicTitle = "Технічне обслуговування ліфта";
  const work = await dispatch("works", {
    buildingId: 1, equipmentId: 2, system: "lift", technicianId: 2, title, scheduledAt, requestIds: [first],
  }, 201);
  const path = `works/${work.id}`;
  assert.deepEqual((await dispatch(`${path}/requests`, { requestIds: [second] })).requestIds, [first, second]);
  const outage = { from: scheduledAt, to: future(26) };
  await dispatch(path, { publicTitle, outage }, 200, "PATCH");
  const published = (await dispatch("public/works?buildingId=1")).items.find((item: { id: number }) => item.id === work.id);
  assert.deepEqual(published.outage, outage);
  const notice = await alice.say("Роботи в будинку");
  assert.ok(notice.includes(published.title) && !notice.includes(title));
  assert.ok(notice.includes(`Перебій · ${kyiv.format(new Date(outage.from))} — ${kyiv.format(new Date(outage.to))}`));
  assert.ok((await alice.say("Мої заявки")).includes(kyiv.format(new Date(scheduledAt))));
  assert.match(await alice.press(`З-${first}`), /між поверхами/);

  assert.match(await tech.say("/works"), /Отримайте код/);
  const { code } = await master("auth/telegram-code", {}, 201);
  assert.match(await tech.say("/link " + code), /Профіль прив’язано/);
  assert.match(await tech.say("Мої роботи"), new RegExp(title));
  assert.match(await tech.callback("work:2"), /Недостатньо прав/);
  await tech.say("/works");
  await tech.press(`№${work.id}`);
  await dispatch(path, { technicianId: 3 }, 200, "PATCH");
  assert.match(await tech.press("Почати роботу"), /Недостатньо прав/);
  assert.equal((await dispatch(path)).status, "scheduled");
  await dispatch(path, { technicianId: 2 }, 200, "PATCH");
  await tech.say("/works");
  await tech.press(`№${work.id}`);
  assert.match(await tech.press("Почати роботу"), /У роботі/);
  await tech.press("Потрібен повторний виїзд");
  assert.match(await tech.say("Потрібна деталь", tech.last), /Потрібна деталь/);
  for (const resident of [alice, bob]) {
    const waiting = await resident.say("Мої заявки");
    assert.match(waiting, /Потрібен повторний виїзд\nНовий час виїзду уточнюється/);
    assert.ok(!waiting.includes(kyiv.format(new Date(scheduledAt))));
  }
  const newTime = future(48);
  await dispatch(`${path}/actions`, { type: "revisit", scheduledAt: newTime });
  assert.ok((await bob.say("Мої заявки")).includes(kyiv.format(new Date(newTime))));
  await tech.say("Мої роботи");
  await tech.press(`№${work.id}`);
  await tech.press("Почати роботу");
  await tech.press("Передати на перевірку");
  const result = "Замінено датчик дверей";
  assert.match(await tech.say(result, tech.last), /На перевірці/);
  assert.equal((await dispatch(path)).result, result);
  await dispatch(`${path}/actions`, { type: "complete" });
  assert.match(await alice.say("Мої заявки"), new RegExp(`З-${first} · Завершено`));
  assert.match(await bob.say("Мої заявки"), new RegExp(`З-${second} · Завершено`));
  console.log("OK · grammY, відновлення чернетки, двоє мешканців, перепризначення, повторний виїзд і завершення через HTTP.");
}
