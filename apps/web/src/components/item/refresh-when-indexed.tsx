"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Quando o indexador em segundo plano termina, recarrega os dados da página (sem recarregar tudo). */
export function RefreshWhenIndexed() {
  const router = useRouter();
  useEffect(() => {
    const onIndexed = () => router.refresh();
    window.addEventListener("symb:indexed", onIndexed);
    return () => window.removeEventListener("symb:indexed", onIndexed);
  }, [router]);
  return null;
}
