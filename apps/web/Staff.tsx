import { useState, useEffect } from "react";
import { problem, useDesk, type Session } from "./cabinet";
import { displayTime, jobCode, stages } from "./tickets";
import { Icon } from "./Icon";
import { keys, systems } from "./services";
import type { System } from "./publicApi";
import { telegramBotUrl } from "./telegram";

export function Login({ session }: { session: Session }) {
  const [error, report] = useState("");
  useEffect(() => {
    document.title = "Вхід для працівників · Будсервіс";
  }, []);
  return (
    <div className="signedOut login">
      <section>
        <a href="/" className="logo" aria-label="Будсервіс · на головну">
          <svg width="32" height="32" viewBox="0 0 42 42" aria-hidden="true">
            <path d="M2 36V18L21 3l19 15v18H27V23a6 6 0 0 0-12 0v13Z" fill="currentColor" />
          </svg>
          Будсервіс
        </a>
        <h1>Вхід для працівників</h1>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const fields = new FormData(e.currentTarget);
            report("");
            try {
              await session.write("auth/login", {
                login: fields.get("login"),
                password: fields.get("password"),
              });
            } catch (e) {
              report(problem(e));
            }
          }}
        >
          <label>
            Логін
            <input
              name="login"
              required
              maxLength={64}
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
            />
          </label>
          <label>
            Пароль
            <input
              name="password"
              type="password"
              required
              maxLength={128}
              autoComplete="current-password"
            />
          </label>
          {(error || session.error) && <p role="alert">{error || session.error}</p>}
          <button className="primary" disabled={session.pending}>
            {session.pending ? "Вхід…" : "Увійти"}
            <Icon name="go" />
          </button>
        </form>
        <a href="/">Перевірити стан будинку</a>
      </section>
    </div>
  );
}

export function PersonDetail({ id }: { id?: number }) {
  const { people, jobs, write, stack, pending, viewJob } = useDesk();
  const person = people.find((p) => p.id === id);
  const [editing, edit] = useState(!id);
  const [error, report] = useState("");
  const assigned = jobs.filter((j) => j.technicianId === id);
  if (id && !person) return <p>Майстра не знайдено</p>;
  return (
    <section className={editing ? "body staffEditor" : "body"}>
      {editing ? (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            const base = {
              name: String(data.get("name")).trim(),
              specialties: data.getAll("specialties") as System[],
              available: data.has("available"),
            };
            if (!base.name) return report("Укажіть ім’я та прізвище.");
            if (!base.specialties.length) return report("Виберіть щонайменше одну спеціалізацію.");
            try {
              const saved = person
                ? await write("technicians/" + person.id, base, "PATCH")
                : await write("technicians", {
                    ...base,
                    login: data.get("login"),
                    password: data.get("password"),
                  });
              edit(false);
              report("");
              stack((prev) => [...prev.slice(0, -1), { kind: "person", id: saved.id }]);
            } catch (e) {
              report(problem(e));
            }
          }}
        >
          <label>
            Ім’я та прізвище
            <input name="name" required maxLength={100} defaultValue={person?.name} />
          </label>
          <fieldset className="specialties">
            <legend>Спеціалізації</legend>
            <div className="checks">
              {keys.map((key) => (
                <label key={key}>
                  <Icon name={systems[key].icon} />
                  {systems[key].short === "Світло" ? "Електрика" : systems[key].short}
                  <input
                    type="checkbox"
                    name="specialties"
                    value={key}
                    defaultChecked={person?.specialties.includes(key)}
                  />
                </label>
              ))}
            </div>
            <small>Виберіть усі системи, з якими працює майстер.</small>
          </fieldset>
          {!person && (
            <>
              <label>
                Логін
                <input name="login" required autoComplete="off" maxLength={64} />
              </label>
              <label>
                Пароль для входу
                <input
                  name="password"
                  type="password"
                  minLength={12}
                  maxLength={128}
                  required
                  autoComplete="new-password"
                  placeholder="Щонайменше 12 символів"
                />
              </label>
            </>
          )}
          <label className="availability">
            <input type="checkbox" name="available" defaultChecked={person?.available ?? true} />
            Дозволити нові призначення
          </label>
          <small>Зміна доступності не скасовує наявних робіт.</small>
          {error && <p role="alert">{error}</p>}
          <div className="actions">
            <button className="primary" disabled={pending}>
              {person ? "Зберегти" : "Створити обліковий запис"}
            </button>
            {person && (
              <button type="button" className="outline" onClick={() => edit(false)}>
                Скасувати
              </button>
            )}
          </div>
        </form>
      ) : (
        person && (
          <>
            <div className="staffName">
              <span className="avatar">
                {person.name
                  .split(" ")
                  .slice(0, 2)
                  .map((n) => n[0])
                  .join("")}
              </span>
              <div>
                <h2>{person.name}</h2>
                <p>
                  {person.specialties.map((key) => systems[key].name).join(", ") ||
                    "Спеціалізації не вказано"}
                </p>
              </div>
            </div>
            <p>{person.available ? "Доступний для нових робіт" : "Тимчасово недоступний"}</p>
            <button className="outline" onClick={() => edit(true)}>
              Редагувати профіль
            </button>
            <h3 className="blockTitle">Призначені роботи · {assigned.length}</h3>
            {assigned.map((j) => (
              <button key={j.id} className="job" onClick={() => viewJob(j)}>
                <span>
                  <strong>
                    {jobCode(j)} · {j.title}
                  </strong>
                  <small>
                    {j.address} · {stages[j.stage]} · {displayTime(j.scheduledAt)}
                  </small>
                </span>
                <Icon name="arrow" />
              </button>
            ))}
            {!assigned.length && <p>Робіт ще не призначено.</p>}
          </>
        )
      )}
    </section>
  );
}

