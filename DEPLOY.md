# Deploying the Tulmi backend to a Hostinger VPS (shared with other apps)

> **Already set up?** The one command that deploys is
> `ssh root@91.108.104.168 'cd ~/tulmi && git pull --ff-only && ./deploy/ship.sh'`
> — it pulls, rebuilds, and proves the site, the installer and payments are
> live. `CHECK=1` runs the proof alone. The rest of this page is the first
> setup. The commands for the phones, the desktop and the site are in the
> frontend repo's `SHIP.md`.

> **Already cloned before the rename?** The backend folder moved from `backend/`
> to `tulmi/`. Update with:
> ```bash
> cd ~/tulmi && git pull
> cp .env.example tulmi/.env && nano tulmi/.env   # re-add your keys
> docker compose up -d --build
> ```

This VPS already runs other apps, so these steps are designed to **not disturb
them**: Flow runs in its own Docker container, binds to **localhost only** on an
**uncommon port (8770)** by default, and never touches ports 80/443 unless you
explicitly choose to.

You need two API keys: Groq (Whisper STT) and OpenRouter (text cleanup/refine).
Text-to-speech uses the phone's built-in voice, so OpenAI is OPTIONAL — only
needed if you enable the server-side voice-preview endpoints or switch STT to
OpenAI. Supabase is optional for the first run (`DEV_SKIP_AUTH=true`).

> Replace `YOUR_VPS_IP` with your VPS IP, and `flow.yourdomain.com` with your
> domain (only needed for HTTPS).

---

## 1. Connect to the VPS

```bash
ssh root@YOUR_VPS_IP
```

## 2. See what's already running (so we don't clash)

Run these and keep the output handy:

```bash
docker --version                 # is Docker already installed?
docker ps                        # your other app containers
ss -tlnp | grep -E ':(80|443|8770)\b'   # what's on 80/443 and is 8770 free?
```

- If **80 or 443** show a process (nginx/apache/caddy/etc.), you already have a
  web server — we'll route Flow through it (Step 6, Option A). **Do not** use
  Flow's bundled Caddy.
- If **8770** shows nothing, it's free for Flow. If it's taken, pick another
  free port and use it as `FLOW_PORT` below.

## 3. Install Docker — ONLY if Step 2 showed it's missing

```bash
command -v docker >/dev/null || curl -fsSL https://get.docker.com | sh
```

(The `command -v` guard skips the install if Docker is already there, so your
running containers are untouched.)

## 4. Get the code

```bash
# Private repo: make a token at https://github.com/settings/tokens (scope: repo)
git clone https://YOUR_TOKEN@github.com/chedfox/tulmi.git
# Public repo: git clone https://github.com/chedfox/tulmi.git
cd tulmi
```

## 5. Add your keys

```bash
cp .env.example tulmi/.env
nano tulmi/.env       # fill GROQ_API_KEY (STT) + OPENROUTER_API_KEY (refine); keep STT_PROVIDER=groq + DEV_SKIP_AUTH=true. OPENAI_API_KEY optional (see above).
```

Save: `Ctrl+O`, `Enter`, `Ctrl+X`.

## 6. Start Flow

It now listens **only on `127.0.0.1:8770`** — private to the VPS, invisible to
the internet, zero conflict with your other apps:

```bash
docker compose up -d --build
curl http://localhost:8770/healthz
# -> {"status":"ok","service":"tulmi-backend","version":"0.1.0"}
```

(If 8770 was taken, run `FLOW_PORT=NNNN docker compose up -d --build` instead.)

Now make it reachable from your phone. Pick ONE option:

### Option A — Route through your EXISTING web server (recommended)

You already have nginx/apache/caddy on 80/443. Add **one subdomain** that
forwards to Flow; your other sites are untouched. First point DNS:
`flow.yourdomain.com → YOUR_VPS_IP` (an A record).

**If you use nginx** — create `/etc/nginx/sites-available/flow` :

```nginx
server {
    listen 80;
    server_name flow.yourdomain.com;
    # NO ACCESS LOG ON THE API (docs/trust.md 8.3 fix 1). nginx's default access log writes every client's IP address to
    # disk and keeps it for as long as your logrotate says — weeks, usually. The backend itself no longer logs an address
    # (it logs a keyed hash instead), so the proxy in front is the only place they would still pile up. Turn it off here,
    # or, if you want the traffic lines, use a log_format with no $remote_addr in it.
    access_log off;
    location / {
        proxy_pass http://127.0.0.1:8770;
        proxy_http_version 1.1;
        # WebSocket upgrade for the live /v1/transcribe-stream endpoint:
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_read_timeout 300s;
        # Abuse prevention reads the address this proxy puts here, and ONLY from a proxy whose own address is in
        # TRUST_PROXY_CIDRS (tulmi/.env). Keep FLOW_BIND at 127.0.0.1 so nothing else can reach the backend directly.
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Real-IP $remote_addr;
    }
}
```

Then:

```bash
ln -s /etc/nginx/sites-available/flow /etc/nginx/sites-enabled/flow
nginx -t && systemctl reload nginx          # -t verifies before reloading
# Add HTTPS (free cert) without affecting other sites:
apt-get install -y certbot python3-certbot-nginx
certbot --nginx -d flow.yourdomain.com
```

**If you use Caddy** — add to your existing `Caddyfile`:

```caddy
flow.yourdomain.com {
    reverse_proxy 127.0.0.1:8770
}
```

then `caddy reload` (or `systemctl reload caddy`). Caddy gets the HTTPS cert
automatically. WebSockets work with no extra config.

**Apache** — enable `proxy`, `proxy_http`, `proxy_wstunnel`, add a vhost with
`ProxyPass / http://127.0.0.1:8770/` plus a `RewriteRule` upgrading
`Upgrade=websocket` to `ws://127.0.0.1:8770/` — ask me and I'll write it out.

→ Backend is live at `https://flow.yourdomain.com`; the app uses
`wss://flow.yourdomain.com/v1/transcribe-stream`.

### Option B — Quick public port (testing only, no HTTPS)

Only if **nothing** is on the port and you just want to poke it from your phone:

```bash
FLOW_BIND=0.0.0.0 FLOW_PORT=8770 docker compose up -d --build
ufw allow 8770 2>/dev/null || true     # also open it in Hostinger's hPanel firewall
# reachable at http://YOUR_VPS_IP:8770/healthz
```

Switch to Option A before real use — Android needs HTTPS/`wss://`.

---

## Checking a deploy

Three levels, cheapest first. All run from `~/tulmi` on the VPS.

```
npm --prefix tulmi test          # 609 unit tests, no network, no cost
./tulmi/scripts/paytest.sh       # the purchase path, end to end, no account touched
./tulmi/scripts/quality.sh       # dictation in, finished text out — 79 cases
```

`quality.sh --quick` is the smoke subset when you only want to know the deploy
is alive; `--only dictation` runs the mic path alone; `--no-audio` skips it.
Each run saves its results, so the next one can be compared to it:

```
./tulmi/scripts/quality.sh --compare tulmi/.quality/run-<timestamp>.json
```

which prints FIXED and REGRESSED per case. That is the only honest way to say
a prompt change helped.

Whether the live engine sends text while someone talks, or only after they
pause, is a separate question with its own check. It speaks a sentence with a
pause in the middle (OpenAI TTS) and streams it through the real live engine,
printing each event at the second it arrived:

```
docker compose exec backend node dist/tulmi/scripts/live-check.js
docker compose exec backend node dist/tulmi/scripts/live-check.js --say "I was going to the" --say "market tomorrow" --gap 1.5
```

Every real dictation also leaves one `live session` line in the log, with no
words in it: how many partials and finals reached the phone, and how long after
the first audio the first of each came. `partials: 0` with finals above it
means text only arrived when a turn ended.

```
docker compose logs backend | grep '"live session"' | tail
```

A turn ends after `OPENAI_LIVE_SILENCE_MS` of quiet (800 by default) and comes
back as a sentence of its own, full stop included. Lower it for quicker
captions and more pause-made full stops for the writer to remove, raise it for
the opposite.

How fast Ask answers a question about a picture, model by model, has a check
of the same kind. It asks each model the same question the way the picture
path asks it, through the server's own code and with the server's own key
(nothing to type): the vision prompt for that model's family, a worksheet
photo of a right triangle carried inside the script, a short chat screen and
"explain this triangle". Runs go one at a time, never at once:

```
docker compose exec backend node dist/tulmi/scripts/time-vision.js
docker compose exec backend node dist/tulmi/scripts/time-vision.js --runs 8 --models google/gemini-3.8-flash,anthropic/claude-haiku-5.5
```

With no `--models` it measures the server's own vision models
(`AGENT_VISION_MODEL`, then `AGENT_VISION_FALLBACK_MODELS`) and two others for
comparison, 3 runs each. `--route none` turns off the lowest-latency provider
routing the server asks for (`--route latency` turns it back on), to see what
it is worth. Each model gets a table: one row per run with the time to the
first byte, to the first sentence and to the end, its tokens, its cost and the
marks it drew, then the median and the worst. The first sentence is the
column that matters, since it is when the person sees and hears an answer
begin: under about 1.5 s feels instant, and a model whose worst is far above
its median will sometimes feel broken. Under the table is that model's first
sentence, so you can see it read the triangle (the long side is 5). The last
two lines name the fastest model to its first sentence and the cost of 1,000
picture questions on each. Each question costs well under a cent (the cost
column says exactly what), so the default dozen comes to a cent or two. It
writes nothing and prints no key, no picture and no answer past that first
sentence.

The unit tests read nothing off the machine they run on — not `tulmi/.env`, and
not what a shell exported. They used to, and it mattered: the stores fall back
to an in-memory map when Supabase is off, so a real service key in the
environment pointed `npm test` at the production database and it began writing
rows there, caught only by the foreign key because the ids in the tests are not
UUIDs. Skipping the file left the exported half — `ADMIN_SECRET` in the shell
made the test for "no secret configured" fail, since on that machine one was.
Both are closed now: every variable the server reads is cleared before each
test file, so a run means the same thing here as on a laptop.

`cd ~/tulmi && ./tulmi/scripts/quality.sh` is unaffected by that — it talks to
the container over HTTP and measures the deployment on purpose.

If four suites fail to load with `Failed to load url @fastify/static` or
`jose`, the checkout's `node_modules` is a production install. `npm --prefix
tulmi ci` fixes it. That has no effect on the running container, which builds
its own.

`quality.sh` is the one that answers "did that change help?". It asks the
running server over HTTP, so it measures the prompt version, the model and the
config that are actually serving users — not the ones in a checkout. The
production image is built `--omit=dev`, so `npm run eval` cannot run there;
that one is for while you are editing a prompt, against the pipeline in
process.

It costs a few real LLM calls. It reads no user data and writes none.

It prints the cleanup prompt version it measured, asked of the container's own
node — not `printenv`, which is blank whenever the default is in force, and not
the checkout, which `git pull` has already changed while the image is still
whatever it was. It also refuses to run if the prompt file that version names
is missing from the image, which is what a forgotten `--build` looks like.

To compare two versions, pin the old one and run it again —
`CLEANUP_PROMPT_VERSION=v5` in `tulmi/.env`, rebuild, run, then delete the line
to go back to the default.

79 cases across the three paths a user can reach:

  - `dictate`  spoken through /v1/speak, posted to /v1/transcribe-clean as the
              in-app mic does. Both stages come back, so a failure prints
              said / heard / wrote and names which half broke — a recognition
              fault and a writing fault look identical from outside and need
              completely different fixes. It also reports word error rate.
  - `refine`   POST /v1/refine, the keyboard's path.
  - `draft`    POST /v1/draft, the reply and share-sheet path.

The groups: length (invention), meta (instruction vs content), lang (11
languages and scripts), facts (digits, names, links that must survive), repair
(the actual job — fillers, false starts, self-corrections), app (search box vs
message), voice (tone, custom instructions, dictionary, snippets), context,
alt (the live path's second recogniser), draft, dictation.

Every case asserts a property — did it grow, did the digits survive, did the
script flip — never an exact sentence. A harness that pins wording fails on
every good change and passes anything that happens to match.

What the audio path does NOT prove: synthesised speech is clean. No accent, no
room noise, no crosstalk. It exercises the pipeline and the language decisions;
it is not a substitute for testing on real recordings.

    python3 tulmi/scripts/test_quality.py    # the harness checks itself, free

That last one runs offline and costs nothing. It exists because a scorer bug
passes everything silently, which is worse than not measuring: a green run
would be evidence of nothing while reading as proof.

## Control console — change anything, live

Open `https://<your API domain>/admin` and paste `ADMIN_SECRET` from `~/tulmi/tulmi/.env`.

