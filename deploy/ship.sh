#!/usr/bin/env bash
#
# Pull, rebuild, and then PROVE the thing that matters is live.
#
# A deploy that returns 200 on /healthz has proved that a process started, and
# nothing else. The fault that cost real money — the server filtering on an
# entitlement nobody's dashboard grants — is invisible to every check of that
# kind: the webhook answers 200, the log says nothing, and the purchase simply
# does not arrive. So the last check here asks the server what it filters on
# and reads the answer back.
#
#   ssh root@91.108.104.168 'cd ~/tulmi && ./deploy/ship.sh'
#
# The image it replaces is kept, so a bad deploy is taken back in seconds (./deploy/undo.sh server), and one that never
# answers is taken back here, by itself (NO_UNDO=1 leaves it up, to look at).
#
# Safe to run repeatedly. It writes nothing to the database: the webhook probe
# is refused before any row is touched, and the secret is read from the env
# file without ever being printed.

set -uo pipefail
cd "$(dirname "$0")/.." || exit 1

ENV_FILE="${ENV_FILE:-tulmi/.env}"
# The server's own address: its .env's PUBLIC_ORIGIN once the move is done there (docs/domain-x0bot.md step 9),
# api.tailzu.space until then (tulmi/src/domainHold.ts keeps the server on it too).
API="${API:-$(sed -n 's/^PUBLIC_ORIGIN=//p' "$ENV_FILE" 2>/dev/null | tail -n1 | tr -d '"\r')}"
API="${API:-https://api.tailzu.space}"
# The address before x0bot.com, which the apps already installed still call (docs/domain-x0bot.md).
OLD_API="${OLD_API:-https://api.tailzu.space}"
# The entitlement as the RevenueCat dashboard spells it. The server must agree.
WANT_ENTITLEMENT="${WANT_ENTITLEMENT:-TAILZU AIR}"

pass=0; fail=0
ok()   { printf '  \033[32mPASS\033[0m  %s\n' "$1"; pass=$((pass+1)); }
bad()  { printf '  \033[31mFAIL\033[0m  %s\n' "$1"; fail=$((fail+1)); }
step() { printf '\n\033[1m%s\033[0m\n' "$1"; }

# ---------------------------------------------------------------- pull + build
# CHECK=1 runs the proof without touching the deploy — for asking "is the
# server actually right?" without rebuilding it first.
if [ "${CHECK:-}" = "1" ]; then
  step "Checking only (CHECK=1)"
else
step "Pulling"
git pull --ff-only || { echo "pull failed — resolve it and run again"; exit 1; }
printf '  at %s\n' "$(git log --oneline -1)"

step "Rebuilding"
# What runs now, and what runs after: when they differ, the one before is named, so nothing cleans it away and undo.sh finds it.
running() { local c; c=$(docker compose ps -q backend 2>/dev/null | head -n1); [ -z "$c" ] || docker inspect -f '{{.Image}}' "$c" 2>/dev/null; }
before=$(running)
docker compose up -d --build backend || { echo "build failed"; exit 1; }
if [ -n "$before" ] && [ "$before" != "$(running)" ]; then
  docker tag "$before" tailzu-backend:before && echo "  the image before is kept (./deploy/undo.sh server)"
fi

step "Waiting for the container"
for i in $(seq 1 60); do
  code=$(curl -sS -o /dev/null -w '%{http_code}' "$API/healthz" 2>/dev/null)
  [ "$code" = "200" ] && break
  sleep 2
done
if [ "${code:-}" = "200" ]; then ok "healthz answers ($((i*2))s)"
else
  bad "healthz never answered"
  # Asked past the public name too: a server that is up behind a broken name is not a bad build.
  if [ "${NO_UNDO:-}" != "1" ] && ! docker compose exec -T backend wget -qO- http://127.0.0.1:8080/healthz >/dev/null 2>&1; then
    step "Taking it back"
    docker compose logs --tail 40 backend 2>&1 | sed 's/^/  /'
    ./deploy/undo.sh server && echo "The new build never answered. The one before is serving."
    exit 1
  fi
fi

