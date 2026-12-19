#!/usr/bin/env bash
# Pruebas locales de la migración de Supabase en un PostgreSQL 16 temporal (no toca nada más).
# Uso: bash supabase/tests/run_local.sh
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
PGBIN="${PGBIN:-/usr/lib/postgresql/16/bin}"
PORT="${PGPORT_TEST:-54329}"
WORK="$(mktemp -d /tmp/kayak-pg-XXXXXX)"
chmod 755 "$WORK"
RUNAS=()
if [ "$(id -u)" = "0" ]; then
  id postgres >/dev/null 2>&1 || { echo "Se necesita el usuario 'postgres' para correr como root"; exit 1; }
  chown postgres "$WORK"
  RUNAS=(runuser -u postgres --)
fi
cleanup() {
  "${RUNAS[@]}" "$PGBIN/pg_ctl" -D "$WORK/data" -m immediate stop >/dev/null 2>&1 || true
  rm -rf "$WORK"
}
trap cleanup EXIT

"${RUNAS[@]}" "$PGBIN/initdb" -D "$WORK/data" -U postgres -A trust -E UTF8 --locale=C.UTF-8 >/dev/null
"${RUNAS[@]}" "$PGBIN/pg_ctl" -D "$WORK/data" -o "-p $PORT -k $WORK -c listen_addresses='' -c timezone=UTC -c wal_level=logical" -l "$WORK/log" -w start >/dev/null

export PGHOST="$WORK" PGPORT="$PORT" PGUSER=postgres PGDATABASE=postgres
export PGOPTIONS="-c client_min_messages=warning"
PSQL=(psql -X -q -v ON_ERROR_STOP=1 --set=SHOW_CONTEXT=never)

echo "== Cargando stub de Supabase + migración (2 veces, para probar que es idempotente)"
"${PSQL[@]}" -f "$HERE/setup/00_supabase_stub.sql"
"${PSQL[@]}" -f "$ROOT/supabase/migrations/0001_kayak.sql"
"${PSQL[@]}" -f "$ROOT/supabase/migrations/0001_kayak.sql"
echo "== 0006_email_alerts.sql (2 veces; sin pg_cron se omite sólo el agendamiento)"
"${PSQL[@]}" -f "$ROOT/supabase/migrations/0006_email_alerts.sql"
"${PSQL[@]}" -f "$ROOT/supabase/migrations/0006_email_alerts.sql"

pass=0; fail=0; failed=()
for f in "$HERE"/[0-9]*.sql; do
  name="$(basename "$f")"
  if out=$("${PSQL[@]}" -f "$f" 2>&1); then
    echo "ok   $name"; pass=$((pass+1))
  else
    echo "FAIL $name"; echo "$out" | sed 's/^/     /' | tail -n 15; fail=$((fail+1)); failed+=("$name")
  fi
done

echo "== 0002_cron.sql con imitaciones de pg_cron / pg_net / Vault"
if out=$( { "${PSQL[@]}" -f "$HERE/setup/10_cron_stub.sql" && sed '/^create extension/d' "$ROOT/supabase/migrations/0002_cron.sql" | "${PSQL[@]}" -f - && "${PSQL[@]}" -f "$HERE/cron/check_cron.sql"; } 2>&1); then
  echo "ok   cron/check_cron.sql"; pass=$((pass+1))
else
  echo "FAIL cron/check_cron.sql"; echo "$out" | sed 's/^/     /' | tail -n 15; fail=$((fail+1)); failed+=("cron/check_cron.sql")
fi

echo "== 0006_email_alerts.sql con pg_cron imitado (trabajo kayak-send-email)"
if out=$( { "${PSQL[@]}" -f "$ROOT/supabase/migrations/0006_email_alerts.sql" && "${PSQL[@]}" -f "$HERE/cron/check_cron_email.sql"; } 2>&1); then
  echo "ok   cron/check_cron_email.sql"; pass=$((pass+1))
else
  echo "FAIL cron/check_cron_email.sql"; echo "$out" | sed 's/^/     /' | tail -n 15; fail=$((fail+1)); failed+=("cron/check_cron_email.sql")
fi

echo "== Comparación con el servidor Node (textos WhatsApp, UTM)"
if node "$HERE/crosscheck.mjs"; then echo "ok   crosscheck.mjs"; pass=$((pass+1)); else echo "FAIL crosscheck.mjs"; fail=$((fail+1)); failed+=("crosscheck.mjs"); fi

echo "== Edge Functions (lógica compartida en Node + revisión de index.ts)"
if out=$(node --test "$HERE/functions.test.mjs" 2>&1); then echo "ok   functions.test.mjs ($(echo "$out" | grep -E '^# pass' | sed 's/# //'))"; pass=$((pass+1)); else echo "FAIL functions.test.mjs"; echo "$out" | grep -E "not ok|Error|assert" | head -20 | sed 's/^/     /'; fail=$((fail+1)); failed+=("functions.test.mjs"); fi
if node "$HERE/check_functions_ts.cjs"; then echo "ok   check_functions_ts.cjs"; pass=$((pass+1)); else echo "FAIL check_functions_ts.cjs"; fail=$((fail+1)); failed+=("check_functions_ts.cjs"); fi

echo
echo "Resultado: $pass ok, $fail con fallas"
[ "$fail" = "0" ] || { printf '  - %s\n' "${failed[@]}"; exit 1; }
