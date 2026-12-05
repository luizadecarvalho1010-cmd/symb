#!/usr/bin/env bash
# Sobe um Postgres descartável (sem Docker) com pgvector e aplica as migrations.
# Uso: pnpm db:test:setup   → imprime a TEST_DATABASE_URL.
# Requer binários do Postgres 16 + pgvector instalados (ex.: apt install postgresql-16 postgresql-16-pgvector).
# Se você usa o Supabase local (supabase start), não precisa disto: os testes usam
# postgresql://postgres:postgres@127.0.0.1:54322/postgres por padrão.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PGBIN="${PGBIN:-$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)}"
DATA="$ROOT/.pgtest"
PORT="${PGTEST_PORT:-54329}"
RUN_AS=""
if [ "$(id -u)" = "0" ]; then RUN_AS="runuser -u postgres --"; fi

if [ ! -d "$DATA" ]; then
  mkdir -p "$DATA"; [ -n "$RUN_AS" ] && chown postgres "$DATA"
  $RUN_AS "$PGBIN/initdb" -D "$DATA" -U postgres --auth=trust >/dev/null
fi
if ! $RUN_AS "$PGBIN/pg_ctl" -D "$DATA" status >/dev/null 2>&1; then
  $RUN_AS "$PGBIN/pg_ctl" -D "$DATA" -o "-p $PORT -k /tmp" -l "$DATA/log" start >/dev/null
fi
URL="postgresql://postgres@127.0.0.1:$PORT/postgres"
psql "$URL" -q -c "drop database if exists symb_test" -c "create database symb_test"
URL="postgresql://postgres@127.0.0.1:$PORT/symb_test"
psql "$URL" -q -v ON_ERROR_STOP=1 -f "$ROOT/supabase/tests/auth-shim.sql"
for f in "$ROOT"/supabase/migrations/*.sql; do
  psql "$URL" -q -v ON_ERROR_STOP=1 -f "$f"
done
echo "$URL"
