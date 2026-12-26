/**
 * THE ONE LINE THAT CONNECTS A SERVER (GET /server.sh, docs/servers.md):
 *
 *   curl -fsSL https://api.x0bot.com/server.sh | sh                    X0 will work as the account that runs this
 *   curl -fsSL https://api.x0bot.com/server.sh | sh -s -- --look-only  and may only look
 *
 * It puts one file from this server (serverTool.ts, checked against the checksum written in here) in a folder of its own (/opt/x0 for root,
 * ~/.x0/app for anyone else), with Node beside it when the server has none new enough, checked against nodejs.org's own checksums. Then
 * `x0-server connect` does the rest. Run again, it updates the file and keeps the connection. `x0-server` itself is a two-line file in
 * /usr/local/bin (~/.local/bin for anyone but root), so `x0-server status` works. Nothing else is touched, and `x0-server remove` and
 * deleting those undo it.
 *
 * All of it is in a function called on the last line: a download cut off half way runs nothing.
 */
import { serverTool } from "./serverTool.js";

export function installScript(origin: string, tool = serverTool()): string {
  return `#!/bin/sh
# Connects this server to X0 Bot. Read it first if you like: ${origin}/server.sh
set -eu

say() { printf '%s\\n' "$*"; }
die() { printf '%s\\n' "$*" >&2; exit 1; }
has() { command -v "$1" >/dev/null 2>&1; }
get() { if has curl; then curl -fsSL --retry 3 "$1" -o "$2"; elif has wget; then wget -qO "$2" "$1"; else die "This needs curl or wget."; fi; }
new_enough() { [ "$("$1" -p 'Number(process.versions.node.split(".")[0]) >= 20' 2>/dev/null)" = true ]; }

main() {
  [ "$(uname -s)" = Linux ] || die "Only a Linux server can be connected for now."
  if [ "$(id -u)" = 0 ]; then app=/opt/x0; bin=/usr/local/bin; else app="$HOME/.x0/app"; bin="$HOME/.local/bin"; fi
  mkdir -p "$app"
  tmp=$(mktemp -d); trap 'rm -rf -- "$tmp"' EXIT INT TERM

  if has node && new_enough node; then :
  elif [ -x "$app/node/bin/node" ] && new_enough "$app/node/bin/node"; then PATH="$app/node/bin:$PATH"
  else
    if ls /lib/ld-musl-* >/dev/null 2>&1; then die "Install Node 20 or later first (apk add nodejs), then run this again."; fi
    case "$(uname -m)" in
      x86_64|amd64) arch=x64 ;;
      aarch64|arm64) arch=arm64 ;;
      *) die "Install Node 20 or later first, then run this again." ;;
    esac
    has sha256sum || die "This needs sha256sum."
    say "Getting Node…"
    base=https://nodejs.org/dist/latest-v24.x
    get "$base/SHASUMS256.txt" "$tmp/sums"
    file=$(sed -n "s/^[0-9a-f]\\{64\\}  \\(node-v[0-9.]*-linux-$arch\\.tar\\.gz\\)$/\\1/p" "$tmp/sums" | head -n 1)
    [ -n "$file" ] || die "I couldn't find Node for this server. Install Node 20 or later, then run this again."
    get "$base/$file" "$tmp/$file"
    (cd "$tmp" && grep "  $file\\$" sums | sha256sum -c - >/dev/null) || die "Node didn't download whole. Run this again."
    mkdir "$tmp/node"
    tar -xzf "$tmp/$file" -C "$tmp/node" --strip-components=1
    rm -rf -- "$app/node.old"
    if [ -e "$app/node" ]; then mv "$app/node" "$app/node.old"; fi
    mv "$tmp/node" "$app/node"
    rm -rf -- "$app/node.old"
    PATH="$app/node/bin:$PATH"
  fi
  export PATH

  node=$(command -v node)
  get "${origin}/x0-server.js?v=${tool.sha256.slice(0, 12)}" "$tmp/x0-server.js"
  [ "$("$node" -p 'require("crypto").createHash("sha256").update(require("fs").readFileSync(process.argv[1])).digest("hex")' "$tmp/x0-server.js")" = ${tool.sha256} ] || die "It didn't download whole. Run this again."
  cli="$app/x0-server.js"
  cp "$tmp/x0-server.js" "$cli.new" && mv -f "$cli.new" "$cli"
  mkdir -p "$bin"
  printf '#!/bin/sh\\nexec "%s" "%s" "$@"\\n' "$node" "$cli" > "$bin/x0-server"
  chmod 755 "$bin/x0-server"
  X0_SERVER=${origin}; export X0_SERVER
  rm -rf -- "$tmp"
  exec "$node" "$cli" connect "$@"
}

main "$@"
`;
}
