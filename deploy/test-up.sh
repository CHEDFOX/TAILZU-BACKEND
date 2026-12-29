#!/usr/bin/env bash
#
# The test server: the same code beside the live one, with its own database, keys, files and address, so a change is tried
# there before it is on main. docs/test-server.md has the one-time set-up.
#
#   ssh root@91.108.104.168 'cd ~/tulmi && ./deploy/test-up.sh claude/some-branch'   put that branch on it (main when none is named)
#   ssh root@91.108.104.168 'cd ~/tulmi && ./deploy/test-up.sh down'                 stop it (its files and settings stay)
#   ssh root@91.108.104.168 'cd ~/tulmi && ./deploy/test-up.sh status'               what is on it, and whether it answers
#
# IT CANNOT REACH WHAT IS LIVE. It is a compose project of its own (its own container and volumes), in a folder of its own
# (~/tulmi-test), and it does not start while its settings name the live database or hold a live payment key. The first run
# writes those settings for you: the plain ones as they are here, and every secret and address left out with its name.
set -euo pipefail
cd "$(dirname "$0")/.."
LIVE_ENV="$PWD/tulmi/.env"
T="${TEST_DIR:-$(dirname "$PWD")/$(basename "$PWD")-test}"
ENV_FILE="$T/tulmi/.env"
PORT="${TEST_PORT:-8771}"
export COMPOSE_PROJECT_NAME="${TEST_PROJECT:-tulmi-test}"
stop() { printf '\033[31m%s\033[0m\n' "$1" >&2; exit 1; }
# One value of a settings file, as compose reads it: the last line that sets it, without quotes.
val() { sed -n "s/^$1=//p" "$2" 2>/dev/null | tail -n1 | tr -d "\"'\r"; }
compose() { (cd "$T" && FLOW_BIND=127.0.0.1 FLOW_PORT="$PORT" docker compose "$@"); }
answers() { curl -fsS -m 5 "http://127.0.0.1:$PORT/healthz" >/dev/null 2>&1; }

# Settings that must be the test server's own: what names a person's data, takes money, reaches a person, or signs for the live server.
own() {
  case "$1" in
    SUPABASE_*|PUBLIC_*|MEDIA_*|R2_*|BACKUP_*|REVENUECAT_*|RAZORPAY_*|APNS_*|FCM_*|APPLE_*|GOOGLE_*|GITHUB_*|CLOUDFLARE_*|CONNECTOR_*|MAIL_*|RESEND_*|SMTP_*) return 0 ;;
    MEET_*|RECALL_*|LIVEKIT_*|SFU_*|PLIVO_*|TWILIO_*|META_*|INDEXNOW_*|FOLLOW_*|SPOTIFY_*|OPS_*|SENTRY_*|VPS_*|CODE_JOBS_*|CODE_RUNNER_*) return 0 ;;
  esac
  # KEYBOARD_ is a feature's name, not a key.
  [[ "${1//KEYBOARD/}" =~ (KEY|TOKEN|SECRET|PASSWORD|PASSPHRASE|PRIVATE|SERVICE_ACCOUNT|CREDENTIAL|PEPPER|DB_URL|DATABASE|DSN|HOOK|URL|ORIGIN|HOST|USERS|ALLOW|ADMIN|TESTER) ]]
}

first_settings() {
  umask 077
  local line k plain="" left=""
  while IFS= read -r line || [ -n "$line" ]; do
    [[ "$line" =~ ^([A-Z][A-Z0-9_]*)= ]] || continue
    k="${BASH_REMATCH[1]}"
    if own "$k"; then left+="# $k"$'\n'; else plain+="$line"$'\n'; fi
  done < "$LIVE_ENV"
  { echo "# The test server's settings (docs/test-server.md). Never a live key here."
    echo "# Its own. The first three are needed; a feature whose key is left out is simply off."
    printf 'SUPABASE_URL=\nSUPABASE_SERVICE_KEY=\nSUPABASE_DB_URL=\nOPENROUTER_API_KEY=\nGROQ_API_KEY=\nPUBLIC_ORIGIN=\n\n'
    echo "# Plain settings, as they were on the live server when this was made:"
    printf '%s\n' "$plain"
    echo "# Left out, by name (their live values were not copied):"
    printf '%s' "$left" | sort -u
  } > "$ENV_FILE"
}

