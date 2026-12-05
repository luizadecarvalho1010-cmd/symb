import type { Collection, ItemSummary, Tag } from "@symb/shared";
import { useEffect, useRef, useState } from "react";
import { browser } from "wxt/browser";
import { TagInput } from "@/components/TagInput";
import { apiRequest } from "@/lib/api";
import type { PageData } from "@/lib/extract";
import { flushQueue } from "@/lib/queue";
import { extractFromTab, fallbackPage, saveHighlight, saveLink, selectionFromTab } from "@/lib/save";
import type { SelectionData } from "@/lib/selection";
import { getSettings, type Settings } from "@/lib/settings";

type State =
  | { kind: "loading" }
  | { kind: "unconfigured" }
  | { kind: "unsupported" }
  | { kind: "error"; message: string }
  | { kind: "ready" }
  | { kind: "saving" }
  | { kind: "saved"; itemId: string; label: string }
  | { kind: "queued" };

const dateFmt = new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "short", year: "numeric" });

/** A aba a salvar: a ativa, ou ?tabId= (usado nos testes, que abrem o popup como página). */
async function targetTab() {
  const forced = Number(new URLSearchParams(location.search).get("tabId"));
  if (forced) return browser.tabs.get(forced);
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  return tab;
}

export function Popup() {
  const [state, setState] = useState<State>({ kind: "loading" });
  const [settings, setSettings] = useState<Settings | null>(null);
  const [page, setPage] = useState<PageData | null>(null);
  const [existing, setExisting] = useState<ItemSummary | null>(null);
  const [allTags, setAllTags] = useState<string[]>([]);
  const [collections, setCollections] = useState<Collection[]>([]);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [selection, setSelection] = useState<SelectionData | null>(null);
  const [highlightCount, setHighlightCount] = useState(0);
  /** Com texto selecionado, o popup salva o destaque; dá para trocar para a página inteira. */
  const [mode, setMode] = useState<"link" | "highlight">("link");

  const [title, setTitle] = useState("");
  const [note, setNote] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [collectionIds, setCollectionIds] = useState<string[]>([]);
  const [newCollection, setNewCollection] = useState<string | null>(null);
  const noteRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    (async () => {
      const s = await getSettings();
      if (!s) return setState({ kind: "unconfigured" });
      setSettings(s);
      void flushQueue(); // aproveita para enviar o que ficou pendente

      const tab = await targetTab();
      const [extracted, selected] =
        tab?.id !== undefined ? await Promise.all([extractFromTab(tab.id), selectionFromTab(tab.id)]) : [null, null];
      const data = extracted ?? fallbackPage(tab ?? {});
      if (!data) return setState({ kind: "unsupported" });
      setPage(data);
      setTitle(data.title ?? "");
      setSelection(selected);
      if (selected) setMode("highlight");
      setState({ kind: "ready" });

      // Em paralelo: já está salvo? quais tags e coleções existem?
      const [lookup, tagList, collectionList] = await Promise.allSettled([
        apiRequest<{ item: ItemSummary | null; highlightCount: number }>(s, `/api/items/lookup?url=${encodeURIComponent(data.url)}`),
        apiRequest<{ tags: Tag[] }>(s, "/api/tags"),
        apiRequest<{ collections: Collection[] }>(s, "/api/collections"),
      ]);
      if (lookup.status === "fulfilled") setHighlightCount(lookup.value.highlightCount ?? 0);
      if (lookup.status === "fulfilled" && lookup.value.item) {
        const item = lookup.value.item;
        setExisting(item);
        setTitle(item.title ?? data.title ?? "");
        if (!selected) fillFrom(item);
      } else if (lookup.status === "rejected") {
        setLookupError(lookup.reason instanceof Error ? lookup.reason.message : "Sem conexão com o symb");
      }
      if (tagList.status === "fulfilled") setAllTags(tagList.value.tags.map((t) => t.name));
      if (collectionList.status === "fulfilled") setCollections(collectionList.value.collections);
    })().catch((err) => setState({ kind: "error", message: err instanceof Error ? err.message : String(err) }));
  }, []);

  useEffect(() => {
    if (state.kind === "ready") noteRef.current?.focus();
  }, [state.kind]);

  /** Nota, tags e coleções: as da página (modo página) ou em branco (destaque novo). */
  function fillFrom(item: ItemSummary | null) {
    setNote(item?.note ?? "");
    setTags(item?.tags.map((t) => t.name) ?? []);
    setCollectionIds(item?.collections.map((c) => c.id) ?? []);
  }
  const switchMode = (next: "link" | "highlight") => {
    setMode(next);
    fillFrom(next === "link" ? existing : null);
    noteRef.current?.focus();
  };

  const save = async () => {
    if (!settings || !page || state.kind === "saving") return;
    setState({ kind: "saving" });
    try {
      if (mode === "highlight" && selection) {
        const result = await saveHighlight(settings, { ...page, title: title.trim() || page.title }, selection, {
          note,
          tags,
          collectionIds,
        });
        if (result.status === "queued") return setState({ kind: "queued" });
        setState({ kind: "saved", itemId: result.item.id, label: "Destaque salvo" });
        setTimeout(() => window.close(), 1600);
        return;
      }
      const result = await saveLink(settings, page, {
        title,
        note,
        tags,
        collectionIds,
        existingId: existing?.id,
      });
      if (result.status === "queued") return setState({ kind: "queued" });
      setState({ kind: "saved", itemId: result.item.id, label: existing || result.deduped ? "Atualizado" : "Salvo" });
      setTimeout(() => window.close(), 1600);
    } catch (err) {
      setState({ kind: "error", message: err instanceof Error ? err.message : "Erro ao salvar" });
    }
  };

  const createCollection = async () => {
    const name = newCollection?.trim();
    setNewCollection(null);
    if (!name || !settings) return;
    const found = collections.find((c) => c.name.toLowerCase() === name.toLowerCase());
    if (found) return setCollectionIds((ids) => (ids.includes(found.id) ? ids : [...ids, found.id]));
    try {
      const c = await apiRequest<Collection>(settings, "/api/collections", { method: "POST", body: { name } });
      setCollections((list) => [c, ...list]);
      setCollectionIds((ids) => [...ids, c.id]);
    } catch (err) {
      setLookupError(err instanceof Error ? err.message : "Erro ao criar coleção");
    }
  };

  // ⌘/Ctrl + Enter salva de qualquer ponto do popup.
  const saveRef = useRef(save);
  saveRef.current = save;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        void saveRef.current();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const openInApp = (path = "/") => settings && void browser.tabs.create({ url: `${settings.appUrl}${path}` });

  // ------------------------------------------------------------------ telas

  if (state.kind === "loading") {
    return (
      <div className="popup" aria-busy="true">
        <Brand />
        <div className="preview">
          <div className="skeleton" style={{ width: 64, height: 64 }} />
          <div className="meta" style={{ display: "grid", gap: 8 }}>
            <div className="skeleton" style={{ width: "90%" }} />
            <div className="skeleton" style={{ width: "50%" }} />
          </div>
        </div>
        <p className="muted" style={{ margin: 0, fontSize: 12 }}>Lendo a página…</p>
      </div>
    );
  }

  if (state.kind === "unconfigured") {
    return (
      <div className="center">
        <Brand />
        <p style={{ margin: 0 }}>Conecte a extensão ao seu symb para começar.</p>
        <button className="btn" onClick={() => browser.runtime.openOptionsPage()}>
          Abrir opções
        </button>
      </div>
    );
  }

  if (state.kind === "unsupported") {
    return (
      <div className="center">
        <Brand />
        <p className="muted" style={{ margin: 0 }}>O navegador não deixa salvar esta página.</p>
      </div>
    );
  }

  if (state.kind === "saved") {
    return (
      <div className="done" role="status">
        <div className="check">✓</div>
        <p className="serif" style={{ margin: 0, fontSize: 18 }}>{state.label}</p>
        <button className="btn-quiet btn" onClick={() => openInApp(`/items/${state.itemId}`)}>
          Abrir no symb ↗
        </button>
      </div>
    );
  }

  if (state.kind === "queued") {
    return (
      <div className="done" role="status">
        <div className="check">…</div>
        <p className="serif" style={{ margin: 0, fontSize: 18 }}>Guardado para enviar depois</p>
        <p className="muted" style={{ margin: 0, fontSize: 13 }}>
          O symb não respondeu agora. A extensão tenta de novo sozinha a cada minuto.
        </p>
      </div>
    );
  }

  const saving = state.kind === "saving";
  const readingMinutes = page?.wordCount ? Math.max(1, Math.round(page.wordCount / 230)) : null;

  return (
    <form
      className="popup"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <div className="top">
        <Brand />
        {existing ? (
          <span className="status saved" data-testid="already-saved">
            Já salvo em {dateFmt.format(new Date(existing.createdAt))}
            {highlightCount ? ` · ${highlightCount} ${highlightCount === 1 ? "destaque" : "destaques"}` : ""}
          </span>
        ) : null}
      </div>

      {page && (
        <div className="preview">
          {page.coverImageUrl ? (
            <img
              src={page.coverImageUrl}
              alt=""
              referrerPolicy="no-referrer"
              onError={(e) => (e.currentTarget.style.display = "none")}
            />
          ) : null}
          <div className="meta">
            <textarea
              className="title-input"
              rows={2}
              value={title}
              aria-label="Título"
              onChange={(e) => setTitle(e.target.value.replace(/\n/g, " "))}
            />
            <div className="site">
              {[page.siteName, page.author, readingMinutes ? `${readingMinutes} min de leitura` : null]
                .filter(Boolean)
                .join(" · ")}
            </div>
          </div>
        </div>
      )}

      {selection && (
        <div className="selection">
          {mode === "highlight" ? (
            <blockquote className="quote" data-testid="selection-quote">
              {selection.text}
            </blockquote>
          ) : null}
          <button
            type="button"
            className="link-btn"
            onClick={() => switchMode(mode === "highlight" ? "link" : "highlight")}
          >
            {mode === "highlight" ? "Salvar a página inteira em vez do trecho" : "Salvar só o trecho selecionado"}
          </button>
        </div>
      )}

      {page && !page.contentText && mode === "link" && (
        <p className="hint" style={{ margin: 0 }}>
          Não parece um artigo: serão salvos o link e as informações da página.
        </p>
      )}

      <textarea
        ref={noteRef}
        className="field note"
        placeholder={mode === "highlight" ? "O que este trecho te fez pensar? (opcional)" : "Uma nota (opcional): por que isto importa?"}
        aria-label="Nota"
        value={note}
        onChange={(e) => setNote(e.target.value)}
      />

      <div className="section">
        <span className="label">Tags</span>
        <TagInput value={tags} onChange={setTags} suggestions={allTags} />
      </div>

      <div className="section">
        <span className="label">Coleções</span>
        <div className="chips">
          {collections.map((c) => {
            const on = collectionIds.includes(c.id);
            return (
              <button
                type="button"
                key={c.id}
                className="chip"
                aria-pressed={on}
                onClick={() => setCollectionIds((ids) => (on ? ids.filter((x) => x !== c.id) : [...ids, c.id]))}
              >
                {on ? "✓ " : ""}
                {c.name}
              </button>
            );
          })}
          {newCollection === null ? (
            <button type="button" className="chip" style={{ borderStyle: "dashed" }} onClick={() => setNewCollection("")}>
              + Nova
            </button>
          ) : (
            <input
              autoFocus
              className="chip"
              style={{ borderColor: "var(--accent)", outline: "none", color: "var(--ink)", width: 140 }}
              placeholder="Nome da coleção"
              value={newCollection}
              onChange={(e) => setNewCollection(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  e.stopPropagation();
                  void createCollection();
                }
                if (e.key === "Escape") {
                  e.preventDefault();
                  setNewCollection(null);
                }
              }}
              onBlur={() => void createCollection()}
            />
          )}
        </div>
      </div>

      {lookupError && <p className="error" style={{ margin: 0 }}>{lookupError}</p>}
      {state.kind === "error" && <p className="error" style={{ margin: 0 }}>{state.message}</p>}

      <div className="actions">
        <span className="kbd">⌘/Ctrl + Enter</span>
        <button type="button" className="btn btn-quiet" onClick={() => openInApp()}>
          Abrir symb
        </button>
        <button type="submit" className="btn" disabled={saving}>
          {saving ? "Salvando…" : mode === "highlight" ? "Salvar destaque" : existing ? "Atualizar" : "Salvar"}
        </button>
      </div>
    </form>
  );
}

function Brand() {
  return (
    <span className="brand">
      <svg viewBox="0 0 32 20" width="22" height="14" aria-hidden>
        <circle cx="10" cy="10" r="8" fill="none" stroke="currentColor" strokeWidth="2.2" />
        <circle cx="22" cy="10" r="8" fill="none" stroke="currentColor" strokeWidth="2.2" opacity=".6" />
      </svg>
      symb
    </span>
  );
}
