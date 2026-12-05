import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Logo } from "@/components/logo";
import { getSessionUser } from "@/lib/session";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Entrar" };

const ERRORS: Record<string, string> = {
  link: "Esse link expirou ou já foi usado. Peça um novo.",
  acesso: "Este app é de uso pessoal.",
};

// Tudo aqui depende do login: nunca pré-renderizar.
export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ erro?: string }> }) {
  if (await getSessionUser()) redirect("/");
  const { erro } = await searchParams;

  return (
    <main className="flex min-h-dvh items-center justify-center px-6">
      <div className="w-full max-w-sm space-y-10">
        <div className="space-y-3 text-center">
          <Logo className="justify-center" />
          <p className="text-balance font-serif text-lg italic text-muted">um lugar para guardar o que vale a pena pensar de novo</p>
        </div>
        <LoginForm initialError={erro ? ERRORS[erro] : undefined} />
      </div>
    </main>
  );
}
