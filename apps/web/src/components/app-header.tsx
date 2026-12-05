import Link from "next/link";
import { Suspense } from "react";
import { Logo } from "./logo";
import { NavLinks } from "./nav-links";
import { NewNoteDialog } from "./new-note-dialog";
import { SearchBox } from "./search-box";

export function AppHeader() {
  return (
    <header className="sticky top-0 z-20 border-b border-line/70 bg-paper/85 backdrop-blur-md">
      <div className="relative mx-auto flex h-14 max-w-[1400px] items-center gap-3 px-4 sm:gap-4 sm:px-6">
        <Link href="/" aria-label="symb, início" className="shrink-0">
          <Logo />
        </Link>
        <div className="min-w-0 flex-1">
          <NavLinks />
        </div>
        <Suspense fallback={null}>
          <SearchBox />
        </Suspense>
        <NewNoteDialog />
        <Link
          href="/settings"
          className="grid size-8 shrink-0 place-items-center rounded-full text-muted transition hover:bg-sunken hover:text-ink"
          aria-label="Configurações"
          title="Configurações"
        >
          <svg viewBox="0 0 20 20" className="size-[18px]" fill="none" stroke="currentColor" strokeWidth="1.5">
            <circle cx="10" cy="10" r="2.5" />
            <path d="M10 2.5v2M10 15.5v2M17.5 10h-2M4.5 10h-2M15.3 4.7l-1.4 1.4M6.1 13.9l-1.4 1.4M15.3 15.3l-1.4-1.4M6.1 6.1 4.7 4.7" />
          </svg>
        </Link>
      </div>
    </header>
  );
}
