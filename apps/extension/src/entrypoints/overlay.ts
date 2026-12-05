import { browser } from "wxt/browser";
import type { OverlayState, RuntimeMessage, RuntimeReply } from "@/lib/messages";

/**
 * Cartão discreto no canto da página depois de salvar um destaque ou imagem pelo menu.
 * Permite acrescentar nota e tags, desfazer ou abrir no symb. Fica num Shadow DOM próprio,
 * então nem o CSS da página o afeta, nem ele afeta a página.
 */

const AUTO_CLOSE_MS = 6000;

const CSS = `
:host { all: initial; }
.card {
  --paper:#fcfbf8; --ink:#23221f; --muted:#8a857c; --line:#e2ddd3; --accent:#4f6b55; --soft:#e3eadf; --danger:#a4493d; --sunken:#ede9e1;
  position: fixed; right: 20px; bottom: 20px; z-index: 2147483647; width: 320px; box-sizing: border-box;
  background: var(--paper); color: var(--ink); border: 1px solid var(--line); border-radius: 12px;
  box-shadow: 0 12px 32px rgba(35,34,31,.14), 0 2px 6px rgba(35,34,31,.08);
  font: 13.5px/1.45 ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  padding: 14px; display: grid; gap: 10px; animation: symb-in .16s ease-out;
  transition: opacity .16s ease, transform .16s ease;
}
.card.out { opacity: 0; transform: translateY(6px); }
@keyframes symb-in { from { opacity: 0; transform: translateY(8px); } }
@media (prefers-color-scheme: dark) {
  .card { --paper:#1d1c19; --ink:#ebe7df; --muted:#8f8a80; --line:#2f2d29; --accent:#95b59b; --soft:#263027; --danger:#d98a7e; --sunken:#2a2825; }
}
@media (prefers-reduced-motion: reduce) { .card { animation: none; transition: none; } }
* { box-sizing: border-box; font: inherit; color: inherit; }
.head { display: flex; align-items: center; gap: 8px; }
.dot { width: 18px; height: 18px; border-radius: 50%; display: grid; place-items: center; font-size: 11px;
       background: var(--soft); color: var(--accent); flex: none; }
.err .dot { background: transparent; color: var(--danger); border: 1px solid var(--danger); }
.title { font-weight: 600; flex: 1; }
.x { border: 0; background: none; color: var(--muted); cursor: pointer; font-size: 16px; line-height: 1; padding: 2px 4px; }
.x:hover { color: var(--ink); }
.quote { margin: 0; padding-left: 10px; border-left: 2px solid var(--accent); color: var(--ink);
         font-family: "Newsreader", "Iowan Old Style", Georgia, serif; font-size: 14.5px;
         display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
.thumb { max-height: 120px; max-width: 100%; border-radius: 8px; object-fit: contain; justify-self: start; background: var(--sunken); }
.muted { color: var(--muted); margin: 0; }
textarea, input { width: 100%; border: 1px solid var(--line); background: transparent; border-radius: 8px;
                  padding: 7px 9px; outline: none; resize: vertical; }
textarea { min-height: 54px; }
textarea:focus, input:focus { border-color: var(--accent); }
.row { display: flex; align-items: center; gap: 4px; }
.row .grow { flex: 1; }
button.b { border: 0; border-radius: 8px; padding: 7px 10px; cursor: pointer; background: transparent; color: var(--muted); }
button.b:hover { color: var(--ink); }
button.primary { background: var(--ink); color: var(--paper); font-weight: 500; }
button.primary:hover { color: var(--paper); opacity: .9; }
button:focus-visible, textarea:focus-visible, input:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
`;

type Api = { render: (s: OverlayState) => void };

function send(message: RuntimeMessage): Promise<RuntimeReply> {
  return browser.runtime.sendMessage(message) as Promise<RuntimeReply>;
}

