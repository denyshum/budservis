import { useRef, useEffect } from "react";
import type { BuildingInfo, View } from "./House";
import { Icon } from "./Icon";
import type { Work } from "./publicApi";
import { systems } from "./services";
import { stateOf, scope, interval, when, status } from "./works";

function State({ info }: { info: BuildingInfo }) {
  if (info.error)
    return (
      <button className="retry" onClick={info.reload}>
        Не вдалося отримати роботи · Повторити <Icon name="go" />
      </button>
    );
  if (!info.items) return <span>Перевіряємо оголошення…</span>;
  return null;
}

export function Summary({ info }: { info: BuildingInfo }) {
  const { items, now, address, open } = info;
  const active = items?.filter((w) => w.status !== "completed") ?? [];
  const first = active[0];
  const tone = first ? stateOf(first, now) : "done";
  const end = tone === "outage" && first?.outage ? when(first.outage.to, now) : null;
  return (
    <div className="summary" role="status" aria-live="polite">
      {!address ? null : !items ? (
        <State info={info} />
      ) : !items.length ? (
        <span className="clearState">
          <Icon name="check" />
          Немає опублікованих робіт
        </span>
      ) : (
        <button
          key={address}
          className={"brief " + tone}
          onClick={() => open("all")}
          aria-haspopup="dialog"
        >
          <Icon
            name={
              tone === "outage"
                ? "alert"
                : tone === "planned"
                  ? "clock"
                  : tone === "done"
                    ? "check"
                    : "tools"
            }
          />
          {!first ? (
            "Немає активних робіт"
          ) : (
            <span>
              <b>{end ? systems[first.system].unavailable : first.title}</b>
              <small>
                {scope(first)} · {end?.startsWith("Сьогодні") ? "до " + end.slice(-5) : status(first)}
                {active.length > 1 && " · Ще " + (active.length - 1)}
              </small>
            </span>
          )}
          <Icon name="arrow" />
        </button>
      )}
    </div>
  );
}

function Item({ work, now }: { work: Work; now: number }) {
  const { outage, scheduledAt } = work;
  const tone = stateOf(work, now);
  const past = outage && Date.parse(outage.to) <= now;
  return (
    <article className={"work " + tone}>
      <div>
        <Icon name={systems[work.system].icon} />
        {systems[work.system].name} · {scope(work)}
      </div>
      <h3>{work.title}</h3>
      <p>
        {status(work)}
        {work.status === "scheduled" && " · " + when(scheduledAt, now)}
      </p>
      {outage && tone !== "done" && (
        <section>
          <strong>
            {tone === "outage"
              ? systems[work.system].unavailable
              : past
                ? "Запланований час минув"
                : systems[work.system].planned}
          </strong>
          <p>{interval(outage, now)}</p>
        </section>
      )}
      {tone === "done" && <p>Дата запланованого виїзду · {when(scheduledAt, now)}</p>}
    </article>
  );
}

export function Details({
  info,
  view,
  close,
  search,
}: {
  info: BuildingInfo;
  view: View;
  close: () => void;
  search: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const service = view === "all" ? null : systems[view];
  const items = info.items?.filter((work) => !service || work.system === view) ?? [];
  const current = items.filter((work) => work.status !== "completed");
  const history = items.filter((work) => work.status === "completed");
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  useEffect(() => {
    ref.current?.scrollTo(0, 0);
  }, [view]);
  return (
    <dialog
      ref={ref}
      aria-labelledby="dialog-title"
      onClose={close}
      onClick={(event) => {
        if (event.target === ref.current) ref.current.close();
      }}
    >
      <div className="popup">
        <button className="dismiss" aria-label="Закрити" onClick={() => ref.current?.close()}>
          <Icon name="close" />
        </button>
        <h2 id="dialog-title">{service?.name ?? "Роботи за адресою"}</h2>
        {info.address && (
          <>
            <p className="location">
              <Icon name="pin" />
              {info.address}
            </p>
            {!info.items ? (
              <State info={info} />
            ) : current.length ? (
              current.map((w) => <Item key={w.id} work={w} now={info.now} />)
            ) : (
              <p className="clearState">
                <Icon name="check" />
                Немає активних оголошень
              </p>
            )}
            {!!history.length && (
              <details>
                <summary>Завершені роботи ({history.length})</summary>
                {history.map((w) => (
                  <Item key={w.id} work={w} now={info.now} />
                ))}
              </details>
            )}
            {service && !!info.items?.length && (
              <button className="all" onClick={() => info.open("all")}>
                Усі роботи за адресою <Icon name="go" />
              </button>
            )}
          </>
        )}
        {service && (
          <>
            <p>{service.description}</p>
            <h3>Що вказати у зверненні</h3>
            <p>{service.report}</p>
          </>
        )}
        <button
          className="action"
          onClick={() => {
            ref.current?.close();
            search();
          }}
        >
          {info.address ? "Змінити адресу" : "Перевірити мою адресу"}
          <Icon name="go" />
        </button>
      </div>
    </dialog>
  );
}
