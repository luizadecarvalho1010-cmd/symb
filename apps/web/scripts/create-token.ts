/**
 * Cria um token pessoal pela linha de comando (útil antes de a tela de Configurações existir).
 *
 *   pnpm token:create                       # usa OWNER_EMAIL, nome "CLI"
 *   pnpm token:create -- "Chrome notebook"  # escolhe o nome
 *
 * Se o usuário ainda não existe no Supabase Auth e SUPABASE_SERVICE_ROLE_KEY estiver definida,
 * ele é criado (já confirmado).
 */
import { createClient } from "@supabase/supabase-js";
import { closeSql, getSql } from "@/lib/db";
import { createToken } from "@/server/tokens";

async function main() {
  const email = process.env.OWNER_EMAIL?.trim().toLowerCase();
  if (!email) throw new Error("Defina OWNER_EMAIL em apps/web/.env.local");
  const name = process.argv.slice(2).filter((a) => a !== "--").join(" ").trim() || "CLI";

  const sql = getSql();
  let [user] = await sql<{ id: string }[]>`select id from auth.users where lower(email) = ${email}`;

  if (!user) {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !serviceKey) {
      throw new Error(
        `Usuário ${email} não existe. Defina NEXT_PUBLIC_SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY ` +
          "para que o script o crie, ou crie-o no Supabase Studio (Authentication → Add user).",
      );
    }
    const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
    const { data, error } = await admin.auth.admin.createUser({ email, email_confirm: true });
    if (error) throw error;
    user = { id: data.user.id };
    console.log(`Usuário ${email} criado.`);
  }

  const { token, apiToken } = await createToken(sql, user.id, name);
  console.log(`\nToken "${apiToken.name}" criado. Guarde agora — ele não será mostrado de novo:\n\n  ${token}\n`);
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => closeSql());
