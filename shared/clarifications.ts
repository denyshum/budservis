import { and, eq, isNull, isNotNull, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db/client";
import { requests, questions, works } from "../db/schema";
import type { Profile } from "./domain";
import { WorkflowError } from "./errors";
import { found, id, parse } from "./validation";

const message = z.string().trim().min(1).max(600);
export async function askResident(user: Profile, requestId: number, input: unknown) {
  const { question } = parse(z.strictObject({ question: message }), input);
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select({ profile: requests.telegram, technician: works.technicianId })
      .from(requests)
      .leftJoin(works, eq(requests.workId, works.id))
      .where(eq(requests.id, parse(id, requestId)))
      .for("update", { of: requests });
    if (!row || (user.role !== "dispatcher" && user.id !== row.technician))
      throw new WorkflowError("FORBIDDEN");
    if (!row.profile)
      throw new WorkflowError("INVALID_TRANSITION", "Для цієї заявки зв’язок через бота недоступний.");
    const [previous] = await tx
      .select()
      .from(questions)
      .where(eq(questions.requestId, requestId))
      .for("update");
    if (previous) {
      if (!previous.answer && !previous.failed)
        throw new WorkflowError("INVALID_TRANSITION", "Уже є запитання без відповіді.");
      await tx.delete(questions).where(eq(questions.id, previous.id));
    }
    const history = previous?.history ?? [];
    if (previous?.answer)
      history.push({ author: previous.author, question: previous.question, answer: previous.answer });
    const [created] = await tx
      .insert(questions)
      .values({ requestId, author: user.role, question, history })
      .returning({ id: questions.id });
    return found(created);
  });
}

export async function residentQuestion(tg: string, questionId: number) {
  const [row] = await db
    .select({ question: questions.question, requestId: requests.id })
    .from(questions)
    .innerJoin(requests, eq(requests.id, questions.requestId))
    .where(
      and(
        eq(requests.residentTelegramId, tg),
        isNotNull(requests.telegram),
        eq(questions.id, parse(id, questionId)),
        isNull(questions.answer),
      ),
    );
  return found(row);
}

export async function replyToStaff(tg: string, questionId: number, text: string) {
  const answer = parse(message, text);
  const { requestId } = await residentQuestion(tg, questionId);
  const [row] = await db
    .update(questions)
    .set({ answer, due: null, failed: false })
    .where(
      and(
        eq(questions.id, questionId),
        eq(questions.requestId, requestId),
        isNull(questions.answer),
        sql`exists (select 1 from requests r where r.id = ${questions.requestId} and r.telegram is not null)`,
      ),
    )
    .returning({ requestId: questions.requestId });
  return found(row);
}

// The receipt belongs to a particular question, so a late read never clears a newer answer.
export async function markAnswerRead(user: Profile, requestId: number, questionId: number) {
  const [allowed] = await db
    .select({ id: requests.id })
    .from(requests)
    .leftJoin(works, eq(works.id, requests.workId))
    .where(
      and(
        eq(requests.id, parse(id, requestId)),
        user.role === "dispatcher" ? undefined : eq(works.technicianId, user.id),
      ),
    );
  if (!allowed) throw new WorkflowError("FORBIDDEN");
  await db
    .update(questions)
    .set({ seenBy: sql`array_append(${questions.seenBy}, ${user.id}::integer)` })
    .where(
      and(
        eq(questions.requestId, requestId),
        eq(questions.id, parse(id, questionId)),
        isNotNull(questions.answer),
        sql`not (${user.id}::integer = any(${questions.seenBy}))`,
      ),
    );
}

// A native reply identifies the exact message. Plain text needs one recent, unambiguous question.
export async function answerTarget(tg: string, replyId?: number) {
  const candidates = await db
    .select({ id: questions.id, deliveredAt: questions.deliveredAt })
    .from(questions)
    .innerJoin(requests, eq(requests.id, questions.requestId))
    .where(
      and(
        eq(requests.residentTelegramId, tg),
        isNotNull(requests.telegram),
        isNull(questions.answer),
        replyId === undefined ? isNotNull(questions.deliveredAt) : eq(questions.messageId, replyId),
      ),
    )
    .limit(2);
  const target = candidates[0];
  if (candidates.length > 1) return "multiple";
  if (
    !target ||
    (!replyId && (!target.deliveredAt || Date.now() - target.deliveredAt.getTime() > 30 * 60000))
  )
    return;
  return target.id;
}
