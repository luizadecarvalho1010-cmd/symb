import type { CreateItemResult, Item } from "@symb/shared";
import { browser } from "wxt/browser";
import { apiRequest, ApiError } from "./api";
import type { PageData } from "./extract";
import { enqueue } from "./queue";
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
