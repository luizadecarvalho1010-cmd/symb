/**
 * Roda uma tarefa depois de enviar a resposta (copiar imagens, mais tarde embeddings),
 * para salvar continuar instantâneo. Na Vercel usa `after()`, que mantém a função viva.
 * Fora de uma requisição do Next (testes, scripts) roda solta, sem bloquear.
 */
export async function runAfterResponse(task: () => Promise<unknown>): Promise<void> {
  const safe = () => task().catch((err) => console.error("tarefa em segundo plano:", err));
  try {
    const { after } = await import("next/server");
    after(safe);
  } catch {
    void safe();
  }
}
