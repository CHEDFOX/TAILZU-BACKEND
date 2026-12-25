# /safety: a check of a person's own project

A person asks Xode to look through one of their projects for weak spots, reads what it found, ticks what to fix, and Xode fixes that on a
branch, checks its own fix and opens a pull request. Code: `tulmi/src/code/safety/`; its page: `tulmi/src/routes/bots/botsCodeSafety.ts` and
`tulmi/src/experience/bots/screens/code/safety.ts`; the terminal: `/safety` in `xode` (docs/xode-cli.md).

What it promises, and no more:

* **It only reads the code.** It never touches a live site, never runs the project while it checks, and asks nothing of anyone but GitHub, the
  public list of known holes in packages (OSV) and the models.
* **What was not read is said**, on every result, by name when it is a file of the program.
* **How sure it is is said**, on every finding, and what that rests on.
* **It never says a project is all right.** Finding nothing is "I found nothing that needs fixing in what I read."
* **Nothing is changed without a yes** to a list the person was looking at, and nothing is ticked beforehand.

## 1. The switch

| Setting | What it does |
|---|---|
| `CODE_SAFETY` | off by default. Off: every route answers 404 `safety_off`, no button is drawn, and `/safety` in the chat is a message like any other |
| `CODE_SAFETY_USERS` | the stage before everyone: account ids with commas between. While there is a name in it, only those accounts have it |
| `CODE_SAFETY_BUDGET_MAX_PAISE` | the most one check, or one fix, may spend (60,000 by default). The month's meter lowers it to what is left |

They are read at the server's door only (`on.ts`), never in a job: a check that is going when the switch goes off still finishes.

**To switch it on**: migration `0146_code_safety.sql` first, then the server **and** the jobs Worker (it bundles `src/code`), then the flag, with
`CODE_SAFETY_USERS` set to our own accounts. A Worker without this code fails a safety job after three tries and never takes it for ordinary work.
Before anyone else has it, it is measured on a repo of our own with planted flaws and look-alikes: until then nobody knows how good the reading
is, and no text may suggest otherwise.

## 2. The flow

A check is a row (`code_safety_runs`) and one or two ordinary Xode jobs: the lease, the meter, progress and Stop are the ones every job has.

```
(none) --Start--> starting --> auditing --> ready --Fix these--> fixing --> checked --Fix again--> fixing
                                  |                                            |
                                  +--Stop, or it broke--> stopped              +--Check again--> a new run
ready or stopped, with something left --Read the rest / Carry on--> auditing (same run, same commit, only what is open)
```

A project has one check at work at a time: the database says so (a partial unique index).

**The check** (`audit.ts`, phase `safety`, on the default branch, read-only, no branch made). Each step does a part, saves and returns, so it can be
stopped, moved to another machine or carried on:

| Stage | What it does | A model |
|---|---|---|
| list | every file of the tree at one commit, with its kind and why it is not to be read | no |
| sweep | the rules over every file: keys, risky calls, open settings, planted words, the doors of the program | no |
| history | the newest 300 commits, for keys only | no |
| deps | the lockfiles against the known holes (npm, Python) | no |
| threat | who uses this, what is worth taking, where one gets in | yes |
| hunt | the files themselves, the most exposed first | yes |
| chain | paths from a door to a risky line across files | yes |
| refute | another model tries to prove each finding wrong | yes |
| settle | how bad, the list, the numbers, the gaps | no |

Out of money, or the models stop answering: it ends with what it has, says what was not reached, and offers **Read the rest**. It never waits for a yes.

**The fix** (`fix.ts`, a second job on a work branch). It finds each picked place again on the branch as it is now; brings packages up to date and takes
keys out of the code by code (no model sees a key); splits the rest by the files they share, by code (`split.ts`), for a team when there is more than one part
(docs/code-team.md); what needs more files than one helper may own is done by the job itself; runs the project's own checks; and then the **re-check** (`recheck.ts`) reads every picked finding again. Up to two more rounds go to what
is still open and can be put right by a change; no reader or no money spends no round. The pull request is marked ready only when nothing picked is open and nothing new came with
the fix (`fresh.ts`). One that an earlier fix made ready goes back to a draft when a later one leaves something open.

Packages are brought up to date by their own tool for package-lock, npm-shrinkwrap, pnpm (what the project asks for itself) and pinned requirements files. Every other
kind, a new major version, and a new minor one below 1.0 are the person's.

