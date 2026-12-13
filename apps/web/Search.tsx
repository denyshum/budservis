import { useEffect, useRef, useState } from "react";
import { Icon } from "./Icon";
import type { useBuildings, Building } from "./publicApi";
import { suggestions } from "./works";

export function Search({
  selected,
  select,
  buildings,
}: {
  selected: Building | null;
  select: (building: Building | null) => void;
  buildings: ReturnType<typeof useBuildings>;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [query, edit] = useState("");
  const [open, show] = useState(false);
  const [active, highlight] = useState(-1);
  const [prompt, setPrompt] = useState(false);
  const results = suggestions(buildings.items ?? [], query);
  const value = selected?.address ?? query;
  const visible = open && !selected && (!!query.trim() || prompt);
  const expanded = visible && results.length > 0;
  useEffect(() => {
    if (expanded && active !== -1)
      document.getElementById("match-" + active)?.scrollIntoView({ block: "nearest" });
  }, [active, expanded]);

  function close() {
    show(false);
    highlight(-1);
    setPrompt(false);
  }
  function choose(home: Building) {
    select(home);
    edit("");
    close();
    input.current?.blur();
  }
  function change(text: string) {
    select(null);
    edit(text);
    highlight(-1);
    setPrompt(false);
    show(true);
  }
  return (
    <div className="lookup">
      <form
        role="search"
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) close();
        }}
        onSubmit={(e) => {
          e.preventDefault();
          if (selected) {
            input.current?.focus();
            return;
          }
          const choice = results[active] ?? (results.length === 1 ? results[0] : null);
          if (choice) choose(choice);
          else {
            input.current?.focus();
            show(true);
            setPrompt(true);
          }
        }}
      >
        <Icon name="pin" />
        <input
          ref={input}
          id="address"
          type="text"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={expanded}
          aria-controls={expanded ? "matches" : undefined}
          aria-activedescendant={expanded && results[active] ? "match-" + active : undefined}
          aria-label="Адреса будинку"
          placeholder="Введіть назву вулиці"
          autoComplete="off"
          value={value}
          onFocus={(e) => {
            if (selected) e.currentTarget.select();
            else show(true);
          }}
          onChange={(e) => change(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") close();
            if (results.length && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
              e.preventDefault();
              show(true);
              highlight((i) =>
                e.key === "ArrowDown" ? (i + 1) % results.length : i <= 0 ? results.length - 1 : i - 1,
              );
            }
          }}
        />
        {value && (
          <button
            className="clear"
            aria-label="Очистити адресу"
            type="button"
            onClick={() => {
              change("");
              input.current?.focus();
            }}
          >
            <Icon name="close" />
          </button>
        )}
        <button className="submit" aria-label={selected ? "Змінити адресу" : "Знайти будинок"}>
          <Icon name="search" />
          <span>{selected ? "Змінити" : "Знайти"}</span>
        </button>
        {visible && (
          <div className="suggest">
            {expanded ? (
              <div id="matches" role="listbox" aria-label="Збіги за адресою">
                {results.map((home, i) => (
                  <button
                    key={home.id}
                    type="button"
                    role="option"
                    aria-selected={i === active}
                    tabIndex={-1}
                    id={"match-" + i}
                    onPointerDown={(e) => e.preventDefault()}
                    onClick={() => choose(home)}
                  >
                    <Icon name="pin" />
                    {home.address}
                    <Icon name="go" />
                  </button>
                ))}
              </div>
            ) : (
              <div className="message" role="status">
                {buildings.error ? (
                  <>
                    <strong>Не вдалося отримати адреси</strong>
                    <button
                      type="button"
                      onPointerDown={(e) => e.preventDefault()}
                      onClick={() => {
                        input.current?.focus();
                        buildings.reload();
                      }}
                    >
                      Спробувати ще раз
                    </button>
                  </>
                ) : !buildings.items ? (
                  "Завантажуємо адреси…"
                ) : !query.trim() || /^(вул(иця)?|буд(инок)?|пров(улок)?)\.?$/i.test(query.trim()) ? (
                  "Введіть частину назви вулиці або номер будинку."
                ) : (
                  <>
                    <strong>Адресу не знайдено</strong>
                    <p>Перевірте номер або введіть частину назви вулиці.</p>
                  </>
                )}
              </div>
            )}
          </div>
        )}
      </form>
    </div>
  );
}
