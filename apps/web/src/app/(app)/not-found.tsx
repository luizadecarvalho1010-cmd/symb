import Link from "next/link";

export default function NotFound() {
  return (
    <div className="py-24 text-center">
      <p className="font-serif text-2xl">Não encontrado.</p>
      <Link href="/" className="mt-3 inline-block text-accent underline underline-offset-4">
        Voltar à biblioteca
      </Link>
    </div>
  );
}
