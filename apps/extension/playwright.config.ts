import { defineConfig } from "@playwright/test";

/**
 * Testa a extensão de verdade: carrega o build (.output/chrome-mv3) num Chromium e
 * conversa com o app rodando na porta 3101. Precisa do Supabase local e de:
 *   pnpm --filter @symb/web build && pnpm --filter @symb/extension build
 */
try {
  process.loadEnvFile("../web/.env.local");
} catch {
  // variáveis podem vir do ambiente
}

export const APP_PORT = 3101;

export default defineConfig({
  testDir: "e2e",
  timeout: 60_000,
  workers: 1,
  reporter: [["list"]],
  use: { trace: "off" },
  webServer: {
    command: `pnpm exec next start -p ${APP_PORT}`,
    cwd: "../web",
    // As imagens de teste ficam em localhost, que o app bloqueia em produção.
    env: { MEDIA_ALLOW_PRIVATE_HOSTS: "1" },
    url: `http://localhost:${APP_PORT}/login`,
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
