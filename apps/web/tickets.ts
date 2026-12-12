import type { workspace } from "../api/cabinet";
import { similarity } from "../../shared/rules";
import { statuses, statusLabels } from "../../shared/domain";

type Serialized<T> = T extends Date
  ? string
  : T extends object
    ? { [K in keyof T]: Serialized<T[K]> }
    : T;
export type Snapshot = Serialized<Awaited<ReturnType<typeof workspace>>>;
export type Person = Snapshot["people"][number];
export const stages = ["Нові", ...statuses.map((s) => statusLabels[s])];
const formatter = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Europe/Kyiv",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
export function local(iso: string) {
  const [date, time] = formatter.format(new Date(iso)).split(" ");
  return { date: date!, time: time! };
}
export function day(offset = 0) {
  const date = new Date(local(new Date().toISOString()).date + "T00:00Z");
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}
export function dateText(date: string) {
  if (date === day()) return "Сьогодні";
  if (date === day(-1)) return "Вчора";
  if (date === day(1)) return "Завтра";
  return date.split("-").reverse().join(".");
}
export function displayTime(iso: string) {
  const d = local(iso);
  return dateText(d.date) + " о " + d.time;
}
export function localInput(iso: string) {
  const d = local(iso);
  return d.date + "T" + d.time;
}
// Resolve the Kyiv offset for the entered date independently of the device time zone.
export function instant(value: string) {
  const wall = Date.parse(value + "Z");
  if (!Number.isFinite(wall)) throw Error("Перевірте дату й час.");
  const offsets = [-86400000, 86400000].map((delta) => {
    const utc = wall + delta;
    return Date.parse(localInput(new Date(utc).toISOString()) + "Z") - utc;
  });
  const choices = [...new Set(offsets)]
    .map((o) => new Date(wall - o).toISOString())
    .filter((iso) => localInput(iso) === value);
  if (choices.length !== 1)
    throw Error("Цей час неоднозначний або відсутній через перехід годинника. Виберіть інший час.");
  return choices[0]!;
}

export function unpack(data: Snapshot) {
  const { user, people, homes, entries, assets } = data;
  const address = new Map(homes.map((h) => [h.id, h.address]));
  const entrance = new Map(entries.map((e) => [e.id, e.number]));
  const equipment = new Map(assets.map((e) => [e.id, e.name]));
  const techs = new Map(people.map((p) => [p.id, p.name]));
  function target(t: { buildingId: number; entranceId: number | null; equipmentId: number | null }) {
    return {
      home: t.buildingId,
      address: address.get(t.buildingId)!,
      entrance: t.entranceId ? entrance.get(t.entranceId) : null,
      asset: t.equipmentId ? equipment.get(t.equipmentId) : null,
    };
  }
  const jobs = data.jobs.map((j) => ({
    ...j,
    ...target(j),
    ...local(j.scheduledAt),
    stage: statuses.indexOf(j.status) + 1,
    tech: techs.get(j.technicianId)!,
  }));
  const index = new Map(jobs.map((j) => [j.id, j]));
  const items = data.items.map((r) => ({
    ...r,
    ...target(r),
    ...local(r.createdAt),
    job: r.workId ? index.get(r.workId) : undefined,
    title:
      r.description
        .split(/[.!?\n]/)[0]
        ?.trim()
        .slice(0, 86) || r.description.slice(0, 86),
    detail: r.description,
  }));
  return { user, homes, people, entries, assets, jobs, items };
}
export type Data = ReturnType<typeof unpack>;
export type Job = Data["jobs"][number];
export type Ticket = Data["items"][number];
export function candidates(t: Ticket, jobs: Job[]) {
  if (t.workId) return [];
  return jobs
    .map((job) => ({ job, score: similarity(t, job) }))
    .filter((a) => a.score)
    .sort((a, b) => b.score - a.score);
}
export function matchFor(t: Ticket, jobs: Job[]) {
  return candidates(t, jobs)[0]?.job;
}
export const requestCode = (r: Ticket) => "З-" + r.id;
export const jobCode = (j: Job) => "Р-" + j.id;
