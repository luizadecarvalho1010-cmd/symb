import { MAX_IMAGE_DATA_CHARS, type CreateItemResult, type Item } from "@symb/shared";
import { browser } from "wxt/browser";
import { apiRequest, ApiError } from "./api";
import type { PageData } from "./extract";
import { enqueue } from "./queue";
import type { ImageInfo, SelectionData } from "./selection";
import type { Settings } from "./settings";

/** Limite de corpo de requisição da Vercel é 4,5 MB; ficamos abaixo com folga. */
const MAX_BODY_CHARS = 4_000_000;

/**
 * Injeta o extrator na aba e devolve o resultado.
 * Retorna null em páginas que o navegador não deixa ler (chrome://, loja de extensões, PDFs...).
 */
export async function extractFromTab(tabId: number): Promise<PageData | null> {
  try {
    await browser.scripting.executeScript({ target: { tabId }, files: ["/extractor.js"] });
    const [result] = await browser.scripting.executeScript({
      target: { tabId },
      func: () => (globalThis as unknown as { __symbExtract: () => unknown }).__symbExtract(),
    });
    return (result?.result as PageData | undefined) ?? null;
  } catch (err) {
    console.info("symb: não foi possível ler a página", err);
    return null;
  }
}

/** Dados mínimos quando a página não pode ser lida: só o que a aba informa. */
export function fallbackPage(tab: { url?: string; title?: string }): PageData | null {
  if (!tab.url || !/^https?:/.test(tab.url)) return null;
  return {
    url: tab.url,
    title: tab.title ?? null,
    description: null,
    siteName: null,
    author: null,
    publishedAt: null,
    coverImageUrl: null,
    contentHtml: null,
    contentText: null,
    lang: null,
    isSubstack: false,
    wordCount: 0,
  };
}

export interface SaveOptions {
  title?: string | null;
  note?: string | null;
  tags?: string[];
  collectionIds?: string[];
  /** Item já salvo: depois do POST, nota/tags/coleções são gravadas exatamente como estão no formulário. */
  existingId?: string | null;
}

export function linkPayload(page: PageData, opts: SaveOptions = {}) {
  const payload = {
    type: "link" as const,
    url: page.url,
    title: opts.title?.trim() || page.title,
    description: page.description,
    siteName: page.siteName,
    author: page.author,
    publishedAt: page.publishedAt,
    coverImageUrl: page.coverImageUrl,
    contentHtml: page.contentHtml,
    contentText: page.contentText,
    note: opts.note?.trim() || null,
    tags: opts.tags ?? [],
    collectionIds: opts.collectionIds ?? [],
    metadata: {
      savedWith: "extension",
      lang: page.lang,
      wordCount: page.wordCount || undefined,
      readingMinutes: page.wordCount ? Math.max(1, Math.round(page.wordCount / 230)) : undefined,
    },
  };
  if (JSON.stringify(payload).length > MAX_BODY_CHARS) payload.contentHtml = null;
  if (JSON.stringify(payload).length > MAX_BODY_CHARS) payload.contentText = page.contentText?.slice(0, 1_500_000) ?? null;
  return payload;
}

export type SaveResult = { status: "saved"; item: Item; deduped: boolean } | { status: "queued" };

export async function saveLink(settings: Settings, page: PageData, opts: SaveOptions = {}): Promise<SaveResult> {
  const body = linkPayload(page, opts);
  try {
    const result = await apiRequest<CreateItemResult>(settings, "/api/items", { method: "POST", body });
    let item = result.item;
    if (opts.existingId || result.deduped) {
      // O POST só acrescenta; aqui o formulário vira a verdade (permite tirar tags/coleções).
      item = await apiRequest<Item>(settings, `/api/items/${item.id}`, {
        method: "PATCH",
        body: { note: body.note, tags: body.tags, collectionIds: body.collectionIds },
      });
    }
    return { status: "saved", item, deduped: result.deduped };
  } catch (err) {
    if (err instanceof ApiError && err.retryable) {
      await enqueue({ label: body.title ?? body.url, path: "/api/items", method: "POST", body });
      return { status: "queued" };
    }
    throw err;
  }
}

// ---------------------------------------------------------------------------
// Destaques e imagens
// ---------------------------------------------------------------------------

type FrameTarget = { tabId: number; frameIds?: number[] };
const target = (tabId: number, frameId?: number): FrameTarget =>
  frameId ? { tabId, frameIds: [frameId] } : { tabId };

/** Trecho selecionado na aba (ou no quadro onde está a seleção), com o parágrafo de contexto. */
export async function selectionFromTab(tabId: number, frameId?: number, fallbackText?: string | null) {
  try {
    await browser.scripting.executeScript({ target: target(tabId, frameId), files: ["/extractor.js"] });
    const [result] = await browser.scripting.executeScript({
      target: target(tabId, frameId),
      func: (fallback: string | null) =>
        (globalThis as unknown as { __symbSelection: (f: string | null) => unknown }).__symbSelection(fallback),
      args: [fallbackText ?? null],
    });
    return (result?.result as SelectionData | null | undefined) ?? null;
  } catch {
    return null;
  }
}

