import { browser } from "wxt/browser";
import { apiRequest, ApiError } from "./api";
import { getSettings } from "./settings";

/**
 * Fila offline: se o symb estiver inacessível na hora de salvar, a requisição fica
 * guardada e é reenviada depois (a cada minuto e ao abrir o navegador). Nada se perde.
 */
export interface QueuedRequest {
  id: string;
  label: string;
  path: string;
  method: string;
  body: unknown;
  createdAt: string;
  attempts: number;
  lastError?: string;
}

const KEY = "queue";

export async function getQueue(): Promise<QueuedRequest[]> {
  const data = await browser.storage.local.get(KEY);
  return (data[KEY] as QueuedRequest[] | undefined) ?? [];
}

async function setQueue(queue: QueuedRequest[]) {
  await browser.storage.local.set({ [KEY]: queue });
  await updateBadge(queue.length);
}

export async function enqueue(req: Omit<QueuedRequest, "id" | "createdAt" | "attempts">): Promise<void> {
  const queue = await getQueue();
  queue.push({ ...req, id: crypto.randomUUID(), createdAt: new Date().toISOString(), attempts: 0 });
  await setQueue(queue);
}

let flushing: Promise<{ sent: number; remaining: number }> | null = null;

/** Tenta enviar tudo o que está na fila. Erros definitivos (4xx) saem da fila. */
export function flushQueue(): Promise<{ sent: number; remaining: number }> {
  flushing ??= (async () => {
    try {
      const settings = await getSettings();
      let queue = await getQueue();
      if (!settings || queue.length === 0) return { sent: 0, remaining: queue.length };
      let sent = 0;
      for (const item of [...queue]) {
        try {
          await apiRequest(settings, item.path, { method: item.method, body: item.body });
          queue = queue.filter((q) => q.id !== item.id);
          sent++;
        } catch (err) {
          if (err instanceof ApiError && !err.retryable) {
            console.warn("symb: descartando item da fila", item.label, err.message);
            queue = queue.filter((q) => q.id !== item.id);
          } else {
            item.attempts++;
            item.lastError = err instanceof Error ? err.message : String(err);
            break; // sem rede: tenta o resto depois
          }
        }
      }
      await setQueue(queue);
      return { sent, remaining: queue.length };
    } finally {
      flushing = null;
    }
  })();
  return flushing;
}

async function updateBadge(pending: number) {
  await browser.action.setBadgeText({ text: pending ? String(pending) : "" });
  if (pending) await browser.action.setBadgeBackgroundColor({ color: "#8a857c" });
}
