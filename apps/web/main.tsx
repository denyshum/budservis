import { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import { Icon } from "./Icon";
import { Search } from "./Search";
import { House, type View } from "./House";
import { Summary, Details } from "./Notices";
import { useBuildings, useClock, useWorks, type Building } from "./publicApi";
import { keys, systems } from "./services";
import { prioritize } from "./works";
import { telegramBotUrl } from "./telegram";
import "./style.css";
import "./house.css";

const helpTopics = [
  {
    title: "Заявки й зв’язок із диспетчером",
    questions: [
      {
        id: "report",
        title: "Як подати заявку?",
        answer:
          "Натисніть «Подати заявку», щоб відкрити бота в Telegram. Підтвердьте будинок, виберіть категорію та опишіть проблему. Перед поданням перевірте дані. Бот надішле номер заявки.",
      },
      {
        id: "report-details",
        title: "Що вказати, щоб майстер швидше знайшов проблему?",
        answer:
          "Додайте під’їзд, поверх і точне місце. Напишіть, коли проблема почалася і як часто повторюється. Наприклад, «у другому під’їзді двері ліфта не зачиняються на п’ятому поверсі».",
      },
      {
        id: "request-status",
        title: "Де перевірити статус і час виїзду?",
        answer:
          "У боті відкрийте «Мої заявки» й виберіть потрібне звернення. Час з’явиться після призначення виїзду. Якщо потрібен повторний виїзд, у заявці буде видно, що новий час ще уточнюється.",
      },
      {
        id: "dispatcher-contact",
        title: "Як зі мною зв’яжеться диспетчер?",
        answer:
          "Диспетчер може написати через бота або в особисті повідомлення за вашим @іменем у Telegram, якщо ви його маєте. Телефон у заявці необов’язковий. Якщо запитання надійшло через бота, відповідайте на це повідомлення в чаті.",
      },
      {
        id: "report-again",
        title: "Що робити, якщо заявку закрили, а проблема залишилася?",
        answer:
          "Подайте нову заявку через бота. Вкажіть номер попередньої заявки й поясніть, що досі не працює або коли проблема повторилася.",
      },
    ],
  },
  {
    title: "Роботи й відключення в будинку",
    questions: [
      {
        id: "service-restoration",
        title: "Де дізнатися про відключення і коли відновлять послугу?",
        answer:
          "Виберіть свою адресу й відкрийте оголошення під пошуком. У деталях буде видно, чи роботи стосуються всього будинку або конкретного під’їзду. Якщо оприлюднено графік відключення, там буде вказано його початок і заплановане завершення.",
      },
      {
        id: "building-map",
        title: "Як читати схему будинку?",
        answer:
          "Позначки на схемі відповідають інженерним системам, наприклад ліфту чи опаленню. Число біля позначки показує кількість активних оголошень. Натисніть позначку, щоб переглянути роботи за цією системою та уточнити під’їзд.",
      },
      {
        id: "no-announcement",
        title: "Що робити, якщо оголошення немає, а послуга не працює?",
        answer:
          "Подайте заявку через Telegram і вкажіть, що саме не працює. У пошуку за адресою видно опубліковані оголошення, а стан вашого звернення відображається в «Моїх заявках».",
      },
      {
        id: "address-not-found",
        title: "Що робити, якщо адреса не знаходиться?",
        answer:
          "Введіть кілька літер із назви вулиці, а потім додайте номер будинку. Якщо потрібної адреси немає серед підказок, уточніть в управителя, хто обслуговує ваш будинок.",
      },
      {
        id: "building-notifications",
        title: "Як отримувати оголошення про свій будинок у Telegram?",
        answer:
          "У боті виберіть адресу й під’їзд у розділі «Мій будинок». Потім у «Сповіщеннях» увімкніть «Оголошення будинку». Для перегляду оголошень на сайті вхід не потрібен.",
      },
    ],
  },
];

function ResidentHelp() {
  return (
    <section id="help" className="wrap help" aria-labelledby="faq-title">
      <div className="helpIntro">
        <h2 id="faq-title">Поширені запитання</h2>
        <div className="helpActions">
          <TelegramLink />
          <button type="button" onClick={focusAddress}>
            <Icon name="pin" /> Перевірити адресу
          </button>
        </div>
      </div>
      <div className="helpTopics">
        {helpTopics.map(({ title, questions }) => (
          <section key={title} className="helpTopic" aria-label={title}>
            <h3>{title}</h3>
            {questions.map(({ id, title: question, answer }) => (
              <details key={id} id={id}>
                <summary>{question}</summary>
                <p>{answer}</p>
              </details>
            ))}
          </section>
        ))}
      </div>
    </section>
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
      title={
        telegramBotUrl ? "Відкрити бота «Будсервісу» в Telegram" : "Посилання на бота ще не налаштовано"
      }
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
        <div className="portrait" role="img" aria-label="Майстер оглядає тепловий пункт" />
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

const currentBuilding = () => Number(new URLSearchParams(location.search).get("building")) || null;

function App() {
  const [buildingId, chooseBuilding] = useState(currentBuilding);
  const buildings = useBuildings();
  const building = buildings.items?.find(({ id }) => id === buildingId) ?? null;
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
  function select(building: Building | null) {
    const id = building?.id ?? null;
    if (id === buildingId) return;
    const url = new URL(location.href);
    if (building) url.searchParams.set("building", String(building.id));
    else url.searchParams.delete("building");
    history.pushState(null, "", url);
    chooseBuilding(id);
  }
  useEffect(() => {
    const restore = () => chooseBuilding(currentBuilding());
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, []);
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
            <Search selected={building} select={select} buildings={buildings} />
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
        <ResidentHelp />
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
