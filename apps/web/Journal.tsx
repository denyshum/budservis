import { useState, useRef, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { Icon } from "./Icon";
import { Drawing } from "./Drawing";
import { systems } from "./services";
import type { System } from "./publicApi";
import {
  stages,
  day,
  dateText,
  candidates,
  matchFor,
  jobCode,
  requestCode,
  type Data,
  type Job,
  type Ticket,
} from "./tickets";
import { Controls, Sort, matches, compare, emptySearch, type Search } from "./Filters";
import { api, useModel, useSession, Desk, useDesk, problem, type Panel, type Session } from "./cabinet";
import { Editor, WorkActions, History } from "./WorkForms";
import { Login, Telegram, PersonDetail } from "./Staff";
import "./journal.css";
import "./dispatch.css";
import "./cabinet.css";
const views = ["queue", "board", "works", "team"] as const;
type View = (typeof views)[number];
const names = { queue: "Заявки", board: "Заявки", works: "Роботи", team: "Майстри" };
const filters = ["Усі", "Нові", "Прив’язані"];
const address = (r: Ticket | Job) => r.address;
const fullAddress = (r: Ticket | Job) =>
  address(r) + (r.entrance ? " · Під’їзд №" + r.entrance : " · Увесь будинок");
const stage = (r: Ticket) => r.job?.stage ?? 0;
const initials = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((n) => n[0])
    .join("");
const currentView = () => views.find((v) => location.hash === "#" + v) ?? "queue";
function Header({ view, exit }: { view: View; exit: () => void }) {
  const { user, dispatcher, show } = useDesk();
  const role = dispatcher ? "Диспетчер" : "Майстер";
  const [menu, toggle] = useState(false);
  const account = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const outside = (e: PointerEvent) => {
      if (!account.current?.contains(e.target as Node)) toggle(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, []);
  return (
    <header className={dispatcher ? undefined : "technicianHeader"}>
      <div className="shell">
        <a href="/" className="logo" aria-label="Будсервіс · на головну">
          <svg width="32" height="32" viewBox="0 0 42 42" aria-hidden="true">
            <path d="M2 36V18L21 3l19 15v18H27V23a6 6 0 0 0-12 0v13Z" fill="currentColor" />
          </svg>
          Будсервіс
        </a>
        {dispatcher && (
          <nav aria-label="Розділи кабінету">
            {views
              .filter((v) => v !== "board")
              .map((v) => (
                <a
                  key={v}
                  href={"#" + v}
                  aria-current={(view === "board" ? "queue" : view) === v ? "page" : undefined}
                >
                  <Icon name={v === "team" ? "people" : v === "works" ? "tools" : "book"} />
                  {names[v]}
                </a>
              ))}
          </nav>
        )}
        <div
          className="account"
          ref={account}
          onKeyDown={(e) => {
            if (e.key === "Escape") toggle(false);
          }}
        >
          <button
            className="operator"
            aria-label="Меню профілю"
            aria-expanded={menu}
            onClick={() => toggle(!menu)}
          >
            <span className="avatar">{initials(user.name)}</span>
            <span>
              {user.name}
              <small>{role}</small>
            </span>
            <Icon name="arrow" />
          </button>
          {menu && (
            <div className="profile">
              <strong>{user.name}</strong>
              <small>{role}</small>
              {!dispatcher && (
                <button
                  className="profileTelegram"
                  onClick={() => {
                    account.current?.querySelector<HTMLButtonElement>(".operator")?.focus();
                    toggle(false);
                    show({ kind: "telegram" });
                  }}
                >
                  <Icon name="telegram" />
                  {user.linked ? "Підключення Telegram" : "Підключити Telegram"}
                </button>
              )}
              <button className="profileExit" onClick={exit}>
                <Icon name="door" />
                Вийти з облікового запису
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
function Tile({ system }: { system: System }) {
  return (
    <span className={"tile " + system}>
      <Icon name={systems[system].icon} />
    </span>
  );
}
function Badge({ r }: { r: Ticket }) {
  return <span className={"badge s" + stage(r)}>{r.job ? stages[r.job.stage] : "Нова"}</span>;
}
function Row({
  r,
  onClick,
  selected = false,
  compact = false,
}: {
  r: Ticket;
  onClick: () => void;
  selected?: boolean;
  compact?: boolean;
}) {
  const { jobs } = useDesk();
  return (
    <button className="row" onClick={onClick} aria-pressed={selected}>
      <Tile system={r.system} />
      <span className="rowText">
        <span className="line">
          <small>
            <b>{requestCode(r)}</b> · {r.date !== day() && dateText(r.date) + " "}
            {r.time}{" "}
            {r.clarification?.unread ? (
              <span className="matchFlag" title="Мешканець відповів">
                <Icon name="chat" /> Нова відповідь
              </span>
            ) : (
              !r.job &&
              matchFor(r, jobs) && (
                <span className="matchFlag" title="Є схожа робота">
                  <Icon name="link" /> Є збіг
                </span>
              )
            )}
          </small>
          <Badge r={r} />
        </span>
        <strong>{r.title}</strong>
        <span className="sub">
          {compact
            ? (r.entrance ? "Під’їзд №" + r.entrance : "Увесь будинок") + " · " + systems[r.system].short
            : fullAddress(r)}
        </span>
      </span>
      {compact && <Icon name="arrow" />}
    </button>
  );
}

function ViewToggle({ view }: { view: View }) {
  return (
    <div className="viewToggle" role="group" aria-label="Вигляд заявок">
      {(["queue", "board"] as const).map((v) => (
        <a key={v} aria-current={view === v ? "page" : undefined} href={"#" + v}>
          <Icon name={v} />
          {v === "queue" ? "Черга" : "Дошка"}
        </a>
      ))}
    </div>
  );
}
function JobInfo({ job }: { job: Job }) {
  const { viewJob } = useDesk();
  return (
    <button className="job" onClick={() => viewJob(job)}>
      <span>
        <strong>
          Робота {jobCode(job)} · {job.title}
        </strong>
        <small>
          {stages[job.stage]} · {dateText(job.date)} о {job.time}
        </small>
      </span>
      <span className="tech">
        <span className="avatar">{initials(job.tech)}</span>
        {job.tech}
        <Icon name="arrow" />
      </span>
    </button>
  );
}
function useAnswerReceipt(requestId: number, questionId?: number) {
  const answer = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    const el = answer.current;
    if (!questionId || !el) return;
    let timer: number | undefined;
    let visible = false;
    let stopped = false;
    const schedule = () => {
      window.clearTimeout(timer);
      if (stopped || !visible || document.hidden) return;
      timer = window.setTimeout(async () => {
        const box = el.getBoundingClientRect();
        const x = box.left + box.width / 2,
          y = box.top + box.height / 2;
        if (!el.contains(document.elementFromPoint(x, y))) {
          schedule();
          return;
        }
        try {
          await api("requests/" + requestId + "/question/" + questionId + "/read", {});
          stopped = true;
        } catch {
          if (!stopped) timer = window.setTimeout(schedule, 5000);
        }
      }, 900);
    };
    const observer = new IntersectionObserver(
      ([entry]) => {
        visible = !!entry && entry.intersectionRatio >= 0.5;
        schedule();
      },
      { threshold: [0, 0.5] },
    );
    observer.observe(el);
    document.addEventListener("visibilitychange", schedule);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      observer.disconnect();
      document.removeEventListener("visibilitychange", schedule);
    };
  }, [requestId, questionId]);
  return answer;
}
function ResidentContact({ r }: { r: Ticket }) {
  const { write, pending } = useDesk();
  const [asking, setAsking] = useState(false);
  const [question, setQuestion] = useState("");
  const [error, report] = useState("");
  const q = r.clarification;
  const answer = useAnswerReceipt(r.id, q?.unread ? q.id : undefined);
  if (!r.telegram && !q) return null;
  const closed = r.status === "completed";
  const { name, username } = r.telegram ?? { name: "Мешканець", username: null };
  const canAsk = !!r.telegram && !closed && (!q || q.answer || q.failed);
  const followup = !!q?.answer;
  const role = (author: string) => (author === "dispatcher" ? "Диспетчер" : "Майстер");
  const phone = r.contact?.replace(/^(\+380)(\d{2})(\d{3})(\d{2})(\d{2})$/, "$1 $2 $3 $4 $5");
  return (
    <section className="residentContact" aria-label="Зв’язок із мешканцем">
      {closed ? (
        <div className="contactArchive">
          <Icon name="chat" />
          <h3>Історія листування</h3>
        </div>
      ) : (
        <div className="contactTop">
          <span className="residentInitials" aria-hidden="true">
            {initials(name)}
          </span>
          <div>
            <small>Заявник</small>
            <h3>{name}</h3>
          </div>
          {(username || phone) && (
            <div className="contactLinks">
              {username && (
                <a
                  className="directChat"
                  href={"https://t.me/" + username}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={"Відкрити чат у Telegram з @" + username}
                >
                  <Icon name="telegram" />
                  <span>@{username}</span>
                  <Icon name="up" />
                </a>
              )}
              {phone && (
                <a href={"tel:" + r.contact} aria-label={"Зателефонувати " + phone}>
                  <Icon name="phone" />
                  {phone}
                </a>
              )}
            </div>
          )}
        </div>
      )}
      {q && (
        <div className="questionStatus" aria-live="polite">
          {q.history.length > 0 && (
            <details>
              <summary>Попередні уточнення · {q.history.length}</summary>
              {q.history.map((item, i) => (
                <div key={i} className="exchange">
                  <p className="staffNote">
                    <b>{role(item.author)}</b>
                    {item.question}
                  </p>
                  <p className="residentNote">
                    <b>{name}</b>
                    {item.answer}
                  </p>
                </div>
              ))}
            </details>
          )}
          <div className="exchange">
            <p className="staffNote">
              <b>{role(q.author)} · через бота</b>
              {q.question}
            </p>
            {q.answer ? (
              <p ref={answer} className="residentNote">
                <b>{name}</b>
                {q.answer}
              </p>
            ) : closed ? (
              <small>Заявку закрито без відповіді</small>
            ) : (
              <small className={q.failed ? "deliveryError" : ""}>
                <Icon name={q.failed ? "alert" : q.due ? "clock" : "check"} />
                {q.failed
                  ? "Не вдалося доставити запитання"
                  : q.due
                    ? "Надсилаємо…"
                    : "Надіслано · очікуємо на відповідь"}
              </small>
            )}
          </div>
        </div>
      )}
      {canAsk && !asking && !followup && (
        <button
          className="askResident"
          onClick={() => {
            report("");
            if (q?.failed && !question) setQuestion(q.question);
            setAsking(true);
          }}
        >
          <Icon name="chat" />
          <span>
            {q?.failed ? "Повторити запитання" : "Запитати через бота"}
            {!q && <small>Відповідь з’явиться в цій заявці</small>}
          </span>
          <Icon name="arrow" />
        </button>
      )}
      {canAsk && (asking || followup) && (
        <form
          className={followup ? "followup" : undefined}
          onSubmit={async (e) => {
            e.preventDefault();
            if (!question.trim() || pending) return;
            report("");
            try {
              await write("requests/" + r.id + "/question", { question: question.trim() });
              setQuestion("");
              setAsking(false);
            } catch (err) {
              report(problem(err));
            }
          }}
        >
          <label>
            {!followup && "Запитання через бота"}
            <textarea
              required
              autoFocus={!followup}
              aria-label="Запитання через бота"
              name="question"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              maxLength={600}
              rows={followup ? 1 : 3}
              placeholder={
                followup ? "Напишіть уточнення…" : "Наприклад, коли вам зручно зустріти майстра?"
              }
            />
          </label>
          {!followup && (
            <div className="contactHint">
              <small>Відповідь з’явиться тут автоматично.</small>
              <small>{question.length}/600</small>
            </div>
          )}
          <div className="contactActions">
            {!followup && (
              <button type="button" onClick={() => setAsking(false)} disabled={pending}>
                Скасувати
              </button>
            )}
            <button
              className="primary"
              aria-label="Надіслати"
              title="Надіслати через бота"
              disabled={pending || !question.trim()}
            >
              <Icon name="telegram" />
              {!followup && "Надіслати"}
            </button>
          </div>
          {error && <p role="alert">{error}</p>}
        </form>
      )}
    </section>
  );
}
function Details({ r, after }: { r: Ticket; after: () => void }) {
  const { jobs, related, write, pending, close, viewJob, dispatcher } = useDesk();
  const [error, report] = useState("");
  const matches = candidates(r, jobs);
  const [form, showForm] = useState(false);
  const [confirmLink, chooseLink] = useState<number | null>(null);
  const linked = r.job;
  async function attach(j: Job) {
    try {
      await write("works/" + j.id + "/requests", { requestIds: [r.id] });
      after();
    } catch (e) {
      report(problem(e));
    }
  }
  return (
    <article className="details">
      <div className="topline">
        <button className="back" onClick={close} aria-label="До списку заявок">
          <Icon name="close" />
        </button>
        <span>Заявка {requestCode(r)}</span>
        <small>
          {dateText(r.date)} о {r.time}
        </small>
        <Badge r={r} />
      </div>
      <div className="subject">
        <div>
          <div className="kind">
            <Icon name={systems[r.system].icon} />
            {systems[r.system].name}
          </div>
          <h2 id="subject">{r.title}</h2>
          <p>
            <Icon name="pin" />
            {fullAddress(r)}
          </p>
        </div>
        <Drawing system={r.system} />
      </div>
      <section className="body">
        {r.detail.trim().replace(/[.!?]$/, "") !== r.title && (
          <>
            <h3>Повідомлення мешканця</h3>
            <p className="message">{r.detail}</p>
          </>
        )}

        <ResidentContact key={r.id} r={r} />
        {linked ? (
          <div className="success" role="status">
            <h3>
              <Icon name="check" />
              Пов’язана робота
            </h3>
            <JobInfo job={linked} />
            <p>Пов’язаних заявок · {related(linked).length}</p>
            {dispatcher && linked.status === "in_review" && (
              <button className="primary" onClick={() => viewJob(linked)}>
                Перевірити результат
              </button>
            )}
          </div>
        ) : (
          dispatcher &&
          (form ? (
            <Editor
              base={r}
              submit={() => {
                showForm(false);
                after();
              }}
              cancel={() => showForm(false)}
            />
          ) : (
            <>
              {!!matches.length && (
                <div className="hint">
                  <h3>
                    <Icon name="link" />
                    Можливо, ця проблема вже в роботі
                  </h3>
                  {matches.map(({ job, score }) => (
                    <div key={job.id} className="option">
                      <p>
                        {score === 2
                          ? "Збігаються адреса, система й під’їзд №" + r.entrance + "."
                          : "Збігаються адреса й система."}
                      </p>
                      <JobInfo job={job} />
                      {confirmLink === job.id ? (
                        <>
                          <p>Прив’язати заявку {requestCode(r)} до роботи {jobCode(job)}?</p>
                          <div className="actions">
                            <button className="primary" disabled={pending} onClick={() => attach(job)}>
                              Підтвердити прив’язування
                            </button>
                            <button className="outline" disabled={pending} onClick={() => chooseLink(null)}>
                              Скасувати
                            </button>
                          </div>
                        </>
                      ) : (
                        <button className="primary" disabled={pending} onClick={() => chooseLink(job.id)}>
                          <Icon name="link" />
                          {matches.length > 1 ? "Прив’язати до " + jobCode(job) : "Прив’язати"}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
              {error && <p role="alert">{error}</p>}
              <div className="actions">
                <button
                  className={matches.length ? "outline" : "primary"}
                  onClick={() => showForm(true)}
                >
                  <Icon name="plus" />
                  {matches.length ? "Створити окрему роботу" : "Створити роботу"}
                </button>
              </div>
            </>
          ))
        )}
      </section>
    </article>
  );
}
function Board({ items, open }: { items: Ticket[]; open: (id: number) => void }) {
  const { jobs } = useDesk();
  const [lane, setLane] = useState(0);
  const groups = stages.map((_, index) => items.filter((r) => stage(r) === index));
  const current = groups[lane]?.length
    ? lane
    : Math.max(
        0,
        groups.findIndex((g) => g.length),
      );
  return (
    <>
      <div className="lanePicker">
        {stages.map((s, i) => (
          <button
            key={s}
            disabled={!groups[i]!.length}
            aria-pressed={current === i}
            onClick={() => setLane(i)}
          >
            {s} <b>{groups[i]!.length}</b>
          </button>
        ))}
      </div>
      <div className="lanes">
        {groups.map((group, i) => (
          <section key={i} className={"lane s" + i + (current === i ? " current" : "")}>
            <h2>
              {stages[i]} <small>{group.length}</small>
            </h2>
            {group.map((r) => (
              <button key={r.id} className="card" onClick={() => open(r.id)}>
                <span className="line">
                  <span className="kind">
                    <Tile system={r.system} />
                    {systems[r.system].short}
                  </span>
                  <small>{requestCode(r)}</small>
                </span>
                <strong>{r.title}</strong>
                <span className="sub">
                  {address(r)}
                  <br />
                  {r.entrance ? "Під’їзд №" + r.entrance : "Увесь будинок"}
                </span>
                <span className="cardFoot">
                  {r.job ? (
                    <span className="tech">
                      <span className="avatar">{initials(r.job.tech)}</span>
                      {r.job.tech}
                    </span>
                  ) : matchFor(r, jobs) ? (
                    <span className="similar">
                      <Icon name="link" />Є збіг
                    </span>
                  ) : (
                    <span>Не прив’язано</span>
                  )}
                  <small>
                    <Icon name="clock" />
                    {r.date !== day() && dateText(r.date) + " "}
                    {r.time}
                  </small>
                </span>
              </button>
            ))}
            {!group.length && <p className="empty">Немає заявок</p>}
          </section>
        ))}
      </div>
    </>
  );
}

function AddressBar({
  home,
  items,
  chooseHome,
}: {
  home: number;
  items: (Job | Ticket)[];
  chooseHome: (id: number) => void;
}) {
  const { homes, dispatcher } = useDesk();
  const places = [
    { id: -1, label: "Усі будинки" },
    ...homes
      .filter((h) => dispatcher || items.some((t) => t.home === h.id))
      .map((h) => ({ id: h.id, label: h.address })),
  ];
  const count = (id: number) => (id === -1 ? items.length : items.filter((r) => r.home === id).length);
  return (
    <div className="addresses">
      <div className="places" role="group" aria-label="Адреса будинку">
        {places.map(({ id, label }) => (
          <button key={id} aria-pressed={home === id} onClick={() => chooseHome(id)}>
            <Icon name={id === -1 ? "buildings" : "house"} />
            {label}
            <b>{count(id)}</b>
          </button>
        ))}
      </div>
      <label className="homePicker">
        <Icon name="buildings" />
        <select
          value={home}
          aria-label="Адреса будинку"
          onChange={(e) => chooseHome(Number(e.target.value))}
        >
          {places.map(({ id, label }) => (
            <option key={id} value={id}>
              {label} · {count(id)}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

function JobDetail({ job }: { job: Job }) {
  const { dispatcher, show, related } = useDesk();
  const children = related(job);
  return (
    <>
      <div className="subject">
        <div>
          <div className="kind">
            <Icon name={systems[job.system].icon} />
            {systems[job.system].name}
          </div>
          <h2>{job.title}</h2>
          <p>
            <Icon name="pin" />
            {fullAddress(job)}
          </p>
        </div>
        <Drawing system={job.system} />
      </div>
      <section className="body">
        <div className="line">
          <span className={"badge s" + job.stage}>{stages[job.stage]}</span>
          <strong>
            {dateText(job.date)} о {job.time}
          </strong>
        </div>
        {dispatcher && (
          <button className="personLink" onClick={() => show({ kind: "person", id: job.technicianId })}>
            <span className="avatar">{initials(job.tech)}</span>
            {job.tech}
            <Icon name="arrow" />
          </button>
        )}
        <WorkActions job={job} />
        <h3 className="blockTitle">Пов’язані заявки · {children.length}</h3>
        {children.length ? (
          children.map((t) => (
            <Row key={t.id} r={t} compact onClick={() => show({ kind: "ticket", id: t.id })} />
          ))
        ) : (
          <p>Планова робота без заявок мешканців.</p>
        )}
        <History job={job} />
      </section>
    </>
  );
}
function Team() {
  const { people, jobs, show } = useDesk();
  const [query, set] = useState("");
  const list = people.filter((t) =>
    [t.name, ...t.specialties.map((key) => systems[key].name)]
      .join(" ")
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  return (
    <section className="directory">
      <div className="pageTitle">
        <h1>Майстри</h1>
        <div className="search">
          <Icon name="search" />
          <input
            type="search"
            value={query}
            onChange={(e) => set(e.target.value)}
            placeholder="Ім’я або спеціалізація"
            aria-label="Пошук майстра"
          />
        </div>
        <button
          className="primary"
          onClick={() => {
            set("");
            show({ kind: "person" });
          }}
        >
          <Icon name="plus" />
          Додати майстра
        </button>
      </div>
      <div className="roster">
        {list.map((t) => {
          const personal = jobs.filter((j) => j.technicianId === t.id);
          return (
            <button key={t.id} onClick={() => show({ kind: "person", id: t.id })}>
              <span className="staffName">
                <span className="avatar">{initials(t.name)}</span>
                <span>
                  <strong>{t.name}</strong>
                  <small>
                    {t.specialties.map((key) => systems[key].name).join(", ") ||
                      "Спеціалізації не вказано"}
                  </small>
                </span>
              </span>
              <span className={"badge " + (t.available ? "s2" : "s0")}>
                {t.available ? "Доступний для нових робіт" : "Тимчасово недоступний"}
              </span>
              <span className="load">
                {stages.slice(1, 4).map((s, i) => (
                  <span key={s}>
                    <b>{personal.filter((j) => j.stage === i + 1).length}</b>
                    {s}
                  </span>
                ))}
              </span>
              {personal.some((j) => j.status === "revisit_requested") && (
                <span className="badge s5">
                  Потрібен повторний виїзд ·{" "}
                  {personal.filter((j) => j.status === "revisit_requested").length}
                </span>
              )}
              <span className="line">
                Переглянути роботи <Icon name="go" />
              </span>
            </button>
          );
        })}
      </div>
      {!list.length && <p className="empty">Майстрів не знайдено</p>}
    </section>
  );
}

function Modal({ panel, after }: { panel: Panel; after: () => void }) {
  const { items, jobs, panels, close, stack } = useDesk();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  const ticket = panel.kind === "ticket" && items.find((t) => t.id === panel.id);
  const job = panel.kind === "job" && jobs.find((j) => j.id === panel.id);
  const title = job
    ? "Робота " + jobCode(job)
    : panel.kind === "telegram"
      ? "Підключення Telegram"
      : panel.kind === "person"
        ? panel.id
          ? "Профіль майстра"
          : "Новий майстер"
        : panel.kind === "plan"
          ? "Планова робота"
          : "Заявка";
  return (
    <dialog
      ref={ref}
      className={panel.kind === "telegram" ? "telegramDialog" : undefined}
      aria-label={title}
      onCancel={close}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      {ticket ? (
        <Details r={ticket} after={after} />
      ) : (
        <article className="details">
          <div className="topline">
            <button
              className="back"
              onClick={close}
              aria-label={panels.length > 1 ? "Назад" : "Закрити"}
            >
              <Icon name="close" />
            </button>
            {title}
          </div>
          {job ? (
            <JobDetail job={job} />
          ) : panel.kind === "person" ? (
            <PersonDetail id={panel.id} />
          ) : panel.kind === "telegram" ? (
            <Telegram />
          ) : panel.kind === "plan" ? (
            <div className="body planBody">
              <Editor
                initialHome={panel.home}
                submit={(id) => {
                  after();
                  stack([{ kind: "job", id }]);
                }}
                cancel={close}
              />
            </div>
          ) : (
            <p className="empty">Запис більше недоступний</p>
          )}
        </article>
      )}
    </dialog>
  );
}
function Workspace({ view }: { view: View }) {
  const { dispatcher, people, items, jobs, show, panels, related, viewJob } = useDesk();
  const [home, setHome] = useState(-1);
  const [requestSearch, searchRequests] = useState(emptySearch);
  const [workSearch, searchJobs] = useState({ ...emptySearch, sort: "asc" });
  const [tab, choose] = useState(0);
  const [selected, select] = useState<number | null>(null);
  const [small, setSmall] = useState(window.matchMedia("(max-width:860px)").matches);
  useEffect(() => {
    const mq = window.matchMedia("(max-width:860px)");
    const resize = () => setSmall(mq.matches);
    mq.addEventListener("change", resize);
    return () => mq.removeEventListener("change", resize);
  }, []);
  const work = view === "works",
    board = view === "board";
  const search = work ? workSearch : requestSearch;
  function update(s: Search) {
    if (work) searchJobs(s);
    else {
      searchRequests(s);
      select(null);
      if (s.filter.state) choose(0);
    }
  }
  const inHome = (r: Ticket | Job) => home === -1 || r.home === home;
  const filtered = items
    .filter((r) => inHome(r) && matches(r, requestSearch))
    .sort((a, b) => compare(a, b, requestSearch.sort));
  const options = [filtered, filtered.filter((r) => !r.job), filtered.filter((r) => r.job)];
  const list = options[tab]!;
  const active = list.find((t) => t.id === selected) ?? list[0];
  // Keep the open ticket stable when a new request arrives during editing.
  useEffect(() => {
    if (!small && view === "queue" && active && active.id !== selected) select(active.id);
  }, [small, view, active?.id, selected]);
  const jobList = jobs
    .filter((j) => inHome(j) && matches(j, workSearch, related(j)))
    .sort((a, b) => compare(a, b, workSearch.sort));
  const open = (id: number) => {
    select(id);
    if (small || board) show({ kind: "ticket", id });
  };
  function reset() {
    update({ ...emptySearch, sort: work ? "asc" : "desc" });
    setHome(-1);
    choose(0);
  }
  function after() {
    choose(0);
    if (work) searchJobs({ ...emptySearch, sort: workSearch.sort });
    if (requestSearch.filter.state || requestSearch.filter.tech || requestSearch.query)
      searchRequests({
        ...requestSearch,
        query: "",
        filter: { ...requestSearch.filter, state: "", tech: "" },
      });
  }
  const empty = (
    <div className="empty">
      {work && !jobs.length
        ? dispatcher
          ? "Робіт ще немає"
          : "Вам ще не призначили робіт"
        : !work && !items.length
          ? "Заявок ще немає"
          : "Нічого не знайдено"}
      <button onClick={reset}>Скинути фільтри</button>
    </div>
  );
  const controls = (
    <Controls
      key={work ? "works" : "requests"}
      works={work}
      value={search}
      update={update}
      people={people}
    />
  );
  const order = <Sort works={work} value={search} update={update} />;
  const panel = panels.at(-1);
  return (
    <main className="shell workspace">
      <div className="workspaceView" key={view}>
        {view === "team" ? (
          <Team />
        ) : (
          <>
            <AddressBar
              items={work ? jobs : items}
              home={home}
              chooseHome={(id) => {
                setHome(id);
                select(null);
              }}
            />
            {work ? (
              <section className="jobs">
                <div className="pageTitle">
                  <h1>{dispatcher ? "Роботи" : "Мої роботи"}</h1>
                  {dispatcher && (
                    <button
                      className="primary"
                      onClick={() => show({ kind: "plan", home: home > 0 ? home : undefined })}
                    >
                      <Icon name="plus" />
                      Планова робота
                    </button>
                  )}
                </div>
                <div className="workTools">
                  {controls}
                  {order}
                </div>
                {jobList.length ? (
                  <div className="jobList">
                    <div className="columnTitles">
                      <span>Робота / Адреса</span>
                      <span>Виїзд</span>
                      <span>Майстер</span>
                      <span>Заявки</span>
                      <span>Етап</span>
                    </div>
                    {jobList.map((j) => (
                      <button key={j.id} className="workLine" onClick={() => viewJob(j)}>
                        <span className="workName">
                          <Tile system={j.system} />
                          <span>
                            <small>{jobCode(j)}</small>
                            <strong>{j.title}</strong>
                            <small>{fullAddress(j)}</small>
                          </span>
                        </span>
                        <span className="visit">
                          {dateText(j.date)}
                          <small>{j.time}</small>
                        </span>
                        <span className="tech">
                          <span className="avatar">{initials(j.tech)}</span>
                          {j.tech}
                        </span>
                        <span className="references">
                          {related(j).map((t) => (
                            <span key={t.id}>{requestCode(t)}</span>
                          ))}
                          {!related(j).length && "Без заявок"}
                        </span>
                        <span className={"badge s" + j.stage}>{stages[j.stage]}</span>
                        <Icon name="arrow" />
                      </button>
                    ))}
                  </div>
                ) : (
                  empty
                )}
              </section>
            ) : board ? (
              <>
                <div className="boardTools">
                  <h1>Заявки</h1>
                  <ViewToggle view={view} />
                  {controls}
                  {order}
                </div>
                {!!tab && (
                  <button className="clearFilter" onClick={() => choose(0)}>
                    {filters[tab]} · {list.length}
                    <Icon name="close" />
                  </button>
                )}
                {list.length ? <Board items={list} open={open} /> : empty}
              </>
            ) : (
              <div className="inbox">
                <aside>
                  <div className="heading">
                    <h1>Заявки</h1>
                    <ViewToggle view={view} />
                  </div>
                  {controls}
                  <div className="tabs">
                    {filters.map((label, i) => (
                      <button
                        key={i}
                        aria-pressed={tab === i}
                        onClick={() => {
                          choose(i);
                          select(null);
                        }}
                      >
                        {label} <small>{options[i]!.length}</small>
                      </button>
                    ))}
                  </div>
                  <div className="sortLine">
                    <small>Знайдено · {list.length}</small>
                    {order}
                  </div>
                  <div className="rows" key={JSON.stringify([home, requestSearch, tab])}>
                    {list.length
                      ? list.map((t) => (
                          <Row
                            key={t.id}
                            r={t}
                            compact={home >= 0}
                            selected={!small && active === t}
                            onClick={() => open(t.id)}
                          />
                        ))
                      : empty}
                  </div>
                </aside>
                {!small &&
                  (active ? (
                    <Details key={active.id} r={active} after={after} />
                  ) : (
                    <div className="blank">Виберіть заявку</div>
                  ))}
              </div>
            )}
          </>
        )}
      </div>
      {panel && <Modal panel={panel} key={panels.length + panel.kind} after={after} />}
    </main>
  );
}

function Cabinet({ data, session }: { data: Data; session: Session }) {
  const model = useModel(data, session);
  const [route, go] = useState(currentView);
  const view = model.dispatcher ? route : "works";
  const [error, report] = useState("");
  useEffect(() => {
    const change = () => {
      go(currentView());
      model.stack([]);
      window.scrollTo(0, 0);
    };
    window.addEventListener("hashchange", change);
    return () => window.removeEventListener("hashchange", change);
  }, []);
  useEffect(() => {
    document.title = (model.dispatcher ? names[view] : "Мої роботи") + " · Будсервіс";
  }, [view, model.dispatcher]);
  return (
    <Desk.Provider value={model}>
      <div className={view}>
        <Header
          view={view}
          exit={async () => {
            try {
              await session.write("auth/logout", {});
            } catch (e) {
              report(problem(e));
            }
          }}
        />
        {(error || session.error) && (
          <p className="warning" role="alert">
            {error || session.error}{" "}
            <button
              onClick={() => {
                report("");
                void session.refresh();
              }}
            >
              Оновити
            </button>
          </p>
        )}
        <Workspace view={view} />
      </div>
    </Desk.Provider>
  );
}
function Journal() {
  const session = useSession();
  if (session.state === null) return <Login session={session} />;
  if (!session.state)
    return (
      <div className="signedOut">
        <section>
          {session.error ? (
            <>
              <p role="alert">{session.error}</p>
              <button className="primary" onClick={session.refresh}>
                Повторити
              </button>
            </>
          ) : (
            "Завантажуємо кабінет…"
          )}
        </section>
      </div>
    );
  return <Cabinet key={session.state.user.id} data={session.state} session={session} />;
}
createRoot(document.getElementById("root")!).render(<Journal />);
