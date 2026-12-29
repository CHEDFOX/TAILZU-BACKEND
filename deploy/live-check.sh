#!/usr/bin/env bash
#
# Does what we make still come out right, with the real models? docs/live-check.md says what to look for.
#
#   ssh root@91.108.104.168 'cd ~/tulmi && ./deploy/live-check.sh'                       what there is to check, and about what each costs
#   ssh root@91.108.104.168 'cd ~/tulmi && ./deploy/live-check.sh picture subtitles'     those
#   ssh root@91.108.104.168 'cd ~/tulmi && ./deploy/live-check.sh all'
#   ssh root@91.108.104.168 'cd ~/tulmi && ./deploy/live-check.sh dub ~/clip.mp4'        on a clip of yours (put it on the server first, with scp)
#
# It runs beside the server, in its container, and opens no database: nothing is kept in the app, and nobody is charged. What it made is copied to
# ~/live-check here, and the last line is the command that brings it to your computer.
set -euo pipefail
cd "$(dirname "$0")/.."
OUT="${LIVE_CHECK_OUT:-$HOME/live-check}"
args=()
for a in "$@"; do
  if [ -f "$a" ]; then
    in="/tmp/making-check-clip.${a##*.}"
    docker compose cp "$a" "backend:$in" >/dev/null
    args+=(--file "$in")
  else
    args+=("$a")
  fi
done
[ "$#" -gt 0 ] && docker compose exec -T backend rm -rf /tmp/making-check
code=0
docker compose exec -T backend node dist/tulmi/scripts/making-check.js ${args[@]+"${args[@]}"} || code=$?
if [ "$#" -gt 0 ] && docker compose exec -T backend test -d /tmp/making-check; then
  rm -rf "$OUT"
  docker compose cp backend:/tmp/making-check "$OUT" >/dev/null
  printf '\nTo see them, on your computer:\n  scp -r root@%s:%s .\n' "${LIVE_CHECK_HOST:-91.108.104.168}" "$OUT"
fi
exit "$code"
