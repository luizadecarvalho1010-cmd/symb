import { defineConfig, devices } from "@playwright/test";

/**
 * Testes de ponta a ponta. Precisam do Supabase local rodando (`npx supabase start`)
 * e de `pnpm build` feito antes. Rodam com um usuário próprio (E2E_EMAIL), cujos dados
 * são apagados no início, numa porta separada para não atrapalhar o `pnpm dev`.
 */
try {
  process.loadEnvFile(".env.local");
} catch {
  // sem .env.local: usa só as variáveis do ambiente
}

export const E2E_PORT = Number(process.env.E2E_PORT ?? 3100);
process.env.E2E_EMAIL ??= "e2e@symb.test";

export default defineConfig({
  testDir: "e2e",
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: `http://localhost:${E2E_PORT}`,
    trace: "off",
    ...devices["Desktop Chrome"],
    viewport: { width: 1360, height: 900 },
  },
  webServer: {
    command: `pnpm exec next start -p ${E2E_PORT}`,
    url: `http://localhost:${E2E_PORT}/login`,
    reuseExistingServer: false,
    timeout: 60_000,
    env: {
      OWNER_EMAIL: process.env.E2E_EMAIL,
      SITE_URL: `http://localhost:${E2E_PORT}`,
      // O modelo de ideias nunca é baixado nos testes: aponta para o servidor local de imagens,
      // que não tem modelo nenhum. Os vetores do teste são sintéticos, enviados pela API.
      EMBEDDINGS_PROVIDER: "local",
      EMBEDDINGS_MODEL_HOST: "http://localhost:3199/models/",
    },
  },
});
