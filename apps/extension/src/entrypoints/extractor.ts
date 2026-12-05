import { extractPage } from "@/lib/extract";

/**
 * Injetado na aba só quando você pede para salvar. Expõe uma função que a extensão chama
 * logo em seguida (no mesmo "mundo isolado", invisível para a página).
 */
export default defineUnlistedScript(() => {
  (globalThis as unknown as { __symbExtract: () => unknown }).__symbExtract = () =>
    extractPage(document, location.href);
});
