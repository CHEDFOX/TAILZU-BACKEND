# Notes

A meeting (or a lecture, or a thought said aloud) written up: what it was, one paragraph, the few things people said, what was decided and who does
what. The desktop's note-taker writes one (`POST /v1/notes`, `tulmi/src/routes/notes.ts`), and so does the bot in a video call (`docs/meet.md`).

| Part | Where |
| --- | --- |
| The rows, one writer at a time | `tulmi/src/notes/store.ts` (table `notes`, 0014) |
| Who spoke | `speakers.ts` |
| The title, summary and highlights | `organise.ts` |
| The to-dos and decisions | `extract.ts`, once per transcript |
| Ready: the step both kinds end with | `finish.ts`, then `ready.ts` tells whoever listens |
| In another language | `translate.ts` |
| To Slack | `slack.ts`, `routes/notesSlack.ts`, `experience/bots/screens/noteSlack.ts` |
| The pages | `experience/bots/screens/notes.ts` |

A note is written in the language that was spoken. Nothing translates it by itself.

## Translate

On a note's page, **Translate** opens the languages (`NOTE_LANGUAGES`: English, Hindi, Hinglish, eight more of India's, and seven others). The notes come
first, in a few seconds, then the transcript; the page fills in as they land (`note:<id>`).

* **The words said are never replaced.** The translation is beside them: the notes' in `body.translations[code]`, a line's in its own `tr[code]`.
  **As said** is always the first chip.
* **Once is enough.** A language already made is shown with a press and costs nothing. `body.shown` is the one it is read in, on every device; Copy,
  Share and Slack use it too.
* **It can go out of date.** A translation carries a hash of the originals. Written up again, or a to-do found later, and it no longer matches: the note
  is shown as it was said until Translate is pressed again.
* A line the model leaves out is asked for once more, then keeps its own words. When nothing comes back the page says so and the note is as it was.
* Cost: the `indic` tier (`CODE_INDIC_MODEL`, else the cheap tier), forty lines a call, on the person's meter. The first 3,000 lines at most.

`POST /v1/notes/:id/translate { to }` answers `{ state: "started" }` (202) or `{ state: "shown" }`; `to: ""` is as it was said.

## Slack

**Send to Slack** on a note's page sends the title, the length and who was there, the summary, the decisions and the to-dos to one channel. **Never the
transcript.** The first press leads to the page that connects a channel (`bots.note.slack`), which also has the switch **Send every note by itself** (off
until they turn it on) and **Disconnect Slack**.

Two ways to connect, by what the server has:

| | Needs | The person |
| --- | --- | --- |
| Pasted | nothing | makes an incoming webhook in Slack and pastes its address; the page says how |
| Add to Slack | `SLACK_CLIENT_ID` and `SLACK_CLIENT_SECRET` | presses the button and picks the channel in Slack |

* The address lets its holder write in that one channel and read nothing. It is encrypted before it is kept (`CONNECTOR_TOKEN_KEY`; without that key there
  is no Slack at all), only ever `https://hooks.slack.com/services/…`, and never shown again. Migration `0150_notes_slack.sql`; the row goes with the account.
* A pasted address gets one message at once, so a wrong one is found out then.
* Coming back from Slack, the person says yes to the X0 account it is for (`routes/connectors/whose.ts`), as with every other app.
* An address Slack no longer takes (the app removed, the channel archived) answers `slack_gone`, and the page opens to connect it again.

To set up **Add to Slack**, once: make an app at api.slack.com/apps, turn on Incoming Webhooks, add the redirect address
`https://api.x0bot.com/v1/notes/slack/callback`, turn on public distribution so any workspace can add it, and put its client id and secret in the server's `.env`.

## Still to check

**Needs a live check**: a Hinglish note put into English and Hindi by the real model; Slack's own answers, with a pasted address and with the button.
