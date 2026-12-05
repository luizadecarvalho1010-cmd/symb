/**
 * Normaliza uma URL para detectar duplicatas: a mesma página salva duas vezes
 * (com parâmetros de rastreamento, fragmento, barra final etc.) vira uma chave só.
 * A URL original continua guardada; isto é só a chave de comparação.
 */

const TRACKING_PARAMS = new Set([
  "fbclid",
  "gclid",
  "dclid",
  "gbraid",
  "wbraid",
  "msclkid",
  "igshid",
  "mc_cid",
  "mc_eid",
  "ref",
  "ref_src",
  "ref_url",
  "_hsenc",
  "_hsmi",
  "mkt_tok",
  "yclid",
  "triedredirect",
  "showwelcome",
  "publication_id",
  "post_id",
  "isfreemail",
]);

/** Parâmetros que só são lixo no X/Twitter. */
const TWITTER_PARAMS = new Set(["s", "t"]);

/** Parâmetros que só são lixo em páginas do Substack (custom domains incluídos: caminho /p/...). */
const SUBSTACK_PARAMS = new Set(["r", "sd", "next", "open"]);

function isSubstackLike(url: URL): boolean {
  return url.hostname.endsWith("substack.com") || url.pathname.startsWith("/p/");
}

export function normalizeUrl(input: string): string {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return input.trim();
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return url.toString();

  url.protocol = "https:";
  url.hostname = url.hostname.toLowerCase().replace(/^www\./, "").replace(/^m\./, "");
  url.hash = "";
  url.username = "";
  url.password = "";
  if (url.port === "443" || url.port === "80") url.port = "";

  const substack = isSubstackLike(url);
  const twitter = url.hostname === "x.com" || url.hostname === "twitter.com";
  const kept: [string, string][] = [];
  for (const [key, value] of url.searchParams) {
    const k = key.toLowerCase();
    if (k.startsWith("utm_")) continue;
    if (TRACKING_PARAMS.has(k)) continue;
    if (substack && SUBSTACK_PARAMS.has(k)) continue;
    if (twitter && TWITTER_PARAMS.has(k)) continue;
    kept.push([key, value]);
  }
  kept.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  url.search = new URLSearchParams(kept).toString();

  if (url.pathname.length > 1 && url.pathname.endsWith("/")) {
    url.pathname = url.pathname.replace(/\/+$/, "");
  }

  return url.toString();
}

export function hostnameOf(input: string): string | null {
  try {
    return new URL(input).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}
