# /localize: the software in other languages

`/localize Hindi, Spanish: only the settings screen, informal`, typed in a project's Xode chat (the app, the window or `xode` in the
terminal), makes a plan. One yes starts a job that moves the words out of the code, translates what is missing, adds the languages to the
app and opens a pull request. Asking for it in ordinary words works too: the job gets the same tool.

Code: `tulmi/src/code/localize/`, the command in `tulmi/src/code/flow/localizePlan.ts`.

## 1. The command

| Typed | What the plan is |
| --- | --- |
| `/localize Hindi, es: the rest` | those languages; the rest is kept word for word, for scope and tone |
| `/localize` | every language the project has, brought up to date; with none, it asks which |

`/localise` and `/translate` are the same command. No model is asked: the languages are read by code (names in English or in their own
language, or tags), the steps come from the project's files and its index. Typed while a job runs, it is added to that job's plan and
waits for the yes; the work goes on meanwhile. In the terminal the line is sent as typed; what a `!` command left waits for the next message.

## 2. The job

The agent does the code. The `localize` tool does the words, so the agent never writes or reads a translation:

* **survey**: where the texts are, how far each language is, what is still in the code. No model.
* **translate**: what is missing, in all the languages at once, written into the catalogs and staged.
* **texts**: up to 100 strings translated and handed back, for a file the tool cannot write.

Only a job that asks for translation has the tool and its brief (`brief.ts`). Every other job's tools and prompt stay as they were.

## 3. What makes it cheap

* Only what is missing is sent: no translation, an empty one, a missing plural form, the source's words left standing, or a source string
  this job changed. `redo` does the rest again.
* Strings go in batches (60, or 3,500 characters), six at once, and the same string in two files is asked once.
* Numbers, links, codes and bare placeholders are copied, not sent.

## 4. What is checked, by code

Every translation, before it is written (`check.ts`): placeholders, tags and ICU branches are all there and no new ones are; every plural
form the language has, and none it has not; the right script; not the source handed back. A form for one exact number may say it in words
("a day ago"). What fails is asked once more on the strong tier, told what was wrong. What fails again is left out and named in the result.
A file is read back before it is staged.

## 5. The files it writes

JSON (i18next, next-intl, Chrome, ARB), JS and TS objects, YAML (Rails), Android `strings.xml`, Apple `.strings` and String Catalogs, Java
`.properties`, gettext `.po`. Order, comments, quotes and spacing stay; an untouched entry is not rewritten. A JS file that builds its
texts with code cannot be written: the tool says so, and the agent uses `texts`.

To add a format: one file in `formats/` with `read` and `write` (`units.ts Format`), and its line in `formats/index.ts`.

## 6. Limits

6,000 strings or 4 minutes a call, and 370 KB of translations staged in one job (the machine that runs the checks takes 400 KB). It says
what is left; calling again goes on from there, and past the size, another `/localize` does after the merge.

Translations have not been read by people. `npx tsx scripts/eval-prompts.ts` has cases for the role (`evals/localize_strings.jsonl`).
