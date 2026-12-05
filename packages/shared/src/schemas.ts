import { z } from "zod";

/**
 * Contrato da API do symb, usado pelo app web e pela extensão.
 * Os tamanhos máximos abaixo valem por campo (evitam payloads absurdos);
 * não existe limite para a QUANTIDADE de itens.
 */

export const ITEM_TYPES = ["link", "highlight", "image", "note"] as const;
export const itemTypeSchema = z.enum(ITEM_TYPES);
export type ItemType = z.infer<typeof itemTypeSchema>;

const httpUrl = z
  .string()
  .trim()
  .max(8192)
  .refine((v) => {
    try {
      const u = new URL(v);
      return u.protocol === "http:" || u.protocol === "https:";
    } catch {
      return false;
    }
  }, "URL inválida (use http ou https)");

const optionalText = (max: number) =>
  z
    .string()
    .max(max)
    .optional()
    .nullable()
    // Ausente continua ausente (num PATCH, "não mexer"); vazio vira null ("apagar").
    .transform((v) => (v === undefined ? undefined : v === null || v.trim() === "" ? null : v));

const tagNames = z
  .array(z.string().trim().min(1).max(100))
  .max(200)
  .optional()
  .transform((v) => (v ? dedupeCaseInsensitive(v) : undefined));

const collectionIds = z.array(z.uuid()).max(200).optional();

function dedupeCaseInsensitive(values: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const v of values) {
    const key = v.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(v);
    }
  }
  return out;
}

const commonCreate = {
  note: optionalText(100_000),
  tags: tagNames,
  collectionIds,
  metadata: z.record(z.string(), z.unknown()).optional(),
};

export const linkCreateSchema = z.object({
  type: z.literal("link"),
  url: httpUrl,
  title: optionalText(1_000),
  description: optionalText(10_000),
  siteName: optionalText(500),
  author: optionalText(500),
  publishedAt: z.iso.datetime({ offset: true }).optional().nullable(),
  coverImageUrl: httpUrl.optional().nullable(),
  contentHtml: optionalText(5_000_000),
  contentText: optionalText(2_000_000),
  ...commonCreate,
});

export const highlightCreateSchema = z.object({
  type: z.literal("highlight"),
  url: httpUrl,
  text: z.string().trim().min(1).max(50_000),
  context: optionalText(10_000),
  pageTitle: optionalText(1_000),
  siteName: optionalText(500),
  author: optionalText(500),
  ...commonCreate,
});

/** Imagem embutida (data:image/...;base64,...): para imagens que só existem dentro da página. */
export const MAX_IMAGE_DATA_CHARS = 6_000_000; // ~4,4 MB de imagem; cabe no limite de requisição da Vercel
const imageDataUrl = z
  .string()
  .max(MAX_IMAGE_DATA_CHARS)
  .regex(/^data:image\/(png|jpeg|gif|webp|avif|svg\+xml);base64,[A-Za-z0-9+/=\s]+$/, "Imagem embutida inválida");

export const imageCreateSchema = z
  .object({
    type: z.literal("image"),
    imageUrl: httpUrl.optional().nullable(),
    imageData: imageDataUrl.optional().nullable(),
    alt: optionalText(5_000),
    pageUrl: httpUrl.optional().nullable(),
    pageTitle: optionalText(1_000),
    siteName: optionalText(500),
    ...commonCreate,
  })
  .refine((v) => v.imageUrl || v.imageData, { message: "Informe imageUrl ou imageData", path: ["imageUrl"] });

export const noteCreateSchema = z.object({
  type: z.literal("note"),
  title: optionalText(1_000),
  url: httpUrl.optional().nullable(),
  ...commonCreate,
  note: z.string().trim().min(1).max(100_000),
});

export const itemCreateSchema = z.discriminatedUnion("type", [
  linkCreateSchema,
  highlightCreateSchema,
  imageCreateSchema,
  noteCreateSchema,
]);
export type ItemCreateInput = z.input<typeof itemCreateSchema>;
export type ItemCreate = z.output<typeof itemCreateSchema>;

