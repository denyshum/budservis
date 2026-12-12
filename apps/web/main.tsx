import { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import { Icon } from "./Icon";
import { Search } from "./Search";
import { House, type View } from "./House";
import { Summary, Details } from "./Notices";
import { useClock, useWorks, type Building } from "./publicApi";
import { keys, systems } from "./services";
import { prioritize } from "./works";
import { telegramBotUrl } from "./telegram";
import "./style.css";
import "./house.css";

const answers = [
  [
    "Як читати схему будинку?",
    "Це умовна модель. Позначки показують інженерні системи, а не розташування квартир. Число поруч із системою означає кількість активних оголошень за вашою адресою. Під’їзд указано в деталях кожної роботи.",
  ],
  [
    "Як дізнатися, коли відновлять послугу?",
    "Введіть частину адреси і виберіть будинок. Торкніться виділеної позначки або повідомлення під адресою, щоб переглянути деталі. Якщо відомо, коли відновлять послугу, ви побачите час за Києвом.",
  ],
  [
    "Що робити, якщо адреси немає у списку?",
    "Спробуйте ввести лише частину назви вулиці без номера. Якщо збігів немає, уточніть в управителя, хто обслуговує ваш будинок.",
  ],
  [
    "Як повідомити про несправність?",
    "Зверніться до диспетчера за контактами, які надав управитель будинку. Вкажіть адресу, під’їзд, поверх і опишіть, що сталося.",
    "report",
  ],
  ["Чи потрібен обліковий запис?", "Ні. Повідомлення за адресою відкриті для всіх."],
];
function Accordion({ items }: { items: string[][] }) {
  return (
    <>
      {items.map(([title, body, id]) => (
        <details key={title} id={id}>
          <summary>{title}</summary>
          <p>{body}</p>
        </details>
      ))}
    </>
  );
}

function TelegramLink({ onClick }: { onClick?: () => void }) {
  return (
    <a
      className="telegram"
      onClick={onClick}
      href={telegramBotUrl && telegramBotUrl + "?start=report"}
      aria-disabled={telegramBotUrl ? undefined : true}
      target="_blank"
      rel="noopener noreferrer"
      title={telegramBotUrl ? "Відкрити бота «Будсервісу» в Telegram" : "Посилання на бота ще не налаштовано"}
    >
      <Icon name="telegram" />
      Подати заявку
    </a>
  );
}

function Brand() {
  return (
    <a href="#top" className="brand">
      <svg width="42" height="42" viewBox="0 0 42 42" aria-hidden="true">
        <path d="M2 36V18L21 3l19 15v18H27V23a6 6 0 0 0-12 0v13Z" fill="currentColor" />
      </svg>
      Будсервіс
    </a>
  );
}
function focusAddress() {
  const input = document.getElementById("address");
  input?.focus({ preventScroll: true });
  if (input && input.getBoundingClientRect().top < 12) input.scrollIntoView({ block: "center" });
}
function Header() {
  const [menu, setMenu] = useState(false);
  const header = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!menu) return;
    function outside(e: PointerEvent) {
      if (!header.current?.contains(e.target as Node)) setMenu(false);
    }
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [menu]);
  return (
    <header
      id="top"
      ref={header}
      onKeyDown={(e) => {
        if (e.key === "Escape") setMenu(false);
      }}
    >
      <div className="wrap bar">
        <div onClick={() => setMenu(false)}>
          <Brand />
        </div>
        <nav className={menu ? "visible" : ""} onClick={() => setMenu(false)}>
          <a href="#about">Про компанію</a>
          <a href="#services">Послуги</a>
          <a href="#steps">Як ми працюємо</a>
          <a href="#help">Мешканцям</a>
        </nav>
        <TelegramLink onClick={() => setMenu(false)} />
        <button className="menu" aria-label="Меню" aria-expanded={menu} onClick={() => setMenu(!menu)}>
          <Icon name={menu ? "close" : "menu"} />
        </button>
      </div>
    </header>
  );
}
const steps = [
  [
    "Приймаємо звернення",
    "Диспетчер уточнює адресу, під’їзд і характер несправності. Перевіряє, чи вже працює над нею майстер.",
  ],
  [
    "Плануємо виїзд",
    "Майстер отримує завдання. Якщо потрібне відключення, час робіт можна перевірити за адресою.",
  ],
  [
    "Перевіряємо результат",
    "Майстер описує виконану роботу. Диспетчер перевіряє результат і за потреби призначає повторний виїзд.",
  ],
];
function Company() {
  return (
    <section className="company" id="about">
      <div className="wrap">
        <div className="portrait" role="img" aria-label="Майстер перевіряє обладнання теплопункту" />
        <div>
          <h2>Про Будсервіс</h2>
          <p>
            Ми відповідаємо за спільні інженерні системи в багатоквартирних будинках. Обслуговуємо ліфти,
            теплові пункти, водопровід та електромережі від щитової до освітлення у під’їзді.
          </p>
          <h3 id="steps">Як ми працюємо</h3>
          <ol>
            {steps.map(([title, body]) => (
              <li key={title}>
                <b>{title}</b>
                <p>{body}</p>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}

function App() {
  const [building, select] = useState<Building | null>(null);
  const [view, open] = useState<View | null>(null);
  const now = useClock();
  const resource = useWorks(building?.id);
  const info = {
    ...resource,
    address: building?.address,
    items: resource.items && prioritize(resource.items, now),
    now,
    open,
  };
  useEffect(() => {
    const target = document.getElementById(location.hash.slice(1));
    if (target instanceof HTMLDetailsElement) target.open = true;
    target?.scrollIntoView();
  }, []);
  return (
    <>
      <Header />
      <main>
        <section className="park">
          <div className="wrap">
            <h1>
              Як справи <span>вдома?</span>
            </h1>
            <label htmlFor="address">Перевірте роботи й відключення за адресою</label>
            <Search selected={building} select={select} />
            <Summary info={info} />
            <House info={info} />
          </div>
        </section>
        <section id="services" className="wrap services">
          <h2>Що ми обслуговуємо</h2>
          <div className="systems">
            {keys.map((key) => {
              const system = systems[key];
              return (
                <button key={key} onClick={() => open(key)} aria-haspopup="dialog">
                  <Icon name={system.icon} />
                  <b>{system.name}</b>
                  <Icon name="up" />
                </button>
              );
            })}
          </div>
        </section>
        <Company />
        <section id="help" className="wrap help">
          <h2>Мешканцям</h2>
          <div>
            <Accordion items={answers} />
          </div>
        </section>
      </main>
      <footer>
        <div className="wrap">
          <Brand />
          <button onClick={focusAddress}>Мій будинок</button>
          <a href="#services">Послуги</a>
          <a href="#help">Мешканцям</a>
          <TelegramLink />
          <a href="#top">Нагору ↑</a>
        </div>
      </footer>
      {view !== null && (
        <Details info={info} view={view} close={() => open(null)} search={focusAddress} />
      )}
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
