import { z } from "zod";
import { useEffect, useState } from "react";

const buildingSchema = z.object({ id: z.number().int().positive(), address: z.string().min(1) });
const date = z.iso.datetime({ offset: true });
const workSchema = z.object({
  id: z.number().int().positive(),
  title: z.string().min(1),
  system: z.enum(["water", "heating", "lift", "electricity", "sewage", "ventilation"]),
  entrance: z.number().int().positive().nullable(),
  scheduledAt: date,
  status: z.enum(["scheduled", "in_progress", "in_review", "completed", "revisit_requested"]),
  outage: z.object({ from: date, to: date }).nullable(),
});
export type Building = z.infer<typeof buildingSchema>;
export type Work = z.infer<typeof workSchema>;
export type System = Work["system"];

type Resource<T> = { url: string; items: T[] | null; error: boolean };
export function usePublicList<T>(url: string, schema: z.ZodType<T>) {
  const [resource, setResource] = useState<Resource<T>>();
  const [attempt, retry] = useState(0);
  useEffect(() => {
    if (!url) {
      setResource(undefined);
      return;
    }
    const controller = new AbortController();
    let live = true;
    const timeout = window.setTimeout(() => controller.abort(), 10000);
    async function load() {
      try {
        const response = await fetch("/api/public/" + url, {
          signal: controller.signal,
          credentials: "omit",
          cache: "no-store",
        });
        if (!response.ok) throw Error("Request failed");
        const { items } = z.object({ items: z.array(schema) }).parse(await response.json());
        if (live) setResource({ url, items, error: false });
      } catch {
        if (live) setResource({ url, items: null, error: true });
      } finally {
        clearTimeout(timeout);
      }
    }
    void load();
    return () => {
      live = false;
      controller.abort();
      clearTimeout(timeout);
    };
  }, [url, schema, attempt]);
  useEffect(() => {
    if (!url) return;
    const refresh = () => {
      if (!document.hidden) retry((v) => v + 1);
    };
    const timer = window.setInterval(refresh, 60000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [url]);
  const current = resource?.url === url ? resource : undefined;
  return {
    items: current?.items,
    error: current?.error,
    reload: () => {
      setResource(undefined);
      retry((v) => v + 1);
    },
  };
}
export const useBuildings = () => usePublicList("buildings", buildingSchema);
export const useWorks = (id?: number) => usePublicList(id ? "works?buildingId=" + id : "", workSchema);

export function useClock() {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const timer = window.setInterval(tick, 15000);
    window.addEventListener("focus", tick);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", tick);
    };
  }, []);
  return now;
}