export const itemUpdateSchema = z
  .object({
    title: optionalText(1_000),
    description: optionalText(10_000),
    note: optionalText(100_000),
    /** Substitui o conjunto de tags do item. */
    tags: tagNames,
    /** Substitui o conjunto de coleções do item. */
    collectionIds,
  })
  .strict();
export type ItemUpdateInput = z.input<typeof itemUpdateSchema>;
export type ItemUpdate = z.output<typeof itemUpdateSchema>;

export const itemListQuerySchema = z.object({
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
  type: itemTypeSchema.optional(),
  collection: z.uuid().optional(),
  tag: z.uuid().optional(),
});
export type ItemListQuery = z.output<typeof itemListQuerySchema>;

export const searchQuerySchema = itemListQuerySchema.extend({
  q: z.string().trim().min(1, "Digite o que procurar").max(300),
});
export type SearchQuery = z.output<typeof searchQuerySchema>;


export const collectionCreateSchema = z.object({
  name: z.string().trim().min(1).max(200),
  description: optionalText(5_000),
});
export const collectionUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(200).optional(),
    description: optionalText(5_000),
    coverItemId: z.uuid().nullable().optional(),
  })
  .strict();

export const tagRenameSchema = z.object({ name: z.string().trim().min(1).max(100) });
export const tagMergeSchema = z.object({
  sourceIds: z.array(z.uuid()).min(1).max(500),
  targetId: z.uuid(),
});

export const tokenCreateSchema = z.object({ name: z.string().trim().min(1).max(100) });

// ---------------------------------------------------------------------------
// Respostas
// ---------------------------------------------------------------------------

export interface TagRef {
  id: string;
  name: string;
}
export interface CollectionRef {
  id: string;
  name: string;
}

export interface ItemSummary {
  id: string;
  type: ItemType;
  url: string | null;
  title: string | null;
  description: string | null;
  siteName: string | null;
  author: string | null;
  publishedAt: string | null;
  coverImageUrl: string | null;
  coverImagePath: string | null;
  imageUrl: string | null;
  imagePath: string | null;
  imageAlt: string | null;
  highlightText: string | null;
  note: string | null;
  excerpt: string | null;
  parentId: string | null;
  tags: TagRef[];
  collections: CollectionRef[];
  createdAt: string;
  updatedAt: string;
}

export interface Item extends ItemSummary {
  contentHtml: string | null;
  contentText: string | null;
  highlightContext: string | null;
  metadata: Record<string, unknown>;
  embeddingStatus: "pending" | "done" | "error";
  parent: ItemSummary | null;
  children: ItemSummary[];
}

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

export interface SearchHit extends ItemSummary {
  /** trecho do texto completo onde o termo aparece (só quando ele está no conteúdo) */
  snippet: string | null;
}

export interface SearchPage extends Page<SearchHit> {
  /** total de resultados (só na primeira página) */
  total: number | null;
  /** nada casou exatamente: são resultados parecidos (erros de digitação) */
  approximate: boolean;
  /** palavras a marcar nos resultados, sem acento */
  terms: string[];
}

export interface CreateItemResult {
  item: Item;
  /** true quando a URL já estava salva e o item existente foi atualizado. */
  deduped: boolean;
}

export interface Collection {
  id: string;
  name: string;
  description: string | null;
  coverItemId: string | null;
  itemCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface Tag {
  id: string;
  name: string;
  itemCount: number;
}

export interface ApiToken {
  id: string;
  name: string;
  tokenPrefix: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

export interface ApiError {
  error: { code: string; message: string; details?: unknown };
}

export const shuffleQuerySchema = z.object({
  n: z.coerce.number().int().min(1).max(50).default(12),
  /** "a partir deste item": sorteia entre os de ideia mais próxima */
  from: z.uuid().optional(),
  type: itemTypeSchema.optional(),
  collection: z.uuid().optional(),
  tag: z.uuid().optional(),
});

export const exportQuerySchema = z.object({
  format: z.enum(["json", "markdown"]).default("json"),
});
