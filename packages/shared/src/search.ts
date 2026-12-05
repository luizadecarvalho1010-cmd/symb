/**
 * Busca de texto: interpreta o que a pessoa digita e gera uma consulta tsquery do Postgres.
 *
 * Sintaxe (toda opcional):
 *   palavras soltas      → todas precisam aparecer (em qualquer ordem); a partir de 3 letras,
 *                          também acha palavras que começam assim ("atenc" acha "atenção")
 *   "frase exata"        → as palavras juntas, nessa ordem
 *   -palavra, -"frase"   → exclui
 *   a ou b / a OR b      → qualquer uma das duas
 *
 * Acentos e maiúsculas não importam: o banco compara sem acento (unaccent) dos dois lados.
 */

export const MAX_SEARCH_CHARS = 300;
const MAX_TERMS = 24;
const PREFIX_MIN = 3;

export interface SearchTerm {
  /** palavras (sem pontuação) que formam o termo; frase = mais de uma */
  words: string[];
  phrase: boolean;
  negate: boolean;
}

export interface ParsedSearch {
  /** grupos ligados por E; dentro de cada grupo, termos ligados por OU */
  groups: SearchTerm[][];
  /** consulta para to_tsquery('simple', immutable_unaccent(...)); null se não sobrou nada */
  tsquery: string | null;
  /** a mesma consulta, mas só nos campos de peso A e B (título, tags, trechos, notas, descrição) */
  tsqueryStrong: string | null;
  /** palavras a destacar nos resultados (sem as excluídas) */
  highlight: string[];
}

/** Minúsculas e sem acentos (para comparar e destacar). */
export function foldText(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/ß/g, "ss")
    .replace(/æ/g, "ae")
    .replace(/œ/g, "oe")
    .replace(/ø/g, "o")
    .replace(/ł/g, "l");
}

/** Quebra em palavras como o Postgres faz (letras e números; o resto separa). */
const words = (text: string) => text.match(/[\p{L}\p{N}]+/gu) ?? [];

function tokenize(input: string): { text: string; phrase: boolean; negate: boolean }[] {
  const tokens: { text: string; phrase: boolean; negate: boolean }[] = [];
  const re = /(-?)"([^"]*)"?|(\S+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(input))) {
    if (m[2] !== undefined) tokens.push({ text: m[2], phrase: true, negate: m[1] === "-" });
    else {
      const raw = m[3]!;
      const negate = raw.length > 1 && raw.startsWith("-");
      tokens.push({ text: negate ? raw.slice(1) : raw, phrase: false, negate });
    }
  }
  return tokens;
}

const lexeme = (w: string) => `'${w}'`; // sem aspas dentro: só letras e números chegam aqui

function termQuery(t: SearchTerm, weights = ""): string {
  const last = t.words.length - 1;
  const w8 = t.negate ? "" : weights;
  const parts = t.words.map((w, i) => {
    // Prefixo só no fim de palavra solta: "e-mail" vira 'e' <-> 'mail':*
    const prefix = !t.phrase && i === last && [...w].length >= PREFIX_MIN;
    return prefix ? `${lexeme(w)}:*${w8}` : w8 ? `${lexeme(w)}:${w8}` : lexeme(w);
  });
  const q = parts.length > 1 ? `(${parts.join(" <-> ")})` : parts[0]!;
  return t.negate ? `!${q}` : q;
}

export function parseSearch(input: string): ParsedSearch {
  const tokens = tokenize(input.slice(0, MAX_SEARCH_CHARS));
  const groups: SearchTerm[][] = [];
  let joinNext = false;
  let count = 0;

  for (const tok of tokens) {
    if (!tok.phrase && !tok.negate && /^(ou|or|\|)$/i.test(tok.text)) {
      if (groups.length) joinNext = true;
      continue;
    }
    const ws = words(tok.text);
    if (!ws.length || count >= MAX_TERMS) continue;
    count++;
    const term: SearchTerm = { words: ws, phrase: tok.phrase && ws.length > 1, negate: tok.negate };
    if (joinNext && groups.length) groups[groups.length - 1]!.push(term);
    else groups.push([term]);
    joinNext = false;
  }

  // Só exclusões ("-x") não fazem uma busca útil sozinhas.
  const positive = groups.filter((g) => g.some((t) => !t.negate));
  const build = (weights?: string) =>
    groups
      .map((g) => (g.length > 1 ? `(${g.map((t) => termQuery(t, weights)).join(" | ")})` : termQuery(g[0]!, weights)))
      .join(" & ");
  const tsquery = positive.length ? build() : null;
  const tsqueryStrong = positive.length ? build("AB") : null;

  const highlight = [
    ...new Set(groups.flat().filter((t) => !t.negate).flatMap((t) => t.words.map(foldText))),
  ].sort((a, b) => b.length - a.length);

  return { groups, tsquery, tsqueryStrong, highlight };
}

/**
 * Intervalos [início, fim) de `text` que casam com as palavras (sem acento, começo de palavra).
 * Usado para marcar os termos encontrados nos resultados.
 */
export function findMatches(text: string, terms: string[]): [number, number][] {
  if (!text || !terms.length) return [];
  // Dobra caractere a caractere, guardando de onde veio cada um (ç → c, ã → a...).
  let folded = "";
  const origin: number[] = [];
  let i = 0;
  for (const ch of text) {
    const f = foldText(ch);
    for (let k = 0; k < f.length; k++) origin.push(i);
    folded += f;
    i += ch.length;
  }
  origin.push(text.length);

  const ranges: [number, number][] = [];
  const isWordChar = (c: string | undefined) => !!c && /[\p{L}\p{N}]/u.test(c);
  for (const term of terms) {
    if (!term) continue;
    let from = 0;
    for (;;) {
      const at = folded.indexOf(term, from);
      if (at < 0) break;
      from = at + term.length;
      if (isWordChar(folded[at - 1])) continue; // só no começo de palavra
      let end = at + term.length;
      while (isWordChar(folded[end])) end++; // marca a palavra inteira ("atenc" → "atenção")
      ranges.push([origin[at]!, origin[end] ?? text.length]);
    }
  }
  ranges.sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const r of ranges) {
    const prev = merged[merged.length - 1];
    if (prev && r[0] <= prev[1]) prev[1] = Math.max(prev[1], r[1]);
    else merged.push([...r]);
  }
  return merged;
}
