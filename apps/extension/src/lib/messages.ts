/** Mensagens entre o cartão de confirmação (na página) e o service worker. */
export type OverlayState =
  | { kind: "saving"; what: "highlight" | "image" }
  | {
      kind: "saved";
      what: "highlight" | "image";
      itemId: string;
      /** ids a apagar no "Desfazer" (o item e, se foi criada agora, a página de origem) */
      undoIds: string[];
      snippet?: string | null;
      imageSrc?: string | null;
      tagSuggestions: string[];
    }
  | { kind: "queued"; what: "highlight" | "image" }
  | { kind: "error"; message: string };

export type RuntimeMessage =
  | { type: "symb:update"; id: string; note: string | null; tags: string[] }
  | { type: "symb:undo"; ids: string[] }
  | { type: "symb:open"; id: string };

export type RuntimeReply = { ok: true } | { ok: false; error: string };
