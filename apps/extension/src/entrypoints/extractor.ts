import { extractPage } from "@/lib/extract";
import { captureSelection, describeImage } from "@/lib/selection";

/**
 * Injetado na aba só quando você pede para salvar. Expõe funções que a extensão chama
 * logo em seguida (no mesmo "mundo isolado", invisível para a página).
 */
export default defineUnlistedScript(() => {
  Object.assign(globalThis, {
    __symbExtract: () => extractPage(document, location.href),
    __symbSelection: (fallbackText?: string | null) => captureSelection(document, fallbackText),
    __symbImageInfo: (srcUrl: string) => describeImage(document, srcUrl),
  });
});