# The Oracle's worker (docs/oracle.md), where it is set up: rebuilt and restarted with the backend, so a change to it or to tulmi/.env
# reaches it too. One that fails leaves the backend up (the Oracle says it can't be reached) and fails the verdict below.
if grep -qE '^ORACLE_WORKER_URL=.+' "$ENV_FILE" && grep -qE '^ORACLE_WORKER_SECRET=.+' "$ENV_FILE"; then
  step "The Oracle's worker"
  if docker compose --profile oracle up -d --build oracle-worker; then
    oh=""
    for i in $(seq 1 45); do
      oh=$(docker compose exec -T backend wget -qO- http://oracle-worker:8000/healthz 2>/dev/null || true)
      printf '%s' "$oh" | grep -q '"ok":true' && break
      sleep 2
    done
    if printf '%s' "$oh" | grep -q '"models":true'; then ok "the Oracle's worker answers, with its model keys"
    elif printf '%s' "$oh" | grep -q '"ok":true'; then bad "the Oracle's worker answers, but has no OPENROUTER_API_KEY (tulmi/.env)"
    else bad "the Oracle's worker never answered (docker compose logs oracle-worker)"; fi
  else
    bad "the Oracle's worker did not build (docker compose --profile oracle up -d --build oracle-worker shows why)"
  fi
fi

# The mail worker (docs/mail.md), where it is set up: the same, so a change to it or to tulmi/.env reaches it too.
if grep -qE '^MAIL_WORKER_URL=.+' "$ENV_FILE" && grep -qE '^MAIL_WORKER_SECRET=.+' "$ENV_FILE"; then
  step "The mail worker"
  if docker compose --profile mail up -d --build mail-worker; then
    mh=""
    for i in $(seq 1 45); do
      mh=$(docker compose exec -T backend wget -qO- http://mail-worker:5300/healthz 2>/dev/null || true)
      printf '%s' "$mh" | grep -q '"ok":true' && break
      sleep 2
    done
    if printf '%s' "$mh" | grep -q '"ready":true'; then ok "the mail worker answers, set up"
    elif printf '%s' "$mh" | grep -q '"ok":true'; then bad "the mail worker answers but is not set up: $(printf '%s' "$mh" | sed -n 's/.*"missing":\(\[[^]]*\]\).*/\1/p') (./deploy/mail-up.sh)"
    else bad "the mail worker never answered (docker compose logs mail-worker)"; fi
  else
    bad "the mail worker did not build (docker compose --profile mail up -d --build mail-worker shows why)"
  fi
fi
fi

# --------------------------------------------------------------------- serving
step "Serving"
code=$(curl -sS -o /dev/null -w '%{http_code}' "$API/v1/site")
[ "$code" = "200" ] && ok "site copy" || bad "site copy → $code"

# Both names, the same server: an installed app on the old one must not notice the move.
code=$(curl -sS -o /dev/null -w '%{http_code}' "$OLD_API/healthz")
[ "$code" = "200" ] && ok "the old address answers ($OLD_API)" || bad "$OLD_API/healthz → $code — installed apps still call it"

# App links: the file Apple and Google read, straight (a redirect is refused). Only once the server is on x0bot.com.
case "$API" in *x0bot.com*)
  for host in https://app.x0bot.com https://x0bot.com; do
    code=$(curl -sS -o /dev/null -w '%{http_code}' "$host/.well-known/apple-app-site-association")
    [ "$code" = "200" ] && ok "app links: $host serves the AASA" || bad "app links: $host/.well-known/apple-app-site-association → $code (must be 200, no redirect)"
  done ;;
esac

code=$(curl -sS -o /dev/null -w '%{http_code}' -I "$API/downloads/Tailzu-Setup.exe")
case "$code" in
  200) ok "windows installer published" ;;
  404) bad "windows installer missing — scp it to ~/tulmi/downloads/" ;;
  *)   bad "windows installer → $code" ;;
esac

# -------------------------------------------------------------------- indexing
# Every deploy tells Bing (and through it ChatGPT search and Copilot) that the
# pages may have changed, instead of waiting days for a crawl. The sitemap has
# to serve for that to mean anything; the ping itself is a note, not a
# failure — the deploy is fine whether or not a search engine answered.
if [ "${CHECK:-}" != "1" ]; then
  step "Indexing"
  code=$(curl -sS -o /dev/null -w '%{http_code}' "$API/sitemap.xml")
  [ "$code" = "200" ] && ok "sitemap serves" || bad "sitemap → $code"
  if out=$(API="$API" ./tulmi/scripts/indexnow.sh 2>&1); then
    printf '  %s\n' "$out"
  else
    printf '  \033[33mNOTE\033[0m  %s\n' "$out"
  fi
fi

# --------------------------------------------------------------------- payments
step "Payments"

# The endpoint that grants every subscription. Open, it is a free subscription
# for anyone who finds the URL.
code=$(curl -sS -o /dev/null -w '%{http_code}' -X POST "$API/v1/billing/revenuecat" \
  -H 'Content-Type: application/json' -d '{}')
