import type { Work } from "./publicApi";

const labels = {
  scheduled: "Заплановано",
  in_progress: "У роботі",
  in_review: "На перевірці",
  completed: "Завершено",
  revisit_requested: "Повторний виїзд",
};
export const status = (work: Work) => labels[work.status];

const zone = { timeZone: "Europe/Kyiv" };
const day = new Intl.DateTimeFormat("uk-UA", {
  ...zone,
  day: "numeric",
  month: "long",
  year: "numeric",
});
const time = new Intl.DateTimeFormat("uk-UA", { ...zone, hour: "2-digit", minute: "2-digit" });
export function when(iso: string, now: number) {
  const d = Date.parse(iso);
  return (day.format(d) === day.format(now) ? "Сьогодні" : day.format(d)) + ", " + time.format(d);
}
export function interval(outage: NonNullable<Work["outage"]>, now: number) {
  const from = Date.parse(outage.from),
    to = Date.parse(outage.to);
  return (
    when(outage.from, now) +
    " – " +
    (day.format(from) === day.format(to) ? time.format(to) : when(outage.to, now))
  );
}
export function scope(work: Work) {
  return work.entrance === null ? "Увесь будинок" : "Під’їзд №" + work.entrance;
}
export function stateOf(work: Work, now: number) {
  if (work.status === "completed") return "done";
  if (work.outage && Date.parse(work.outage.from) <= now && now < Date.parse(work.outage.to))
    return "outage";
  if (work.status === "scheduled") return "planned";
  return "active";
}
const order = { outage: 0, active: 1, planned: 2, done: 3 };
export function prioritize(items: Work[], now: number) {
  return [...items].sort(
    (a, b) =>
      order[stateOf(a, now)] - order[stateOf(b, now)] ||
      Date.parse(a.scheduledAt) - Date.parse(b.scheduledAt),
  );
}

export { suggestions } from "../../shared/address";
