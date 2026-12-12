import { useState, useEffect } from "react";
import { api, problem, useDesk } from "./cabinet";
import { day, instant, localInput, requestCode, displayTime, type Ticket, type Job } from "./tickets";
import { keys, systems } from "./services";
import type { System } from "./publicApi";
import { Icon } from "./Icon";
import type { workDetails } from "../../shared/workflow";

export function Editor({
  base,
  initialHome,
  submit,
  cancel,
}: {
  base?: Job | Ticket;
  initialHome?: number;
  submit: (id: number) => void;
  cancel: () => void;
}) {
  const { homes, entries, assets, people, write, pending } = useDesk();
  const edit = base && "stage" in base ? base : null;
  const ticket = base && "detail" in base ? base : null;
  const [home, setHome] = useState(base?.home ?? initialHome ?? homes[0]?.id);
  const [entrance, pick] = useState(base?.entranceId ?? 0);
  const [system, choose] = useState<System>(base?.system ?? "water");
  const [error, report] = useState("");
  const available = people.filter(
    (p) => p.id === edit?.technicianId || (p.available && p.specialties.includes(system)),
  );
  const equipment = assets.filter(
    (asset) =>
      asset.buildingId === home &&
      asset.system === system &&
      (!entrance || asset.entranceId === null || asset.entranceId === entrance),
  );
  const ticketLocation = ticket
    ? [ticket.address, ticket.entrance && "під’їзд №" + ticket.entrance, systems[ticket.system].name]
        .filter(Boolean)
        .join(" · ")
    : "";
  return (
    <form
      className="editor"
      onSubmit={async (e) => {
        e.preventDefault();
        const fields = new FormData(e.currentTarget);
        const get = (key: string) => String(fields.get(key) ?? "").trim();
        try {
          const technicianId = Number(get("tech"));
          const stamp = get("date") + "T" + get("time");
          if (edit) {
            const patch = {
              ...(stamp !== localInput(edit.scheduledAt) && { scheduledAt: instant(stamp) }),
              ...(technicianId !== edit.technicianId && { technicianId }),
            };
            if (!Object.keys(patch).length) return report("Виберіть іншого майстра або змініть час.");
            await write("works/" + edit.id, patch, "PATCH");
            submit(edit.id);
          } else {
            if (!get("title")) return report("Укажіть назву роботи.");
            const job = await write("works", {
              title: get("title"),
              technicianId,
              scheduledAt: instant(stamp),
              buildingId: home,
              entranceId: entrance || null,
              system,
              equipmentId: base?.equipmentId ?? (Number(get("asset")) || null),
              requestIds: ticket ? [ticket.id] : [],
            });
            submit(job.id);
          }
        } catch (e) {
          report(problem(e));
        }
      }}
    >
      {edit && <h3>Змінити призначення</h3>}
      {ticket && (
        <>
          <h3>Нова робота за заявкою {requestCode(ticket)}</h3>
          <p className="fieldHint">{ticketLocation}</p>
        </>
      )}
      {!edit && (
        <label>
          Назва роботи
          <input name="title" defaultValue={ticket?.title} maxLength={200} required />
        </label>
      )}
      {!base && (
        <>
          <label>
            Будинок
            <select
              required
              value={home}
              onChange={(e) => {
                setHome(Number(e.target.value));
                pick(0);
              }}
            >
              {homes.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.address}
                </option>
              ))}
            </select>
          </label>
          <div className="fields">
            <label>
              Система
              <select name="system" value={system} onChange={(e) => choose(e.target.value as System)}>
                {keys.map((s) => (
                  <option key={s} value={s}>
                    {systems[s].name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Під’їзд
              <select value={entrance} onChange={(e) => pick(Number(e.target.value))}>
                <option value="0">Увесь будинок</option>
                {entries
                  .filter((t) => t.buildingId === home)
                  .map((t) => (
                    <option key={t.id} value={t.id}>
                      №{t.number}
                    </option>
                  ))}
              </select>
            </label>
          </div>
        </>
      )}
      {ticket?.asset ? (
        <p className="inheritedAsset">
          <strong>Обладнання із заявки</strong> {ticket.asset}
        </p>
      ) : (
        !edit && (
          <label>
            <span>
              Обладнання <span className="fieldHint">· необов’язково</span>
            </span>
            <select
              key={JSON.stringify([home, entrance, system])}
              name="asset"
              disabled={!equipment.length}
            >
              <option value="">{equipment.length ? "Без уточнення" : "Немає в довіднику"}</option>
              {equipment.map((asset) => (
                <option key={asset.id} value={asset.id}>
                  {asset.name}
                  {asset.entranceId
                    ? " · під’їзд №" + entries.find((entry) => entry.id === asset.entranceId)?.number
                    : " · спільне для будинку"}
                </option>
              ))}
            </select>
            <span className="fieldHint">Довідник обладнання за будинком, системою та під’їздом.</span>
          </label>
        )
      )}
      <label>
        Майстер
        <select
          key={system}
          name="tech"
          required
          disabled={!available.length}
          defaultValue={edit?.technicianId ?? ""}
        >
          <option value="" disabled>
            Виберіть майстра
          </option>
          {available.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
              {t.id === edit?.technicianId && " · призначений зараз"}
            </option>
          ))}
        </select>
      </label>
      {!available.length && (
        <p className="fieldHint">
          Немає доступних майстрів для цієї системи. Перевірте спеціалізації та доступність у розділі
          «Майстри».
        </p>
      )}
      <div className="dates">
        <label>
          Дата виїзду
          <input
            type="date"
            name="date"
            required
            min={edit ? undefined : day()}
            defaultValue={edit?.date ?? day(1)}
          />
        </label>
        <label>
          Час за Києвом
          <input type="time" name="time" required defaultValue={edit?.time ?? "10:00"} />
        </label>
      </div>
      {error && <p role="alert">{error}</p>}
      <div className="actions">
        <button className="primary" disabled={!available.length || !homes.length || pending}>
          {edit ? "Зберегти" : "Створити роботу"}
        </button>
        <button className="outline" type="button" onClick={cancel}>
          Скасувати
        </button>
      </div>
    </form>
  );
}

