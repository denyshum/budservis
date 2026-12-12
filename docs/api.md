# Будсервіс · контракт API 0.2

Базовий шлях `/api`. JSON, UTF-8, для POST і PATCH потрібен `Content-Type: application/json`. Дати у форматі ISO 8601 зі зміщенням, відповіді в UTC, показ у `Europe/Kyiv`. ID сутностей — додатні цілі числа, Telegram ID — десятковий рядок. Списки мають форму `{"items":[]}`. Поля з `?` можна пропустити.

## Уже працює

| Метод і шлях | Хто | Запит → відповідь |
|---|---|---|
| GET /health | усі | 200 `{"status":"ok"}` або 503 |
| GET /public/buildings | усі | 200 `{"items":[{"id":1,"address":"вул. Тихого Саду, 12"}]}` |
| GET /public/works?buildingId=1 | усі | 200, приклад нижче. Для відсутніх оголошень порожній список |
| POST /auth/login | усі | `{"login":"master1","password":"Demo-Practice-2026"}` → 200 `{"user":{"id":2,"name":"Олег Вербовий","role":"technician"}}` |
| GET /auth/me | працівник | 200, як при вході |
| POST /auth/logout | усі | `{}` → 204, відкликає поточну сесію |
| GET /works | диспетчер бачить усі, майстер лише призначені йому | 200 `{"items":[{"id":1,"title":"Діагностика насоса","system":"water","status":"scheduled","scheduledAt":"2026-12-15T08:00:00.000Z","address":"вул. Тихого Саду, 12","technician":"Олег Вербовий"}]}` |
| POST /auth/telegram-code | тільки майстер | `{}` → 201 `{"code":"14b3fb22bb1dbd5931333c2a1c6a5502","expiresAt":"2026-12-15T08:10:00.000Z"}` |

Публічна відповідь містить окремий заголовок `publicTitle` у полі `title`. Якщо `publicTitle=null`, робота прихована. `entrance` — номер під’їзду або null для будинку. `outage` — інтервал перебою або null. Внутрішні описи, результати, заявки та персональні дані завжди приховані.

```json
{"items":[{"id":1,"title":"Перевірка водопостачання","system":"water","entrance":1,"status":"scheduled","scheduledAt":"2026-12-15T08:00:00.000Z","outage":{"from":"2026-12-15T08:00:00.000Z","to":"2026-12-15T10:00:00.000Z"}}]}
```

### Сесії та Telegram

- Веб використовує cookie `budservis_sid` з HttpOnly, SameSite=Strict, Path=/api, строком 8 годин і Secure в production. Роль і призначення перевіряє сервер. Логін і пароль потрібні лише працівникам.
- Майстер отримує у вебі одноразовий код на 10 хвилин. Новий замінює попередній. У приватному чаті того самого бота надсилає `/link <код>`. Бот бере ID лише з `ctx.from.id`, у транзакції погашає чинний код і прив’язує один Telegram до одного вільного профілю майстра. Заміна наявної прив’язки заборонена. У БД зберігаються хеші кодів і токенів.
- `/works` повертає призначення прив’язаного майстра. Без прив’язки бот підказує, як її створити. Бот і Express викликають спільні функції TypeScript. Клієнт не може передати роль або Telegram ID через публічний HTTP.

## Серверні операції · 0.2

Дати в прикладах умовні. Для планування передавайте майбутній час. Вхідні об’єкти строгі, зайві поля заборонено. Рядки обрізаються по краях, порожні значення заборонено. Максимум 200 символів для заголовків і 2000 для опису, результату чи причини.

Ціль — `buildingId`, `system` (`water | heating | electricity | lift | sewage | ventilation`), `entranceId?`, `equipmentId?`. Необов’язкові ID можуть бути null. Сервер перевіряє будинок, належність під’їзду, будинок і систему обладнання. Під’їзд конкретного обладнання підставляється автоматично, суперечність дає INVALID_INPUT. Для будинкового обладнання можна уточнити під’їзд.

### Приватний чат · серверний API бота

Імпорт із `shared/workflow.ts`. Асинхронні функції повертають об’єкти (дати як Date), списки — масиви без обгортки. Для мешканця `tg = String(ctx.from.id)` із приватного чату. Немає HTTP-маршруту, що приймає Telegram ID. Помилки — `WorkflowError` з полями `status`, `code`, `message`, як у HTTP нижче.