function create(): Api {
  // Um cartão anterior ainda saindo de cena (animação) não deve se sobrepor ao novo.
  document.querySelectorAll("symb-overlay").forEach((n) => n.remove());
  const host = document.createElement("symb-overlay");
  host.style.all = "initial";
  const root = host.attachShadow({ mode: "open" });
  const style = document.createElement("style");
  style.textContent = CSS;
  const card = document.createElement("div");
  card.className = "card";
  card.setAttribute("role", "dialog");
  card.setAttribute("aria-label", "symb");
  root.append(style, card);
  document.documentElement.append(host);

  let touched = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let closed = false;

  const close = () => {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    document.removeEventListener("keydown", onKey, true);
    card.classList.add("out");
    setTimeout(() => host.remove(), 180);
    delete (globalThis as { __symbOverlayApi?: Api }).__symbOverlayApi;
  };
  const schedule = () => {
    clearTimeout(timer);
    if (!touched) timer = setTimeout(close, AUTO_CLOSE_MS);
  };
  const touch = () => {
    touched = true;
    clearTimeout(timer);
  };
  card.addEventListener("pointerenter", () => clearTimeout(timer));
  card.addEventListener("pointerleave", schedule);
  card.addEventListener("focusin", touch);

  let finish: () => Promise<void> = async () => close();
  function onKey(e: KeyboardEvent) {
    if (e.key === "Escape") {
      e.stopPropagation();
      void finish();
    } else if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && card.contains(root.activeElement)) {
      e.preventDefault();
      void finish();
    }
  }
  document.addEventListener("keydown", onKey, true);

  const el = <K extends keyof HTMLElementTagNameMap>(
    tag: K,
    props: Record<string, unknown> = {},
    ...children: (Node | string)[]
  ): HTMLElementTagNameMap[K] => {
    const node = Object.assign(document.createElement(tag), props) as HTMLElementTagNameMap[K];
    node.append(...children);
    return node;
  };
  const header = (title: string, mark: string) => {
    const x = el("button", { className: "x", title: "Fechar (Esc)", textContent: "×" });
    x.setAttribute("aria-label", "Fechar");
    x.addEventListener("click", () => void finish());
    return el("div", { className: "head" }, el("span", { className: "dot", textContent: mark }), el("span", { className: "title", textContent: title }), x);
  };

  const render = (next: OverlayState) => {
    card.classList.toggle("err", next.kind === "error");
    const noun = next.kind !== "error" && next.what === "image" ? "Imagem" : "Destaque";

    if (next.kind === "saving") {
      card.replaceChildren(header(`Salvando ${noun.toLowerCase()}…`, "…"));
      finish = async () => close();
      return;
    }
    if (next.kind === "queued") {
      card.replaceChildren(
        header(`${noun} guardad${noun === "Imagem" ? "a" : "o"} para enviar depois`, "…"),
        el("p", { className: "muted", textContent: "O symb não respondeu agora. A extensão tenta de novo sozinha." }),
      );
      finish = async () => close();
      return schedule();
    }
    if (next.kind === "error") {
      card.replaceChildren(header("Não foi possível salvar", "!"), el("p", { className: "muted", textContent: next.message }));
      finish = async () => close();
      return schedule();
    }

    // Salvo: nota e tags opcionais.
    const note = el("textarea", { placeholder: "Uma nota (opcional)" });
    note.setAttribute("aria-label", "Nota");
    const tags = el("input", { placeholder: "Tags, separadas por vírgula" });
    tags.setAttribute("aria-label", "Tags");
    const listId = "symb-tags";
    tags.setAttribute("list", listId);
    const datalist = el("datalist", { id: listId }, ...next.tagSuggestions.map((t) => el("option", { value: t })));

    const parsedTags = () => [...new Set(tags.value.split(",").map((t) => t.trim()).filter(Boolean))];
    const undo = el("button", { className: "b", textContent: "Desfazer" });
    const open = el("button", { className: "b", textContent: "Abrir no symb ↗" });
    const done = el("button", { className: "b primary", textContent: "Concluir" });

    const saved = next;
    finish = async () => {
      const text = note.value.trim();
      const tagList = parsedTags();
      if (!text && tagList.length === 0) return close();
      done.disabled = true;
      done.textContent = "Salvando…";
      const reply = await send({ type: "symb:update", id: saved.itemId, note: text || null, tags: tagList });
      if (reply.ok) return close();
      done.disabled = false;
      done.textContent = "Concluir";
      render({ kind: "error", message: reply.error });
    };
    undo.addEventListener("click", async () => {
      undo.disabled = true;
      const reply = await send({ type: "symb:undo", ids: saved.undoIds });
      if (!reply.ok) return render({ kind: "error", message: reply.error });
      card.replaceChildren(header(`${noun} removid${noun === "Imagem" ? "a" : "o"}`, "↺"));
      finish = async () => close();
      touched = false;
      timer = setTimeout(close, 1500);
    });
    open.addEventListener("click", () => void send({ type: "symb:open", id: saved.itemId }));
    done.addEventListener("click", () => void finish());

    const preview = saved.imageSrc
      ? el("img", { className: "thumb", src: saved.imageSrc, alt: "", referrerPolicy: "no-referrer" })
      : saved.snippet
        ? el("blockquote", { className: "quote", textContent: saved.snippet })
        : null;

    card.replaceChildren(
      header(`${noun} salv${noun === "Imagem" ? "a" : "o"}`, "✓"),
      ...(preview ? [preview] : []),
      note,
      tags,
      datalist,
      el("div", { className: "row" }, undo, el("span", { className: "grow" }), open, done),
    );
    schedule();
  };

  return { render };
}

export default defineUnlistedScript(() => {
  const g = globalThis as { __symbOverlayApi?: Api; __symbOverlay?: (s: OverlayState) => void };
  g.__symbOverlay = (s: OverlayState) => {
    g.__symbOverlayApi ??= create();
    g.__symbOverlayApi.render(s);
  };
});
