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

**The branch of a fix has one rule, whoever works on it** (`branch.ts` says which branch is one and what it answers for, `hold.ts` what follows): its pull request is ready only while a fix saw
every finding ever picked there closed at the very commit that is its head, with the checks green for that commit. In every other moment it is a draft, or GitHub refused, and then the page
says "Don't merge" in every state until GitHub has a draft.

* Any other job there, PR care's too, makes it a draft before it pushes and never marks it ready. What was closed waits for a new look. **Look at it again** (`fix` with `picks: "look"`; in the
  app, picking the same ones) looks first: what holds is left as it is, and only what does not goes to work.
* A job that stops for any reason leaves a draft: Stop, the money, a question, an error. Stop does it in its route, after the job is over.
* A fix that is stopped before its first step gives its picks back as they were (`cursor.was`).
* A pull request that is closed without going in, or a branch that is deleted: what it fixed is open again, and what came with it is set aside. GitHub is asked when the page is read, at most
  once a minute, and always before a fix; the next one gets a new branch. When GitHub does not answer, nothing changes.
* A finding put back on the list while its branch is not merged is "still open", and the pull request is a draft before the list says so.
* A repo with no draft pull requests (a private one on GitHub's free plan): the work is on its branch, no pull request is opened, and the report and the page say to open one after reading it.
  This is how an ordinary job ends there too.
* On any other branch all of this costs one read of the project's checks in a job, and changes nothing.

Packages are brought up to date by their own tool for package-lock, npm-shrinkwrap, pnpm (what the project asks for itself) and pinned requirements files. Every other
kind, a new major version, and a new minor one below 1.0 are the person's.

**Closed takes proof** (`closure.ts`). A key is gone only when its value, and every long piece of it, is in no file of the branch, also not in one nobody touched; without the value,
or with a file that could not be read, it stays open. Letters written as numbers are read as letters. A file of keys that is gone is looked for in the same way, line by line: under another name
it is as open as it was. A package is up to date by its lockfile. A setting is right when the one wrong word a rule found is its opposite now, or a value known to be safe, nothing else in its
file is different, and no other line of the file says that name another way (`settings.ts`). A package without a fixed version is right at what its lockfile had from the registry, or newer; one
that came from an address stays open, for its name on the registry may be a stranger's. These close by code alone, and `closure.how` is "rule" for them only.

Anything else needs readers **and** a proof, and is never more than "looks closed" (`how` is "model"). The readers are two, of two model families, neither of them the writer's. Where only one can
be asked, a finding of Fix now or Fix soon stays open. The second is asked whenever the first does not say "open", also where code can prove nothing, and is told to take the change for show:
when it gets in, the finding is open and goes back to work; when it does not, the change waits for the person as before. A line that a rule found and that is as it was may have a guard in front of
it now: that is asked and proved like the rest. The proof is that the whole change, read whole, is one textbook edit (`proof.ts`). `edit.ts` takes the function the finding stands in
before and after, and gives up when anything else in it is different, when a file it stands on was changed however far away, or when the branch gave something shared another hand. What is
left is held against a short list (`textbook.ts`, `query.ts`, `whose.ts`):

* a query: the same text with a place kept for each value, and the same values handed over beside it, to a client whose making by pg, Prisma, sqlite3, psycopg or Go's `database/sql` is in sight, and
  with no function in it but a few that run nothing. mysql and mysql2 are not here: they write an object from outside into the text;
* a program: the same words without a shell, `--` in front of what came in, for a few programs that show nothing of a file or a folder and take no orders after it;
* a path: made in full, held against the very folder it was joined to, one with a name of its own, with its end, and refused; or its last part alone, for reading;
* a page: the same value put in as text and read by nobody after, or each value escaped by a known library between two plain tags;
* where a browser is sent and what the server fetches: one of a few addresses or origins that are written out, and the server may not be sent on (`redirect: "error"`);
* whose a thing is: its owner compared with who is signed in, or asked for in the question itself, in a function that does nothing else with what came in. The field that says who
  is signed in has to be one that every sign-in in sight fills with something it has asked about: some databases take a question with nothing in it for one about everybody's;
* a door nobody asks at: a check of the project's own that was not touched, as the first thing on this one. It has to stand alone on every other door of the file that has one, and its whole code has to
  be a refusal of who is not there, and on;
* taken out: the whole statement, with nothing in its place but an answer that is written out (`gone.ts`). A weak check that is taken out, and a file that held one, prove nothing.

To refuse is to return or throw with a fixed status, and nothing else. These are read in JavaScript, TypeScript and Python, some in PHP and Go. **The list is meant to be short.** It was once a
list of what good helpers look like, and more than half of the wrong fixes a reviewer thought up got by it. What code does not recognise stays open: "I changed it, but I could not prove it is
closed. Have a look at this line." A right fix left open costs a look, a wrong "closed" costs the project. Whoever adds a form adds the wrong fixes nearest to it
(`tests/code-safety-textbook.test.ts`); 390 others are in `code-safety-proof.test.ts` and `safety-wrong-fixes.ts`, and 313 more
in `code-safety-third-review.test.ts`.

A finding is followed by the change itself, never to a line that looks like it in another function. Another way in that the reader names, however it says it, keeps it open. What the
fix brought in is looked for by the rules and by a reader held to the same gates as the check; when that reading is missing, cut short or of the writer's own family,
or a file is over 70,000 characters, the pull request stays a draft.

**What others can read says nothing** (`quiet.ts`). The branch, commits and pull request are called "Project upkeep", and added lines, test names and file names that would tell a
stranger what was wrong are reworded before anything is pushed: the writer is asked twice, then code takes the comments out, and what the code itself still says is not published from
a public repo. On a public repo every new comment is taken out, whatever it says. Licenses and words for a tool (`eslint-disable`, `noqa`, `go:build`) are never touched.
There a whole sentence counts outside comments too: in a file that is all sentences (a readme, a changelog) code puts back what stood there before; a text of the program or of a setting that tells of a
hole that was ("anyone could read") is not published. What a right fix answers with ("Unauthorized", "someone else's note") is let through.
PR care on such a branch gets no work log to answer from, and what it writes there is held back when it would say what was wrong.
What was found stays in the app. Whether a repo is public is asked of GitHub at the start of a check and of a fix; on a public one the page says, before the yes, that the change can
be read as soon as it is pushed.

**What the person does themselves** is its own list, with steps: replacing a key (taking it out of the code does not undo that it was there), workflow files,
secrets files, settings at the host, a new major version of a package.

## 3. The ledger

One row per file (`code_safety_files`), and from it one cell for every file and class of weakness (`ledger.ts`). A cell is worked out when asked and never stored:

| Cell | Means |
|---|---|
| `looked` | rules ran, or a reader proved it read the file for this |
| `na` | does not apply, with a reason. **Code's word only**: a fact about the project takes a class away when it is proven, never when it is unknown, and where something answers the web no other fact does |
| `gap` | was not looked at, or could not be settled, with a reason that has a sentence in `words.ts` |
| `open` | still to do. None is left when a check is ready |

`looked + na + gap + open` is always files times classes, so nothing can go missing between the numbers.

**A file is left out only on proof** (`kinds.ts`, `kindText.ts`). A path says at most that a file is somebody else's, a picture or a table; that it is a test, or that a tool made it, its
text has to prove. So `OrderSpec.java`, `SpeedTest.php` and `app/tests/[id]/page.tsx` are programs, and so is a helper of the tests that shows no sign of being one. JSON in which
something is switched on, allowed or named like a setting is settings, a notebook is a program, and a test that holds a door, or that the program imports, is one as well.

**A place that a rule pointed at is read or is a gap.** It makes a program of a test or of a tool's settings; in a kind that no reader is asked about for it, it stays a gap.

**A reader's word is not enough to close a cell** (`gates.ts`). Its answer counts only if every file's end mark came back, every class and every lead was
answered, the flaw we planted among the files was found (`controls.ts`) and nothing was held back from it. Else the file is asked about once more
and is then a gap. Unsure never closes.

**A finding** starts as "Likely". It is "Confirmed" when a rule proves it, or when a second model of another family tried to break it and could not. It is set aside
only for a line that code finds where it can stop the thing, and a "Fix now" or "Fix soon" takes two such readers. What was set aside is still on the page.

**How bad it is** is a table in `classes.ts` (who can reach it, what they get), never a model's word.

**What is kept**: names, places, marks and our own words, each through the secret scan. No code. The lines on a finding's page are read from GitHub when
it is opened, with every key covered. Everything is held to its column before it is written, in letters or in bytes as the column counts (`kept.ts`, `limits.ts`), and the
memory store refuses what the database would: one refused row would fail the check each time it goes on. File rows go 30 days after a check, runs after 180 (the newest three stay).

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
* **Stop works with the switch off**, for a run that is going, and nothing else does.
* **Never in an answer**: an amount, a fingerprint, a model's name, a job's own reason.
* **Merged** is said only when what was merged is the very commit that was checked; else "Merged, but it changed after I checked."
* **Outside the code** ends every result, here and in a terminal: what only the person can do (two-step sign-in, old access, a backup, package alerts, a check after big
  changes, a person who tests). It is the same for every project and has nothing to tick, for nobody here knows whether it was done (`words.ts OUTSIDE_LIST`).
* The ways to it: the shield on a project's page, `/safety` in Xode's chat (caught before any model), `/safety` in the terminal, a safety job's own page.

Every sentence is in `words.ts`. A finding's words, paths and lines are marked `verbatim`, so they are never sent to the translator or kept by it.
To see the screens: `tulmi/scripts/bots-render/samples/safety.ts` has every state.

## 6. What it does not do

* Reading by models misses things. A planted flaw that was found shows that the model paid attention, not that it found everything.
* A flaw made of files far apart is found only when code can follow the path between them, or one of the threat model's journeys joins them. On a big project most
  such paths are only seen a file at a time, with a card of what is around the file.
* The calls that read files are bounded by number as well as by price (`callsMax`): three for each part that was planned, and forty more. Past it, what is open is a gap.
* What it would read is worked out from names alone, before Start: tests count a quarter, for the risky lines in them. A project whose tests are mostly helpers costs what programs of that size cost.
* A password can still reach a model. A reader is not shown what stands where a password does: after a name that speaks of one in any of twenty-four human languages, after who signs in, in an
  address, or in quotes near such a word (`sweep/cover.ts`). Two to eight words are one too where a name gives them, unless they speak of signing in ("Enter your password"). Keys of services are
  known by how they begin and by where they stand, a hook's path or a signed address (`sweep/known.ts`). What goes by place alone is a guess, so what looks made up goes and what is a common word, a
  type, a path or a name of the program stays. Of 4,500 tries over 750 ways to write one, none that somebody made up was seen; a reviewer's own 460 ways, eight kinds of value in each, still show 6 in
  100, nearly all of them words. What is seen is a password that is only words, or only digits, with nothing beside it that says so: `// ops:sunflower`, or two lines of a note; and a key of plain hex in
  a place that does not say what it is. A shape nobody has thought of can be missed too.
* Code is never covered, only what is written out: `sweep/literal.ts` tells strings and comments from code in the languages it knows. Of 1,756 ordinary files 0.07% is covered, and in the
  JavaScript and TypeScript among them no name, no condition and no route. In a language it does not know, quotes are paired by counting them.
* A value covered in doubt is not told to the person, for most of them are no password: `check(password, "opensesame")` is hidden from the reader and no finding is made of it. `secret.code`
  "looked" means that the rules ran, not that there is no password.
* Words written for a checker are a finding only in a comment, or where they are hidden. In a document, a text for people or between quotes they are a lead: such places quote them. A reader is shown neither.
* No sentence of a model's is kept with a value in it that its files held, as far as that can be told: what looks made up is written `[value]` or `[secret]`, a plain word is not.
* A rule is sure only of what stands there as it came. Where the value picks from a list, is compared, or is checked in the twelve lines above, it is a lead for a reader; a check in another file is
  not seen, and then a place that is right can be called a flaw.
* Keys in older versions: the newest 300 commits. Packages: npm and Python.
* On a public repo the change shows the hole once it is pushed, whatever it is called.
* Another job on a fix's branch gets quiet titles and commit messages, but the lines it writes are its own: nobody asks it to reword them.
* A sentence that tells of a hole in none of the ways `quiet.ts` knows goes out as it is: they are patterns, not a reader.
* A pull request that a person marks ready by hand while no job is at work stays as they left it, until the next job there.
* A fix job's own work log and review say what was changed, as any job's do. They are the person's and stay in our tables.
* The re-check leaves most right fixes open for a person to look at: of 92 it was tried on, 26 close, and of 57 a reviewer wrote without a look at the code, 5. Open are a pattern or a number in front of a value, a helper the fix wrote, a seal or a
  token, limits, prices, a list of fields, roles, a setting that was taken out, two fixes in one function, a statement that was put right and tidied at once, every language but
  JavaScript, TypeScript, Python, PHP and Go, and anything in a file over 400,000 characters. `code-safety-proof.test.ts` names each of the 92.
* Whose a thing is can be proved in JavaScript only where a sign-in of the project's own is among the files around it. With passport, or a token taken as it is, it stays open.
  A sign-in that is not among those files is not seen.
* A database rule put right in a new migration stays open: the old migration still says the old thing. Hidden NUL characters are never taken out by code.
* The re-check reads the branch, not the branch joined with a default branch that has moved since.
* Talk and the front door do not know `/safety` yet.

## 7. To add a rule

A rule finds a place by its text, in one of the files under `sweep/`: `sinks.ts` (what people send), `trust.ts` (taken on trust), `config.ts` (settings), `secrets.ts` (keys).
The shape is `Rule` in `sweep/rule.ts`.

1. Give it an `id` that is never changed once it is out (findings are known by it), its class, its languages and its pattern.
2. Say how much a match proves: `sure: true` only if the line is a flaw whoever calls it, for that is a finding with no reader; else it is a lead that a reader must answer.
   `"direct"` makes it sure only where something sent stands in the call as it came (`sweep/sent.ts`). When a line elsewhere in the file can make it right, name that line in `doubt`.
3. Keep the pattern linear: start at a word, no repetition inside a repetition, a length on every stretch. A repo can be written to stall it, and the sweep's test tries.
4. Test it on a line it must find, on a look-alike it must leave, and on that line in a comment.

## 8. To add a class

1. Its id in `CLASS_IDS` (`types.ts`) and its row in `classes.ts`: the words, what to look for, its lens, and where it applies. When unsure, it applies.
2. A `null` from `na` costs a reading; a reason has to be one that code can prove, and one that rests on a fact needs a proven "no" for `web` as well.
3. If a model reads for it: its lens's planted files in `controls.ts` stay true, and the lens still fits one call.
4. Its steps for the person, if Xode cannot fix it (`whoFixes` in `gates.ts`).
5. Raise `RULES_V`, and add it to the table above. `tests/code-safety-classes.test.ts` holds the count.

A new reason for a gap needs its sentence in `words.ts`: the types refuse to build without one for a file, and `tests/code-safety-words.test.ts` lists the rest.

## 9. Tests

`tulmi/tests/code-safety-*.test.ts`, one file for each part. `safety-shop.ts` is a small shop with planted flaws and look-alikes, `safety-rig.ts` runs a whole check on it.
