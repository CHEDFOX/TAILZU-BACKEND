# /localize: the software in other languages

`/localize Hindi, Spanish: only the settings screen, informal`, typed in a project's Xode chat (the app, the window or `xode` in the
terminal), makes a plan. One yes starts a job that reads the whole project, looks up how its kind of product is worded in each region, moves
the words out of the code, translates what is missing, gives the components room for it, looks at the running app in every language and
opens a pull request. Asking for it in ordinary words works too: the job gets the same tool.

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

* **survey**: where the texts are, how far each language is, what is still in the code, which components will not grow and which styles
  say left and right. No model.
* **translate**: what is missing, in all the languages at once, written into the catalogs. One call goes on until nothing is missing.
* **texts**: up to 100 strings translated and handed back, for a file the tool cannot write.

Only a job that asks for translation has the tool and its brief (`brief.ts`): the plan or the classifier says it does (`localizes`), and its words only when
no model did. A job the person has said something more to since it started has the tool too, and the brief once it is used, so "and in Tamil as well" works
in any words. Every other job's tools and prompt stay as they were.

## 3. Knowing the project (`usage.ts`)

The code that shows words is read whole, in one download, up to 12 MB. From it, by code and with no model: what each text stands on (a
button, a tab, a placeholder, a heading) and in which file, which goes to the translator with the text; the components that will not grow (a
fixed width or height, one line only, words cut with "…"); and the pages that open without an id. It knows React and React Native, Vue,
Svelte, HTML, Android XML and Compose, SwiftUI and Flutter by their usual ways of writing these; a project's own wrappers it may miss.

## 4. The words of the region (`guide.ts`)

Before a language is translated, once:

1. **The study**, once a project: what the product is, who reads it, its voice, and up to 40 words it turns on, chosen from those its screens
   say most. One call on the strong tier.
2. **The look-up**, once a language: how well-known apps of that kind word it there, and how software there speaks to people (two web
   searches, one when there are more than eight languages).
3. **The choice**, once a language: a word for each, the region, the manner of address, and notes. What the owner asked for comes first,
   then what the project already says, then what was found. A word that came from a page keeps the page's address.

It is kept in the project as `.xode/localization.json`, in the pull request. People can correct it, and the next `/localize` reads it: nothing
is looked up twice. Take a language out of it to have it looked up again. A translation that is one of the chosen words and says otherwise
is asked once more.

**What is searched for** is the kind of product ("online plant shop") and short interface words ("Checkout"). The project's and its owner's names
on GitHub, the words the study marks as names, what the owner wrote and the project's sentences are not in it.

A language with fewer than 15 strings to do and no guide is not looked up. With no web, no money or no answer the job goes on without.

## 5. Components that fit (`fit.ts`, `agent/fit.ts`)

The job lets components grow with their words, in the shared component and for every language at once, never with a smaller font. Then the
running app is asked. In the screens round (`docs/cloudflare-jobs.md` section 12), on up to six pages, on a phone and on a computer, each
language's words are put where the source's stand, the page is turned round for a right to left language, and the browser says what came out
worse than in the source: cut off, outside its button, on a second line, over its neighbour, or a page that scrolls sideways.

What does not fit goes back to the job, twice at most, and the pages are looked at again. The report says what was looked at, what was
mended and what is left, with a picture for up to six languages, right to left ones first.

* It measures the layout, not the app's own way of switching language, and its dates and numbers stay as in the source.
* Only a web app with a dev script is run. A phone app gets the survey's list and no measurement, and the report says so.
* It needs `CODE_SCREENS` and a preview address (`PREVIEW_HOST`, `docs/cloudflare-jobs.md` section 11), and runs where the screens round does: in the Cloudflare jobs, not on the VPS.
* A page behind a sign-in is seen as someone not signed in sees it.

## 6. What makes it cheap

* Only what is missing is sent: no translation, an empty one, a missing plural form, the source's words left standing, or a source string
  this job changed. `redo` does the rest again.
* Strings go in batches (60, or 3,500 characters), ten at once, and the same string in two files is asked once.
* Numbers, links, codes and bare placeholders are copied, not sent.

## 7. What is checked, by code

Every translation, before it is written (`check.ts`): placeholders, tags and ICU branches are all there and no new ones are; every plural
form the language has, and none it has not; the right script; not the source handed back. A form for one exact number may say it in words
("a day ago"). What fails is asked once more on the strong tier, told what was wrong. What fails again is left out and named in the result.
A file is read back before it is kept.

## 8. The files it writes

JSON (i18next, next-intl, Chrome, ARB), JS and TS objects, YAML (Rails), Android `strings.xml`, Apple `.strings` and String Catalogs, Java
`.properties`, gettext `.po`. Order, comments, quotes and spacing stay; an untouched entry is not rewritten. A JS file that builds its
texts with code cannot be written: the tool says so, and the agent uses `texts`.

To add a format: one file in `formats/` with `read` and `write` (`units.ts Format`), and its line in `formats/index.ts`.

## 9. A big project, in one go

One yes is for the whole project, whatever its size: one job, one branch, one pull request (`agent/layers.ts`).

* **Translations.** Up to 40 files or 150 KB are staged like any edit. Past that they are committed to the job's branch as they
  are made, each file already checked and read back. The project's checks run on the whole branch before the pull request.
* **The code.** At 60 files, 280 KB or 50 steps, what is staged is checked, committed, and the job goes on with the rest with
  fresh steps. A part the checks refuse is mended first.
* **Stops.** What is done is saved between slices (6,000 strings or 4 minutes), so a restart, a pause for more budget or a short step on
  Cloudflare goes on from there, and nothing is translated twice.
* **Budget.** Sized when the plan is approved, from the words, the languages, the look-ups and the texts still in the code (`localizePlan.ts budgetFor`),
  3,000 rupees at most by our own upper prices. A project's own cap comes first, and the person's plan limits stay over it. A big one is said
  to be big before the yes.
* **If the checks still fail** after three rounds, the parts committed so far stay on the branch and no pull request is opened.

## 10. Limits

An Apple String Catalog, or any other catalog, may be 8 MB; a file the agent itself edits, 1 MB. A survey reads 200 catalogs and 600
copies. The code is committed in parts until a job has made 100 commits.

Translations have not been read by people. Not yet tried with real models, a real search or Cloudflare's real `/snapshot`.
