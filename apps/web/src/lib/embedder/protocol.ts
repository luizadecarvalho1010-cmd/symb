/** Mensagens entre a página e o worker que roda o modelo de embeddings. */
export type EmbedKind = "passage" | "query";

export type WorkerRequest = {
  type: "embed";
  id: number;
  model: string;
  texts: string[];
  kind: EmbedKind;
  /** de onde baixar o modelo; padrão: Hugging Face */
  modelHost?: string;
};

export type WorkerResponse =
  | { type: "progress"; loaded: number; total: number }
  | { type: "ready"; device: string }
  | { type: "result"; id: number; vectors: number[][] }
  | { type: "error"; id: number | null; message: string };
