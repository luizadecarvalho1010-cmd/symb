import type { ItemSummary, ItemType } from "@symb/shared";

const dateFmt = new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "short", year: "numeric" });
const dateFmtShort = new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "short" });

export function formatDate(isoDate: string | null | undefined): string {
  if (!isoDate) return "";
  const d = new Date(isoDate);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return (sameYear ? dateFmtShort : dateFmt).format(d).replace(/\./g, "");
}

export function hostname(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

export const TYPE_LABEL: Record<ItemType, string> = {
  link: "Link",
  highlight: "Destaque",
  image: "Imagem",
  note: "Nota",
};

export const TYPE_LABEL_PLURAL: Record<ItemType, string> = {
  link: "Links",
  highlight: "Destaques",
  image: "Imagens",
  note: "Notas",
};

function firstWords(text: string, n = 12): string {
  const words = text.replace(/\s+/g, " ").trim().split(" ");
  return words.slice(0, n).join(" ") + (words.length > n ? "…" : "");
}

/** Um título para mostrar, mesmo quando o item não tem título. */
export function itemTitle(item: Pick<ItemSummary, "type" | "title" | "highlightText" | "note" | "url">): string {
  if (item.title) return item.title;
  if (item.type === "highlight" && item.highlightText) return firstWords(item.highlightText);
  if (item.note) return firstWords(item.note);
  return hostname(item.url) ?? TYPE_LABEL[item.type];
}

/** Fonte da imagem principal do card (cópia no Storage na etapa d; por ora a URL original). */
export function itemImage(item: Pick<ItemSummary, "type" | "imageUrl" | "coverImageUrl">): string | null {
  return item.type === "image" ? item.imageUrl : item.coverImageUrl;
}

export function sourceLabel(item: Pick<ItemSummary, "siteName" | "url" | "author">): string | null {
  return item.siteName ?? hostname(item.url);
}

export function plural(n: number, one: string, many: string): string {
  return `${n.toLocaleString("pt-BR")} ${n === 1 ? one : many}`;
}
