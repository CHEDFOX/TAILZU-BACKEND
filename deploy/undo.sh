#!/usr/bin/env bash
#
# Take back a bad release, in one step.
#
#   ssh root@91.108.104.168 'cd ~/tulmi && ./deploy/undo.sh server'          the server as it ran before the last ship.sh
#   ssh root@91.108.104.168 'cd ~/tulmi && ./deploy/undo.sh desktop'         the desktop installers of the build before
#   ssh root@91.108.104.168 'cd ~/tulmi && ./deploy/undo.sh desktop 0.4.1498'   …or of a kept one, by its version
#   ssh root@91.108.104.168 'cd ~/tulmi && ./deploy/undo.sh ui'              the desktop's overlay pages of the bundle before
#   ssh root@91.108.104.168 'cd ~/tulmi && ./deploy/undo.sh list'            what there is to go back to
#
# SERVER: ship.sh keeps the image it replaces, so going back takes seconds and builds nothing. The code on main is still
# the bad one: revert it there, or the next ship.sh brings it back. The database is not touched; its migrations only add.
#
# DESKTOP: nobody else is given the bad build from this moment. A copy already on it never goes back to a lower number:
# for those, run the desktop's "Desktop build" workflow by hand with the last good commit in its `commit` box. The good
# code then goes out under a new, higher number, and every copy takes it by itself. docs/undo.md has the whole story,
# the phone's too.
set -euo pipefail
cd "$(dirname "$0")/.."
D="$PWD/downloads"
PREV="${UNDO_IMAGE:-tailzu-backend:before}"
stop() { printf '\033[31m%s\033[0m\n' "$1" >&2; exit 1; }
isver() { [[ "${1:-}" =~ ^[0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,6}$ ]]; }
byver() { sort -t. -k1,1nr -k2,2nr -k3,3nr; }
# The kept versions of one installer, newest first.
kept() { local f v; for f in "$D"/kept/*/"$1"; do [ -f "$f" ] || continue; v="${f#"$D/kept/"}"; printf '%s\n' "${v%%/*}"; done | byver; }
# Which of two versions is the higher one.
higher() { printf '%s\n%s\n' "$1" "$2" | byver | sed -n 1p; }
# The newest kept version of an installer that is lower than what is out now.
before() {
  local v
  for v in $(kept "$1"); do if [ "$v" != "$2" ] && [ "$(higher "$v" "$2")" = "$2" ]; then echo "$v"; return 0; fi; done
}
now() { cat "$D/$1.version" 2>/dev/null || true; }
NAMES=(Tailzu-Setup.exe Tailzu.dmg older/Tailzu.dmg Tailzu.AppImage)

server() {
  docker image inspect "$PREV" >/dev/null 2>&1 || stop "Nothing to go back to: the image from before is kept by ship.sh, from its next run on."
  local cid img cur
  cid=$(docker compose ps -q backend | head -n1); [ -n "$cid" ] || stop "The backend is not running here."
  img=$(docker inspect -f '{{.Config.Image}}' "$cid"); cur=$(docker inspect -f '{{.Image}}' "$cid")
  [ "$cur" != "$(docker image inspect -f '{{.Id}}' "$PREV")" ] || stop "The server is already on the image from before."
  # The two change places, so a second undo is the way forward again.
  docker tag "$PREV" "$img"; docker tag "$cur" "$PREV"
  docker compose up -d --no-build backend
  local i
  for i in $(seq 1 60); do
    if docker compose exec -T backend wget -qO- http://127.0.0.1:8080/healthz >/dev/null 2>&1; then
      echo "The server is back on the build before, and answers. Revert the bad commit on main before the next ship.sh."; return 0
    fi
    sleep 2
  done
  stop "The build before does not answer either: docker compose logs backend"
}

# One installer put back from kept/, in the order receive-download.sh writes them: what it needs, the file, its checksum, its version.
put_back() {
  local n="$1" from="$D/kept/$2/$1" to="$D/$1" x
  [ -f "$from" ] && [ -f "$from.sha512" ] || return 1
  [ "$(sha512sum "$from" | cut -d' ' -f1)" = "$(cat "$from.sha512")" ] || stop "$n $2 is not what was published: nothing was changed for it."
  if [ -f "$from.needs" ]; then cp "$from.needs" "$to.needs.tmp" && mv -f "$to.needs.tmp" "$to.needs"; fi
  { ln -f "$from" "$to.tmp" 2>/dev/null || cp -f "$from" "$to.tmp"; } && mv -f "$to.tmp" "$to"
  # Two names of one file: mv does nothing and leaves the first.
  rm -f "$to.tmp"
  for x in sha512 version; do cp "$from.$x" "$to.$x.tmp" && mv -f "$to.$x.tmp" "$to.$x"; done
  [ -f "$from.needs" ] || rm -f "$to.needs"
  echo "  $n is $2 again"
}
desktop() {
  local want="${1:-}" n cur to did=0 top="0.0.0"
  [ -z "$want" ] || isver "$want" || stop "'$want' is not a version."
  exec 9>"$D/.publish.lock"; flock 9
  # The last release is what is taken back: a system that release never reached (it builds the three apart) is left alone.
  for n in "${NAMES[@]}"; do cur="$(now "$n")"; if [ -n "$cur" ]; then top="$(higher "$cur" "$top")"; fi; done
  for n in "${NAMES[@]}"; do
    cur="$(now "$n")"; [ -n "$cur" ] || continue
    if [ -n "$want" ]; then to="$want"
    elif [ "$cur" != "$top" ]; then echo "  $n stays at $cur (not part of $top)"; continue
    else to="$(before "$n" "$cur")"; fi
    if [ -n "$to" ] && put_back "$n" "$to"; then did=1; else echo "  $n stays at $cur (no ${want:-older} build of it is kept)"; fi
  done
  [ "$did" = 1 ] || stop "Nothing was taken back."
  echo "New installs and updates get it within a minute. For copies already on the bad build: docs/undo.md, step 2."
}

ui() {
  local dir="$D/ui" cur v sha size min
  [ -f "$dir/latest.json" ] || stop "No UI bundle is published."
  exec 9>"$dir/.publish.lock"; flock 9
  cur=$(sed -n 's/.*"v":"\([^"]*\)".*/\1/p' "$dir/latest.json")
  v=$(ls -1 "$dir" | sed -n 's/^\([0-9]\{14\}-[0-9a-f]*\)\.json$/\1/p' | sort -r | awk -v c="$cur" '$0 < c { print; exit }')
  [ -n "$v" ] || stop "No older UI bundle is kept."
  # Which app it needs is written in the bundle itself, as the publish step reads it.
  min=$(head -c 4000 "$dir/$v.json" | sed -n 's/.*"minApp" *: *"\([0-9.]*\)".*/\1/p' | head -n1); [ -n "$min" ] || min=$(sed -n 's/.*"minApp":"\([^"]*\)".*/\1/p' "$dir/latest.json")
  sha=$(sha256sum "$dir/$v.json" | cut -d' ' -f1); size=$(stat -c %s "$dir/$v.json")
  printf '{"format":1,"v":"%s","sha256":"%s","size":%s,"minApp":"%s"}\n' "$v" "$sha" "$size" "$min" > "$dir/.latest.json.tmp"
  chmod 644 "$dir/.latest.json.tmp"; mv -f "$dir/.latest.json.tmp" "$dir/latest.json"
  echo "The overlay pages are $v again (were $cur). Desktops take them within ten minutes."
}

list() {
  local n
  if docker image inspect "$PREV" >/dev/null 2>&1; then echo "server: the image from $(docker image inspect -f '{{.Created}}' "$PREV")"; else echo "server: nothing kept yet"; fi
  for n in "${NAMES[@]}"; do echo "$n: now $(now "$n" | grep . || echo none), kept $(kept "$n" | tr '\n' ' ')"; done
}

case "${1:-}" in
  server|ui|list) "$1" ;;
  desktop) desktop "${2:-}" ;;
  *) sed -n '3,9p' "$0" | sed 's/^# \{0,1\}//'; exit 2 ;;
esac
