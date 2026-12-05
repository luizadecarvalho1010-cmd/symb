import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { isOwner } from "@/lib/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/** Destino do link mágico: troca o código pela sessão e entra no app. */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const tokenHash = url.searchParams.get("token_hash");
  const type = url.searchParams.get("type") as EmailOtpType | null;
  const supabase = await createSupabaseServerClient();

  const { data, error } = code
    ? await supabase.auth.exchangeCodeForSession(code)
    : tokenHash && type
      ? await supabase.auth.verifyOtp({ token_hash: tokenHash, type })
      : { data: { user: null }, error: new Error("link incompleto") };

  if (error || !data.user) {
    return NextResponse.redirect(new URL("/login?erro=link", url.origin));
  }
  if (!isOwner(data.user.email)) {
    await supabase.auth.signOut();
    return NextResponse.redirect(new URL("/login?erro=acesso", url.origin));
  }
  return NextResponse.redirect(new URL("/", url.origin));
}
