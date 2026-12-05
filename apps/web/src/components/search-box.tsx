"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";

const DEBOUNCE_MS = 250;

/**
 * Busca no cabeçalho. Os resultados aparecem enquanto você digita (em /search).
 * Atalhos: "/" ou ⌘/Ctrl+K focam; Esc limpa e sai.
 */
export function SearchBox() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const onSearchPage = pathname === "/search";
  const urlQuery = onSearchPage ? (params.get("q") ?? "") : "";

  const [value, setValue] = useState(urlQuery);
  const [open, setOpen] = useState(false); // no celular, o campo abre por cima do cabeçalho
  const input = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  // A URL mudou por fora (voltar, link): acompanha, a menos que você esteja digitando.
  useEffect(() => {
    if (document.activeElement !== input.current) setValue(urlQuery);
  }, [urlQuery]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement).closest("input, textarea, select, [contenteditable=true]");
      const slash = e.key === "/" && !typing && !e.metaKey && !e.ctrlKey && !e.altKey;
      const cmdK = e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey);
      if (!slash && !cmdK) return;
      e.preventDefault();
      setOpen(true);
      requestAnimationFrame(() => {
        input.current?.focus();
        input.current?.select();
      });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => () => clearTimeout(timer.current), []);

  function go(q: string) {
    clearTimeout(timer.current);
    // Na página de busca, mantém os filtros (tipo, tag) e troca só o texto, sem empilhar histórico.
    const next = new URLSearchParams(onSearchPage ? params.toString() : "");
    if (q.trim()) next.set("q", q.trim());
    else next.delete("q");
    const href = next.size ? `/search?${next}` : "/search";
    if (onSearchPage) router.replace(href, { scroll: false });
    else if (q.trim()) router.push(href);
  }

  return (
    <form
      role="search"
      className="contents"
      onSubmit={(e) => {
        e.preventDefault();
        go(value);
      }}
    >
      <button
        type="button"
        className="grid size-8 shrink-0 place-items-center rounded-full text-muted transition hover:bg-sunken hover:text-ink sm:hidden"
        aria-label="Buscar"
        onClick={() => {
          setOpen(true);
          requestAnimationFrame(() => input.current?.focus());
        }}
      >
        <SearchIcon />
      </button>
      <label
        className={`${open ? "absolute inset-x-3 top-2.5 z-10 flex" : "hidden"} h-9 items-center gap-2 rounded-full border border-line bg-surface px-3 text-muted transition-colors focus-within:border-accent focus-within:text-ink sm:static sm:flex sm:h-8 sm:w-56 sm:shrink-0 lg:w-72`}
      >
        <SearchIcon />
        <input
          ref={input}
          type="search"
          value={value}
          placeholder="Buscar"
          aria-label="Buscar na biblioteca"
          aria-keyshortcuts="/ Control+K Meta+K"
          enterKeyHint="search"
          autoComplete="off"
          spellCheck={false}
          className="min-w-0 flex-1 bg-transparent text-[14px] text-ink focus-in-parent outline-none placeholder:text-muted [&::-webkit-search-cancel-button]:hidden"
          onChange={(e) => {
            const q = e.target.value;
            setValue(q);
            clearTimeout(timer.current);
            timer.current = setTimeout(() => go(q), DEBOUNCE_MS);
          }}
          onKeyDown={(e) => {
            if (e.key !== "Escape") return;
            e.preventDefault();
            if (value) {
              setValue("");
              if (onSearchPage) go("");
            } else {
              setOpen(false);
              input.current?.blur();
            }
          }}
          onBlur={() => !value && setOpen(false)}
        />
        {value ? (
          <button
            type="button"
            className="-mr-1 grid size-5 place-items-center rounded-full text-muted hover:text-ink"
            aria-label="Limpar busca"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              setValue("");
              if (onSearchPage) go("");
              input.current?.focus();
            }}
          >
            ×
          </button>
        ) : (
          <kbd className="hidden rounded border border-line px-1.5 font-sans text-[11px] text-muted sm:inline">/</kbd>
        )}
      </label>
    </form>
  );
}

function SearchIcon() {
  return (
    <svg viewBox="0 0 20 20" className="size-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden>
      <circle cx="9" cy="9" r="5.5" />
      <path d="m13.2 13.2 3.3 3.3" strokeLinecap="round" />
    </svg>
  );
}
