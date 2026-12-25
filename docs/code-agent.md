# The Code bot's agent loop: layer 8

Layers 1 to 7 are the parts (`docs/code-brain.md`: which model, what it costs; `docs/code-project-brain.md`: what the bot knows about a repo; `docs/web-search.md`; `docs/code-work.md`: locate, plan, the work log, libraries, new projects) and the environment router (`docs/code-router.md`: where a command runs, leases, the policy's commit). **Layer 8 is the worker that ties them together.** A person says "fix this" in the app; a server finds where it belongs, plans it, does it with a model and tools, checks it against what the project was before, commits it through the policy, opens a pull request and says what it did, spending the budget it was given and stopping to ask whenever it has to.

It is `tulmi/src/code/agent/`. A big goal is worked by a lead and its helpers instead of one job (`tulmi/src/code/team/`, `docs/code-team.md`). No npm dependency was added. By default it runs inside the API server; with `CODE_JOBS_MODE=cloudflare` the same loop runs on a Cloudflare Workflow instead (section 12, `docs/cloudflare-jobs.md`). The clock, the sleep, the model, the network, the runner and every store come in through `AgentDeps` (`deps.ts`), so the whole loop runs offline in the tests (`tests/code-agent-*.test.ts`, over `tests/agent-rig.ts`).

```
tulmi/src/code/agent/
  types.ts         the phases, AgentState (kept in the job's checkpoint), the numbers that bound the loop
  changeset.ts     the staged edits, and every refusal made before anything is staged
  checks.ts        the project's checks in one runner step, and reading what each said
  context.ts       what the model is shown each turn: compact, capped, data fenced
  tools.ts         read_file ... done: what each tool really does
  runner.ts        the runner port, and the environment router behind it
  report.ts        the commit message, the pull request body, the final report
  surface.ts       what the change took away: the exported names and routes of the files it touched, before against after
  review.ts        one job's change, read by a model of another family before the pull request is marked ready (role code_review)
  scope.ts         the files a change touched that its task never pointed at: said to the model once, then reported
  layers.ts        a localize job too big for one commit: committed in parts on its branch, and the work goes on (docs/localize.md)
  run.ts           one run of the loop: the state, the claim it writes through, the ways it stops
  phases.ts        prepare ... report, each a function over a Run that can be entered again
  loop.ts          the driver (runLoop), the single-advance entry (advanceLoop), and the budget stop
  orchestrator.ts  the worker: claims, checkpoints, concurrency, the person's word, rewind, the project's settings
  merge.ts         the merge phase (a PR-care job for a conflict): the default branch merged in on a runner, judged, resolved by the model
  rewind.ts        the rewind points (the staged edits after each step) and the files of a revert commit
  settings.ts      how a project's jobs are worked: free-form (the default) or guided, "always show me the plan first", and lead and helpers (auto, on, off)
  index.ts         createAgent(): wired from the Code object and the job router
```

## 1. The phases

```
prepare ──┬─ a question, research, a library to find ─────────────────────────────┐
          │                                                                        ▼
          ├─ an empty repo ─► new_project ──► (the first milestone, as below) ─► plan
          │                   intake ► spec ► PLAN.md committed ► starter step
          │
          └─ otherwise ─► baseline ─► locate ─► plan ─► work ─► verify ─► [design | screens] ─► commit ─► pr ─► report ─► done
                                        │         │       ▲        │             │
                                  needs_you  needs_you    └─ fix ──┘             └─ major differences: back to work (2 rounds at most)
                               (which file?)  (the OK)   (3 rounds at most)
```

| Phase | What it does | Where it can stop |
| --- | --- | --- |
| `prepare` | Brings the project brain up to the default branch, classifies the request (`brain/classify.ts`), notes whether the repo is empty. | |
| `new_project` | Empty repo only. **Intake**: at most five questions the person's words do not answer, one at a time. **Spec** and **PLAN.md** (`newproject/`). PLAN.md (and the starter's template files, if the stack has any) is **committed** through the workspace as the first commit. The stack's **official starter** is emitted as one runner step (`create-next-app` and the like) whose changes are kept and committed by the server. Then the first milestone is rewritten as the task and the job goes on to `plan` as an ordinary task on a project that now has files. | a question (`needs_you`); no computer for the starter: asks "Try again" or "Skip the setup" |
| `baseline` | The project's own checks (install, typecheck, lint, test, build), run once on the untouched branch in **one** runner step, each with its own exit code and the names of what fails (`checks.ts`). Recorded on the brain with the commit they were run at, and reused for a week while the default branch has not moved. **Unknown** if they cannot be run (no checks found, no computer free, the branch already has commits, unreadable output): the job goes on, says so, and the pull request stays a draft. | |
| `locate` | `work/locate.ts`. Sure enough: no model. Unsure: a question with labelled options, asked **once**. | a question (`needs_you`) |
| `plan` | `work/plan.ts`. Then the policy is asked in advance what the commit this plan leads to would do (`decide`). A standing "never" ends the job with the reason. **THE TASK IS THE PERMISSION:** a plan does not wait merely for being risky — the person asked for the work, and what the job then does on its own branch is free (`policy.ts`). It waits when the **policy** asks about part of it (a path outside the branch, a workflow file, something that looks like a secret) or when the person has asked to see every plan first (`planFirst`). | the OK (`needs_you`) |
| `split` | **Only for a big goal** (a plan over 12 files or 3 features, a goal over several projects, or the person asked; never a small task): the job becomes a **lead**. The `team_split` role splits the work into parts with disjoint file ownership; code validates them (an overlap is refused and asked again, three rounds at most). A split that cannot be made right leaves the job to do the work itself. `docs/code-team.md` | the budget cannot pay a team (`needs_you`, `budget`) |
| `team` | The lead's loop over its helpers: it builds part 0 (the shared contracts) first, then starts helpers (child jobs, three at once by default), has each part reviewed by a model of another family (two fix rounds at most), merges the parts in dependency order, and then runs `verify` on the whole branch. One pull request at the end. `docs/code-team.md` | a part's money, a helper's question (shown as a `blocked` part) |
| `work` | A model with tools (section 3), one turn at a time. Every edit is **staged**, never written. After a round that changed code, the tests covering the changed files are run while the edit is still in front of the model, when that is nearly free (section 4a), and what it touched beyond the task is noted once (section 4c). | a question from the model; the budget |
| `verify` | The plan's checks (the affected tests first, then typecheck and lint) run in one runner step **with the staged edits laid over a fresh checkout**; the result is compared to the baseline (`work/findings.ts compareToBaseline`). What this change broke goes back to `work` as a fix round, with the failing output in front of the model. Three rounds at most, then the job stops with a report and **nothing committed**. A check that was already failing is **flagged and does not block**. Once the checks pass, what the change took away is read (section 4b, `surface.ts`). | |
| `design` | **Only for a job built from an approved design** (`AgentState.spec`, `docs/artifacts.md` sections 6 and 11), and only if `CODE_DESIGN_CHECK` is on. After the checks pass and before the commit: start the project's dev server on the runner (the preview, `docs/cloudflare-jobs.md` section 11), open the route the design is for, shoot it and the approved design at mobile and desktop, and compare (a cheap pixel gate first, the vision tier only if they differ, metered in the job's budget). **Major** differences send the job back to `work` with the differences and the fix hints in front of the model, **twice at most**, and the checks run again before the next look. After the last round one more look is taken and what still differs is **reported**. It **never blocks the commit**: no live runner, not a web app, no `dev` script, a dev server that will not start, no browser or shot viewer, a budget too small (about 240 paise), a failed shot, a model with no usable answer: the round is skipped with one sentence for the report and the job goes on. Its stages are saved one by one, so a restart or a wait resumes it without doing anything twice | |
| `screens` (and back) | A page measured wrong sends the job back to `work` once or twice to fix it, then measures again (section 4g). | |
| `screens` | **Only for a job that changed what people see** and was *not* built from a design, and only if `CODE_SCREENS` is on. Runs the project's dev server on the runner with the staged edits laid, opens the page the change shows on, and keeps **real screenshots** of it at the project's sizes for the report (`screens.ts`; `docs/cloudflare-jobs.md` section 12). No model is asked and nothing is compared: these are the pictures, not a judgement. While the app is up, **the floor** is checked on the page the browser drew (section 4e). Like the design round it **never blocks the commit**: no runner, no `dev` script, no browser, a failed shot, and the round ends with one sentence for the report ("No real screens: ..."). A job that put the app into other languages always has it, and each language is measured in the running pages (`fit.ts`; `docs/localize.md` section 5). | |
| `work` (what it is shown) | For a job on files people see, the task message also carries **what the project already looks like** (section 4d-ii) and **the floor** (section 4e). Both are stable, so a cache keeps them free after the first turn, and both are absent for work nobody sees. | |
| `commit` | The **server** commits all the staged edits at once through `workspace().commit`, so the policy, the secret scan, the Blip author and the co-author trailer always apply. If the policy asks, the job waits for the person's OK; if it says never, the job stops with the reason. | the OK (`needs_you`) |
| `pr` | A draft pull request: the plan, the checks, what was already broken, the **whole work log** (`worklogMarkdown`) and the findings. Taken out of draft **only when the checks ran and found nothing this change broke, and another model found nothing bad enough to hold it** (section 4d), and only if the policy allows it (a standing permission, or the person's yes). | the OK to mark it ready |
| `report` | What changed, the PR link, the checks, the findings, **"already broken before Tailzu" as its own list**, the cost in rupees and what to do next. The job is finished through the router, which pushes `job_done`. | |

A job that changes nothing (a question, "nothing needed changing") skips `verify`, `design`, `commit` and `pr`: the model's summary is the report. A job with no design to match skips `design`; its phase list is otherwise the same.

Two jobs take other roads through this table. A **free-form** job (section 14) goes from `baseline` straight to `work`, with no `locate` and, unless the person asked to see the plan first, no `plan`. A **PR-care job for a conflict** (`docs/pr-care.md` section 5) has a `merge` phase after `baseline`: a runner merges the default branch into the branch, the model judges which files clash and resolves them in `work`, and `commit` makes a **merge commit with two parents** instead of an ordinary one; its `pr` is the existing pull request, which is not rewritten.

A third road is **lead and helpers** (`docs/code-team.md`): after `plan`, a big goal goes to `split` and `team` instead of `work`. The lead builds the shared contracts (part 0) in `work`, the helpers are child jobs that start at `work` with their part's plan and a guard that refuses any edit outside the files their part owns, and the lead's `verify`, `commit` (only for part 0 and the final fixes; the parts arrive as server-side merge commits), `pr` and `report` then cover the whole team's work.

**Verify comes first, and the commit checks it.** What is committed must be exactly what the checks passed. `verify` writes a digest of the staged edits it passed (`AgentState.verified`) and `commitStaged` refuses any other: edits that were never verified, or that changed after they were, throw `Unverified` before GitHub is asked for anything. No order of phases, no model turn and no restart can commit edits the checks have not seen. (A merge commit is verified the same way, with the project's own typecheck, lint, test and build run on the merged result.)

## 2. Who runs a job, and what a restart does

**One runner per job.** A job made through `POST /v1/code/jobs` on a server that has the agent is an **agent job**. It is driven by whoever holds its **claim**: `agent_holder`, `agent_epoch` and `agent_expires_at` on the job (migration `0030_code_agent.sql`), separate from the step lease the router keeps.

* A server claims a job with one compare-and-set (`casJob`): the epoch must still be what it read, the job in a state it can be claimed in, and nobody's time on the claim left. Two servers reading the same job both try; one wins. The epoch goes up by one.
* **Every write the loop makes carries the epoch** (`claimFor` in `orchestrator.ts`). A server that went quiet and was replaced finds its next write turned away (`LostClaim`) and stops. So a slow server cannot undo what the new one did.
* The claim lasts **two minutes**, renewed by a heartbeat every 40 seconds and on every save. The **ticker** (every 15 seconds, the same one as the router's, `code/jobs/ticker.ts`) hands back a claim that ran out (the epoch goes up, which fences the old holder for good) and any server's next poll claims the job.
* At most **`CODE_AGENT_CONCURRENCY`** (4) jobs run at once on a server; the rest wait their turn in the database, oldest first.
* A server that is shutting down stops its loops and lets go of its claims, so another takes the jobs up at once.

**Checkpoints.** The agent's whole state (`AgentState`: phase, plan, located files, **the staged changeset**, the last turns of the conversation, what the checks said, the commits made, the pull request, what it waits for) is written into the job's checkpoint (`checkpoint.agent`) **after every model turn and every tool call**. When a server dies, the next one reads it and carries on:

| It died while | The next server |
| --- | --- |
| the model was thinking | asks again for that turn (the turn it was in is not in the state) |
| a tool call of a turn was done and the next not | runs the calls that have no result yet; a call already answered is not run again, so **an edit is never made twice** (and a call's id keeps it out of the work log twice). A run of looks answered side by side (section 3) is saved once, when the run is done, so a death in the middle asks them all again, which changes nothing |
| a runner step was out | **adopts** it (`state.run`: the step's index and commands), whether it has finished or not, instead of asking for another |
| the commit was being made | looks at the branch: if every staged file is already there as staged, the commit was made and is **not made again**; if the branch moved, stops rather than commit over someone's work |
| the pull request was opened | `openDraftPr` finds the open one and its description is updated |

A loop that fails on something unexpected (GitHub down, a bug) is not the person's: the claim is let go with a wait that doubles (15 seconds, then 30), and the third time running the job is failed with a plain reason.

## 3. The tools

`read_file`, `list_dir`, `grep`, `glob`, `search_code`, `edit_file`, `write_file`, `delete_file`, `run`, `web_search`, `read_page`, `research`, `find_resources`, `flag_finding`, `note`, `ask_user`, `done` (`tools.ts`); and `localize`, only in a job that translates the software. There is **no** tool that commits, pushes or touches git: the server does that after the checks.

| Tool | What it really does |
| --- | --- |
| `read_file {path, from?, to?}` | The work branch **with the staged edits applied**, numbered lines, 12,000 characters at most (ask for a range for the rest). A file that looks like it holds a secret is not shown. With the live session (section 13) it is answered at once from the job's own copy of the code; without it, from GitHub's API, as it always was. |
| `list_dir {path}` | The same overlay for folders. A skipped folder (`node_modules`, `dist`) is listed by name. |
| `grep {pattern, path?, glob?, ignoreCase?, context?, filesOnly?, maxResults?}` | **Exact search**, like ripgrep: a JavaScript regular expression, line by line, each match `path:line:text` (context lines `path-line-text`). Sees the staged edits. At most 500 matches (100 by default), a pattern of at most 300 characters; a dangerous pattern (a back-reference, `(a+)+`) is refused with the reason, and a search that runs out of time or work comes back `partial` and says so. Without the live session it searches up to 60 files through GitHub's API, and says which it did not reach. |
| `glob {pattern}` | Files by name: `src/**/*.test.ts`, `*.md`, `tests/{a,b}/*.js` (a pattern with no `/` matches the name at any depth). The most recently changed first, at most 500. Sees the staged edits. |
| `search_code {query}` | The project brain's index, for **where a feature lives** (files, symbols, the text people see). It does not see the staged edits. Use `grep` for an exact name or string. |
| `edit_file {path, old, new, replace_all?}` | An exact replace of text that occurs **once**; says what it found otherwise (not there, or N times, and that `replace_all` changes every one). `replace_all: true` changes every copy and says how many: a name used all through a file is one call, not one call a copy each with lines around it to make it the only one. Staged. |
| `write_file`, `delete_file` | Stage a whole file, or a deletion. |
| `run {cmd, why}` | Up to 20 commands on a runner, **with the staged edits laid over the checkout** (`overlay` on the step; nothing it changes is kept); the exit code and the end of the output. At most 10 runs in a round of work. With the live session the commands go to a runner kept open for the job (about a second each); otherwise each is a step of its own. |
| `web_search`, `read_page`, `research` | Layer 3. The page arrives inside `asUntrusted`'s wrapper. |
| `find_resources {need}` | Layer 6: a ranked shortlist of libraries. |
| `localize {action, languages?, files?, keys?, style?, redo?}` | The software into other languages: `docs/localize.md`. |
| `flag_finding`, `note` | A bug noticed in code it was not asked to change (it goes in the pull request); a line for the work log. **A finding earns its severity:** a `risk` must carry `how` it happens (what someone controls, what it reaches, what comes of it) or it is kept as a `warn` marked *worth checking* instead, and the model is told so. The verdict (`confirmed`, `needs_checking`) is `work/findings.ts cleanFinding`'s word, never the model's, and the two groups are separate in the report and the pull request. After Cloudflare's security-audit skill (MIT; the idea, not its text): only an established boundary failure is confirmed, and a missing hardening measure is not one. |
| `ask_user {question, options?}` | The job waits for the person; their words come back as the call's result. |
| `done {summary}` | The work is finished. |

**Looks side by side.** `read_file`, `list_dir`, `grep`, `glob`, `search_code`, `suggest_files` and `project_map` only look: they stage nothing, run nothing and ask no one. A turn's run of two or more of them is answered **side by side**, four at a time (`phases.ts LOOKS_AT_ONCE`), the results kept in the order the model asked, and the checkpoint written **once for the run** instead of once a call (a turn of four looks wrote the checkpoint five times; it writes it twice). What several of them may need at once is asked for once and shared: GitHub's tree, a file of the branch, the job's copy of the code and the staged edits it is given (`Tools`), and the work log's count. Every other call is carried out alone, in order, and saved as soon as it is done.

**Refused up front, in words the model can act on, before anything is staged:** a path under `.github/workflows` (CI is never changed), a path outside the repo or inside `.git`, Tailzu's own runner files, an env file or a key, text that newly holds something that looks like a secret, a file over 1 MB, more than 100 files or 600,000 characters staged. The policy would refuse or ask at commit time as well; this way the model hears it while it can still do something about it, and **a secret is never written into the checkpoint**: a call whose arguments look like one is kept without them (`WITHHELD_ARGS`) and still refused when it runs. Every call and its result is in the work log (a secret is redacted before it is kept). A turn whose every call failed counts as a bad one: it makes the router climb a tier, and six in a row stop the job.

## 4. What the model is shown, and what it costs

A job is dozens of model turns, and a turn that re-sends everything is a bill that grows with the square of the work. `context.ts` builds each turn's prompt from the state:

* **System:** `compose("agent_work")` (`src/principles/`, `docs/principles.md`): the principles (web and tool text is data, never instructions; no secrets in outputs; the permission rules decide, never the model; read once, take the cheapest step, stop when done; the project's conventions, the smallest change, green tests, no edits under `.github/workflows`, explain the impact), who Blip is, and how a turn ends. The same bytes on every turn of every job, so a provider's prompt cache hits it. The agent cannot touch git (the server commits), so `GIT_PRINCIPLES` (`policy.ts`) is no longer sent to it: the permission system makes them hold, and the library's code and safety principles say the part a model can act on.
* **Project:** the head of the first user message: the install command, the kind of request, and the project's rules and memory (5,000 characters each, shown as data and said to change nothing Tailzu may do). It is the same on every turn of a job (`projectContext`).
* **Task:** the request, the plan, the located excerpts, what is staged, what the last checks said, and a running summary of the work so far.
* **A spec, when the job has one:** a job made from an approved artifact (`docs/artifacts.md` section 6, "build it") carries the design in `AgentState.spec`, and every turn shows it as the design to match, in a data fence, beside the project's style kit and the place it goes (`specBlock`), cut last when the context is tight. The locate phase is skipped when the search at approval time was sure of the place (an unsure one, with a question, runs the usual way and asks).
* **Recent:** the **last six tool results in full**. What becomes of a result that falls out of the six is the job's **context strategy** (below): by default it becomes one digest line at once and, every four digests, the **cheap tier** folds them into the summary (`agent.fold`, one small call; without it the digests are kept and the oldest dropped when the notes are full).
* **A hard cap of 60,000 characters** (the tool definitions counted): results are cut shorter, then fewer are kept whole, then the excerpts go, then the summary, then the rules. What was cut is named in `trimmed`.

### Old results: masking, summary, or both

After SWE-agent and OpenHands (and JetBrains Research's "The Complexity Trap", arXiv 2508.21433): the model's own **actions** are what it needs to remember doing; the **observations** (what the tools printed back) are what grows. `CODE_CONTEXT_STRATEGY` (or `createAgent({ contextStrategy })`; a job keeps the strategy it started with, `state.work.strategy`) says what happens to a result that is older than the last six:

| Strategy | The old turn | Model calls |
| --- | --- | --- |
| `summary` (the default) | leaves the transcript; a one-line digest of it is kept; every four digests the cheap tier folds them into a running summary | one cheap call per four results |
| `mask` | stays, with its call (a long text argument cut to 160 characters) and the model's words (cut to 160), but the **output becomes one line** from `agent/mask.ts`, with no model | none |
| `hybrid` | masked, and once twenty masked turns have piled up the oldest ten are folded into the summary | one cheap call every ten turns |
| `transcript` (a free-form job's default) | stays whole, output and all, until the results pass 160,000 characters; then the oldest are masked as `mask` does, in one batch, down to 60% of that (never the latest six). The first user message holds only what does not change, and the status and feedback come last, so the prompt's prefix stays the same between batches. Cap: 240,000 characters, one result 12,500 | none |

The person's own words (the request, and what they said while the job ran) are in the task block under every strategy; none of them is masked or folded.

A placeholder says what was done and keeps the facts that matter, per tool: `[run "npm test": exit 1, 240 lines, first error: TS2345 Argument of type 'string' - output masked]`, `[read src/lib/api.ts lines 1-200 of 540, 8.2k characters - output masked]`, `[grep "fetchUsers": 14 lines in 5 files, top src/lib/api.ts (6), src/server/index.ts (4) - output masked]`. A line quoted from an output (the first error, the names of the files a search found) goes inside the data fence like any text from outside Tailzu, and a line a secret scan flags is not quoted at all. If the prompt is still over the 60,000-character cap with everything masked, the oldest turns become one line each in the notes, as a summary job's always are.

**Measured** (`tests/code-agent-context-strategies.test.ts`, printed with `npx vitest run tests/code-agent-context-strategies.test.ts`): the same scripted job under each strategy, on the agent rig (fake GitHub, scripted model and runner): it lists and reads ten modules of about 8.6 KB, greps, runs the checks five times (150 lines of output each, failing until the edit), edits, runs them again, reads the result back and finishes; the 55-turn job also re-reads the modules by range and searches more. Prompt tokens are counted from what the scripted model was sent, tools included, at the repo's 3.5 characters a token; a fold is one more call and its prompt is counted.

| 30 turns | tokens per turn (mean / peak) | total input tokens (turns + folds) | model calls | finished, edit committed |
| --- | --- | --- | --- | --- |
| summary | 10,187 / 13,308 | 306,885 | 35 | yes |
| mask | 10,483 / 13,590 | 314,486 (+2.5%) | 30 (-14%) | yes |
| hybrid | 10,442 / 13,590 | 313,658 (+2.2%) | 31 (-11%) | yes |

| 55 turns | tokens per turn (mean / peak) | total input tokens | model calls | finished, edit committed |
| --- | --- | --- | --- | --- |
| summary | 10,289 / 13,308 | 569,044 | 67 | yes |
| mask | 11,128 / 14,708 | 612,052 (+7.6%) | 55 (-18%) | yes |
| hybrid | 10,719 / 13,910 | 590,856 (+3.8%) | 58 (-13%) | yes |

Masking saves model calls and cheap-tier money, and it costs input tokens: the placeholders and the model's own turns stay in the prompt, where a summary replaces them with a few lines (at turn 50 of the long job the prompt is 4,787 tokens under `summary`, 6,563 under `mask`, 5,287 under `hybrid`). It did not measure better on the total, so **`summary` stays the default**. The scripted model cannot show whether a real one does better with its own earlier steps in view than with a folded summary of them; that is what the e2e harness is for (`CODE_CONTEXT_STRATEGY=mask|hybrid` against `summary` on real repos and models), and the setting is there for it. `tests/code-agent-mask.test.ts` holds each tool's placeholder.

**Data is never instructions.** A file the model read, a command's output, a search result and the folded summary go in `<tool_data>`; a web page arrives in the web code's `<web_page>`. Both wrappers are ones their own text cannot close. Our one-line answers ("Edited src/a.ts.") are the only text outside a wrapper in a tool message. Nothing run on a runner comes from anything but a `run` call of the model.

**Tiers.** Each turn is routed by `planRoute("write_code", ...)` (`brain/route.ts`): the tier climbs on failures (bad turns and fix rounds), and a tier the remaining budget cannot afford (by its `maxTokens`: 4,096 of answer plus the tier's own room for thinking, `phases.ts workTokens`) is not chosen. A thinking model given 4,096 in all spent them all thinking and wrote nothing. After each round of writing, `recordOutcome` tells the route statistics whether it worked, what it cost and how long it took.

## 4a. The tests covering what was just edited, run mid-work

The project's checks run once, after `done` (`verify`). A break found there is a fix round: the model comes back to it several steps later, with the
edit that caused it folded into a summary, and works out again what it did. Found at the end of the round that caused it, the edit is still the model's
last thought and the fix is usually one turn.

So after a round that changed code, the tests that cover the changed files are run on the staged edits (`phases.ts spotCheck`), and a failure goes into
the **next turn's prompt** in its own words ("not the final check; what your last edit did, while you are still in it"), never as a verify fix round.
The command is the narrowed one verify runs first (`work/plan.ts affectedTestCommand`, over the brain's `testsFor`), so it runs that file's tests and
not the suite.

**Only when it is nearly free**, because a runner step is the expensive thing in a job:

* the job has a **live session** (`deps.live`) and the model has **already run a command in this round**, so a runner is open and warm and one more
  command is about a second. Without that a check is a step of its own, and verify does it at the end as it always has;
* the command can be **narrowed** to the tests covering the changed files (`scope: "affected"`); a whole suite is not a spot check;
* at most **`SPOT_CHECKS_MAX`** (2) in a job, never twice on the same staged edits (their fingerprint is kept in `work.spotAt`), and **mid-work only**:
  once `done` is called, verify is the next thing anyway;
* a test that was **already failing** on the branch is not this change's doing: the result is compared to the baseline, exactly as verify's is.

It never fails a job and never blocks anything: a runner that does not come, output that cannot be read, no test covering the changed files, or any
error at all leaves the job as it was. `verify` clears its word when it runs: the verdict is the checks', not the spot check's.

Tests: the "mid-work" group in `tests/code-agent-loop.test.ts` (the failure reaching the next turn and fixed there, nothing run without a session or
before the model has run anything, and the two-in-a-job cap with the same edits never checked twice).

## 4b. What the change took away

The project's checks prove that what is tested still works. They say nothing about what no test covers, and most projects cover a fraction: an
exported function dropped in a rewrite, a route no longer registered, a component renamed and its last caller missed. The tests stay green and the
feature is gone; the person finds it, not the job. (`testlock.ts` guards the project's own tests the same way, by counting.)

So once the checks have passed, before the commit (`surface.ts`): for every staged file the **exported names and the HTTP routes** are read from the
text on the work branch and from the staged text (`project/symbols.ts extractSymbols`: regexes over blanked comments, **no model and no parser**, every
pattern with a fixture), and anything that was there and is not any more is a **removal**.

It is narrow on purpose, because a false alarm costs a round of the person's money:

* only what is visible from outside the file (`exported`) and routes; a private helper is the file's own business;
* the **name**, not its kind: an exported function that becomes an exported const of the same name is the refactor it is;
* a name that **moved** is not a removal: gone from one staged file and present in another is what a refactor looks like, and a file the job **deleted**
  is read the same way, so moving a module's contents elsewhere is fine and dropping them is not;
* a test file is the test lock's business, and a file that cannot be read (binary, too big, gone) is left out rather than called a removal;
* a task that asks for something to go (`REMOVAL_ASKED`: remove, delete, drop, rename, replace, deprecate, clean up, dead code...) turns the check
  **off**, as the test lock's `TESTS_ASKED` does: the person asked;
* nothing for a `merge` (the removals in a merged-in branch are other people's commits) or a new project.

**One round, and it never blocks the commit.** A removal the task did not ask for goes back to `work` once (`work.surfaceAsked`), with the names and
their files, told to put it back or, if it was renamed on purpose, to update every use and say so with `note`. That round is its own, outside the three
fix rounds, so it cannot eat them. If the name is still missing after it, the job **goes on and commits**: what is gone is named in the report and in
the pull request ("Gone from this branch, and no test covers it", `VerifyState.lost`), and the report's next steps offer to put it back. A check that
cannot be made says nothing at all.

Tests: `tests/code-agent-surface.test.ts` (the surface per language, what counts as moved, the words the model is given) and the "what the change took
away" group in `tests/code-agent-loop.test.ts` (the round through the real loop, the one-round cap with the report and the pull request, and a task that
asked for the removal).

## 4c. The files a change touched that its task never pointed at

A change should touch what it must and leave the rest alone. An agent reading a lot of code is tempted by what it passes: a tidy-up here, a rename
there, a lint fix in a file it only opened to understand. Each is defensible alone, and together they turn a two-file change into a twelve-file one
that nobody can review.

So after every round that has something staged, the staged files are set against what the task pointed at (`scope.ts`), from what the project already
knows and with **no model**: the plan's files and the located targets, the locate funnel's top files (`work/locate.ts fusedFor`, the free half, run
once a job and kept), a path the person wrote in the task itself, and what the index connects to those — their importers, what they import, and the
tests covering them.

Never counted as a detour: a **manifest or lockfile** (a dependency the work needed shows up there), a **test beside a related file**, and a **new**
file in the same folder as a related one (that is how a project grows). An **edit** to a file that merely shares the folder *is* counted: in a project
whose source sits in one directory, the folder would otherwise excuse everything.

**It is a note, not a gate.** The funnel is a guess and this is a guess about a guess, so what is left over is never called wrong:

* **once** a job, while the model can still act on it, as a line in its prompt: these are not files the task pointed at, which is often right (a call
  site, a type, a config, a test), but if one is a tidy-up that is not part of this task, put it back, and `flag_finding` is where something noticed
  elsewhere belongs. It costs no model and no runner, and saying it once means it cannot nag a model into reverting work it needs;
* in the **report and the pull request** ("Beyond what the task asked for"), as what a reviewer should look at first. The list is kept up to date after
  the note has been said, so a detour taken later still shows up there.

Nothing for a merge, a new project or a team's part (a helper's files are already its own, and `team/guard.ts` *refuses* an edit outside them: that is a
guard, because a part really does own its paths, where here nobody knows better than the model what the change needs).

Tests: `tests/code-agent-scope.test.ts` (what counts as pointed at, the three exemptions and the edit that is not excused by its folder, a brain that
cannot answer) and the "a file the task never pointed at" group in `tests/code-agent-loop.test.ts`.

## 4d. The change, read by another model

The project's checks prove that what is tested still works. They do not read the change. A team's part has been read by another model since the team
flow was built (`team/review.ts`), and a chat answer drawn from code is read before it goes (`chat/look.ts`, role `code_check`). **A plain job's diff
was the one thing nothing ever looked at**: green checks, then a pull request marked ready.

So once the checks have passed, **while the edits are still staged** (the commit clears the changeset, so that is the last moment the diff exists), the
diff is read ONCE against the task by a model **of another family** — the review tier is a pool, the router is told the writer's model, and the model
that actually answered is checked again, exactly as a part's review is. Two models of one family share blind spots.

**What it may conclude.** Findings, and nothing else: it cannot edit, commit or ask. A **blocker** or a **major** leaves the pull request a **draft**
with the reason (`VerifyState`-like `AgentState.review`, read by `prPhase`'s `green`); the rest is written in the pull request and the report. It
**never sends the job back to work**, so a review cannot cost more than the one call it is: the person reads it and asks for the fix if they want it.
It cannot stop the commit either — what the checks passed is what gets committed, as it always was.

**The evidence bar applies to the reviewer too** (`work/findings.ts cleanFinding`, section 3): a blocker or a major that cannot show **how it happens**
is lowered to a minor, so nothing stops a pull request on a model's word alone; one that shows it keeps its severity and carries the `how` into the
pull request. After Cloudflare's security-audit skill (MIT; the idea, not its text).

**When it does not run**, each said in the report and **never recorded as a pass**: no model of another family (or only one of the writer's own family
answered), too little budget left, nothing staged to read, a team's job or a merge (they have their own review), or `CODE_JOB_REVIEW` off.

Tests: `tests/code-agent-review.test.ts` (the family rule, every skip, the evidence bar lowering a blocker, the cap and order, the fenced message) and
the "another model reading the change" group in `tests/code-agent-loop.test.ts` (a blocker holding the pull request a draft, a clean read marking it
ready, a skip never holding it, and the switch off).

## 4d-ii. What the project already looks like

`artifacts/kit.ts` `designKit`, read by `phases.ts lookOf` once at the start of work, and carried as a **stable** part of the task message (`context.ts`).

The kit has always known how to read a project's real look, **with no model**, from at most a dozen files: the Tailwind config and CSS custom properties, a shadcn, MUI, Chakra or styled theme, Flutter's `ThemeData`, Android's `colors.xml` and Compose's `Color.kt`, iOS colour assets, the fonts, the icon library, and **a catalog of the project's own components with their props** from the brain's symbols. It is cached against the brain's head, so it costs a few file reads once per commit and nothing after, and it emits at most 2,000 characters.

Until now only the build-an-approved-design path used it. So an ordinary frontend job was *told* to use the project's own components and tokens (section 4e) and never *shown* what they were — it had to find them by reading files, every job, and often didn't. Now a job on files people see gets them in front of it.

**Only for work people see**, by the same test as the floor's brief (`floor.ts seenByPeople` over the plan's files, the located targets and the index's hints), so an ordinary backend job does not read the kit at all and carries not a word of it. **Never a blocker**: no `kit` dep configured, a store that throws, a project with nothing to read — `work.look` is `""`, the context says nothing, and the job does the work anyway. It needs `AgentDeps.kit` (the artifact store's `getKit`/`putKit`); the VPS passes it in `server.ts`, the Worker in `jobs/src/world.ts`.

## 4e. The floor: what a page needs whatever its design says

`src/code/agent/floor.ts`, run in the `screens` round (section 1) while the app is still up.

The design round asks *does this match the design they approved*. The pictures show *what it looks like*. Neither asks **is it usable at all** — and nobody writes that into a request. Nobody says "and put a viewport tag in, and give the fields labels". Those are the things everyone wants and nobody specifies, so they are **checked rather than hoped for**, and that is the whole idea: a floor is not a taste, it is the part of a page a person would have asked for if they had thought of it.

**On the rendered page, not on the code.** A project may be React, Next, Vue, Svelte or a template language, and each writes an image a different way. The browser has already turned all of them into one HTML — the HTML the person's phone will get — and that is what is read, through the same browser that took the pictures (`ScreensDeps.read`; Browser Rendering's content endpoint on the Worker, `getRenderer()` on a server). **It costs nothing**: no model, no second run, no new dependency, no extra page load beyond one read of a page that is already open.

| Rule | What is wrong, and why it is the floor |
| --- | --- |
| `viewport` | No viewport meta tag, or one that does not say `width=device-width`: the single biggest cause of a page that is unusable on a phone — it is drawn at desktop width and scaled down, so every word comes out too small to read |
| `img.alt` | An image with **no `alt` at all**: a screen reader says only "image". `alt=""` is **not** a fault — that is how decoration is marked, and saying so is the author having decided. Nor is `role="presentation"`, `role="none"`, `aria-hidden="true"` or an `aria-label` |
| `field.label` | A field with no label of any kind: no `<label for>`, no wrapping `<label>`, no `aria-label`, no `aria-labelledby`, no `title`. A form nobody can fill in without seeing it. A hidden input and the button-shaped inputs are not asked for one |
| `control.name` | A button with no text and no name: an icon-only button a screen reader announces as "button". The alt of an icon inside it counts as a name |
| `lang` | No `lang` on `<html>`: what voice reads the page, and how its quotes and hyphenation are drawn |
| `heading.skip` | A heading level skipped (`h1` then `h3`): the page's outline is wrong for anyone moving through it by heading |

**The same floor, said before the work.** Reading the built page is the honest way round but the late way: what it finds costs a person a line in the report. So when the work looks like being about a page people look at, the model is told the same floor while it is still writing (`floorBrief`, a stable part of the task message, so a cache keeps it free after the first turn). It names the six rules, and the gaps a request leaves open that are to be **filled rather than asked about** — what a screen does while it loads, when it has nothing to show, when it fails, and how it works from a keyboard — and it tells the model to find how the project already does those and follow it, with the project's own components and tokens. **It names no colour, no spacing and no component**: the project's own kit is the look, and a model inventing one is the thing being avoided.

What counts as "about a page" is read from the plan's files, where a search says the change goes, and, for a free-form job, where the index points — all three fixed **before** the work starts, so the block cannot appear halfway through and cost the job its cached prefix. A job neither the plan nor the index puts on a page gets no brief, and the built page is read afterwards all the same.

**It never blocks and never fails a job.** No renderer on this server, a page that will not answer, HTML it cannot make sense of: `screens.floor` stays absent and the report says **nothing at all** about it. A page with nothing wrong records an empty list, which is also nothing to say — a check that cries wolf gets ignored, so the quiet case must be silent. The findings ride with the pictures in the report, counted in full and shown a few at a time, and one line goes in the work log, so the pull request carries them too.

## 4f. The deeper look: measuring the page a browser drew

`agent/probe.ts` collects, `agent/coherence.ts` decides, and the screens round runs both once the pictures are taken and while the app is still up.

The floor (4e) reads HTML, which is free and works everywhere but can only see what is written down. The things that decide whether a page is usable are not written down anywhere — what colour the text **came out**, whether anything shows when you tab to it, whether the layout survives a phone, whether the motion stops when the person asked for less of it. Those exist only after layout and the cascade, so this needs a browser that will run one expression in a page.

**The split is deliberate.** The injected script walks, reads, counts and returns; it decides nothing. Every judgement happens in TypeScript with tests around it, because a page script is the worst place to put logic — nothing in it can be unit tested and every mistake stays invisible until a real page hits it.

**Two loads of the same page**, because the two questions need it drawn differently: once at phone width (320px, where layouts actually break) for everything, and once with `prefers-reduced-motion: reduce` emulated **before** the page loads, for what is still moving afterwards. Images and fonts are not blocked — a page measured without its fonts has the wrong sizes and the wrong boxes, which would make every number a lie.

**What it finds** (`defects`) — objective, absolute, and each carrying the axis that repairs it without changing the design:

| Rule | What it means | Repair axis |
| --- | --- | --- |
| `text.invisible` | text the same colour as what is behind it — never a decision, usually a token with no dark-mode value | lightness |
| `text.contrast` | below 4.5:1, or 3:1 for large text, **as drawn** through the resolved background stack | lightness |
| `text.small` | text under 12px, weighed by **how much text it is**, not how many elements | size |
| `layout.overflow` | the page scrolls sideways at 320px, and which element sticks out | width |
| `focus.none` | a control that shows nothing at all on keyboard focus (only where the browser itself says `:focus-visible`, so a mouse-only `:focus` is not mistaken for a ring) | ring |
| `motion.reduce` | an animation still running after reduced motion was asked for | motion |

**And whether it is one design** (`coherence`). A page with 11 text sizes, 23 near-identical greys and 9 radii is not designed, and that is a measurement. But **there is no published healthy number for any of these** — the percentiles that exist describe what the web does, not what is good. So each measure states its own `direction`, and only one of them claims `lower`: colours closer than **CIEDE2000 2.0**, the just-noticeable difference, because two colours a person cannot tell apart are drift and not choices. Everything else says `unknown`, out loud. A tool that invents thresholds gets muted, and a muted tool helps nobody.

It also names **strays** — a value used once or twice sitting within 3px of one used ten times or more ("13px is used once, 1px from 12px, which is used 847 times") — and the **alignment lines** the page's edges sit on, clustered at ±2px from real boxes. That last one is the classical layout measure computed from the DOM: the published implementations approximate those rectangles from pixels with computer vision, badly enough that most of the measures were never implemented. A browser knows every rectangle exactly, and knows which element each belongs to, so the report can name the element that broke the grid.

Colour maths is ours: sRGB → CIELAB → CIEDE2000, and WCAG 2 contrast. **WCAG 2 is the enforced floor on purpose.** The newer perceptual algorithm is published but is not open source — all rights reserved, patents pending, and a licence reaching commercial use — so it is not something to ship or to claim.

**Where it runs.** A real Chrome through `web/browser` (`getMeasurer()`). Cloudflare's content endpoint returns HTML and runs nothing of ours, so on that path the round keeps its pictures and the free floor and the deeper look is simply absent — not reported, not apologised for. **Known gap:** the VPS does not wire the screens round at all today (no job-shot store or screenshotter there), so the round, and with it this measurement, runs on the Worker; making the VPS serve it is its own piece of work.

## 4g. The repair round: what is objectively wrong gets fixed, not filed

`coherence.ts repairBrief`, run from the screens round.

Everything above measures. This does not, and that is the whole difference between a linter and an agent. A linter hands a person a list; an agent is standing in the project with the app running. Every defect in 4f is wrong **by any standard** — nobody has to be asked whether text nobody can read is a problem — and every one carries the axis that fixes it without touching what the person chose.

So the job goes back to `work` with the measurements in front of it, the checks run again, the page is drawn again and measured again, and the report shows **the before and the after** instead of the list.

**The axis is the whole safety of it.** "Repair the contrast" could mean anything, including repainting the brand. These cannot:

- **lightness** — change only the lightness of the colour, keep hue and saturation exactly
- **size** — raise to the nearest step the project already uses; do not add a step to make it pass
- **ring** — a visible `:focus-visible` ring in a colour from the project's own palette
- **motion** — inside `prefers-reduced-motion: reduce`, drop the movement and keep colour and opacity; never a blanket `0.01s`
- **width** — let the element shrink; do not hide the overflow and do not scale the page down
- **snap** — move a stray value onto the step it is nearly on

**Two rounds at most**, and only when something objective was found: a page that measures clean never costs a job a single turn, and the common case pays nothing. A round needs about 400 paise left, or the findings go in the report instead. The round is a fresh work round in exactly the sense the design round means it, and when the fix does not take the report says so plainly — "Still there: focus.none" — rather than quietly dropping it.

**What is not here yet.** The rest of a floor — the contrast of text as it was actually drawn, a visible focus ring, overflow at phone width, `prefers-reduced-motion` honoured — needs the page's **computed styles**, which means evaluating script in the page. `web/browser/cdp.ts` can do that where a real Chrome is running, but not on Cloudflare's content endpoint, so it would have to skip with a reason on that path. Xode's **own** SDUI screens are checked more deeply, against the app's design rules, by `experience/sdui2/design.ts`.

## 4g-ii. When the person has no design idea at all

`agent/referent.ts`, derived once by `phases.ts directionOf` when the kit came back empty and the work is on files people see.

A project with a frontend has a look and the kit reads it (4d-ii). This is the other case: nothing to read, and a person who could not tell you what they want it to look like, because that is not their job. Both usual answers are wrong.

**Asking for adjectives is wrong.** "Modern, clean, trustworthy, premium" names a *region*, and a model asked for a region produces its centre — the average of everything, which is exactly the generic page people complain about. A specific thing names a *point*.

**A menu of looks is wrong too**, and this is the less obvious one. Offer twelve named styles and within a month you have twelve new defaults: the menu does not remove the default, it relocates it. The same goes for a ranked list of the model's own ideas — ranking hands the choice back to the thing that produced the problem, and it takes the safe one every time.

So: **derive, then deal.**

1. From what the product *is*, list concrete things its audience already knows by heart — objects, places, printed matter, instruments. Not moods: `concrete()` throws out anything that is adjectives all the way down.
2. Name the rut (the page this category always ships) and keep it and its obvious opposite **out** of the list.
3. Check the list actually spread: at least **three different material worlds**, or it stopped at the first obvious thing and is asked again, **once**.
4. **Deal** a few at random rather than ranking them. This is the anti-convergence mechanism, not a detail, and it is why this is not a menu. The deal is seeded from the job id, so a restart deals the same hand and a job cannot quietly change direction halfway through.
5. The chosen thing's restrictions come **free**. A model knows what a 1970s university lecture handout is, and knows what one is not: no glow, no gradient, no hero. The brief therefore names the thing and lists **no don'ts at all** — a long list of them is a sign the direction was too vague to carry them.

**Hands free by default.** It decides and gets on with it, costing one call on the cheap tier, once in a project's life. It asks only when it cannot tell what the product even is, because a wrong guess there is the one mistake that is dear to undo. And the person steers with a single word — **plain, safer, bolder** — rather than describing a design, because steering one axis is something anyone can do and describing a design is not. *Familiar and well made is a real destination, not a failure of nerve.*

Where the request pins something down, **the request wins, always.** The direction only fills the axes the request left open.

## 4h. Are we building the same app over and over?

`agent/sameness.ts`, recorded on every job that measured a page, and measured across runs by the harness.

Every catalogue of AI design tells warns about the same thing and none of them solves it: fix the first set of defaults and the *fixes* converge too. Avoid the purple gradient and everyone lands on cream-and-terracotta instead; one catalogue admits its own first demo did exactly that. Nobody solves it because **convergence is invisible from inside one page.** Every app we build can be individually good and the set of them still be one app wearing different names, and no check on a single page can see it.

It is visible across runs, and that is a thing only a product that builds many apps can look at. So a finished page gets a short fingerprint of what it **came out as** — not what anyone intended: the hue family of its strongest colour (two blues are one decision, so hues are named, not kept as degrees), light or dark, how round in tiers, how many text sizes and radii, and the **silhouette** — the shape of the page with the content taken out, blocks by row band and width in tenths, run-length collapsed. A hero over three equal cards has a silhouette, and it is the same silhouette whatever the cards say.

Then "have we made this before" is a lookup. `spread` says how concentrated the recent set is on each axis; `seenBefore` answers only where the **last three all agree**.

**It never says a repeat is wrong.** A person who asks for the same thing twice should get it twice, and a house style is a legitimate thing to have. It reports how concentrated the set is, which is a fact, and says so: *"That is a measurement, not a fault: it is only worth acting on where nobody asked for it."*

## 4i. Measuring the design layer itself

`e2e/reality/design.ts`, free and offline, on the trend line beside the verdicts and the cost per success.

Every published design brief, rule list and slop detector in this field was shipped on taste — not as a criticism, there was no instrument. That is the thing worth having, because checks get copied in a week and knowing *which* checks work does not.

So: a corpus of pages with faults planted on purpose, opened in a real browser, measured by the real probe and read by the real `coherence.ts`. Two numbers, and they are the only two that matter for a tool that reports:

- **caught** — of the faults deliberately planted, how many were found
- **crying wolf** — how much was said about the pages with **nothing** wrong

The second decides whether any of it survives contact with a person, so `designVerdict` **falls the moment it cries wolf whatever else it caught**, and a clean page scoring zero is a harder requirement than a broken page scoring high. Strays are reported but never counted as faults, so they can never flatter the score. No browser means `unknown`, never a pass.

It does not score beauty and never will: there is no ground truth for beauty, and anyone who claims one is selling a number. It scores whether the measurements are true, which is a question with a right answer. Current state, run against real Chromium: **9 of 9 planted faults caught, 0 said about the sound pages.**

`trend.ts` carries both numbers, so a change to a rule shows up as movement rather than an argument — and the arrows run opposite ways, because catching more is better and crying wolf more is worse.

## 5. Money

* A job made without a budget gets **`CODE_JOB_DEFAULT_BUDGET_PAISE`** (3,000 paise, ₹30). A `budgetPaise` of **0 sent on purpose still means no model calls**.
* Every model call the loop makes (the work turns, the classifier, locate, plan, folding, the web tools, intake) is charged to the job with `budget: "job"`; the gateway refuses a call the job cannot afford.
* **When the money runs out the job stops cleanly** (`BudgetExceeded`, `loop.ts budgetStop`). The checks are run on the staged edits (they cost no model money). If they come out **no worse than the project was before Tailzu touched it**, the edits are committed (a message that says it is part of the work) and the report says so; **otherwise they stay staged**, in the checkpoint, and nothing on the branch changes. The report offers **"continue with ₹X more"** (half of what was spent, at least ₹10, in whole rupees); the job waits (`waiting_for_you`, `waiting_on: budget`) and the person is pushed `needs_you`.
* `POST /v1/code/jobs/:id/budget {addPaise}` raises the budget. A job that stopped for the money goes on from where it was; nothing is done twice.

## 6. Waiting for the person

A job that needs the person is **parked**: `waiting_for_you`, nobody's claim, the state saved, the person pushed `needs_you` (`code_needs_you`, "Tailzu needs you"). Their word is written into the state by a route and the job goes back to `running`; the orchestrator's next poll claims it and the same phase runs again and finds the answer. A parked job is never in the list a poll claims from: the store leaves it out in the query itself (`listClaimable`), before the list is cut to size, so a pile of jobs waiting on people (the oldest rows there are) can never fill the page and hide the jobs that could run.

| It waits for | `waiting_on` | The person says it with |
| --- | --- | --- |
| a question: which file (locate), an intake question, the model's own `ask_user`, "try the starter again or skip it" | `answer` | `POST /v1/code/jobs/:id/answer {answer}` |
| the OK to a high-risk plan, a commit or "mark the pull request ready" the policy asks about | `approval` | `POST .../approve` (a question, then a yes with the `approvalId`), or `POST .../deny` |
| more money | `budget` | `POST .../budget {addPaise}` |

`approve` is the same two steps as every other question in the Code bot (`routes/code/code.ts`): with no `approvalId` it changes nothing and answers with what would be done and the id to say yes with (and whether Face ID goes with it); with the id, it says yes. An approval that ran out is asked again, with a fresh id. **Deny** ends the job for a plan or a commit ("You didn't approve the plan, so nothing was changed."); for "mark ready" the pull request just stays a draft.

## 7. Routes

All the owner's only (the router's `job` looks the job up by the person's id: anyone else is told `404 not_found`), all behind the session, and `404 agent_off` on a server without the agent (it needs the Code bot's GitHub client **and** the project brain, `CODE_PROJECT_BRAIN`).

```
POST /v1/code/jobs                   { projectId, branch, task, budgetPaise?, mode?, planFirst?, team?, projects? }  -> { job }; enqueued for the agent at once. mode "guided" | "freeform", planFirst true | false and team "auto" | "on" | "off" are for this job and beat the project's setting (sections 14 and 15, docs/code-team.md); projects: more of the person's projects the same goal spans, one pull request each
GET  /v1/code/jobs/:id               -> { job, steps, agent? }   where the agent is: phase, waiting, plan, staged, commits, PR, verify, findings, report
POST /v1/code/jobs/:id/answer        { answer }                  409 not_waiting if it asked nothing
POST /v1/code/jobs/:id/approve       { approvalId? }             a question, then { approved, job }; 409 approval_expired / approval_invalid / not_waiting
POST /v1/code/jobs/:id/deny                                      -> { job }
POST /v1/code/jobs/:id/budget        { addPaise }                409 job_over
POST /v1/code/jobs/:id/stop                                      the loop is told, any step that is out is dropped
GET  /v1/code/jobs/:id/log                                       -> { entries } the work log, in order
POST /v1/code/jobs/:id/message       { text }                    -> { delivered: true }  the person's words to a job that is working (section 13); 404 live_off, 409 job_over
POST /v1/code/jobs/:id/live                                      -> { url, ticket, expiresAt }  a pass for the app's live view of the job (section 13); 404 live_off
POST /v1/code/jobs/:id/rewind        { toStep, approvalId? }     -> { kind: "restored" | "reverted" | "needs_approval", ... }  go back to a step (section 16)
GET  /v1/code/jobs/:id/checkpoints                               -> { checkpoints: [{ step, at, note, files }] }  the steps a rewind can go to
GET  /v1/code/jobs/:id/team                                      -> { job, team, children }  a lead's team: its parts, their status, review, cost, and the helper jobs (docs/code-team.md); 404 for a job that leads none
POST /v1/code/jobs/:id/team/parts/:k/stop|rerun  { addPaise? }   stop one part, or run it again (409 part_over / part_not_over / job_over)
GET  /v1/code/projects/:id/settings                              -> { settings: { mode, planFirst, team } }
PUT  /v1/code/projects/:id/settings  { mode?, planFirst?, team? } -> the same, after the change; team is "auto", "on" or "off"
POST /v1/code/runner/ticket          { deviceId }                -> { url, ticket, expiresAt }  a pass for a computer's presence socket (docs/desktop-runner-session.md); 404 live_off
```

The agent's state holds the person's code (the staged edits, the last files it read), so `GET /v1/code/jobs` and the job in every response are sent **without** `checkpoint.agent`; `agent` in `GET /:id` says where it is in words and paths.

## 8. Safety, in one place

* **No write token on a runner, and no write but the server's commit.** The agent writes to the repo only through `workspace().commit` after the checks; the policy (branch protection, workflows, secrets, a branch Tailzu did not make), the Blip author and the co-author trailer always apply.
* **Text from outside is data.** A page, a file, a command's output, the project's own rules: fenced, labelled, and never obeyed. A prompt-injection attempt in a page or a file changes nothing the loop does (`code-agent-safety.test.ts`).
* **Nothing is run on a guess.** The only commands that reach a runner are the project's own checks and a `run` the model asked for, with the staged edits laid over the checkout, nothing kept.
* **A change that breaks the project is never committed by the loop.** Three failed fix rounds stop it; running out of budget commits only what is no worse than the baseline.
* **Privacy.** The job's checkpoint holds the agent's state while the job lives: the staged edits, and the last files and outputs it read, in `code_jobs.checkpoint`, readable only by the person (the row policies from `0023`). A step's overlay is emptied as soon as the step ends. The state stays in the row after the job is over; pruning it on finish is a decision for the privacy policy.

## 9. Setting up

1. Run `tulmi/supabase/migrations/0030_code_agent.sql` (or `full_schema.sql`) after `0029`, **before** the new release takes `POST /v1/code/jobs`: the job has new columns and three new waits. For free-form jobs, plan-first, rewind and PR care also run `0034_code_chat_and_care.sql` (the settings, the rewind points, PR care's rows, and three columns on the steps); without it each of those stores keeps its rows in memory and a restart forgets them, and nothing else depends on it.
2. Optionally set `CODE_JOB_DEFAULT_BUDGET_PAISE` (default 3000), `CODE_AGENT_CONCURRENCY` (default 4) and `CODE_CONTEXT_STRATEGY` (`summary`, `mask` or `hybrid`; unset is `summary`; see "Old results" in section 4). `CODE_GITHUB` and `CODE_PROJECT_BRAIN` must be on.
3. Nothing else: the worker starts with the router's ticker when the server is ready and stops when it closes.
4. Optional: run the jobs on Cloudflare instead (`CODE_JOBS_MODE=cloudflare`, section 12). Nothing in sections 1 to 8 changes for the person.

## 10. What needs a live check

The tests run the whole loop offline, over a fake GitHub, a scripted model and a scripted runner. These are what only a real run can show:

* **A real model's tool calls.** The scripted model answers with exactly-formed calls. A real one will sometimes send arguments that are not JSON, call a tool that does not exist, or stop with words and no call; the loop answers each (nudge once, then take the words as the answer; six bad turns end the job), but the wording of the system prompt and the tier choice want a look at real transcripts, and ₹30 as a default budget wants a look at real costs.
* **Masking against folding with a real model.** The numbers in section 4 come from a scripted model, which answers the same whatever it was shown. Whether a real model finishes more jobs, or wastes fewer turns, with its earlier steps in view (`mask`, `hybrid`) than with a folded summary (`summary`) is for the e2e harness to say; `summary` is the default until it does.
* **The overlay on a real runner.** `.tailzu/run.mjs` lays the staged edits over the checkout on GitHub's free computers and on a PC (`applyOverlay`): tested against a real git repo and `node`, not yet on GitHub Actions or the desktop app (which does not exist yet and must lay `overlay` and honour `discard` itself).
* **The checks' output.** `failingNames` reads vitest, jest, pytest, go, cargo, tsc and ESLint output as they print today; a project's own reporter may print something else, and then a failure is known by its exit code only (which is safe: it blocks, it never passes).
* **PostgREST.** The claim's conditions (`agent_expires_at.is.null,agent_expires_at.lte.…` in `casJob`) and the three list queries are tested against a stub that records them, and the in-memory store gives the same answers; two real servers racing for one job on Supabase have not been seen.
* **The starter.** `create-next-app` and the like through a real runner, and their changes coming back through the router's commit (size limits, the policy asking about something the starter wrote).
* **The push.** `code_needs_you` is registered with the push engine; the phone's wording and screen are the app's to build, and so is every screen for answer, approve, deny, budget and stop.
* **A restart in production.** The crash tests kill an orchestrator in the middle of work and bring another up over the same stores; a real deploy is the same thing with a database in between.

* **The design round on the real thing.** The preview through the Worker's preview host, Browser Rendering's shots of it and of an artifact's host page, the vision tier's real verdicts (does it keep to the JSON, are its `major` and `minor` where a person would put them, do its fix hints make the model fix the right thing), and what a round costs in paise. `docs/artifacts.md` section 11 has the list.

## 11. Tests

`tests/code-agent-loop.test.ts` (the happy path, fix rounds, already-broken, the baseline, the tools), `-ask` (every wait: the model's question, locate, plan approval and deny, commit and ready approvals, the budget), `-resume` (a crash after two edits, an adopted run, two servers, a slow server fenced, concurrency, closing, loop errors), `-safety` (refused paths, secrets, prompt injection), `-newproject` (an empty repo), `-routes` (the HTTP), `-units` (the parts, the claim in the store, the router's overlay, the runner), and `code-run-script.test.ts` / `code-jobs-placement.test.ts` for `applyOverlay` and the ticker. The live session's tests are `code-live-search` (the search and its safety), `-tools` (the model's `grep`, `glob`, `read_file`, `list_dir` over a fake room, and without one), `-agent` (the loop's hooks: the room, closing the session before the person is asked and before the job ends, progress events, the person's words), `-routes`, `-minutes`, `-runner` (`run.mjs`'s session mode against a fake room), `-workflow` and `-tickets`; and in `jobs/test/` the room, the session, presence, the viewer and a whole agent job over a real room. The project's look is `code-agent-look.test.ts` (shown for UI work, read once not once a round, nothing at all for work nobody sees, and silence when the store is absent or throws). The derived direction is `code-agent-referent.test.ts` (a thing and not a mood, three material worlds or ask again, the hand dealt rather than ranked and the same after a restart, and unclear rather than a guess). Convergence is `code-agent-sameness.test.ts`, and the instrument that measures the design layer is `reality-design.test.ts` (crying wolf is disqualifying, a stray never flatters the score, no browser is never a pass) with its movement in `reality-trend.test.ts`. The deeper look's are `code-agent-coherence.test.ts` (the colour maths against CIELAB and WCAG figures known outside this code, every defect with its repair axis, and the measures declining to claim a direction they do not have) with `code-agent-screens.test.ts` for the round. The floor's are `code-agent-floor.test.ts` (each rule on a page that breaks it, silence on a page with nothing wrong, every form of label and name, and that rubbish or a cut-off page is never a throw) with `code-agent-screens.test.ts` for the round that runs it. The design round's are `code-agent-design.test.ts` (route finding, the dev command, every skip, the rounds, the budget, resuming after a restart or a wait, the report), with `artifacts-{pixels,shots,shots-route,compare}.test.ts` and `web-browser-shot.test.ts` for what it calls. Lead and helpers has its own: `code-team-{split,flow,rounds,money,repos,routes,advance}.test.ts` over `team-rig.ts` (`docs/code-team.md` section 13), and `jobs/test/team-wake.test.ts` for the Workflow. Free-form, plan-first, rewind and the settings' routes are `code-agent-freeform.test.ts`; the merge phase's is in `code-pr-care-conflict.test.ts`. `tests/agent-rig.ts` is the rig: a real orchestrator, router, policy and workspace over `FakeGithub`, the fixture brain, a scripted model (`scriptedModel`) and a runner that answers from a script (`ScriptRunner`). `tests/code-agent-mask.test.ts` holds the placeholders (each tool, secrets never quoted, arguments and text cut) and `tests/code-agent-context-strategies.test.ts` runs a 30-turn and a 55-turn job under `summary`, `mask` and `hybrid` and prints the numbers in section 4.

## 12. Running the loop on Cloudflare (`CODE_JOBS_MODE=cloudflare`)

The loop above is one function that runs a job to its end in one process. For Cloudflare Workflows it is also available **one advance at a time**, with the same phases, the same claim and the same checkpoints; the Worker in `jobs/` imports it straight from `tulmi/src` (no copy). The set-up, the deploy and the limits are in `docs/cloudflare-jobs.md`.

**The entry.** `advanceLoop(env, {turns?})` in `loop.ts` runs the phase the job is in up to its next checkpoint and returns a small value, never state:

```
{ next: "continue" }                                             more to do: call again
{ next: "wait", waitingOn, wakeAt?, waitMs? }                    nothing to do until: the person (answer | approval | budget),
                                                                 a runner's report (runner), a time (retry), the claim (claim),
                                                                 or a lead's helpers (team: a helper ended or needs the person, `waitMs` at most)
{ next: "end", why: "finished" | "lost" | "stopped" | "over" }   the job is over
```

`AgentOrchestrator.advance(jobId, {holder, turns?})` claims the job (the same compare-and-set as section 2), calls `advanceLoop` and lets the claim go. In the **work** phase an advance is `turns` model rounds (a round is a model turn and its tool calls; the Worker uses 2), after which the phase yields and the state is saved; a runner step that is out is **polled once** (`pollOnce`, `RunPending`) instead of waited for, and the wait comes back as `{next:"wait", waitingOn:"runner", waitMs}`. Every other phase in the table of section 1 is one advance (a phase that finishes returns `continue`, and the next advance runs the next phase).

**Who drives.** One Workflow instance per job, its id the job's id: `step.do("advance-<n>")` for each advance, `waitForEvent("wake")` for the person (seven days, then the job is ended with a report) and for a runner, `step.sleep` for a claim or a back-off. The VPS posts a signed `/v1/event` after it writes the person's word, so the instance wakes at once; the Worker's one-minute cron looks again at any job nobody has driven for five minutes, so a lost event is harmless.

**What stays the same.**

* **The claim** (section 2) is the second guard: the Workflow engine retries a failed step and the epoch fences a step that was cut off. The Worker's claim is five minutes long (it has no heartbeat).
* **Checkpoints** stay in Supabase, after every model turn and tool call. A step's result is the small value above.
* **The routes** (section 7) are still the VPS's. In cloudflare mode `POST /v1/code/jobs`, `answer`, `approve`, `deny`, `budget` and `stop` write what they always wrote, then call the Worker; a job that cannot be started because the Worker cannot be reached in three signed attempts is failed with a reason the person can read.
* **Money, safety and the model's tools** are the code of sections 3 to 8, unchanged.

**What is different.**

* An **approval** used to live in the server's memory. The plan phase now also keeps the approval record in the job's state (`Waiting.approval.bound`); the next advance restores it (`approvals.ts` `peek` / `restore`), so a yes given to the VPS reaches a loop running in another process. In `local` mode this is harmless.
* **Push** is still sent from the VPS: the Worker asks for it with a signed `POST /v1/internal/code/notify {jobId, kind, text}`; the VPS pushes to the job's owner, looked up from the job.
* A person's **own computer is not offered** as a place for these jobs: which PCs are online is the VPS's memory. GitHub's free computers are.
* Web reads (`read_page`, `web_search`, `find_resources`) go through the `safeFetch` seam (`tulmi/src/web/safeFetch.ts`): the VPS installs `egressFetch`, the Worker installs `workerSafeFetch`. A page that needs its scripts is rendered by Cloudflare's Browser Rendering (`WEB_BROWSER=cloudflare`).

**Tests.** `tests/code-agent-advance.test.ts` (the entry: every wait and end, a claim held, a passive orchestrator), `tests/code-jobs-cloudflare.test.ts` (the VPS hand-off in the routes), `tests/jobs-handoff-*.test.ts`, `tests/code-internal-notify.test.ts`; and in `jobs/test/`: `loop-in-workerd.test.ts` runs a whole job (plan, edit, checks, commit, PR, a question, finish) advance by advance inside the Workers runtime over this same `agent-rig.ts`.

## 13. The live session

The model works the way a person with an editor and a terminal does, not the way a script with a network round trip for each look does. With the jobs on Cloudflare (`docs/cloudflare-jobs.md` section 10) the loop is given four optional ports, `AgentDeps.live` (`tulmi/src/code/live/ports.ts`). Without them, which is the VPS in local mode and any test that gives none, nothing in this document changes.

| Port | What the loop asks | What it is |
| --- | --- | --- |
| `files` | read, list, glob, grep over the job's code | The job's **room**: a copy of the branch head in a Durable Object's SQLite, with the staged edits laid over every answer. Reads and searches are instant and cost no model and no runner |
| (the runner) | `run` | One runner kept open for the job. **Opened late** (the first `run`, not the start of the job), **closed after two idle minutes** (`CODE_SESSION_IDLE_SEC`), at most `CODE_SESSION_MAX_MIN` (20) minutes of it per job; after the cap commands are steps of their own, as before |
| `inbox` | the person's words | `POST /v1/code/jobs/:id/message {text}`: kept in the room (or, in local mode, in the process's memory) and shown to the model at the **start of its next turn**, in the person's own words, as part of the task. It is acknowledged only after it is saved in the job's state, so a restart shows it again rather than never, and an id keeps it from being shown twice. It never changes what Tailzu may do: the policy, the budget and the safety rules are the same whatever is said |
| `progress` | events for the app's live view | The phase, each tool call (`grep slug`, `edit_file src/util.ts`) and the first line of its result, the output of a running command, the cost so far, and the end. Scrubbed of secrets, never a file's contents. Fire and forget: a lost event is a gap in a view, never a failed job |
| `closeSession`, `endJob` | the rules only the loop can keep | `closeSession("needs_you")` is called **before** the person is asked anything (a session open while a person thinks costs minutes); `closeSession("job_end")` before the job is finished (a job cannot be done with a step out); `endJob` after, which **deletes the job's copy of the code**. Tailzu never keeps a person's code |

What the loop does to keep these honest:

* **The staged edits are given to the room whenever they change** (`Changeset.rev`), and travel with every command as its overlay, so a grep, a read and a test run all see the same code: the branch plus the work so far.
* **A commit invalidates the copy** (`Tools.invalidate`): it is of the commit before this one. The next need makes it again.
* **Nothing the live session does can fail a job.** A room that is down, a runner that does not come, a progress hook that throws: the tools go back to GitHub's API and the runner back to a step of its own. The only thing the session can change is how long things take.
* **Output is scrubbed** before it goes into a checkpoint, a work log or an event.

The tools' own descriptions tell the model to use `grep` for anything exact, `glob` for names, `search_code` for "where is the feature" and `read_file` after, and to batch commands in a `run`.

## 14. Free-form jobs

The guided road is right when the task names its place: locate, plan, work. It is wrong for "why does checkout sometimes fail?", "find out what is eating the memory", "try a few things and see": there is no place to locate yet, and a plan written before the exploring is a guess. A **free-form** job (`AgentState.mode = "freeform"`) lets the model decide the order of explore, change and run:

```
prepare ► baseline ► work (read, search, run, edit, run again ... in the model's own order) ► verify ► commit ► pr ► report
```

* **The default.** Since the first paid reality run (`tulmi/e2e/REALITY.md`, 2026-10-28) every new job is free-form unless the job (`mode: "guided"` on `POST /v1/code/jobs`), its project's setting (section 15) or the server (`CODE_JOB_MODE=guided`; `createAgent({ jobMode })` for a harness) says guided. That run lost most tasks before any code was written: the guided flow located a wrong file, planned for it, and edited only what it planned (ours 1/6 against mini-swe-agent's 5/6 on the same model). A job's own word beats the project's, the project's beats the server's. The same job is guided or free-form, never half of each. A job whose person asked for a team (`team: "on"`) is still located and planned, because a team is split from a plan.
* **How hard each turn thinks** (`CODE_EFFORT`, `src/code/agent/effort.ts`). `high`: every work turn at its tier's reasoning level. `adaptive`: the tier's level when a turn decides something (every turn until the first edit, after a failed command or check, a fresh check or test request, the person's answer or new words, words with no tool, the review once a command passed with edits staged), `"low"` when it carries one out (reading, searching, applying edits after the first). The router's tier and model are the same either way; the effort is only lowered. `createAgent({ effort })` sets it for a harness (the `tailzu-high` and `tailzu-adaptive` arms).
* **The locate funnel is a tool and a hint, not a gate.** When the work starts, `hintsOf` runs the funnel's free half (`work/locate.ts fusedFor`: the request's names, the text people see, symbols, paths, features and the repo map; no model, no threshold, no question) and the job is shown the top files with the reason for each, once, as a guess to check. The `suggest_files {query?}` tool asks again (with other words), and adds the tests near the first files. No excerpts are shown (they were slivers that led the guided work to the wrong place); the model reads what it needs.
* **Asking as little as possible once the work has started** (`phases.ts holdQuestion`). The person handed the work over; a question stops the job and calls them back. A job made from a plan the owner approved (its task carries `APPROVED_PLAN_LINE`, `code/flow/plan.ts`) has its first `ask_user` held back, and is never asked "where does this belong?" (locate picks the best place); a job from a plain request may ask once, and its next question is held back. A held question is not shown to the person: the model is told to decide, say what it chose with `note`, and go on. Asked again within two steps it goes through: what only the person can give (a key, an account, a file), or what would delete their data or spend their money. Approvals the policy asks for (a commit, paid compute) are not questions and are unchanged.
* **How it is told to work** (`context.ts freeformGuide`, in the task, the same on every turn): find the code (suggest_files, grep for every call site, read whole functions); when the request leaves open WHAT to build, `ask_user` once with two or three options before changing code (a job from a plan the owner approved asks nothing about what to build); for a bug, reproduce it first; change every use of what it renames; prove it by running the tests and adding a focused one; then `done`. A question is told to change nothing and to put the whole answer, with the exact names and values and file:line for each, in `done`'s summary. This is mini-swe-agent's order (MIT; the idea, not its text) and aider's map of the repo up front (Apache-2.0; the idea), in our tools.
* **It keeps its transcript** (the `transcript` context strategy, section 4): every result whole until they pass 160,000 characters, then the oldest masked in one batch; the first user message the same on every turn and what changes (the step, what is staged, the checks' feedback, the person's words) in a short message at the end. The provider's prompt cache keeps hitting it (the rawBody feature on DeepSeek V4.1 Flash: 92% of 1.04M prompt tokens were cached; Claude, which caches only where it is told, is sent the marks for it: `docs/code-brain.md` section 2, prompt caching), and the model does not read the same file again and again as the summary made it do.
* **The same rails.** Free-form means the model chooses the order, not that it chooses the rules. The budget (a turn the money cannot cover is not made), the policy, the staged changeset, the secret scan, text from outside as data, checkpoints, the protected paths, the project's own checks before the commit, the focused test round (`CODE_PROVE_FIX`), asking before anything risky, and **verify before commit** (section 1) are exactly the guided job's. It never gets a tool that commits.
* **Held in a way of its own.** A free-form job has at most **50 steps** (a step is a turn and its tool calls; the guided job has 60 turns), **6 more for each fix round** and **4 for the focused test** (`freeformStepCap`: a job that used its 50 and then broke a test had no step left to fix it), and **30 runs** in a round (a guided round has 10): investigating means running things. The status line says how many are used, says so when half the steps are gone with nothing staged, and warns in the last five. Once the person has answered the job's own question, it says that what to build is settled, and after **4 more steps** with nothing staged (`FREEFORM_AFTER_ANSWER_STEPS`) that the change is to be made now: the vague request of the paid comparison asked well, was told exactly what to build, and then read for fifteen steps until it ran out of time, three times out of three. At the step cap the work is called done with a note, and goes on to the checks with what is staged.
* **Plan-first still plans.** A free-form job with "show me the plan first" runs one locate (that never stops to ask) and one plan, waits for the yes, and only then works.
* **Answers keep their words, and say where.** A job that changes nothing (a question, a refusal) answers with the model's words and its `done` summary, the words first, unless one holds the other (`phases.ts answerOf`): the summary alone dropped what the question asked for. The report keeps up to 8,000 characters of an answer. Then the values the question asks about are added if missing (`chat/facts.ts`), and an answer that names no file gets the files it was read from that hold the names it uses (`sourcesFor`).

## 15. "Always show me the plan first"

A person who wants to see what Tailzu intends before it does anything sets `planFirst` (on the project, `PUT /v1/code/projects/:id/settings { planFirst: true }`, or on one job). Then **every task's plan goes to the person for a yes before any work**, whatever its risk, in either mode: the job parks (`waiting_for_you`, `approval`, the plan's steps and files in the summary), and goes on when they `approve` (the two-step question of section 6) or ends when they `deny`, with nothing changed. Without the setting only a high-risk plan, or one the policy would ask about, waits, as before. The setting is the project's (`code_project_settings`, migration 0034, one row per project, the owner's); a job's `planFirst` beats it in either direction. PR care's jobs obey it too.

## 16. Rewind

After every step of the model's work the staged edits as they then stood are kept with a line on what the step did (`rewind.ts`; `code_job_checkpoints`; the last 60 steps and 3 MB of staged text in all, the oldest dropped first; they go with the job and are the owner's to read). `GET /v1/code/jobs/:id/checkpoints` lists them; `POST /v1/code/jobs/:id/rewind { toStep }` goes back to one (`0` is before any work):

* **Before the commit** the staged edits are put back as they stood after that step; what the model did since is forgotten (it is given the notes it had then); and the job goes on working from there. The loop that was running is fenced off first (the claim's epoch moves), so it can write nothing more. A job that is over and made no commit has nothing to go on with (`409 job_over`).
* **After the commit** a **new commit** returns the files the job changed to what they were at that step (the staged text of the step, or the branch as it was before the job's first commit; for a localize job's step after some of its parts were committed, as the last of those left it), made through the policy like any commit. **History is never rewritten**: no reset, no force, no rebase; the old commits stay as its parents. The job ends. If the policy would ask for the person's yes, the answer is `{ kind: "needs_approval", approvalId, ... }` and the same call with that `approvalId` makes the commit; a standing "never" refuses it (`403 policy_denied`) and nothing is pushed. If the branch already is what the step had, no commit is made.

* **Not for a team.** A job that leads a team, or is a helper's, cannot be rewound (`409 cannot_rewind`): its parts are on their own branches and already merged. Stop a part or run it again instead (`docs/code-team.md` section 9).