case "$code" in
  401) ok "webhook refuses an unsigned call" ;;
  503) bad "webhook has no REVENUECAT_WEBHOOK_SECRET — no purchase can ever grant anything" ;;
  404) bad "webhook is not routed to the backend — check nginx" ;;
  *)   bad "webhook answered $code to an unsigned call (expected 401)" ;;
esac

# The secret the server is actually holding — the bytes the webhook compares
# against — read from the container's environment as docker started it, after
# compose has parsed the file, stripped quotes, and interpolated any "$". The
# env file is the fallback for a machine without docker, read the way compose
# reads it. A naive grep of the file sent the quotes and got a 401 from a
# server that was configured correctly.
CID=$(docker compose ps -q backend 2>/dev/null | head -n1)
secret_from_container() {
  [ -n "$CID" ] || return 0
  docker inspect -f '{{range .Config.Env}}{{println .}}{{end}}' "$CID" 2>/dev/null \
    | grep -m1 '^REVENUECAT_WEBHOOK_SECRET=' | cut -d= -f2- | tr -d '\r\n'
}
secret_from_file() {
  grep -E '^(export )?REVENUECAT_WEBHOOK_SECRET=' "$ENV_FILE" 2>/dev/null | tail -n1 \
    | cut -d= -f2- | tr -d '\r' \
    | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//' \
          -e "s/^'\(.*\)'\$/\1/" -e 's/^"\(.*\)"$/\1/'
}
FILE_SECRET=$(secret_from_file)
SECRET=$(secret_from_container)
if [ -n "$SECRET" ]; then src="the container"; else SECRET="$FILE_SECRET"; src="$ENV_FILE"; fi

# The container, asked directly, past nginx and DNS. Whatever the public
# hostname says, this is what the process itself answers.
DIRECT=""
[ -n "$CID" ] && DIRECT="http://127.0.0.1:${FLOW_PORT:-8770}"

# A signed probe. The event names an entitlement that is deliberately not ours,
# so it is refused — and the refusal NAMES what the server does filter on. The
# answer to "which entitlement is this server configured for" comes from the
# server itself rather than from a file somebody meant to edit. Nothing is
# written: the filter returns before the database is touched, and the user id
# is random and belongs to nobody.
# The header goes in on stdin (-H @-), never as an argument: an argument is
# readable by every user on the box in `ps` for as long as curl runs.
probe() {
  printf 'Authorization: %s\n' "$SECRET" | curl -sS -m 10 -X POST "$1/v1/billing/revenuecat" \
    -H @- -H 'Content-Type: application/json' \
    -d '{"event":{"type":"INITIAL_PURCHASE","app_user_id":"00000000-0000-4000-8000-000000000000","entitlement_ids":["ship-sh-probe"],"store":"APP_STORE","environment":"PRODUCTION"}}' 2>/dev/null
}
# One word for what a probe came back with.
verdict() {
  if [ -z "$1" ]; then echo none
  elif printf '%s' "$1" | grep -qi "not $WANT_ENTITLEMENT"; then echo filters
  elif printf '%s' "$1" | grep -qi 'unauthorized'; then echo unauthorized
  else echo wrong
  fi
}

if [ -z "$SECRET" ]; then
  bad "no REVENUECAT_WEBHOOK_SECRET in $ENV_FILE"
