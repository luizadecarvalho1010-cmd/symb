import type { ReactNode } from "react";
import { AppHeader } from "@/components/app-header";
import { EmbeddingSync } from "@/components/embedding-sync";
import { requireUser } from "@/lib/session";

// Tudo aqui depende do login: nunca pré-renderizar.
export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: ReactNode }) {
  await requireUser();
  return (
    <>
      <AppHeader />
      <main className="mx-auto max-w-[1400px] px-4 pb-24 pt-8 sm:px-6">{children}</main>
      <EmbeddingSync />
    </>
  );
}
