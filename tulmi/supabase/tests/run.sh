#!/usr/bin/env bash
#
# Every migration, in order and each whole or not at all, on an empty Postgres, and then all of them again: a deploy runs the new ones on the
# live database by itself (migrate-pending.sh), so one that does not run, or cannot run twice, is found here first.
#
#   PGHOST=127.0.0.1 PGUSER=postgres tulmi/supabase/tests/run.sh
#
# The database it names (DB, default tailzu_migrations) is dropped and made again: never point it at one with anything in it.
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1
DB="${DB:-tailzu_migrations}"
psql_() { psql "$DB" -q -X -v ON_ERROR_STOP=1 "$@" 2>&1; }
dropdb --if-exists "$DB" >/dev/null 2>&1; createdb "$DB" || exit 1
out=$(psql_ -f tests/supabase.sql) || { echo "$out"; exit 1; }
bad=0
for round in first again; do
  ran=0
  for f in migrations/[0-9][0-9][0-9][0-9]_*.sql; do
    if out=$(psql_ -1 -f "$f"); then ran=$((ran+1))
    else bad=$((bad+1)); echo "FAIL ($round) $(basename "$f")"; grep -m3 ERROR <<<"$out" | sed 's/^/     /'; fi
  done
  echo "$round: $ran ran"
done
[ "$bad" = 0 ] || exit 1
echo "every migration runs, and runs again"