else
  printf '        secret read from %s\n' "$src"

  # Things the file can say about itself. Compared in the shell; nothing printed.
  n=$(grep -cE '^(export )?REVENUECAT_WEBHOOK_SECRET=' "$ENV_FILE" 2>/dev/null)
  [ "${n:-0}" -gt 1 ] && bad "REVENUECAT_WEBHOOK_SECRET is set $n times in $ENV_FILE — the last one wins; delete the others"
  case "$FILE_SECRET" in *'$'*)
    bad "the secret in $ENV_FILE contains a \$ — compose replaces it, so the container holds a DIFFERENT value and RevenueCat gets 401. Use a secret with no \$, set in RevenueCat and here" ;;
  esac
  if [ "$src" = "the container" ] && [ -n "$FILE_SECRET" ] && [ "$FILE_SECRET" != "$SECRET" ]; then
    case "$FILE_SECRET" in *'$'*) ;; *)
      bad "$ENV_FILE changed since the container was built — run again without CHECK=1" ;;
    esac
  fi

  # THE ONE THAT WOULD HAVE CAUGHT IT.
  d=""; [ -n "$DIRECT" ] && d=$(verdict "$(probe "$DIRECT")")
  a=$(verdict "$(probe "$API")")

  case "$d" in
    filters)      ok "the container filters on $WANT_ENTITLEMENT (asked directly on ${DIRECT#http://})" ;;
    unauthorized) bad "${DIRECT#http://} rejects the container's own secret — something OTHER than this container holds that port (FLOW_PORT? an old process?)" ;;
    wrong)        bad "the container is NOT filtering on $WANT_ENTITLEMENT — every purchase is charged and granted nothing"
                  printf '        it said: %s\n' "$(probe "$DIRECT")" ;;
    none)         bad "nothing answered on ${DIRECT#http://} — the container is not listening there" ;;
  esac

  case "$a" in
    filters)      ok "$API accepts the secret, and filters on $WANT_ENTITLEMENT"
                  # The one thing no command on this machine can prove: that
                  # RevenueCat sends THIS secret. Its dashboard can —
                  # Webhooks → Send test event → 200.
                  printf '        (RevenueCat sending the same secret: prove it with Send test event → 200)\n' ;;
    unauthorized)
      if [ "$d" = filters ]; then
        bad "$API is NOT this container — the same secret works on ${DIRECT#http://} and fails there. nginx is proxying somewhere else, or an old process answers the public name"
      else
        bad "$API rejects the secret read from $src"
      fi ;;
    wrong)        bad "$API is NOT filtering on $WANT_ENTITLEMENT — every purchase is charged and granted nothing"
                  printf '        it said: %s\n' "$(probe "$API")" ;;
    none)         bad "$API returned nothing to a signed call" ;;
  esac
fi

# What a phone is told before anyone signs in. A bootstrap that cannot answer
# is an app that cannot open.
boot=$(curl -sS -X POST "$API/v1/app/bootstrap" \
  -H 'Content-Type: application/json' -d '{"capabilities":{"device":{}}}')
printf '%s' "$boot" | grep -q '"schemaVersion"' \
  && ok "bootstrap answers a signed-out app" \
  || bad "bootstrap did not answer"

# The desktop's purchase link. Absent, its paywall is drawn with dead rows.
if printf '%s' "$boot" | grep -q 'paywall.web.url'; then
  bad "paywall.web.url reached a PHONE — an external purchase link in an iOS build is what Apple rejects for"
else
  ok "no external purchase link is sent to a phone"
fi
desk=$(curl -sS -X POST "$API/v1/app/bootstrap" -H 'Content-Type: application/json' \
  -d '{"capabilities":{"device":{"formFactor":"desktop"}}}')
printf '%s' "$desk" | grep -q 'paywall.web.url' \
  && ok "the desktop is given its purchase link" \
  || bad "no REVENUECAT_WEB_PAYWALL_URL — the desktop paywall cannot sell"

# ------------------------------------------------------------------ dictation's recognisers
# REPORT ONLY (never counted, never fails a deploy): which recogniser dictation uses here, and whether each service takes this
# server's key, as status codes and setting values only, never a key. On Dec 21 every dictation came back "Couldn't catch that",
# then "Couldn't write that", while Ask heard the same voice: this says which service is refusing.
step "Dictation's recognisers (report only)"
docker compose exec -T backend node -e '
const e = process.env;
const show = (k) => k + "=" + (e[k] === undefined ? "(default)" : JSON.stringify(e[k]));
console.log("        " + ["STT_PROVIDER", "STT_LIVE_PROVIDER", "GROQ_STT_MODEL", "OPENAI_STT_VIA_OPENROUTER", "OPENAI_STT_MODEL", "CLEANUP_MODEL"].map(show).join("  "));
const ask = async (name, url, key) => {
  if (!key) { console.log("        " + name + ": no key set"); return; }
  try {
    const r = await fetch(url, { headers: { Authorization: "Bearer " + key }, signal: AbortSignal.timeout(15000) });
    console.log("        " + name + ": " + r.status + (r.ok ? " (takes the key)" : " (refuses the key)"));
  } catch (err) { console.log("        " + name + ": no answer (" + String(err && err.name || err) + ")"); }
};
(async () => {
  await ask("groq", "https://api.groq.com/openai/v1/models", e.GROQ_API_KEY);
  await ask("openrouter", "https://openrouter.ai/api/v1/key", e.OPENROUTER_API_KEY);
  await ask("openai", "https://api.openai.com/v1/models", e.OPENAI_API_KEY);
})();
' 2>&1 | sed 's/^/  /' || echo "  (could not ask from the backend container)"

# ----------------------------------------------------------------------- verdict
printf '\n\033[1m%s passed, %s failed\033[0m\n' "$pass" "$fail"
[ "$fail" -eq 0 ] || exit 1
