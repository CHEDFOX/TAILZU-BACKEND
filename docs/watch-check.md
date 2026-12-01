# The watch check

In the cinema bot, a person picks a short video of theirs (3 minutes at most) and sees:

* **where a viewer's attention rises and falls through it**, one value for each 3-second stretch, drawn as a curve against a
  typical clip;
* **what each moment shows**, in one plain sentence;
* **what to change**: two sentences and up to four edits, each pinned to a second of the video;
* with `WATCH_ENGAGEMENT=true` only, **how well it is likely to hold people**, as "better than N in 100 short videos".

Everything that reads the video runs on a CPU. There is no GPU anywhere in it.

## What the person sees

It is the first card on the cinema bot's page: "Check a video", with the last check's filmstrip and verdict (or "How did it do?"
when a check is two days old and unanswered). The page (`bots.cinema.watch`) has three states:

* **Start** (`new=1`, or no checks yet): a caption box and Pick a video.
* **Working**: the video's moments as a filmstrip as soon as the worker has read it, and the five steps ticking off.
* **Result**: the verdict in a few words, big (Slow start, Loses them at 12s, Strong), with the score small beside it when there
  is one; the attention curve drawn over the filmstrip, each value over its moment, a dot under each moment where attention drops;
  what to change, each tip with its moment's picture; every moment in words on a tap; Check another video.

The filmstrip's pictures are 200 pixels on the long side, a few kilobytes each, kept with the cinema bot's other files
(`u/<person>/cinema/watch/<check>/w<k>.jpg`), shown through its signed links, and removed with the check or the account.

## How it works

```
upload (/v1/files) ──> POST /v1/cinema/watch { media, words }
                          │  a row in watch_checks, state working, 202
                          ▼
  1 READ      the upload's bytes from the media store (the person's own; R2 must be on)
  2 WATCH     media worker /v1/watch: the engagement score, and one picture from the middle of each 3-second stretch
  3 DESCRIBE  vision tier, role watch_describe: one sentence per picture, ten pictures a call
  4 ATTEND    media worker /v1/attention: the sentences -> the brain model -> attention 0-100 a stretch
  5 ADVISE    cheap tier, role watch_advice: summary and tips (a plain line from the numbers when no model answers)
                          │  each step published on the person's live topic bot:cinema
                          ▼
                     state done (result) or failed (a sentence for the person)
```

| Part | Where |
| --- | --- |
| The pure reading of the curve (opening, falls, peak), what the advice model is shown, its answer held to shape | `tulmi/src/cinema/watch/read.ts` |
| The two model calls | `tulmi/src/cinema/watch/ask.ts`, roles in `src/principles/roles.ts`, fixtures `evals/watch_*.jsonl` |
| The job | `tulmi/src/cinema/watch/check.ts`, wired in `index.ts` and `server.ts` |
| Learning from the app | `tulmi/src/cinema/watch/learn.ts`, `POST /v1/cinema/watch/:id/result`, the worker's `app/fit.py` and `/v1/train`, migration 0124 |
| The doors | `GET/POST /v1/cinema/watch`, `DELETE /v1/cinema/watch/:id` in `routes/bots/cinema.ts` |
| The screens | `experience/bots/screens/bots/cinemaWatch.ts` (`bots.cinema.watch`, and the card on the cinema page) |
| The worker | `media-worker/app/watch.py`, `wordpiece.py`, the heads in `app/watch_models/` |
| The training | `media-worker/train/attention.py`, `engagement.py`, `fetch_snap.sh` |
| The table | `watch_checks`, migration 0123 |

## The two models

Both are small linear heads (ridge regressions, stored as JSON: mean, scale, weights, and the training set's own prediction
quantiles for the percentile) on top of two frozen encoders that run on a CPU as quantised ONNX:

