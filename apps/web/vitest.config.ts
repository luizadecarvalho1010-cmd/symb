import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    setupFiles: ["./test/setup.ts"],
    include: ["test/**/*.test.ts", "src/**/*.test.ts"],
    // Os testes de integração compartilham o mesmo banco; rodar arquivos em série é mais previsível.
    fileParallelism: false,
    testTimeout: 20_000,
  },
});
