import type { Profile, System, WorkStatus } from "./domain";

type Target = {
  buildingId: number;
  system: System;
  entranceId: number | null;
  equipmentId: number | null;
};

export function similarity(request: Target, work: Target & { status: WorkStatus }) {
  if (work.status === "completed" || work.buildingId !== request.buildingId ||
    work.system !== request.system) return 0;
  if (request.entranceId && work.entranceId && request.entranceId !== work.entranceId) return 0;
  if (request.equipmentId && work.equipmentId) return request.equipmentId === work.equipmentId ? 3 : 0;
  return request.entranceId && request.entranceId === work.entranceId ? 2 : 1;
}

type Action = { type: "start" | "complete" }
  | { type: "submit"; result: string }
  | { type: "revisit"; reason: string; scheduledAt: Date };

export function nextStatus(
  work: { status: WorkStatus; technicianId: number; scheduledAt: Date },
  actor: Profile, action: Action, now = new Date(),
): WorkStatus {
  const technicianAction = action.type === "start" || action.type === "submit";
  if (technicianAction ? actor.role !== "technician" || work.technicianId !== actor.id
    : actor.role !== "dispatcher") throw new Error("FORBIDDEN");
  if (work.status === "scheduled" && action.type === "start") return "in_progress";
  if (work.status === "in_progress" && action.type === "submit") {
    if (!action.result.trim()) throw new Error("INVALID_INPUT");
    return "in_review";
  }
  if (work.status === "in_review" && action.type === "complete") return "completed";
  if (work.status === "in_review" && action.type === "revisit") {
    if (!action.reason.trim() || !(action.scheduledAt > now) ||
      action.scheduledAt.getTime() === work.scheduledAt.getTime()) throw new Error("INVALID_INPUT");
    return "scheduled";
  }
  throw new Error("INVALID_TRANSITION");
}
