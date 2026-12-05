"use client";

import type { EmbedKind, WorkerResponse } from "./protocol";

/**
 * Acesso ao modelo de embeddings que roda no navegador (um worker compartilhado pela página).
 */

type Listener = (state: EmbedderState) => void;
export type EmbedderState =
  | { phase: "idle" }
  | { phase: "downloading"; loaded: number; total: number }
  | { phase: "ready" }
  | { phase: "error"; message: string };

let worker: Worker | null = null;
let nextId = 1;
const pending = new Map<number, { resolve: (v: number[][]) => void; reject: (e: Error) => void }>();
const listeners = new Set<Listener>();
let state: EmbedderState = { phase: "idle" };

function setState(next: EmbedderState) {
  state = next;
  for (const l of listeners) l(state);
}

export function embedderState() {
  return state;
}

export function onEmbedderState(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function getWorker(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module", name: "symb-embedder" });
  worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
    const msg = event.data;
    if (msg.type === "progress") {
      if (state.phase !== "ready") setState({ phase: "downloading", loaded: msg.loaded, total: msg.total });
    } else if (msg.type === "ready") {
      setState({ phase: "ready" });
    } else if (msg.type === "result") {
      pending.get(msg.id)?.resolve(msg.vectors);
      pending.delete(msg.id);
    } else if (msg.type === "error") {
      if (msg.id !== null) {
        pending.get(msg.id)?.reject(new Error(msg.message));
        pending.delete(msg.id);
      }
      if (state.phase !== "ready") setState({ phase: "error", message: msg.message });
    }
  };
  worker.onerror = (event) => {
    const error = new Error(event.message || "Falha ao iniciar o modelo");
    for (const p of pending.values()) p.reject(error);
    pending.clear();
    setState({ phase: "error", message: error.message });
    worker = null;
  };
  return worker;
}

/** Vetores (384 números, normalizados) para cada texto. */
export function embed(
  source: { hubModel: string | null; modelHost: string | null },
  texts: string[],
  kind: EmbedKind,
): Promise<number[][]> {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    if (!source.hubModel) return reject(new Error("Modelo local não configurado"));
    pending.set(id, { resolve, reject });
    getWorker().postMessage({
      type: "embed",
      id,
      model: source.hubModel,
      texts,
      kind,
      modelHost: source.modelHost ?? undefined,
    });
  });
}