| Виклик | Результат |
|---|---|
| `listBuildings()`, `buildingAssets(1)` | адреси та довідник за форматом HTTP нижче |
| `createDraft(tg, {})` | одна чернетка на мешканця в PostgreSQL, можна передати частину полів або всі |
| `getDraft(tg)` | власна чернетка або null |
| `updateDraft(tg, {buildingId:1,system:"lift",equipmentId:2,description:"Не їде ліфт"})` | повна оновлена чернетка, приклад нижче |
| `deleteDraft(tg)` | видаляє власну чернетку, повертає void |
| `submitDraft(tg)` | створює заявку й видаляє чернетку в одній транзакції, повертає заявку |
| `residentRequests(tg)`, `residentRequest(tg, 100)` | власні подані заявки або одна заявка. Чужа чи відсутня → NOT_FOUND |

```json
{"id":100,"buildingId":1,"system":"lift","entranceId":2,"equipmentId":2,"description":"Не їде ліфт","updatedAt":"2026-12-14T15:29:00.000Z"}
```

У чернетці всі поля цілі й опис можуть бути null. Оновлення змінює лише передані поля, null очищає поле. При зміні адреси чи системи передайте також null для несумісних ID. Під’їзд потребує будинку, обладнання — будинку й системи. Для подання потрібні будинок, система й опис. Без чернетки зміна, видалення чи подання дають NOT_FOUND. Повторне створення → DRAFT_EXISTS. Диспетчер бачить лише подані заявки.

Для майстра використовуйте `findTechnician(tg)` та `staffWorks(user)` із `shared/staff.ts`. За відсутності профілю спочатку потрібен /link. `workDetails(user, id)` та `actOnWork(user, id, action)` із `shared/workflow.ts` спільні з HTTP. Наприклад, `await actOnWork(user, 102, {type:"request_revisit", reason:"Потрібна деталь"})`. Не приймайте профіль від клієнта.

### Довідники та заявки · HTTP

| Метод і шлях | Хто та відповідь |
|---|---|
| GET /buildings/1/assets | працівник → 200 `{"entrances":[{"id":2,"number":2}],"equipment":[{"id":2,"name":"Пасажирський ліфт","system":"lift","entranceId":2}]}` (фрагмент) |
| GET /technicians | диспетчер → 200 `{"items":[{"id":2,"name":"Олег Вербовий"},{"id":3,"name":"Анна Кленова"}]}` |
| GET /requests | диспетчер → 200, усі подані, найновіші першими. `?unassigned=true` залишає лише вільні |
| GET /requests/100 | диспетчер → 200, одна заявка |
| GET /requests/101/similar-works | диспетчер → 200 `{"items":[{"id":102,"score":3,"title":"Ремонт ліфта","status":"scheduled","scheduledAt":"2026-12-15T08:00:00.000Z"}]}` |

Формат заявки однаковий для списків, деталей і бота. Статус `submitted` («Подано») до прив’язування, далі поточний статус роботи. Telegram ID не повертається.

```json
{"items":[{"id":100,"buildingId":1,"entranceId":2,"equipmentId":2,"system":"lift","description":"Не їде ліфт","createdAt":"2026-12-14T15:30:00.000Z","workId":null,"status":"submitted"}]}
```

### Роботи · HTTP

| Метод і шлях | Поля й результат |
|---|---|
| POST /works | диспетчер → 201, приклад нижче. Для планової роботи можна пропустити requestIds або передати [] |
| POST /works/102/requests | диспетчер передає `{"requestIds":[101]}` → 200 `{"id":102,"requestIds":[100,101]}` (усі пов’язані ID) |
| GET /works/102 | диспетчер або призначений майстер → 200, деталі нижче |
| PATCH /works/102 | диспетчер → 200, деталі. Лише в scheduled можна змінити майстра чи час, наприклад `{"technicianId":3,"scheduledAt":"2026-12-16T08:00:00+02:00"}` |
| PATCH /works/102 | диспетчер у будь-якому стані → 200, деталі. `{"publicTitle":"Обслуговування ліфта","outage":{"from":"2026-12-15T08:00:00Z","to":"2026-12-15T10:00:00Z"}}`. `{"outage":null}` очищає перебій, `{"publicTitle":null}` приховує роботу й очищає перебій. Інтервал потребує публічного заголовка |

Створення з першої заявки та відповідь

