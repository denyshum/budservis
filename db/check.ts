import assert from "node:assert/strict";
import { sql } from "drizzle-orm";
import { db, pool } from "./client";

try {
  const { rows: [counts] } = await db.execute(sql`
    select
      (select count(*)::int from buildings) as buildings,
      (select count(*)::int from entrances) as entrances,
      (select count(*)::int from equipment) as equipment,
      (select count(*)::int from requests) as requests,
      (select count(*)::int from works) as works,
      (select count(*)::int from users where role = 'dispatcher') as dispatchers,
      (select count(*)::int from users where role = 'technician') as technicians,
      (select count(*)::int from requests where work_id = 1) as grouped,
      (select count(*)::int from requests where work_id is null) as unassigned,
      (select count(*)::int from work_events) as events,
      (select count(*)::int from buildings b where
        (select count(*) from entrances where building_id = b.id) = 2) as two_entrances
  `);
  console.table(counts);
  assert.deepEqual(counts, { buildings: 3, entrances: 6, equipment: 10, requests: 5, works: 3,
    dispatchers: 1, technicians: 2, grouped: 2, unassigned: 1, events: 6, two_entrances: 3 });
} finally {
  await pool.end();
}