type Mode = "idle" | "submit" | "request_revisit" | "revisit" | "complete" | "publish" | "edit";
export function WorkActions({ job }: { job: Job }) {
  const { dispatcher, write, pending } = useDesk();
  const [mode, set] = useState<Mode>("idle");
  const [error, report] = useState("");
  const [success, notify] = useState("");
  const [showTime, toggle] = useState(!!job.outageFrom);
  const state = job.status;
  const path = "works/" + job.id;
  function reset(next: Mode = "idle") {
    report("");
    notify("");
    set(next);
  }
  async function send(type: string, extra: Record<string, unknown> = {}) {
    try {
      await write(path + "/actions", { type, ...extra });
      reset();
      notify(
        type === "complete"
          ? "Виконання підтверджено. Роботу завершено."
          : type === "submit"
            ? "Результат передано диспетчеру."
            : type === "request_revisit"
              ? "Запит на повторний виїзд надіслано."
              : type === "revisit"
                ? "Повторний виїзд призначено."
                : "Роботу розпочато.",
      );
    } catch (e) {
      report(problem(e));
    }
  }
  const note =
    mode === "submit" || mode === "request_revisit" || (mode === "revisit" && state === "in_review");
  return (
    <div className="workflow">
      {job.result && (
        <div className="result">
          <h3>Результат роботи</h3>
          <p>{job.result}</p>
        </div>
      )}
      {job.revisitReason && (
        <div className="result">
          <h3>Причина повторного виїзду</h3>
          <p>{job.revisitReason}</p>
        </div>
      )}
      {mode === "idle" ? (
        <>
          <div className="actions">
            {dispatcher && state === "in_review" && (
              <button className="primary" disabled={pending} onClick={() => reset("complete")}>
                <Icon name="check" />
                Підтвердити виконання
              </button>
            )}
            {dispatcher && (state === "in_review" || state === "revisit_requested") && (
              <button
                className={state === "in_review" ? "outline" : "primary"}
                onClick={() => reset("revisit")}
              >
                Призначити повторний виїзд
              </button>
            )}
            {dispatcher && state === "scheduled" && (
              <button className="outline" onClick={() => reset("edit")}>
                Змінити майстра або час
              </button>
            )}
            {!dispatcher && state === "scheduled" && (
              <button className="primary" disabled={pending} onClick={() => send("start")}>
                Розпочати роботу
              </button>
            )}
            {!dispatcher && state === "in_progress" && (
              <>
                <button className="primary" onClick={() => reset("submit")}>
                  Передати на перевірку
                </button>
                <button className="outline" onClick={() => reset("request_revisit")}>
                  Потрібен повторний виїзд
                </button>
              </>
            )}
          </div>
          {dispatcher && (
            <div className="publication">
              <div>
                <span className="publicationLabel">Оголошення для мешканців</span>
                <strong>{job.publicTitle ? "Опубліковано" : "Без публічного оголошення"}</strong>
                <p>
                  {job.publicTitle ??
                    "Робота є лише в кабінеті. За потреби додайте оголошення до картки будинку."}
                </p>
                {job.outageFrom && job.outageTo && (
                  <p>
                    {displayTime(job.outageFrom)} — {displayTime(job.outageTo)}
                  </p>
                )}
              </div>
              <button
                onClick={() => {
                  toggle(!!job.outageFrom);
                  reset("publish");
                }}
              >
                {job.publicTitle ? "Редагувати оголошення" : "Додати оголошення"}
              </button>
            </div>
          )}
        </>
      ) : mode === "edit" ? (
        <Editor
          base={job}
          submit={() => {
            reset();
            notify("Призначення оновлено.");
          }}
          cancel={() => reset()}
        />
      ) : mode === "publish" ? (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            const hide = (e.nativeEvent as SubmitEvent).submitter?.getAttribute("name") === "hide";
            try {
              const publicTitle = String(data.get("publicTitle")).trim();
              if (!hide && !publicTitle) return report("Укажіть публічну назву.");
              await write(
                path,
                {
                  publicTitle: hide ? null : publicTitle,
                  outage:
                    !hide && showTime
                      ? { from: instant(String(data.get("from"))), to: instant(String(data.get("to"))) }
                      : null,
                },
                "PATCH",
              );
              reset();
              notify(hide ? "Оголошення знято з публікації." : "Оголошення опубліковано.");
            } catch (e) {
              report(problem(e));
            }
          }}
        >
          <h3>Оголошення для мешканців</h3>
          <p className="fieldHint">
            На сторінці будинку з’являться ця назва, стан роботи й час відключення, якщо його вказано.
          </p>
          <label>
            Публічна назва без персональних даних
            <input name="publicTitle" defaultValue={job.publicTitle ?? ""} maxLength={200} required />
          </label>
          <label className="availability">
            <input type="checkbox" checked={showTime} onChange={(e) => toggle(e.target.checked)} />
            Вказати час відключення
          </label>
          {showTime && (
            <>
              {(["from", "to"] as const).map((k) => {
                const iso = k === "from" ? job.outageFrom : job.outageTo;
                return (
                  <label key={k}>
                    {k === "from" ? "Початок" : "Кінець"} за Києвом
                    <input
                      required
                      name={k}
                      type="datetime-local"
                      defaultValue={iso ? localInput(iso) : undefined}
                    />
                  </label>
                );
              })}
            </>
          )}
          <div className="actions">
            <button className="primary" disabled={pending}>
              {job.publicTitle ? "Зберегти оголошення" : "Опублікувати"}
            </button>
            {job.publicTitle && (
              <button className="outline" name="hide" formNoValidate disabled={pending}>
                Зняти з публікації
              </button>
            )}
            <button className="outline" type="button" onClick={() => reset()}>
              Скасувати
            </button>
          </div>
        </form>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            const text = String(data.get("note") ?? "").trim();
            if (note && !text) return report("Заповніть опис.");
            try {
              void send(mode, {
                ...(note ? (mode === "submit" ? { result: text } : { reason: text }) : {}),
                ...(mode === "revisit" && { scheduledAt: instant(String(data.get("schedule"))) }),
              });
            } catch (e) {
              report(problem(e));
            }
          }}
        >
          {mode === "complete" && (
            <p>
              Завершити роботу й усі пов’язані заявки? Повернути роботу на доопрацювання після цього буде
              неможливо.
            </p>
          )}
          {note && (
            <label>
              {mode === "submit" ? "Що виконано" : "Причина повторного виїзду"}
              <textarea required rows={3} name="note" maxLength={2000} />
            </label>
          )}
          {mode === "revisit" && (
            <label>
              Новий час за Києвом
              <input
                required
                type="datetime-local"
                name="schedule"
                min={localInput(new Date().toISOString())}
              />
            </label>
          )}
          <div className="actions">
            <button className="primary" disabled={pending}>
              {mode === "complete"
                ? "Завершити роботу"
                : mode === "revisit"
                  ? "Призначити виїзд"
                  : "Надіслати"}
            </button>
            <button type="button" className="outline" onClick={() => reset()}>
              Скасувати
            </button>
          </div>
        </form>
      )}
      {error && <p role="alert">{error}</p>}
      {success && <p role="status">{success}</p>}
    </div>
  );
}

