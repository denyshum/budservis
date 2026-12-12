import { useState } from "react";
import { Icon } from "./Icon";
import { keys, systems } from "./services";
import {
  stages,
  dateText,
  day,
  jobCode,
  requestCode,
  type Job,
  type Ticket,
  type Person,
} from "./tickets";
import type { System } from "./publicApi";

export type Criteria = { systems: System[]; from: string; to: string; tech: string; state: string };
export const none: Criteria = { systems: [], from: "", to: "", tech: "", state: "" };
export const emptySearch = { query: "", sort: "desc", filter: none };
export type Search = typeof emptySearch;
const normal = (s: string) =>
  s
    .toLowerCase()
    .replace(/[’'ʼ]/g, "")
    .replace(/№\s*/g, "")
    .replace(/([зр])\s*-\s*(\d)/g, "$1$2");
export function matches(r: Ticket | Job, search: Search, related: Ticket[] = []) {
  const { systems: selected, from, to, tech, state } = search.filter;
  const job = "stage" in r ? r : r.job;
  if (
    (selected.length && !selected.includes(r.system)) ||
    (from && r.date < from) ||
    (to && r.date > to) ||
    (tech && String(job?.technicianId) !== tech) ||
    (state && String(job?.stage ?? 0) !== state)
  )
    return false;
  const text = normal(
    [
      r.title,
      r.asset,
      r.address,
      r.entrance ? "під’їзд " + r.entrance : "увесь будинок",
      systems[r.system].name,
      systems[r.system].short,
      "detail" in r
        ? r.detail + " заявка " + requestCode(r)
        : related.map((t) => requestCode(t) + " " + t.title + " " + t.detail).join(" "),
      job && "робота " + jobCode(job),
      job?.tech,
      job?.title,
      stages[job?.stage ?? 0],
      dateText(r.date),
      r.date,
      r.time,
    ].join(" "),
  );
  return normal(search.query.trim())
    .split(/\s+/)
    .every((term) => text.includes(term));
}
export function compare(a: Ticket | Job, b: Ticket | Job, sort: string) {
  const stamp = (r: Ticket | Job) => r.date + "T" + r.time;
  const date = stamp(a).localeCompare(stamp(b)) || a.id - b.id;
  if (sort === "address") return a.address.localeCompare(b.address, "uk") || -date;
  if (sort === "title") return a.title.localeCompare(b.title, "uk") || -date;
  return sort === "asc" ? date : -date;
}
export function Controls({
  works = false,
  value,
  update,
  people,
}: {
  works?: boolean;
  value: Search;
  update: (next: Search) => void;
  people: Person[];
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(none);
  const { filter: f } = value;
  const chips: { label: string; clear: () => void }[] = [];
  function patch(data: Partial<Criteria>) {
    update({ ...value, filter: { ...f, ...data } });
  }
  for (const s of f.systems)
    chips.push({
      label: systems[s].short,
      clear: () => patch({ systems: f.systems.filter((k) => k !== s) }),
    });
  if (f.tech)
    chips.push({
      label: people.find((t) => String(t.id) === f.tech)?.name ?? "Майстер",
      clear: () => patch({ tech: "" }),
    });
  if (f.state) chips.push({ label: stages[Number(f.state)]!, clear: () => patch({ state: "" }) });
  if (f.from || f.to)
    chips.push({
      label:
        f.from === f.to
          ? dateText(f.from)
          : [f.from && "від " + dateText(f.from), f.to && "до " + dateText(f.to)]
              .filter(Boolean)
              .join(" "),
      clear: () => patch({ to: "", from: "" }),
    });
  return (
    <div className="controls">
      <div className="toolrow">
        <div className="search">
          <Icon name="search" />
          <input
            aria-label="Пошук"
            type="search"
            placeholder={works ? "Робота, заявка, адреса…" : "Адреса, опис або номер…"}
            value={value.query}
            onChange={(e) => update({ ...value, query: e.target.value })}
          />
        </div>
        <button
          className="filterOpen"
          onClick={() => {
            setDraft(f);
            setOpen(true);
          }}
          aria-haspopup="dialog"
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            aria-hidden="true"
          >
            <path d="M2 7h4m6 0h10M2 17h10m6 0h4" />
            <circle cx="9" cy="7" r="3" />
            <circle cx="15" cy="17" r="3" />
          </svg>
          Фільтри{chips.length > 0 && " · " + chips.length}
        </button>
      </div>
      {chips.length > 0 && (
        <div className="chips">
          {chips.map((c) => (
            <button key={c.label} onClick={c.clear}>
              {c.label}
              <Icon name="close" />
            </button>
          ))}
          <button onClick={() => update({ ...value, filter: none })}>Скинути</button>
        </div>
      )}
      {open && (
        <dialog
          className="filtersPanel"
          aria-label="Фільтри"
          ref={(el) => {
            if (el && !el.open) el.showModal();
          }}
          onCancel={() => setOpen(false)}
          onClick={(e) => {
            if (e.target === e.currentTarget) setOpen(false);
          }}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              update({ ...value, filter: draft });
              setOpen(false);
            }}
          >
            <div className="heading">
              <h2>Фільтри</h2>
              <button
                className="back"
                type="button"
                aria-label="Закрити фільтри"
                onClick={() => setOpen(false)}
              >
                <Icon name="close" />
              </button>
            </div>
            <h3>Системи</h3>
            <div className="checks">
              {keys.map((s) => (
                <label key={s}>
                  <input
                    type="checkbox"
                    checked={draft.systems.includes(s)}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        systems: e.target.checked
                          ? [...draft.systems, s]
                          : draft.systems.filter((t) => t !== s),
                      })
                    }
                  />
                  <Icon name={systems[s].icon} />
                  {systems[s].short}
                </label>
              ))}
            </div>
            <h3>{works ? "Дата виїзду" : "Дата звернення"}</h3>
            <div className="shortcuts">
              {[0, -1, works ? 1 : -6].map((i) => (
                <button
                  type="button"
                  key={i}
                  onClick={() => setDraft({ ...draft, from: day(i), to: day(i === -6 ? 0 : i) })}
                >
                  {i === -6 ? "За 7 днів" : dateText(day(i))}
                </button>
              ))}
            </div>
            <div className="dates">
              <label>
                Від
                <input
                  type="date"
                  value={draft.from}
                  onChange={(e) => setDraft({ ...draft, from: e.target.value })}
                />
              </label>
              <label>
                До
                <input
                  type="date"
                  min={draft.from}
                  value={draft.to}
                  onChange={(e) => setDraft({ ...draft, to: e.target.value })}
                />
              </label>
            </div>
            {(!works || people.length > 1) && (
              <label>
                Майстер
                <select
                  value={draft.tech}
                  onChange={(e) => setDraft({ ...draft, tech: e.target.value })}
                >
                  <option value="">Усі майстри</option>
                  {people.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label>
              Етап
              <select
                value={draft.state}
                onChange={(e) => setDraft({ ...draft, state: e.target.value })}
              >
                <option value="">Усі етапи</option>
                {stages.map(
                  (name, i) =>
                    (!works || i > 0) && (
                      <option key={i} value={i}>
                        {name}
                      </option>
                    ),
                )}
              </select>
            </label>
            <div className="actions">
              <button type="submit" className="primary">
                Застосувати
              </button>
              <button type="button" className="outline" onClick={() => setDraft(none)}>
                Скинути
              </button>
            </div>
          </form>
        </dialog>
      )}
    </div>
  );
}
export function Sort({
  value,
  update,
  works = false,
}: {
  value: Search;
  update: (next: Search) => void;
  works?: boolean;
}) {
  return (
    <label className="order">
      <Icon name="sort" />
      <select
        aria-label="Сортування"
        value={value.sort}
        onChange={(e) => update({ ...value, sort: e.target.value })}
      >
        <option value="desc">{works ? "Пізніші виїзди" : "Спочатку новіші"}</option>
        <option value="asc">{works ? "Раніші виїзди" : "Спочатку давніші"}</option>
        <option value="address">За адресою</option>
        <option value="title">За назвою</option>
      </select>
    </label>
  );
}