- **Rules** edit what the server sends after the code builds it: the app's bootstrap and screens, the keyboard config, the site copy.
- **Targeting:** platform, keyboard build, app version, language, signed-in, named users, a percentage of users, or a date window.
- **Experiments:** give a rule variants and each user gets one, stable by user id.
- **Preview** builds any payload as any target and shows exactly which paths changed. Use **Find a path** to search a payload for the value you want to change.
- **Every save** is live at once, bumps the cache so apps refetch, and becomes a version you can roll back to under **History**.

The rules live on the `tulmi_control` volume, so they survive every deploy. The same API works from the command line:

```bash
curl -H "x-admin-secret: $SECRET" https://<your API domain>/v1/admin/control
```

## Everyday commands

```bash
docker compose logs -f backend                 # watch logs
docker compose restart backend                 # restart just Flow
docker compose down                            # stop Flow (other apps unaffected)
git pull && docker compose up -d --build       # deploy a new version
```

A deploy runs the new database migrations itself, while the new image is built and before the running server is touched (the
Dockerfile's `migrate` stage, `tulmi/supabase/migrate-pending.sh`, with `tulmi/.env` as a build secret): new code never runs before its
tables, and a failed migration stops the build with its error while the server keeps serving. It runs every migration newer than
`tulmi/supabase/LIVE_MIGRATION`; move that number up once a deploy has run them. Every push to `main` deploys itself once CI passes
(`.github/workflows/deploy.yml`).

## Why this won't break your other apps

- Flow's container is isolated; the compose project is namespaced (`tulmi-*`),
  so container/network/volume names can't collide with your other stacks.
- Default binding is `127.0.0.1:8770` — not public, not 80/443.
- The bundled Caddy is opt-in (`--profile https`) and you're advised to use your
  existing proxy instead, so 80/443 are never seized.
- Docker is only installed if missing.

## Notes

- Secrets live only in `tulmi/.env` on the VPS — never committed.
- Swap the cleanup model anytime via `CLEANUP_MODEL` in `tulmi/.env`, then
  `docker compose up -d --build`.
- For real users: set `DEV_SKIP_AUTH=false`, add `SUPABASE_*`, and run the
  migrations in `tulmi/supabase/migrations/`.
- The desktop's note-taker needs `0014_notes.sql`: paste it into the Supabase
  SQL editor once (it only creates the `notes` table). Speakers are told apart
  with the same `DEEPGRAM_API_KEY` the live dictation uses; without it, notes
  still work and label voices "You" and "Others". `NOTES_MODEL` picks the model
  that organises them (defaults to `CLEANUP_MODEL`).

### Ask's "This computer" (files on the person's own desktop)

On by default (`AGENT_DEVICE_FILES=true`), whether `CONNECTORS` is on or not: it
needs no key, migration or sign-in, since the desktop does the work on the
person's own files and the server only reads the planner's request. Set
`AGENT_DEVICE_FILES=false` to turn it off. The desktop decides the folders
(Downloads, Desktop and Documents, plus Pictures, Videos and Music while
`desktop.files.moreFolders` is on, and the rest of the home folder and other
drives while `desktop.files.everywhere` is on, never their system, Library,
AppData or hidden folders); keep the privacy policy's list of folders in step
with those knobs.

## Connected apps (Ask acting in Notion, Linear, Jira and so on)

Off by default. While `CONNECTORS` is false nothing changes: Ask's planner gets
exactly the prompt it always did and `/v1/connectors` answers `{"enabled":false}`.

To switch it on:

1. **Migration.** Paste `tulmi/supabase/migrations/0017_connectors.sql` into the
   Supabase SQL editor (or re-run `full_schema.sql`). It creates
   `connector_connections`, `assistant_tasks` and `assistant_audit`. The server
   needs `SUPABASE_SERVICE_KEY` for them; without it connections live in memory
   and are lost on restart.
2. **The key.** `openssl rand -base64 32` into `CONNECTOR_TOKEN_KEY` in
   `tulmi/.env`. It encrypts every stored token and signs the sign-in link; with
   no key the server refuses to store a token. Changing it later disconnects
   everyone (stored tokens no longer open), so keep it with the other secrets.
3. **The redirect.** `CONNECTOR_REDIRECT_URL` defaults to
   `https://api.x0bot.com/v1/connectors/callback`. It must be this server's
   `GET /v1/connectors/callback`, reachable from the person's browser.
   **Who Tailzu is to the apps.** `CONNECTOR_CLIENT_METADATA_URL` defaults to
   `https://api.x0bot.com/oauth/client-metadata.json`, which this server
   serves (built from the redirect above). An app whose auth server reads client
   documents (Notion and Linear say they do) signs people in with that instead
   of registering a new client each time. A staging server sets its own host
   here, or `""` to turn it off: the vendor only sends people back to the
   redirect the document lists.
   **It must be reachable from the public internet**, because the vendors'
   auth servers fetch it themselves: https, a `200` straight away (no
   redirect, no login page, no bot challenge in front of it), served as
   `application/json`. It is only served while `CONNECTORS=true`. Check it from
   a machine outside the VPS:
   `curl -si https://api.x0bot.com/oauth/client-metadata.json | head -5`
   should show `200`, `content-type: application/json` and
   `cache-control: public, max-age=86400`, and the body lists
   `CONNECTOR_REDIRECT_URL` exactly in `redirect_uris`. If a CDN or firewall
   sits in front of the API (Cloudflare's bot fight or "under attack" mode,
   for example), exempt `/oauth/client-metadata.json` and
   `/v1/connectors/callback`.
4. **Which apps.** `CONNECTORS_ENABLED_IDS=notion,linear` (ids from
   `src/connectors/catalog.ts`). **Every catalog entry ships disabled.** Unless
   the table under "More MCP apps" says it can go in now, try an app end to end
   against the live service before its id goes in this list: the MCP URL still
   answers, it signs in (our client document, dynamic client registration, or
   for a per-user URL like Zapier, the pasted link works), a real sign-in comes
   back to the callback, `tools/list` returns tools, and one read and one write
   behave. Then set that entry's `verified`. GitHub and Asana are
   `preRegistered`: register Tailzu with the vendor first (below, "Registering
   Tailzu with a vendor"). Until then Connect answers "not set up yet" (503).
   Jira and Confluence (`atlassian`) is not: it signs in with our client
   document, so there is nothing to register, but see the Atlassian note below
   before trying it.
5. `CONNECTORS=true`, then `docker compose up -d --build`.

Anything that changes, sends, deletes or pays is confirmed by the person first
(the Ask run ends with an `approve` event, the device shows the card, and
`POST /v1/tasks/:id/approve` runs it); a waiting task also pushes to their phone
(`push.approval.*` in the control plane). What ran is in `assistant_audit`, with
no message text.

### A browser that belongs to the person (sites)

Off by default (`CLOUD_BROWSER=false`), and off means no screen, no row and
nothing kept. When on, somebody searches for a site by name in Connected apps,
signs in to it themselves in a browser this server holds for them, and the bot
reads what is behind that login — where the parcel is, what the bill is. The
reading is **read only**: nothing in `src/sites/` types, and nothing pays online.
The one thing that can press is the checkout of an order a person tapped in Talk,
on their phone, while they watch, and its last press is off unless you turn it on
(`SITE_COD_PLACE`, below). The whole design is `docs/sites.md`, and it is worth
reading before turning this on.

1. **Migration.** `0098_site_sessions.sql`, which a deploy build runs by itself
   (the Dockerfile's migrate stage) and which is already on the database if
   `tulmi/supabase/LIVE_MIGRATION` is past 0098. Nothing to do by hand.
2. **The key.** `CONNECTOR_TOKEN_KEY` must be set (step 2 of Connected apps
   above). A session is encrypted with it exactly as a connector's token is;
   with no key nothing is written at all and the sign-in fails loudly rather
   than quietly keeping a secret in a table.
3. **`WEB_BROWSER=local`.** This is the step that catches people out: the
   switch below does nothing without it, because the panel needs a page HELD
   open while somebody signs in and only the local engine can do that.
   `WEB_BROWSER=cloudflare` cannot, having no Chrome of its own, and `off` (the
   default) has no browser at all. A deploy build already carries Chromium
   (`WITH_BROWSER=1` in `docker-compose.yml`), found on `PATH`, so nothing
   needs `CHROME_PATH`. Building the image yourself without that arg, set
   `CHROME_PATH` or put a `google-chrome` / `chromium` / `chromium-browser` on
   `PATH`.
4. `CLOUD_BROWSER=true`, then restart.

**Check the boot log.** With the switch on and no local browser the server says
so and carries on with sites off:

```
CLOUD_BROWSER is on but there is no local browser (WEB_BROWSER must be "local" with Chrome): sites stay off.
```

Every sites route then answers 404 and Connected apps shows no row, which looks
exactly like the feature not existing. If you see that line, it is step 3.

Which sites are reachable is **the vetted catalog in `src/sites/catalog.ts`**
plus anything in `CLOUD_BROWSER_SITES`. The catalog is what somebody can find
by typing a name, and each entry carries that site's own sign-in page, so a
search never sends anybody to a host nobody checked. `CLOUD_BROWSER_SITES` only
ADDS hosts to that — empty adds none, which is the opposite of every other list
in this config and is deliberate: a blank setting must never widen anything.
Adding a site people can find is a change to that file, with a test beside it,
not a line typed on a server.

The other three:

* `CLOUD_BROWSER_USERS` — a comma-separated list of account ids. Set, only
  those accounts may use it; empty, the switch alone decides. **Use this
  first**: let it run for a handful of accounts before everyone.
* `CLOUD_BROWSER_WATCHES` — how many things one person may have watched at
  once (6).
* `CLOUD_BROWSER_EVERY_MIN` — the least minutes between two looks at the same
  thing (20). A site that sees one look while a parcel is out reads as a
  person; the same site seeing a heartbeat all day reads as a scraper, and a
  shop that shuts a real person's account has cost them more than this feature
  is worth.
* `CLOUD_BROWSER_EVERY_SEC` — the same floor in seconds, from 30; it wins when
  set. `30` looks at each watched page (orders, a parcel) about every half a
  minute, which is the owner's call with the risk above. The clock ticks every
  15 seconds and looks at one page at a time.

Placing an order is **off** and has two settings (`docs/site-portrait.md`, "The
checkout"). With it off, an order paid by cash on delivery is taken through the
site's checkout as far as choosing cash on delivery, and stops with the order
ready: the person presses the site's own Place order. Paying online always stops
at the payment page, for them. Neither setting does anything unless
`CLOUD_BROWSER` is on for that person.

* `SITE_COD_PLACE` — `true` lets X0 press the site's own Place order for a cash
  on delivery order, once, and only when cash on delivery reads as chosen, nothing
  prepaid does, and the page's total is within the cap (false). Turn it on for a
  few accounts first (`CLOUD_BROWSER_USERS`) and watch an order go through on each
  shop before anyone else.
* `SITE_COD_MAX_RUPEES` — the most any order placed this way may total, in
  rupees (3000; from 100 to 50,000). An order quoted above it is never placed for
  them, and the cap each order is held to (its quote, a fifth more and ₹120) never
  goes past it.

These are plain settings, so `set-env.sh` sets them and the next ship picks them up:

```
ssh root@91.108.104.168 'cd ~/tulmi && ./deploy/set-env.sh SITE_COD_PLACE=true SITE_COD_MAX_RUPEES=2000 && ./deploy/ship.sh'
ssh root@91.108.104.168 'cd ~/tulmi && ./deploy/set-env.sh --show SITE_COD_PLACE SITE_COD_MAX_RUPEES'
```

What is known of a site and of a person on it, and the research done before an
order, need migrations `0130_site_dossiers.sql` and `0131_site_research.sql`
(`./deploy/migrate.sh 0130`, then `0131`); without them nothing of that is kept and
sites work as before (`docs/sites.md` "Knowing the site", `docs/site-research.md`).

With `WEB_BROWSER=local` on, sites are signed in to in this server's browser,
even from a phone that could hold the sign-in itself, so they are looked at
with the phone off. A site signed in on a phone before shows "Check with phone
off" on the Sites screen: signing in once more moves it here. Each site's
orders page is watched from its sign-in on, and every look at it also teaches
the person's order history.

The phone needs no update: the sign-in panel is a page this server writes,
drawn in the `LiveView` node the app already has.

A site's logo comes from the site itself; when the site refuses this server
(most big shops do) it comes from Google's favicon service, asked for the
site's bare name only and held for a week (docs/sites.md "Logos").
`SITE_ICON_SERVICE=off` never asks it: those sites then wear their drawn
letter mark.

### Apps people add by link

Off by default (`CUSTOM_CONNECTORS=false`). When on, a person can paste any
remote MCP server's address and connect it for themselves
(`POST /v1/connectors/custom`), like the custom connectors other assistants offer. Nobody has
vetted those servers, so they get the strict treatment in `src/connectors/`:
public https addresses only (`egress.ts`), the strict sign-in checks and no
sign-in at one of the catalog's vendors from another site (`oauth.ts`), a
cleaned tool list pinned by hash so a changed tool is held back until the
person looks again (`hygiene.ts`), a per-tool Allow / Ask / Off instead of a
level, a yes for every call once another app's answer is in the run, and the
assistant only sees the app when the person names it.

1. **Migration.** Paste `tulmi/supabase/migrations/0018_custom_connectors.sql`
   into the Supabase SQL editor (or re-run `full_schema.sql`), after 0017. It
   creates `connector_custom` (one row per app a person added, with where its
   sign-in last sent them, `sign_in_host`), adds `tool_policy`, `tools_pin` and
   `tools_changed` to `connector_connections`, and creates `mcp_directory` and
   `mcp_directory_sync` for More apps (below). Every table is written with the
   service key only; a person's own token can read their own
   `connector_custom` rows and nothing else.
2. `CUSTOM_CONNECTORS=true` (with `CONNECTORS=true`), and
   `CUSTOM_CONNECTORS_MAX` if 10 apps each is not the number (0 to 100). Each
   person may try adding ten an hour.
3. Restart. The phone's Connected apps and the desk's Settings then show
   **Add by link**, a **More apps** search, and, for each added app, Unverified
   with its host, "You'll sign in at {host}" before any sign-in opens, and a
   page of what it can do with Allow / Ask first / Off per tool (a delete or a
   payment only Ask first or Off). A server that changes its tools later shows
   "This app changed. Have a look." until the person accepts the new list.

Switching it off again hides everyone's added apps and More apps (their rows
stay, and can still be removed).

**More apps** is a search over the official MCP Registry
(`registry.modelcontextprotocol.io`), copied into `mcp_directory` by the server
itself (`src/connectors/registry.ts`). It runs only while
`CUSTOM_CONNECTORS=true`: a minute after the server starts, then every 12 hours.
The first run reads the whole registry (about 480 pages of 100 in October 2026,
a few minutes); after that it asks only for what changed since the last run that
finished, so a restart does not crawl again. It keeps only servers this code can
connect to (Streamable HTTP on public https, no URL templates, no required
headers, not deleted). The VPS needs outbound https to that host; the log says
`mcp directory synced` or `mcp directory sync failed` (it then waits for the
next turn). Without `SUPABASE_SERVICE_KEY` the copy lives in memory and is made
again at every start. Search shows our own catalog's apps first, then
`DIRECTORY_FEATURED` in `registry.ts` (empty; see its comment for when a
registry name may go in), then entries whose registry name is their own
server's domain, then the rest, every one outside the catalog marked
Unverified. No icon is ever fetched. Adding one is the same add as a pasted
link, recording which entry it came from.

### Registering Tailzu with a vendor (`CONNECTOR_OAUTH_CLIENTS`)

Some vendors' MCP servers accept no client they have not issued themselves: no
client document (CIMD), no dynamic registration. For those, register Tailzu as
an OAuth app in the vendor's own console and give the server the result:

```
CONNECTOR_OAUTH_CLIENTS={"github":{"client_id":"...","client_secret":"...","issuer":"https://github.com/login/oauth"},"asana":{"client_id":"...","client_secret":"...","issuer":"https://app.asana.com"}}
```

One line of JSON in `tulmi/.env`, keyed by the **catalog id** (a client is only
ever used for the catalog app of that id, never for an app someone added by
link). The secret lives there and nowhere else. A bad line is warned about at
start and ignored, so those apps answer "not set up yet" rather than the server
not starting.

What every vendor asks for, the same everywhere:

- **Redirect / callback URL:** exactly `CONNECTOR_REDIRECT_URL`, by default
  `https://api.x0bot.com/v1/connectors/callback`. Vendors compare it as a
  string: no trailing slash, same scheme and host. Staging registers its own.
- **Name, homepage, logo:** Tailzu, `https://x0bot.com`, the app icon.
- **`issuer`:** the vendor's auth server, the first entry of
  `authorization_servers` in its MCP server's metadata:
  `curl -s https://<mcp host>/.well-known/oauth-protected-resource/<mcp path>`
  (or without the path). A client is held to that issuer and never shown to
  another; if the vendor moves its auth server, sign-ins stop with an error
  until this is updated.
- **Scopes:** whatever the vendor's MCP docs list for its server. At sign-in
  Tailzu asks for what the MCP server itself names (the scope in its 401, else
  its `scopes_supported`), so a console that fixes scopes per app has to
  allow those.

Before registering anything for a vendor not yet in the catalog, try its MCP
server once through **Add by link** with nothing in Advanced: if it signs in
with our client document or by registering itself, nothing needs to be made.

- **GitHub** (catalog `github`, `preRegistered`). github.com → Settings →
  Developer settings → OAuth Apps → New OAuth App (under the organisation's
  settings to own it as Tailzu). Asks for an application name, a homepage URL
  and **one** authorization callback URL. Then copy the Client ID and generate
  a client secret. Leave device flow off. Issuer
  `https://github.com/login/oauth`. (A GitHub App works too and its user
  tokens expire and refresh; its callback list takes several URLs.)
- **Asana** (catalog `asana`, `preRegistered`; Asana says outright that it does
  not support dynamic registration). app.asana.com/0/my-apps → Create new app
  (name, what it is for). Under OAuth, add the redirect URL; copy the Client
  ID and Client secret. Under distribution, allow any workspace, or only your
  own while testing. Follow Asana's "Integrating with Asana's MCP server" page
  (the catalog's `docs` link) for the app type and scopes its MCP server
  needs. Issuer `https://app.asana.com`.
- **Jira and Confluence** (catalog `atlassian`, **not** `preRegistered`:
  nothing to register). Atlassian says its MCP server signs clients in by
  registering them (OAuth 2.1 with dynamic registration), and taking an
  OAuth 2.0 (3LO) app made at developer.atlassian.com is still an open request
  (jira.atlassian.com/browse/ROVO-870), so there is no console app to make.
  Its auth server (`https://auth.atlassian.com/<tenant>`, the issuer its
  resource metadata names) takes client documents and lets a client with no secret in, so
  Connect signs in with `CONNECTOR_CLIENT_METADATA_URL` (step 3 above), or
  registers itself where that is off. Check before trying it:
  `curl -s https://mcp.atlassian.com/.well-known/oauth-protected-resource/v2/mcp`
  names the auth server, and that server's
  `/.well-known/oauth-authorization-server/<tenant>` should still say
  `"client_id_metadata_document_supported":true` and list `"none"` in
  `token_endpoint_auth_methods_supported` (both true on 2026-10-22). Each
  Atlassian organisation's admin decides which domains may connect to its
  sites (Atlassian Administration → Rovo → Rovo MCP server → Domains;
  Atlassian's "Control Atlassian MCP server settings"), so try it with an
  organisation that allows Tailzu's domain, and expect a person whose admin
  has not allowed it to be refused on Atlassian's page. Leave `atlassian` out
  of `CONNECTOR_OAUTH_CLIENTS`.
- **Slack** (no catalog entry yet; it would be `slack`). api.slack.com/apps →
  Create New App → From scratch (a name and a workspace to build it in).
  OAuth & Permissions → Redirect URLs → add it and Save; choose User Token
  Scopes (the assistant acts as the person). Basic Information → App
  Credentials has the Client ID and Client Secret. To let other workspaces
  connect, Manage Distribution → activate public distribution. Turn on token
  rotation if you want tokens that expire and refresh. Slack decides which
  apps its MCP server accepts: check Slack's MCP docs before relying on it.
- **Canva** (no catalog entry yet; `canva`). canva.com/developers → Your
  integrations → Create an integration (public, to reach people outside your
  team). Configuration has the Client ID and Generate secret; Scopes is where
  the permissions are picked; Authentication → add the redirect URL. A public
  integration is reviewed by Canva before anyone else can use it.
- **Dropbox** (no catalog entry yet; `dropbox`). dropbox.com/developers/apps →
  Create app → Scoped access, then App folder or Full Dropbox, and a name.
  Settings: the App key is the client ID, App secret the secret, and OAuth 2 →
  Redirect URIs → add it. Permissions: tick the scopes and Submit (scopes are
  fixed per token, so set them before anyone connects). A new app links up to
  50 people until you Apply for production.
- **Zoom** (no catalog entry yet; `zoom`). marketplace.zoom.us → Develop →
  Build App → General App (user-managed). Basic Information: Client ID and
  Client Secret (development and production have separate pairs; use
  production for real people), the OAuth Redirect URL, and the same URL in the
  OAuth Allow List. Scopes: add what its MCP server needs. Development
  credentials work only in your own Zoom account until the app is published
  through Zoom's review.

Then restart, and try the app once end to end (Connect, sign in, one read, one
write) before its id goes in `CONNECTORS_ENABLED_IDS` and its entry becomes
`verified: true`.
### More MCP apps: which to switch on

Vendors' own remote MCP servers, read 2026-10-22 (`catalog.ts` has each one's
docs page and what it says). Each signs in with the vendor's OAuth through
Tailzu's client document or dynamic client registration, which `oauth.ts`
already does: no keys, nothing to
register with the vendor. Each is off until its id is in
`CONNECTORS_ENABLED_IDS`.

| id | switch on | why |
| --- | --- | --- |
| `todoist` | now | The docs confirm the URL, Streamable HTTP and registration; a registration with Tailzu's details was accepted on 2026-10-22. |
| `granola` | now | The docs confirm all three. A free Granola plan sees only its last 30 days. |
| `evernote` | now | The docs confirm all three. In beta, and paid plans only: a free account is refused. |
| `monday` | live try first | The docs confirm all three, but until monday pre-approves Tailzu (its MCP integration form) each account's admin must approve it once; nobody else in that account can connect before that. |
| `clickup` | live try first | The docs give the URL and registration, not the transport; ClickUp's blog mentions an allowlist of vetted clients. No refresh token: "Sign in again" whenever one runs out. |
| `airtable`, `calendly` | live try first | The docs give the URL and registration, not the transport. |
| `calcom`, `fireflies`, `make`, `composio` | live try first | The docs don't say how a client registers; the live metadata offers registration. Make may hand back a client secret, which would be stored unencrypted with the client id. |
| `otter`, `pipedream` | live try first | Same, and the docs don't name the transport either. |
| `atlassian`, `trello` | live try first, likely refused | Atlassian's sign-in offers registration, but only from an allowed domain. Until Atlassian adds `api.x0bot.com` to its own list, each org's admin must add it (Atlassian Administration, Connectors, Atlassian MCP server); a person with no admin cannot connect. |

A try that passes means the id can go in. One that fails leaves it out; the
entry's `notes` say what to look at.

### Google Calendar, Google Docs and the email hand-off

These three are built into the server (`src/connectors/google/`), not MCP
servers, so there is nothing to try against a vendor's MCP endpoint: Google
Calendar and Google Docs call Google's REST APIs directly. They sit in the same
Connected apps list and use the same asks, approvals and audit.

**What the owner has already done** (same Google Cloud project as the Google
sign-in): the Calendar, Drive and Docs APIs are enabled, the web OAuth client
lists `https://api.tailzu.space/v1/connectors/callback` as an authorized redirect
URI (it must be exactly `CONNECTOR_REDIRECT_URL`, now
`https://api.x0bot.com/v1/connectors/callback`: add that one too, docs/domain-x0bot.md), and the consent screen lists
the scopes `calendar.events`, `calendar.readonly` and `drive.file`. Calendar
now asks for `calendar.events` only, so take `calendar.readonly` off Data
Access before Google's review (`docs/google-verification.md` also recommends
`calendar.events.owned` in place of `calendar.events`). Sign-in is untouched
and never asks for them: they are asked only when someone taps **Connect** on
Google Calendar (calendar.events) or Google Docs (drive.file). Gmail comes
later.

1. **The two keys**, in `tulmi/.env`: the id and secret of a web OAuth client
   in that same project. Make one of its own: APIs & Services, Credentials,
   Create credentials, OAuth client ID, Web application, named "Tailzu
   Connected apps", with `https://api.x0bot.com/v1/connectors/callback` as
   its authorized redirect URI. Google shows the secret once, at creation:
   copy it (or download the JSON) then. Do not reset or delete the sign-in
   client's secret: Supabase's Google provider (Authentication, Sign In /
   Providers, Google) holds it, and the desktop, the website and Android's
   fallback sign in through it. The consent screen, its scopes and Google's
   review belong to the project, so they cover the new client too.

   ```
   GOOGLE_CONNECT_CLIENT_ID=...apps.googleusercontent.com
   GOOGLE_CONNECT_CLIENT_SECRET=...
   ```

   Without both, the apps list but Connect answers "not set up" (503), and the
   server warns at start-up.
2. **Switch the apps on**: add them to `CONNECTORS_ENABLED_IDS`, e.g.
   `CONNECTORS_ENABLED_IDS=notion,linear,google-calendar,google-docs`, with
   `CONNECTORS=true` and the key/migration steps above. Then
   `docker compose up -d --build`. They are off until named here. Each can be
   switched on alone.
3. **The email hand-off needs nothing.** `email-handoff` is there whenever
   `CONNECTORS=true`, is not listed as an app, asks for no permission and sends
   nothing: it only has the desktop open Gmail's compose window with the email
   written, and the person presses Send. Ship the desktop build that handles the
   `open` event first: an older desktop speaks "I've written it in Gmail" and
   opens nothing. The other hand-offs are below.

**While Google reviews the Calendar scope.** `calendar.events` is a
*sensitive* scope (`drive.file` is not). The consent
screen is already **In production** with verified branding, because Google
sign-in uses it. Until Google approves the sensitive scopes:

- **Never switch the consent screen back to Testing.** Testing lets only
  listed test users through, so it would stop Google sign-in for everyone
  else.
- Connect works for anyone, but Google first shows its unverified-app screen
  ("Google hasn't verified this app"): the person taps **Advanced**, then
  **Go to Tailzu (unsafe)**, then sees the normal consent page.
- The unverified sensitive scopes are capped at **100 users** until Google
  approves them.
- Sign-in is unaffected: it asks only Google's basic sign-in scopes, never
  these.
- The privacy policy linked on the consent screen must say what is read and
  that Google data is not used to train models or shown to anyone else
  (Google API Services User Data Policy, Limited Use). It does, in Section 11
  ("Google apps you connect") of `tulmi/src/routes/site/policies/privacy.ts`,
  served at x0bot.com/privacy.

**What to show in Google's review video** (one take, screen recording, English
narration; show the browser address bar on Google's consent page so the
client id is readable):

1. Open Tailzu, Connected apps, tap **Connect** on Google Calendar.
2. Google's consent page: the app name, the one Calendar permission listed,
   **Continue**; the "You're connected" page; back in Tailzu the row shows
   Connected. Say why the scope is needed (calendar.events: read the schedule
   and find a free time, and add, move and delete events the person asks
   for).
3. Ask aloud "what's on my calendar today": it answers from the real calendar.
4. Ask "put a call with <a test email> tomorrow at 4": the confirm card shows the
   exact invite and that Google will email the guest. Tap **Approve**; open
   Google Calendar to show the event, and the invite email in the guest's inbox.
   (Show **Not now** on a second request: nothing is created.)
5. Do the same for Google Docs ("save my last meeting note as a doc"): the card,
   Approve, the new Doc opened from the link; say it can only ever touch Docs
   Tailzu made (drive.file).
6. Back in Tailzu, **Disconnect** each app; show the row go to Not connected,
   and in the Google account's "Third-party apps with account access" page that
   Tailzu is gone (the grant is revoked only when the last Google app is
   disconnected; until then it still covers every app they connected). The
   other Google apps are below.

### Google Tasks, Sheets, Forms and Classroom, and YouTube's search

Tasks, Sheets, Forms and Classroom are built the same way as Calendar and
Docs (`src/connectors/google/`): the same
web OAuth client and keys, the same **Connect** flow, the same asks,
approvals and audit. Each one is off until its id is in
`CONNECTORS_ENABLED_IDS`, and each asks for its own scopes only when someone
taps **Connect** on it. The scopes come from each method's own "Authorization
scopes" list in Google's API reference (read 2026-10-22), the smallest that
does the job.

1. **Turn on the APIs** in the same Google Cloud project (APIs & Services,
   Library): **Google Tasks API**, **Google Sheets API**, **Google Forms API**,
   **Google Classroom API**, and **YouTube Data API v3** for YouTube's search
   (step 5). The Drive API is already on for Docs; Sheets and Forms use it
   too, to find their own files by name.
2. **Add the scopes to the consent screen** (Google Auth Platform, Data
   Access):

   | app | id | scopes asked at Connect | Google's class |
   | --- | --- | --- | --- |
   | Google Tasks | `google-tasks` | `.../auth/tasks` | sensitive |
   | Google Sheets | `google-sheets` | `.../auth/drive.file` (already there for Docs) | non-sensitive |
   | Google Forms | `google-forms` | `.../auth/drive.file` (already there) | non-sensitive |
   | Google Classroom | `google-classroom` | `.../auth/classroom.courses.readonly`, `.../auth/classroom.coursework.me.readonly`, `.../auth/classroom.announcements.readonly` | sensitive |

   `drive.file` is documented as non-sensitive (Sheets scopes page, Drive
   scope guide). Google's API pages print no class for the Tasks and Classroom
   scopes; Google counts scopes like these as sensitive, and the
   console marks each one when it is added: check "Your sensitive scopes"
   there. None of them is restricted.
   - **Sheets** needs only `drive.file`: spreadsheets.create,
     spreadsheets.values.append and .get all accept it. Tailzu can reach only
     the sheets it made.
   - **Forms** needs only `drive.file` too: forms.create, batchUpdate,
     setPublishSettings, get and responses.list all accept it, so neither
     `forms.body` nor `forms.responses.readonly` (both sensitive) is asked.
     Tailzu sees only the forms it made, and their answers.
   - **Classroom** is read only: one read-only scope per call it makes
     (courses.list, courseWork.list with the person's own
     studentSubmissions.list, announcements.list).
3. **Switch them on**: add the ids to `CONNECTORS_ENABLED_IDS`, any of them
   alone, e.g.
   `CONNECTORS_ENABLED_IDS=notion,linear,google-calendar,google-docs,google-tasks,google-sheets,google-forms,google-classroom`,
   then `docker compose up -d --build`. `google-youtube` is gone (2026-10-22):
   an old one left in the list is ignored.
4. **Google's review.** The sensitive ones (Tasks, Classroom) live
   under the same rules as Calendar's until Google approves them: the consent
   screen stays In production (never Testing), Connect shows Google's
   unverified-app screen (**Advanced**, **Go to Tailzu (unsafe)**), and the
   sensitive scopes are capped at 100 users. Sign-in is unaffected. Add them to the
   same verification request and the same video: for each, **Connect**, the
   consent page with its scopes (say why each is needed), one read, and for
   Tasks one write through the confirm card and **Approve** ("remind me
   tomorrow to call the bank" then the task in Google Tasks), then
   **Disconnect**. Sheets and Forms ask nothing new. The full script is in
   `docs/google-verification.md`.
5. **YouTube's search** (`youtube`, `src/connectors/google/youtube.ts`) is
   always on with `CONNECTORS=true` and is not a connected app: no sign-in,
   no Google scope, nothing in `CONNECTORS_ENABLED_IDS`, and nothing for
   Google's review. It sends Google only the words to search for, with
   Tailzu's own key: set `YOUTUBE_API_KEY` in `tulmi/.env` to an API key from
   the same project (APIs & Services, Credentials, Create credentials, API
   key), restricted to YouTube Data API v3 and to this server's IP. A search
   costs 100 of the project's 10,000 units a day, so about **100 searches a
   day for everyone** (it resets at midnight Pacific). Without the key, or
   once they are spent, a search opens YouTube's own search on the device
   instead. Ask Google for more (YouTube API quota extension form, which
   comes with a compliance audit) before telling many people. "Play X" never
   uses it: that is the play hand-off below.

| id | tools |
| --- | --- |
| `google-tasks` | `list_tasks(list?, due?)` read; `add_task(title, due?, notes?, list?)` write; `complete_task(task, list?)` write; `delete_task(task, list?)` destructive |
| `google-sheets` | `create_sheet(title, rows?)` write; `append_rows(sheet, rows)` write; `read_sheet(sheet)` read |
| `google-forms` | `create_form(title, questions[], description?)` write; `list_responses(form)` read |
| `google-classroom` | `my_classes()`, `whats_due(days?, class?)`, `announcements(class?)`, all read |

- **Days in the person's zone.** Tasks, Classroom and Forms say days and
  times in the zone the person names, else the zone set on their Google
  calendar when Google Calendar is switched on and connected (read once an
  hour with Calendar's own connection), else India's.
- **Google Tasks keeps the day, never the time** (the API cannot store one):
  "remind me tomorrow at 9" is a task due tomorrow with "At 09:00" in its
  notes, and Ask says so. Google Tasks will not ring at 9.
- **Sheets and Forms by name.** "my expenses sheet" is matched among the
  sheets Tailzu made (the 50 changed last); a link to anyone else's is "not
  one I made". Rows go in as typed values, never as formulas.
- **Forms** are made unpublished, get their questions, then are opened for
  answers (Google makes API forms unpublished by default since 2026-06-30).
  A choice question is single-choice, a text one short-answer. Nothing is
  sent to anyone: Ask gives the link to share.
- **Classroom** reports what is due only in classes the person is a student
  in. A school's Google Workspace admin can block third-party apps from
  Classroom data; then that school's accounts cannot connect. Personal Google
  accounts work.
- **Disconnect** forgets the token, and the one Google grant is revoked at
  Google only when no Google app of theirs still holds a token, counting
  apps switched off on the server since they connected them. Until then the
  grant still covers the app just disconnected. A `google-youtube`
  connection from before 2026-10-22 does not count, and is not listed, so
  its owner cannot disconnect it: its token stays stored and unused until it
  is deleted by hand or with the account (see the known gaps in
  `docs/google-verification.md`).

### The hand-offs: WhatsApp, calls, UPI, Maps and the rest

Built into the server (`src/connectors/handoffs/`), always on with
`CONNECTORS=true`, never listed as apps. **They need no keys, no sign-in and
no migration**, and nothing in `CONNECTORS_ENABLED_IDS`. Each one only writes a
link and has the person's own device open it with everything filled in; the
person presses Send, Call, Pay, Post or Book in the other app. Tailzu never
sends, calls or pays. They run only on a command ("tell Mom I'm on my way on
WhatsApp", not "how do I message Mom?") and never ask for an approval, since
nothing happens until the person finishes it there. Each one says one line as
it opens ("Rahul's chat is open with your message. Just hit Send.", in
Hinglish for a Hinglish profile).

| id | tools | link |
| --- | --- | --- |
| `whatsapp` | `send_message(text, phone?, name?)` | `https://wa.me/<digits>?text=` or, with no number, `https://wa.me/?text=` (WhatsApp's own chat picker). 10 digits are taken as +91. |
| `telegram` | `send_message(text, username?, name?)` | `https://t.me/<username>?text=` or `https://t.me/share/url?url=<message>` |
| `phone` | `call(number)`, `text(body, number?)` | `tel:`, `sms:<number>?body=` **phone only** |
| `upi` | `pay(vpa, amount, name?, note?)` | `upi://pay?pa=&pn=&am=&cu=INR&tn=` **phone only** |
| `maps` | `directions(destination, mode?)`, `search(query)` | `https://www.google.com/maps/dir/?api=1&destination=`, `https://www.google.com/maps/search/?api=1&query=` |
| `uber` | `ride(destination)` | `https://m.uber.com/ul/?action=setPickup&pickup=my_location&dropoff[formatted_address]=` |
| `shopping` | `amazon_search(query)`, `flipkart_search(query)` | `https://www.amazon.in/s?k=`, `https://www.flipkart.com/search?q=` |
| `play` | `youtube(query)`, `youtube_music(query)`, `spotify(query)` | `https://www.youtube.com/results?search_query=`, `https://music.youtube.com/search?q=`, `https://open.spotify.com/search/` |
| `threads` | `post(text)` | `https://www.threads.com/intent/post?text=` (500 characters at most) |
| `booking` | `hotels(city, checkin?, checkout?, guests?)` | `https://www.booking.com/searchresults.html?ss=&checkin=&checkout=&group_adults=&no_rooms=1` |

Every argument is percent-encoded and cut to a length the app takes, and every
link is checked against one list (`handoffs/links.ts`) before it leaves the
server: anything else is never sent. A link is at most 8000 characters (what
the desktop opens), a Google Maps one 2048 (Google's limit); a message, post or
email too long for its link once encoded (a long one in Hindi, whose letters
are nine characters each) is refused with "Ask me for a shorter one."

- **Phone only.** `tel:`, `sms:` and `upi:` links go only to a phone. Asked for
  on the desktop, Ask says "That one's for your phone. Ask me there." and opens
  nothing.
- **Never from another app's words.** Once a step has read another app
  (Classroom, YouTube, Notion), a hand-off that names a number, a Telegram
  username or a UPI ID opens only when the person said it themselves; one that
  appears only in what the app returned is refused ("I only fill in a number,
  username or UPI ID you give me... Who should it go to?"). Email recipients
  are not held to this.
- **UPI.** The person must give the payee's UPI ID (name@bank); with none, Ask
  asks for it. Some UPI apps decline a prefilled payment to a personal UPI ID
  (one that is not a merchant's), so a person-to-person payment may have to be
  finished by hand in the app. The PIN is always the person's, typed in their
  own UPI app; Tailzu fills in at most ₹1,00,000 and pays nothing.
- **What the vendors document** (read 2026-10-22): WhatsApp click to chat,
  Telegram's t.me links, Google Maps URLs, Threads Web Intents, `tel:`
  (RFC 3966), `sms:` (RFC 5724) and NPCI's UPI linking specification. **Not
  documented**, only each site's own search address: Amazon, Flipkart,
  YouTube, YouTube Music, Spotify and Booking.com. **Uber**: its page now
  documents `uber://?action=setPickup...` and `https://m.uber.com/looking?drop[0]=`
  with coordinates; the `m.uber.com/ul/` link with only an address is the older
  form. Try each hand-off once on a real Android phone and a real iPhone before
  telling anyone about it.
- **The desktop** opens only the Gmail and mailto: links today (agent.js
  `safeOpenUrl`): until a desktop build accepts the links above it says the
  line and logs "open skipped". Ship that build with or before this.
- **The phone** opens links through `openUrl`, which today allows https:,
  mailto:, tel: and sms: but not `upi:` (`app/src/security.ts`, `OPENABLE`):
  until a phone build adds it, a UPI hand-off says its line and then "Couldn't
  open link".

### Ask on the phone

`POST /v1/assistant/ask` `{ text, lang?, platform? }` answers
`{ say, open?: { url, label, fallback? }, taskId?, receipt }`: the same planner and
connected apps as the desktop's Ask, as a command, with no screen. The phone's
**Ask me** screen (`assistant_ask`, from Settings and from Connected apps) is
sent by the server like the rest: a field, the mic, **Do it**, and three
examples to tap. It shows `say`, opens `open.url`, and goes to the confirm
sheet when there is a `taskId`. It is there only while `CONNECTORS=true`
(otherwise the route answers 404 and the screen says Ask can't reach the
apps). It is held to Ask's rate limit (`AGENT_RATE_LIMIT_MAX` /
`AGENT_RATE_LIMIT_WINDOW_MS`) and the free plan's allowance, and metered like
an Ask step. A question back (the planner's, or a tool's, say for a UPI ID) is
kept for five minutes in the run ledger (below), so the person's next ask is read
as its answer, up to three questions in a row; with the ledger on, after a
restart too (off, the default, a restart forgets it, as before). The phone
opens an answer's link only if it is on the hand-off list (`openUrl` with
`handoff: true`, `isHandoffUrl` in `app/src/security.ts`); an older build
holds it to its general `openUrl` check.

### The run ledger and receipts

Every Ask run, on the desktop (`/v1/agent`) and the phone
(`/v1/assistant/ask`), is written down in `src/runs/`: how it ended and why,
how many steps, how long, what it changed, and one row per planner call with
its tokens and what OpenRouter charged (read from the answer; the request is
unchanged). Each run the server ends gets a receipt: on the desktop a
`receipt` event just before the terminal event (desktop 0.4.4 skips events it
does not know), on the phone the answer's `receipt` (the store build keeps the
whole answer and reads only `say`, `open` and `taskId`).

1. **Migration.** Paste `tulmi/supabase/migrations/0019_agent_runs.sql` into
   the Supabase SQL editor (or re-run `full_schema.sql`), after 0018, and
   BEFORE turning the ledger on. It creates `agent_runs`, `agent_calls` and
   the `agent_run_report` view (how a run that stopped on a card really ended,
   read from its task), the indexes the run sweep reads, and an index for the
   stuck-task sweep. Written with the service key only; nothing on a device
   reads them. Without the tables the server logs each failed write and
   carries on, but a phone's question back is then not kept, and its answer
   is read as a new ask.
2. **`AGENT_RUN_LEDGER` is off by default**, and off it keeps all of it in the
   server's memory (as follow-ups were kept before): Activity on the You tab
   then shows what this server saw since it started, and a restart forgets it.
   Receipts are sent either way. Turn it on (`AGENT_RUN_LEDGER=true`) only
   when both of these hold: 0019 is applied, and the privacy policy people are
   shown says what the ledger keeps. This change brings those lines in
   `src/routes/site/policies/privacy.ts` (sections 1.2, 3, 4, 10.4, 11.4 and 11.5,
   effective October 24, 2026); `/privacy` serves the published site's page
   first, so that page must carry them too. Read them before turning it on.
3. What it keeps of people's words, and for how long (a sweep inside the server
   runs every minute). From the phone only: the run's title, their first
   words cut to 80 characters, 30 days (Activity shows it); the words to try
   again with, for an ask that failed having changed nothing, a day; a
   question back with the request before it, five minutes. A question asked
   after an app's answer was read (it may carry what the app said) is written
   without its words, which the server holds in memory for the five minutes.
   A desktop run keeps none of the person's words, only how it went. A desktop
   run with no step for 10 minutes is closed as stopped on the computer.

### The Code bot: connect GitHub (`CODE_GITHUB`)

Off by default: while `CODE_GITHUB` is false every `/v1/code/*` route answers
`404 {"code":"code_off"}`. On, a person connects GitHub through a GitHub App
Tailzu owns, picks a repo as a project, and Tailzu works on `tailzu/<task>-<4 hex>`
branches made from its default branch, keeps them current, opens draft pull
requests and, after a person approves exactly that commit, squash-merges them.
It never writes to a default branch or to any branch outside `tailzu/`, with
two named exceptions: the first README of a repo that has no commits, and that
approved merge.

1. **Migration.** Paste `tulmi/supabase/migrations/0020_code_github.sql` into the
   Supabase SQL editor (or re-run `full_schema.sql`), after 0019: it creates
   `code_installations`, `code_projects` and `code_branches`. Without
   `SUPABASE_SERVICE_KEY` they live in memory and are lost on restart. 0020
   can be run again at any time (it adds `code_branches.state` and
   `last_review_at` to a table made without them).
2. **The App.** Make it as `docs/github-app.md` says (by hand, or from the
   manifest there): Contents and Pull requests read/write, Metadata read,
   Workflows read/write and Actions read (for GitHub's free computers, step 7),
   events Pull request and Pull request review, installable by any
   account, OAuth during installation on, callback
   `https://api.x0bot.com/v1/code/github/callback`, webhook
   `https://api.x0bot.com/v1/code/github/webhook`.
3. **The keys.** In `tulmi/.env`: `GITHUB_APP_SLUG`, `GITHUB_APP_CLIENT_ID`,
   `GITHUB_APP_CLIENT_SECRET`, `GITHUB_APP_PRIVATE_KEY` (the `.pem`, raw or
   `base64 -w0`), `GITHUB_APP_WEBHOOK_SECRET` and `GITHUB_APP_ID`, then
   `CODE_GITHUB=true`. `CONNECTOR_TOKEN_KEY` (above) must be set too: it signs
   the install link. With the App half set up the routes answer
   `503 not_configured`, and the server says which setting is missing on start.
4. **Check.** `GET /v1/code/github` with a signed-in token answers
   `{"configured":true,"connected":false,...}`. Install the App on your own
   account: the page says "GitHub connected", and the App's Advanced tab shows
   its webhook deliveries answered.
5. **Before real users.** Run `0022_code_policy.sql` (the bot's standing
   permissions). The bot is not fenced to `tailzu/` branches: it commits to its
   own branches freely and asks the person before anything else (committing to
   another branch, merging, closing, deleting, workflow files), with Face ID
   for a force-push, deleting the default branch, or a commit that looks like it
   holds a secret (`docs/github-app.md`, section 5). Turn on branch protection
   or a ruleset for default branches as the second lock (the App's permission
   alone could write anywhere, and the bot respects what GitHub refuses). Make a
   GitHub account for the bot and set `CODE_BOT_NAME` and `CODE_BOT_EMAIL` (its
   noreply address) so its picture shows on commits. Add the Code bot to the
   privacy policy: it keeps the account names of linked installs, the person's
   GitHub id and login, the repos picked, 200 characters of each task, and the
   standing permissions they gave. A person may use a repo only where
   they have write access on GitHub (or it is on their own account), checked
   against GitHub as described in `docs/github-app.md`.
6. **Sign in with GitHub (optional, off by default).** A second way to connect
   with no App install, through a classic GitHub OAuth App; it reaches all of a
   person's repos, so Tailzu limits it itself (only repos added as projects,
   push access re-checked before every write, the token encrypted and revoked on
   disconnect, account delete and after 30 days unused). Run
   `0021_code_oauth.sql`, make the OAuth App (callback
   `https://api.x0bot.com/v1/code/github/signin/callback`, no device flow),
   and set `GITHUB_OAUTH_CLIENT_ID`, `GITHUB_OAUTH_CLIENT_SECRET` and
   `CODE_GITHUB_OAUTH=true` (also the kill switch: `false` and a restart and no
   stored token is used). To end every token at once:
   `docker compose exec backend node dist/tulmi/scripts/revoke-github-oauth.js`.
   Details in `docs/github-app.md`, section 7.
7. **Jobs and the environment router (optional until the agent's brain is
   built).** Run `0023_code_jobs.sql` (jobs, their steps, each person's paid-compute
   rule, and what they used each month). Nothing else to switch on: with
   `CODE_GITHUB` on, `POST /v1/code/jobs`, the desktop runner routes
   (`/v1/code/runner/*`) and `GET`/`PUT /v1/code/settings/compute` answer, and a
   ticker (every 15 seconds) takes back leases that ran out. Which of a person's
   PCs are online is kept in the server's memory, so run one backend. Optional:
   `CODE_GITHUB_FREE_MINUTES` (GitHub's monthly free Actions minutes, 2000 on a
   free plan, with a tenth kept back). **GitHub's free computers** are a real
   place (`docs/github-app.md`, section 9): run `0024_code_github_actions.sql`
   (one column: whether a person's free minutes were found used up this month),
   give the App **Workflows: Read and write** and **Actions: Read-only** and have
   each person accept that on GitHub (a sign-in connection needs the `workflow`
   scope instead: `POST /v1/code/github/signin {"workflow": true}`), and make
   sure GitHub can reach `PUBLIC_ORIGIN` (the script reports to
   `/v1/code/runner/gh-result`). Optional: `CODE_RUNNER_OIDC_AUDIENCE` (default
   `tailzu`). Without the permissions that place is simply not offered, and the
   router goes on. Paid compute has no provider yet: with no PC online and no
   GitHub, a job waits and tells them. Add to the privacy policy: the
   first 500 characters of each job's task, the commands it ran (a step on GitHub
   writes them to a temporary branch of the person's own repo), the last 8 KB each
   step printed (none of it if it looks like it holds a secret), and each month's
   GitHub minutes and paise used, and whether GitHub's minutes were found used up.
   How it works: `docs/code-router.md`.

### The Code bot's jobs on Cloudflare (optional, `CODE_JOBS_MODE`)

The agent loop and the project brain's builds can run on Cloudflare Workflows
(`jobs/`) while this server stays here. Off by default: `CODE_JOBS_MODE=local`
is how it has always been, and nothing below is needed for it. Full story,
limits and costs: `docs/cloudflare-jobs.md`.

1. **Deploy the Worker** (a Cloudflare account on Workers Paid):
   `cd jobs && npm ci && npx wrangler login`, fill in the blank `vars` in
   `jobs/wrangler.jsonc` (`GITHUB_APP_SLUG`, `GITHUB_APP_CLIENT_ID`,
   `GITHUB_APP_ID`, `CLOUDFLARE_ACCOUNT_ID`, `PUBLIC_ORIGIN` = this server's
   address, and `CODE_JOBS_URL` = the Worker's own address, for the live
   session), `npx wrangler deploy`, then one `npx wrangler secret put NAME` each
   for `CODE_JOBS_SECRET`, `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`,
   `OPENROUTER_API_KEY`, `GITHUB_APP_CLIENT_SECRET`, `GITHUB_APP_PRIVATE_KEY`,
   `CONNECTOR_TOKEN_KEY` (the same values as in `tulmi/.env`) and
   `CLOUDFLARE_API_TOKEN` (a token with "Browser Rendering - Edit").
   `curl https://tailzu-jobs.<you>.workers.dev/v1/health` answers `{"ok":true}`.
2. **Switch this server over.** In `tulmi/.env`: `CODE_JOBS_MODE=cloudflare`,
   `CODE_JOBS_URL=https://tailzu-jobs.<you>.workers.dev` and `CODE_JOBS_SECRET`
   (`openssl rand -hex 32`, the same value as the Worker's). Then
   `docker compose up -d --build`. This server then starts no agent loop and no
   ticker; it signs a call to the Worker when a job is made or answered and when
   a brain build is wanted, and takes the Worker's signed call back at
   `/v1/internal/code/notify` to send the push (the push keys stay here).
   The Worker must be able to reach `PUBLIC_ORIGIN`, and this server the Worker.
3. **Back out:** `CODE_JOBS_MODE=local` and a restart. Jobs already on the
   Worker carry on from their checkpoint here once the Worker's claim runs out.

**The live session** (on by default with `cloudflare`; `CODE_LIVE_SESSION=false`
to switch it off): a job's code is copied to a Durable Object so the bot reads and
searches it at once, and commands run in a runner kept open for the job, on the
person's own computer when its app is connected to the Worker, else on a GitHub
Actions run. Run `supabase/migrations/0031_code_runner_minutes.sql` first (it
counts the month's Actions minutes). The desktop app's half is
`docs/desktop-runner-session.md`; the rules, costs and what needs a live deploy are
in `docs/cloudflare-jobs.md` section 10.

### Media and files (`MEDIA_INGEST`)

A person attaches a PDF, a Word, Excel or PowerPoint file, a spreadsheet, a picture, a recording, a video or a zip, and asks about it; Tailzu reads
it once and answers from the few pieces that matter. Off by default: with `MEDIA_INGEST` false the app is told "coming soon" for those files and
every `/v1/files` route answers `404 media_off`. Full story, limits and what is not proven yet: `docs/media.md`. Do the steps in this order; each
one is useful without the next (a PDF with text, a CSV, a zip, a picture and a recording all work with just steps 1, 2 and 5).

1. **Migration.** Paste `tulmi/supabase/migrations/0036_media.sql` into the Supabase SQL editor (or re-run `full_schema.sql`). It makes `media_items`
   and `media_chunks` (with the full-text index and the `media_search` function) and their owner-only RLS, and can be run again. There is another file
   numbered 0035 (`0035_code_brain_refs.sql`); they do not depend on each other, in either order. Without `SUPABASE_SERVICE_KEY` the rows live in
   memory and are lost on restart.
2. **The bucket (Cloudflare R2).** Cloudflare dashboard, R2: create a bucket (private: no public access, no custom domain), then "Manage API tokens"
   and a token with **Object Read & Write** on that bucket only. Put these in `tulmi/.env`: `R2_ACCOUNT_ID` (R2's overview page), `R2_ACCESS_KEY_ID`,
   `R2_SECRET_ACCESS_KEY` (shown once; **a secret, `.env` only**) and `R2_BUCKET`. The server signs its own requests (no SDK) at
   `https://<account>.r2.cloudflarestorage.com/<bucket>/u/<user>/<sha256>` and sweeps expired files itself every hour, so no R2 lifecycle rule is
   needed. Without all four, files are read and their text kept, but not their bytes (so "add this logo to the project" needs the bucket). The bucket is used only together with Supabase (step 1): with no `SUPABASE_SERVICE_KEY` the index is in memory, and the server keeps no bytes rather than leave them in the bucket with nothing to find them.
3. **The worker** (office files, scanned PDFs, video, shrinking pictures). It is its own container, `media-worker/`, started only with the `media`
   profile:

   ```bash
   openssl rand -hex 32                         # the secret: 64 hex characters, no "$"
   # In a file called .env beside docker-compose.yml (compose reads it for itself):  MEDIA_WORKER_SECRET=<the secret>
   # In tulmi/.env, the same value and the address:  MEDIA_WORKER_SECRET=<the secret>   MEDIA_WORKER_URL=http://media-worker:8000
   docker compose --profile media up -d --build
   docker compose --profile media ps            # media-worker: healthy (the first start takes a minute: it loads its libraries)
   ```

   The first build downloads about 4 GB (Python packages, the CPU build of PyTorch, Docling's models) and the image is about 4 to 5 GB, so check the
   disk first. It wants **about 6 GB of memory** for a scanned PDF (`MEDIA_WORKER_MEMORY=6g` by default; on a smaller VPS set it lower and
   `MEDIA_WORKER_CONCURRENCY=1`, and expect scanned PDFs to be refused when they do not fit; everything else needs far less) and **2 CPUs**. It is
   on a Docker network with no route to the internet (only the backend can reach it), runs as a user that is not root, with a read-only filesystem,
   and runs every file in a child process with a clock and a memory limit. The build stops if any package in it is AGPL or GPL.
   `curl` it from the backend: `docker compose exec backend wget -qO- http://media-worker:8000/healthz` answers `{"ok":true,...}`.
4. **The proxy.** `POST /v1/files` carries up to 50 MB. Caddy needs nothing. **nginx** refuses over 1 MB unless told: inside the `location /` block
   of the server above add `client_max_body_size 55m;` (and keep `proxy_read_timeout 300s;`: a video takes a while). Cloudflare's proxy in front of the
   server allows 100 MB on the free plan.
5. **Switch it on.** In `tulmi/.env`: `MEDIA_INGEST=true`, then `docker compose up -d --build`. Recordings and the sound of a video need `DEEPGRAM_API_KEY`
   (already used for dictation); pictures need the vision model the front door already uses (`FRONT_DOOR=true`).
6. **Check.** With a signed-in token: `curl -H "Authorization: Bearer $TOKEN" -F file=@handbook.pdf https://api.x0bot.com/v1/files` answers
   `201 {"file":{...},"attachment":{...}}`, and the same file again `200` with `"cached":true` and nothing read. Then `POST /v1/ask` with the
   `attachment` in `attachments` (without its bytes) and a question. A password-protected file, a zip bomb and a kind we do not read each answer with a
   sentence. Delete it with `DELETE /v1/files/<id>`, and see the object go from the bucket.
7. **Add to the privacy policy.** Files a person attaches are kept for 30 days unless they keep them: the file itself in a private bucket at
   Cloudflare, what was read from it (text, in pieces) in the database. A picture's location and camera details are removed before it is kept.
   Recordings and the sound of videos are sent to Deepgram, pictures and some video frames to the vision model, and a question about a file sends the few
   pieces of it that matter to the reply model. Deleting the account deletes the files and their bytes.
8. **Back out:** `MEDIA_INGEST=false` and a restart. The app goes back to "coming soon". Nothing is swept while it is off, so files already kept stay
   (rows and bytes) until it is turned on again or you empty the bucket and run `delete from media_items;`.

### The cinema bot's 3D (`CINEMA`)

A scene is built as data, written out as a Blender script and rendered wherever there is a Blender to run it (docs/cinema.md).
**Off, and wired to nothing yet**: no route reaches it and no bot calls it, so setting this up now only means the machine is
ready when it is connected.

Blender has no window in `--background`: no screen, no X, no desktop session. On the VPS it is a binary like any other.

```bash
apt-get install -y blender fonts-dejavu-core   # the fonts are for `text` objects, which are boxes without them
blender --version                              # what the backend asks before it sends anything here
# In tulmi/.env:  CINEMA=true  CINEMA_BLENDER=blender  CINEMA_WORK=/var/lib/tulmi/cinema  CINEMA_CAP_PAISE=400
```

What to expect of a box with no graphics card: Eevee cannot run (the script notices and falls to Cycles by itself), a
480x360 preview takes seconds, and a 1600x1200 frame at 128 samples takes minutes on a few cores. Animation on CPU is
rarely worth it: four seconds at 24fps is 96 of those frames. Renders run **one at a time** so they do not take the app
down with them, and each gets a folder of its own under `CINEMA_WORK` that is removed when it ends.

Give it room: a scene with subdivision wants a gigabyte or two, and `CINEMA_WORK` holds a .blend and its frames until the
render ends. For anything heavier than previews, point the same setup at a machine with a card.

**A person's own models and images (migration `0136_cinema_assets.sql`, docs/cinema-3d.md 4f).** Run `tulmi/supabase/migrations/0136_cinema_assets.sql`
in the Supabase SQL editor, after 0135 (it can be run again; row-level security is on with no policy, the server reaches it with the service key only).
Without it the server keeps the library in memory and a restart forgets the rows while the files stay in R2. The files need the bucket (R2) like a
creation's do. Optional settings in `tulmi/.env`: `CINEMA_LIB_MODEL_MB` (50), `CINEMA_LIB_IMAGE_MB` (20), `CINEMA_LIB_MAX` (200 things a person); a model
is also bounded by the upload plugin's 50 MB (`http/plugins.ts`). Taking a model in is one Blender run on the same queue as renders, with an
environment of nothing but `PATH`, `HOME`, `TMPDIR`, `LANG` and the `CINEMA_*` paths (no keys reach Blender), scripts in files switched off.
Nothing else to install: Blender's own glTF, OBJ, STL, PLY and FBX importers are used, and the GLB it re-exports with is the exporter the model-to-take-away already needs (`python3-numpy`, docs/cinema-3d.md 4a).

**How a picture was understood (migration `0137_cinema_picture_treatment.sql`, docs/cinema.md §7).** Run `tulmi/supabase/migrations/0137_cinema_picture_treatment.sql`
in the Supabase SQL editor, after 0136 (it adds one nullable `treatment jsonb` column to `cinema_pictures`; it can be run again). Without it a picture is
still made and kept, only without how it was read. `CINEMA_TREATMENT` (off | auto | deep, default auto) decides how much a picture is thought about first.

**The book (migration `0138_book.sql`, docs/book.md).** Run `tulmi/supabase/migrations/0138_book.sql` in the Supabase SQL editor (it makes
`book_entries`). `BOOK` is on by default; without the migration the book's reads and writes fail, so set `BOOK=false` until it is run. Off: no book tools,
no quick road in Talk, and its routes answer 404 `book_off`.

### Bots: people's own bots and their API (`BOTS`)

Everything is a bot (the Code bot, Keybot, the Plan bot, the Travel bot), and a person can make their own, each with its own tools, knowledge, memory and an
endpoint for their own apps. Off by default: with `BOTS` false every `/v1/bots` route answers `404 bots_off`, and the front door never picks a bot. Full story,
the safety model, the endpoint and its limits: `docs/bots.md`.

1. **Migration.** Paste `tulmi/supabase/migrations/0038_bots.sql` into the Supabase SQL editor (or re-run `full_schema.sql`). It makes `bots`, `bot_keys`,
   `bot_commands`, `bot_facts` and `bot_threads` with owner-only RLS (and hides a key's hash from a token), and can be run again. Without `SUPABASE_SERVICE_KEY`
   everything is kept in memory and a restart forgets it, **API keys included**.
2. **The pepper.** `openssl rand -hex 32`, and in `tulmi/.env`: `BOT_KEY_PEPPER=<the value>` (**a secret, `.env` only**, no `$`). A bot's API key is stored as
   `sha256(pepper:key)`, so a leaked table is of no use. Without it nobody can make a key (503). Changing it later revokes every key.
3. **Switch it on.** `BOTS=true` in `tulmi/.env`, then `docker compose up -d --build`. What the skills run on is what you already have: connected apps
   (`CONNECTORS`), files (`MEDIA_INGEST`), artifacts (`ARTIFACTS`), the Code bot (`CODE_GITHUB`); a bot whose part is off has no tool for that skill and says so.
   The limits (`BOTS_MAX`, `BOT_REQUEST_PAISE`, `BOT_DAILY_PAISE`, `BOT_KEY_RATE_PER_MIN`, `BOT_KEY_DAILY_PAISE`) are in `docs/bots.md` section 10.
4. **Check.** With a signed-in token: `POST /v1/bots/draft {"sentence":"a bot that plans my workouts"}` answers a draft and saves nothing; `POST /v1/bots/approve`
   with its `definition` saves it; `POST /v1/bots/<slug>/keys` answers the key once; then
   `curl -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" -d '{"message":"hi"}' https://api.x0bot.com/v1/bots/<slug>/ask`.
   The same key at another bot's address is `403`, and after `DELETE /v1/bots/<slug>/keys/<id>` it is `401`.
5. **The proxy.** Nothing to change for the JSON endpoint. A streamed answer (`"stream": true`) needs the proxy not to buffer: Caddy does not; for **nginx**
   add `proxy_buffering off;` to the `location /` block.
6. **Add to the privacy policy.** What a person asks their bot and what it answers goes to the model providers like any message; nothing of it is logged here.
   A bot keeps, for its owner and until they forget it or delete the bot or the account, a few short facts they told it and a short summary of the talk.
   An app calling with a key never reads or writes that memory.
7. **Back out:** `BOTS=false` and a restart. The routes answer 404; the rows and keys stay, and work again when it is turned back on.

### The Oracle: a bot that reads a person's sky (`ORACLE_WORKER_URL`)

A built-in bot that answers questions about a person's life from their birth chart, with Plutto's oracle as its engine, run as a container of its own
(`oracle-worker/`). It needs `BOTS` on (above). Without `ORACLE_WORKER_URL` and `ORACLE_WORKER_SECRET` the Oracle is not among the bots and
`/v1/oracle/*` answers `404 oracle_off`. Full story, the models and the money: `docs/oracle.md`.

1. **Migration.** 0078 runs on deploy with the others (`tulmi/supabase/migrate-pending.sh`; by hand:
   `ssh root@91.108.104.168 "cd ~/tulmi && git pull --ff-only && ./deploy/migrate.sh 0078"`). It makes `oracle_people` (a person's birth details and
   the route their last question took), owner-only, deleted with the account. Without `SUPABASE_SERVICE_KEY` it lives in memory.
2. **Start it, and switch it on.** The worker reads `tulmi/.env`, as the backend does: the keys are the ones it already has (`OPENROUTER_API_KEY`,
   and `OPENAI_API_KEY` for the search by meaning). `deploy/oracle-up.sh` makes `ORACLE_WORKER_SECRET` and sets `ORACLE_WORKER_URL` there when they
   are not, and builds and starts the worker; `ship.sh` then restarts the backend with the two settings. Neither prints a value.

   ```bash
   ssh root@91.108.104.168 'cd ~/tulmi && ./deploy/oracle-up.sh && ./deploy/ship.sh'
   ssh root@91.108.104.168 'cd ~/tulmi && docker compose --profile oracle ps'     # oracle-worker: healthy
   ```

   Once it is set up, **`./deploy/ship.sh` rebuilds and restarts the worker with the backend** and checks that it answers with its model keys (a
   FAIL line in its verdict when not), so a change under `oracle-worker/`, or a key changed in `tulmi/.env`, reaches it at the next deploy.

   It wants about 1 GB of memory (`ORACLE_WORKER_MEMORY`) and one CPU (`ORACLE_WORKER_CPUS`), and answers 8 questions at
   once (`ORACLE_WORKER_CONCURRENCY`; one more waits 20 seconds, then is told it is busy). It has no port on the host, runs read-only as a user that
   is not root, and keeps nothing: its scratch is in `/tmp`, gone with the container.
   **Place suggestions (recommended).** The birthplace card suggests towns and cities as the person types. For Google's suggestions, put
   `GOOGLE_PLACES_API_KEY=<the key>` in `tulmi/.env` by hand (**a secret**; the key Plutto uses works: it needs the Places API enabled in its Google
   Cloud project), then `./deploy/ship.sh`. Without it the card uses the server's own geocoder (the cities table, then `PLACES_GEOCODER`).
3. **Check.** `docker compose exec backend wget -qO- http://oracle-worker:8000/healthz` answers `{"ok":true,"models":true,"meaning":true}`
   (`"models":false`: there is no `OPENROUTER_API_KEY` in `tulmi/.env`, or the worker was not restarted since it was added; `"meaning":false`: the same for
   `OPENAI_API_KEY`, and every question shows the model the whole list of subsystems, slower and dearer). In the Bots app, pick the Oracle in Ask's list of
   bots (or write "@oracle"); its cards ask for the birth date and time, the place (with suggestions as you type) and, if the app lacks them,
   name and gender. Then ask it something ("will this year bring a new job?"). The words arrive as they are
   written: in the model test the first came 6 to 21 seconds after the question (the engine's own work, then the model thinking), the whole
   answer in 13 to 27. `docker compose logs oracle-worker` shows which model answered when one was down, never what was asked.
4. **Licence.** The engine computes the planets with the Swiss Ephemeris (`pyswisseph`), AGPL-3.0 unless the Swiss Ephemeris Professional Licence is
   bought from Astrodienst: under the AGPL, the people using the Oracle must be able to get the worker's source.
5. **Add to the privacy policy.** For the Oracle, a person's birth date, time and place are kept until they change them, delete their data or their
   account; what they ask goes to the model providers like any bot's message, and nothing of it is logged.
6. **Back out:** remove `ORACLE_WORKER_URL` from `tulmi/.env` and `./deploy/ship.sh`; then `docker compose --profile oracle stop oracle-worker`. The
   rows stay.

### Mail: a bot that runs a business's email (`MAIL_WORKER_URL`)

The mail bot's engine, copied from Xooteq Mail and tuned for any business, runs as a container of its own (`mail-worker/`). Each business's
mailbox lives on the mail server Xooteq Mail already runs on this VPS (`/opt/postal`), which stays as it is. Full story: `docs/mail.md`.

1. **The mail server first.** Xooteq Mail's mail server must be set up and running here (xooteq-mail's `workspace-setup.sh`), with port 25 open.
2. **Start it, and switch it on.** `deploy/mail-up.sh` takes the mail server's admin login, mail domain and the VPS's address from
   `/opt/postal/.env` into `tulmi/.env`, makes the worker's two secrets and its address, builds and starts it on the mail server's network, and
   registers its own new-mail webhook there (beside Xooteq Mail's, which is not touched); `ship.sh` then restarts the backend with the settings.
   Neither prints a value. The AI is `OPENROUTER_API_KEY`, which the server already has.

   ```bash
   ssh root@91.108.104.168 'cd ~/tulmi && ./deploy/mail-up.sh && ./deploy/ship.sh'
   ```

   From then on **`./deploy/ship.sh` rebuilds and restarts the worker with the backend** and checks that it answers set up (a FAIL line in its
   verdict when not). If the mail server's Docker network is not `postal_default`, put `MAIL_STALWART_NETWORK=<it>` in the `.env` beside
   `docker-compose.yml`.
3. **Check.** `docker compose exec backend wget -qO- http://mail-worker:5300/healthz` answers `{"ok":true,"ready":true}` (with `"missing"`
   naming what is not set otherwise). In Xooteq Mail's own dashboard, the mail bot's businesses show among the mailboxes it did not make.
   In X0 Bot the mail bot is among the bots (its name is a placeholder until it is given one); its set-up cards make a business. Its tables
   are made by the deploy itself: `mail_owners` (migration 0080, for the push when mail needs a person) and `mail_businesses` and
   `mail_handlers` (0084, the mail bot in a space: whose each business is, and the addresses an owner gave members to answer; by hand:
   `ssh root@91.108.104.168 "cd ~/tulmi && git pull --ff-only && ./deploy/migrate.sh 0084"`).
4. **X0 Bot's name in the records.** Out of the box the records a business adds name the mail server's own domain
   (`mx.mail.xooteq.online`). To have them say X0 Bot's, make two names at x0bot.com's DNS (Hostinger) that lead to the same server, then
   switch them on. The mail server, and Xooteq Mail on it, is not changed; domains already pointed at the old names keep working and are
   still shown as found.

   | Type | Name (at x0bot.com) | Value |
   | --- | --- | --- |
   | A | `mx.mail` | `91.108.104.168` (an A record: an MX may not point at a CNAME) |
   | TXT | `spf.mail` | the same text as `spf.mail.xooteq.online` (`dig +short TXT spf.mail.xooteq.online`) |

   Once `dig +short A mx.mail.x0bot.com` and `dig +short TXT spf.mail.x0bot.com` answer, put `MAIL_BRAND_DOMAIN=mail.x0bot.com` in
   `tulmi/.env` and `./deploy/ship.sh`. The records then read `MX 10 mx.mail.x0bot.com` and `v=spf1 mx include:spf.mail.x0bot.com ~all`.
   Mail apps (the settings' incoming and outgoing servers, and the optional SRV records) keep the mail server's own name: a mail app checks
   the server's certificate against it. When that certificate also covers `mx.mail.x0bot.com` and `smtp.mail.x0bot.com` (add an A record
   for `smtp.mail` too), set `MAIL_APP_DOMAIN=mail.x0bot.com` and ship again. What stays the mail server's own either way: its name in the
   `Received` lines of a message's headers (it is the server Xooteq Mail shares).
5. **Add to the privacy policy.** For the mail bot: a business's mail is kept on our mail server in its own mailbox until the business or the
   account is deleted; what the AI reads of a message goes to the model provider to write the reply; nothing of it is logged; a push says
   the business and the kind of message, never its words.
6. **Back out:** remove `MAIL_WORKER_URL` from `tulmi/.env` and `./deploy/ship.sh` (the mail bot leaves X0 Bot); then
   `docker compose --profile mail stop mail-worker`. The mailboxes and their mail stay on the mail server.


### Calls: our own video and audio calls (`SFU_APP_ID`)

Video and audio calls of our own, started from the mail bot ("Start a call" on a business's page). Its link (`x0bot.com/m/<code>`) lets anyone
ask to come in, and the host lets them in. The rooms, the links, the lobby, who may join and the minutes are on this server; Cloudflare's
Realtime SFU moves the video and the sound. Without the two settings there are no calls, and `/v1/rooms/*` answers `404 rooms_off`. Full
story: `docs/rooms.md`.

1. **A Cloudflare Realtime app.** In the Cloudflare dashboard, Realtime, create an app (the SFU, not RealtimeKit). Copy its **App ID** and
   its **App Secret**. Billing is $0.05 a gigabyte of what leaves the SFU, with the first 1,000 GB a month free and nothing charged per
   person or per minute; about a thousand hours of two-person calls a month cost nothing.
2. **Put them in `tulmi/.env` on the server.** The secret by hand, so it never sits in the shell's history:

   ```bash
   ssh -t root@91.108.104.168 'cd ~/tulmi && nano tulmi/.env'
   ```

   ```
   SFU_APP_ID=<the App ID>
   SFU_APP_SECRET=<the App Secret>
   ```

   Optional: `ROOM_LINK_ORIGIN` (where links point, `https://x0bot.com`), `ROOM_DAILY_MINUTES` (a person's call minutes per 24 hours, 600) and
   `ROOM_MAX_PEOPLE` (the most people in one call, 10). With only one of the two set, the server warns at start.
3. **No webhook to register.** The SFU has no idea of a room, so there is nothing to call back: who is in a call is held here, by a
   heartbeat from each person's app (`docs/rooms.md` section 3). The App Secret never leaves the server — an app sends us its offer and we
   hand back the answer — so there is nothing to put in a phone either.
4. **Migration and deploy.** 0091 makes `rooms`, the server's alone and deleted with the account. It runs on deploy with the others
   (`tulmi/supabase/migrate-pending.sh`; by hand: `ssh root@91.108.104.168 "cd ~/tulmi && git pull --ff-only && ./deploy/migrate.sh 0091"`).

   ```bash
   ssh root@91.108.104.168 'cd ~/tulmi && ./deploy/ship.sh'
   ```
5. **Check.** On the mail bot's page, Calls has Start a call. A new call shows its link with Copy and Share. Joining needs the `live` block
   in the apps (`docs/rooms.md` section 4); until then the call's screen says so.
6. **Back out:** remove the two settings from `tulmi/.env` and `./deploy/ship.sh` (Calls leaves the mail page). The rows stay.

### Meetings: a bot in your video calls (`RECALL_API_KEY`)

A built-in bot that a person sends into a Google Meet, Zoom, Teams or Webex call with a pasted link. It takes the notes (each meeting becomes a
Note), answers what people ask it in the call, out loud or in the chat, and can join the calendar's meetings by itself. Recall.ai sends the bot
into the call; there is no container to run. It needs `BOTS` on (above). Without `RECALL_API_KEY` the meeting bot is not among the bots and
`/v1/meet/*` answers `404 meet_off`. Full story, the money and the privacy: `docs/meet.md`.

1. **A Recall.ai account.** Sign up at recall.ai on **Pay As You Go**. In its dashboard, make an **API key**, and read the **workspace
   verification secret** (API Keys, the one that starts `whsec_`). Pay As You Go accounts are in the region `us-west-2`.
2. **Put them in `tulmi/.env` on the server.** Three keys, two of them **secrets**. `PUBLIC_ORIGIN` must already be the API's public https
   origin: the bot's live webhook and its stage page are addressed from it.

   ```bash
   ssh root@91.108.104.168 'cd ~/tulmi && nano tulmi/.env'
   ```

   ```
   RECALL_API_KEY=<the API key>
   RECALL_REGION=us-west-2
   RECALL_WEBHOOK_SECRET=whsec_<the verification secret>
   PUBLIC_ORIGIN=https://api.x0bot.com
   ```

   Optional: `MEET_MODEL` (the model that answers and keeps the notes so far; Claude Haiku 5.5 by default), `MEET_SPEAKING_VARIANT` (`web_4_core`, or
   `web` for the cheaper bot that speaks), `MEET_DAILY_MINUTES` (a person's bot minutes per 24 hours, 240 by default) and `MEET_LANGUAGE` (the
   language it listens for, `en`). With `RECALL_API_KEY` and no `RECALL_WEBHOOK_SECRET` the server warns at start: bots can join, but Recall's
   status webhook is refused.
3. **Tell Recall where to send the bot's status.** In Recall's dashboard, Webhooks, add the endpoint

   ```
   https://api.x0bot.com/v1/meet/recall
   ```

   with these events: `bot.joining_call`, `bot.in_waiting_room`, `bot.in_call_not_recording`, `bot.in_call_recording`, `bot.call_ended`,
   `bot.done` and `bot.fatal`. This is set once. (The live transcript and chat need no setting: each bot is given its own address as it is made.)
4. **Migration and deploy.** 0082 and 0083 run on deploy with the others (`tulmi/supabase/migrate-pending.sh`; by hand:
   `ssh root@91.108.104.168 "cd ~/tulmi && git pull --ff-only && ./deploy/migrate.sh 0082 && ./deploy/migrate.sh 0083"`; 0083 adds a
   meeting's space and who sent the bot, for a space's admin sending it for a member). It makes `meet_settings`, `meetings` and
   `meeting_asks`, the server's alone and deleted with the account. Without `SUPABASE_SERVICE_KEY` they live in memory.

   ```bash
   ssh root@91.108.104.168 'cd ~/tulmi && ./deploy/ship.sh'
   ```
5. **Check.** In X0 Bot the meeting bot ("Meetings", a placeholder name) is among the bots. Paste a Google Meet link on its page and tap Join;
   let it in from the call (a push says it is waiting). Say "X0, what have we covered so far?": it answers out loud, and in the chat with
   "Answer out loud" off. When the call ends, a push says the notes are ready and opens the note. `docker compose logs backend` shows a failed
   call by its kind, never a word that was said.
6. **The stage's event stream must not be buffered.** The speaking bot's page listens to `/v1/meet/stage/<token>/events`. The route sends
   `X-Accel-Buffering: no`, which nginx honours, so nothing needs changing unless a proxy in front strips that header; then turn buffering off for
   `/v1/meet/stage/` (`proxy_buffering off;`) there. The symptom is a bot that answers in the chat but stays silent out loud.
7. **Add to the privacy policy.** For the meeting bot: everyone in the call sees the bot join and its chat line; the transcript is kept in the
   person's Note until they delete it or their account; we keep no audio, Recall keeps its recording for 7 days; what the bot answers from is the
   meeting's transcript, never the person's other data; a push never carries a word from the call.
8. **Back out:** remove `RECALL_API_KEY` from `tulmi/.env` and `./deploy/ship.sh` (the meeting bot leaves X0 Bot). Bots already in a call stay
   there until it ends; remove the endpoint in Recall's dashboard if you like. The rows and the notes stay.

### Cinema: films and pictures (`CINEMA`)

A built-in bot that makes films shot by shot and pictures. A director writes the script and the shot list from the person's idea; they approve
it; a storyboard is drawn (a look frame, reference sheets so faces and places stay the same, one still per shot, the voice-over); they approve
the price; each shot is animated from its still by the video model that suits it (Veo, Kling, Seedance, Wan, Hailuo, Runway and others), checked
by a vision model and retaken when it fails; the takes are cut together with the voice-over, music and subtitles. Every model is reached through
`OPENROUTER_API_KEY`: nothing else to sign up for. It needs `BOTS` on (above). Without `CINEMA=true` the bot is not among the bots and
`/v1/cinema/*` answers `404 cinema_off`. Full story, the money and the privacy: `docs/cinema.md`.

1. **R2.** Films, takes and stills are files, kept in R2 (the `R2_*` keys above). Without R2 the server keeps them in memory and a restart
   forgets them (it warns at start).
2. **Put the switch in `tulmi/.env` on the server.**

   ```bash
   ssh root@91.108.104.168 'cd ~/tulmi && nano tulmi/.env'
   ```

   ```
   CINEMA=true
   CINEMA_MEDIA_SECRET=<a long random string>
   ```

   Optional: `CINEMA_FILM_MAX_PAISE` (the most one film may be agreed at, ₹1,500 by default) and `CINEMA_DAILY_PAISE` (what one person may agree
   to in a day, ₹3,000). OpenRouter's account must have credit: the films are paid for there, at each model's price.
3. **Migration and deploy.** 0089 runs on deploy with the others (by hand:
   `ssh root@91.108.104.168 "cd ~/tulmi && git pull --ff-only && ./deploy/migrate.sh 0089"`). It makes `cinema_films`, `cinema_pictures` and
   `cinema_cast`, the server's alone and deleted with the account.

   ```bash
   ssh root@91.108.104.168 'cd ~/tulmi && ./deploy/ship.sh'
   ```
4. **Check.** In X0 Bot, "Cinema" is among the bots. Write "a 12 second vertical clip of a chai stall in the rain" and tap Make it: a clip is
   made straight through, and a push says when it is ready. A 30-second ad stops once, at the storyboard (Film it); anything longer stops at
   the script first (docs/cinema.md "The crew"). `docker compose logs backend` shows a failed step by its kind, never a prompt.
   Films and clips are on with the bot (`CINEMA_FILMS`, on by default); `CINEMA_FILMS=false` leaves it pictures and 3D.
5. **Add to the privacy policy.** What a person types for a film or a picture, and the photos they send for an edit, go to OpenRouter and the
   model's maker to make it; video generation is not covered by zero data retention. A push never carries a word of the film but its title.
6. **Back out:** remove `CINEMA=true` and `./deploy/ship.sh` (the bot leaves X0 Bot, films in progress stop where they are). The rows and the
   files stay.

#### Subtitles (`CINEMA_SUBS`, on with the cinema bot)

A recording or a video subtitled in any language, timed to the words (docs/subtitles.md). Nothing new to sign up for: the recogniser
is the dubbing studio's (`DUB_STT_MODELS`, through `OPENROUTER_API_KEY`).

1. **Migration.** 0129 runs on deploy with the others (by hand: `./deploy/migrate.sh 0129`). It makes `cinema_subtitles`, the server's
   alone and deleted with the account.
2. **Fonts.** docker-compose.yml builds with `WITH_CAPTION_FONTS=1`, which installs `fonts-noto-core` and `fonts-noto-cjk` (a few hundred
   MB) so subtitles drawn into a video read in every script. A build without them still makes every subtitle file and the video with
   subtitle tracks; only drawn-in subtitles in a script the image has no font for come out as boxes.
3. **Optional settings** in `tulmi/.env`: `CINEMA_SUBS=false` switches it off; `CINEMA_SUBS_MAX_PAISE` is the most one job may spend
   (₹300 by default).
4. **Check.** On the cinema page, Subtitle a video, pick Hindi, pick a short clip of someone talking: the steps tick off, a push says it
   is ready, and the result has the .srt, the .vtt, the video with subtitles and the captioned video. Open the .srt in any editor: each
   line should start as its words are said. `docker compose logs backend | grep "\[subs\]"` shows a failed step by its kind, never a
   line of what was said.

#### The edit desk (`CINEMA_EDIT`, on with the cinema bot)

Any picture, film, video, sound or song changed by saying it or with taps, every version kept (docs/edit.md).

1. **Migration.** 0146 runs on deploy with the others (by hand: `./deploy/migrate.sh 0146`). It makes `cinema_edits`, the server's alone and
   deleted with the account.
2. **`PUBLIC_ORIGIN`** must be the server's public https address: some video models read the clip through a signed link.
3. **Optional settings** in `tulmi/.env`: `CINEMA_EDIT=false` switches it off; `CINEMA_EDIT_MAX_PAISE` is the most one go may spend (₹300).
4. **Changing songs from the inside** ("add a flute", "a bigger chorus"). Songs are made with nothing more to set up. To change them, first find
   out whether OpenRouter can (two songs, about $0.20, a few minutes): `docker compose exec backend node dist/tulmi/scripts/song-check.js`.
   YES: set `SONG_EDIT_OPENROUTER=true` in `tulmi/.env`. NO: set `GEMINI_API_KEY` there (a key from Google AI Studio, billing on). Then
   restart. Only songs made after that can be changed.
   **Optional: the music studio**, the one way that takes a recording with singing. An ACE-Step 1.5 server on a machine with a graphics card, then
   `MUSIC_STUDIO_URL` and `MUSIC_STUDIO_KEY` (docs/edit.md, "The music studio").
5. **Check.** Send Xobe a photo with "crop it square": it comes back square in the chat, and "undo" brings the first back. Then say
   "make the sky a sunset". "Make a video of a chai stall" should ask only for its shape. `docker compose logs backend | grep "\[edit\]"` shows a failed edit by its kind, never a word of what was asked.

#### Dubbing (`CINEMA_DUB`, off for now)

A video or a recording, dubbed into another language in the same voices, the lips re-synced where someone is seen speaking (docs/dubbing.md).
**It is off by default for now**: nothing offers it and its routes answer `404 dub_off`. Subtitles stay on. To turn dubbing on, set
`CINEMA_DUB=true` in `tulmi/.env` and restart; the steps below are for then.
It needs nothing new to sign up for: every model is reached through `OPENROUTER_API_KEY`, and the shot clips reach the lip-sync model through
the cinema bot's signed links, so `PUBLIC_ORIGIN` must be the server's public https address.

1. **Migration.** 0128 runs on deploy with the others (by hand: `./deploy/migrate.sh 0128`). It makes `cinema_dubs`, the server's alone and
   deleted with the account.
2. **Optional settings** in `tulmi/.env`: `CINEMA_DUB=true` switches it on (off by default); `CINEMA_DUB_MAX_PAISE` is the most one dub may spend (₹1,500 by
   default; lip-sync stops there and says so); `DUB_STT_MODELS`, `DUB_VOICE_MODELS`, `DUB_SEPARATE_MODELS`, `DUB_LIPSYNC_MODELS` (comma lists,
   tried in order; an empty separation or lip-sync list turns that part off). The listening step (how each line was said) uses the vision tier's model,
   which must hear audio (Gemini 2.5 Flash, the default, does); if it fails, the dub goes on without it.
3. **Credit.** A minute of video with lip-sync is about $5 at OpenRouter, most of it the lip-sync. The account must have credit: with too
   little, the paid models refuse before starting and the dub fails with "out of credit".
4. **Check.** On the cinema page, Dub a video, pick Spanish, pick a short clip of someone talking: the steps tick off, a push says it is
   ready, and the result has the video, the audio and the subtitles. Outside the spoken lines the sound should be the original exactly, and in a
   lip-synced shot only the mouth should differ. `docker compose logs backend | grep "\[dub\]"` shows a failed step by its
   kind, never a line of what was said.
5. **Privacy policy.** A dub sends the person's sound (and, for lip-sync, the speaking shots) to OpenRouter and the model's maker; their voice
   is cloned only to speak their own lines in their own dub.