safe() {
  [ -s "$ENV_FILE" ] || stop "There are no settings yet: $ENV_FILE"
  local k v missing=""
  for k in SUPABASE_URL SUPABASE_SERVICE_KEY SUPABASE_DB_URL; do [ -n "$(val "$k" "$ENV_FILE")" ] || missing="$missing $k"; done
  [ -z "$missing" ] || stop "Fill these in first, from a Supabase project made for testing:$missing
   nano $ENV_FILE"
  # Compared here and never printed. The database's address has the project's own name in it, so a changed password is no way round.
  local project; project=$(val SUPABASE_URL "$LIVE_ENV" | sed -E 's#^https?://([^./]+).*#\1#')
  if [ -n "$project" ] && grep -E '^[A-Z]' "$ENV_FILE" | grep -qF -- "$project"; then stop "The settings name the LIVE database's project. Give the test server a Supabase project of its own."; fi
  # A model's key may be the same one: it reaches nobody's data, and the bill is one bill.
  while IFS= read -r k; do
    case "$k" in OPENROUTER_API_KEY|GROQ_API_KEY|OPENAI_API_KEY|DEEPGRAM_API_KEY|SARVAM_API_KEY) continue ;; esac
    own "$k" || continue
    v=$(val "$k" "$ENV_FILE"); [ -n "$v" ] || continue
    [ "$v" != "$(val "$k" "$LIVE_ENV")" ] || stop "$k is the live server's. Use a test one, or leave it out."
  done < <(sed -nE 's/^([A-Z][A-Z0-9_]*)=.*/\1/p' "$ENV_FILE" | sort -u)
  case "$(val RAZORPAY_KEY_ID "$ENV_FILE")" in rzp_live_*) stop "RAZORPAY_KEY_ID is a live key (rzp_live_). Use the test one (rzp_test_)." ;; esac
}

case "${1:-main}" in
  down) [ -d "$T" ] || stop "There is no test server here."; compose stop; echo "Stopped. Its settings and files are kept in $T."; exit 0 ;;
  status)
    [ -d "$T" ] || stop "There is no test server here yet."
    git -C "$T" log -1 --format='on it: %h %s'
    if answers; then echo "answers on port $PORT"; else echo "does not answer"; exit 1; fi
    exit 0 ;;
esac

branch="${1:-main}"
[[ "$branch" =~ ^[A-Za-z0-9][A-Za-z0-9._/-]*$ ]] || stop "'$branch' is not a branch name."
[ -f "$LIVE_ENV" ] || stop "Run this from the repo on the server (no $LIVE_ENV here)."
git fetch -q origin "+refs/heads/$branch:refs/remotes/origin/$branch" || stop "There is no branch $branch on GitHub."
# A folder of its own, on the branch's commit and on no branch, so the live checkout and its pulls are left alone.
if [ -d "$T" ]; then git -C "$T" checkout -q --force --detach "origin/$branch"
else git worktree add -q --detach "$T" "origin/$branch"; fi
if [ ! -s "$ENV_FILE" ]; then
  first_settings
  echo "Made $ENV_FILE. Put the test database's three lines in it, then run this again:"
  echo "   nano $ENV_FILE"
  exit 0
fi
safe
# Its database starts empty, so the build runs every migration there is, not only those newer than the live database's. All are safe to run again.
echo 0000 > "$T/tulmi/supabase/LIVE_MIGRATION"
mkdir -p "$T/downloads" "$T/site"
echo "Building $(git -C "$T" log -1 --format='%h %s')"
compose up -d --build backend || stop "It did not build, so what was on the test server is still there."
for _ in $(seq 1 60); do
  if answers; then echo "The test server is up on port $PORT, with $branch on it."; exit 0; fi
  sleep 2
done
compose logs --tail 40 backend 2>&1 | sed 's/^/  /'
stop "It never answered."
