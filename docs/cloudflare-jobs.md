# The Code bot's jobs on Cloudflare

The Code bot's long work (the agent loop of `docs/code-agent.md`, the project brain's builds of `docs/code-project-brain.md`) can run on **Cloudflare Workflows** while the API server stays on the VPS. It is optional, off by default, and the VPS behaves exactly as it always has until you switch it on (`CODE_JOBS_MODE=local`).

Why: a job is dozens of model turns, sometimes for hours, and waits days for a person. On the VPS that is a process that must stay up and a lease to keep alive. A Workflow instance is kept by Cloudflare: it survives a restart or deploy of anything, waits for free while it sleeps, and is retried by the platform.

The Worker is `jobs/`. It contains **no copy of the logic**: it imports `tulmi/src/...` and Wrangler bundles it. A fix to the loop is a fix for both.

On top of that the Worker has a **live session** (section 10): a copy of a job's code kept in a Durable Object so the bot reads and searches it at once, a runner kept open for the whole job so a command takes about a second, and the person's own computers as the first place to run. It is on by default with `cloudflare` and can be switched off with `CODE_LIVE_SESSION=false`. Section 11 adds the **preview**: the project's own dev server, running on that runner, seen in a browser through the Worker, which is what lets the agent look at what it built and compare it to the approved design (`docs/artifacts.md` section 11).

## 1. The split

