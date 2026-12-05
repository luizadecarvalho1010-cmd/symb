/** Marca do symb: dois círculos que se cruzam (duas ideias que se encontram). */
export function Logo({ className = "" }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 ${className}`}>
      <svg viewBox="0 0 32 20" className="h-[14px] w-auto text-accent" aria-hidden>
        <circle cx="10" cy="10" r="8" fill="none" stroke="currentColor" strokeWidth="2.2" />
        <circle cx="22" cy="10" r="8" fill="none" stroke="currentColor" strokeWidth="2.2" opacity=".6" />
      </svg>
      <span className="font-serif text-[1.35rem] leading-none tracking-tight">symb</span>
    </span>
  );
}
