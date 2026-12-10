# The iPhone keyboard's in-keyboard mic

By default the mic key on the iPhone keyboard opens the app, which holds the microphone, and the person swipes back.
This feature lets the keyboard record without leaving the app they are typing in. It is **unofficial**: it uses the
"hidden web view" trick (open-source reference: stephancill/ios-keyboard-dictation), Apple has not approved it, and a
future iOS could stop it working. That is why it is off, and why the app route is always the fallback.

## How it works

- The keyboard has one 1x1, almost invisible web view inside its own view. It loads **a page this server serves**,
  `GET /v1/keyboard/mic-page` (`experience/keyboard/micPage.ts`). The keyboard has no recording page compiled in, so the
  page can be fixed without a store build.
- The page records with `getUserMedia` and `MediaRecorder` (prefers `audio/mp4`). The keyboard calls
  `window.x0mic.start()` and `window.x0mic.stop()`; the page answers through the native handler `mic` with
  `{t:"ready"}`, `{t:"error",name}`, `{t:"chunk",b64}` (under 256 KB each) and `{t:"done",mime}`.
- The keyboard writes the chunks to a temp file and uploads it with the same call as every other dictation
  (`POST /v1/transcribe-clean`), then types the text.
- The page is public (no data, no key) and is sent with `cache-control: no-store` and the CSP
  `default-src 'none'; script-src 'unsafe-inline'; media-src 'self' blob:`.

## Turning it on

| Setting | Meaning |
|---|---|
| `KEYBOARD_WEB_MIC` | off by default. On: iPhone keyboards of build K46 or newer are told `kb.mic.route = "page"` and `kb.mic.pageUrl` |
| `KEYBOARD_WEB_MIC_USERS` | comma-separated account ids. While it has a name in it, only those accounts get the page route |

Anyone else, every older build and Android get `kb.mic.route = "app"` and no `pageUrl`: the mic key behaves exactly as before.
The config builder is `experience/keyboard/micRoute.ts`. It also keeps the route on `app` unless `PUBLIC_ORIGIN` is
`https://api.x0bot.com`, because the keyboard only loads a page from that one host (`TulmiMicSurface.allowedHost`).

## When it fails

Any failure on the phone (the page will not load, the microphone is refused, no `ready` within 2.5 s, empty text, an upload
error) makes the keyboard stop trying until it is reloaded and take the app route. Phone side: `TAILZU-FRONTEND/app/targets/keyboard/README.md`.

## Limits you can change from the server

The keyboard reads three limits as knobs, so they change without a new build:

- `kb.mic.page.startSec` (4) — how long it waits for the recorder to start before falling back to opening the app. Kept between 1 and 15.
- `kb.mic.page.maxSec` (120) — the longest one recording may run before it stops by itself. Kept between 10 and 600.
- `kb.mic.page.stopSec` (10) — how long it waits for the audio after the stop tap. Kept between 2 and 30.

The keyboard holds each value inside its range whatever the server sends.
