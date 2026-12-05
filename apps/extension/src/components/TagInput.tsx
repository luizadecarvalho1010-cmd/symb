import { useState } from "react";

/** Tags como chips, com sugestões das tags que você já usa. Enter ou vírgula adiciona. */
export function TagInput({
  value,
  onChange,
  suggestions,
}: {
  value: string[];
  onChange: (tags: string[]) => void;
  suggestions: string[];
}) {
  const [draft, setDraft] = useState("");
  const [active, setActive] = useState(0);

  const lower = value.map((v) => v.toLowerCase());
  const matches = draft.trim()
    ? suggestions
        .filter((s) => !lower.includes(s.toLowerCase()) && s.toLowerCase().includes(draft.trim().toLowerCase()))
        .sort((a, b) => Number(!a.toLowerCase().startsWith(draft.toLowerCase())) - Number(!b.toLowerCase().startsWith(draft.toLowerCase())))
        .slice(0, 6)
    : [];

  const add = (name: string) => {
    const tag = name.trim();
    setDraft("");
    setActive(0);
    if (tag && !lower.includes(tag.toLowerCase())) onChange([...value, tag]);
  };

  return (
    <div style={{ position: "relative" }}>
      <div className="field" style={{ display: "flex", flexWrap: "wrap", gap: 6, padding: "6px 8px" }}>
        {value.map((tag) => (
          <span key={tag} className="chip tag">
            {tag}
            <button type="button" aria-label={`Remover tag ${tag}`} onClick={() => onChange(value.filter((t) => t !== tag))}>
              ×
            </button>
          </span>
        ))}
        <input
          value={draft}
          aria-label="Adicionar tag"
          placeholder={value.length ? "" : "Adicionar tags"}
          onChange={(e) => {
            setDraft(e.target.value.replace(",", ""));
            setActive(0);
            if (e.target.value.endsWith(",")) add(e.target.value.slice(0, -1));
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !(e.metaKey || e.ctrlKey)) {
              if (!draft.trim()) return;
              e.preventDefault();
              add(matches[active] ?? draft);
            } else if (e.key === "ArrowDown" && matches.length) {
              e.preventDefault();
              setActive((a) => (a + 1) % matches.length);
            } else if (e.key === "ArrowUp" && matches.length) {
              e.preventDefault();
              setActive((a) => (a - 1 + matches.length) % matches.length);
            } else if (e.key === "Backspace" && !draft && value.length) {
              onChange(value.slice(0, -1));
            }
          }}
          onBlur={() => draft.trim() && add(draft)}
          style={{ flex: 1, minWidth: 80, border: 0, outline: "none", background: "transparent", padding: "2px 2px" }}
        />
      </div>
      {matches.length > 0 && (
        <ul
          role="listbox"
          style={{
            position: "absolute", zIndex: 10, left: 0, right: 0, top: "calc(100% + 4px)", margin: 0, padding: 4,
            listStyle: "none", background: "var(--surface)", border: "1px solid var(--line)", borderRadius: 8,
            boxShadow: "0 6px 20px -8px rgb(0 0 0 / .2)",
          }}
        >
          {matches.map((m, i) => (
            <li
              key={m}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => {
                e.preventDefault();
                add(m);
              }}
              style={{ padding: "5px 8px", borderRadius: 6, cursor: "pointer", background: i === active ? "var(--sunken)" : "" }}
            >
              {m}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