**Closed takes proof** (`closure.ts`). A key is gone only when its value, and every long piece of it, is in no file of the branch, also not in one nobody touched; without the value,
or with a file that could not be read, it stays open. A package is up to date by its lockfile. Anything else needs a reader of another model family **and** something code sees
for itself. That something is a list of shapes known to be right (`proof.ts`), never of shapes known to be wrong:

* a check in front of it that is new, that the reader pointed at, that stands on every way to it, that refuses (returns or throws an error, whatever is called on the way), and
  that asks the right thing: the owner compared with who is signed in, a value held to a list, a full pattern, a number or a folder (`stops.ts`, `asked.ts`, `hung.ts`); or
* the statement written the way the books say: a program without a shell and with a list of arguments, a query whose text is a constant, text put in a page as text (`right.ts`); or
* the question to the database asks for the caller's own, in a place nothing can turn off, or every value in the statement is ours (`owned.ts`); or
* it is gone, and nothing the branch wrote could be the same thing under another name (`gone.ts`); or
* the setting is taken out and safe without it, or has the opposite word or a value known to be safe (`gone.ts`).

These are read in JavaScript, TypeScript, Python, PHP and Go. In every other language only a setting, a key, a package or plain taking-out can be proved. What code does not
recognise stays open: "I changed it, but I could not prove it is closed. Have a look at this line." A right fix left open costs a look, a wrong "closed" costs the project.

A finding is followed by the change itself, never to a line that looks like it in another function. Another way in that the reader names, however it says it, keeps it open. What the
fix brought in is looked for by the rules and by a reader held to the same gates as the check; when that reading is missing, cut short or of the writer's own family,
or a file is over 70,000 characters, the pull request stays a draft.

**What others can read says nothing** (`quiet.ts`). The branch, commits and pull request are called "Project upkeep", and added lines, test names and file names that would tell a
stranger what was wrong are reworded before anything is pushed: the writer is asked twice, then code takes the comments out, and what the code itself still says is not published from
a public repo. On a public repo every new comment is taken out, whatever it says. Strings, licenses and words for a tool (`eslint-disable`, `noqa`, `go:build`) are never touched.
What was found stays in the app. Whether a repo is public is asked of GitHub at the start of a check and of a fix; on a public one the page says, before the yes, that the change can
be read as soon as it is pushed.

**What the person does themselves** is its own list, with steps: replacing a key (taking it out of the code does not undo that it was there), workflow files,
secrets files, settings at the host, a new major version of a package.

## 3. The ledger

One row per file (`code_safety_files`), and from it one cell for every file and class of weakness (`ledger.ts`). A cell is worked out when asked and never stored:

| Cell | Means |
|---|---|
| `looked` | rules ran, or a reader proved it read the file for this |
| `na` | does not apply, with a reason. **Code's word only**: a fact about the project takes a class away when it is proven, never when it is unknown |
| `gap` | was not looked at, or could not be settled, with a reason that has a sentence in `words.ts` |
| `open` | still to do. None is left when a check is ready |

`looked + na + gap + open` is always files times classes, so nothing can go missing between the numbers.

**A reader's word is not enough to close a cell** (`gates.ts`). Its answer counts only if every file's end mark came back, every class and every lead was
answered, the flaw we planted among the files was found (`controls.ts`) and nothing was held back from it. Else the file is asked about once more
and is then a gap. Unsure never closes.

**A finding** starts as "Likely". It is "Confirmed" when a rule proves it, or when a second model of another family tried to break it and could not. It is set aside
only for a line that code finds where it can stop the thing, and a "Fix now" or "Fix soon" takes two such readers. What was set aside is still on the page.

**How bad it is** is a table in `classes.ts` (who can reach it, what they get), never a model's word.

**What is kept**: names, places, marks and our own words, each through the secret scan. No code. The lines on a finding's page are read from GitHub when
it is opened, with every key covered. File rows go 30 days after a check, runs after 180 (the newest three stay).

## 4. The classes

37, in `types.ts` (`CLASS_IDS`) and `classes.ts` (`CLASSES`: the words, what to look for, where it applies, rules or a model or both).

| Group | Classes |
|---|---|
| Rules and the whole project | `secret.code` `secret.history` `secret.file` `dep.known` `dep.loose` `ci.workflow` `infra.config` `web.headers` `ai.planted` |
| Who may do it | `auth.missing` `auth.object` `auth.role` `auth.session` `auth.csrf` `auth.token` `auth.webhook` `db.rules` |
| What it does with what people send | `in.sql` `in.command` `in.code` `in.path` `in.ssrf` `in.xss` `in.redirect` `in.proto` `in.upload` `in.xml` |
| What gets out | `data.exposed` `data.crypto` `data.transport` `data.client` |
| The rules of the business | `logic.race` `logic.trust` `limit.abuse` `logic.open` `ai.tools` |
| Across files | `chain.cross` |

