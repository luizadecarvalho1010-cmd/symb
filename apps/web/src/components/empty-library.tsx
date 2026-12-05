import Link from "next/link";

export function EmptyLibrary() {
  return (
    <div className="mx-auto max-w-md space-y-5 py-24 text-center">
      <p className="font-serif text-2xl">Sua biblioteca está vazia.</p>
      <p className="text-muted">
        Escreva uma nota com o botão <span className="text-ink">+ Nota</span> (ou a tecla N). Para salvar páginas, trechos
        e imagens enquanto lê, crie um token em{" "}
        <Link href="/settings" className="text-accent underline underline-offset-4">
          Configurações
        </Link>{" "}
        e conecte a extensão do navegador.
      </p>
    </div>
  );
}
