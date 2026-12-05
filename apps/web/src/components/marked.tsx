"use client";

import { findMatches } from "@symb/shared";
import { createContext, useContext, useMemo, type ReactNode } from "react";

/** Palavras da busca atual; os cards marcam onde elas aparecem. */
const SearchTerms = createContext<string[]>([]);

export function SearchTermsProvider({ terms, children }: { terms: string[]; children: ReactNode }) {
  return <SearchTerms.Provider value={terms}>{children}</SearchTerms.Provider>;
}

export function Marked({ text }: { text: string | null | undefined }) {
  const terms = useContext(SearchTerms);
  const parts = useMemo(() => {
    if (!text || !terms.length) return null;
    const ranges = findMatches(text, terms);
    if (!ranges.length) return null;
    const out: ReactNode[] = [];
    let at = 0;
    ranges.forEach(([from, to], i) => {
      if (from > at) out.push(text.slice(at, from));
      out.push(
        <mark key={i} className="rounded-[3px] bg-accent-soft px-[1px] text-inherit [box-decoration-break:clone]">
          {text.slice(from, to)}
        </mark>,
      );
      at = to;
    });
    if (at < text.length) out.push(text.slice(at));
    return out;
  }, [text, terms]);
  return <>{parts ?? text}</>;
}
