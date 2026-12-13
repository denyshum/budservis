import { deliverNext } from "../apps/bot/delivery";
import assert from "node:assert/strict";
import type {
  ForceReply,
  InlineKeyboardMarkup,
  Message,
  ReplyKeyboardMarkup,
  Update,
} from "grammy/types";
import { createBot } from "../apps/bot/bot";

type Api = (path: string, body?: unknown, expected?: number, method?: string) => Promise<any>;
type Markup = ForceReply | InlineKeyboardMarkup | ReplyKeyboardMarkup;
type Reply = { message: Message.TextMessage & { reply_to_message: undefined }; markup?: Markup };

function telegram() {
  const me = {
    id: 1,
    username: "test_bot",
    first_name: "Будсервіс",
    is_bot: true,
    can_join_groups: false,
    can_read_all_group_messages: false,
    supports_inline_queries: false,
    can_connect_to_business: false,
    has_main_web_app: false,
    supports_guest_queries: false,
    needs_inline_query_location: false,
    has_topics_enabled: false,
    allows_users_to_create_topics: false,
    has_topic_sidebar: false,
    can_manage_bots: false,
    supports_join_request_queries: false,
  } as const;
  let sequence = 0;
  let bot: ReturnType<typeof createBot>;
  let responses: Reply[];

  function restart() {
    bot = createBot("1:offline");
    bot.botInfo = me;
    bot.api.config.use(async (_prev, method, payload) => {
      if (method === "answerCallbackQuery") return { ok: true, result: true as never };
      assert.ok(method === "sendMessage" || method === "editMessageText");
      assert.ok("chat_id" in payload && typeof payload.chat_id === "number" && "text" in payload);
      const message: Reply["message"] = {
        message_id: ++sequence,
        date: 1,
        from: me,
        text: String(payload.text),
        chat: { id: payload.chat_id, type: "private", first_name: "Тест" },
        reply_to_message: undefined,
      };
      const markup = "reply_markup" in payload ? (payload.reply_markup as Markup) : undefined;
      responses.push({ message, markup });
      return { ok: true, result: message as never };
    });
  }

  function person(id: number, username?: string) {
    const from = { id, username, is_bot: false, first_name: "Тест" };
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
        const entities = text.startsWith("/")
          ? [{ type: "bot_command" as const, offset: 0, length: text.split(" ")[0]!.length }]
          : undefined;
        return send({
          update_id: sequence,
          message: {
            message_id,
            chat,
            from,
            text,
            date: 1,
            entities,
            reply_to_message: prompt?.message,
          },
        });
      },
      async callback(data: string) {
        return send({
          update_id: ++sequence,
          callback_query: {
            id: String(sequence),
            from,
            chat_instance: String(id),
            message: last.message,
            data,
          },
        });
      },
      async press(label: string) {
        const markup = last.markup;
        assert.ok(markup && "inline_keyboard" in markup, last.message.text);
        const button = markup.inline_keyboard
          .flat()
          .find((button) => button.text === label || button.text.startsWith(label + " · "));
        assert.ok(button && "callback_data" in button, label);
        return this.callback(button.callback_data);
      },
      get last() {
        return last;
      },
    };
  }

  restart();
  async function flush() {
    responses = [];
    for (let i = 0; i < 50; i++)
      if (!(await deliverNext(bot.api))) return responses.map((r) => r.message);
    throw Error("Черга не спорожніла");
  }
  return { person, restart, flush };
}

