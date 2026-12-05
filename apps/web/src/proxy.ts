import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

/**
 * Roda antes de cada página: renova a sessão do Supabase (cookies) e manda
 * para /login quem não estiver logado. As rotas /api cuidam da própria autenticação
 * (aceitam token da extensão), então só têm a sessão renovada aqui.
 */
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) return response;

  const { pathname } = request.nextUrl;
  const isApi = pathname.startsWith("/api/");
  // A extensão manda token, não cookies: não há sessão para renovar.
  if (isApi && request.headers.get("authorization")) return response;

  const supabase = createServerClient(url, anonKey, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list) => {
        for (const { name, value } of list) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of list) response.cookies.set(name, value, options);
      },
    },
  });
  const { data } = await supabase.auth.getUser();

  const isPublic = pathname === "/login" || pathname.startsWith("/auth/");
  if (!data.user && !isPublic && !isApi) {
    const login = request.nextUrl.clone();
    login.pathname = "/login";
    login.search = "";
    return NextResponse.redirect(login);
  }
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|ort/|favicon.ico|icon.svg|.*\\.(?:png|jpg|jpeg|gif|svg|webp|woff2?)$).*)"],
};
