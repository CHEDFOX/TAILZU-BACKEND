# Review videos for the connected apps

Google, TikTok and Pinterest want a video before they approve X0 Bot. The other vendors' reviews go faster with one. This
folder records those videos from the **real** X0 Bot desktop app, driven the way a person would use it. Each video covers:

1. The person opens Settings → Connected apps and presses **Connect**.
2. The vendor's **own sign-in page** appears, with X0 Bot's client ID in the address bar and every permission listed.
3. The person comes back to X0 Bot and the app shows **Connected**.
4. In the chat, each permission is used once, on camera. Anything that writes is approved with **Yes, do it**.

The result is an MP4 at 1920×1080. It has an address bar drawn from the page's real address, with the client ID kept in
view, and a caption saying what each step shows and which permission it uses.

| File | What it is |
|---|---|
| `storyboards.ts` | One board per vendor review: the apps it covers, what is typed, the caption, and the permissions each step shows. |
| `record.ts` | The recorder (Playwright). |
| `compose.ts` | Turns the recording into the MP4 with ffmpeg. Run it on its own to re-make a video after editing `timeline.json`. |
| `rehearsal/standin.mjs` | Used for rehearsals only (see below). |

`tests/connect-demos.test.ts` checks that every scope an app asks for (in `catalog.ts`) is shown by a step. It also checks
that every app asking Google for a scope is on the Google board, since Google wants one video for the whole project.

## Recording the real video

You need:

- A computer with a screen, Node 22, **ffmpeg**, and Playwright with Chromium. Install them with
  `npm i -g playwright && npx playwright install chromium`.
- A checkout of `TAILZU-DESKTOP` next to `TAILZU-BACKEND`, or pass `--desk <path>`.
- The server you record against needs the vendor's client keys and the app switched on: `CONNECTOR_OAUTH_CLIENTS` or
  `CONNECTOR_API_CLIENTS`, plus `CONNECTORS_ENABLED_IDS` (see `DEPLOY.md`).
- A **demo account** at the vendor with believable data in it, such as an email from a utility company in Gmail or a few
  Pinterest boards. **Never use a real person's account**: the video is public to the reviewer.
- For Google: the demo account is a **test user** on the consent screen while the project is in Testing.

Run:

```bash
cd TAILZU-BACKEND/tulmi
```

```bash
npx tsx scripts/connect-demos/record.ts --board google --base https://api.x0bot.com
```

A Chromium window opens:

1. The first time, sign in to X0 Bot with the demo account. This part is cut from the video.
2. On each vendor page, sign in with the demo account and press Allow or Continue. The recorder waits up to 10 minutes and
   carries on once the vendor sends you back.
3. Everything else is automatic. The video is written to `scripts/connect-demos/out/<board>-real-<time>/<board>.mp4`.

Boards: `google`, `slack`, `zoom`, `canva`, `figma`, `tiktok`, `pinterest`, `dropbox`, `docusign`, `hubspot`, `salesforce`,
`spotify`, `reddit`. Add `--only gmail,google-drive` to record some apps of a board.

**Before you send it, watch it.** The answers come from the real model and the real data, so check each step did what its
caption says. If one went wrong, run that app again with `--only`. To fix a caption, edit
`out/.../timeline.json` and run:

```bash
npx tsx scripts/connect-demos/compose.ts out/<folder>
```

### Where each video goes

| Board | Required? | Where |
|---|---|---|
| google | **Yes** | Google Auth Platform → Verification centre. Upload to YouTube as **unlisted** and paste the link. One video covers all 13 Google apps. |
| tiktok | **Yes** | TikTok for Developers → your app → submit for review. |
| pinterest | **Yes** | Pinterest developers → apply for Standard access. |
| slack, zoom, canva, figma, dropbox, docusign, hubspot, salesforce, spotify, reddit | Helps | Attach it to the review or listing form, or keep the link ready for when the reviewer asks. |

## Rehearsal: trying it without any keys

```bash
npx tsx scripts/connect-demos/record.ts --board google --rehearsal
```

A rehearsal starts its own local backend. Everything X0 Bot does is real: the desktop window, the routes, the OAuth flow
with PKCE and its signed state, the token kept encrypted, the MCP client and the API engine, the routing, and the hold
for approval before a write. Two things are stood in for by `rehearsal/standin.mjs`:

- The **vendor**: its sign-in page, token endpoint and MCP server or API.
- The **model**: it answers from the board's `rehearsal` data.

**Every frame says REHEARSAL and the stand-in sign-in page says so too. Never send a rehearsal to a vendor.**

Only apps whose every step has `rehearsal` data are recorded: today, Gmail (`google`) and Pinterest (`pinterest`).

## Before submitting to Google

Google compares the video with the privacy policy. Section 11 of the policy (`src/routes/site/policies/privacy.ts`) names
only Calendar, Docs, Tasks, Sheets, Forms and Classroom. It also says Gmail "is not a connected app" and that X0 Bot
"reads none of your email". Update it for Gmail, Drive, Slides, Contacts, Chat, Meet and YouTube before you submit.