* **CLIP ViT-B/32**, image tower (OpenAI, MIT), 89 MB.
* **all-MiniLM-L6-v2** (sentence-transformers, Apache-2.0), 23 MB, with its WordPiece tokeniser written in plain Python
  (`wordpiece.py`, held to the `tokenizers` package's output: 0 differences over 31,029 texts).

Both are fetched when the image is built, pinned to one commit each and checked by SHA-256 (`fetch_watch_models.py`). The running
worker has no network, as before.

### Attention: from brain scans

Trained on **BOLD Moments** (Lahner et al., *Nature Communications* 2024; OpenNeuro ds005165, **CC0**): fMRI of people watching
1,102 three-second clips, each described in words by five people.

* **What is predicted**: for each person, the 5,000 points of the cortex that respond to video most reliably (chosen on the training
  clips only); their average response to a clip, z-scored per person, averaged over two people. In plain terms: how strongly a
  clip drives the seeing-and-attending brain.
* **From**: the MiniLM embedding of what the clip shows, in words. That is why step 3 exists: a vision model turns each stretch into
  the kind of sentence the brain model learned from.
* **How good**: on 102 clips it never saw, r = 0.43 between predicted and measured attention. With machine captions instead of
  people's, the earlier test kept about 85% of that.
* **What it is not**: emotion or reward. Those regions (amygdala, striatum) were tried and could not be predicted from what a clip
  shows, so they are not in it, and the screen never claims them.

### Engagement: from real short videos

Trained on **SnapUGC** (Li et al., ECCV 2024): Snapchat Spotlight videos with their titles, captions and ECR (the share of viewers
who kept watching past the first seconds).

* **From**: CLIP on 8 frames spread through the video (what they show on average, how much that changes, the opening frame on its
  own, how fast it moves), MiniLM on the title and caption, and its length, loudness and silence.
* **How good**: trained on 3,101 videos, a 5-fold cross-validated rank correlation of 0.58 with real ECR (`cv_srocc` in
  `app/watch_models/engagement.json`; it grew from 0.50 on 1,899 videos, so more videos will lift it). For comparison,
  the best published model on this data, a large multimodal model on a GPU, reached about 0.71; this is a CPU model and was never
  meant to match it. It ranks a creator's drafts; it does not forecast views.
* **Licence**: the dataset's terms for a model that ships are not settled. So the server keeps the score hidden unless
  `WATCH_ENGAGEMENT=true`. With it off, the worker still computes it (it costs nothing) but it is never shown, stored, or told
  to the advice model. Turn it on only once the terms are clear.

To retrain either head: the docstrings at the top of `media-worker/train/attention.py` and `engagement.py` say what data goes where.
Run them from `media-worker/` with `WATCH_MODELS_DIR` pointing at the encoders, and commit the JSON they write.

### Learning from the app

From the first check on, the engagement model learns from this app's own videos (`tulmi/src/cinema/watch/learn.ts`):

1. **Keep.** Every check keeps the numbers the worker read from its video (`features`: 1,926 numbers as float16; no picture, sound
   or words of it).
2. **Ask.** Two days after a check, its page (and the card on the cinema page) asks its creator how the video did once posted: its
   views and the average % watched, both read off Instagram's or YouTube's insights. "Not posted" skips it. Asked once.
3. **Learn.** Once a day, when at least 200 checks are answered and 50 more than the last model saw, the server sends their features
   and answers (the share watched, 0-1) to the worker (`POST /v1/train`, `app/fit.py`), which fits a new model and scores it on
   checks it was not fitted on.
4. **Switch.** The new model is used only if that score (a rank correlation) is 0.3 or more and no worse than the model in use;
   otherwise it is kept, unused (`watch_heads`). The server applies the model in use itself to each new video's features.
5. **Use.** A check's score comes from the app's own model when there is one, whatever `WATCH_ENGAGEMENT` says: it is trained on
   the app's own data. Until then, from the shipped model, and only while `WATCH_ENGAGEMENT=true`.

Only answered checks of people who have not turned AI off are learned from. The shipped model is named `engagement-v1` in the code;
it was trained on SnapUGC as said above, and that record stays here.

## Privacy and money

* The video stays in the person's media store. The worker reads it in an isolated child process with no network. Only the stretch
  pictures go to the vision model, and only the sentences and numbers go to the advice model, both as the person: a person who has
  turned AI off cannot start a check.
* The two model calls are capped (40 paise per ten pictures, 15 for the advice) and charged as every other call the person makes.
  Starting a check asks the plan allowance first, like a picture or a scene.
* One check at a time per person. A check left working by a restart is marked "cut short" at start.

## Turning it on

1. Rebuild the media worker image (it fetches the encoders). The automatic deploy (deploy/ship.sh) rebuilds only the server, so
   this is by hand: `docker compose --profile media up -d --build media-worker` on the server. Until then the server sees an
   older worker (its /healthz has no `"watch": true`) and offers no check: the card does not show.
2. Run migrations 0123 and 0124:

   ```bash
   ssh root@91.108.104.168 "cd ~/tulmi && git pull --ff-only && ./deploy/migrate.sh 0123"
   ```

   ```bash
   ssh root@91.108.104.168 "cd ~/tulmi && ./deploy/migrate.sh 0124"
   ```

3. Ship: `ssh root@91.108.104.168 "cd ~/tulmi && ./deploy/ship.sh"`.

It needs the cinema bot on (`CINEMA=true`), the media service (`MEDIA_INGEST=true`, R2 for the video's bytes) and the worker
(`MEDIA_WORKER_URL` / `MEDIA_WORKER_SECRET`). The worker's `/healthz` says `"watch": true` when its models and heads are in place.
Without the worker the cinema page shows no card, and the check page says it is not set up.