type LinkToken = { code: string; expiresAt: string };

export function Telegram() {
  const { user, write, pending } = useDesk();
  const [token, setToken] = useState<LinkToken>();
  const [error, report] = useState("");
  const [copied, setCopied] = useState(false);
  const [expired, setExpired] = useState(false);

  useEffect(() => {
    if (!token) return;
    const timer = setTimeout(
      () => {
        setExpired(true);
        setCopied(false);
        report("");
      },
      Math.max(0, Date.parse(token.expiresAt) - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [token]);

  async function copyCommand() {
    report("");
    setCopied(false);
    let current = token;
    if (!current || Date.parse(current.expiresAt) <= Date.now()) {
      try {
        current = await write<LinkToken>("auth/telegram-code", {});
        setToken(current);
        setExpired(false);
      } catch (e) {
        report(problem(e));
        return;
      }
    }
    try {
      await navigator.clipboard.writeText("/link " + current.code);
      setCopied(true);
    } catch {
      report("Не вдалося скопіювати автоматично. Виділіть команду вище й скопіюйте її вручну.");
    }
  }

  const openBot = telegramBotUrl && (
    <a
      className={(user.linked || copied ? "primary" : "outline") + " telegram-open"}
      href={user.linked ? telegramBotUrl + "?start=works" : telegramBotUrl}
      target="_blank"
      rel="noopener noreferrer"
    >
      <Icon name="telegram" />
      {user.linked ? "Мої роботи в Telegram" : "Відкрити бота"}
    </a>
  );
  return (
    <section className="body telegramSetup">
      {user.linked ? (
        <>
          <h3 role="status">
            <Icon name="check" />
            Telegram підключено
          </h3>
          <p>
            Відкрийте «Мої роботи» в боті, щоб переглянути виїзди, почати роботу або надіслати результат
            диспетчеру.
          </p>
          {openBot}
        </>
      ) : (
        <>
          <p>Отримуйте призначення й повідомлення про зміни часу виїзду прямо в Telegram.</p>
          <div className="linkStep">
            <h3>Скопіюйте команду</h3>
            {token && !expired && <code>/link {token.code}</code>}
            <small>
              {expired
                ? "Час дії коду минув. Отримайте нову команду."
                : (token
                    ? "Код діє до " +
                      new Date(token.expiresAt).toLocaleTimeString("uk-UA", {
                        hour: "2-digit",
                        minute: "2-digit",
                        timeZone: "Europe/Kyiv",
                      }) +
                      " за Києвом."
                    : "Код діє 10 хвилин.") + " Нікому його не передавайте."}
            </small>
            <button
              type="button"
              className={copied ? "outline" : "primary"}
              disabled={pending}
              onClick={copyCommand}
            >
              <Icon name={copied ? "check" : "copy"} />
              {pending
                ? "Отримуємо команду…"
                : copied
                  ? "Скопіювати ще раз"
                  : token && !expired
                    ? "Скопіювати команду"
                    : "Отримати й скопіювати команду"}
            </button>
            {error && <p role="alert">{error}</p>}
          </div>
          <div className="linkStep">
            <h3>Надішліть її боту «Будсервісу»</h3>
            <p aria-live="polite">
              {copied && <strong>Команду скопійовано. </strong>}Відкрийте чат, вставте команду та
              надішліть. Якщо бачите кнопку «Розпочати», спершу натисніть її.
            </p>
            {openBot}
          </div>
        </>
      )}
    </section>
  );
}
