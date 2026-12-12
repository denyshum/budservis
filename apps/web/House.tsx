import { useState } from "react";
import { Icon } from "./Icon";
import type { System, Work } from "./publicApi";
import { keys, systems } from "./services";
import { stateOf } from "./works";

export type View = System | "all";
export type BuildingInfo = {
  address?: string;
  items?: Work[] | null;
  error?: boolean;
  now: number;
  reload: () => void;
  open: (target: View) => void;
};

export function House({ info }: { info: BuildingInfo }) {
  const [percent, setPercent] = useState(39);
  const [sliding, drag] = useState(false);
  const [hover, setHover] = useState<System | null>(null);
  const { items, now, open } = info;
  return (
    <div className="scene">
      <div className={"building" + (sliding ? " dragging" : "")}>
        <div
          className="art"
          role="img"
          aria-label="Схема будинку з фасадом і розрізом. Позначки вказують на системи, а не на квартири."
        >
          <div className="layer" style={{ clipPath: "inset(0 " + (100 - percent) + "% 0 0)" }} />
        </div>
        <input
          className="scrub"
          type="range"
          min="0"
          max="100"
          aria-label="Частка фасаду будинку"
          aria-valuetext={"Фасад " + percent + "%, розріз " + (100 - percent) + "%"}
          value={percent}
          onPointerDown={(e) => {
            drag(true);
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onLostPointerCapture={() => drag(false)}
          onChange={(e) => setPercent(Number(e.target.value))}
        />
        <div className="divider" style={{ left: percent + "%" }}>
          <i>
            <Icon name="arrow" />
            <Icon name="arrow" />
          </i>
        </div>
        <div role="group" aria-label="Системи будинку">
          {keys.map((key) => {
            const system = systems[key];
            const active =
              items?.filter((work) => work.system === key && work.status !== "completed") ?? [];
            const tone = active[0] ? stateOf(active[0], now) : "";
            const emphasized = hover === key;
            return (
              <div className={["marker", key, tone, emphasized ? "highlight" : ""].join(" ")} key={key}>
                <button
                  className="pin"
                  aria-label={
                    system.name + (active.length ? ", активних оголошень: " + active.length : "")
                  }
                  onMouseEnter={() => setHover(key)}
                  onMouseLeave={() => setHover(null)}
                  onFocus={() => setHover(key)}
                  onBlur={() => setHover(null)}
                  onClick={() => {
                    setHover(null);
                    open(key);
                  }}
                >
                  <Icon name={system.icon} />
                  <span>{system.short}</span>
                  {active.length > 0 && <b aria-hidden="true">{active.length}</b>}
                </button>
                <div className="lead">
                  <i
                    aria-hidden="true"
                    onMouseEnter={() => setHover(key)}
                    onMouseLeave={() => setHover(null)}
                    onClick={() => {
                      setHover(null);
                      open(key);
                    }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>
      <div className="ends" role="group" aria-label="Вигляд будинку">
        <button aria-pressed={percent === 100} onClick={() => setPercent(100)}>
          <Icon name="house" />
          Фасад
        </button>
        <button aria-pressed={percent !== 0 && percent !== 100} onClick={() => setPercent(39)}>
          Обидва
        </button>
        <button aria-pressed={percent === 0} onClick={() => setPercent(0)}>
          <Icon name="cube" />У розрізі
        </button>
      </div>
    </div>
  );
}
