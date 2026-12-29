# Dictation with no internet

The server hears and writes far better than a phone or a computer can, so it does the work whenever it answers. When it does not, the device writes what was said by itself instead of losing it: plain words, no tone, no repair, no commands. That sound never leaves the device.

| Where | Who listens | What the person does first | Languages |
|---|---|---|---|
| iPhone | Apple's speech recognition, on the phone | Settings, **Write without internet**, Turn on, and iOS asks | the ones this iPhone can recognize on its own |
| Android | the phone's own voice typing | nothing; the language has to be downloaded in the phone's settings, and the keyboard says so when it is not | the ones the phone has downloaded |
| Computer | Vosk, a small model the app downloads | Settings or the tray, **Write without internet** | up to two of 12, picked from the person's own; about 40 MB each |

How each one works is in the apps' own docs: `docs/STREAMING.md` ("With no internet") in TAILZU-FRONTEND, `docs/third-party/vosk-browser.md` in TAILZU-DESKTOP.

## What the server holds

* **The switches.** The iPhone's row is drawn only for a build that says `OfflineSpeech1`; the yes is Apple's own prompt, with our card (`perm.speech.*` in `experience/appKnobs.ts`) before it. The computer's is drawn only while the app says `desktop.offlineReady`.
* **The off buttons**, changed from the console with no release: `app.flow.offline.enabled` (iPhone), `kb.offline.enabled` (Android), `desktop.offline.allowed` (computer). `desktop.offline.default` turns it on for everyone on a computer who has not chosen, which starts a download for each of them.
* **The website's answer** to "Does it work offline?" (`experience/offlineWords.ts`: the page, its questions, the voice typing page, llms.txt). It says no until `OFFLINE_LIVE=true` is in the server's `.env`. Turn that on once the releases that can do it are the ones people get from the stores and the download page:

  `ssh root@91.108.104.168 'cd ~/tulmi && ./deploy/set-env.sh OFFLINE_LIVE=true && ./deploy/ship.sh'`

* **The privacy policy** says it in 1.2, whether or not the site does.

## To try on real devices before saying so

Airplane mode on, tap the mic, talk, stop. Then once more, turning airplane mode on halfway through a sentence. On each: an iPhone, an Android phone (13 or newer for the second one), a Mac and a Windows computer. Hindi and English both.
