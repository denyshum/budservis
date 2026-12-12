import { useEffect, useState, type FormEvent } from "react";
import { createRoot } from "react-dom/client";
import { roleLabels, statusLabels, systemLabels, type Building, type Profile,
  type PublicWork, type StaffWork } from "../../shared/domain";
import "./style.css";

async function api<T>(path: string, data?: unknown): Promise<T> {
  const response = await fetch("/api/" + path, data === undefined ? {} : {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data),
  });
  if (response.status === 204) return undefined as T;
  const body = await response.json();
  if (!response.ok) throw new Error(body.error.message);
  return body;
}
const clock = new Intl.DateTimeFormat("uk-UA", {
  day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Kyiv",
});
const date = (value: string) => clock.format(new Date(value));

function PublicPage() {
  const [buildings, setBuildings] = useState<Building[]>([]);
  const [id, setId] = useState<number>();
  const [works, setWorks] = useState<PublicWork[]>();
  const [error, setError] = useState("");
  useEffect(() => {
    api<{ items: Building[] }>("public/buildings").then(({ items }) => {
      setBuildings(items);
      setId(items[0]?.id);
      if (!items.length) setError("Будинків поки немає.");
    }).catch(() => setError("Не вдалося завантажити будинки."));
  }, []);
  useEffect(() => {
    if (!id) return;
    let active = true;
    setError("");
    api<{ items: PublicWork[] }>("public/works?buildingId=" + id)
      .then(({ items }) => { if (active) setWorks(items); })
      .catch(() => { if (active) setError("Не вдалося завантажити роботи."); });
    return () => { active = false; };
  }, [id]);
  return <>
    <section className="hero">
      <h1>Роботи та перебої</h1>
      <label>Адреса будинку
        <select value={id ?? ""} disabled={!buildings.length}
          onChange={event => { setWorks(undefined); setId(Number(event.target.value)); }}>
          {buildings.map(b => <option value={b.id} key={b.id}>{b.address}</option>)}
        </select>
      </label>
    </section>
    <section aria-live="polite">
      <h2>Оголошення для мешканців</h2>
      {error || (!works ? "Завантаження…" : !works.length ? "Оприлюднених робіт немає." :
        works.map(w => <article key={w.id}>
          <span className={w.status}>{statusLabels[w.status]}</span>
          <small>{systemLabels[w.system]} · {w.entrance ? "Під’їзд №" + w.entrance : "Увесь будинок"}</small>
          <h3>{w.title}</h3>
          <p>Виїзд майстра · {date(w.scheduledAt)}</p>
          {w.outage && <div className="outage"><strong>Перебій</strong> · {date(w.outage.from)} — {date(w.outage.to)}</div>}
        </article>))}
    </section>
  </>;
}

function Login({ onLogin }: { onLogin: (user: Profile) => void }) {
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    try {
      const { user } = await api<{ user: Profile }>("auth/login", Object.fromEntries(new FormData(event.currentTarget)));
      onLogin(user);
    } catch (e) {
      setError(e instanceof Error && !(e instanceof TypeError) ? e.message : "Немає зв’язку із сервером.");
    } finally {
      setPending(false);
    }
  }
  return <form onSubmit={submit}>
    <h2>Вхід для працівників</h2>
    <label>Логін<input name="login" required autoComplete="username" /></label>
    <label>Пароль<input name="password" required type="password" autoComplete="current-password" /></label>
    {error && <p role="alert">{error}</p>}
    <button disabled={pending}>Увійти</button>
  </form>;
}

function Cabinet({ user }: { user: Profile }) {
  const [works, setWorks] = useState<StaffWork[]>();
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    api<{ items: StaffWork[] }>("works").then(data => setWorks(data.items))
      .catch(() => setError("Не вдалося отримати роботи. Спробуйте увійти знову."));
  }, []);
  async function link() {
    try {
      const { code } = await api<{ code: string }>("auth/telegram-code", {});
      setMessage("Протягом 10 хвилин надішліть боту в приватному чаті команду /link " + code);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Спробуйте ще раз.");
    }
  }
  return <>
    <small>{roleLabels[user.role]}</small>
    <h1>{user.name}</h1>
    {user.role === "technician" && <button onClick={link}>Прив’язати Telegram</button>}
    {message && <p role="status">{message}</p>}
    <h2>{user.role === "dispatcher" ? "Усі роботи" : "Мої роботи"}</h2>
    {error || (!works ? "Завантаження…" : !works.length ? "Робіт немає." :
      works.map(w => <article key={w.id}>
        <span className={w.status}>{statusLabels[w.status]}</span>
        <small>№{w.id} · {w.address}</small>
        <h3>{w.title}</h3>
        <p>{date(w.scheduledAt)} · {w.technician}</p>
      </article>))}
  </>;
}

function App() {
  const [user, setUser] = useState<Profile | null>(null);
  const [login, setLogin] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    api<{user: Profile}>("auth/me").then(data => setUser(data.user)).catch(() => {});
  }, []);
  async function toggle() {
    if (!user) return setLogin(!login);
    try {
      await api("auth/logout", {});
      setUser(null);
      setLogin(false);
      setError("");
    } catch {
      setError("Сеанс не завершено. Повторіть спробу.");
    }
  }
  return <>
    <header><nav>
      <strong><svg viewBox="0 0 32 32" aria-hidden="true">
        <path d="M4 27V11l12-6v22M16 14l12-5v18M1 27h30M10 14v2m0 4v2m12-6v2m0 3v1"/>
      </svg>Будсервіс</strong>
      <button onClick={toggle}>{user ? "Вийти" : login ? "До оголошень" : "Вхід для працівників"}</button>
    </nav></header>
    <main>
      {error && <p role="alert">{error}</p>}
      {user ? <Cabinet user={user} /> : login ? <Login onLogin={setUser} /> : <PublicPage />}
      <footer>Демонстраційні дані · Час за Києвом</footer>
    </main>
  </>;
}

createRoot(document.getElementById("root")!).render(<App />);
