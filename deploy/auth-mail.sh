#!/usr/bin/env bash
#
# The sign-in code mail (Supabase's "Confirm signup" and "Magic Link" templates), looked at and put back from here, so nobody has to
# paste HTML into the dashboard. The templates are tulmi/supabase/email/*.html; Supabase keeps its own copy, and that copy is what is mailed.
#
#   ssh root@91.108.104.168 'cd ~/tulmi && ./deploy/auth-mail.sh'                    what Supabase mails today (changes nothing)
#   ssh root@91.108.104.168 'cd ~/tulmi && git pull --ff-only && ./deploy/auth-mail.sh push'      put both templates back
#   ssh root@91.108.104.168 'cd ~/tulmi && SENDER="X0 Bot" ./deploy/auth-mail.sh push'            ...and the sender's name
#
# Needs, in tulmi/.env: SUPABASE_URL (already there) and SUPABASE_ACCESS_TOKEN, a personal access token from
# supabase.com/dashboard/account/tokens. It is a SECRET: add it with nano, never on a command line. Nothing here prints it,
# and nothing here reads or prints the SMTP password.
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1
ENV_FILE="${ENV_FILE:-tulmi/.env}"
[ -f "$ENV_FILE" ] || { echo "No $ENV_FILE here. Run this from the repo on the server."; exit 1; }
command -v node >/dev/null || { echo "This needs Node (the server has it once ./deploy/cloudflare.sh has run)."; exit 1; }

val() { sed -n "s/^$1=//p" "$ENV_FILE" | tail -n1 | tr -d '"\r'; }
TOKEN="$(val SUPABASE_ACCESS_TOKEN)"
URL="$(val SUPABASE_URL)"
REF="$(printf '%s' "$URL" | sed -E 's#^https?://([a-z0-9]+)\.supabase\.co.*#\1#')"
[ -n "$TOKEN" ] || { echo "SUPABASE_ACCESS_TOKEN is not in $ENV_FILE."; echo "Make one at supabase.com/dashboard/account/tokens and add the line with: nano $ENV_FILE"; exit 1; }
[ -n "$REF" ] && [ "$REF" != "$URL" ] || { echo "SUPABASE_URL in $ENV_FILE is not a supabase.co address."; exit 1; }

AUTH_MAIL_TOKEN="$TOKEN" AUTH_MAIL_REF="$REF" AUTH_MAIL_DO="${1:-show}" AUTH_MAIL_SENDER="${SENDER:-}" node - <<'JS'
const fs = require("fs");
const { AUTH_MAIL_TOKEN: token, AUTH_MAIL_REF: ref, AUTH_MAIL_DO: todo, AUTH_MAIL_SENDER: sender } = process.env;
const api = `https://api.supabase.com/v1/projects/${ref}/config/auth`;
const head = { authorization: `Bearer ${token}`, "content-type": "application/json" };
const files = {
  mailer_templates_confirmation_content: "tulmi/supabase/email/confirm-signup.html",
  mailer_templates_magic_link_content: "tulmi/supabase/email/magic-link.html",
};
const names = { mailer_templates_confirmation_content: "Confirm signup", mailer_templates_magic_link_content: "Magic Link" };
const same = (a, b) => String(a ?? "").replace(/\r/g, "").trim() === String(b ?? "").replace(/\r/g, "").trim();

async function read() {
  const r = await fetch(api, { headers: head });
  if (!r.ok) { console.log(`Supabase answered ${r.status}. Is the token a personal access token of this project's owner?`); process.exit(1); }
  return r.json();
}
function report(c) {
  console.log(`Sender name:    ${c.smtp_sender_name || "(none)"}`);
  console.log(`Sender address: ${c.smtp_admin_email || "(none)"}`);
  console.log(`Own mail server: ${c.smtp_host ? "yes" : "NO (Supabase's own sender is in use)"}`);
  console.log(`Subject, Confirm signup: ${c.mailer_subjects_confirmation || "(Supabase's default)"}`);
  console.log(`Subject, Magic Link:     ${c.mailer_subjects_magic_link || "(Supabase's default)"}`);
  for (const [key, file] of Object.entries(files)) {
    const now = c[key];
    const state = !now ? "Supabase's default (not ours)" : same(now, fs.readFileSync(file, "utf8")) ? "the same as the repo's" : "DIFFERENT from the repo's";
    console.log(`Template, ${names[key]}: ${state}`);
  }
}
(async () => {
  if (todo === "show") { report(await read()); return; }
  if (todo !== "push") { console.log("Say nothing (to look) or push (to put the templates back)."); process.exit(1); }
  const body = {};
  for (const [key, file] of Object.entries(files)) body[key] = fs.readFileSync(file, "utf8");
  if (sender.trim()) body.smtp_sender_name = sender.trim();
  const r = await fetch(api, { method: "PATCH", headers: head, body: JSON.stringify(body) });
  if (!r.ok) { console.log(`Supabase refused the change (${r.status}). Nothing was changed.`); process.exit(1); }
  console.log("Pushed. Supabase now has:");
  report(await read());
})().catch(() => { console.log("Could not reach Supabase."); process.exit(1); });
JS
