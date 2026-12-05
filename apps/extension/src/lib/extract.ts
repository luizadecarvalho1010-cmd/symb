import { isProbablyReaderable, Readability } from "@mozilla/readability";

/**
 * Lê a página aberta e devolve o que vale guardar: metadados e o texto principal do artigo.
 * Roda no DOM já renderizado do seu navegador, então funciona em posts pagos do Substack
 * que você já pode ler (o servidor nunca conseguiria buscar esse conteúdo sozinho).
 */
export interface PageData {
  url: string;
  title: string | null;
  description: string | null;
  siteName: string | null;
  author: string | null;
  publishedAt: string | null;
  coverImageUrl: string | null;
  contentHtml: string | null;
  contentText: string | null;
  lang: string | null;
  isSubstack: boolean;
  wordCount: number;
}

/** Acima disso o HTML é descartado (fica só o texto), para caber no limite de requisição da Vercel. */
const MAX_HTML_CHARS = 3_000_000;
const MIN_ARTICLE_CHARS = 280;

/** Blocos do Substack que não são o texto: convites para assinar, botões, rodapés, comentários. */
const SUBSTACK_NOISE = [
  ".subscription-widget-wrap",
  ".subscription-widget-wrap-editor",
  ".subscribe-widget",
  "[data-component-name='SubscribeWidget']",
  "[data-component-name='ButtonCreateButton']",
  ".captioned-button-wrap",
  ".button-wrapper",
  ".post-footer",
  ".post-ufi",
  ".share-dialog",
  ".paywall",
  ".paywall-jump",
  ".comments-section",
  ".footnote-anchor-container",
  ".image-link-expand",
];

export function extractPage(doc: Document, pageUrl: string): PageData {
  const ld = readJsonLd(doc);
  const isSubstack = detectSubstack(doc, pageUrl);

  const title =
    clean(meta(doc, "og:title")) ??
    clean(ld?.headline) ??
    clean(meta(doc, "twitter:title")) ??
    clean(stripSiteSuffix(doc.title));

  const siteName = clean(meta(doc, "og:site_name")) ?? clean(ld?.publisher) ?? hostnameOf(pageUrl);

  const data: PageData = {
    url: chooseUrl(doc, pageUrl),
    title,
    description: clean(meta(doc, "og:description") ?? meta(doc, "description") ?? meta(doc, "twitter:description")),
    siteName,
    author: clean(authorFromMeta(doc)) ?? clean(ld?.author),
    publishedAt:
      toIso(meta(doc, "article:published_time")) ??
      toIso(ld?.datePublished) ??
      toIso(doc.querySelector("time[datetime]")?.getAttribute("datetime")),
    coverImageUrl: absolute(meta(doc, "og:image") ?? meta(doc, "twitter:image") ?? ld?.image ?? null, pageUrl),
    contentHtml: null,
    contentText: null,
    lang: doc.documentElement.getAttribute("lang"),
    isSubstack,
    wordCount: 0,
  };

  if (isSubstack || isProbablyReaderable(doc)) {
    const article = readArticle(doc, isSubstack);
    if (article) {
      data.contentText = article.text;
      data.contentHtml = article.html.length <= MAX_HTML_CHARS ? article.html : null;
      data.wordCount = article.text.split(/\s+/).filter(Boolean).length;
      data.title ??= clean(article.title);
      data.author ??= clean(article.byline);
      data.description ??= clean(article.excerpt);
    }
  }
  return data;
}

function readArticle(doc: Document, isSubstack: boolean) {
  const clone = doc.cloneNode(true) as Document;
  if (isSubstack) {
    for (const el of clone.querySelectorAll(SUBSTACK_NOISE.join(","))) el.remove();
  }
  const result = new Readability(clone, { charThreshold: 200, keepClasses: false }).parse();
  if (!result?.content) return null;
  const text = htmlToText(result.content, doc);
  if (text.length < MIN_ARTICLE_CHARS) return null;
  return { html: result.content, text, title: result.title, byline: result.byline, excerpt: result.excerpt };
}

