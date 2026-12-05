"use client";

import type { CreateItemResult } from "@symb/shared";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api-client";

/** Escrever uma nota direto no app. Atalho: tecla N. */
export function NewNoteDialog() {
  const dialog = useRef<HTMLDialogElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const open = () => {
    setError(null);
    dialog.current?.showModal();
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (e.key !== "n" || e.metaKey || e.ctrlKey || e.altKey) return;
      if (target.closest("input, textarea, select, [contenteditable=true]") || dialog.current?.open) return;
      e.preventDefault();
      open();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const note = String(data.get("note") ?? "").trim();
    if (!note) return setError("Escreva alguma coisa.");
    const url = String(data.get("url") ?? "").trim();
    const tags = String(data.get("tags") ?? "")
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);
    setSaving(true);
    setError(null);
    try {
      await api<CreateItemResult>("/api/items", {
        method: "POST",
        body: { type: "note", note, title: String(data.get("title") ?? ""), url: url || null, tags },
      });
      form.current?.reset();
      dialog.current?.close();
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível salvar");
    } finally {
      setSaving(false);
    }
  }

  const field =
    "w-full rounded-lg border border-line bg-surface px-3 py-2 outline-none transition placeholder:text-muted focus:border-accent";

  return (
    <>
      <button
        onClick={open}
        className="rounded-full bg-ink px-3.5 py-1.5 text-[13.5px] font-medium text-paper transition hover:opacity-90"
        title="Nova nota (N)"
      >
        + Nota
      </button>
      <dialog
        ref={dialog}
        className="m-auto w-[min(560px,92vw)] rounded-2xl border border-line bg-paper p-0 text-ink shadow-card backdrop:bg-black/30 backdrop:backdrop-blur-[2px]"
        onClick={(e) => e.target === dialog.current && dialog.current?.close()}
      >
        <form ref={form} onSubmit={submit} className="space-y-3 p-6">
          <h2 className="font-serif text-xl">Nova nota</h2>
          <input name="title" placeholder="Título (opcional)" className={field} />
          <textarea
            name="note"
            rows={7}
            autoFocus
            placeholder="O que você está pensando?"
            className={`${field} resize-y font-serif text-[1.05rem] leading-relaxed`}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) e.currentTarget.form?.requestSubmit();
            }}
          />
          <input name="url" type="url" placeholder="Link relacionado (opcional)" className={field} />
          <input name="tags" placeholder="Tags, separadas por vírgula" className={field} />
          {error && <p className="text-sm text-danger">{error}</p>}
          <div className="flex items-center justify-end gap-2 pt-1">
            <span className="mr-auto text-xs text-muted">⌘/Ctrl + Enter para salvar</span>
            <button type="button" onClick={() => dialog.current?.close()} className="px-3 py-2 text-sm text-muted hover:text-ink">
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-ink px-4 py-2 text-sm font-medium text-paper disabled:opacity-50"
            >
              {saving ? "Salvando…" : "Salvar"}
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
