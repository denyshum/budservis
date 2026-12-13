import { useRef, useEffect, useState, useCallback, createContext, useContext } from "react";
import { unpack, type Snapshot, type Job, type Data, type Ticket } from "./tickets";

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export async function api<T>(url: string, body?: unknown, method = body ? "POST" : "GET"): Promise<T> {
  let res: Response;
  try {
    res = await fetch("/api/" + url, {
      method,
      credentials: "same-origin",
      cache: "no-store",
      signal: AbortSignal.timeout(20000),
      headers: body ? { "Content-Type": "application/json" } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw Error("Сервер не відповідає. Перевірте з’єднання й оновіть дані.");
  }
  if (res.status === 204) return undefined as T;
  const json = await res.json().catch(() => null);
  if (!res.ok || !json)
    throw new ApiError(
      res.status,
      json?.error?.message || "Не вдалося виконати запит. Спробуйте ще раз.",
    );
  return json;
}
export const problem = (e: unknown) => (e instanceof Error ? e.message : "Не вдалося виконати дію.");
export function useSession() {
  const [state, set] = useState<Data | null>();
  const [error, report] = useState("");
  const sequence = useRef(0);
  const [pending, setPending] = useState(false);
  const writing = useRef(false);
  const refresh = useCallback(async () => {
    const seq = ++sequence.current;
    try {
      const data = await api<Snapshot>("workspace");
      if (sequence.current !== seq) return;
      set(unpack(data));
      report("");
    } catch (e) {
      if (sequence.current !== seq) return;
      if (e instanceof ApiError && e.status === 401) {
        set(null);
        report("");
        return;
      }
      report(problem(e));
    }
  }, []);
  useEffect(() => {
    const update = () => {
      if (!document.hidden && !writing.current) void refresh();
    };
    void refresh();
    const timer = setInterval(update, 30000);
    document.addEventListener("visibilitychange", update);
    window.addEventListener("pageshow", update);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
      window.removeEventListener("pageshow", update);
    };
  }, [refresh]);
  const userId = state?.user.id;
  useEffect(() => {
    if (!userId || typeof EventSource === "undefined") return;
    const stream = new EventSource("/api/workspace/events");
    let timer: ReturnType<typeof setTimeout> | undefined;
    const update = () => {
      if (document.hidden) return;
      if (writing.current) {
        timer = setTimeout(update, 200);
        return;
      }
      void refresh();
    };
    stream.onmessage = () => {
      clearTimeout(timer);
      timer = setTimeout(update, 100);
    };
    return () => {
      stream.close();
      clearTimeout(timer);
    };
  }, [userId, refresh]);
  async function write<T = { id: number }>(path: string, data: unknown, method = "POST") {
    if (writing.current) throw Error("Зачекайте на завершення попередньої дії.");
    writing.current = true;
    setPending(true);
    sequence.current++;
    try {
      const result = await api<T>(path, data, method);
      if (path === "auth/logout") {
        set(null);
        report("");
      } else await refresh();
      return result;
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) set(null);
      else if (e instanceof ApiError && [403, 404, 409].includes(e.status)) await refresh();
      throw e;
    } finally {
      writing.current = false;
      setPending(false);
    }
  }
  return { state, refresh, error, write, pending };
}
export type Session = ReturnType<typeof useSession>;
export type Panel =
  | { kind: "ticket" | "job"; id: number }
  | { kind: "plan"; home?: number }
  | { kind: "telegram" }
  | { kind: "person"; id?: number };
export function useModel(data: Data, session: Session) {
  const [panels, stack] = useState<Panel[]>([]);
  const byWork = new Map<number, Ticket[]>();
  for (const t of data.items)
    if (t.workId) {
      if (!byWork.has(t.workId)) byWork.set(t.workId, []);
      byWork.get(t.workId)!.push(t);
    }
  const related = (job: Job) => byWork.get(job.id) ?? [];
  const close = () => stack((p) => p.slice(0, -1));
  const show = (panel: Panel) => stack((p) => [...p, panel]);
  const viewJob = (job: Job) => show({ kind: "job", id: job.id });
  return {
    ...data,
    ...session,
    dispatcher: data.user.role === "dispatcher",
    panels,
    stack,
    close,
    show,
    viewJob,
    related,
  };
}
export const Desk = createContext<ReturnType<typeof useModel> | null>(null);
export function useDesk() {
  return useContext(Desk)!;
}