/** Texto puro preservando parágrafos (o textContent cola tudo numa linha só). */
export function htmlToText(html: string, doc: Document): string {
  const box = doc.createElement("div");
  box.innerHTML = html;
  const blocks = "p,h1,h2,h3,h4,h5,h6,li,blockquote,pre,figcaption,tr,dt,dd,div,section,article,figure";
  for (const el of box.querySelectorAll(blocks)) el.append(doc.createTextNode("\n\n"));
  for (const br of box.querySelectorAll("br")) br.replaceWith(doc.createTextNode("\n"));
  return (box.textContent ?? "")
    .replace(/[ \t ]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// ---------------------------------------------------------------------------
// Metadados
// ---------------------------------------------------------------------------

function meta(doc: Document, key: string): string | null {
  const el =
    doc.querySelector(`meta[property="${key}"]`) ??
    doc.querySelector(`meta[name="${key}"]`) ??
    doc.querySelector(`meta[itemprop="${key}"]`);
  return el?.getAttribute("content") ?? null;
}

function authorFromMeta(doc: Document): string | null {
  const value = meta(doc, "author") ?? meta(doc, "article:author") ?? meta(doc, "twitter:creator");
  // article:author às vezes é a URL do perfil, que não serve como nome.
  if (!value || /^https?:\/\//.test(value)) return null;
  return value;
}

interface LdInfo {
  headline?: string;
  author?: string;
  datePublished?: string;
  image?: string;
  publisher?: string;
}

const ARTICLE_TYPES = /^(Article|NewsArticle|BlogPosting|SocialMediaPosting|Report|ScholarlyArticle|TechArticle)$/;

function readJsonLd(doc: Document): LdInfo | null {
  for (const script of doc.querySelectorAll('script[type="application/ld+json"]')) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(script.textContent ?? "");
    } catch {
      continue;
    }
    const nodes = flattenLd(parsed);
    const article = nodes.find((n) => [n["@type"]].flat().some((t) => typeof t === "string" && ARTICLE_TYPES.test(t)));
    if (!article) continue;
    return {
      headline: str(article.headline) ?? str(article.name),
      author: names(article.author),
      datePublished: str(article.datePublished),
      image: imageUrl(article.image),
      publisher: names(article.publisher),
    };
  }
  return null;
}

type LdNode = Record<string, unknown>;

function flattenLd(value: unknown): LdNode[] {
  if (Array.isArray(value)) return value.flatMap(flattenLd);
  if (value && typeof value === "object") {
    const node = value as LdNode;
    return [node, ...(node["@graph"] ? flattenLd(node["@graph"]) : [])];
  }
  return [];
}

const str = (v: unknown): string | undefined => (typeof v === "string" && v.trim() ? v.trim() : undefined);

function names(v: unknown): string | undefined {
  const list = [v].flat().map((a) => (typeof a === "string" ? a : str((a as LdNode | null)?.name)));
  const joined = list.filter(Boolean).join(", ");
  return joined || undefined;
}

function imageUrl(v: unknown): string | undefined {
  const first = [v].flat()[0];
  return typeof first === "string" ? first : str((first as LdNode | null)?.url);
}

function detectSubstack(doc: Document, pageUrl: string): boolean {
  if (hostnameOf(pageUrl)?.endsWith("substack.com")) return true;
  return Boolean(
    doc.querySelector(
      'link[href*="substackcdn.com"], script[src*="substackcdn.com"], meta[content*="substackcdn.com"], meta[name="generator"][content*="Substack" i]',
    ),
  );
}

/**
 * A URL canônica é melhor (ex.: post do Substack aberto pelo leitor do app ou com ?r=...),
 * mas alguns sites apontam a canônica para a página inicial. Nesse caso, fica a URL atual.
 */
function chooseUrl(doc: Document, pageUrl: string): string {
  const canonical = absolute(doc.querySelector('link[rel="canonical"]')?.getAttribute("href") ?? null, pageUrl);
  if (!canonical) return pageUrl;
  try {
    const c = new URL(canonical);
    const current = new URL(pageUrl);
    if (c.pathname.length <= 1 && current.pathname.length > 1) return pageUrl;
    return canonical;
  } catch {
    return pageUrl;
  }
}

function stripSiteSuffix(title: string): string {
  // "Título do post | Nome do site" → "Título do post" (só se sobrar algo razoável)
  const parts = title.split(/\s+[|–—·]\s+/);
  return parts.length > 1 && parts[0]!.length >= 12 ? parts[0]! : title;
}

function clean(v: string | null | undefined): string | null {
  if (!v) return null;
  const s = v.replace(/\s+/g, " ").trim();
  return s || null;
}

function toIso(v: string | null | undefined): string | null {
  if (!v) return null;
  const t = Date.parse(v);
  return Number.isNaN(t) ? null : new Date(t).toISOString();
}

function absolute(v: string | null, base: string): string | null {
  if (!v) return null;
  try {
    const u = new URL(v, base);
    return u.protocol === "http:" || u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
}

function hostnameOf(url: string): string | null {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}