/** Texto alternativo/legenda da imagem e, para data:/blob:, o próprio conteúdo. */
export async function imageInfoFromTab(tabId: number, srcUrl: string, frameId?: number): Promise<ImageInfo | null> {
  try {
    await browser.scripting.executeScript({ target: target(tabId, frameId), files: ["/extractor.js"] });
    const [result] = await browser.scripting.executeScript({
      target: target(tabId, frameId),
      func: (src: string) =>
        (globalThis as unknown as { __symbImageInfo: (s: string) => Promise<unknown> }).__symbImageInfo(src),
      args: [srcUrl],
    });
    return (result?.result as ImageInfo | undefined) ?? null;
  } catch {
    return null;
  }
}

export function highlightPayload(page: PageData, selection: SelectionData, opts: SaveOptions = {}) {
  return {
    type: "highlight" as const,
    url: page.url,
    text: selection.text,
    context: selection.context,
    pageTitle: page.title,
    siteName: page.siteName,
    author: page.author,
    note: opts.note?.trim() || null,
    tags: opts.tags ?? [],
    collectionIds: opts.collectionIds ?? [],
    metadata: {
      savedWith: "extension",
      ...(selection.prefix || selection.suffix ? { prefix: selection.prefix, suffix: selection.suffix } : {}),
    },
  };
}

export type CaptureResult =
  | { status: "saved"; item: Item; /** página criada só por causa deste destaque (o "Desfazer" apaga as duas) */ createdParentId: string | null }
  | { status: "queued" };

/**
 * Salva o destaque ligado à página de origem. Antes, a página é salva com o texto completo
 * (se já existir, só é completada: nada do que você editou se perde).
 */
export async function saveHighlight(
  settings: Settings,
  page: PageData,
  selection: SelectionData,
  opts: SaveOptions = {},
): Promise<CaptureResult> {
  const steps: { label: string; body: unknown }[] = [];
  if (page.contentText || page.description || page.coverImageUrl) {
    steps.push({ label: page.title ?? page.url, body: linkPayload(page) });
  }
  const highlight = highlightPayload(page, selection, opts);
  steps.push({ label: `Destaque: ${selection.text.slice(0, 60)}`, body: highlight });

  let createdParentId: string | null = null;
  for (let i = 0; i < steps.length; i++) {
    try {
      const result = await apiRequest<CreateItemResult>(settings, "/api/items", { method: "POST", body: steps[i]!.body });
      if (i < steps.length - 1) {
        if (!result.deduped) createdParentId = result.item.id;
        continue;
      }
      return { status: "saved", item: result.item, createdParentId };
    } catch (err) {
      if (err instanceof ApiError && err.retryable) {
        for (const step of steps.slice(i)) await enqueue({ ...step, path: "/api/items", method: "POST" });
        return { status: "queued" };
      }
      throw err;
    }
  }
  throw new Error("unreachable");
}

export interface ImageSource {
  srcUrl: string;
  pageUrl?: string | null;
  pageTitle?: string | null;
  siteName?: string | null;
}

export function imagePayload(source: ImageSource, info: ImageInfo | null, opts: SaveOptions = {}) {
  const remote = /^https?:/i.test(source.srcUrl);
  const imageData = remote ? null : (info?.dataUrl ?? null);
  if (!remote && !imageData) throw new Error("Não foi possível ler esta imagem");
  if (imageData && imageData.length > MAX_IMAGE_DATA_CHARS) throw new Error("Imagem grande demais (máx. ~4 MB)");
  return {
    type: "image" as const,
    imageUrl: remote ? source.srcUrl : null,
    imageData,
    alt: info?.alt ?? null,
    pageUrl: source.pageUrl && /^https?:/.test(source.pageUrl) ? source.pageUrl : null,
    pageTitle: source.pageTitle ?? null,
    siteName: source.siteName ?? null,
    note: opts.note?.trim() || null,
    tags: opts.tags ?? [],
    collectionIds: opts.collectionIds ?? [],
    metadata: { savedWith: "extension" },
  };
}

export async function saveImage(
  settings: Settings,
  source: ImageSource,
  info: ImageInfo | null,
  opts: SaveOptions = {},
): Promise<CaptureResult> {
  const body = imagePayload(source, info, opts);
  try {
    const result = await apiRequest<CreateItemResult>(settings, "/api/items", { method: "POST", body });
    return { status: "saved", item: result.item, createdParentId: null };
  } catch (err) {
    if (err instanceof ApiError && err.retryable) {
      await enqueue({ label: body.alt ?? "Imagem", path: "/api/items", method: "POST", body });
      return { status: "queued" };
    }
    throw err;
  }
}
