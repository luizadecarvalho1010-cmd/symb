"use server";

import { headers } from "next/headers";
import { isOwner } from "@/lib/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export interface LoginState {
  status: "idle" | "sent" | "error";
  message?: string;
}

export async function sendMagicLink(_prev: LoginState, form: FormData): Promise<LoginState> {
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { status: "error", message: "Digite um e-mail válido." };
  }
  // Mesma resposta para qualquer e-mail: não revela quem é o dono.
  const sent: LoginState = { status: "sent", message: email };
  if (!isOwner(email)) return sent;

  const h = await headers();
  const origin =
    process.env.SITE_URL ?? `${h.get("x-forwarded-proto") ?? "http"}://${h.get("x-forwarded-host") ?? h.get("host")}`;
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: { emailRedirectTo: `${origin}/auth/callback`, shouldCreateUser: true },
  });
  if (error) {
    console.error("magic link:", error.message);
    return {
      status: "error",
      message: error.status === 429 ? "Muitas tentativas. Espere um pouco e tente de novo." : "Não foi possível enviar o link.",
    };
  }
  return sent;
}
