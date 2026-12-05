import sanitizeHtml from "sanitize-html";

/**
 * O HTML dos artigos vem de páginas de terceiros: só deixamos passar marcação de leitura.
 * Nada de script, estilo, iframe, formulário ou atributos de evento.
 */
export function sanitizeArticle(html: string): string {
  return sanitizeHtml(html, {
    allowedTags: [
      "p", "br", "hr", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote", "pre", "code",
      "ul", "ol", "li", "strong", "b", "em", "i", "u", "s", "sub", "sup", "mark", "small",
      "a", "img", "figure", "figcaption", "picture", "source",
      "table", "thead", "tbody", "tr", "th", "td", "caption", "span", "div", "abbr", "cite", "q", "dl", "dt", "dd",
    ],
    allowedAttributes: {
      a: ["href", "title", "target", "rel"],
      img: ["src", "srcset", "sizes", "alt", "title", "width", "height", "loading", "referrerpolicy", "decoding"],
      source: ["srcset", "sizes", "type", "media"],
      th: ["colspan", "rowspan"],
      td: ["colspan", "rowspan"],
      abbr: ["title"],
    },
    allowedSchemes: ["http", "https", "mailto"],
    allowedSchemesByTag: { img: ["http", "https", "data"] },
    transformTags: {
      a: sanitizeHtml.simpleTransform("a", { target: "_blank", rel: "noopener noreferrer nofollow" }),
      img: sanitizeHtml.simpleTransform("img", { loading: "lazy", referrerpolicy: "no-referrer", decoding: "async" }),
    },
  });
}