## 5. Its page

`GET /v1/bots/code/projects/:id/safety` is the page: what a check would read, or the latest one. It spends nothing; only Start does. The routes are listed at the
top of `botsCodeSafety.ts`. `as=lines` gives the same for a terminal.

* **Who**: the signed-in person's own run, in their own project, while GitHub still lets them write to that repo. A finding is a way in: whoever lost the
  repo gets a 403 and not one word of it. A page asks GitHub again after ten minutes, and everything that changes something asks at once.
* **`v`**: a yes to Fix carries the version of the list that was seen. Changed since: 409 `safety_changed`, and nothing is done.
* **A run whose job died** is put right when it is next read (`view.ts reconcile`): a check is `stopped`, a fix is `checked` with the rest still open.
* **Never in an answer**: an amount, a fingerprint, a model's name, a job's own reason.
* **Merged** is said only when what was merged is the very commit that was checked; else "Merged, but it changed after I checked."
* The ways to it: the shield on a project's page, `/safety` in Xode's chat (caught before any model), `/safety` in the terminal, a safety job's own page.

Every sentence is in `words.ts`. A finding's words, paths and lines are marked `verbatim`, so they are never sent to the translator or kept by it.
To see the screens: `tulmi/scripts/bots-render/samples/safety.ts` has every state.

## 6. What it does not do

* Reading by models misses things. A planted flaw that was found shows that the model paid attention, not that it found everything.
* A flaw made of files far apart is found only when code can follow the path between them, or one of the threat model's journeys joins them. On a big project most
  such paths are only seen a file at a time, with a card of what is around the file.
* A password that no rule knows can reach a model with the code around it. It is kept out of what is stored and shown.
* Two shapes of password are not seen, so a model can read them: `Login: admin / <password>` in plain words, and one in quotes that holds `${...}`.
* Keys in older versions: the newest 300 commits. Packages: npm and Python.
* On a public repo the change shows the hole once it is pushed, whatever it is called.
* PR care on the same pull request later writes its own commit messages (`code/prcare`); those are not made quiet.
* A fix job's own work log and review say what was changed, as any job's do. They are the person's and stay in our tables.
* The re-check leaves some right fixes open: those in a language it does not read (Ruby, Java, C# and others), a price worked out by the project's own function, a session with no
  known origin, and anything in a file over 400,000 characters or with one statement of thousands of words.
* A database rule put right in a new migration stays open: the old migration still says the old thing. Hidden NUL characters are never taken out by code.
* The re-check reads the branch, not the branch joined with a default branch that has moved since.
* Talk and the front door do not know `/safety` yet.

## 7. To add a rule

A rule finds a place by its text, in one of the files under `sweep/`: `sinks.ts` (what people send), `trust.ts` (taken on trust), `config.ts` (settings), `secrets.ts` (keys).
The shape is `Rule` in `sweep/rule.ts`.

1. Give it an `id` that is never changed once it is out (findings are known by it), its class, its languages and its pattern.
2. Say how much a match proves: `sure: true` only if the line is a flaw whoever calls it, for that is a finding with no reader; else it is a lead that a reader must answer.
3. Keep the pattern linear: start at a word, no repetition inside a repetition, a length on every stretch. A repo can be written to stall it, and the sweep's test tries.
4. Test it on a line it must find, on a look-alike it must leave, and on that line in a comment.

## 8. To add a class

1. Its id in `CLASS_IDS` (`types.ts`) and its row in `classes.ts`: the words, what to look for, its lens, and where it applies. When unsure, it applies.
2. A `null` from `na` costs a reading; a reason has to be one that code can prove.
3. If a model reads for it: its lens's planted files in `controls.ts` stay true, and the lens still fits one call.
4. Its steps for the person, if Xode cannot fix it (`whoFixes` in `gates.ts`).
5. Raise `RULES_V`, and add it to the table above. `tests/code-safety-classes.test.ts` holds the count.

A new reason for a gap needs its sentence in `words.ts`: the types refuse to build without one for a file, and `tests/code-safety-words.test.ts` lists the rest.

## 9. Tests

`tulmi/tests/code-safety-*.test.ts`, one file for each part. `safety-shop.ts` is a small shop with planted flaws and look-alikes, `safety-rig.ts` runs a whole check on it.
