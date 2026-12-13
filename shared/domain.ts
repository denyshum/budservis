export const reportSteps = ["address","system","describe","contact","phone","review"] as const;
export const roles = ["dispatcher", "technician"] as const;
export const systems = ["water", "heating", "electricity", "lift", "sewage", "ventilation"] as const;
export const statuses = ["scheduled", "in_progress", "in_review", "completed", "revisit_requested"] as const;

export type Role = typeof roles[number];
export type WorkStatus = typeof statuses[number];
export type System = typeof systems[number];

export const roleLabels = { dispatcher: "Диспетчер", technician: "Майстер" } satisfies Record<Role, string>;
export const statusLabels = {
  scheduled: "Заплановано",
  in_progress: "У роботі",
  in_review: "На перевірці",
  revisit_requested: "Потрібен повторний виїзд",
  completed: "Завершено",
} satisfies Record<WorkStatus, string>;
export const systemLabels = {
  water: "Водопостачання",
  heating: "Опалення",
  electricity: "Електропостачання",
  lift: "Ліфт",
  sewage: "Каналізація",
  ventilation: "Вентиляція",
} satisfies Record<System, string>;

export type Profile = { id: number; name: string; role: Role };
export type Building = { id: number; address: string };
export type PublicWork = {
  id: number;
  entrance: number | null;
  system: System;
  title: string;
  status: WorkStatus;
  scheduledAt: string;
  outage: { from: string; to: string } | null;
};
export type StaffWork = Pick<PublicWork, "id" | "title" | "status" | "scheduledAt" | "system">
  & { address: string; technician: string };