type HistoryEvent = Awaited<ReturnType<typeof workDetails>>["events"][number];
const labels = {
  schedule: "Призначено виїзд",
  submit: "Передано на перевірку",
  link: "Прив’язано заявки",
  publish: "Змінено публікацію",
  start: "Розпочато роботу",
  revisit: "Призначено повторний виїзд",
  request_revisit: "Майстер просить повторний виїзд",
  complete: "Роботу завершено",
};
export function History({ job }: { job: Job }) {
  const [open, set] = useState(false),
    [events, load] = useState<HistoryEvent[]>([]),
    [error, report] = useState("");
  const { people } = useDesk();
  useEffect(() => {
    if (!open) return;
    let live = true;
    report("");
    api<{ events: HistoryEvent[] }>("works/" + job.id).then(
      (d) => {
        if (live) load(d.events.reverse());
      },
      (e) => {
        if (live) report(problem(e));
      },
    );
    return () => {
      live = false;
    };
  }, [open, job.id, job.status, job.technicianId, job.scheduledAt, job.publicTitle]);
  return (
    <details className="history" onToggle={(e) => set(e.currentTarget.open)}>
      <summary>Історія роботи</summary>
      {error && <p role="alert">{error}</p>}
      {events.map((e) => (
        <div key={e.id}>
          <strong>{labels[e.type]}</strong> · {displayTime(String(e.createdAt))}
          {e.scheduledAt && (
            <p>
              {displayTime(String(e.scheduledAt))} ·{" "}
              {people.find((p) => p.id === e.technicianId)?.name ?? "Майстер №" + e.technicianId}
            </p>
          )}
          {e.note && <p>{e.note}</p>}
          {e.requestIds && <p>{e.requestIds.map((id) => "З-" + id).join(", ")}</p>}
        </div>
      ))}
    </details>
  );
}