| | VPS (`tulmi/`) | Cloudflare (`jobs/`) |
| --- | --- | --- |
| The API, sign-in, every route the app calls | yes | no |
| `POST /v1/code/jobs`, answer / approve / deny / budget / stop | accepts, checks the owner, writes the person's word into Supabase, **then calls the Worker** | |
| The agent loop (plan, work, verify, commit, PR, report) | only with `CODE_JOBS_MODE=local` | one Workflow instance per job |
| The project brain's builds | only with `local` | one Workflow instance per build |
| The router's ticker (leases, steps out on GitHub, jobs waiting for a place) | only with `local` | cron, every minute |
| Push notifications (`needs_you`, `job_done`, ...) | **yes, always**: the push credentials never leave the VPS | asks the VPS with a signed call |
| The desktop runner routes, GitHub's runner reports (`/v1/code/runner/*`) | yes (the old HTTP runner; and the passes for the live session's sockets) | |
| Which of a person's computers are online (presence) | in `local` mode only | `UserDevices`, one Durable Object per person, over WebSockets the desktop app keeps open (section 10) |
| A job's copy of the code, its open runner, the app's live view | | `JobRoom`, one Durable Object per job (section 10) |
| Supabase | shared: the same project, the same `code_*` tables | reads and writes with the service key |
| GitHub App key, OpenRouter key | has them | has them too (secrets, section 4) |
| A page that needs a browser | `WEB_BROWSER=chrome` or `cloudflare` | `WEB_BROWSER=cloudflare` (Browser Rendering's REST API) |

### The flow

```
 app ──► VPS  POST /v1/code/jobs ──► row in Supabase (code_jobs)
              │
              └── signed POST {CODE_JOBS_URL}/v1/start {jobId} ─────────────► Worker
                                                                             │ AGENT_JOB.create({id: jobId})   (exists? fine)
                                                                             ▼
                                                              AgentJob Workflow instance (id = jobId)
                                                                step advance-0 ─► one advance of the loop
                                                                step advance-1 ─► ...
                                                                │  the loop parks: needs the person
                                                                ▼
                                    Worker ── signed POST /v1/internal/code/notify ──► VPS ─► push to the owner
                                                                step.waitForEvent("wake", PERSON_WAIT)
 app ──► VPS  POST .../answer ──► Supabase gets the answer, then
              └── signed POST {CODE_JOBS_URL}/v1/event {jobId, kind} ─────► Worker ─► instance.sendEvent("wake")
                                                                step advance-n ─► the loop reads the answer, goes on
                                                                ... commit, PR, report ► job_done (notify again) ► instance ends
```

**What travels is only ids.** Both directions carry a job id and a kind (`answer`, `approve`, `deny`, `budget`, `stop`, `runner`, `team`). What the person said, the plan, the staged files and the work log are in Supabase, where they always were, so a message that is lost, late, repeated or replayed can at worst make the Worker look at a job that has not changed.

## 2. How a job runs on the Worker

`jobs/src/agentJob.ts`. The instance id **is the job id**, so starting twice is one job.

* **One advance per step.** `step.do("advance-<n>")` asks the orchestrator for one advance (`AgentOrchestrator.advance`, `advanceLoop` in `tulmi/src/code/agent/loop.ts`): claim the job, run the phase it is in up to its next checkpoint (in the work phase, `ADVANCE_TURNS` model rounds, default 2), let the claim go. It returns a small value, never state:
  `{next: "continue"} | {next: "wait", waitingOn, wakeAt?, waitMs?} | {next: "end", why}`.
* **Waits are Workflow waits, not polling.**
  * the person (a question, an approval, more money): `step.waitForEvent("wake", {timeout: PERSON_WAIT})`, 7 days by default. `waitForEvent` **throws** on a timeout, so it is caught and the job is ended with a report that says nobody came; what was committed stays on the branch.
  * a step out on a runner (GitHub's computers): `waitForEvent("wake")` for 10 s, then 30, then 60. The VPS wakes it the moment the runner reports (`onStepResult`); otherwise the time is simply up and the step is looked at.
  * a lead's helpers (`docs/code-team.md`): `waitForEvent("wake")` for the time the advance gave (20 seconds, or five minutes when only the person can move things on). A helper is a job with a Workflow of its own, started with `startAgentJob` (the same instance-id-is-the-job-id rule, so starting twice is one helper); when it ends or needs the person, its lead's Workflow gets a `wake` event of kind `team` (`teamPorts` in `jobs/src/world.ts`; the VPS can send the same through `/v1/event`). An event sent before the lead reaches its wait is kept; a timeout is not an error, the lead just looks at its helpers again.
  * a claim someone else holds, or a failure being backed off from: `step.sleep` for the time given.
* **The claim is the second guard.** The Workflow engine runs a step to completion and retries it on failure; the job's own claim (`agent_holder`, `agent_epoch`, `agent_expires_at`, `docs/code-agent.md` section 2) makes sure that even a retried or doubled step runs nothing twice: every write the loop makes carries the epoch, so a step that was cut off cannot write after its replacement has begun. The holder name includes the step's attempt number.
* **Checkpoints stay in Supabase**, as before: after every model turn and every tool call. A Workflow step's result is a few bytes (the 1 MiB limit per step is nowhere near).
* **A job cannot loop for ever.** At most 3,000 advances (a Workflow may have 10,000 steps, each advance and each wait is one), then it is ended with a report. A step that runs out of retries ends the job with a plain reason instead of leaving it running with nobody to drive it.
* **The cron is the safety net.** Every minute it runs the router's ticker (leases that ran out, steps out on GitHub that never reported, jobs waiting for a place), hands back agent claims that ran out, and nudges any agent job that nobody has driven for five minutes: it wakes its Workflow, makes it if the VPS's `/v1/start` never arrived, or runs it again if it ended. So a lost `/v1/event` is harmless.

### The project brain

`jobs/src/buildBrain.ts`, instance id `brain-<projectId>-<headSha>` (83 characters; the limit is 100), so one build per head however often it is asked for. A finished instance of that id is deleted and made again when a rebuild is asked for (`restart()` would reuse the old parameters).

Two steps: `check` (is it still wanted? a brain already ready at this commit is not built again) and `build`. **The build is one step on purpose.** The snapshot, the per-file analysis, the import graph and the words are one function over tens of megabytes held in memory from stage to stage; a step may hand on 1 MiB, so splitting it would mean rewriting the build to save and reload between stages. It does save as it goes (the analysis at 70%, the words later; a rebuild pays only for what is missing) so a retry after a crash is cheap. The step gets the Worker's raised CPU limit (`limits.cpu_ms` 300,000 = 5 minutes, the most Workers Paid allows) and a 30-minute timeout. Waiting on GitHub, Supabase and the model is not CPU time.

**The parser.** The brain reads code with tree-sitter (`docs/code-project-brain.md` section 3a). A Worker may not compile WebAssembly at run time, so the grammars are **bundled** (`jobs/src/grammars.ts`): `import x from "...wasm"` makes wrangler upload the file as a module and hand back the compiled one, and a build asks for each grammar with a dynamic `import()`, so a request that is not a brain build never loads them. Eleven of the fourteen grammars are carried; Kotlin, Swift and C# are left out because they compile to 60, 80 and 195 MB of machine code in a 128 MB isolate (measured in workerd), so a file in one of them is read by the regexes on the Worker. With `nodejs_compat` the engine's loader believes it is in Node and looks for the file it started from; the host (`treesitter/host.ts`) tells it for that one call that it is not. The tests load every carried grammar in workerd and parse a file with it (`jobs/test/grammars-in-workerd.test.ts`) and check the bundle against its budget (`jobs/bundle-test`). A build of more than 32 MB of text does not use the parser on the Worker, to leave the memory to the text.

**The risk to know about is memory, not time:** an isolate has 128 MB. The build holds at most 60 MB of text, and a repo that does not fit makes the step fail (the brain's row says why) rather than be half-read. If that happens for real repos, the fix is to save and reload between stages, which is a change to `tulmi/src/code/project/build.ts` that both sides would share.

## 3. The signed calls

Every call in both directions is `POST` with a small JSON body and three headers. `tulmi/src/code/jobs/handoff/sign.ts`, used by both sides.

* Signature: HMAC-SHA256 over `METHOD \n PATH \n TIMESTAMP \n NONCE \n BODY`, key `CODE_JOBS_SECRET`, compared in constant time. The **nonce is inside the signature**, so it cannot be swapped for a fresh one on a recorded request.
* The timestamp must be within **5 minutes** of the verifier's clock. Each nonce is accepted **once**: the Worker keeps them in a Durable Object (SQLite) for ten minutes (`jobs/src/nonceGuard.ts`), the VPS in memory.
* A body over 16 KB is refused unread. Answers carry a short code (`bad_signature`, `expired`, `replayed`, `bad_request`) and never a value from the request or the environment.
* **Retries:** the VPS tries up to **3** times (a new timestamp and nonce each time, 10 s each, waits of 0.5 s and 2 s) on a network failure, a timeout, 408, 425, 429 or 5xx. Any other answer is final. If `start` cannot get through, **the job is marked failed with a reason the person can read** ("Tailzu could not hand this job to the machine that runs it, after trying three times. Nothing was changed. Try again in a little while."); a brain build's row is marked `failed` the same way. A `wake` that cannot get through is only logged: the person's word is already in the database and the cron looks again.
* The calls from the VPS are `/v1/start`, `/v1/event`, `/v1/brain` and `/v1/message` (the person's word to a working job: it goes into the job's room, which wakes the Workflow). The WebSockets are not signed calls: they open with a **ticket** (section 10).
* `POST /v1/internal/code/notify` on the VPS is open only when `CODE_JOBS_MODE=cloudflare` and a secret is set (otherwise 404, as if it did not exist). The body names a job, never a person: the VPS looks the owner up itself. A job that does not exist is 404; a job that is not an agent job is 403. `kind` must be one of the eight the router knows (`minutes_low` is the newest); `text` is cut to 300 characters.

## 4. What to set

### On the Worker (`jobs/wrangler.jsonc`)

Plain settings are in `vars` (a few are blank for you to fill in); **secrets are not in the file**, they are set one by one:

| Secret | What |
| --- | --- |
| `CODE_JOBS_SECRET` | The same value as on the VPS. `openssl rand -hex 32`. Signs every call in both directions. |
| `SUPABASE_URL`, `SUPABASE_SERVICE_KEY` | The same Supabase project as the VPS. The jobs read and write the `code_*` tables with the service key. |
| `OPENROUTER_API_KEY` | The model door. |
| `GITHUB_APP_CLIENT_SECRET` | The GitHub App's, as on the VPS. |
| `GITHUB_APP_PRIVATE_KEY` | The App's private key: PEM, or base64 of it. The PKCS#1 file GitHub gives you works as it is (the Worker converts it, section 6). |
| `CONNECTOR_TOKEN_KEY` | The VPS's value (32 bytes, base64). It opens the stored GitHub sign-in tokens. |
| `CLOUDFLARE_API_TOKEN` | An API token with **Browser Rendering - Edit**. |
| `GITHUB_OAUTH_CLIENT_ID`, `GITHUB_OAUTH_CLIENT_SECRET` | Only with `CODE_GITHUB_OAUTH=true`. |
| `BRAVE_SEARCH_KEY`, `STACKEXCHANGE_KEY` | Optional: a job's web search (`docs/web-search.md`). Without them it has the free sources only. `WEB_SEARXNG_URL`, a plain var, goes over too. |

`vars` to fill in: `GITHUB_APP_SLUG`, `GITHUB_APP_CLIENT_ID`, `GITHUB_APP_ID`, `CLOUDFLARE_ACCOUNT_ID`, and `PUBLIC_ORIGIN` (the VPS's own address: the Worker's calls back go there). `ADVANCE_TURNS` (2) and `PERSON_WAIT` (`7 days`) are tunable. `RUNTIME=worker` is set for you.

For the live session (section 10) the Worker also takes five plain `vars`: `CODE_JOBS_URL` (**this Worker's own public address**, the same value as on the VPS: runners are told to connect to it; **blank means the live session is off**), `CODE_LIVE_SESSION` (`true`), `CODE_SESSION_IDLE_SEC` (`120`), `CODE_SESSION_MAX_MIN` (`20`) and `CODE_ACTIONS_MONTHLY_MIN` (`2000`). There is no new secret: the tickets are signed with `CODE_JOBS_SECRET`, which both sides already have.

For the preview (section 11) there are six more plain `vars`, all blank or defaulted so that it is **off until you choose a site**: `PREVIEW_DOMAIN` or `PREVIEW_HOST`, `PREVIEW_PARENT_ORIGINS` (the app's origins, which alone may frame a preview), `CODE_PREVIEW_IDLE_SEC` (`300`), `CODE_DESIGN_CHECK` (`true`), `ARTIFACTS` (`false`) and `ARTIFACT_SHOT_VIEWER_URL` (blank). The screenshots use the `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` that the renderer already has, with `WEB_BROWSER=cloudflare`. `ARTIFACT_SHOT_SECRET` is an optional secret (it signs the 7-day links to a job's screenshots; `CODE_JOBS_SECRET` is used when it is not set).

**Not on the Worker, on purpose:** push credentials (they stay on the VPS), the speech and payment keys, `GITHUB_APP_WEBHOOK_SECRET` (the webhooks still arrive at the VPS).

### On the VPS (`tulmi/.env`)

```
CODE_JOBS_MODE=cloudflare
CODE_JOBS_URL=https://tailzu-jobs.<your-subdomain>.workers.dev
CODE_JOBS_SECRET=<the same value>
# the live session (section 10); these are the defaults, set them only to change them. Set the same values on the Worker.
CODE_LIVE_SESSION=true
CODE_SESSION_IDLE_SEC=120
CODE_SESSION_MAX_MIN=20
CODE_ACTIONS_MONTHLY_MIN=2000
```

`CODE_GITHUB` and `CODE_PROJECT_BRAIN` stay on, as in local mode. With `cloudflare` the VPS starts **no** agent orchestrator and **no** ticker. A start that cannot reach the Worker fails the job with a reason instead of hanging; the config warns on boot if the URL or the secret is missing, if the URL is not https, or if the secret is under 32 characters.

## 5. Deploy

Needs a Cloudflare account on **Workers Paid** (raising the CPU limit past 30 s and the volume of Workflow steps need it; see section 7). Run `tulmi/supabase/migrations/0031_code_runner_minutes.sql` (or `full_schema.sql`) first if you want the live session: it keeps the month's GitHub Actions minutes.

```bash
cd jobs
npm ci                         # exact-pinned; .npmrc sets legacy-peer-deps, see section 8
npx wrangler login             # opens a browser; or set CLOUDFLARE_API_TOKEN for CI

# 1. Fill in the blank vars in wrangler.jsonc (GITHUB_APP_SLUG, GITHUB_APP_CLIENT_ID, GITHUB_APP_ID,
#    CLOUDFLARE_ACCOUNT_ID, PUBLIC_ORIGIN).

# 2. Deploy. This creates both Workflows, the three Durable Objects (migration tags v1 and v2) and the cron. Until the secrets are in
#    (next step) the Worker answers /v1/health but a job cannot run, and the cron logs why.
npx wrangler deploy

# 3. The secrets, one each (each takes effect at once):
npx wrangler secret put CODE_JOBS_SECRET
npx wrangler secret put SUPABASE_URL
npx wrangler secret put SUPABASE_SERVICE_KEY
npx wrangler secret put OPENROUTER_API_KEY
npx wrangler secret put GITHUB_APP_CLIENT_SECRET
npx wrangler secret put GITHUB_APP_PRIVATE_KEY      # paste the PEM, or `base64 -w0 key.pem`
npx wrangler secret put CONNECTOR_TOKEN_KEY
npx wrangler secret put CLOUDFLARE_API_TOKEN
# (or all at once from a JSON file, deleted afterwards: npx wrangler secret bulk secrets.json)

# 4. Check
curl https://tailzu-jobs.<your-subdomain>.workers.dev/v1/health          # {"ok":true}
npx wrangler workflows list                                              # tailzu-agent-job, tailzu-build-brain
```

Then on the VPS: set the three variables of section 4, `docker compose up -d --build` (see `DEPLOY.md`), and make a job from the app. To follow it:

```bash
npx wrangler workflows instances list tailzu-agent-job
npx wrangler workflows instances describe tailzu-agent-job <jobId>       # steps, retries, errors
npx wrangler tail                                                        # live logs (observability is on)
```

**Cron changes take a while to propagate** (the docs say up to 15 minutes), so the ticker may not run for the first minutes after the first deploy; the jobs themselves do not depend on it. **To go back** to the VPS: set `CODE_JOBS_MODE=local` and restart. A job that was running on the Worker is an ordinary agent job in Supabase: the VPS's orchestrator picks it up from its checkpoint once the Worker's claim has run out (at most 5 minutes). Terminate the Worker's instances (`npx wrangler workflows instances terminate tailzu-agent-job <jobId>`) so that the two do not take turns; the claim keeps a stray step from writing in any case.

## 6. Where the shared code had to change to run on a Worker

None of it changes what the VPS does. The tests of the VPS side are the old tests plus new ones.

* **`safeFetch` seam** (`tulmi/src/web/safeFetch.ts`). Everything that fetches a stranger's address (the page reader, the search sources, the resource finder) goes through a function the runtime installs. The VPS installs `egressFetch` (resolves the name inside the connection and refuses a private answer); the Worker installs `workerSafeFetch` (`web/workerSafeFetch.ts`): https only, ports 443 and 8443, no `user:pass@`, no address written as an IP, no `localhost` / `.internal` / `.local` and similar names, redirects walked by hand (at most 3, each hop checked), the same size caps and timeouts. With nothing installed the seam **fails closed**.
  **What it does not do, and why that is acceptable:** a public name that resolves to a private address (DNS rebinding) is not caught by the Worker's guard. A Worker's `fetch()` leaves from Cloudflare's network, which has no route to our private addresses (a Worker reaches a private network only through Workers VPC or a Tunnel binding, which this Worker does not have), and it cannot fetch a raw IP ([known issues](https://developers.cloudflare.com/workers/platform/known-issues/#fetch-to-ip-addresses)). That is **relied on, not tested here**, and the Worker holds no credential that a fetched page could be tricked into carrying.
* **The GitHub App JWT.** GitHub gives the key as PKCS#1 (`BEGIN RSA PRIVATE KEY`). Node's `createPrivateKey` reads that; WebCrypto and jose's `importPKCS8` do not. The Worker mode (`GithubApp` option `keyMode: "webcrypto"`) rewraps PKCS#1 as PKCS#8 (a fixed ASN.1 header around the same bytes, `tulmi/src/code/appKey.ts`) and signs with jose `importPKCS8`; a key that is already PKCS#8 passes through. The VPS path is unchanged. Both are tested.
* **`cloudflareRenderer`** (`web/browser/cloudflare.ts`). `getRenderer()` returns it for `WEB_BROWSER=cloudflare` (the VPS can use it too). It POSTs to `https://api.cloudflare.com/client/v4/accounts/<id>/browser-run/content` with the API token and gets the rendered HTML back, then the reader's own extractor and safety rules run on that, as for the VPS's Chrome. The address is judged before it is sent and the page's final address (`meta.finalUrl`) afterwards. With a `script` of ours it asks `/snapshot` instead, which runs the script in the page (`addScriptTag`) and hands back both the HTML and a picture; the script leaves its answer in the page.
* **Config** reads `process.env`, which the Worker fills from `env` (`jobs/src/env.ts` does it itself on every entry, and sets `RUNTIME=worker`). With `RUNTIME=worker` the settings only the VPS needs (speech keys, etc.) are not asked for. `dotenv` is aliased to an empty shim in `wrangler.jsonc`.
* **Approvals across processes.** An approval used to live in the VPS's memory. The plan phase now keeps the approval record in the job's state (`Waiting.approval.bound`) and the next advance restores it (`approvals.ts` `peek` / `restore`), so a person's yes reaches a loop running in another process.
* **Import graph.** The Worker imports only what it needs: the bundle has no undici, no `node:dns` / `node:net`, no Groq or MCP SDK. Types and a few functions the Worker needs were moved to neutral files (`connectors/egressTypes.ts`, `connectors/state.ts`, `pipeline/openrouter.ts`, `pipeline/script.ts`, `web/browser/types.ts`) and re-exported from where they were.

### Known limits of cloud mode

* **A person's own computer is used for jobs the Worker runs only when the desktop app speaks the new protocol** (`docs/desktop-runner-session.md`): it keeps a WebSocket open to the Worker, which is how the Worker knows it is online (section 10). An app that only sends the old HTTP heartbeat is invisible to the Worker's router, which then places the step on GitHub's free computers, or waits, or asks about paid compute. (This was a gap before the live session: presence was in the VPS's memory only.)
* A very large repo can exhaust a brain build's memory (section 2).
* The agent state lives in Supabase between advances, which costs a read and a write per advance that the in-process loop did not pay.

## 7. Costs and limits

Checked against the live docs on 2026-10-27. Prices change; the pages are the authority.

| What | Limit or price | Page |
| --- | --- | --- |
| Plan | Workers Paid: the Free plan allows 10 ms of CPU and 50 subrequests, far under what a job needs. Paid gives 30 s of CPU (raisable to 5 min), 10,000 subrequests (raisable) and 50,000 concurrent Workflow instances | [Workflows limits](https://developers.cloudflare.com/workflows/reference/limits/) |
| CPU per step | 30 s default; `limits.cpu_ms` up to 300,000 (5 min). This Worker asks for 300,000 | [Workers limits: CPU time](https://developers.cloudflare.com/workers/platform/limits/#cpu-time) |
| Memory | 128 MB per isolate | [Workers limits: memory](https://developers.cloudflare.com/workers/platform/limits/#memory) |
| Subrequests | 10,000 per invocation by default, up to 10 million; this Worker asks for 100,000 | [Workflows limits](https://developers.cloudflare.com/workflows/reference/limits/) |
| Worker size | 64 MiB per the Workers limits page (the Workflows limits page still says 3 MB Free and 10 MB Paid). This bundle is 12,962 KiB, about 12.7 MiB (1,842 KiB gzip): 2,741 KiB of code (671 KiB gzip) before the parser and the secret scan's rules, then the parser's engine and eleven grammars (9.6 MiB of WebAssembly) and Gitleaks' rules (88 KiB). Under the Workers limit; over the 3 MB and 10 MB the Workflows page still prints, which the Workers page overrides | [Workers limits: Worker size](https://developers.cloudflare.com/workers/platform/limits/#worker-size) |
| Step result, event payload | 1 MiB each (a job's steps return a few bytes) | [Workflows limits](https://developers.cloudflare.com/workflows/reference/limits/) |
| Steps per instance | 10,000 default, up to 25,000 (a job is capped at 3,000 advances) | [Workflows limits](https://developers.cloudflare.com/workflows/reference/limits/) |
| `step.sleep` / waiting | up to 365 days; a waiting instance does not count toward concurrency | [Workflows limits](https://developers.cloudflare.com/workflows/reference/limits/) |
| Instance id | at most 100 characters of letters, digits, `-`, `_` | [Workers API](https://developers.cloudflare.com/workflows/build/workers-api/) |
| Event type | letters, digits, `-`, `_` only (a `.` is refused), so the event is `wake` | [Events and parameters](https://developers.cloudflare.com/workflows/build/events-and-parameters/) |
| Retention | set to 3 days (done) / 14 days (failed) for jobs and 1 / 3 for brain builds, to keep storage small; the default is 30 days on Paid | [Workflows pricing](https://developers.cloudflare.com/workflows/reference/pricing/) |
| Workflows price | CPU and requests at Workers prices; **steps** 500,000 a month included then $0.80 per 100,000, **storage** 1 GB-month included then $0.20 per GB-month (steps and storage have been billed since 10 August 2026) | [Workflows pricing](https://developers.cloudflare.com/workflows/reference/pricing/) |
| Cron | UTC; a trigger takes up to 15 minutes to take effect after a change; 30 s of CPU for a trigger more often than hourly, 15 minutes of wall time | [Cron Triggers](https://developers.cloudflare.com/workers/configuration/cron-triggers/), [limits](https://developers.cloudflare.com/workers/platform/limits/#cpu-time) |
| Browser Rendering ("Browser Run") | 10 hours a month included on Paid, then $0.09 per hour; 30 requests per second on `/content`; a browser timeout of 60 s | [pricing](https://developers.cloudflare.com/browser-run/pricing/), [limits](https://developers.cloudflare.com/browser-run/limits/), [`/content`](https://developers.cloudflare.com/browser-run/quick-actions/content-endpoint/) |
| Durable Objects (the live session) | Paid, SQLite-backed: 1 million requests a month included then $0.15 per million; **duration** 400,000 GB-s included then $12.50 per million GB-s, charged on the object's 128 MB; SQLite **rows read** 25 billion included, **rows written** 50 million included then $1.00 per million (a delete is a row written, and each `setAlarm` is one), **stored data** 5 GB-month included then $0.20 per GB-month. A request is an HTTP request, an RPC call, an alarm, or a WebSocket message; incoming WebSocket messages are billed at 20 to 1 (100 messages are 5 requests), outgoing messages and protocol pings are free | [pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/) |
| Durable Object limits | 10 GB of SQLite per object; a row, string or blob at most 2 MB; at most 100 bound parameters per query; a `LIKE`/`GLOB` pattern at most 50 bytes; an incoming WebSocket message at most 32 MiB (the room refuses more than 2 MB itself); 500 classes per account on Paid | [limits](https://developers.cloudflare.com/durable-objects/platform/limits/) |
| Node.js compatibility | `nodejs_compat`; from compatibility date 2026-08-04 it is on by default (the flag is kept so the file means the same with an older date) | [Node.js compatibility](https://developers.cloudflare.com/workers/runtime-apis/nodejs/), [flags](https://developers.cloudflare.com/workers/configuration/compatibility-flags/) |

**A rough bill, as an estimate and not a measurement.** A job's cost on Cloudflare is its **steps** (one per advance, one per wait, so a job of 30 model turns is on the order of 40 to 60 steps) plus a little CPU: the model's time is waiting, which is free. 500,000 included steps is then roughly 10,000 jobs a month before the $0.80 per 100,000 starts. The cron is 43,200 invocations a month, far inside the 10 million requests included. The cost that dominates is still the model, which is the person's budget as before (`docs/code-agent.md` section 5). Read the real numbers from the Workflows page in the dashboard after the first week.

## 8. Cloudflare facts that differ from what was assumed

Found by reading the current docs, and what was done about each:

1. **`vitest-pool-workers` is deprecated.** It is now `@cloudflare/vitest-plugin` (`cloudflareTest()` in the Vite config), which needs Vitest 4. `jobs/` uses it, with Vitest 4.1.12 exact-pinned ([migration guide](https://developers.cloudflare.com/workers/testing/vitest-integration/migration-guides/migrate-to-vitest-plugin/)).
2. **"Browser Rendering" is now "Browser Run"**, and the REST path is `/browser-run/content` on the product page but still `/browser-rendering/content` in the API reference. The renderer tries the first and falls back to the second on a 404. The page also describes a Workers binding that needs no API token; the task asked for the REST API with a token and that is what is built.
3. **`waitForEvent` throws on a timeout** (it does not return empty), so the person-wait catches it and ends the job with a report.
4. **`Workflow.create` throws if the id exists**, and **`restart()` keeps the old parameters**. Start is "create, and if it fails because the instance is there, that is the answer"; a brain build asked for again after it finished is deleted and created fresh.
5. **`NonRetryableError` is imported from `cloudflare:workflows`**, not `cloudflare:workers`.
6. **Event types may not contain a `.`.**
7. **The size limit is 64 MiB on the Workers page and 3/10 MB on the Workflows page.** The bundle is under both.
8. **Compatibility date 2026-08-04 or later turns `nodejs_compat` on by itself.** The newest date the pinned workerd (1.20261023.1) runs is 2026-10-23, which is the one used.
9. **`process.env` is filled from `env` by the runtime** with `nodejs_compat` and a recent date; `jobs/src/env.ts` does not rely on it and copies the bindings itself.
10. **A Worker cannot fetch a raw IP address.** The guard refuses IP literals outright, which agrees.
11. **`npm install` crashes** on this dependency tree without `legacy-peer-deps` (npm's arborist, with the vitest plugin's peer range); `jobs/.npmrc` sets it and the lockfile was checked with `npm ci`.

Found while building the live session (section 10):

12. **`Date.now()` in a Worker only moves when the code waits for I/O.** A search that never waits would never see time pass, so a time budget alone cannot stop a slow `grep` there (it can in Node). The search keeps the time budgets the task asked for (250 ms a file, 2.5 s in all) *and* a deterministic **work budget** (characters tested: 600,000 a file, 30 million in all). Whichever runs out first cuts the search short with `partial: true`. The tests run both: the time budget in Node, the work budget in workerd.
13. **A JavaScript regular expression cannot be interrupted**, in a Worker or anywhere, and there is no RE2. A pattern like `(a+)+$` on a long line can run for ever inside one call. So a pattern is read before it is run and refused if it has a back-reference, a repeated group with a repeat inside it, alternatives that overlap under an open-ended repeat, or more than five open-ended repeats (`patternProblem` in `tulmi/src/code/live/search.ts`); a pattern is at most 300 characters; a line is cut to 1,000 characters before it is tested; and the budgets above bound what is left. This is a reading of the pattern's shape, not a proof. A repo too big for the room is searched by `git grep` on the runner, which has PCRE's own backtrack limit.
14. **`LIKE` and `GLOB` in a Durable Object's SQLite take a pattern of 50 bytes at most**, and a query 100 bound parameters, so the search is not done in SQL: the room reads the rows and runs the search in JavaScript. Files go in 50 at a time inside `transactionSync`.
15. **`deleteAll()` removes the object's alarm only from compatibility date 2026-02-24.** The room calls `deleteAlarm()` and then `deleteAll()`, which is right for any date. The Worker's date is 2026-10-23.
16. **A hibernating object forgets everything in memory.** So nothing that must survive is in a field: a room keeps its session, queue and results in SQLite, a device its state in the socket's attachment (16 KB). The only timer is a search forwarded to a runner, which is a call the caller is waiting on.
17. **An exact-text auto-response is free.** `setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping","pong"))` answers without waking the object and adds no duration. The desktop app's keepalive is therefore the plain text `ping`, not a JSON frame.
18. **A Workflow cannot wait on a long call into a Durable Object.** A command takes seconds to minutes; holding an RPC open for it would hold the step, and the object awake. The room returns at once, and when the runner reports it **sends the Workflow an event** (`sendEvent`, the same `wake` the person's answers use); the next advance asks for the result. Nothing waits on a socket.
19. **GitHub's `ubuntu-latest` Node may be older than 22**, and a global `WebSocket` needs 22. The session workflow tests for one (`node -e` on `typeof WebSocket`) and runs `actions/setup-node@v4` for Node 22 only when it is missing, so the common case does not pay for it.

Found while building the preview and the screenshots (section 11):

20. **Workers Custom Domains cannot be wildcards.** "Custom Domains do not support wildcard DNS records", and a hostname must match exactly. A wildcard needs a **Route** (`*.preview.example/*`) on a zone, plus a proxied wildcard DNS record, so the wildcard mode is a route and the single-host cookie mode is the one that can be a Custom Domain ([custom domains](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/)).
21. **Universal SSL covers the apex and one level of subdomain only** (in a full setup). A name two levels down, `<token>.preview.example.com`, would serve no valid certificate without Advanced Certificate Manager. So the preview domain is a registrable domain of its own (`tailzu-preview.app`), and a preview is `<token>.tailzu-preview.app`, one level down ([Universal SSL limitations](https://developers.cloudflare.com/ssl/edge-certificates/universal-ssl/limitations/)).
22. **A DNS label is at most 63 characters**, hence the token: 38 bytes as 61 base32 letters, in one label.
23. **The `/screenshot` request takes `html` *or* `url`**, and `waitForSelector` is an **object** (`{selector, timeout, visible}`), not a string. The binary PNG is the answer (a JSON envelope with the picture is read too). `allowRequestPattern` takes regular expressions as strings. The path is `/browser-run/screenshot` on the product page and `/browser-rendering/screenshot` in the API reference, tried in that order as for `/content`. `gotoOptions.timeout` is 60 s at most ([screenshot endpoint](https://developers.cloudflare.com/browser-run/quick-actions/screenshot-endpoint/)).
24. **The Free plan cannot take the design check**: 10 minutes of browser a day and one Quick Action request every 10 seconds (Paid: 30 a second), checked 2026-10-27 on the [limits page](https://developers.cloudflare.com/browser-run/limits/).
25. **A request in flight keeps a Durable Object from hibernating**, and so does a timer. The preview door's request is held by the room until the runner has sent the whole answer, so a busy preview is a room that is awake (and billed for duration); an idle preview is nothing. Requests in flight are capped at 32 and a response at 10 MB, far under the 32 MiB an RPC may carry (the room hands the door a `Response` over RPC).
26. **A page made from inline HTML has an opaque origin** (`"null"`), which no CSP `frame-ancestors` can name (`*` does not match it either). The viewer used for screenshots therefore omits the directive; it is a second deployment (`viewer/docs/artifact-viewer.md` section 14).

## 9. Verified here, and what needs a real deploy

**Verified locally** (`cd jobs && npx vitest run`, `cd tulmi && npx vitest run`; the Workers tests run inside workerd through `@cloudflare/vitest-plugin`):

* The signature: good, bad, wrong secret, wrong path, changed body, expired, from the future, **replayed** (the real Durable Object), and a call back from the Worker to the VPS's notify route.
* Idempotent start (twice is one instance), events reaching a waiting instance, an event sent before the wait began, a Workflow ending when the job ends.
* **The whole agent loop inside workerd**: plan, edit, runner checks, commit, PR, a wait for an answer, finish, advance by advance with the real orchestrator over the test rig.
* The AgentJob Workflow through a scripted loop: continue, each kind of wait, a wait that times out, a step that throws and is retried, a job that never ends.
* A real project-brain build, full and incremental, inside workerd; the BuildBrain Workflow; the cron calling the ticker and rescuing a job nobody drives.
* `workerSafeFetch`'s rules; the PKCS#1-to-PKCS#8 JWT against WebCrypto; the Cloudflare renderer with a fake `fetch`; the config with `RUNTIME=worker`; the VPS hand-off client (retries, final answers, the failed-job reason) and notify route (signatures, owner rules).
* The live session (section 10): the room's copy (unpacking a tarball, the skip rules, secret files never held or named, the 50 MB cap and `remote`, the staged edits laid over reads, the search's ReDoS cuts, `deleteAll` at the job's end, the six-hour alarm), the runner hub (one-time tickets for the right job, step and lease; a command round trip with a fake runner; the overlay sent with it; idle, needs-you and cap closes), a person's computers online or offline and chosen first, the viewer socket (owner's ticket only) and a mid-task message reaching the model's next turn, all inside workerd. On the VPS side: the minutes ledger and its two lines, the loop's hooks and their order, the routes for the passes and the message, and `run.mjs`'s session mode run by `node` against a fake room.
* The bundle: `wrangler deploy --dry-run --outdir dist` succeeds, its config (compatibility date and flag, both Workflows, the cron, the CPU limit) is read back by the tests, and no Node-only module is in it.

**Needs a live deploy** (nothing here can show these):

* The real Cloudflare Workflows engine: Miniflare's is a faithful local one, but retries after a real crash, `waitForEvent` across days, and `sendEvent` timing under load are only seen live.
* The cron actually firing every minute, and what it costs.
* A real **Supabase from a Worker** (the same PostgREST calls, now from Cloudflare's network), and two real runners racing for one job's claim.
* A **GitHub App JWT signed on Cloudflare** with your actual key file, and GitHub accepting it.
* **Browser Rendering's `/content`** with a real API token, including which of the two paths your account answers.
* **Browser Rendering's `/snapshot`** with a real token: our script running in the page before the HTML and the picture are taken, as its guide says, and a preview page with a strict content policy, which may refuse the script.
* The memory use of a brain build of a real, large repo (section 2).
* That Cloudflare cannot reach the VPS's private network from a Worker (section 6): documented behaviour that is relied on.
* The real model's behaviour is as unproven as it is in local mode (`docs/code-agent.md` section 10).
* **The live session on the real thing** (section 10): a WebSocket upgrade through Cloudflare's edge to the three objects (the tests call the Worker's handler inside workerd, which is the same code but not the same network), a hibernating object waking on a message and on an alarm, `sendEvent` from an object to a Workflow that is in `waitForEvent`, the real cost of a day with a computer online, a real GitHub Actions run connecting back to the room (the Node 22 probe, the cache action, `persist-credentials: false`, the time the first command waits for the runner), the app's presence socket from a real desktop, and the tarball download of a real, large repository inside the five-minute limit.
* The VPS side in cloudflare mode against the deployed Worker: `CODE_JOBS_URL` reachable from the VPS, `PUBLIC_ORIGIN` reachable from Cloudflare, and the push arriving on a phone.
* **The preview on the real thing** (section 11): the wildcard route and DNS record reaching the Worker, a certificate that covers `<token>.<PREVIEW_DOMAIN>`, a dev server (Vite, Next) answering through the room, a 10 MB asset crossing it, the app framing the preview, a request that keeps the room awake for its whole length, and the preview closing by itself after `CODE_PREVIEW_IDLE_SEC`.
* **Browser Rendering's `/screenshot`** with a real token: the `html` host page of an artifact (a sandboxed iframe of the shot viewer, `waitForSelector('#done')`), the preview address as `url`, the cookie mode's redirect, and which of the two paths your account answers.

A suggested first check: make a job on a throwaway repo with a small task, watch `wrangler workflows instances describe`, and answer the first question from the app.


## 10. The live session

The aim is to make the bot work the way a coding agent does: **read, list, glob and grep the real files at once**, and run commands in **one runner kept open for the job**, so a command takes about a second instead of 30 to 60 (a new GitHub Actions run for each one). It exists only with the jobs on the Worker; the VPS in `local` mode behaves as it always has. The desktop app's half is `docs/desktop-runner-session.md`; the agent's tools are in `docs/code-agent.md`; the minutes ledger is in `docs/code-router.md`.

### What was added

| Piece | Where | What it does |
| --- | --- | --- |
| `UserDevices` | Durable Object, one per person (`jobs/src/userDevices.ts`) | Which of the person's computers are online: the desktop app keeps a WebSocket to `wss://<jobs>/v1/devices/connect`. Online **means a socket is open**. `online()`, `capable(projectId)`, `offer`, `cancel` |
| `JobRoom` | Durable Object, one per job (`jobs/src/jobRoom.ts`) | The job's copy of the code (SQLite), the read, list, glob and grep over it, the hub for the one runner, the app's live view, the person's mid-task words |
| Placement | `CloudDesktopProvider` (`jobs/src/desktops.ts`), the router | A **session step** is placed like any step: the person's computer if it is online, else a GitHub Actions run, else paid compute by their rule, else it waits. Nothing about the order changed; the router just now sees the computers |
| The live runner | `jobs/src/live.ts` | The agent's `run` and the files port, answered from the room. Opens the session late, never holds a call open for a command |
| Minutes | `tulmi/src/code/live/minutes.ts`, migration `0031_code_runner_minutes.sql` | The month's GitHub Actions minutes: told at 80%, GitHub not chosen from 95% |
| Runner, GitHub | `runScript.ts`, `workflow.ts` (`renderSessionWorkflow`) | `.tailzu/run.mjs` in session mode: connects out to the room and runs what it sends |
| Runner, desktop | `docs/desktop-runner-session.md` | The same protocol, for the app |

Bindings and migrations (`jobs/wrangler.jsonc`): `NONCES` (`NonceGuard`), `USER_DEVICES` (`UserDevices`) and `ROOMS` (`JobRoom`). Migration tag `v1` made `NonceGuard`; tag **`v2`** makes `UserDevices` and `JobRoom` (`new_sqlite_classes`). A deployed tag is never edited; the next class gets `v3`. All three use SQLite storage.

### The three doors (all on the Worker, `jobs/src/http.ts`)

| Door | Ticket | Made by |
| --- | --- | --- |
| `GET /v1/devices/connect` | `device` | the VPS: `POST /v1/code/runner/ticket {deviceId}` for a signed-in person |
| `GET /v1/rooms/<jobId>/runner` | `runner` | the Worker itself, when a session step is placed; handed to the runner in the step (`.tailzu/step.json` on GitHub, the offer for a PC) |
| `GET /v1/rooms/<jobId>/watch` | `viewer` | the VPS: `POST /v1/code/jobs/:id/live` for the job's **owner** |
| `POST /v1/message` | a signed call, like `/v1/event` | the VPS: `POST /v1/code/jobs/:id/message` |

A **ticket** is `t1.<claims>.<HMAC-SHA256>` made with `CODE_JOBS_SECRET` over a label of its own, so it cannot be mistaken for the signature of a call between the VPS and the Worker, and a ticket of one kind is refused where another is wanted. Device and viewer tickets last **2 minutes** and work **once** (the nonce goes to the same `NonceGuard` the signed calls use); a runner ticket lasts **15 minutes**, works once (the room remembers the nonce), and is made for one **job, step and lease epoch**: a ticket for an earlier lease is refused, and a later lease of the same step takes the session over. Nothing logs a ticket or puts one in an error.

### A job's copy of the code

On the first read, list, glob or grep, the Worker mints a **read-only, one-repository** token (the same `runnerAccess` a PC is given: it can never write) and the room downloads the tarball of the job's branch head and unpacks it **while it streams** (`tulmi/src/code/live/unpack.ts`), into `files(path, sha, size, content, mtime)` and `skipped(path, size, reason)`.

* **What is held** follows the project brain's snapshot rules (`rules.ts`): not vendored folders, lockfiles, generated or minified files, binaries, anything over 512 KB, or empty files. These are still **listed** by name and reason, so `list_dir` and `glob` show the folder as it is and a read of one is answered from GitHub.
* **Secret files are never held, and never named**: `.env`, keys, certificates, credentials files. (`.env.example` is held with only the *names* of its variables.) A listing that named `.env` would only tell a model there is something to go looking for.
* **At most 50 MB** of text and 20,000 files. Over that the room is `remote`: it holds nothing, grep and glob are answered by the **runner** (`git grep`, `git ls-files`), read and list come from GitHub's API.
* The agent's **staged edits** are given to the room whenever they change, and laid over every read, list, glob and grep, so the model sees its own work. A file it deleted is gone from the room's answers. A commit throws the copy away; the next need makes it again at the new head.
* **We never keep a person's code.** `deleteAll` runs when the job ends (the loop calls `endJob`, and the Workflow's cleanup step calls it again if the job was stopped or failed), and an **alarm deletes a copy nobody has touched for six hours**.
* **The tools**: `read` (numbered lines, capped), `list`, `glob` (most recently changed first, at most 500), `grep` (ripgrep's output: `path:line:text`, context lines `path-line-text`, `--` between groups, `ignoreCase`, `filesOnly`, a path or glob scope, at most 500 matches). Plain RPC methods over SQLite; no model, no network. Search safety is in section 8, items 12 to 14: a pattern is refused if its shape is dangerous, and a time budget and a work budget cut a search short with `partial: true`.
* If the room is down, not ready, or cannot hold the repo, **the tools use GitHub's API exactly as before**. Nothing about the live session can fail a job.

### The runner and the session's rules

The agent's `run` asks the room (`queueExec`), which returns **at once**. The first time, there is no runner: the Worker asks the router for a **session step** (one step, one command, the mark `tailzu:live-session`) which is placed as above and gives the runner a ticket. The runner connects out to the room (no inbound port), says hello, and the room sends the command **with the staged edits (the overlay)**, takes the output a line at a time, and when the runner says `done` keeps the result and **sends the job's Workflow an event** (section 8, item 18). The Workflow comes back, asks for the result, and has the exit code, the tail of the output (8 KB, scanned for secrets) and the duration.

| Rule | Value | Where |
| --- | --- | --- |
| Opened late | not at the start of the job; when the first command needs it. Reads and searches never open one | the live runner |
| Closed when idle | `CODE_SESSION_IDLE_SEC` (120) without a command: an **alarm** | the room |
| Closed before the person is asked anything | always: the loop closes the session before `needs_you` | the loop (`park`) |
| Closed at the job's end | before the job is finished, because a job cannot be done with a step out | the loop (`finish`, `failed`) |
| A cap per job | `CODE_SESSION_MAX_MIN` (20) minutes of session in all. It is also the GitHub workflow's `timeout-minutes` (+1), so GitHub stops a forgotten run as a last resort | the room's alarm, `workflow.ts` |
| A command after the cap | goes the old way: a step of its own through the router | the live runner |
| A command that cannot be a session command | a scaffold (`keepChanges: true`: the server commits what it changed) goes the old way too | the live runner |

If no runner connects in time (the room's alarm tells the Workflow), or the router finds no place for the session in the time the agent will wait, the command is dropped and the agent is told no computer was free, which is what the old step path says too, and the job waits or asks about paid compute as it always did. A runner that drops loses the command in flight (the agent is told the session ended before it finished, and can ask again, which opens a new session) and the session is closed. The step's lease is the router's usual one: a computer that goes quiet loses it and the step moves.

**Commands run in a checkout that is reset between commands**: tracked files restored and the files the last overlay made removed, so each command sees "the branch plus the staged edits"; `node_modules`, caches and build output are kept, which is what makes the second command fast. The checkout is made with `persist-credentials: false`, so **no token that can write is on the machine**, and the commands cannot see the way to ask GitHub for an identity.

**Output is scrubbed three times**: by the runner before it sends a line (`redact`, a private key held back from its first line to its last), by the room before it keeps or shows it, and by the agent before it is written into a checkpoint. A tool's name and a few words about it, and the first line of its result, are what the app's live view gets, scrubbed too; never a file's contents.

### GitHub Actions in session mode

The same three files on the throwaway `tailzu-run/` branch (`docs/code-router.md`), with the session's workflow: a **shallow** checkout (`fetch-depth: 1`) with `persist-credentials: false`; Node 22 only when the runner lacks a global `WebSocket` (section 8, item 19); the same dependency caches; `timeout-minutes` = the job's cap + 1. `step.json` carries `commands: ["tailzu:live-session"]`, `discard: true` and a `session` ({ url, ticket, idleSec, maxSec }). `run.mjs` does not run `commands`: it connects to the room, runs what it is sent one at a time (a time limit for each command, output streamed with secrets removed, `grep`/`glob` by `git` for a repo too big for the room), and leaves when the room closes, when the room has been silent for the idle time plus a 90-second grace *between commands*, or when the socket drops. Then it reports the step with the OIDC identity token, as any step does, with the minutes the session lasted. It sends no files back: a session's changes are the agent's staged edits, committed by the server.

The ticket sits in `step.json` on a branch in the person's **own** repository for the few minutes it exists. It opens one connection, once, to a room that is waiting for exactly that step, and the room hands a runner nothing but commands to run on the runner's own machine. That is the reason it is worth so little.

### The month's GitHub minutes

A live session keeps a runner open for a whole job, so Tailzu **counts the minutes it uses** (`code_runner_minutes`, migration `0031`; `code_add_runner_minutes` adds them and says whether *this* call took the month over the line, in one SQL call, so two results arriving together tell the person once):

* **80%** of `CODE_ACTIONS_MONTHLY_MIN` (2,000 by default, a free plan's): the person is told, **once** for the month (`minutes_low`, push `code_minutes_low`).
* **95%**: placement **stops choosing GitHub's computers** until the month turns over. The step falls through to the next place (their own computer, paid compute by their rule, or waiting), as it does when GitHub is used up.
* **A public repo's minutes are not counted**, because GitHub does not meter them.
* The count placement uses is the larger of this ledger and the older `code_compute_usage.github_minutes`, so starting to count in the middle of a month gives no fresh allowance.

### Costs

Idle is free: every socket is accepted with the Hibernation API (`ctx.acceptWebSocket`), so a computer that is online and quiet, or a runner or an app that is connected and waiting, costs **no duration** and its keepalive is answered by the runtime for free. What costs money, by the prices in section 7 (checked 2026-10-27):

* **Requests.** A connection is one request; each of the agent's tool calls into a room is one (an RPC); each message the runner sends is 1/20 of one. A job with a hundred tool calls and a few thousand output lines is on the order of a hundred and fifty requests: a few thousandths of a cent at $0.15 per million. A computer online all day is one request for the connection plus its `state` frames, a handful.
* **Duration** is only while an object is running: a copy being made (seconds, up to the five-minute limit: at most 38 GB-s, which is 0.5 cent only after the 400,000 included), a search, a command's bookkeeping. Waiting for the runner or the person is hibernation, which is free.
* **SQLite rows written** are the copy: one per file, and the same again when it is deleted (a delete is a write). A repo of 5,000 files is about 10,000 rows a job, so the 50 million included covers about 5,000 jobs a month and the rest is a cent per job. **Storage** is held for hours, not months.
* **GitHub Actions minutes** are the one real cost of a live session, and they are the person's own allowance, not ours. A job can use at most `CODE_SESSION_MAX_MIN` of them plus about a minute to start, so a free plan's 2,000 minutes cover on the order of ninety jobs that use all of it. Most jobs use far less: the session closes after two quiet minutes. A person whose computer is online uses none.

### Failures that are not failures

| What happens | What the person sees |
| --- | --- |
| The room cannot be reached or made | nothing: reads and searches use GitHub's API, commands use the old step path |
| No computer takes the session in time | what they saw before this existed: the job waits for a computer, or asks about paid compute |
| The runner's socket drops mid-command | nothing: the agent is told that command was lost and asks again, which opens a new session |
| The app's live view cannot connect | nothing about the job changes; the view is a window |
| A message the person sent could not be handed over | `502 unreachable`: "so it did not get your message" |
| `CODE_LIVE_SESSION=false`, or no `CODE_JOBS_URL` on the Worker | the Worker runs exactly as before this section |

### Switching it on

1. Run `0031_code_runner_minutes.sql`.
2. Set `CODE_JOBS_URL` in `jobs/wrangler.jsonc` to the Worker's own address, and deploy (this creates `UserDevices` and `JobRoom`, migration `v2`).
3. Nothing to change on the VPS beyond the three variables of section 4: the live settings default to on. Restart it.
4. Update the desktop app to speak `docs/desktop-runner-session.md`. Until then, jobs use GitHub's computers for sessions and the old step path for the rest.

## 11. The preview

The agent's design round (`docs/artifacts.md` section 11) needs to **look at the app it built**. The project's own dev server (`npm run dev`) is started on the job's runner, which is already connected to the job's room, and the Worker shows it at an address in a browser. Nothing is opened on the runner's machine: the browser's requests go to the Worker, the Worker passes each one to the runner **over the runner's own WebSocket** (the `http` frame, `docs/desktop-runner-session.md` section 5), and the runner makes it on `127.0.0.1` and sends the answer back in pieces.

```
 browser / Browser Rendering          jobs Worker                                 runner (GitHub Actions or the person's PC)
 GET https://<token>.<domain>/  ──▶  index.ts: host says "preview"
                                      previewDoor.ts: read the token, no object woken
                                      JobRoom.previewHttp ─ http frame ─────────▶  fetch http://127.0.0.1:<port>/ (the dev server)
                                      ◀────────────── res, res-data…, last ───────  head, then the body in 192 KB pieces
 ◀── the page, with the door's headers
```

### The address, and why it is on another site

The preview runs the person's project code, so it must not share a site with the app or with this API: a cookie set for the parent domain would reach it, and its scripts could talk to a page of the app. The Worker checks this when it starts (`guardSite`): a `PREVIEW_DOMAIN` or `PREVIEW_HOST` that shares a registrable domain with `CODE_JOBS_URL`, `PUBLIC_ORIGIN` or an origin in `PREVIEW_PARENT_ORIGINS` is **taken out and said once in the log**, and previews are off. Two ways to give it an address:

| | Wildcard mode (`PREVIEW_DOMAIN`) | Cookie mode (`PREVIEW_HOST`) |
| --- | --- | --- |
| Address | `https://<token>.tailzu-preview.app/` | `https://preview.tailzu-preview.app/p/<token>/` |
| Origin | one per preview: absolute paths (`/src/main.tsx`, `/@vite/client`) just work and one preview cannot read another's cookies | one for all previews: the first visit sets a **host-only, HttpOnly, Secure, SameSite=Lax** cookie (`tzpv`) and redirects to `/`; later root-relative requests are routed by the cookie |
| Setup | a **Route** `*.tailzu-preview.app/*` (Custom Domains cannot be wildcards) and a **proxied wildcard DNS record**, e.g. `AAAA * 100::`, in a zone of that domain. The certificate is Universal SSL's only if the preview domain is itself a registrable domain (one level down) | a Custom Domain on one host (`"custom_domain": true`), which makes its certificate |
| Use it | when you can add a domain | when you cannot add a wildcard. Previews of one person's own jobs share an origin: acceptable for that, not for strangers |

`PREVIEW_DOMAIN` wins when both are set. `jobs/wrangler.jsonc` has the routes commented in; add them when you choose. No other host changes: a request to the API's host goes to the API as before, and the preview's host is told apart **before** the path is looked at (`index.ts`).

### The token

The address is made of a token: `jobId (16 bytes) · nonce (6 random bytes) · expires (4 bytes) · HMAC-SHA256 (12 bytes)` as 61 base32 letters, signed with `CODE_JOBS_SECRET` under a label of its own (`tailzu-preview-v1`), so it cannot be taken for a call or a ticket. The Worker checks the signature and the expiry **without waking any object**, so a scanner trying names under the preview domain costs nothing. The **room** then checks the nonce is the one it made for this preview (a token of an earlier preview of the same job is refused), that the preview is open and ready, and that it was made for the job's owner. The token **expires with the session**: at the end of the job's session minutes (`CODE_SESSION_MAX_MIN`), never later. It is handed only to the owner: the live view's `preview-ready {url}` event goes to the owner's socket, `previewStatus` is for the agent's own loop, and nothing logs a token, an address, a header or a body.

### What the door does with a request (`jobs/src/previewDoor.ts`)

1. Only the methods a browser sends; **an upgrade is refused with 426**: there are no WebSockets through a preview, so a dev server's hot reload does not work, and the page is reloaded to see a change (the agent's design round loads once per look, so it needs none).
2. The token is read; a bad one is a plain 404 with no object woken.
3. The body is read, **at most 1 MB**.
4. The room is asked. It allows 32 requests in flight (`503 preview_busy`), a request lasts 55 s at most (`504`), a response is at most 10 MB (`502 preview_too_large`), the runner failing to reach the dev server is `502`.
5. The answer gets the door's headers: `cache-control: no-store`, `nosniff`, `referrer-policy: no-referrer`, `x-robots-tag: noindex`, a restrictive `permissions-policy`, and a CSP of `frame-ancestors <PREVIEW_PARENT_ORIGINS>`, so only the app can show it. A CSP the project sent stays, minus its own `frame-ancestors`; `X-Frame-Options` is dropped (it would stop the app); a `Set-Cookie` loses its `Domain`; a redirect to `localhost:<port>` becomes a root-relative one; the routing cookie is never passed to the project; `Origin` and `Referer` are rewritten to the dev server's own (a dev server that checks them would otherwise refuse the public address) and the public host is given in `X-Forwarded-*`.

### How long it lives (the idle rule)

* It starts when the agent asks (`JobRoom.startPreview`): the runner gets the staged edits laid over the checkout (as for any command), runs `prepare` (the install) if there is no `node_modules`, starts the dev command with `HOST=127.0.0.1`, `PORT`, `BROWSER=none`, reads the port from its output if none was given, and answers when the server responds. A command that is **not** the preview's (an `exec`) takes the checkout back and ends the preview, so the next look starts a fresh one.
* A preview counts as **session activity only while requests arrive**. It holds the session open (the session would otherwise close after `CODE_SESSION_IDLE_SEC` of no commands, 120 s), and **closes after `CODE_PREVIEW_IDLE_SEC`** (default 300 s) with no request, and the session's own idle clock then starts from that last request. The room writes "the preview was used" at most every 5 s, not once per asset.
* It is always **inside the job's minute cap** (`CODE_SESSION_MAX_MIN`, 20): the cap closes the preview with the session, and the token has stopped working by then. A runner on GitHub Actions is a person's minutes, so the preview is part of what `CODE_SESSION_MAX_MIN` already limits.
* It closes when the agent is done with it, when the runner drops, when the dev server exits, when the job ends. Requests in flight get a `502` in words; the live view gets `preview-closed {reason}`.

### The settings

| Setting | Default | |
| --- | --- | --- |
| `PREVIEW_DOMAIN` | blank | wildcard mode, the registrable domain whose subdomains are previews |
| `PREVIEW_HOST` | blank | cookie mode, one host. Blank and blank: **previews are off** and nothing else changes |
| `PREVIEW_PARENT_ORIGINS` | `https://x0bot.com,https://www.x0bot.com,https://tailzu.space,https://www.tailzu.space` | the app's origins, which alone may frame a preview |
| `CODE_PREVIEW_IDLE_SEC` | 300 | no request for this long closes the preview (10 to 3600) |
| `CODE_DESIGN_CHECK` | true | `false` skips the agent's design round altogether |
| `ARTIFACTS`, `WEB_BROWSER=cloudflare`, `ARTIFACT_SHOT_VIEWER_URL` | off, `none`, blank | the design round also needs these (`docs/artifacts.md` section 11) |

### Switching it on

**The short way (cookie mode).** With a domain in the same Cloudflare account that is neither the app's nor the API's, on the server:

```
./deploy/set-env.sh PREVIEW_HOST=preview.<that domain> && ./deploy/cloudflare.sh
```

`cloudflare.sh` hands the Worker `PREVIEW_HOST`, `PREVIEW_DOMAIN`, `PREVIEW_PARENT_ORIGINS`, `ARTIFACTS`, `ARTIFACT_SHOT_VIEWER_URL`, `CODE_SCREENS`,
`CODE_DESIGN_CHECK` and `CODE_PROJECT_MAP_FILES` from the server's env file (what is not there keeps the value in `jobs/wrangler.jsonc`), and makes the host
or the route. With no preview the real screens, the design round and the look at each language (`docs/localize.md` section 5) are all skipped.

By hand:

1. Pick a **registrable domain of its own** for previews (not a subdomain of the app's or the API's) and add it to Cloudflare as a zone.
2. Wildcard mode: add the proxied wildcard record (`AAAA * 100::`) and the route `*.<domain>/*` for the zone in `jobs/wrangler.jsonc` (`routes`), set `PREVIEW_DOMAIN`. Cookie mode: a Custom Domain on `preview.<domain>`, set `PREVIEW_HOST`.
3. `PREVIEW_PARENT_ORIGINS` is the app's origin(s). `ARTIFACTS=true` and `ARTIFACT_SHOT_VIEWER_URL` (the second viewer, `viewer/docs/artifact-viewer.md` section 14) for the design round; `WEB_BROWSER=cloudflare` for the shots.
4. `npx wrangler deploy`. Check: a job built from an approved design gets `preview-ready {url}` on its live view; opening the address shows the app; it stops answering `CODE_PREVIEW_IDLE_SEC` after the last request.

Tests: `jobs/test/preview.test.ts` (the door, the token, the room's state machine and idle rule, in workerd against a fake runner), `tulmi/tests/code-live-preview.test.ts` (the token, the site guard, the frames and the header rules) and `code-live-preview-runner.test.ts` (`run.mjs` against a real dev server).

## 12. Real screens

A job that changed what people see keeps real screenshots of it, which show in its report and on the Shipped screen.

**When it runs.** All of these must hold:
- the checks passed;
- the job was not built from a design (that has its own round);
- a staged file is one people see (a component, a page, a template or a stylesheet);
- the project is a web app with a dev script;
- previews are set up (section 11).

A job that put the app into other languages has it whatever files it changed.

**How it runs** (`tulmi/src/code/agent/screens.ts`), stage by stage, each stage saved:
1. Open the runner with the staged edits laid.
2. Start the dev server behind the preview door (section 11).
3. Wait for it to answer.
4. Shoot the changed page with Browser Rendering, at phone and computer sizes (phone only for a phone-first app).
5. **The floor**: read the same page through Browser Rendering's content endpoint (`web/browser/cloudflare.ts`, the `read` dep) and check the things a page needs whatever its design says — `docs/code-agent.md` section 4e. Free, no model, and silent when the page can't be read.
6. **Each language**, for a job that put the app into others: its words in the running pages, measured at both sizes (the `inPage` dep, `/snapshot`), and a picture of it — `docs/localize.md` section 5.

No model is asked, and the round never holds the commit. When it can't run, the report says why in one sentence ("No real screens: ...").

**Where the pictures go.** They are kept in the `SHOTS` R2 bucket (`x0-job-shots`) under `u/<user>/jobs/<job>/<shot>.png`. This Worker answers their links:

    GET /v1/code/shots/<user>/<job>/<shot>?exp=&sig=

- **The signature is the only key.** No session is needed, so the app's images and Xode's pages both load the link.
- **What it is signed for:** exactly that owner, job and picture, with `ARTIFACT_SHOT_SECRET`, or `CODE_JOBS_SECRET` when that isn't set.
- **How long it works:** 7 days.
- **Where links are made:** the VPS signs them when a job is read (`GET /v1/code/jobs/:id`, `report.shots[].url`), on `CODE_JOBS_URL`.

**Switching it off.** Set `CODE_SCREENS=false`. Without Browser Rendering or the bucket, the round is skipped and the report says so.

## 13. X0's cloud runner

A container per job (Cloudflare Containers), for when the person's computer is off and their GitHub minutes are used up.

**Where it fits.** It is the job router's "paid" place: Xode tries the person's computers, then GitHub's, and only then this one (`jobs/src/containers.ts` `CloudContainerProvider`).

**What it takes.** Live sessions only, which is how the agent runs on Cloudflare. Classic steps stay with a computer or GitHub.

**Price.** `CODE_CLOUD_PAISE_PER_MIN` per minute, rounded up per run.
- **0, the default, is free.** A place that costs nothing is taken without the person's paid-compute rule or their yes (`code/jobs/placement.ts`).
- **A price above 0** goes through the rule and the yes like any paid place.
- **Turning it off:** `CODE_CLOUD_RUNNER=false`.

**How one run goes:**
1. The router asks for the step's offer. This is the same offer a person's PC gets: the repo, a read-only token for that one repo (or a one-time download link), and the session's ticket.
2. The job's `XodeRunner` Durable Object starts the container with the offer in `X0_STEP`.
3. The container (`jobs/container`: Node 22 and git) fetches the code at the step's commit into a git checkout. The token is used once, in the fetch URL, and written nowhere.
4. It runs `run.mjs`, the same session script GitHub's computers run (written from `RUN_MJS` by `tulmi/scripts/write-container-runner.ts`; a test fails while they differ). It says `kind: "container"` in its hello.
5. When the room closes the session, the container exits.
6. The Durable Object reports the step from the exit code and the minutes (`onStop`, then `submitResult(..., "paid")`).

**Limits.**
- Instance type `standard-2` (1 vCPU, 6 GiB memory, 12 GB disk), at most 10 containers at once.
- A container nothing talks to is reaped after 2 hours. The session's own idle and maximum times end it long before that.

**Checked here, end to end, in Docker.** The image builds. Against a stand-in room, the container fetched a project, joined with its ticket as "container", ran the commands and streamed their output, and exited 0 when told to close.

**Not checked yet:** the real rollout on Cloudflare (the deploy below).

**Deploy.** One command on the server, which reads everything from `tulmi/.env` and prints no key:

    ssh root@91.108.104.168 'cd ~/tulmi && git pull --ff-only && ./deploy/cloudflare.sh'
    ssh root@91.108.104.168 'cd ~/tulmi && SWITCH=1 ./deploy/cloudflare.sh'     # when the first run says all PASS: jobs move to Cloudflare
    ssh root@91.108.104.168 'cd ~/tulmi && BACK=1 ./deploy/cloudflare.sh'       # back to the server

The first command:
- makes the shared secret if the env file has none;
- installs Node if the server has none;
- creates the `x0-job-shots` bucket;
- deploys the Worker with the server's own settings and builds the runner's image with Docker;
- hands the Worker its secrets from the env file through a root-only temporary file, deleted at once;
- checks `/v1/health`.

It needs two lines in the env file: `CLOUDFLARE_DEPLOY_TOKEN` (an API token from the "Edit Cloudflare Workers" template) and `CLOUDFLARE_ACCOUNT_ID`.
