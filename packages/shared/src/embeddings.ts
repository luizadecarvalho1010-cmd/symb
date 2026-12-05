import { z } from "zod";
import { itemListQuerySchema } from "./schemas";

/**
 * Embeddings: cada item vira um vetor de 384 números que representa o sentido do texto.
 * Itens com vetores próximos tratam de ideias parecidas, mesmo sem palavras em comum.
 *
 * Provedores (troca pela variável EMBEDDINGS_PROVIDER, sem mudar o banco):
 * - "local" (padrão, gratuito): multilingual-e5-small, roda no navegador, sem chave.
 * - "openai": text-embedding-3-small com 384 dimensões, roda no servidor (precisa de OPENAI_API_KEY).
 */

export const EMBEDDING_DIMS = 384;

export const EMBEDDING_PROVIDERS = {
  local: {
    /** identificador gravado em items.embedding_model */
    model: "local:multilingual-e5-small",
    /** repositório no Hugging Face (versão ONNX, para transformers.js) */
    hubModel: "Xenova/multilingual-e5-small",
    runsIn: "browser",
    /**
     * Similaridade mínima para "ideias relacionadas". O e5 dá notas altas até a textos sem
     * relação (~0,7), então o piso é alto. Ajustável com EMBEDDINGS_RELATED_MIN.
     */
    relatedMin: 0.8,
  },
  openai: {
    model: "openai:text-embedding-3-small@384",
    apiModel: "text-embedding-3-small",
    runsIn: "server",
    relatedMin: 0.3,
  },
} as const;
export type EmbeddingProvider = keyof typeof EMBEDDING_PROVIDERS;

/** O modelo lê no máximo ~512 tokens; o começo do texto é o que mais diz sobre ele. */
export const EMBEDDING_TEXT_CHARS = 2_000;

export interface EmbeddableItem {
  type: string;
  title?: string | null;
  description?: string | null;
  siteName?: string | null;
  highlightText?: string | null;
  highlightContext?: string | null;
  imageAlt?: string | null;
  note?: string | null;
  contentText?: string | null;
}

const clean = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();

/**
 * O texto que representa o item. Ordem do mais para o menos característico:
 * o trecho destacado ou a nota vêm antes do título da página de onde vieram.
 */
export function embeddingText(item: EmbeddableItem): string {
  const parts: string[] = [];
  switch (item.type) {
    case "highlight":
      parts.push(clean(item.highlightText), clean(item.note), clean(item.title));
      break;
    case "note":
      parts.push(clean(item.title), clean(item.note));
      break;
    case "image":
      parts.push(clean(item.imageAlt), clean(item.note), clean(item.title));
      break;
    default:
      parts.push(clean(item.title), clean(item.description), clean(item.note), clean(item.contentText));
  }
  return parts.filter(Boolean).join("\n").slice(0, EMBEDDING_TEXT_CHARS).trim();
}

const vector = z
  .array(z.number().finite())
  .length(EMBEDDING_DIMS, `O vetor precisa ter ${EMBEDDING_DIMS} números`);

/** O navegador devolve os vetores que calculou. */
export const embeddingsSaveSchema = z.object({
  model: z.string().min(1).max(200),
  items: z
    .array(
      z.object({
        id: z.uuid(),
        /** updated_at de quando o texto foi lido: se o item mudou depois, o vetor é descartado */
        updatedAt: z.string().min(1).max(64),
        embedding: vector.nullable(),
        error: z.string().max(500).optional(),
      }),
    )
    .min(1)
    .max(64),
});
export type EmbeddingsSave = z.output<typeof embeddingsSaveSchema>;

export const embeddingsPendingQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(64).default(16),
});

export interface PendingEmbedding {
  id: string;
  updatedAt: string;
  text: string;
}

export interface EmbeddingStatus {
  provider: EmbeddingProvider;
  model: string;
  /** onde os vetores são calculados: no navegador (local) ou no servidor (OpenAI) */
  runsIn: "browser" | "server";
  /** só para o provedor local: qual modelo baixar */
  hubModel: string | null;
  /** só para o provedor local: servidor de onde baixar (null = Hugging Face) */
  modelHost: string | null;
  counts: { total: number; done: number; pending: number; error: number };
}

/** Busca por sentido: com o provedor local, o navegador manda o vetor da consulta; com a OpenAI, o texto. */
export const semanticSearchSchema = itemListQuerySchema
  .extend({
    q: z.string().trim().max(1_000).optional(),
    embedding: vector.optional(),
  })
  .refine((v) => v.q || v.embedding, { message: "Informe q ou embedding", path: ["q"] });
export type SemanticSearchQuery = z.output<typeof semanticSearchSchema>;

export const relatedQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(8),
});
