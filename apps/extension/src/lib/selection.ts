/**
 * O que está selecionado na página: o trecho, o parágrafo de onde ele veio (contexto)
 * e alguns caracteres antes/depois (para, no futuro, reencontrar o trecho na página).
 */
export interface SelectionData {
  text: string;
  context: string | null;
  prefix: string;
  suffix: string;
}

const CONTEXT_CHARS = 320; // de cada lado do trecho
const ANCHOR_CHARS = 64;
const BLOCKS = new Set(["P", "LI", "BLOCKQUOTE", "H1", "H2", "H3", "H4", "H5", "H6", "PRE", "TD", "TH", "DD", "DT", "FIGCAPTION"]);

/** Mantém quebras de parágrafo, junta espaços. */
export function normalizeSelectionText(text: string): string {
  return text
    .replace(/\r/g, "")
    .replace(/[ \t ]+/g, " ")
    .split("\n")
    .map((l) => l.trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const flat = (s: string) => s.replace(/\s+/g, " ").trim();

export function captureSelection(doc: Document, fallbackText?: string | null): SelectionData | null {
  const sel = doc.getSelection();
  const raw = sel && sel.rangeCount > 0 && !sel.isCollapsed ? sel.toString() : (fallbackText ?? "");
  const text = normalizeSelectionText(raw);
  if (!text) return null;
  if (!sel || sel.rangeCount === 0) return { text, context: null, prefix: "", suffix: "" };

  // Bloco (parágrafo, item de lista...) que contém o trecho.
  let node: Node | null = sel.getRangeAt(0).commonAncestorContainer;
  if (node.nodeType !== 1) node = node.parentNode;
  let block = node as Element | null;
  while (block && !BLOCKS.has(block.tagName) && block !== doc.body) block = block.parentElement;
  const container = block && block !== doc.body ? block : (node as Element | null);
  const whole = flat(container?.textContent ?? "");
  const needle = flat(text);
  const at = whole.indexOf(needle);
  if (at < 0) return { text, context: null, prefix: "", suffix: "" };

  const end = at + needle.length;
  const from = Math.max(0, at - CONTEXT_CHARS);
  const to = Math.min(whole.length, end + CONTEXT_CHARS);
  // Corta em limite de palavra para não começar/terminar no meio de uma.
  let context = whole.slice(from, to);
  if (from > 0) context = context.replace(/^\S*\s/, "");
  if (to < whole.length) context = context.replace(/\s\S*$/, "");

  return {
    text,
    context: context.length > needle.length ? context : null,
    prefix: whole.slice(Math.max(0, at - ANCHOR_CHARS), at),
    suffix: whole.slice(end, end + ANCHOR_CHARS),
  };
}

/** Informações de uma imagem da página (alt, legenda) e, se for data:/blob:, o conteúdo. */
export interface ImageInfo {
  alt: string | null;
  dataUrl: string | null;
}

export async function describeImage(doc: Document, srcUrl: string): Promise<ImageInfo> {
  const img = [...doc.images].find((i) => i.currentSrc === srcUrl || i.src === srcUrl) ?? null;
  const caption = img?.closest("figure")?.querySelector("figcaption")?.textContent;
  const alt = flat(img?.alt || caption || "") || null;

  let dataUrl: string | null = null;
  if (srcUrl.startsWith("data:image/")) dataUrl = srcUrl;
  else if (srcUrl.startsWith("blob:")) {
    try {
      const blob = await (await fetch(srcUrl)).blob();
      dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(blob);
      });
    } catch {
      dataUrl = null;
    }
  }
  return { alt, dataUrl };
}