export async function testTelegramWorkflows(dispatch: Api, master: Api) {
  const bot = telegram();
  const alice = bot.person(920000001, "test_alice"),
    bob = bot.person(920000002),
    tech = bot.person(920000003);
  for (const resident of [alice, bob]) {
    await resident.say("/start");
    const markup = resident.last.markup;
    assert.ok(markup && "keyboard" in markup);
    assert.deepEqual(
      markup.keyboard.flat().map((button) => (typeof button === "string" ? button : button.text)),
      ["Повідомити про проблему", "Мої заявки", "Роботи в будинку", "Мій будинок", "Сповіщення"],
    );
    await resident.say("Мій будинок");
    assert.match(await resident.say("невідома адреса"), /Адресу не знайдено/);
    await resident.say("Тихого 12");
    await resident.press("вул. Тихого Саду, 12");
    assert.match(await resident.press("Під’їзд №2"), /Тихого Саду.*\nПід’їзд №2/);
  }

  const newcomer = bot.person(920000009);
  assert.match(await newcomer.say("/start report"), /Оберіть будинок/);
  await newcomer.say("Мій будинок");
  await newcomer.press("вул. Тихого Саду, 12");
  await newcomer.press("Під’їзд №1");
  bot.restart();
  const confirmation = await newcomer.say("Повідомити про проблему");
  assert.match(confirmation, /Це ваш будинок[\s\S]*Під’їзд №1/);
  await newcomer.press("Інший будинок");
  await newcomer.press("пров. Сонячних Дахів, 7");
  assert.match(await newcomer.press("Увесь будинок"), /Крок 2 з 5[\s\S]*Сонячних Дахів/);
  assert.match(await newcomer.say("Мій будинок"), /Тихого Саду[\s\S]*Під’їзд №1/);
  await newcomer.say("Мої заявки");
  await newcomer.press("Видалити чернетку");
  await newcomer.press("Так, видалити");

  await alice.say("Повідомити про проблему");
  await alice.say("Мої заявки");
  await alice.press("Видалити чернетку");
  assert.match(await alice.press("Скасувати"), /Це ваш будинок/);
  await alice.say("Мої заявки");
  await alice.press("Видалити чернетку");
  const confirm = alice.last.markup as InlineKeyboardMarkup;
  const [deleteButton] = confirm.inline_keyboard.flat();
  assert.ok(deleteButton && "callback_data" in deleteButton);
  await alice.press("Скасувати");
  await alice.press("Так, усе правильно");
  assert.match(await alice.callback(deleteButton.callback_data), /Крок 2 з 5/);
  await alice.say("Мої заявки");
  await alice.press("Видалити чернетку");
  assert.match(await alice.press("Так, видалити"), /Чернетку видалено/);
  await alice.say("Повідомити про проблему");
  assert.match(await alice.callback(deleteButton.callback_data), /Чернетка вже недоступна/);

  const requests = [];
  for (const [resident, description] of [
    [alice, "Ліфт зупинився"],
    [bob, "Ліфт не реагує"],
  ] as const) {
    const home = await resident.say("Повідомити про проблему");
    assert.match(home, /Крок 1 з 5[\s\S]*Це ваш будинок[\s\S]*Тихого Саду[\s\S]*Під’їзд №2/);
    assert.doesNotMatch(home, /Оберіть будинок/);
    assert.match(await resident.press("Так, усе правильно"), /Крок 2 з 5/);
    if (resident === alice) {
      await alice.press("‹ Назад");
      await alice.press("Змінити під’їзд");
      await alice.press("Під’їзд №2");
    }
    assert.match(await resident.press("Ліфт"), /Крок 3 з 5[\s\S]*Опишіть проблему/);
    bot.restart();
    const contact = await resident.say(description);
    assert.match(contact, /Крок 4 з 5[\s\S]*Бажаєте додати номер телефону/);
    bot.restart();
    assert.equal(await resident.say("Повідомити про проблему"), contact);
    if (resident === alice) {
      assert.match(contact, /у Telegram за @test_alice або через бота/);
      await resident.press("Так, додати номер");
      assert.match(await resident.say("123"), /Перевірте номер/);
      assert.match(await resident.say("050 111 22 33"), /Крок 5 з 5/);
      const oldReview = resident.last.markup as InlineKeyboardMarkup;
      const [oldSubmit] = oldReview.inline_keyboard.flat();
      assert.ok(oldSubmit && "callback_data" in oldSubmit);
      await resident.press("Змінити дані");
      assert.match(await resident.press("Прибрати телефон"), /у Telegram за @test_alice або через бота/);
      await resident.press("Змінити дані");
      await resident.press("Додати телефон");
      await resident.say("050 111 22 33");
      await resident.press("Змінити дані");
      await resident.press("Редагувати опис");
      assert.match(await resident.say("Ліфт зупинився між поверхами", resident.last), /між поверхами/);
      assert.match(await resident.callback(oldSubmit.callback_data), /Крок 5 з 5[\s\S]*між поверхами/);
    } else {
      assert.match(contact, /через бота/);
      assert.doesNotMatch(contact, /@|нікнейм/);
      await resident.press("‹ Назад");
      await resident.press("Залишити цей опис");
      assert.match(
        await resident.press("Ні, без телефону"),
        /Крок 5 з 5[\s\S]*Ліфт не реагує[\s\S]*через бота/,
      );
      bot.restart();
      await resident.say("Мої заявки");
      assert.match(await resident.press("Продовжити чернетку"), /Крок 5 з 5/);
    }
    const submitted = await resident.press("Подати заявку");
    assert.match(submitted, /диспетчер зв’яжеться з вами/);
    assert.ok(
      submitted.includes(
        resident === alice ? "у Telegram за @test_alice, через бота або телефоном" : "через бота",
      ),
    );
    const id = Number(submitted.match(/З-(\d+) подано/)?.[1]);
    assert.ok(id);
    requests.push(id);
  }
  const [first, second] = requests as [number, number];
  assert.match(await alice.say("Мої заявки"), new RegExp(`З-${first} · Ліфт[\\s\\S]*Подано`));
  assert.ok(!(await bob.say("Мої заявки")).includes(`З-${first}`));
  assert.match(await alice.callback(`request:${second}`), /Запис не знайдено/);
  for (const id of requests) {
    const request = await dispatch(`requests/${id}`);
    assert.equal(request.entranceId, 2);
    assert.equal(request.telegram.username, id === first ? "test_alice" : null);
    assert.equal(request.contact, id === first ? "+380501112233" : null);
  }

  const qa = "requests/" + second + "/question";
  await master(qa, { question: "Чужа заявка" }, 403);
  const { id: questionId } = await dispatch(qa, { question: "Коли зручно <зустріти> майстра?" }, 201);
  await dispatch(qa, { question: "Дубль" }, 409);
  bot.restart();
  const incoming = await bot.flush();
  assert.equal(incoming.length, 1);
  assert.equal(incoming[0]!.chat.id, 920000002);
  assert.match(incoming[0]!.text, /&lt;зустріти&gt;/);
  assert.match(await alice.callback("answer:" + questionId), /Запис не знайдено/);
  assert.match(incoming[0]!.text, /Напишіть відповідь тут/);
  bot.restart();
  assert.match(await bob.say("Завтра після 12"), /Відповідь додано/);
  assert.match(await bob.callback("answer:" + questionId), /Запис не знайдено/);
  assert.equal((await dispatch("requests/" + second)).clarification.answer, "Завтра після 12");
  async function unread(api: Api, request: number) {
    const item = (await api("workspace")).items.find((r: { id: number }) => r.id === request);
    return item?.clarification?.unread;
  }
  const receipt = qa + "/" + questionId + "/read";
  assert.equal(await unread(dispatch, second), true);
  await master(receipt, {}, 403);
  await dispatch(receipt, {}, 204);
  assert.equal(await unread(dispatch, second), false);
  const future = (hours: number) => new Date(Date.now() + hours * 3600000).toISOString();
  const kyiv = new Intl.DateTimeFormat("uk-UA", {
    timeZone: "Europe/Kyiv",
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
  const scheduledAt = future(24);
  const title = "Діагностика ліфта · внутрішня назва";
  const publicTitle = "Технічне обслуговування ліфта";
  const work = await dispatch(
    "works",
    {
      buildingId: 1,
      entranceId: 2,
      system: "lift",
      technicianId: 2,
      title,
      scheduledAt,
      requestIds: [first],
    },
    201,
  );
  const path = `works/${work.id}`;
  assert.deepEqual((await dispatch(`${path}/requests`, { requestIds: [second] })).requestIds, [
    first,
    second,
  ]);
  bot.restart();
  const linked = await bot.flush();
  assert.equal(linked.length, 2);
  assert.ok(linked.every((m) => m.text.includes("Заплановано") && !m.text.includes(title)));
  await alice.say("Сповіщення");
  await alice.press("○ Оголошення будинку");
  const outage = { from: scheduledAt, to: future(26) };
  await dispatch(path, { publicTitle, outage }, 200, "PATCH");
  const publications = await bot.flush();
  assert.equal(publications.length, 1);
  assert.equal(publications[0]!.chat.id, 920000001);
  assert.ok(publications[0]!.text.includes(publicTitle));
  assert.match(publications[0]!.text, /Під’їзд №2/);
  assert.doesNotMatch(publications[0]!.text, /test_alice|380501112233|після 12/);
  await alice.say("Сповіщення");
  await alice.press("✓ Оголошення будинку");
  const published = (await dispatch("public/works?buildingId=1")).items.find(
    (item: { id: number }) => item.id === work.id,
  );
  assert.deepEqual(published.outage, outage);
  const notice = await alice.say("Роботи в будинку");
  assert.ok(notice.includes(published.title) && !notice.includes(title));
  assert.ok(
    notice.includes(
      `Відключення · ${kyiv.format(new Date(outage.from))} — ${kyiv.format(new Date(outage.to))}`,
    ),
  );
  assert.ok((await alice.say("Мої заявки")).includes(kyiv.format(new Date(scheduledAt))));
  assert.match(await alice.press(`З-${first}`), /між поверхами/);

  assert.match(await tech.say("/works"), /Скопіюйте команду/);
  const { code } = await master("auth/telegram-code", {}, 201);
  assert.match(await tech.say("/link " + code), /Профіль прив’язано/);
  assert.match(await tech.say("Мої роботи"), new RegExp(title));
  assert.match(await tech.callback("work:2"), /Недостатньо прав/);
  await tech.say("/works");
  await tech.press(`Р-${work.id}`);
  assert.equal(await unread(master, second), true);
  assert.match(await tech.press("Заявки мешканців"), /Завтра після 12/);
  assert.equal(await unread(master, second), false);
  assert.match(await tech.press("Наступна ›"), /Ліфт/);
  assert.match(tech.last.message.text, /@test_alice/);
  await tech.press("Запитати через бота");
  await tech.say("На якому поверсі чекатимете?");
  const asked = await bot.flush();
  assert.equal(asked.length, 1);
  assert.equal(asked[0]!.chat.id, 920000001);
  assert.match(asked[0]!.text, /Майстер уточнює/);
  assert.match(await alice.say("На другому", { message: asked[0]! }), /Відповідь додано/);
  assert.equal(await unread(dispatch, first), true);
  assert.match(await tech.callback("work:" + work.id + ":requests:1"), /На другому/);
  await dispatch("requests/" + first + "/question", { question: "О котрій годині?" }, 201);
  assert.equal((await dispatch("requests/" + first)).clarification.history[0].answer, "На другому");
  await bot.flush();
  await tech.press("До роботи Р-" + work.id);
  await dispatch(path, { technicianId: 3 }, 200, "PATCH");
  const removed = await bot.flush();
  assert.ok(
    removed.some(
      (m) => m.chat.id === 920000003 && m.text.includes("іншому майстру") && !m.text.includes(title),
    ),
  );
  assert.match(await tech.press("Почати роботу"), /Недостатньо прав/);
  assert.match(await tech.callback("work:" + work.id + ":requests:0"), /Недостатньо прав/);
  await master(qa, { question: "Після перепризначення" }, 403);
  assert.equal((await dispatch(path)).status, "scheduled");
  await dispatch(path, { technicianId: 2 }, 200, "PATCH");
  await tech.say("/works");
  await tech.press(`Р-${work.id}`);
  const firstVisitRevision = (await dispatch(path)).revision;
  assert.match(await tech.press("Почати роботу"), /У роботі/);
  await tech.press("Потрібен повторний виїзд");
  assert.match(await tech.say("Потрібна деталь", tech.last), /Потрібна деталь/);
  for (const resident of [alice, bob]) {
    const waiting = await resident.say("Мої заявки");
    assert.match(waiting, /Потрібен повторний виїзд\nНовий час виїзду уточнюється/);
    assert.ok(!waiting.includes(kyiv.format(new Date(scheduledAt))));
  }
  const waitingMessages = await bot.flush();
  assert.equal(waitingMessages.length, 2);
  assert.ok(waitingMessages.every((m) => m.text.includes("уточнюється") && !m.text.includes("деталь")));
  const newTime = future(48);
  await dispatch(`${path}/actions`, { type: "revisit", scheduledAt: newTime });
  const rescheduled = await bot.flush();
  assert.equal(rescheduled.length, 3);
  assert.ok(rescheduled.every((m) => m.text.includes(kyiv.format(new Date(newTime)))));
  assert.ok((await bob.say("Мої заявки")).includes(kyiv.format(new Date(newTime))));
  assert.match(await tech.callback(`work:${work.id}:start:${firstVisitRevision}`), /Виїзд майстра/);
  assert.equal((await dispatch(path)).status, "scheduled");
  await tech.say("Мої роботи");
  await tech.press(`Р-${work.id}`);
  await tech.press("Почати роботу");
  const started = await bot.flush();
  assert.equal(started.length, 2);
  assert.ok(started.every((m) => m.text.includes("Майстер розпочав роботу")));
  await tech.press("Передати на перевірку");
  const result = "Замінено датчик дверей";
  assert.match(await tech.say(result, tech.last), /На перевірці/);
  assert.equal((await dispatch(path)).result, result);
  const review = await bot.flush();
  assert.equal(review.length, 2);
  assert.ok(
    review.every((m) => m.text.includes("передав результат диспетчеру") && !m.text.includes(result)),
  );
  await dispatch(`${path}/actions`, { type: "complete" });
  const final = await bot.flush();
  assert.equal(final.length, 3);
  for (const [id, owner] of [
    [first, 920000001],
    [second, 920000002],
  ] as const) {
    const message = final.find((m) => m.chat.id === owner)!;
    assert.ok(message.text.includes(id === first ? "між поверхами" : "не реагує"));
    assert.ok(!message.text.includes(id === first ? "не реагує" : "між поверхами"));
    assert.match(message.text, /Диспетчер підтвердив/);
    assert.ok(!message.text.includes(kyiv.format(new Date(newTime))));
    assert.ok(
      message.text.includes("З-" + id) &&
        message.text.includes("Роботу завершено") &&
        !message.text.includes(result),
    );
  }
  assert.match(await alice.say("Мої заявки"), /Завершено/);
  assert.match(await bob.say("Мої заявки"), /Завершено/);
  const closed = await bob.press("З-" + second);
  assert.match(closed, /подайте нову заявку/);
  assert.ok(!closed.includes(kyiv.format(new Date(newTime))));
  assert.equal((await bot.flush()).length, 0);
  for (const id of [first, second]) {
    const closed = await dispatch("requests/" + id);
    assert.ok(closed.clarification);
    if (id === first) {
      assert.equal(closed.clarification.history[0].answer, "На другому");
      assert.equal(closed.clarification.due, null);
      assert.match(await alice.callback("answer:" + closed.clarification.id), /Запис не знайдено/);
      assert.match(await alice.callback("request:" + first), /Заявку закрито без відповіді/);
      assert.match(await alice.press("Попередні уточнення"), /На другому/);
    } else assert.equal(closed.clarification.answer, "Завтра після 12");
    assert.equal(closed.telegram, null);
    assert.equal(closed.contact, null);
  }
  await dispatch(qa, { question: "Після завершення" }, 409);
  await alice.say("Сповіщення");
  await alice.press("○ Оголошення будинку");
  const whole = await dispatch(
    "works",
    { buildingId: 1, system: "lift", technicianId: 2, scheduledAt: future(36), title },
    201,
  );
  const route = "works/" + whole.id;
  async function checkHouse(pattern: RegExp) {
    const messages = (await bot.flush()).filter((m) => m.chat.id === 920000001);
    assert.equal(messages.length, 1);
    const text = messages[0]!.text;
    assert.match(text, pattern);
    assert.match(text, /Увесь будинок · Ліфт/);
    assert.ok(text.includes(publicTitle));
    assert.doesNotMatch(text, /внутрішня|зустріти|380501112233|test_alice|деталь|датчик/);
    return text;
  }
  await dispatch(route, { publicTitle, outage }, 200, "PATCH");
  assert.match(await checkHouse(/Заплановано виїзд/), /Нове оголошення/);
  await dispatch(route, { outage: { from: future(25), to: future(27) } }, 200, "PATCH");
  await checkHouse(/Час відключення змінено/);
  await dispatch(route, { scheduledAt: future(38) }, 200, "PATCH");
  await checkHouse(/Час виїзду майстра змінено/);
  await master(route + "/actions", { type: "start" });
  await checkHouse(/Майстер розпочав роботу/);
  await master(route + "/actions", { type: "request_revisit", reason: "Потрібна деталь" });
  await checkHouse(/Диспетчер уточнює новий час/);
  await dispatch(route + "/actions", { type: "revisit", scheduledAt: future(55) });
  assert.doesNotMatch(await checkHouse(/Призначено повторний виїзд/), /Відключення/);
  await master(route + "/actions", { type: "start" });
  await master(route + "/actions", { type: "submit", result });
  await checkHouse(/Завершення ще не підтверджено/);
  await dispatch(route + "/actions", { type: "complete" });
  assert.doesNotMatch(await checkHouse(/Диспетчер перевірив результат/), /Виїзд|Відключення/);
  await dispatch(route, { publicTitle: null }, 200, "PATCH");
  bot.restart();
  const withdrawn = (await bot.flush()).filter((m) => m.chat.id === 920000001);
  assert.equal(withdrawn.length, 1);
  assert.match(withdrawn[0]!.text, /Оголошення знято з публікації/);
  assert.ok(!withdrawn[0]!.text.includes(title));
  const extraIds: number[] = [];
  for (const description of ["Немає світла", "Не працює лампа"]) {
    await bob.say("Повідомити про проблему");
    await bob.press("Так, усе правильно");
    await bob.press("Електрика");
    await bob.say(description);
    await bob.press("Ні, без телефону");
    const submitted = await bob.press("Подати заявку");
    const id = Number(submitted.match(/З-(\d+) подано/)?.[1]);
    extraIds.push(id);
    await dispatch("requests/" + id + "/question", { question: "Де саме? " + id }, 201);
  }
  const prompts = await bot.flush();
  assert.equal(prompts.length, 2);
  assert.match(await bob.say("На сходах"), /кілька відкритих запитань/);
  assert.match(await bob.say("На сходах", { message: prompts[1]! }), /Відповідь додано/);
  assert.match(await bob.say("Ще раз", { message: prompts[1]! }), /вже закрите/);
  assert.equal((await dispatch("requests/" + extraIds[0])).clarification.answer, null);
  await bob.callback("request:" + extraIds[0]);
  assert.match(await bob.say("У підвалі"), /Відповідь додано/);
  await bob.say("Повідомити про проблему");
  await bob.press("Так, усе правильно");
  await bob.press("Ліфт");
  await dispatch("requests/" + extraIds[0] + "/question", { question: "Коли?" }, 201);
  const [busy] = await bot.flush();
  assert.match(busy!.text, /Завершіть поточний крок/);
  assert.match(await bob.say("Не відчиняються двері"), /Крок 4 з 5/);
  assert.equal((await dispatch("requests/" + extraIds[0])).clarification.answer, null);
  await bob.press("До меню");
  assert.ok(bob.last.markup && "keyboard" in bob.last.markup);
  console.log(
    "OK · grammY, відновлення чернетки, двоє мешканців, перепризначення, повторний виїзд і завершення через HTTP.",
  );
}
