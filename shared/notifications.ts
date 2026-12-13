import { sql } from "drizzle-orm";
import type { events, works } from "../db/schema";
import type { Tx } from "./validation";

// Only enqueue updates for chats that have interacted with this bot.
// Several edits to one job while offline collapse into one current summary.
export async function queueUpdates(
  tx: Tx,
  work: typeof works.$inferSelect,
  event: typeof events.$inferSelect,
  previous?: typeof works.$inferSelect,
) {
  const { type, requestIds } = event;
  const timeChanged = !previous || +previous.scheduledAt !== +work.scheduledAt;
  const notifyOwners = type !== "publish" && (type !== "schedule" || timeChanged);
  const notifyStaff = type === "schedule" || type === "revisit" || type === "complete";
  // A simultaneous visit change already queued the current public details. Preserve its reason.
  const withdrawn = type === "publish" && !!previous?.publicTitle && !work.publicTitle;
  if (type === "publish" && previous && timeChanged && !withdrawn) return;
  const notifyHouse = withdrawn || (type !== "link" && (type !== "schedule" || timeChanged) && !!work.publicTitle);
  const added = type === "link" ? requestIds : null;
  await tx.execute(sql`
    insert into telegram_queue(chat_id, work_id, event_id, topic)
    select distinct recipient.chat_id, ${work.id}::int, ${event.id}::int, recipient.topic
    from (
      select r.resident_telegram_id as chat_id, 'requests' as topic
      from requests r where ${notifyOwners} and r.work_id = ${work.id}
        and (${added ? sql`r.id = any(${sql.param(added)}::int[])` : sql`true`})
      union all
      select u.telegram_id, 'job' from users u
      where ${notifyStaff} and u.id in (${work.technicianId},${previous?.technicianId ?? null})
      union all
      select l.resident_telegram_id, 'house' from resident_locations l
      where ${notifyHouse} and l.building_id = ${work.buildingId}
        and (l.entrance_id is null or ${work.entranceId}::int is null or l.entrance_id = ${work.entranceId})
    ) recipient join telegram_chats c using (chat_id)
    where case when recipient.topic = 'house' then c.house else c.personal end
    order by recipient.chat_id, recipient.topic
    on conflict (chat_id,work_id,topic) do update
    set event_id = excluded.event_id, attempts = 0, due = now()
  `);
}