```json
{"buildingId":1,"system":"lift","equipmentId":2,"title":"Ремонт ліфта","requestIds":[100],"technicianId":2,"scheduledAt":"2026-12-15T08:00:00Z"}
```
```json
{"id":102,"status":"scheduled","requestIds":[100]}
```

Приклад деталей планової роботи до прив’язування

```json
{
  "id":103,"title":"Огляд вентиляції","system":"ventilation","buildingId":1,
  "entranceId":null,"equipmentId":null,"address":"вул. Тихого Саду, 12",
  "technicianId":2,"technician":"Олег Вербовий","status":"scheduled",
  "scheduledAt":"2026-12-15T08:00:00.000Z","result":null,"revisitReason":null,
  "publicTitle":null,"outage":null,"requests":[],
  "events":[{"id":105,"workId":103,"actorId":1,"type":"schedule",
    "createdAt":"2026-12-14T16:00:00.000Z","scheduledAt":"2026-12-15T08:00:00.000Z",
    "note":null,"technicianId":2,"requestIds":null,"publication":null}]
}
```

### Схожі роботи та прив’язка

1. Збігаються будинок і система, робота ще не завершена. Виключаються різні конкретні під’їзди або різне конкретне обладнання. Дата й текст не обмежують пошук.
2. Точний збіг обладнання дає 3 бали, інакше збіг конкретного під’їзду дає 2, решта сумісних отримують 1. Сортування за балами спадно, далі за scheduledAt та id зростаюче.
3. Диспетчер підтверджує вибір через POST. Прив’язування потребує непорожнього масиву унікальних ID вільних сумісних заявок. Перевірка й запис відбуваються під блокуванням в одній транзакції, включно зі створенням роботи. Конфлікт скасовує всю операцію.

### Переходи

`POST /works/{id}/actions` → 200, наприклад `{"id":102,"status":"in_review","result":"Замінено реле","revisitReason":null}`. Прямий запис status заборонено.

| Звідки | Хто | JSON | Куди |
|---|---|---|---|
| scheduled | призначений майстер | `{"type":"start"}` | in_progress |
| in_progress | призначений майстер | `{"type":"submit","result":"Замінено реле"}` | in_review |
| in_progress | призначений майстер | `{"type":"request_revisit","reason":"Потрібна деталь"}` | revisit_requested · потрібен повторний виїзд |
| revisit_requested | диспетчер | `{"type":"revisit","scheduledAt":"2026-12-16T10:00:00Z"}` | scheduled |
| in_review | диспетчер | `{"type":"revisit","reason":"Перевірити датчик","scheduledAt":"2026-12-16T10:00:00Z"}` | scheduled |
| in_review | диспетчер | `{"type":"complete"}` | completed |

У revisit_requested поле revisitReason містить причину майстра, scheduledAt ще позначає попередній виїзд. Новий час задає диспетчер, він має відрізнятися від попереднього та лежати в майбутньому. Повторний виїзд зберігає ID роботи, заявки й майстра, очищає поточні result, revisitReason і перебій. Завершено — кінцевий стан.

Журнал подій записується в транзакції зі зміною роботи. Події schedule (створення, зміна часу чи майстра) і revisit містять scheduledAt, кожна нова подія — поточного technicianId. Для submit, request_revisit та revisit у note залишається результат або причина. Подія link містить додані requestIds, publish — знімок publication з publicTitle та outage, зокрема при знятті публікації. Попередні результати та призначення доступні в журналі. Старі події можуть мати null у нових полях.

## Помилки

`{"error":{"code":"INVALID_TRANSITION","message":"Дія недоступна в поточному стані роботи."}}`. Клієнт розрізняє помилки за code, користувач бачить українське message.

| HTTP | Коди |
|---|---|
| 400 / 413 / 415 | INVALID_INPUT (зокрема час, порожні поля або кінець перебою раніше чи одночасно з початком), BODY_TOO_LARGE (понад 16 КіБ), JSON_REQUIRED |
| 401 / 403 | INVALID_CREDENTIALS, UNAUTHORIZED (немає чинної сесії), FORBIDDEN (роль чи призначення) |
| 404 / 409 | NOT_FOUND, ALREADY_LINKED, DRAFT_EXISTS, INVALID_TRANSITION, REQUEST_ALREADY_LINKED, INCOMPATIBLE_TARGET |
| 429 / 500 / 503 | RATE_LIMIT (10 невдалих входів за хвилину з IP), INTERNAL_ERROR, DB_UNAVAILABLE (health) |
