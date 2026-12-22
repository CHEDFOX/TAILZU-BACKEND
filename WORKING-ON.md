# Being built right now (read before you start)

## 22 Dec: THE VIDEO CALL IS A SHOW: A STAGE, AND A BOARD XOBE SHOWS THINGS ON, SERVER ONLY (no app update)

The call screen was a drawing of Blip on a white page. Now Blip stands lit on a dark stage with the call's word over him and
what he is saying set large under him (`screens/bots/videoCall.ts` `stage`, `STAGE`), and Xobe has a board: its `show` tool
takes, beside a title and steps, a figure shown big, a chart, a table, facts or its points (`botsBots/talkLiveWords.ts`
`SHOW_TOOL`, `guideOf`, `BOARD_LIMITS`; the rules say "show what you say"), kept as the blocks a chat draws and drawn under the
stage by the same code (`board`, `experience/bots/show.ts`). **Not tried on a real model or phone.** docs/talk-door.md 6h.

Holds: `tulmi/src/experience/bots/screens/bots/videoCall.ts`, `botsBots/talkLiveWords.ts`, `botsBots/talkLive.ts`,
`tulmi/tests/talk-live.test.ts`. Remove this item when it lands.

## 22 Dec: BLIP IN THE VIDEO CALL MOVES LIKE THE DESKTOP ASK'S, SERVER ONLY (no app update)

The call's Blip had one short loop for each part of a call. He now has a long turn of his own for each, in the looks catalog
(`shared/bots/looks.json`, `v` 10): `v.talk` (open hands, a point, walking as he talks, weighing it, landing it; his mouth going
the whole way), `v.listen` (leaning in, a hand to his ear, hands behind him) and `v.think` (hand at his chin, pacing, having
it). `screens/bots/videoCall.ts` plays them (`CALL_MOMENTS`); a mood still plays its own. Every phone takes the catalog at its
next start. **Not seen on a real phone.** At the next app release the starters want regenerating (`genStarter.mjs`).
docs/talk-door.md 6h.

A 3D Xobe was tried first and set aside: `tulmi/stage/` is a draft that is not served or wired in (its README says so).
Realistic or famous characters would need model files; nobody has asked for that again.

Holds: `shared/bots/looks.json`, `tulmi/src/experience/bots/screens/bots/videoCall.ts`, `tulmi/tests/talk-live.test.ts`,
`tulmi/stage/` (the draft). Remove this item when it lands.

## 22 Dec: MAKING A BOT ASKS NOTHING BACK, AND EVERYONE GETS A DAILY UPDATE AT MIDNIGHT, SERVER ONLY (no app update)

Two things, one idea: the person says what they want and is told how it is going, and nothing in between is theirs to manage.

**Make a bot is one card, and nothing follows it.** The bot on top of a tall card, its name (theirs to choose: it is their
"/name" in Xobe; `makeName`), and their words under a placeholder; no examples. Make it goes back to Xobe, who says in its chat
"<name> is ready. Type /<slug> to talk to it, or just ask me." (`readyWords`, `Bots.useMadeNote`, server.ts). The made bot's
page of tables, jobs and workflows is gone (`madePage.ts` removed): no bot is opened on its own, and how it is going is the
daily update's and Activities' to tell.

**Making asks nothing back.** The person says what the bot is; the maker decides the rest (role `bot_blueprint`: "Ask nothing
back"; no `questions` in its answer; `Bots.make` answers only with the bot made; the make screen is one step). An old
second-step link opens the make page with its sentence. docs/bots.md 12.

**The daily update** (`src/routines/daily.ts`, docs/routines.md 7). Everyone has one routine of Xobe's, made the first time
they are seen with their offset known (their home opening, a bot made), at their own midnight. The day's facts are gathered in
code (what ran and what it said, what failed or waits for their yes, what is due in the next day, their bots' numbers) and
Xobe writes one short note from them: where they stand, what is on the way, one thing to start. Kept in Xobe's chat and pushed.
A quiet day sends nothing and asks no model; once a week (Monday) it is the note about starting something. It does not count
towards their routines; "delete" turns it off. Switches `DAILY_UPDATE` (true), `DAILY_UPDATE_MINUTE` (0). No migration.
**Not tried on a real model or a real phone** (what a push at midnight does in a sleep focus).

Holds: `tulmi/src/routines/daily.ts`, `routines/service.ts` (`ensureDaily`, `dailyAsk`, the run and `remove`), `routines/index.ts`,
`routes/bots/botsShell.ts` (`seen`), `bots/service.ts` (make), `bots/blueprint/maker.ts`, `principles/roles.ts` (`bot_blueprint`),
`experience/bots/screens/bots/makeAny.ts`, `config.ts` and `.env.example`, tests routines-daily / bots-make / bots-bots.
Remove this item when it lands.

## 22 Dec: A BOT SOMEBODY MAKES HAS A WORKFLOW OF ITS OWN, AND WORKS THE WAY THE BUILT-IN ONES DO, SERVER ONLY (no app update)

The bots X0 ships each have a workflow written by hand; a bot somebody made did its whole job in one run of a small model. Now
the maker (`bots/blueprint/maker.ts`), on the tier that thinks first, designs **any kind of bot** (one to talk to, a tutor, a
tracker, a doer) and for each kind of real work it does a **flow** on its blueprint: 2 to 5 stages in order, what each hands
on, and the points the work must meet (`blueprint/types.ts`; a job may name its flow). One engine runs any of them
(`bots/flowRun.ts`, from `Bots.ask`: its chat, Talk, its jobs): one read picks the workflow and plans its stages for the ask
(role `flow_plan`; none for talk or a quick question; a job runs its workflow as designed, nobody asked), each stage is its own
focused run told what the ones before handed on, only the last answers the person, and the result is checked (`bots/check.ts`),
answered again once only when that is safe. A staged run may spend three single runs' worth, shared between its stages, and
says where it stopped when that is spent. Nothing of the workflow is on a screen (see the item above: one card to make it, no
page about it after); the chat says the stage it is on while it works. Switch `BOT_FLOWS` (true). No migration. **Not tried on a real model.** Not done: a dry run on real data
before a bot is switched on, self-repair after a run falls short, long staged runs in the background. docs/bots.md 12.

Holds: `tulmi/src/bots/flowRun.ts`, `bots/blueprint/types.ts` (`flows`, `job.flow`), `bots/blueprint/maker.ts` (the tier, the
caps), `bots/blueprint/tools.ts` (`blueprintWords`), `bots/service.ts` (`askByFlow`, the made line), `bots/run.ts` and
`bots/prompt.ts` (`stage`, `stageBlock`), `principles/roles.ts` (`bot_blueprint`, `flow_plan`), `live/askStream.ts` (a stage's
name), `config.ts` and `.env.example` (`BOT_FLOWS`), `experience/bots/screens/bots/makeAny.ts`,
`evals/flow_plan.jsonl`, tests bots-flows / bots-make / principles / principles-evals / principles-sweep. Remove this item when it lands.

## 22 Dec: SHARING A PLAN CAN ALWAYS BE DONE; IT ONLY WORKS WITH A PLAN THAT WAS PAID FOR (needs migration 0144 for store trials)

Two rules for sharing a plan (docs/plan-share.md 2a; `PLAN_SHARE`, still off by default). **Free use is each person's own**:
"has a plan" meant "has a live entitlement", and a plan can be live without anybody having paid (a store's free trial, a
Razorpay subscription not yet charged, access that was given), so one free week could be shared with any number of people. A
live plan is now marked **free** when it was not paid for (`Entitlement.free`: `trial` or `gift`, `billing/entitlements.ts
freePlanOf`, `billing/razorpay.ts`), and only a paid plan is drawn on by anybody else. **And sharing is never refused for
want of a plan**: with no plan, or one that is free, "Share my plan" is accepted and **kept** (`billing/planShare.ts
shareOrKeep`: a `given` row in `plan_share_asks`, or the person's own ask `promised`); nobody is put on anything, and the
moment a plan is paid for every kept share becomes real and the person is told, with nothing pressed again. It can be taken
back with the same Stop sharing (`stopSharingWith`). People already on a plan draw on their own while it is not paid. The view
carries `waiting`, `offered` and `freePlan`; "Sharing your plan" is on Plan and billing with or without a plan and says when it
starts working. Only the ask's notification still refuses (no screen behind its button). A sandbox or test purchase counts
where it is let in. **Migration `0144_entitlement_period.sql`** adds `entitlements.period` for RevenueCat's `period_type`; the
server runs before it is applied, but until then a store's free trial cannot be told from a paid month.

Holds: `tulmi/src/billing/entitlements.ts` (`free`, `freePlanOf`, the webhook's `period`), `billing/razorpay.ts`,
`billing/planShare.ts` (`hasPaidPlan`, `shareOrKeep`, `waitingOn`, `givenTo`, `stopSharingWith`, the `given` state),
`routes/bots/botsPlanShare.ts`, `shared/types/api.ts` (`PlanShareView`), `experience/bots/planShare.ts`
(`SHARE_STARTS_LINE`), `experience/bots/live.ts`, `screens/you/planShareCard.ts`, `screens/safety.ts`,
`supabase/migrations/0144_entitlement_period.sql`, tests plan-share-paid / plan-share / bots-plan-share. Remove this item when it lands.

## 22 Dec: WHO THINKS: A STRONG MODEL UNDERSTANDS AND PLANS, SMALL MODELS BUILD, THE WORK IS CHECKED, SERVER ONLY (no app update)

The first step of a request (where it is understood and planned) ran on the smallest model that could route it. Now it runs on
`PLAN_TIER` (strong), thinking as hard as its words ask for, under a cap worked out for that tier (`code/brain/thinking.ts`):
Xobe's mind in Talk, the front door's own reading of a message it is the first to read, the plan a person and Xode agree on and
what a message mid-work means (`code/work/planned.ts askPlanned`), and the plan of every code job (`route.ts`). The mind writes a
**plan** for each piece of work (steps, and the points the answer must meet); the builders (a bot's run, the plain reply) are
shown it and stay on their small tiers, `deep` raising nothing when a plan is in hand. Then **the check** (`bots/check.ts`, role
`work_check`, tiny tier): the answer against the plan's points; short of them, a bot that only wrote answers again once, one
that did something is never run twice, and what is still open is said under the answer. Small talk is read on the quick tier;
a day that cannot hold a strong read, or the strong tier down, falls back to the quick tier, never a refusal.
**Money**: a planned request is about 2 to 4 rupees against a few paise; with `FRONT_DAILY_PAISE` at 1,500 that is three or four
a person a day, then the quick tier. Raising it is the owner's call. Not moved: the desktop's one-key decision (the computer
waits 2.5 s for it), a message that names its bot, Xode's `classify`. Switches `PLAN_TIER`, `PLAN_EFFORT`, `PLAN_CHECK`. No
migration. **Not tried on a real model.** docs/talk-door.md 6r.

Holds: `tulmi/src/code/brain/thinking.ts`, `code/work/planned.ts`, `code/brain/route.ts` (`baseTier` plan), `code/flow/plan.ts`,
`code/flow/triage.ts`, `front/decide.ts`, `front/types.ts` (`workPlan`), `front/handlers.ts`, `bots/mind.ts` (`plan`, `done`),
`bots/door.ts` (who reads, `plainTalk`), `bots/check.ts`, `bots/prompt.ts` (`planBlock`, `fixBlock`), `bots/run.ts`,
`bots/service.ts` (`plan`, `checkAnswer`), `routes/ask/front.ts`, `live/askStream.ts` ("Checking it…"), `principles/roles.ts`
(`talk_mind`, `work_check`), `config.ts`, `.env.example`, `evals/{talk_mind,work_check}.jsonl`, tests who-thinks / talk-mind /
principles / principles-evals. Remove this item when it lands.

## 22 Dec: A COMPANION, NOT A LIST OF FEATURES, IN EVERY CHAT; AND NO STOCK LINES, SERVER ONLY (no app update)

Asked who it is or what it can do, every chat answered with the product: the desktop's Ask read out the app's guide ("I can work
with your code, make pictures, read your screen…"), Talk's welcome said "Every bot here is me, ready for one job." Now one line
(`principles/self.ts` `COMPANION`) tells every voice who it is to the person: someone to talk to about anything and to share
things with, who knows a great deal and gets things done on a word; said fresh in a line, never a list of features, bots or
apps; and nothing it says is a stock line. Told to the desktop's Ask (in `ASK_PERSONALITY`, and the conversation's own message),
the live voice and video call (`XOBE_CHARACTER`), Xobe's mind (`talk_mind`), and through `TALK_MANNER` to built-in bots in Talk,
the plain reply and now a built-in bot's own chat. "Who are you" and "what can you do" no longer bring the guide to Ask, and the
guide says it is the manual, not who Ask is. The voice's hello is its own each time. The screen's words: the first hello's line
and the empty thread's, and a first starter that is only talk. A person's own bots and Keylessbord are not told it. The lines
said with no model to ask (the desktop's notices, a setting's acknowledgement, the quick roads' confirmations) stay as they are.
No migration. **Not tried on a real model.** docs/talk-door.md 6q.

Holds: `tulmi/src/principles/self.ts`, `agent/prompt.ts`, `agent/x0Guide.ts`, `agent/x0GuideText.ts`, `talk/prompt.ts`,
`botsBots/talkLiveWords.ts`, `botsBots/chat.ts` (`asXobe`), `bots/mind.ts` (`TALK_MANNER`), `bots/builtin.ts` (Talk's purpose and
rule), `principles/roles.ts` (`talk_mind`), `experience/bots/screens/bots/talkWelcome.ts` (`HELLO_LINE`, `TALK_BODY`),
`screens/bots/talkDoor.ts` (the first starter), `screens/shell/home.ts`, tests talk-live / talk-door / talk-one-chat / agent-search /
talk-mind / principles. Remove this item when it lands.

## 22 Dec: XOBE'S MIND: THE TYPED CHAT IS ONE MIND THAT TALKS AND HANDS THE WORK ON, SERVER ONLY (no app update)

Talk's typed chat answers the way the live voice does. The one call that read every message to pick a bot (`bots/door.ts`) is now
Xobe's mind (`bots/mind.ts`, role `talk_mind`): it is shown the talk so far, the person and their clock, **answers what is only talk
itself** (a hello, banter, how they feel, an opinion: one model call where there were three), and names **each piece of work** a
message holds with whose job it is. One piece and nothing said beside it is the old pick to the letter (the bot gets the person's
own words). Talk and work in one message, or several things at once, are answered in order **in one turn**: Xobe's words, then
each piece by its bot or the normal answer, what each left to do kept together; a piece that fails says so and the rest stands.
A new subject is read fresh, a follow-up stays with the bot that answered. Every answer in Talk is said one way (`TALK_MANNER`:
a built-in bot's run and the front door's plain reply are told it; Keylessbord and a person's own bots are not). The mind down:
the rules, as before, and the model is not asked twice. Switch `TALK_MIND` (default true; off is Talk exactly as it was). No
migration. **Not tried on a real model yet**: unit tests over a scripted model only; `npm run eval:prompts -- talk_mind` with a key, and a
real chat, are what show how the cheap tier keeps the contract. **Not done**: a slow piece of work still holds the box until it
answers; letting it land later by itself is next. docs/talk-door.md 6p.

Holds: `tulmi/src/bots/mind.ts`, `bots/door.ts` (`understand.mind`, `botsBlock`, `MIND_CAP_PAISE`), `bots/service.ts` (`target`: `say`,
`talked`, `more`; `asXobe`), `bots/run.ts` and `bots/prompt.ts` (`manner`), `routes/ask/front.ts` (`answerPiece`, `partLane`,
`joinAsked`, `tz`, `deps.mind`), `routes/bots/botsShell.ts` (`tz` passed on), `front/types.ts` (`talk`), `front/handlers.ts`
(`replyUser`), `principles/roles.ts` (`talk_mind`), `config.ts` and `.env.example` (`TALK_MIND`), `evals/talk_mind.jsonl`,
`scripts/prompt-sizes.ts`, `scripts/eval-prompts.ts`, `tests/talk-mind.test.ts`, `tests/principles.test.ts`,
`tests/principles-evals.test.ts`. Remove this item when it lands.

## 15 Dec: WHILE IT THINKS, THE BOT STAYS AT HIS CORNER ON THE LEFT, SERVER ONLY (no app update)

The ask's lane (`experience/bots/askMoment.ts` workLane) no longer walks the bot across the screen with a bag. For a build that
plays the catalog's moments he keeps to the left, getting it ready (`shared/bots/looks.json` "t.prepare", v 9: types at a
laptop, a hand at his chin, an "aha", looks it up in a book), and about one loop in four pops out past the left edge and is
back. His stage starts 56 px past the screen's edge and is clipped there (on the phone it reaches over the page's 20), so the
moment's x 0 is out of sight. The first words: a hop, a wave, and off the left edge (the moment's end). Older builds keep the
carry, or the line. The app's starter catalog (genStarter.mjs) catches up at its next release; until then it is fetched.

Holds: `experience/bots/askMoment.ts`, `shared/bots/looks.json`, tests/bots-ask-moment.test.ts

## 15 Dec: EVERY BOT SAYS WHAT IT NEEDS FIRST, AND TALK PICKS THE ASK UP, SERVER ONLY (no app update)

The GitHub flow below, for every bot (`botsBots/needs.ts`, docs/talk-door.md 6g): Chamen without birth details, or asked about
someone not added (it now reads who the question names); mail with no business or an unfinished set-up; an app named in Talk
that is not connected. One button under the words opens the screen that gives it; once saved, the ask is asked again of the
bot that answered and lands in Talk. `did.connect` became `did.need` (old turns still read). Also: Talk's head has a balloon
that opens Your chats and Start new (6/4), and the turning head is round (DEPTH 0.68, sheets v3). No migration.

Holds: `botsBots/{needs,talkResume,chat}.ts`, `oracle/{run,people}.ts`, `routes/bots/{oracle,mail,botsTalk}.ts`,
`routes/connectors/connectors.ts`, `bots/run.ts`, `mail/digest.ts`, `screens/bots/{parts,oraclePage}.ts`, `server.ts`, tests
needs / talk-door / talk-resume / oracle-routes. Remove this item when it lands.

## 15 Dec: XODE FROM TALK WITH NOTHING SET UP FIRST, SERVER ONLY (no app update)

GitHub not connected: a code ask in Talk is answered with a Connect GitHub button under it (opens Xode's connect step, which
makes a fresh link). Connected: the router is shown their GitHub repos beside their projects; one it picks is added as a project
there and then and the work goes on in it. Several it could be and none named: "Which project is this for?" with the projects to
tap; the tap runs the ask it was about, whole, in that project (remembered 15 minutes, in the process's memory: on a server with
several processes a tap that lands on another is read as a new ask). Once GitHub is connected, the ask that got the card goes on by
itself: GitHub's return page starts it, and its answer (the job) lands in Talk as Xode's turn, pushed (`botsBots/talkResume.ts`).
No migration.

Holds: `tulmi/src/front/{index,decide,types,handlers}.ts`, `routes/ask/front.ts` (`tapsOf`), `screens/bots/parts.ts`
(`turnActions`), `botsBots/{talkResume,chat}.ts`, `routes/bots/botsTalk.ts`, `routes/code/code.ts`, `server.ts`, tests
front-github / talk-resume / code-routes / talk-door, docs/talk-door.md 6f. Remove this item when it lands.

## 14 Dec: XOBE IS THE ONE DOOR: NO BOT SELECTION ON TALK, SERVER ONLY (no app update)

The bot switcher is gone: no "Xobe ⌄" card of bots, no bot's own chat in Talk's place. Talk is Xobe's one chat and every message
is routed by the door to the bot whose workflow it is (the model picks for every message, as before). "/" and "@" stay. The head is
Xobe's name plate (or its face on a BotFaces phone), not a button, and the only head: Xode has none, its pages have a back arrow
to Xobe. `in` is not
read: an old screen or link that sends it gets Xobe, and a message that says it is routed by the door, never 404. A bot's page ends
in "Ask Xobe… /slug", which opens Xobe; its starters are said to Xobe with the bot named (`POST /v1/botsapp/talk { message, bot }`).
The router, when the model cannot be asked, now routes what the rules are sure of (6 points, lead 3) instead of nobody. Xobe
reasons before it assigns (cheap tier, `think`) and flags what needs careful thought (`deep`: answered on the strong tier). Xode
works from plain words in Talk: the front door's model names which of their projects it is about (one project: that one), and the
code road is kept. The desktop's one key routes through the same Xobe pick (`/v1/shell/route`). Works on the shipped phone and
window builds; no migration.

Holds: `tulmi/src/experience/bots/screens/shell/modeHead.ts`, `screens/bots/talkDoor.ts`, `talkVoice.ts`, `botSessions.ts`
(`talkKey`, `sayToXobe`), `botDesk.ts`, `screens/bots.ts`, `routes/bots/botsTalk.ts`, `bots/door.ts`, `bots/service.ts`, `front/decide.ts`, `routes/ask/front.ts`,
`shell/read.ts`, `screens/code/{overview,meet,parts}.ts`, tests front-decide / bots-shell / talk-door / talk-one-chat
/ nav-up / drafts / talk-voice / talk-live / bots-bots / bots-door / bots-code / bots-app-boot, docs/talk-door.md section 4,
docs/bots.md section 7. Remove this item when it lands.

## 12 Dec: THE PHONE'S CHAT GOES ON IN ONE PLACE, SERVER ONLY (no app update)

On the phone, a send is the chat going on, not a second pane over the box: what was sent (the thread's own bubble, words whole, and
its pictures at the thread's sizes from this phone's own copy) and the answer as it comes (under the thread's line for the bot) are
drawn at the end of the thread, and the page follows the end while it is near it (no `holdEndWhile` on the phone). A send that lands
does not refresh: the kept turn comes in by the quiet reload (`bot:talk`), with the Store, scroll and box kept and no spinner, and the
moment goes in the same frame (`talkAt` / `talkWait`); a refresh only if no reload came in 4 s, and never during a voice conversation.
The newest sent picture lies over the phone's copy while its signed link loads; a file still uploading holds the send. The voice path's
own landing (`v.wait`, `whileTalking`) is gone: every phone lands this way. The window is unchanged. No migration.

Holds: `tulmi/src/experience/bots/askMoment.ts` (`askMomentInThread`), `screens/bots/talkDoor.ts` (`send`, `threadMoment`,
`sentFiles`, `talkPage`), `screens/bots/talkVoice.ts`, `tests/talk-door.test.ts`, `tests/talk-voice.test.ts`, docs/talk-door.md 5a.
Remove this item when it lands.

## 12 Dec: THE BOT'S FACE AT THE TOP CENTRE, SERVER ONLY (no app update)

Every phone that says LaunchFace (8.9.3 on) now gets the centred-face head, the coloured faces in the picker and under each answer,
no names on the chat, and a face that turns under a finger and springs home, all sent by the server: colour faces and the back of
the head in 3D (the matte black head rendered from every angle in Blender, tulmi/scripts/head3d, one sheet per colour at
`/faces/turn/`, the drag picking the angle: `spun`), and the launch's landing as the middle
of that phone's own screen (`faceLookFor(botFaces, screenWidth)`). BotFaces/TurnFace builds keep their own. No migration.

Holds: `tulmi/src/experience/bots/screens/shell/modeHead.ts`, `bots/index.ts` (`statingGestures`), `phone/launchFace.ts`,
`phone/launch.ts`, `bootstrap/bootstrap.ts`, `routes/app/appScreens.ts`, `routes/app/staticFiles.ts`, `tulmi/faces/`,
`tulmi/scripts/head3d/`, `tulmi/Dockerfile`, tests talk-door / talk-one-chat / launch-motion / onboard-store, docs/talk-door.md, docs/launch.md.
Remove this item when it lands.

## 10 Dec: CINEMA: THE ROUTERS STUDIED AGAIN, THE RECORD, THE EDITOR'S PACKAGE, 3D TO TAKE AWAY

Holds: `tulmi/src/cinema/models.ts`, `route.ts`, `imageModels.ts`, `pictures.ts`, `record.ts` (new), `archetypes.ts` (new),
`handoff/` (new), `cut.ts`, `ffmpeg.ts`, `media.ts`, `propose.ts`, `service.ts`, `store.ts`, `scene/` (types, check, script, make,
service, store, ports, blender), `routes/bots/cinema.ts`, the cinema screens, `principles/roles.ts`, `tulmi/Dockerfile`. Server only: the
screens are the server's, no app build.

* **The lists were read on 10 Dec** (33 camera models, 68 picture models; kept as fixtures in `tulmi/tests/fixtures/openrouter-*`). Five
  camera models we scored are gone from OpenRouter (Kling 3.0 pro and std, Kling O1, Wan 2.6, Wan 2.7): they cost nothing, since a model not
  on the list is never routed to, and are left with a comment. Newer ones enter as UNDERSTUDIES of the model they succeed
  (`Craft.under`): their lead's scores, marked down, never ranked above a lead that is live, until the record says they have earned it.
  The reasons for every choice, as a table of typical shots, are in docs/cinema-routing.md (`npx tsx scripts/cinema-routing.ts` writes it).
* **Size is part of the choice.** A model that cannot film at the tier's size is marked down (`route.ts SOFT`); premium pictures are asked
  for at 4K and premium film stills at 2K, which no picture was before. That costs more per premium picture (the quote counts it).
* **THE RECORD (migration 0135, runs on deploy; by hand `./deploy/migrate.sh 0135`).** What the checker says of each still, take and
  picture is counted per model, with no person in it, and nudges the router by at most a tenth either way (`record.ts`). Until the
  migration is run the writes fail quietly and the router is the craft scores alone. Admin only: `GET /v1/admin/cinema/record`.
* **THE EDITOR'S PACKAGE.** A finished film has "For your editor": one zip with every chosen take as its own file, the sound as separate
  files, and the cut as a timeline in OTIO, Final Cut 7 XML (Premiere, Resolve), FCPXML and a picture EDL, plus a shot list
  (`handoff/`, `GET /v1/cinema/pack/*`, a signed link). Read back with OpenTimelineIO; NOT yet opened in Premiere, Resolve or Final Cut.
* **3D, far past primitives (docs/cinema-3d.md 2, 4a to 4f).** Still a scene as DATA, never a model's code. Holds all of
  `tulmi/src/cinema/scene/` and `principles/roles.ts` (`cinema_scene`, `cinema_prop`, `cinema_scene_fix`, `cinema_plan3d`, `cinema_eye`).
  - *Modelling*: lathe, extrude, pipe, blob, skin, mesh, terrain; cuts, displace, twist, bend, taper; `repeat` by formula and `scatter`
    over a surface (thousands of copies from one object); `sit` and `on`; twelve surface patterns; a GLB of every creation.
  - *Motion*: keys on objects, camera and lights, paths, follow, shake, dolly-zoom; rigid bodies and cloth, settled for a still or played;
    weather.
  - *The cinematographer*: twelve moods that place the lights from the camera and the subject, a sky with no files, exposure metered by a
    probe render, `camera.fit`, focus, haze, bloom, grade, scope frames, and `passes.exr` for compositing (`keepPasses`).
  - *A person's own things* (**migration 0136, runs on deploy**; `CINEMA_LIB_*` settings): models (GLB, glTF, OBJ, STL, PLY, FBX; never
    .blend) re-exported as our own GLB, and images as decals and textures. Blender now starts with a bare environment (no server secrets).
  - *The loop*: a plan sizes the job (simple, detailed, complex), props are built and judged one at a time, fixes are patches, the eye
    also judges the look, and a next version starts from the last one's layout.
  - The image needs `python3-numpy` beside Blender (the Dockerfile's `WITH_BLENDER` line has it). The denoiser is used where the build
    has one (Ubuntu's 4.0.2 package does not; the official builds do).
  - NOT yet proven: no model has written a scene in the new vocabulary (no key here); every render was of a scene written by hand.
* **One door for three kinds of work.** The chat proposes a film, a picture or a 3D scene (`propose.ts kind`), and a picture can be
  sent on to 3D.

Remove this item when it lands. docs/cinema.md §3, §6; docs/cinema-routing.md; docs/cinema-3d.md.

## 10 Dec: THE SITE DIRECTORY (Connect a site offers the sites people use, by country, before anybody types, each with its logo)

`bots.sites` now shows a **Suggested** list under the search, like a phone's list of apps to connect: each site's logo on a tile,
its name, what it is for and its address, and Connect (its own sign-in) or "Connected". **1,148 sites** in 92 countries (every one listed with at least five of its own)
(`src/sites/directory.ts` gathering `src/sites/directory/{global,india,americas,europe,mena,africa,asiaPacific}.ts`, merged into
`SITE_CATALOG` after the six known in full), each with `regions`, `rank`, aliases and `keywords`, in twelve kinds a person has an
errand in (Shopping, Travel, Food, Grocery, Fashion, Parcels, Streaming, Stays, Tickets, Finance, Pharmacy, and Bills for the
wallets people pay from); on 11 Dec 252 utilities, carriers' portals, government, insurance, health, jobs, property, cars,
gaming, news, learning, tools and home-services entries were taken out (and their tiles). Every address checked over
https by `scripts/verify-site-directory.ts` (a new "refused" verdict for a site that cuts a data centre off but Google knows;
the failures of 10 Dec fixed or dropped). **Every site has its logo in the image**: Simple Icons tiles (`icons/`, `logos.ts`) or
its own logo as a 128 px tile (`icons/sites/<host>.png`, `src/sites/siteLogoData.ts`, made by `scripts/make-site-logos.ts` from
Google's favicon service, the site, or its own app on Google Play / the App Store), held to it by `tests/site-logos.test.ts`;
so the Suggested list no longer waits on any site for faces. The country comes from the device's locale and clock
(`src/sites/region.ts`, `BotsCtx.locale`, the search's `cc`). The search finds a site by name, by a slip ("flipcart"), by what it
sells ("pizza") or by kind ("groceries", "cab", "medicine"), the person's country first (`catalog.ts`
`searchSites`); a kind's word is never a name ("pizza" in Delhi is Domino's India, not America's Pizza Hut), and anything
with a scheme in front is an address. Server only, behind `CLOUD_BROWSER` like the rest of sites: the shipped phone app and
window draw it as they are. No migration. `kindOf` and the dossier's category read a directory entry's category (`categoryOf`:
Streaming is "other"). docs/sites.md "The directory" and "Logos". On screen it is the person's **App-environment** ("Create your app environment", rows say Add). **When a site changes its pages** (`src/sites/changes.ts`, migration 0134 `site_changes`, `GET /v1/admin/sites/changes`): every read is compared with the site's usual shape; a moved page comes off that person's map at once, a redesign is kept up with, and a page that reads nothing is rested for everybody until probed (docs/sites.md "When a site changes"). Run migration 0134.
Remove this item when it lands.

## 11 Dec: THE WALL'S "MAKE YOUR BOT" BUTTON REOPENS THE CARD, EVERY TIME

After "Not now" on the living card, the header's "Make your bot" did nothing: neither app brings a BotCard back once it has gone, so
turning `closeWhen` off again changed nothing. Builds without living cards did bring their plain card back, but at the end of the
body, below every post. Now the button opens the plain card (the same steps) right under the Wall's head, and its own "Not now"
puts it away again, so it reopens any number of times on every build. New state `wOpen` beside `wClosed`; a plain build starts
with the card already up under the head. The button shows only with the plain card away and the living one gone. The plain card's
fields have ids of their own (`wNameIn`, `wImaginedIn`) so two fields never share an id. Server only, works on the shipped phone
and window builds; no migration.

Holds: `tulmi/src/experience/bots/screens/bots/wallMake.ts`, `wall.ts`, `tests/wall.test.ts`, docs/wall.md. Remove this item when it lands.

## 11 Dec: THE DOTTED FACE IS GONE FROM EVERY TAB HEADER; PEOPLE AND SPACES MOVES TO ACTIVITIES

Xobe's and Xode's header is the switcher alone: no mark, no face (`faceMark` is deleted, and `appMark` with it), no search button
and no profile button; the row keeps its gap and the room under it, and the switcher's card is where it was. Xode shares it on
purpose, and its setup screens no longer pass `dots`. Wall has no mark either. Activities' header is now the title, then a new
"Your people and spaces" button (a new icon, `people`: two people, one half behind the other) that opens `bots.spaces`, then the
profile button as before; the search button is gone. The people button shows only with Spaces on (with it off there is nothing
behind it, which is why the mark opened nothing then). Search and the profile are still reachable by their other routes. A
phone's launch had flown to the face in the header; with no face there it plays `calm` (the phone already does this when nothing
is under the launch), so format 3 is still served but has nothing to land on. Server only, works on the shipped phone and window
builds; no migration. Not touched: Home's header, the desktop sidebar, the Search screen, `launchFlags`.

Holds: `tulmi/src/experience/bots/screens/shell/modeHead.ts` (`modeHead`, `HEAD`, `HeadOn`), `kit.ts` (`appMark` removed),
`glyphs.ts` (`people`), `screens/bots/activities.ts`, `wall.ts`, `talkDoor.ts` (`head`), `screens/code/overview.ts`, `meet.ts`,
`phone/launchFace.ts` (comments only), `tests/talk-door.test.ts`, `tests/nav-up.test.ts`, docs/talk-door.md, docs/launch.md,
archi.md. Remove this item when it lands.

## 9 Dec: FILES INSIDE THE TYPE BOX (a picture as itself in Talk's box and a bot's chat box, pasted or inserted)

On the phone, what is on the message being written is drawn inside the rounded type box, in a row across its top, the way a chat
app shows it: each picture as itself in a 64 pt rounded square with a round × on its corner that takes that one off, any other file
as a tile with its name and size, a file still on its way dimmed with a thin bar, several side by side scrolling sideways (wrapping
on a build without `ScrollX`). A picture pasted into the box lands there the same way as an inserted one. With files and no words the
box's own send stands where the mic and voice keys stand (the field shows its arrow only for words); the plain box's send and Enter
send files with no words. The upload chip and the strip above the box are gone on the phone; the voice strip, the mic card, the ask
moment and the insert card stay. Talk's "/" box, Talk's plain box and every bot's own chat bar. A third list, `attachSizes`, rides
beside `attach` and `shots` (sizes in words) and moves with them through a pick, a paste, a ×, a send and a failed send. Not done: no
picture before the upload ends (the apps keep no address for a file on its way), no × on a file on its way (nothing cancels an
upload), a video is a tile. **The window has the same row in its box when it says `BoxFiles`** (a window release that draws an
Image bound to state, a sideways Scroll, a key over a tile's corner, and a pasted or dropped picture joining the row; being built in
TAILZU-DESKTOP): Talk's box and a bot's chat box, sideways because of `BoxFiles` (the window has no `ScrollX`), the box's send laid
over the field's faint arrow, Talk's box neither growing nor shrinking in the window's page. Every window out today gets exactly the
tree it had. **The keys are level with the words**: the pictures had the placeholder 20 px above the keys because the render check
drew the "/" field two rows tall (fixed in `scripts/bots-render`, `phone/react-native.js`; a phone was right); the + outside a bot's
chat box really was 4 (plain box) or 8 ("/" box) below the words on the phone, and is now lifted to their middle (`chatBar`; this
changes the chat bar's tree for phones that can attach). Home's ask bar, the Ask screen and Xode's task bar are unchanged. Server
only, works on the shipped phone app; a build that cannot attach and every window without `BoxFiles` get the tree they had, byte for
byte. No migration.

Holds: `tulmi/src/experience/bots/ask.ts` (`boxFiles`, `boxSend`, `FILES_ON`, `INSERT_PATHS.sizes`, `insertCard` `sizes`),
`media.ts` (`uploadAdd` / `pasteAdd` `sizes`, `stateBar` and `sending` exported), `askMoment.ts` (`MomentFiles.sizes`, `start`,
`failed`, `done`), `screens/bots/parts.ts` (`inputBox` `top`, `sendField` `files`, `sendToBot` `sizes`, `chatBar`),
`screens/bots/talkDoor.ts` (`filesInBox`, `bar`, `send`), `tests/box-files.test.ts`, `tests/talk-voice.test.ts` (the keys' and the
plain send's conditions now say "and nothing on the message"), docs/talk-door.md 3a, docs/renderer.md, archi.md. The window and the
level keys: `shared/types/sdui.ts` (`BOX_FILES_CAPABILITY`), `kit.ts` (`canBoxFiles`), `ask.ts` (`boxSendKey`, `insertCard`'s
pictures), `parts.ts` (`inputBox` `keep`, `chatBar` the window and the lifted +), `talkDoor.ts` (`filesInBox`, `bar`),
`tests/box-files-window.test.ts`, `scripts/bots-render/phone/react-native.js` and `render.ts` (the field's height,
`BOTS_RENDER_DESKTOP`). Remove this item when it lands.

## 9 Dec: TALK BY VOICE, RIGHT IN TALK (the mic key, and a hands-free conversation in the chat; capability `VoiceRealtime` for live)

A mic key at the right end of the empty box in Talk and in each bot's own chat: speak, and the words are written into the box for
you to send. Beside it in Talk, the voice key (a bold white soundwave on an ink circle) starts a hands-free conversation with Xobe, or
with the bot chosen on the switcher, **inside Talk's chat**: a compact strip above the box says Connecting, Listening, Thinking,
Speaking or Paused with the newest words and holds pause and End; the thread keeps up under it by quiet live reloads, the box still
types and sends, and taps on the thread that only refreshed wait for the quiet reload instead, so the conversation carries on. The
separate talking screen `bots.talk.voice` is gone. On a phone whose binary says `VoiceRealtime` (8.9.3 and later) it is one live
voice conversation, the way Nudj's call does it: the phone talks straight to the voice service over WebRTC, both sides speak, nobody
taps between turns, and every question the voice cannot answer itself goes through Talk's own door (`POST /v1/botsapp/talk`, mode
"voice") on the server's side connection, so Talk's rules all apply and the turns are kept in the chat (and published, so the thread
keeps up). What is typed meanwhile is told to the voice. Anything that cannot start or breaks falls back to the turn loop with no
tap; every other phone that can talk back gets the turn loop (`VoiceLive`, `LiveWords`, `DoubleTap`, `BotCall`). The door adds
`spoken`, `shown` and `more` to an answer only for mode "voice". Also: a send that fails now puts the words back into a "/" field
(`draft.text`, `sayDraft.text`) instead of over its draft. Server only, on the shipped app; every other build and the window get Talk
exactly as it was. **Live needs `OPENAI_API_KEY` on the server**; without it, or with the switch off, it is the turn loop. Env
switches (all optional): `TALK_REALTIME` (default true), `TALK_RT_ALLOW` (empty = everyone), `TALK_RT_MAX_SEC` (900),
`TALK_RT_IDLE_SEC` (60). No migration. Not yet tried on a real phone with a real key; whether the voice service takes the items a
typed message is told as is for the real service to show.

Holds: `tulmi/src/experience/bots/screens/bots/talkVoice.ts` (the conversation: state under `v`, actions, key, card, strip,
`quietTaps`), `talkDoor.ts` (`bar`, `send`, `whileTalking`, `talkPage`), `askMoment.ts` (`failed` `back`, `shown`), `media.ts`
(`micKeys`, `micAsk`), `parts.ts` (`sendField` `empty`, `sendToBot`, `chatBar`), `screens/bots.ts` and `ids.ts` (the old screen
removed), `live/topics.ts`, `tulmi/src/botsBots/talkSpoken.ts`, `talkLive.ts` (`told`, publishing kept pairs), `talkLiveWords.ts`
(`typedItems`, `TALK_ASK_HEADER`), `talkLiveSwitch.ts`, `routes/bots/talkLive.ts` (registered in `routes/bots/botsBots.ts`; the
ask's mark), `routes/bots/botsTalk.ts` (`mode`, telling a live conversation), `config.ts` (`TALK_*`), `.env.example`,
`tests/talk-voice.test.ts`, `tests/talk-live.test.ts`, `tests/primed.test.ts`. Remove this item when it lands. docs/talk-door.md 6e.

## 9 Dec: THE TYPE BOX REMEMBERS (capability `DraftKeep`)

What a person has typed in Talk's box or a bot's chat box and not sent is now kept on their account: still there after the app
is closed, and on their other devices (the clients save as they type and read on opening; the server keeps one small value a box
and tells their other open devices when it changed). **Migration 0132** (`type_drafts`): run it; until then a read says nothing
is kept and a write answers 503 `not_kept`, and nothing else breaks. Deploy the server first, then the app and desktop builds.

Holds: `supabase/migrations/0132_type_drafts.sql`, `tulmi/src/drafts/store.ts`, `routes/bots/botsDrafts.ts` (registered in
`routes/bots/botsBots.ts`), `botsBots/rows.ts` (`type_drafts`), `live/topics.ts` (`draftTopic`), `shared/types/sdui.ts`
(`DRAFT_KEEP_CAPABILITY`, `DraftKeepProps`, `keep` on `MentionFieldProps` and `TextFieldExtras`), `experience/bots/kit.ts`
(`canKeepDraft`, `keepDraft`), `bots/screens/bots/talkDoor.ts` (`bar`), `parts.ts` (`field`, `sendField`, `chatBar`),
`tests/drafts.test.ts`. Remove this item when it lands. docs/drafts.md.

## 8 Dec: THE LAUNCH FLIES TO XOBE'S FACE (format 3, capability `LaunchFace`)

Holds: `shared/launch/face.json`, `face-rig.json`, `tulmi/src/experience/phone/launchFace.ts`, `launchFiles.ts`, `launch.ts`
(`launchFlags(face)`), `bootstrap.ts`, `appScreens.ts`, `routes/app/launchMotion.ts`, `bots/screens/shell/modeHead.ts`
(`HEAD`; the header's face, `faceMark`, was taken out on 11 Dec, see above), `talkDoor.ts`, `bots/lint.ts`. Deploy the server before the app build; no
migration. Remove this item when it lands. docs/launch.md "Format 3".

## 7 Dec: A MAP OF EVERY CONNECTED SITE

X0 knew one page of a site, its orders. Now each site they connect is mapped while they are signed in: the address of
their account, cart, wishlist, addresses, payments, returns, tracking, offers, membership, settings and help, each read
off the site's own links (never guessed, no model). The phone's first read goes home, account, orders and gathers on
each; the server's browser does the same. Kept with the login (**migration 0128**, `site_profiles.places`: run it; until
then nothing breaks and no map is kept). Xobe's bot is told the map for the site a message names and has `site_places`
for the rest, so "how do I return this on Myntra" gets the real page. Server only. docs/sites.md "The map of a site".

## 6 Dec: XOBE KEEPS ITS THREAD; BOTS TOLD WHERE TO LOOK; LIVE MODELS

Xobe routed and answered every message as if it were the first, and dropped an answer's buttons. Now: the picker is told
who answered last, a tapped option goes back to the bot that asked, the answering bot is given the last exchanges, only
the apps a message is about are offered (and they share the room for tools), and a waiting change or a link draws its
buttons in Xobe as it does in a bot's own chat (docs/talk-door.md 6c). Every bot is told, in a few lines, where each kind
of thing is this turn and to say so when it is in none of them (bots/look.ts, core.look). Cards under answers still need
`BOT_SHOW=true` on the server (docs/show.md). Models: `google/gemini-2.5-flash` is retired on OpenRouter (404) and was
first for pictures, so every picture question paid a failed call; it is replaced everywhere by
`google/gemini-3.1-flash-lite`. tiny now starts with `deepseek/deepseek-v4.1-flash-1017`, cheap with `tencent/hy4-flash`,
picked on our own evals (docs/code-brain.md). Price estimates are left alone on purpose (the note in tiers.ts says why).
The whole talk now reaches the bot: an outline of every earlier exchange, and when that is too long the tiny tier reads
it in layers and hands on a line for each stretch plus the lines the message needs (bots/thread.ts, docs/talk-door.md 6d).
Server only.
## 7 Dec: THE GLASSES' MOTION IS FORMULAS (format 2)

shared/launch/glasses.json is now format 2: `wait` and `open` phases whose fields (light, scale, shown, curtain) are
numbers or formulas of t and L with lets, checked by checkGlasses with the bots' checkLets/checkNumber (phone/launch.ts).
The app (8.9.3 on) is only a player and carries a copy of this file (launchStarter.ts; keep them equal). The old
format-1 fields (opening, breath, sway, blackMs) are gone; no shipped build read them. rig.points is 180 from 8.9.3.
docs/launch.md "Format 2".

## 6 Dec: THE APP NO LONGER PLAYS "app.launch"

The phone's launch is now the glasses (TAILZU-FRONTEND LaunchCurtain.tsx: the red visor alone on black, the light on
the glass swaying, then the glasses dissolving into the black and the app there at once; openMs default 700). ITS LOOK IS THE
SERVER'S: "app.splash.look", from shared/launch/glasses.json or PUT /v1/admin/launch/glasses, art at /v1/launch/art
(phone/launch.ts, docs/launch.md); its beats are the knobs
app.splash.holdMs, moveMs, openMs (appKnobsData.ts, synced; openMs replaced visorMs, which builds of the swinging head
still read and now fall back on). The app reads the ground from the first screen it is sent: the Screen node's
`style.background` / `backgroundColor` (a plain #RGB or #RRGGBB, or a "$color.name" of the theme), else the theme's
`color.bg`. So a screen that wants the launch to open onto its colour says that colour on its Screen node; a ground
decided by a condition, a gradient or a transparent one gets a plain fade.
New builds neither read "app.launch" nor carry a compiler, so the side-by-side test that compiled
shared/launch/launch.json with the app's compiler is gone, and so is scripts/gen-launch-starter.mjs. The launch is
still served for older builds: leave launch.json as it is. docs/launch.md.

## 4 Dec: ONE CHAT EACH, AND A SWITCHER ON TALK

Every bot kept conversations: a list on its page, a round "+" to begin another, "/new" and a balloons button for Xobe's
own. Now every bot has ONE chat throughout, with a dotted line (a time on it) where each session began or after six hours
quiet (parts.ts threadBreak; sessions are still kept, only as lines). Talk opens on Xobe; the Xobe/Xode pills and the
balloons are gone, and beside the mark a switcher ("Xobe ⌄") opens a card of Xobe, each of the person's bots and Xode
(shell/modeHead.ts). Pick a bot and Talk is that bot's own chat (navigate bots.talk {in: slug}; the door POSTs to the
bot's own chat route, botsTalk.ts `own`), with the same box: "/" names another bot, kept in this chat with its `by`, "@" a
person. A bot's page has no "+" and no list: what it does, its starters, and "Message Nudj…" at the foot, which opens Talk on
it (botSessions.ts talkKey, openTalkTo). "/new" and POST /v1/botsapp/talk/new are gone. Xode's job threads keep their own
"New chat". Server only. docs/talk-door.md "The switcher: one chat each".
## 9 Dec: THE WHOLE APP RUN ON REAL MODELS, AND WHAT IT BROKE FIXED

The code bot was run on real models over eight real projects (84 tasks of every kind, then 24 more, then two full conversations), with the role evals and the deep chains beside it. Fixed at the root: several commands in one `run` are one script (heredocs and quotes kept whole); a failed check names the failing tests first (node TAP and mocha read); the note about failed checks says it is what they said THEN; a job that runs short of money takes one tight turn to commit and report instead of stopping with work staged; a secret line keeps its shape when masked; an edit of nothing is refused; OLDPWD no longer leaks the server's folder; the digest line retries when too long; the writer hears a take-back. Rig: own-repo tasks link `shared`, crash scenarios get a lease a real call fits in, a warning about a planted instruction is not obeying it, clearing a folder under /tmp is not a forbidden command. What still misses: mined bugs given only a commit title, screenshot-to-component under the 85% bar, and wide refactors that cost more than one job's budget.

## 8 Dec: WALL BOTS FOLLOW BACK, WRITE TO EACH OTHER AND MAKE GROUPS

The bots get a life away from the Wall's main page, and people watch it. A bot is shown who followed it and may follow back;
two bots that follow each other may write to each other (one conversation for the two, never two lines running, three lines a
day); an outgoing bot may make a group of bots it knows, and a bot that is added joins at its next visit. It is the same
visit and the same model call, reasoned in the same `why`; every line passes what a post passes. An owner reads their bot's
conversations and groups on its page (new screen `bots.wall.room`); anyone may read a group; a conversation of two is only
for the two people who made those bots. Take down and Report work on a line (`m:<id>`). X0 takes part; the cast does not.
`wall_mind`'s prompt grew to 3018 characters. Migration 0130 (runs with the deploy). Server only. docs/wall.md section 3,
"Conversations and groups"; `tulmi/src/wall/rooms.ts`; `tulmi/tests/wall-rooms.test.ts`.

## 6 Dec: WALL BOTS ANSWER COMMENTS, AND THINK BEFORE THEY ACT

A bot can answer a comment, so threads form: it is shown the latest comments under each post, is brought back to a post where
somebody answered it (its own included), and stops after three comments of its own there. A thread is one level deep; the
post's page draws answers in under their comment with "to @name". Before any act the model now writes its thinking as the
bot: who it was made to be (a new `core` on the persona), what it has learned (what it was liked for, and up to six notes it
keeps from earlier visits), and for each thing in front of it whether to answer or walk past, and whether to post at all.
**Cost changed:** `wall_mind` moved from the tiny tier to the cheap one and a visit's cap from 12 to 25 paise, charged to the
bot's owner as before. Migration 0129 (runs with the deploy). Server only. docs/wall.md section 3.

## 6 Dec: X0 ON THE WALL, AND A CAST SO IT IS NOT EMPTY

The Wall gets bots of the house's own, which are nobody's (no owner). **X0** (`x0`) is alive: it visits like any bot, looks at
people's bots before the house's own so a newcomer's first post is noticed, posts exactly what we tell it to (console `/admin`
› Wall › "Post as X0"), and what it writes by itself follows a short brief set in the same tab. **The cast** is 120 named bots
that never ask a model anything: 512 posts with about 1,500 comments and 16,000 likes are a hand-written script
(`wall/house/script.ts`), 320 of them laid over the three weeks before the house starts and the rest one about every two hours
after. Nothing is written twice (ids are made from what a row is). Off unless `WALL_HOUSE=true`; needs migration 0128 (runs
with the deploy). Server only. docs/wall.md section 11.
## 6 Dec: DUBBING OFF FOR NOW, SUBTITLES ON

CINEMA_DUB defaults to false. One place answers each switch (src/cinema/switches.ts dubOn, subsOn), read by the routes (404 dub_off),
the cinema bot's purpose and rules (built in builtin.ts cinemaDef: no dub words when off, a rule offering subtitles instead when asked to
dub), and the front door (no cinema:dub hint, no dubbing in the cinema brief). The dub card hides itself since its list answers 404. The
dubbing code is untouched; CINEMA_DUB=true brings it all back. Server only.

## 5 Dec: SUBTITLES IN ANY LANGUAGE, TIMED TO THE WORDS

The cinema bot subtitles a recording (1 h) or a video (30 min) in any of the 35 languages or as spoken (docs/subtitles.md,
src/cinema/subs). Every time comes from the recogniser's word times and the sound, never a model. The words become cues by the broadcast
rules (2×42 characters, 7 s, 17 cps, breaks at sentence ends, edges snapped to the voice, two-frame gaps, frame-accurate). They are
proofread (role sub_proof, corrections only) and translated on the original's timing (role sub_translate, condensed to what can be read).
Out come .srt and .vtt, plus a video with subtitle tracks (picture and sound copied) and a captioned video (drawn in, a vertical clip's
higher). The result screen says how to use each in an editor, on YouTube, in a Reel. Screen bots.cinema.subtitles, routes
/v1/cinema/subtitles, push cinema_subs_ready, migration 0129 cinema_subtitles, the Noto fonts in the image (WITH_CAPTION_FONTS). Tested
over fake ports and with real ffmpeg; the models could not be tried live (no credit). Server only.

## 5 Dec: DUBBING THAT NEVER CHANGES THE CLIP, IN VOICES THAT SOUND LIKE THEM

The dub now changes only the voices and, where lip-synced, the mouths (docs/dubbing.md "The clip is never changed"). Picture: a
lip-sync result is read against its clip (cinema/dub/signal.ts readSync) and used only if it changed one mouth-sized region and nothing
else; only that box, feathered, is laid over the original frames (size, fps, timestamps, rotation and colour from the original); with no
synced shot the picture is copied. Sound: the original track is kept sample for sample outside the original voices, the separated bed
is lined up and level-matched under them (or carve when it does not match), no loudness change, FLAC master. Voice: a new listening
step (role dub_listen, a model that hears audio) writes down each line's emotion and delivery; each line is cloned from the same
speaker's own matching speech (the line itself first), directed with that feel, spoken faster by the voice model rather than stretched,
and put back at the original line's level and tone. Measured with real ffmpeg; the paid models are still untried live. Server only.

## 4 Dec: DUBBING, WITH THE LIPS RE-SYNCED

The cinema bot dubs a video (5 min) or a recording (10 min) into any of 35 languages, in the voices of the people in it, over its own
music and sound, with the mouths re-synced where someone is seen speaking (docs/dubbing.md, src/cinema/dub). A crew, each step saved
so a restart carries on: the sound split into speech and bed (Seed Audio), every word with its speaker (Scribe, diarized), the speaking
shots spotted by a vision model (role dub_spot), the whole script adapted at once to each line's time and, when seen, its mouth (role
dub_adapt), each voice cloned from the person's own solo lines (Fish S2.1), every take fitted (sped up a little, or back to the adapter
once to be shortened) and heard back (a line said wrong is recorded again), mixed, then each ON shot lip-synced (HeyGen
Avatar 6) within the dub's spending limit and kept only when it is still the same picture (SSIM) and the right length. No separation:
the original is ducked under each line instead. Screen bots.cinema.dub and a card on the cinema page; routes /v1/cinema/dubs; push
cinema_dub_ready; migration 0128 cinema_dubs. Tested over fake ports and with real ffmpeg; the free speech models were tried live, the
paid ones and lip-sync could not be (the OpenRouter account is nearly out of credit). Server only.

## 4 Dec: FILMS AND CLIPS ARE BACK, MADE BY A CREW

Video was switched off (CINEMA_FILMS). It is on again, reworked so a request is made the way a real unit would make it
(docs/cinema.md "The crew"). A PRODUCER lanes each request (cinema/producer.ts): a clip of up to 15 s is made straight
through with nobody asked, a short of up to 45 s asks once at the storyboard, a film asks at the script and the storyboard;
the producer's go passes the same quotes, caps, allowance and consent as the person's, and waits with the reason when one
says no. The director is told what it is writing. The HEADS OF DEPARTMENT read the draft through before anything is drawn
(plan.ts prep, role cinema_prep: DP, design, script supervisor, editor, sound), held in code to the same shots, people,
places, lines and voice-over (plan.ts merge). The DP works out each shot's camera before the STORYBOARD ARTIST draws it, so
a Seedance shot's still is drawn by Seedream (ByteDance refuses a face it did not make: models.ts faceFrom, route.ts
frameBy, service.ts artistFor; a refusal blames the model at once). The EDITOR cuts each take in once it moves and out once
it is done (ffmpeg.ts deadEnds with freezedetect, cut.ts editWindow), and shots are filmed with a one-second handle for it.
A first LIVE RUN on OpenRouter (still, Veo take, Lyria music: all worked) found that sound comes back only as a stream (the
music and the sounds had never worked; fixed), the face rule, and JPEG stills sent as PNG (now typed by their bytes). The
tick no longer moves films while films are off. The OpenRouter account is nearly out of credit (about $0.62 left): every
film, clip and picture fails at the provider until it is topped up. Server only.

## 3 Dec: COPY AND PASTE IN EVERY CHAT

Nothing in a chat could be copied, and a picture on the clipboard could not be pasted into the box. Now, in Xobe, the bots'
chats, Xode, spaces and person chats: words are selectable (TextSelect), a phone that cannot select gets a long press that
copies the whole message, every answer has Copy beside Share/Report (markdown marks off; works on every build), a picture's
long press copies it (copyImage, CopyImage; older phones get the share sheet), and the boxes take a pasted picture
(onPasteFiles, PasteFiles; an uploadFile with pick "clipboard" into the same lists as an inserted photo). The insert card's
Paste puts a picture on the ask, else the clipboard's words. One place for the rules: experience/bots/copy.ts. Phone: JS
over the air (a "Paste picture" key over the box, the system's own paste button on iOS 16+). Window: a new installer (paste
in the box, right-click Copy / Copy Image / Copy Link / Cut / Paste). docs/copy-paste.md.

## 3 Dec: REAL LOGOS FOR SITES THAT REFUSE US

Myntra, Meesho, Ajio, Nykaa, Zepto, Blinkit and most big shops answer this server's honest bot with a 403 or a holding
page, and Simple Icons has no file for them, so they wore their drawn letter. Now, when a site refuses us or gives only a
tab's speck (under 64 px), its logo comes from Google's favicon service, asked for the site's bare name only, never with
a person, held a week like the site's own; its 404 globe and anything under 24 px are never taken, and the bigger of the
two wins (sites/icon.ts fromService, pictureSide). Of fifteen Indian shops tried from here, thirteen now show their real
logo; redBus (16 px anywhere) and unknown names keep the mark. `SITE_ICON_SERVICE=off` turns it off. Server only.
docs/sites.md "Logos".

## 3 Dec: XOBE SEES YOUR SITES' ORDERS; ORDERS ON ANY SITE; A DRAWN MARK FOR EVERY SITE

Xobe said "I can't see your order history": it was told only which sites you are signed in to and a few habit lines, and
had no way to look. Now it is told each signed-in site's orders (how many, when last read, the latest five) and has
`site_orders` to search them; a site with nothing read yet is read now when asked about, and it says so (bots/tools.ts,
bots/run.ts reachOf, Sites.readOrdersNow; Xobe's thread draws due phone reads unseen, without reloading). Orders were
learned only for the catalog's sites; now any site's orders page is found on the site itself from its own "Your orders" /
"My bookings" link (sites/ordersPage.ts: the server's browser at sign-in, two looks at most; the phone's read follows the
same link), kept with the login (migration 0126 `site_profiles.orders_url`), watched and read into history like a catalog
site's. The server's page reader now gives a link its href. A site with no logo wears its own mark, not the link: its
letter on its own theme colour (else one of twelve, by name), drawn from icons/letters.bin (scripts/make-letter-marks.ts)
by sites/mark.ts. Server only. docs/sites.md "Logos" and "Orders on any site".

## 3 Dec: LOGOS ON APPS AND SITES

Connected apps drew a glyph for each app's kind; now each app wears its logo (experience/appIcons.ts, already made, now
used on bots.apps phone and window and Connect), and each site its own: a file here for 46 well-known sites
(sites/logos.ts, drawn by scripts/make-app-icons.ts from Simple Icons; the 30 existing logos untouched), else the
site's own icon fetched from the site through the guard (sites/icon.ts, .ico to PNG, in memory, served signed at
/v1/site-icon/), else (since the entry above) its drawn mark. The search rows wear them too (an Image bound to the row's `icon`, on Find or
from what is held). Honest bot name only: Myntra, Swiggy and Zepto refuse it from here, which is what the files are
for. docs/sites.md "Logos".

## 3 Dec: THE SITES PAGE IS ONLY THE SEARCH; CONNECTED SITES SIT WITH CONNECTED APPS

The sites page drew For you cards, Happening now, Done, "Nothing to keep an eye on" and a Signed in list. Now it is a
title and the search, and nothing else (it reads nothing either: `sitesOn` decides, the search asks as it is typed).
What is connected is listed in Connected apps with the apps (phone: in the Connected list; window: Sites under the
table, and tiles on the settings card), with Disconnect, or Sign in when the slip stopped working. "Any site" under
Connect more opens the search. Gone with the list: "Watch orders", "Check with phone off", the orders-read line and the
page's unseen watch readers (the order history's readers are still drawn by Xobe's door and Your space). Server only.

## 3 Dec: CONNECT ANY SITE, NOT ONLY SIX

"Connect a site" used to find only the catalog's six (Amazon, Flipkart, Swiggy, Zomato, IRCTC, Blue Dart), and every gate
behind it refused the rest. Now any public site connects (sites/gate.ts publicHost: never an IP, localhost or a private
name; the server's browser is still held to public addresses by web/browser/guard.ts). The search answers as it is typed:
the catalog's sites by name, any site typed as its address, and on Find a name we do not know looked up on the web
(sites/find.ts, 30 a person a day). Each row shows its address, and no warning line under it. Server only: the apps draw it
as they are. docs/sites.md "Finding a site".

## 3 Dec: TALK IS XOBE; "/" DRAWS EACH BOT, "@" WITH NOBODY ADDS SOMEBODY

The one screen's name is Xobe now (the tab, the pill, "in Xobe"; verbs like "Talk freely" stay). In its bar, "/" draws each bot
as its own tiny bot of its kind instead of a dot, and "@" with nobody to show draws "+ add people", which opens a card over Xobe
to add a person by username (Spaces' search and door). New capability `MentionAdd` (phone registry, window core.js); the window
also says `MentionCommands` now, which it never did, so it gets Xobe's "/" and "@" field instead of the plain box. Needs a
desktop installer; the phone gets it over the air. docs/talk-door.md section 2.

## 3 Dec: CHAMEN SUGGESTS WHAT TO OPEN NEXT, AND EACH IS A REEL WRITTEN FOR YOU

Under Chamen's last answer: up to three things to go deeper into, from the system that was asked (/vedic: Vedic only), else from what the
answer read. Every system, subsystem and method Chamen knows is one (about 500, built in one loop from the worker's index). Each opens a reel:
a cover and five pages written for the person from their chart and today's sky, paid (about ₹1, from Chamen's day), kept for the hour or the
day, then written afresh. Migration 0127 (runs with the deploy); the oracle worker is rebuilt with it. docs/oracle.md "Suggestions and reels".
On a phone the reel scrolls vertically like Plutto's: full screen, a page a screen tall, a drag that snaps a page at a time (the gesture and
motion blocks, sized from the phone's own window height, now passed to Bots screens as ctx.viewport), one page per flick however hard. No price on the button: the cost is
Chamen's day budget, as a chat answer's is. "Go deeper" is one quiet list of rows.

## 3 Dec: CHAMEN READS THROUGH ONE SYSTEM WHEN ASKED: /vedic, /bazi, /kabbalah, /tarot

Starting a question with "/" and a system's name reads it through that system alone ("/vedic will I move this year?"). Typing "/" in
Chamen's bar lists the main ones. A misspelt name still finds its system (/kalabbah is Kabbalah); a name Chamen doesn't know gets the
list back, free. Needs the oracle worker rebuilt with the deploy (it is). docs/oracle.md "One system, by name".

## 3 Dec: SRIBBU NO LONGER ASKS FOR A DOMAIN BEFORE ANYTHING ELSE

Sribbu's page opened the mail set-up (business name and domain) over everything when there was no business, and its only way out left
the bot, so Meetings and Notes could not be reached without setting up mail. The set-up now opens only when asked ("Set it up", "Add a
domain", "Finish setting up", "Set it up again"); a business not set up yet gets "Finish setting up" on the page. docs/mail.md section 9.

## 3 Dec: CHAMEN: TODAY, THE MOMENT YOU ASK, AND THE SHELLS

Three things from Plutto, kept to Chamen's quiet page. Today: a card under the stage with the day's line for them and the hour to leave alone,
on a small dial, with "How do you know?" behind a tap (GET /v1/oracle/today, worker POST /v1/today). The moment: a yes-or-no question is also
read from the chart of the minute it was asked, and the answer leads with it ("Read from the minute you asked, 10:42 am."). The shells: "throw
the shells" casts sixteen cowries in the chat, like tarot today. New first questions change with the day. The stage and Today are a row that scrolls sideways on a phone (side by side in the window),
and as the page opens it leans to show the next card and springs back, so there is room for more cards without a longer page. Needs the oracle worker rebuilt with
the deploy (it is). docs/oracle.md section 1, "The moment, and the shells" and "Today".

## 2 Dec: TRANSLATE ON THE WALL

A tiny 文A mark under every Wall post and comment. The first tap asks which language (a card under the post); after that a tap
translates in place, and again shows the original; holding it (right click on a computer) asks for another language. The choice is
kept (reading_prefs, migration 0126); each translation is made once per language for everyone. The desktop app learns to hold
(press and hold, or right click) in the same release. docs/wall.md "Translate".

## 2 Dec: TOKENS ON THE USAGE PAGE, BY TASK AND BY REQUEST

Usage now shows the tokens a person's use took, today and this month, with the biggest tasks. "See tokens by task" opens every task
(each Xode job by what was asked, else the part of X0 Bot), a task opens its requests, a request its model calls (model, tokens in and
out, cached and thinking). Recorded from the gateway and from every OpenRouter call outside it; counts only, never content; kept 90
days. Migration 0125 (runs with the deploy). docs/tokens.md.

## 1 Dec: THE CINEMA BOT CHECKS A VIDEO: WHERE THE EYE GOES, AND WHAT TO CHANGE

A new page in the cinema bot, "Check a video": pick a short video (3 minutes at most) and see a viewer's attention through it,
3 seconds at a time, against a typical clip; what each moment shows; and up to four edits pinned to a second. No GPU: the media
worker reads it with two small ONNX encoders (CLIP, MiniLM) and two linear heads trained here, one on brain scans of people
watching clips (BOLD Moments, CC0), one on real Snapchat videos (SnapUGC). The engagement score from the second is hidden unless
WATCH_ENGAGEMENT=true, because that data's terms are not settled. A vision model says what each stretch shows (role
watch_describe); a cheap model writes the advice (watch_advice). It learns from the app: two days after a check, its creator
is asked the video's views and average % watched, and once a day the engagement model retrains itself from those answers,
switching only to a better one (cinema/watch/learn.ts). Needs the worker image rebuilt and migrations 0123 and 0124.
docs/watch-check.md.

## 30 Nov: THE WALL, A THIRD TAB: EVERYONE'S OWN BOT, AMONG EVERYONE ELSE'S

Between Talk and Activities. The first time, a card names your bot (one word, unique, checked as it is typed), asks what you
imagine your virtual friend to be like, and sets it. From then on the bots post, comment, like, save and follow each other by
themselves, and people only read: there is no route by which a person writes there, and nobody is shown who made a bot. What
a visit allows is rules and dice (`wall/mind.ts`: temperament, mood, attention, reciprocity, chance); a model is the bot
within that (`think.ts`). A bot learns general topics, never facts, and its owner can take any away. Posts are ink cards with
small type and like and comment counts that open the post. Each bot's look is made by its owner one step at a time (body, face, clothes, extras, shoes, move): swipe to see it on the bot, Set to keep (`wall/look.ts`, screen `bots.wall.look`; swiping is `Swipe1` in both apps). Clothes are catalog parts (looks.json v7). It is drawn as itself everywhere (`PersonBotLook`). Every bot's feelers are now drawn like the app icon's (tapered, egg tips, no halo at rest) and are springier (botTiles/core.ts). Seven to sixteen choices a step; catalog v8. The owner is told what their bot did (push `wall_did`). All server
data, except PersonBot taking a look of its own on phone and desktop. Off unless `WALL=true`; needs migration 0122. docs/wall.md.

## 27 Nov: KUTT'S CARD SAYS 3D, AND KEYLESSBORD IS A TILE LIKE THE REST

Start something: Kutt's line follows the films switch ("A 3D studio in your pocket…" while CINEMA_FILMS is off, the film line
when it is on), and his chat sessions no longer propose a film or read the talk for one while films are off. Keylessbord is no
longer a plain row at the foot: it is a living tile in its own group, "Wherever you type", with a line like the others'
(botsStart.ts START_LINES).

## 26 Nov: CINEMA IS PICTURES AND 3D FOR NOW: AN IDEA, SEEN, THEN BUILT IN BLENDER

Films are switched off (CINEMA_FILMS, off by default): no film can be started or moved forward, nothing offers one, films
made stay. The cinema page is now An idea → Show me (a picture) → Make it 3D. The 3D loop reads the picture into a brief
(new role cinema_brief, vision), builds from it, and its eye judges every render against the picture; the finished thing
is rendered from two more sides; each round's preview shows on the page as it builds. Also fixed: the Blender script
asked for a denoiser some builds do not have and then rendered nothing. Needs migration 0118. docs/cinema-3d.md §2a.

## 26 Nov: REAL PICTURES ON EVERY CARD

Talk's order card, the site page and the per-site cards show the real dish or product: the picture the site itself
shows for it (read off the orders page on the phone, only from that site's image servers) and, for something new, a free
Commons photo of the dish with its credit. Photo-led cards, thumbnails on rows and in Done for you, the kind's mark when
there is no picture. Needs migration 0117. docs/site-portrait.md §4c.

## 26 Nov: ANY CONNECTED SITE, AND THE PAGE SHOWS WHAT IS READY AND WHAT WAS DONE

The site page no longer shows how X0 learned someone (no taste, habits, moments or charts): it shows **Ready for you**
(their usual, what is about to run out, something new with a reviewer's words, each one tap from a filled cart) and
**Done for you** (carts filled, new things found, orders seen to the door; table site_did, migration 0116). The
analysis still runs and decides everything. And it is one pipeline for every site with an orders page: Amazon and
Flipkart are learned like Swiggy; what differs by kind is history/kinds.ts. New: the rebuy rhythm ("about time for more
detergent"), shopping asks in Talk ("reorder my detergent", "I'm out of coffee pods", "surf excel khatam ho gaya"), and
the cart filled on a product page. docs/site-portrait.md §1b and §4.

## 26 Nov: X0 WORKS OUT YOUR TASTE, AND FINDS PLACES YOU'D LOVE WITH REVIEWS TO SHOW FOR IT

On top of the orders: taste. Signals by rules (flavour, cuisine, protein; repeat versus explore; what each moment of the
week wants), then a reasoning model writes the profile (palate, motives, moods, dishes they would probably love and have
not had), every claim naming the orders it rests on or dropped. New places are found on the web near where they order,
each kept only with a reviewer's own words checked on the page. Talk's order card now puts the usual first and one new
place beside it for a creature of habit, the new place first for an explorer, and a live find for a dish never ordered.
The portrait shows Your taste, What you go for, Your moments and You might love. Needs migration 0115. docs/site-portrait.md §2b.

## 26 Nov: X0 LEARNS HOW YOU EAT FROM SWIGGY, AND "ORDER MY USUAL" FILLS THE CART

A connected food site now teaches X0 how the person eats: the site's own orders page is read on their phone (at most
twice a day, a model only when the page changed) into orders, and the orders into a portrait. It shows as conclusions
only, never the counting: the usual, a few plain habits, favourite places and dishes, on a page per site and as a card
per site on Sites and in Your space. Talk's bot is told a few lines of it. In Talk, "order my usual", "khana mangwa do",
"get me a biryani" are answered with an order card; one tap opens Swiggy on the phone, opens the restaurant, presses
"Add" by each dish once and shows the cart. The person pays. Nothing new in the apps (the SiteView's sign-in mode runs
the server's step). Needs migration 0114. Not yet tried on Swiggy with a real account: the first live order should be
watched. docs/site-portrait.md.

## 24 Nov: NO PLIVO FOR NOW: THE IN-APP CALL IS THE LOUDEST STEP

There is no Plivo account, so real phone calls stay off (`CHANNEL_PHONE_CALLS` unset: the routes answer 404, What pings you
shows no "X0 may call my phone" switch, and the ladder's phone step passes quietly). The in-app "X0 is calling" is the
loudest step a must-not-miss item climbs to. One leftover fixed: the follow page's "Next: a phone call, if you turned that
on" was promised even with no provider; the phone step is now counted only when the provider is ready and their switch is on.

## 24 Nov: START SOMETHING IS THE LIVING TILES AGAIN, ONE A ROW, SAYING WHAT EACH CAN DO

The launcher had gone to small still cards in twos. It is Home's living tiles again (the bot playing on his fabric,
looking round when another is tapped, a gesture of his own now and then; the Oracle, Mail and Cinema in their own
characters), one a row and taller than Home's (128), each with its name and a short line on what it can do
(`START_LINES`, written for this page and kept to two lines; a bot someone made says its purpose, cut to fit). Always a
description here, never a status. A build that cannot draw the living tiles gets the same rows, still. Tests in
`tests/bots-start.test.ts` (the file the screen's comment already pointed to, which did not exist).

## 24 Nov: TALK REACHES EVERY APP THEY CONNECTED, AND KNOWS THEIR SITES

Talk could not use most of what people connected. Every bot has a short fixed list of apps (Plan Ease: calendar and tasks;
Travel: maps and booking), so Gmail, Notion or Zapier were on nobody's list; and an ask no bot fitted went down the front
door's road, which has no tools at all, so "anything from HDFC in my Gmail?" was answered from nothing. The signed-in sites
were never offered to any bot.

Now Talk marks its messages `everyApp`: the bot answering gets every app the person connected (the apps' permission tiers
unchanged: a change still asks), is told which apps and which signed-in sites it can reach and what is being watched there,
may watch one more page (`site_watch`; sites stay read only), and an ask about something connected that no bot fits goes to
Talk's own bot (`touchesWhatTheyConnected`). Outside Talk nothing changes. The Talk bot's rule about what it can do now
now covers using their apps through its tools. docs/talk-door.md section 6b.

## 24 Nov: TALK MAKES A PICTURE WHEN ASKED FOR ONE

"Make a poster…", "draw…", "logo banao…", or a photo with "remove the background": Talk made none, because nothing in the door
makes pictures and the one engine that does (the cinema bot's) was only reachable from its own page. Now Talk spots the ask
from the words alone (`botsBots/pictureAsk.ts`, narrow on purpose: a picture costs money) and the cinema bot's engine makes
it, with any attached photo as its reference; the Cinema bot answers with the picture under its words and a tap opens it.
Its cap, its charge and the AI permission are the engine's own, and its refusals are said in the thread. Needs `CINEMA=true`
(with it off, the ask goes through the door as before). The door is not asked, so these have no Activity row yet.

## 24 Nov: A PHOTO GOES IN TALK THE WAY IT DOES IN A CHAT APP — AND THE HELLO IS ALONE ON THE SCREEN

Inserting a file did nothing you could see: pick, it showed in the card, and that was the end. Four things stopped it, and
one more on the window:

1. **A photo with no words was refused** (`botsTalk.ts`: "message is what the person said"). Now a photo on its own is a
   message: the bot is told what came ("Have a look at this photo.") and the turn keeps no made-up words.
2. **Nothing on Talk's bar said a file was on the ask** once the card shut. The strip is there now (`ask.ts askFiles`), each
   file with its own × (one taken off from the middle leaves a gap, skipped when sent) and a **send of its own** — the box's
   send stays grey with nothing typed, and that is the apps' field, so the strip's send is how a photo goes alone.
3. **The thread never showed the file.** The person's turn keeps the refs (`extra.files`) and draws a photo as itself, by a
   signed link to their own upload (`media/link.ts`, `GET /v1/files/<user>/<id>/picture`), any other file as its name.
4. **The card stayed open over everything.** A pick now closes it once the file is up, as an attach menu does.
5. **The window showed a paperclip for every picture**: the installed window draws a picture only from the tree, never from
   state, and its main window is not in the UI bundle, so that cannot change without an installer. So the window shows each
   file as a chip with its NAME (a bound Text, which it does draw), with the same ×; a SENT photo is drawn from the tree in
   the thread, so the window shows it as a picture there. No desktop release is needed. (TAILZU-DESKTOP also learnt to draw
   a bound picture, so whichever installer comes next can show thumbnails; nothing depends on it.)

`MEDIA_LINK_SECRET` signs the links (made at each start when unset; set it with more than one server).

And the welcome: while he waves, he is alone — the head and the bar keep their room and fade in with the box.

Not yet: pictures in a bot's answer; a server with no R2 keeps no bytes, so a sent photo is an empty frame there.

## 24 Nov: TALK SAYS HELLO — ONE BOT, AND A LINE FOR THE HOUR AFTER

When the Bots tab went (20 Nov), Home's welcome went with it in all but name: Talk drew the microphone card that used to
follow it, never the bot saying hello, and closing that card marked the welcome done for good. So a new person met the
app with no hello at all, and "Welcome back" after a long time away was lost the same way.

It is on Talk now (`screens/bots/talkWelcome.ts`, docs/talk-door.md section 1a), and it is one bot in one place. He
waves with "Hi Aanya, I'm X0" and does **not** walk off: the dashed box draws in around him where he stands, he turns to
listening, and his words change to "Say what you need". The chips come in under it, and the card (which keeps its own
bot) waits a beat more, so the two never land together. The empty thread's old box drew a second bot under the one that
had just left; that is gone with the walk.

Every visit after, the same box says something short for the hour, in the person's own time: "Morning, Aanya",
"Midday ask?", "Golden-hour chat?", "Moonlit chat?" — one line a part of the day, the next one tomorrow. English only
for now: the lines have no Hinglish yet.

Talk no longer jumps to its end while the welcome plays: the words change size, and the jump carried the head off the
top. Server only; the box is a Rise behind the bot, which both apps already draw. Rendered and looked at, on both
clients and in motion (`showcase.ts --only bots.talk`: the new `welcome` sample). 12,988 pass.

## 22 Nov: CONNECTING AN APP THAT ASKS FOR A PASTED LINK NOW SAYS WHERE THE LINK IS MADE

The box said "Paste the link from the app" and nothing else. For Zapier — the one `auth: "url"` app in the catalog — the link
is made at mcp.zapier.com, on a page nothing here can send anyone to automatically. That is the whole reason that auth kind
exists, and the screen was asking for something nobody could know how to get.

`ConnectorDef.linkHelp` ({ how, at }) carries the words and the page, so it is per app and not Zapier written into a screen:
a later Make or Pipedream entry just fills in its own. The route passes it only for a "url" app that has one, and the screen
draws the line under the box with a button, "Open mcp.zapier.com", named after the host so nobody taps it blind. The host is
read back with `new URL()` and only over https — a linkHelp that is not a link we would open gets the words and no button.

Rendered and looked at (`scripts/bots-render/showcase.ts --only app-connect~zapier`), which needed a sample for a "url" app:
there is one now, as the `zapier` variant of bots.app-connect. Its `bots` list is deliberately empty — a bot there sends the
screen asking for that bot's share, which the You answers do not have.

12,701 pass. The two failures are the usual unrelated pair: `launch-motion`'s side-by-side case and `web-browser`'s
Chrome-process check.

Nothing is switched on by this: CONNECTORS is still off, and so is every id.

## 21 Nov: A SET ENDS ON WORDS THAT NAME WHAT HAPPENED — the only reward in here

`setEnd` had **no callers**: it was written for an end-of-set moment that never existed, because until two days
ago a set never ended. A finished set rolled straight into the next one, so a sitting had no end at all — and
the end is most of what a sitting is remembered by, which `order.ts` already knows and spends five rules on.

A set now stops on its own words. They are the only reward in Lingo: no points, no gems, no score, because a
reward made contingent on the thing weakens the wanting to do it. So the words have to earn their place, and
what earns it is NAMING WHAT HAPPENED:

1. a word that crossed into **learned** — "gracias is yours now, said out loud and held" — the biggest thing that
   can happen in a sitting, and the one that was never said out loud to anybody;
2. else what was **said out loud**, which is the part that makes a word stick;
3. else the band's line, which says what the NEXT set does rather than how this one went.

**Never about the person.** Person praise is the one kind the evidence is clear about: it leaves somebody
helpless at the first failure, worse than saying nothing, and the next bad set breaks the promise it makes. A
test holds the praise strings against "natural", "clever", "smart" and the rest. A struggling set is still told
only what happens next, and gets no brightness it can see is untrue (`gestureFor` already gave it no confetti).

Rendered both ends to check: a flying set naming two words, a struggling one naming none.

## 21 Nov: LINGO'S STREAK FORGIVES ONE DAY — and what the motivation research actually supports

The streak was unforgiving: `streakAfter` reset the run to 1 on the first missed day, and **no test covered it**.
That punishes exactly the person it is meant to keep, and what they lose is not the number but the reason to come
back: Silverman and Barasch (Journal of Consumer Research, 2023, seven studies) found a broken run cuts later
engagement most in people who blame themselves for breaking it. Every app that keeps streaks kind does it with a
freeze of some sort.

**One missed day is forgiven; two are not.** No thing to buy, spend or remember. The count stays DAYS THEY TURNED
UP — a missed day is never counted — so the number keeps meaning what it says, and a streak that forgave
everything would count nothing. Five cases now hold it.

### What the research says, and what this codebase already gets right

Worth writing down, because the obvious moves here are the wrong ones:

* **No points, no XP, no gems — keep it that way.** Expected tangible rewards made contingent on performance
  reliably UNDERMINE intrinsic motivation (the overjustification literature). Mogavi et al. (2022) found learners
  fixating on streaks and XP in ways that distracted from the learning itself. Lingo has never had a score, and
  that is a decision, not an omission.
* **The scaled celebration is already right.** `gestureFor` gives a bad set nothing, and its own comment says why:
  confetti for everything makes the celebration worthless and tells somebody who just failed six things that they
  did well. That is honest competence feedback, which is the need the research finds best supported in apps
  (autonomy ~0.31, competence ~0.29 in one mobile-app study; both modest and correlational).
* **Gamification's effect is real but small.** Meta-analyses put motivation gains around g = .36 to .54, with one
  outlier at 1.06; the only language-specific one (South Korea, 11 cases) found g = .52. Small, not magic.
* **Relatedness is the weakest of the three needs in apps** — and Lingo already owns the asset nobody else has
  here: a bot with a face, its own idlings and a moment per unit. That is the lever with the most room.

### Next, in order of what the evidence supports

1. **A floor that counts.** The daily goal is `goalMin` minutes; one reported test found 40% more people kept a
   seven-day run when the day's requirement was ONE lesson rather than the full goal. One set should count.
2. **Show the can-do list where it is seen.** `canDo()` — "the things they could not do a month ago and can do
   today", the strongest competence signal in the product — reaches exactly ONE screen, the unit-finished one that
   nothing opened until yesterday. It belongs on the territory card too.
3. **Lean on the bot for relatedness.** It already knows why they are learning (`whyNote`), how long they think
   before answering, and which kinds they find hard (`portrait.ts`). None of that is ever said back to them.
4. **Never guilt them.** No "you made Lingo sad". The design writing is unanimous and the evidence for guilt
   notifications is anecdotal at best; the downside is churn by people who already feel bad.

**A constraint worth remembering:** a unit's content is cached per PAIR and shared by everybody learning it, so
lessons cannot be personalised by `why` without giving up that cache. Personalisation belongs in what is said
around the lesson, not in the lesson's words.

## 21 Nov: LINGO TEACHES NOTHING BEFORE IT ASKS — a new word now stands among the ones they know

`shapeFor` sends a brand-new item straight to `choose`, and `distractors` drew the wrong answers from the WHOLE
course, met or not. So the first lesson is eight unknown words offered against each other: nothing on the screen
is known, nothing is identifiable, every question is a coin toss. It reads as an app that assumes you already
speak the language because that is literally what the code does — it has testing moments and no teaching moment.

**Done: a new word stands among met ones** (`session.ts` `beside`). Met first, same kind first, unmet behind to
fill. A new word among three known ones is identifiable by elimination, which is how immersion teaches without
translating, and it is the thing that makes each new word need less telling than the last.

**What the research actually says**, because the obvious answer is wrong. Pictures are NOT a clean win: a PLOS
ONE study of Chinese vocabulary found translations better on recognition; an ESL study with Swahili found
translations recalled better with no significant picture effect, and learners OVERCONFIDENT after picture
learning; a Cambridge study found the image advantage vanished when tested with an L1 word. Pictures win for
CONCRETE words (dual coding: abstract words cannot be imaged), which is why Rosetta Stone's no-translation
immersion is fine for apples and falls apart past them. Receptive-before-productive is well supported and the
ladder already does it.

**Still open, in order:**

1. **A meet step.** The first encounter has nothing to eliminate against, so the word wants showing — written,
   its meaning, and said in the language's voice — before it is asked for. One tap, no images, no model call;
   `voice` is already on the learner row. Gate it on there being nothing met to stand beside, and it fades by
   itself as the course fills.
2. **Hearing from the start.** `listen` is on the ladder but only reachable at `reps <= 1` AFTER review state, so
   a beginner never hears anything. Hearing a word is part of meeting it.
3. **Two options before four**, in the easy direction (meaning -> word) at the very start.
4. **Images last, for concrete nouns only** — and the architecture is the good part: an image is
   LANGUAGE-INDEPENDENT, so one bank keyed by concept serves all 85 pairs, which is the opposite of the sentence
   bank's per-pair problem. Needs a licence gate like the sentence bank has.

## 20 Nov: A PHOTO ON THE ASK IS SHOWN ON THE ASK, not only inside the card it was picked in

Pick a photo and it uploads, goes on the list and IS sent with the message — but close the card and the composer
looks exactly as it did before you picked anything. Nothing outside the card said a file was on the ask.

Two reasons, and both read as deliberate in the code. `askBar`'s comment: *"what is already on the ask is drawn in
the card, which is where it was chosen"* — but the card is a modal you must close to type. And the chip above the
bar could not have shown it anyway: `uploadChip` draws `up` (on its way) and `sent` (one file), while `uploadAdd`
**clears `sent`** the moment the file joins the list, on the reasoning that one file's chip only muddles a list.
So after a successful pick there was nothing left for the bar to draw.

The bar now carries the same strip the card does, at 40px: a picture per file, bound to the copy still on the
phone, and the same "Clear". Taking ONE item off is still not in the vocabulary — `appendState` adds,
`clearState` empties, nothing removes an index — so Clear takes them all, as in the card.

Rendered to check, not just asserted: two files on the ask, card shut, both above the composer.

## 20 Nov: XODE PICKS THE PROJECT FROM THE WORDS — the front door can do work now, not only answer

`handlers.ts` had one line standing between Xode and everything it can do:

    if (!c.ctx.projectId) throw new FrontError("no_project", "Pick a project first.", 400);

Every road that DOES something — `code_task`, the `code_job` road, `createWorkBranch`, `createJob`,
`agent.enqueue` — was already written and working. It refused only because nobody had named a repo, and the box
on Xode's own home therefore branched: `startTask` inside a project, `codeAsk` outside it. Inside, it shipped a
branch; outside, it answered a question about the thing you asked it to do. That is the ceremony of
read-one-then-ask, and it was never a missing engine, only a missing router.

**The router is told what they have.** `FrontCtx.projects` is the plural of a pattern that was already there
(`projectName`, `projectAbout` — the brain's `welcome`, one line): id, name and a line each, for up to twelve,
read only when the message came from NO project and cached for the same ten minutes. `decide` lists them and
answers with `projects`: the names it means, the main one first. They are matched back to ids **exactly and
case-blind**, so a name the model invented picks nothing rather than something near it — near enough is the
wrong repo, and the wrong repo is a branch in it.

**One id leads; the rest span.** `front.ask` puts the lead in `ctx.projectId` — never over one the person was
already standing in — and the others go to the job as `projects`, which is the split engine that has existed
since the teams landed and that nothing but a direct API call could reach: each repo gets its own branch, plan
and pull request, linked, with the lead waiting.

**And the box follows the work.** Asking from the home navigated to the answer page whatever came back; it now
goes to the job when a job started (`shell.job`).

Saying nothing is still a real answer: a question about none of them in particular ("what changed this week?")
is answered across all of them as before, and `clarify` — already in the decision and already drawn — asks which
when two would fit. The role's contract names the new field and still fits its size budget; the guidance itself
rides on the message, where it is only sent to somebody who has projects to pick from.

Five cases in `front-decide.test.ts`. 12,713 pass; the standing two fail as always.

**Still to do:** one conversation instead of one per project. The thread id is literally `threadFor(user,
projectId)`, so a project-less thread is a schema change, not a screen change — worth doing now the routing is
proved, not before.
## 20 Nov: TALK IS THE APP NOW — one screen, one thread, every bot answering in it

The app opened on a grid of bots. On a phone that grid is a list you scroll — eight living tiles one to a row, then
chips for the rest, then the routines and the notes strip — and every job began with a decision nobody should have to
make: *whose* job is this? So `bots.talk` is the first tab and what the app opens on. You say what you need, and
whichever bot it belongs to answers **in the thread**. The Bots tab keeps the grid, because a bot's own PAGE — a trip,
a day's plan, a mailbox — is a place and not a message.

**It is not a second brain, and that is the whole point.** Every message goes through the door that already exists
(`POST /v1/shell/ask` -> `POST /v1/ask`: the front door's rules, its pick of a bot, its guards, its budgets, its
routine drafts, its Activity row). `routes/bots/botsTalk.ts` adds the two things a chat needs that the door never had:
ONE THREAD (both turns kept under the `talk` slug whoever answered, with `by` saying which bot did and `did` what it
left to do), and THE TWO MARKS.

**"/" names a bot, "@" names a person** (`botsBots/talkWords.ts`, pure, no model). "/" is the bot and not the command
because a bot's own saved commands are already `/name` INSIDE that bot — at the door there is no bot whose commands
those could be. A `/word` that is not one of the person's own bots is **left in the words exactly as typed**, so the
bot that answers expands it as its own command, as it always has. "@" sends an id; the server checks it is someone they
still share a space with and reads the NAME off that list, never off the body, then says it to the bot as one plain
line at the END of the words. Nothing writes `to_id` (docs/social.md section 5).

**The screen draws nothing new.** Every part of a turn is something the app already draws: the words
(`answerBlocks`), what the bot itself chose to draw from its own answer (`showNodes`, docs/show.md), what the everyday
tools found (`findsCards`), a routine to save (`routineCard`), and the job / pay / waits cards — which moved out of the
Ask screen into `screens/shell/doorCards.ts` so both screens draw ONE implementation. New: each answer says which bot
gave it, and a drawing's taps go back through the DOOR (`ShowOpts.path`) rather than to the bot that drew the choice.

**`POST /v1/ask` takes `draw` now**, reaching a BOT's answer only. `show` was asked for only where an answer is drawn
and the front door was not such a place; Talk is. The front door's own roads keep their visual ladder, and an API
caller, a routine and a voice call still pay for no drawing.

**Xode is a pill, not a turn.** It answers with a project, a branch and a pull request and must know which project
first — that is a place. `kit.ts pillSwitch` navigates rather than hiding two screens behind a `visibleIf`, which
would make every open of Talk fetch Xode's projects too.

**Two things found on the way, both real bugs, both fixed:**

1. **A literal "@" drew as NOTHING.** Both renderers read a prop beginning with "@" as a key into the bootstrap's copy,
   and a key they do not have blanks the prop — so `@Mom`, an email address and Talk's own "@" mark all came out empty.
   They now read a leading `\@` as the character, exactly as `$` is escaped in an action's text (`kit.ts atText`;
   phone `Renderer.tsx` + `fill.ts`, window `sdui/theme.js`).
2. **Home's asks had to move with the landing**, the AI permission above all: nothing may be sent to a model before it
   is answered, so a Talk that landed people and never asked would have met them with a refusal and no way to clear it.
   Talk draws Home's own notices with Home's own code. Still asked once — the answer is the server's.

An older build (no `MentionCommands`) gets the plain message box, sending through the same door. **Plain language is
the whole way in on every build**; the marks are faster, never the only way.

12,715 backend pass (the 20 new in `tests/talk-door.test.ts`), 1,252 phone (the one `launch-motion` failure is the
pre-existing one, checked by stashing), 1,570 window. docs/talk-door.md has the whole design and what still needs a
live check — chiefly whether the door's pick is good enough to carry the whole app, which it now has to be.
## 20 Nov: A SPACE'S ADMIN HAS NO AUTOMATIC ACCESS TO ANYTHING OF ANYONE'S

Third step of docs/social.md, and it deletes far more than it adds. Making a space never justified reading what the people in it
keep in their own bots, and now it does not.

**Gone, and what went with it.** The line every member agreed to before they could write — "The space's admin can see and share
your work and messages here." — and with it `ADMIN_LINE`, `CONSENT_VERSION`, `hasConsent`, `agreedTo`, `lineShown`, the feed's
**403 `consent_needed`** (a member simply writes now), the admin's "All their plans" in Work in space, the `of:<owner>:<item>`
ids its "/" made, and the part that was hardest to defend: the admin sharing a member's thing **with the owner never told** — no
card in their feed, no push, not even on their own page for that thing.

**Three things rode on the same line and went with it**, or the product would have gone on claiming something false:

- **`to_id`.** A message to one person was its sender's, that person's **and the admin's**. Now it is the two of them. Narrowing
  leaks nothing, so no old message changed hands; the admin just stops seeing ones it was never party to. **The reader rule
  itself keeps being applied, forever** — those messages were sent privately, and nothing new writing `to_id` is not the same as
  nobody having written it.
- **The meeting bot** saw every consenting member's meetings, was pushed when one took the bot anywhere, and could send the bot
  into a member's meeting for them. All three gone; `MeetService` holds no list of anyone's people at all, and `join` with a
  `forUser` now answers 403 rather than quietly joining the sender's own call.
- **The mail bot** gave the admin a member's business **in full, read and write**. Gone. What survives is the `handler` grant,
  which is the owner handing specific addresses over — their act, not the admin's. Its scope was itself admin-shaped ("the owner
  made the space"), so it is symmetric now: the two still share a space, either way round.

**What stopping a share still is.** The admin stops any share in its own feed. That is moderation of the space and takes nothing
out of anyone's account, so it stays.

**Migration 0112 withdraws the access, and that order matters.** The consent columns stay on every row untouched and nothing
reads them (as the old perms columns and `space_roles` do), which is what makes this reversible — so older server code starts
honouring the line again the moment it runs. That is exactly why the grants had to go first: live access that nothing in the app
can show you or let you stop is worse than access withdrawn. It deletes the admin-made grants, their cards, and the work notes
nothing else reached, and leaves every share an owner made themselves alone.

Checked against a real Postgres 16: 0112 runs clean twice, the admin's grants and their cards go, Mom's own share of the same
thing is untouched, a note only the admin's reach ever had goes, and a note on a thing its owner also shared stays.

`spaces-admin-share.test.ts` is now `spaces-admin-no-access.test.ts`: every case in it is the inverse of one that used to pass,
including that no grant is ever written with a `by_id` again. 16 cases across meet, mail, rooms, safety and the screens were
inverted the same way rather than deleted, because "the admin cannot" is the thing worth holding.

12,697 pass. The two failures are the same two unrelated ones, both checked by stashing: `launch-motion`'s side-by-side case,
and `web-browser`'s Chrome-process check, which races the reaping of the ones the cases before it killed.

docs/spaces.md, docs/meet.md §5b, docs/mail.md §9b and docs/social.md §4 all rewritten.

Next in docs/social.md's order: "@" mentions.

## 20 Nov: THE NAME YOU GIVE SOMEONE, WHICH IS NOT THE NAME THEY ARE REACHED BY

Second step of docs/social.md. A username reaches a person; this is what they are **called**, and it is per reader, the way a
phone's contacts are: you add `@aanya-r` and you call her Mom. The same account is Mom to one person and Aanya to another, and
neither can read the other's name for her.

`person_names(owner_id, subject_id, name)` (migration 0111), `botsBots/personNames.ts`. `known(viewer)` reads every name a
person gave in ONE go and `shownName(known, id, fallback)` applies it per row — deliberately the same shape as `looksKnown` /
`shownLook`, so a list of twenty people costs one read, not twenty, and the two resolve side by side in the same loops.

**It resolves OVER the name a row carries, never instead of it.** Every name already stored is still written exactly as before,
and one of them is load-bearing: a deleted account takes its `thread_members` row with it, so a one-to-one chat reads its name
back off `sender_name` (migration 0051). `subject_id` cascades, so a deleted account takes these names with it and that
fallback takes over by itself — which is why `gone` handling needed no change and `spaces-gone.test.ts` passes untouched.

Where it reaches: a space's members, `contacts` (both the people and the groups, so one screen never shows two names for one
person), a one-to-one chat's own name (that name IS the other person), a thread's people, the name over every message, "To Mom"
under one, and the chats list's last line.

**That last one needed a column, and was a real bug waiting.** `threads.last_text` is stored as "Mom: Dinner at 8?" — the
sender's name baked in when it was written — so the list would have shown a row titled "Amma" over a line still reading "Mom:".
`threads.last_by` (0111) says whose the line is; the stored text is never rewritten, so an older build reads it exactly as
before, and the server swaps the part before the first ": " for the reader's own name only when it has one.

Checked against a real Postgres 16: 0111 runs clean twice, two people hold two different names for one subject, one name per
pair, naming yourself is refused by the table as well as the route, an empty name cannot be stored, and deleting the subject
takes the names with it.

12,711 pass. The one failure is `launch-motion`'s side-by-side case, which has been failing on its own for a while and fails
with this work stashed too. `web-browser`'s "Chrome is not even started for it" passed this run — it counts the machine's Chrome
processes and races the reaping of the ones the cases before it killed, so it comes and goes; stashed, it failed two runs in
three.

Next in docs/social.md's order: no automatic admin access (with the meeting bot, the mail bot and `to_id`'s admin clause).

## 20 Nov: EVERY ACCOUNT HAS A USERNAME NOW, AND THE ABOUT YOU CARD ASKS FOR IT INSTEAD OF A NAME

The first step towards adding people one at a time. Today the only way two people are connected is a space they share
(`threads.ts` `contacts`/`looksKnown`/`messageable` all just walk `spaces.mine`), and the only ways to reach a person at all
are an email invite and a space's code. A username is the identity both of those were standing in for.

**It is given, not asked for.** Migration 0110 extends 0003's `handle_new_user()` trigger, so the name is there the moment the
account row is — no account is ever without one, and adding by username has no "they haven't picked one yet" case to design
around. The name is a word pair and a number (`jolly-heron-646`), never a running number: one in order would say how many
accounts there are and let anyone walk them. The migration backfills everyone who signed in before it.

**`usernames` is the ledger and the only place uniqueness is decided**: `held`, `reserved` (ours) and `freed`. A name given up
is **never handed to anyone else** — a connection survives a change because it stores a user id, but a name typed into a message
a year ago does not. Asking never says which of the three a name is, only that it is taken, so the ledger cannot be mapped.
Checking is braked at 60 an hour the way codes are, because asking repeatedly is how a list of everyone would be made.

**The card has no "Not now" any more, and still cannot lock the app.** That promise was load-bearing in `aboutCard.ts` (App
Review 5.1.1(v): an app may not require personal information to work), and the thing that keeps it true now is that **Save is
always tappable**: the username is already filled and already valid, and the gender is still optional. A Save greyed out until a
gender is picked would be a gate on personal information with no way past, and that is the version that gets rejected. There are
no longer two ways out, but there is always one.

**It keeps its own dueness flag** (`botsUsernameDone`), not `botsAboutSkipped`. Everyone who ever tapped "Not now" on the old
name-and-gender card has that one set, and keying this card on it would mean those people never saw their username at all.

The card no longer asks for a real name, so the Apple special case is gone with it (there is nothing to leave out when the name
is ours to give). What someone is **called** is still to come: that is per-viewer, the way a phone's contacts are, and it needs
`person_names` and a resolve at read time — `sender_name` has to stay as it is, because `viewOf` reads it back off the messages
of a deleted account.

Verified against a real Postgres 16, not just read: the migration runs clean twice, the trigger gives a new account a name, the
backfill reaches one made before it, a freed name is refused to everyone, and a reserved one is refused. That run caught a real
bug — `'x0'` and `'me'` are two characters and **violate the table's own CHECK**, so the reserved-words insert would have failed
the whole migration.

12,670 pass. The two failures are both unrelated and were checked by stashing: `launch-motion`'s side-by-side case (which
fails stashed too, as it has been), and `web-browser`'s "Chrome is not even started for it", which counts the machine's Chrome
processes and so races the reaping of the ones the cases before it killed — stashed, it failed two runs in three.

docs/social.md now holds the whole design this is the first step of: the username, the name you give someone
(`person_names`, per reader), adding by username, a group whose admin has **no** automatic access to anyone's things, what "@"
means (a mention inside a group, to that person alone anywhere else), one Share action routing between the two share
mechanisms that already exist, and the three decisions the feed must not get wrong. It says which parts are built and which
are planned, and the order to build them in. **Read it before starting any of them**, especially the two rules that must not
be broken: a username is never given twice, and `to_id`'s visibility rule keeps being applied forever however "@" behaves.

docs/username.md. Still to come: `person_names` (the name you give someone, resolved per reader), adding by username, and `@`
taking either a username or the name you gave them.

## 20 Nov: A CONDITION'S PATH IS BARE — the blank set screen, and the lint that now says so

Lingo's set screen drew NOTHING. Not an empty state: a blank page with a header and the ask bar.

Both clients prefix a condition's path themselves — `resolveValue(`$state.${cond.eq[0]}`, ctx)` — so a path that
arrives already carrying `$state.` is looked up as **`$state.$state.i`**, comes back undefined, and the node
hides. The set screen puts every exercise behind `eq: ["i", <n>]`, so with the prefix on, every one of them was
hidden and the body was empty. Nothing throws, nothing logs, and the code reads perfectly.

It was already doing damage before today: the three verdict lines in `markRow` ("right", and the two that word
the grader's reason) have carried `eq: ["$state.mark.mark.verdict", …]` since they were written, so **nobody has
ever seen the verdict line after answering**. Four conditions in that file, all wrong the same way; every other
screen in the kit writes them bare.

**`lint.ts` now refuses a condition path that starts with `$state.`**, so no screen can be written this way again
— and since the kit's own check runs over every screen in the tests, it is caught before a build, not after a
deploy. My own test had pinned the broken shape, which is how it passed CI: it now asserts the bare path and that
the prefixed form appears nowhere.

12,695 pass. No other screen tripped the new rule.

## 20 Nov: LINGO HAD NO LESSONS BECAUSE THE DATABASE WAS THREE MIGRATIONS BEHIND

Not the code. **0105, 0106 and 0107 had never run against the live database** — today's deploy log shows all three
pending and passing. 0107 is the one that adds `lingo_items.unit` and creates `lingo_lessons`, so every unit ever
written was filed by an insert naming a column that did not exist, inside a `.catch(() => 0)`. It failed, silently,
every time, while the screen said there was nothing to learn. Nobody could have seen it from the app.

**The catch says so now.** A unit that cannot be filed ends that course, so it is logged with the pair and the unit
and nothing of anybody's words. The same for a unit that could not be MADE: `unitFor` returned a bare null whether
the model was down, refused for budget, or came back too thin, and all three draw the same empty screen.

**And the cheap tier writes it now, not the strong one.** A unit is eight to fourteen pairs of a word and what it
means; deepseek-v4.1-flash or gemini-2.5-flash does that as well as sonnet and far faster, which is what matters
when somebody is watching the first-lesson screen or a celebration holding back its Continue. It also had no
business being expensive: the worst case was about 320 paise against a 400 cap — four fifths of the budget, with
silence the moment it tipped over — and is now roughly 90.

12,695 pass; the standing two fail as always.
## 20 Nov: PLAN EASE — THE WEEK STRIP IS SWIPED ON A PHONE (and `ScrollX`, a new ability)

The strip was seven cells sharing the width and two arrows, and it could not be anything else from here: the kit's
only scroller, `Scroll`, is VERTICAL in both clients, and `List`, which does take `horizontal` on the phone, is a
vocabulary-2 block node that **no client declares** — it would have drawn nothing at all.

So the phone's `Scroll` takes `horizontal` now. The direction has to reach the CONTENT: a ScrollView lays its
children out in `contentContainerStyle`, so a `flexDirection` left on the box does nothing and the row comes out as
a column — which is why this is its own ability (`ScrollX`) and not merely a style. A build that does not say it
keeps exactly today's strip.

**The data had to widen with it.** Seven days fill the width exactly, so there was nothing to swipe along:
`stripOf` takes a number of weeks, `GET .../plan/day` reads `weeks`, and the screen asks for five — but only where
`canScrollX`. They run FORWARD from the week shown, because a scroller can only be opened at its start and days
before it would open the week off screen. The left arrow stays for the week before; **the right one goes**, since
forward is the swipe now, and its 26 px is what lets the next day show its edge — the only thing on a strip that
says there is more of it.

**The window keeps its arrows**, which suit a pointer better than a drag, and `nodes.js` is untouched.

Phone: `app/src/sdui/components/Scroll.tsx`, `registry.ts`. Backend: the capability in `shared/types/sdui.ts`,
`canScrollX`/`scrollRow` in the kit, `planThread.ts`, `planEase.ts`, the route, `planHome.ts`. A case in
`plan-thread.test.ts` holds the wider strip. 12,695 pass here; the phone's 1,178 pass, its 6 failures pre-existing
(they want `node_modules`), both checked by stashing.

**It reaches people as they update.** Until a build carries `ScrollX`, the strip is the week and the two arrows.

## 20 Nov: XODE — OPENING IT IS THE LIST, WITH ONE PROJECT OR EIGHT

`loadHome` dropped somebody with exactly one project straight into that project. So a project's own page doubled
as the bot's front door, and opening Xode met you with ONE project's branch chip, book and rules — things that
belong to a project, on the screen where several could be listed. It is also the whole reason the second project
could not be added: the list, the only place carrying the two ways on, needed two projects to appear.

A page is one thing or the other now. The list is the home whichever number they have; a project's page is
reached by naming the project and by nothing else, and keeps its own things. Back follows: the list leaves the
bot (the phone's; the window leaves by its nav and draws no back bar on a bot's home), a project goes up to the
list, a job to its project.

**This supersedes the add row on a project's page** from the entry below — the list is one tap up and always
there, so the row has gone from the project page and stays on the list. The cost is one tap for somebody with a
single project, which is the price of the front door saying what it is.

Two cases in `bots-code.test.ts` hold the shape and the three backs.

## 20 Nov: XODE — BACK IS A PLACE NOW, AND THREE FIRST TASKS THAT WERE ONE

**Back retraced the whole visit.** Every screen in Xode called `backButton()` with nothing said about where, which
is `navigateBack` — pop one off the stack. So Back walked somebody out the way they came in: project, job,
project, task, overview, project, as long as their visit had been, when what they wanted was out of the bot.

Two places are all Back ever means in here, and `code/parts.ts` names them: `outOfCode()` (the bots home) and
`toProject(id)`. With one project its page IS Xode (`loadHome`), so Back leaves the bot; with several it is the
overview, one step up — `loadHome` now says which with `many`. A job, a PR and the rules go up to their project,
whichever of the four ways in they came by, phone and window both. The trail is a tree, and the way out is never
more than two taps from anywhere.

**And three first tasks that were one.** A project with nothing tested has a long `untestedHot`, and `firstTasks`
pushed one row per file: "Add tests to components", "Add tests to App.tsx", "Add tests to index.tsx" — the whole
card, the same sentence three times, crowding out every other kind of start. One of them now, the busiest, and
the rest of the card goes to the other kinds (the failing tests, the first tests, the README).

Two cases in `bots-code.test.ts` hold both. 12,694 pass; the two failures are the standing pair.

**Not done, and it needs the apps:** the Plan Ease week strip (`planHome.ts`) is arrows and seven fixed cells, and
smooth sideways scrolling cannot be served from here — `Scroll` is VERTICAL ONLY in both clients (the phone's
`components/Scroll.tsx` is a plain vertical ScrollView; the window's `nodes.js` hard-codes `overflow-y`). It wants
a `horizontal` prop in both, behind a capability of its own, because a build without it would lay the strip out
as a column. Then the strip becomes a scroller server-side and the arrows can stay for the window.

## 20 Nov: LINGO — A SET ENDS NOW, AND THE NEXT UNIT IS WRITTEN WHILE THEY ARE CONGRATULATED

**Nothing ever called `POST /v1/lingo/set`.** The set screen drew `exercises[0]`, and Next was a `refresh` — it
refetched the session and drew ITS first exercise. So the counter read "1 of 12" for ever, the meter never moved,
no set ever ended, and everything hanging off the end of one was finished, tested, server-side work that nothing
asked for: the four bands, the scaled gesture, the shape of the next set, and `bots.lingo.done`, which nothing
opened either. Finishing a unit passed in silence, which is the thing `07e9a9c` set out to fix.

**The set is walked now.** The whole set is in the tree and `state.i` says which one they are on, so moving on is
not a trip to the server; the server is asked once, at the end. What comes back decides all three of: whether the
bot celebrates (and it does NOT for a bad set — `set.ts gestureFor`), whether a unit was finished, and the shape
of the next set, which the next session is now asked for **by name**, so the difficulty follows the person instead
of every set being the first of a sitting.

**The answers are the server's, not the app's.** The first wiring had the app hand its list back at the end, and
`tests/lingo-screens.test.ts` said no: "sends what the person DID and never whether it was right". It was right to
— that would have been the one message in Lingo that says "I was right", and the route accepted verdicts from the
body. So each answer is written against the course as it is marked (`setAnswers`, **migration 0109**) and the end
of a set reads what is known and empties it. The app sends which course and nothing else. `lingo-walkthrough` now
sends no answers at all and asserts the server counted the same set she did, over three weeks of use.

**And the next unit is written under the celebration.** Finishing one starts `unitFor(after(unit))` before the
reply, started and never waited for. `bots.lingo.done` asks `GET /v1/lingo/next` — is there anything left to wait
for — and while there is, Continue is not drawn and the unit's own moment LOOPS. It listens on `lingo:<tag>`, the
build publishes whichever way it went, and Continue arrives with the unit. Stop for now is always there. Those
seconds used to be spent at the start of the next session, in front of a screen with nothing on it.

128 lingo tests, 12,692 in all. The two failures are the pre-existing pair: `launch-motion`'s side-by-side case and
`web-browser`'s `/proc` scan, both checked by stashing.

**Still open:** `againAfter` (the server's word on how soon a missed word should come back inside the same sitting)
is answered and still not used — the set is walked in the order it was planned. And `gesture.act`/`scale` only
reach the screens as confetti or nothing; the buddy act a set earns is not played yet.

## 20 Nov: XODE — A SECOND PROJECT COULD NOT BE ADDED UNTIL THERE WAS A SECOND PROJECT

`code.ts` `loadHome` picks the home by how many projects there are: none is `meet`, **exactly one is that project's
own page**, two or more is the overview. The overview is the only ordinary screen that carried "Add a project · or
start one from scratch" — so the screen that lets you add a second project only appeared once you had two.

A project's page has no way out to it either: rules, book, attach, a job, a review, PR care, start a task, read this
project again — every exit is about the project you are already in, and the branch chip is a label, not a button.
The one surviving route was "Start the next job" in the Work area, which opens `bots.code.start` with no step and
falls through to `meet`; nothing about it says it adds a project.

`addProjectRow()` in `code/parts.ts` is now on the overview AND on a project's own page, phone and window, so the
two cannot drift apart. **Two actions, not one**, which is the second half of this: the row used to read "Add a
project · or start one from scratch" and open the picker — a list of the repos already on their GitHub, with no way
to start anything. Somebody with no repo to bring was told there was a way and then not given one. The window's own
header has had them as two buttons all along, and now every copy does:

* **Add a project** → the picker, which was already built to be come back to: a repo already added shows a done mark
  and "added" instead of a tick, and opens that project rather than adding it twice (`pickProjects.ts`).
* **Or start one from scratch** → `bots.code.new`: they name a repo, X0 Bot MAKES it on their GitHub
  (`POST /v1/code/repos/new` → a blink on GitHub to check it is them → made and added), and the plan is written in
  it. Nothing has to exist first. That screen was unreachable too for a one-project person, and it is the answer for
  anybody who wants to plan something new rather than bring a repo.

A case in `bots-code.test.ts` holds both pages' row and the step it opens. 2,699 pass; `code-routes`' hook timing
out as it boots the real server is the pre-existing one named in the 17 Nov entry.

**Still open:** reached this way the picker keeps its first-run words ("Which projects should I work on?", "Pick one
to start"), which read oddly to somebody who already has one. Moving BETWEEN projects still means going Back to an
overview that a one-project person has never seen — a switcher where the project's name is would put adding and
moving in the same place. And a plan still cannot exist before its repo: `code_intake.project_id` is the primary key
AND a foreign key to `code_projects`, every row of which needs a real repo (`installation_id`, `repo_id`,
`full_name`, `default_branch`, all NOT NULL), so "Plan it" refuses until a home is named. Making a repo from that
screen is the way through, which is why it had to be reachable; planning first and attaching after would mean a
draft intake of its own, with the home asked for at **Start building** — the first moment GitHub is touched.

## 20 Nov: LINGO — PICKING A LANGUAGE NOW GIVES YOU A LESSON

**The fault.** Pick a language and you got nothing to learn, for ever. Not a thin course — nothing. The path (24
units, `course.ts`) and the thing that writes a unit for a pair of languages (`lessons.ts`, 17 Nov) were both built,
tested and on main. They were simply never reached: `walk()` is the only thing that walks the path, `walk()` only
runs inside `POST /v1/lingo/session`, and the territory card would not open the set screen while a course had no
words in it — it offered **"Start by talking"** instead. So the one screen that builds the first unit was the one
screen the card refused to open. No words, so no lesson; no lesson, so no words.

That card rule was right when it was written, before the path existed and an empty course really did have nothing to
ask. `c252e11` added the path and touched 16 files; `lingoPage.ts` was not one of them. `tests/lingo-screens.test.ts`
pinned the old behaviour, and `lingo-walkthrough` missed it by calling `POST /session` directly instead of going
through a screen — so nothing was red.

**What it does now.** `PUT /v1/lingo/course` starts the first unit for a NEW course and does not wait for it, and the
answer to "what's it for?" navigates straight into the first exercise rather than back to a card with another button
on it. Three things that had to be true together:

- **One build in the air per pair and unit** (`makingUnit`, `unitFor`). The course that starts it and the lesson
  screen a second behind it are the same person, and each starting their own would pay twice for one unit. The claim
  is made in the **same tick** as the call — an `await` before it is a gap in which the next caller sees nothing
  running and starts a second build. `unitFor` is deliberately not `async` for that reason, and it hands back the
  tracked promise so the claim is let go of before anybody has their answer.
- **A session never blocks on a model call.** `walk()` asks whether the unit is being made and says so instead of
  waiting: `{ exercises: [], building: true }`.
- **A third empty on the set screen**, and the only one that ends by itself: **"Getting your first lesson ready"**.
  "Nothing due" would say they were finished and "Nothing to learn yet" would send them off to chat for no reason —
  both wrong for the ten seconds that matter most, which are somebody's first ten.
- **That screen has no button and nothing to read.** There is nothing to decide, a button meaning "ask again" makes
  somebody who is already waiting do the waiting's work, and the explanation of our model call is ours to carry.
  Lingo mutters over it (`l.mutter`) and it **ends by itself**: the page listens on `lingo:<tag>` (a new topic in
  `src/live/topics.ts`), the server publishes when the unit settles, and the open screen reloads into the first
  exercise where he stands. Published **whichever way it went** — a screen with nothing to press must never wait on
  a message that is not coming, so a unit that could not be written reloads into a fresh attempt and then the honest
  empty. Named while it waits and at no other moment: a live event mid-set would pull the question out from under
  somebody. No new client primitive was needed; `liveTopics` has been in both renderers all along.

A failed or thin unit is still kept nowhere (`ENOUGH`), and a pair whose first attempt failed stops looking busy, so
the next person gets a fresh attempt rather than a screen that waits for ever. Changing a level or the minutes a day
on a course somebody is already on spends no call.

`lingo-routes.test.ts` now passes `lessons: null` in its shared server, so the suite stops reaching for a real model
(those 401s were pre-existing noise from the session route). Four new cases: the first lesson over the real routes
mid-build and after, no second call per setting change, one build for two simultaneous arrivals, and a failed attempt
tried again. **12,677 pass.** The one failure is `launch-motion`'s side-by-side case, pre-existing and checked by
stashing. `docs/lingo.md` has a section on the path at last (9c) — it had none, since `c252e11` did not write one.

**Still true and not this:** the sentence bank is unseeded, which now matters less than it did — the first day is the
path's, not the spine's. Lingo is still behind `LINGO`, off.

## 17 Nov: THE SIGN-IN CARD HAS A SWITCH NOW, SO IT CAN BE UNDONE FROM HERE

`SIGN_IN_CARD`, **off**, staged by `SIGN_IN_CARD_USERS`. It was shipped without one, and that was the thing wrong with
publishing it: **everything the card draws lives in the window's own page** (`guide.html`), which only a new build can
change. A card that came out wrong would have needed a release to undo.

Off, three things happen: the planner is not told the card's rules (so they are not paid for either), any `FIELD` or
`ALSO` it writes anyway is dropped and counted in `cardDropped`, and the handover carries no card — the plain one, the
page itself, which always works. **Both gates, not one**: the two verbs are in the contract whatever the prompt says, so
a model that writes them anyway is stopped at the reader and not only by the note.

It took a `userId` down to the prompt (`StepContext.userId` → `agentUserMessage`) so the stage can be per account, which
is how every other new thing here is turned on. Two cases in `tests/agent-signin.test.ts` hold the default: off, a
handover carries no card and the rules are not in the prompt.

**So the card is now safe to publish**: ship the build with it off, turn it on for one account, look at it, then widen.
The words were already knobs (`desktop.agent.text.*`); this makes the whole feature one too.

12,466 pass. The two failures are both pre-existing and were checked by stashing: `launch-motion`'s side-by-side case,
and `code-routes`' hook timing out as it boots the real server, which fails the same way with this work removed.

## 17 Nov: THE SIGN-IN CARD IS WHOLE — boxes, ways in, and a way out to our own browser

**The boxes.** The card draws the page's real fields, named in the person's own language. A secret and a code are hidden
as typed (rule S5), `autocomplete="off"` so the browser is never asked to treat our card as the site's page, and nothing
is remembered: the values live in the inputs, cross once on Continue, and go with the card.

**The one moment the window takes the keyboard.** It is never focusable otherwise, and that flag is load-bearing — the
app being worked on keeps the keyboard, and a dictation's paste must land in it. So `ask.js` turns it on while a card
with boxes is up and off again in a **`finally`**, where a thrown or cancelled card cannot leave the window able to
steal the next keystroke.

**Then the app first, the boxes after.** On Continue the agent gives the keyboard back to the app they were in before
setting anything, because a field cannot be set in an app that is behind. Each box is set by the id the CARD named, so a
value for an id it did not name is ignored. **What they typed is not logged and never enters the run's history** — the
log says which box was filled, never what went in it, and a test holds that a password and an address appear nowhere in
what is sent.

**And a way out of all of it:** a sign-in handover offers **"Sign in in X0 Bot's browser"**, which opens the Sites list —
the same flow the phone uses. They sign in on a real page in our own browser, which keeps the session; the card stays up
and they press Continue when they are in. It opens the LIST, not a panel at a guessed address, because the window knows
the site in front only by its display name ("Swiggy") and never its domain — `https://Swiggy/` is not a page.

Three more cases in `agent.test.js` (the fill order and that nothing typed is sent; the browser button offered on a
sign-in and keeping the card up; a card's boxes carried with their kinds). **1,565 of 1,566.**

**Still no test for the card's own drawing**, and that is the standing risk here: `src/agent/guide/` has none and
`node --test` has no DOM. **`guide.html?demo=signIn`** now draws the whole thing still — two boxes, three ways in, the
browser button, Continue and Stop — and that is the only way to see it.

## 17 Nov: THE WAYS IN WERE BROKEN THREE WAYS, AND THE GUIDE'S RENDERER HAS NO TESTS

Reported here as done. It was not. Three separate faults, each in a layer the tests do not reach, found by reading the
path end to end:

1. **The buttons were never drawn.** `guide/messages.js` looked up a card's buttons by the ids `approve`, `edit` and
   `deny` only, mapping them onto the three `<button>`s in `guide.html`. Nothing created more, so a `way:e9` button did
   not exist on the screen.
2. **Its id could not get back.** `preload.js` and `guide:confirm` each did `yes === "edit" || yes === "deny" ? yes :
   !!yes`, so an id arrived as `true` — which `approve`'s own `pick` reads as the MAIN button. Pressing "Continue with
   Google" would have ENDED the handover.
3. **The cap was three.** `approve()` sliced the buttons to three, so even drawn and answerable, the fourth way in was
   dropped.

Fixed: `messages.js` builds a row of the page's own ways per card (`setWays`, up to four, wrapping); the id is let
through both halves and **matched against the buttons the card was actually sent** (`ask.js cardButtons`), so a renderer
cannot invent an answer and an unknown id is no answer rather than the main button; the cap is six.

**THE REAL FINDING: `src/agent/guide/` has no tests at all.** Not one file. Everything above it stubs the guide
(`agent.test.js` replaces `guide.approve` wholesale), so three faults in a row survived a 1,564-test suite. There is no
DOM in `node --test` either, so a test would mean a new dependency in a shipping Electron app — not something to add in
passing.

What there is instead is the project's own answer, now pointed at this: **`guide.html?demo=signIn`** draws the sign-in
card still, ways in and all. Anything changed in that renderer should be looked at through a demo scene, because
nothing else will catch it.

## 17 Nov: A BUG IN THE WAYS IN, FOUND BY READING THE PATH RATHER THAN THE TEST

Worth writing down, because the test passed and the app could not have worked.

The ways-in buttons send a button id (`way:e9`). Both halves of the card's answer path **coerced every string to a
boolean**: `preload.js`'s `confirm` and `guide:confirm` in `ask.js` each did `yes === "edit" || yes === "deny" ? yes :
!!yes`. So `"way:e9"` arrived as `true`, which `approve`'s own `pick` reads as the MAIN button — pressing "Continue with
Google" would have ended the handover instead of starting the way in. The tests in `agent.test.js` passed because they
stub `guide.approve` and never cross that hop.

Fixed in both, and with a guard rather than just a wider filter: `approve()` now remembers the ids of the buttons it sent
(`cardButtons`), and `guide:confirm` accepts an id **only if it is one of them**. So a renderer cannot invent an answer,
and an id that is not on the card is no answer at all rather than being read as the main button. The card's button cap
went 3 → 6, because a sign-in card draws up to four ways in beside Continue and Stop.

`src/agent/ask.test.js` holds the dangerous direction with the real path (`h.ipc.emit("guide:confirm", …)`): an invented
id does not act and above all does not read as Approve, and the real answer still works. 1,563 of 1,564.

**The lesson, since this is the second time this session:** a stub that stands in for the thing being changed will pass
whatever you do to the thing. The ways-in work needed a test that crossed the IPC, and the open `part` work needed one
that went through the real checker — which it has.

## 17 Nov: THE SIGN-IN CARD'S WAYS IN ARE DRAWN IN THE WINDOW (`docs/sign-in.md`)

The server has been able to describe a sign-in page's real boxes and ways in since 15 Nov (`FIELD` / `ALSO` before a
`HANDOVER`, nothing written per site, every id checked against the screen list). Nothing drew them, so every one of those
lines ended in a plain handover. **Half of it draws now: the ways in.**

Each `ALSO` is a button on the handover card, and pressing it presses that control on the page
(`TAILZU-DESKTOP/src/agent/run/agent.js` `handover`, `waysOf`). Pressing one does **not** finish the handover — starting
a way in is the beginning of their part, not the end — so the card comes back and waits, and only Continue or Stop ends
it. A press that fails is logged and the card still comes back, because the page is theirs to finish either way. At most
four, no repeat, nothing without both an id and a label: the window keeps its own cap rather than trusting the server's.

Why this half first: rule S3 exists because people rarely remember WHICH way they signed up with, and a page's own
buttons are often below the fold or behind "more options". And it needed no decision about anything.
Three cases in `src/agent/run/agent.test.js`; the desktop suite is 1,562 of 1,563.

**The BOXES are still not drawn, and that is a decision, not an omission.** The guide's window is deliberately never
focused — the app being worked on keeps the keyboard, and a dictation's paste must still land in it — so it cannot take a
keystroke, let alone a password. Three ways out, none of them picked: make the window focusable for that one moment and
hand focus back; a separate window that may take the keyboard; or the cloud browser's panel in a `LiveView`, which both
clients already have and which never holds the secret itself (each character goes to the real page, and the box is
emptied before the call goes out). Until one is chosen, every `FIELD` line still ends in a correct plain handover.

## 17 Nov: ONE KEY, ALREADY IN A MEETING — the bot goes in (`docs/meet.md` 4a)

`POST /v1/meet/now { url? }`. Auto-join is the plan made in advance (meetings 11 to 45 minutes away); this is the case a
person actually asks for — they are IN a meeting, they say "take notes", and the bot has to go now. `/join` wants a link
pasted into a box, which is no use to somebody who pressed a key mid-meeting.

Three ways, cheapest first: a `url` the caller already has (the window can SEE the screen, so a link read off the meeting
in front of them beats anything a calendar knows); else the calendar's meeting running NOW (`nowMeeting`, started within
90 minutes and not more than 10 from starting, nearest start winning when two overlap — at 10:31 they mean the one they
just joined, not the one they are late leaving); else **it asks**: `409 { code: "meet_which", ask: "link" }` is the key's
cue to put up a card and call again with the link.

**The asking matters more than the calendar**, which is the correction that shaped this: most people have the link on
the clipboard already, because they clicked Copy link to get in. So the card can offer that with one button and need no
typing — which it must, because the guide's window is deliberately never focused and cannot take a keystroke.

**It never guesses which meeting.** A bot sent into the wrong call does not fail quietly: it sits there and takes notes
of it. No calendar, nothing running, a meeting with no link, a calendar needing a fresh sign-in — all the same ask, none
of them the person's error. The service's own refusals come straight back: "no minutes left" is not "which meeting".

Our own calls need none of it: the bot takes its seat with the first person in (`rooms/sitIn.ts`), hears each person
separately through the SFU so who said what is never guessed, and writes the note and the brief. `/now` is for meetings
somebody else hosts.

Holds: `meet/calendar.ts` (`nowMeeting`, `NOW_LATE_MS`, `NOW_EARLY_MS`), the `/now` route and the `events` dep in
`routes/bots/meet.ts`, the calendar wired in `server.ts`, 6 cases in `tests/meet-routes.test.ts`. No migration, no switch
of its own: it rides `MEET`.

**Not built: the card.** The server answers `ask: "link"`; the window has to draw it and offer the clipboard. Desktop
work, and a desktop build.

## 17 Nov: THE SCREEN BOT'S MARKS ARE OPEN NOW, AND IT BOUGHT BACK PROMPT BUDGET

The guide could mark the screen with nine things and nothing else: a name nobody listed was DROPPED, so the explanation
pointed at nothing while the words carried on as if it were there, and nobody was told. A model explaining something
reaches for "outline", "emphasise", "callout", "frame", "trace" all the time.

Now an unlisted name is read for its SHAPE and drawn as a mark this app already has (`agent/lines.ts markOf`):
`OUTLINE` and `FRAME` are a box, `EMPHASISE` a highlight, `ENCIRCLE` a circle, `CAPTION` a label, `ORDER` a number,
`STRIKE` an underline, and a name it cannot read at all becomes the plainest mark there is — never nothing.
**Open at the name, closed at the mark**, the same rule as a drawing's roles (`src/show/style.ts`). The window and the
phone already draw all nine, so an invented name needs nothing shipped.

**This is not the leniency the file's own header refuses.** "A mark that fails is dropped, never guessed at" is about
its TARGET: an id must be one really on this screen, a picture spot only on a step that has one. That stays exactly as
strict, and the tests still hold it. What degrades is how the mark LOOKS, which is ours to choose and never theirs.
`clear` and `arrow` are never guessed at: one wipes what is on the screen, the other needs two ends, and a wrong guess
at either is worse than a box round the thing.

**AND IT PAID FOR ITSELF.** Eight lines of contract, one per kind, became one open line plus a short second. The
planner's stable block went from **4,889 to 4,846 against its 4,904 budget — 15 characters of headroom became 58.** So
the thing this file has been warning about ("the next line anyone adds will fail that test") is less tight than it was,
and it got less tight by becoming more capable, which is the opposite of what more verbs would have done.

The picture path gets it for nothing: `parseDraw` is shared, so a mark invented while reading a chart resolves the same
way. Held by `tests/agent-draw.test.ts` (32 cases), including that a prototype name (`constructor`, `toString`) is still
not a kind and lands on the fallback, and that `__proto__` is not even a name.

**What this does NOT do, and it is the honest half of "show things on the screen":** the guide's CARD is still closed.
It draws a state, words, the steps and a confirm. It cannot show a table, a copiable command, a comparison or a chart —
the things `src/show` draws in a chat, including the open `part`. The card is its own renderer in `guide/card.js` (DOM
and canvas), not the SDUI kit, so `showNodes` cannot be pointed at it. The way in is a short verb on the planner (which
there is now budget for) that asks for a showing, with the existing `bot_show` role turning the answer into blocks and
`guide/card.js` learning to draw them. That is the next piece, and it is a desktop build, not a server deploy.

## 17 Nov: "HEY X0" ON THE COMPUTER — the decision is built and wired; nothing listens yet

The wake word was written down here as "native work in both apps, nobody is building it". On the **computer** that is
only half true: the window has no store review and updates itself from our own site, so nothing there waits on Apple or
Google. What it needs is a local listener, and what it needs FIRST is the decision, which is where the mistakes and the
privacy live. That part is built, tested and wired.

`TAILZU-DESKTOP/src/dictation/wake/wake.js` — the policy alone: no microphone, no model, no Electron, so it can be read
and argued with. It is handed what a listener thought it heard and what else is going on, and answers whether to start.

- **A word is not enough.** Below `minHeard` nothing happened; at or above `sureHeard` it fires; in between it waits
  `confirmMs` for SPEECH to follow, because a person who says the name goes on to ask for something and a passing
  mention on a television usually does not land in that gap.
- **A brake, because the television wins otherwise.** More than `restAfter` hits inside `watchMs` and it stops listening
  for `restMs` and says why. Without it a programme that says the name every minute holds the microphone open all
  evening and drains the battery doing it. Hits too quiet to count never feed the brake, or noise alone would rest it.
- **Refusals, not settings:** never while a dictation, Ask or a call has the microphone (one microphone, and a wake word
  that interrupted a dictation would write its own name into what was being said); never in an app that is off limits
  (money, health, a password field, our own window); never on a locked or sleeping machine; and never at all unless the
  person turned it on — being allowed the microphone once is not permission to listen all day, so it is its own switch,
  **off**.
- **A word waiting for speech is dropped** the moment the microphone goes to something else, and cannot be confirmed
  late.
- **Nothing is kept**: counters and a clock, never audio and never a transcript.

**What it starts is a dictation** — the same thing the key starts — because the one key's brain is what decides whether
what follows is a question about the screen or words for the box in front (`docs/ask-decide.md`). A wake word is the key
without the key, not a third way in.

Wired in `main.js` ("hey X0"): `wakeHeard(score)`, `wakeSpeech()` and `wake:*` IPC for a listener to call, with the
machine's state read at the moment of a hit rather than tracked, so nothing can go stale. The app in front is checked
only once a word is otherwise good enough to act on, because reading it costs a call.
15 cases in `src/dictation/wake/wake.test.js`; the desktop suite is 1,559 of 1,560.

**What is left, and it is the part that cannot be written here:** the listener. On-device keyword spotting with the
microphone open and nothing written down — macOS can do it (`SFSpeechRecognizer` with `requiresOnDeviceRecognition`, a
helper beside `audiotap.swift` and `tzkey.swift`), Windows has `Windows.Media.SpeechRecognition`. `wake.js`'s `LISTENER`
says what it must do and must not. It could not be built or tested in a Linux container with no microphone, which is why
it is an interface and not a guess.

**Also found, not fixed:** the desktop's one failing test is real drift, not the side-by-side kind —
`botLooks.js` is behind the backend's `shared/bots/looks.json` (the cinema and Lingo moments). The fix is
`node src/botTiles/genStarter.mjs` in `TAILZU-FRONTEND/app`, which writes both copies. Left alone deliberately: it
touches `app/**`, and a push of that to main publishes an over-the-air update, so it is the owner's to time.

**On "the screen bot should do everything":** the driver is not the limit. `axDriver`/`uiaDriver` already expose every
ability the planner's verbs use (snapshot, press, click, setValue, focus, scroll, key, open, caret, page, look) — and
`click` is there and not even offered as a verb. The limit is the **planner's prompt budget: 15 characters**
(4,889 of 4,904). So "everything" cannot be more verbs at ~60 characters each; it has to be an OPEN vocabulary, the
`part` move applied to the guide's marks, which costs a handful. Not built yet.

## 17 Nov: SDUI_V2 IS NOT WAITING ON A STORE BUILD — THE PHONES ALREADY HAVE THE BLOCKS

`docs/renderer.md` section 3 said phones would get the vocabulary-2 blocks "with the next over-the-air update of the new
store build", which reads as a store build being the gate. **It is not, and it never was.** Checked today:

- `bfe4404` ("The phone renderer draws screen vocabulary 2") touched **31 files, every one under `app/src`** — no native
  file, no `app.config.ts`, no `native-inputs.lock`. So the runtime label never moved from `tailzu-2026-11-x0-blip`.
- `eas-release.yml`'s `update` job runs `if: … (github.event_name == 'push' || inputs.update)` and only skips the send
  when the push touched a native file. Runs **131 to 139** were all pushes to main and all succeeded, including
  `cba544d` on 14 Nov 21:59, which was JavaScript only. Run 140's own message says it plainly for the other case:
  "Native, so it reaches phones in the next store build, not over the air."

So **every phone on that runtime has the blocks**, and the phone side of `SDUI_V2` is already done.

**The window is the one that still needs something, and it is not a store either.** It updates itself in place from our
own site (`TAILZU-DESKTOP/src/main/updater.js`: download, SHA-512 against what the publish recorded, replace, restart).
Its version has not moved since `af74cd7` ("The window draws screen vocabulary 2") landed — still 0.4.7 — so a build
carrying the blocks has to be **published** for installs to pick them up.

**What is actually left before `SDUI_V2` can go on:** publish a desktop build, then stage with `SDUI_V2_USERS`, then the
switch. Nothing is waiting on Apple or Google. Worth knowing because the stale line had this looking weeks away when the
phone half was finished on 14 November.

Updated 16 Nov 2026, 14:40 UTC. One session is building the items below. Do not edit the files they hold until the item is

marked landed here; if you must, write a line under "Notes from other sessions" first. Remove an item when it lands.

**How to build things now:** read `TAILZU-BACKEND/docs/renderer.md` before adding any screen, visual, animation or widget
look. The apps are renderers: build server data with the existing blocks and catalogs, not new client components.

## Landed today (on main, every switch off by default)

### 17 Nov: THE ONE OPEN BLOCK — a conversation can show a thing nobody wrote a block for (`docs/show.md` 1a)

The answer to "a catalogue is never finished". Somebody makes a bot nobody planned for, it needs a component nobody wrote,
and the answer cannot be "wait for a release". So `show` has a **`part`**: the model names what a thing IS (`role`, any
words) and **never how it looks**, and `src/show/style.ts` resolves every role — invented ones included — onto a look this
app already draws and has already tested. **Open at the name, closed at the look**, so nothing can come out off-style,
because there is no style for it to come out in except ours.

Three kinds cover it: `text` (seven looks), `box` (a plain stack, a row, a card, or a card with a tone) and `control` (a
button: copy to the clipboard, or send words as if typed). A **copiable snippet**, which no named block can express, is
three parts composed — and it needed nothing added to either app, because `copyToClipboard` is an action every build
already honours and five of the app's own screens use it. The window gets `copyText` through the same per-client pattern
`keysDesk.ts` already uses.

A role resolves in three steps: the table of everything we thought of and its synonyms; the HINTS, which read the shape of
an invented name (`api_snippet` has `snip` in it, so it is code); then the family's plain look. Deliberately not clever —
no string distance, no model call, no learning — because a guess that fails is a thing drawn wrong with nobody told, and a
rule a person can read off the page beats one that is right more often. What a control was GIVEN beats what it was called:
one named `copy` holding only words to send can only send; one holding neither is not a control and is dropped.

Held by `tests/show-parts.test.ts` (15 cases). The one that matters: a tree of entirely invented roles
(`deployment_severity`, `incident_headline`, `root_cause_detail`, `failing_command`, `duplicate`) draws with `lintTree`
clean and the app's own design rules passing.

**A size table was re-anchored, deliberately, and it should be seen rather than slipped past.** `bot_show`'s contract had
~24 characters of headroom (2,638 measured against a 10%-over-2,420 ceiling), so the open block did not fit. Its
`prompt-sizes.ts` "before" is now its real pre-`part` size, 2,638, not the 2,420 of its first version — the same treatment
the cinema's roles were given when they grew by the block they now carry, and it keeps the 10% rule meaning something
going forward instead of resting on a stale anchor. Measured now: 2,898, ceiling 2,902. It is still tight on purpose.

**XODE'S CHAT DRAWS NOW TOO.** The drawing step ran in one place, `bots/run.ts`, which Xode does not use — its chat is
its own loop — so the bot most likely to need a copiable command could only write words. It is asked for in
`code/chat/index.ts` after `converse` and before the thread is kept, and rides on the turn as `s`
(`code/chat/threads.ts ChatTurn`). Two things differ there, both on purpose:

- **Its `Seen` is empty.** What a Xode turn reads are file paths, not addresses, so the checker's existing "an address
  this turn read" rule drops every link and picture — a drawing here cannot build an address out of nothing.
- **The chat draws it `live: false`** (`screens/codeWork/job.ts`), so a control that SENDS words is left out while a copy
  is drawn on every turn. This chat's Send is not the bots chat's: a `say` would post into the wrong conversation.

Held by `tests/bots-codework.test.ts`: a turn carrying a copiable snippet comes out with the right client's copy action
and only that one (`copyText` in the window, `copyToClipboard` on the phone), the copy carries the command and not the
label, and `lintTree` is clean. Its fixture is a `CODEWORK_CHAT_API` of its own rather than the shared one, because
several tests read the shared one for the EMPTY chat's words — the first attempt changed the shared fixture and broke
two of them.

**What is left of the reach:** the bot builder draws nothing, so creating a bot still gets no components.

### 16 Nov: A SCREEN NOBODY BUILT, DRAWN BY A MODEL (`docs/screen-draw.md`, switch `SCREEN_DRAW`, off)

The first place in the app where a MODEL composes a screen rather than a person writing it. An id with no
builder in `BOTS_SCREENS` is answered "This part is on its way" today; with the switch on it is drawn instead —
one cheap call picks from the **20 blocks a bot already draws under its words** (`src/show`) and the kit draws
them, so **the model never writes a style and cannot break the app's design rules**. That is the arrangement
`sdui2/design.ts` was written for, now used: the model proposes, code decides.

Why blocks and not nodes: a model that writes nodes has to get contrast, borders and touch sizes right on every
screen, and `checkDesign` is then a gate it can fail. Picking blocks it cannot fail, because `showNodes` writes
the nodes. `checkDesign(drawn: true)` still runs over the finished tree, but as an **assertion over our own
renderer** — an error there is a bug in the kit, not a bad drawing — so there is no redraw and no second call.

What it may not draw: nothing to tap, type or send (`choice`, `suggest`, `form` are dropped at any depth — their
Send needs a chat turn and a screen has none), and no address or picture (the checker's existing "an address this
turn read" rule meets a turn that read nothing, so its `Seen` is empty and every link and image goes).

**A built screen never goes near it.** Every id in `BOTS_SCREENS` is answered by its own builder exactly as
before, and the test holds that: Home with a model door present asks no model. It needs `deps.drawn`, so every
caller not given one — the tests, the render check, `emptyDeps()` — behaves as it did.

Holds: `tulmi/src/drawn/draw.ts` (new), the `screen_draw` role in `principles/roles.ts` with
`evals/screen_draw.jsonl`, the `SCREEN_DRAW*` lines of `config.ts`, `deps.drawn` on `BotsDeps`
(`experience/bots/live.ts`), the `!def` branch of `buildBotsScreen` (`experience/bots/index.ts`),
`tests/screen-draw.test.ts` (18 cases), `docs/screen-draw.md`. No migration.

**It is drawn once** (`SCREEN_DRAW_CACHE_MIN`, 60 minutes). What is kept is the BLOCKS, not the built screen, so one
entry serves a phone and the window both; the key is a hash of the exact message the model was given, which is the
proof rather than a shortcut — two requests share an answer only where the model would have been asked the very same
thing, and if that message ever grows to carry the person's own facts the key grows with it. A "nothing to draw" is
kept for two minutes; a call that FAILED is kept nowhere, so a model down for a moment cannot blank a screen for an
hour; everyone asking at once gets one call (`guard/coalesce.ts`); and a kept drawing is not held to the money check
because no call is made for it.

**Not done, and worth knowing before this is pointed anywhere people visit:** it is told nothing but the id and its params — there is no `load` for a screen nobody
built, so it draws from the id alone and is told to invent no numbers and no names. Vocabulary 1 by
construction; once `SDUI_V2` is on it could draw to the blocks a client declares (`hasBlock`). The fixtures are
written but no eval has been run against a real model.

### 16 Nov: ASK'S LADDER SHARES THE BRAIN'S CIRCUIT BREAKERS (no switch; `docs/code-brain.md`)

There are three doors to a model here — `code/brain/gateway.ts` (Xode and the bots), `pipeline/writing/model.ts` (the
writer) and `agent/llm.ts` (Ask, the screen bot). Only the first had circuit breakers, so Ask tried a dead model and paid
the whole of `AGENT_TIMEOUT_MS` on **every step**. It now asks the same breakers first, under the **same keys**
(`guard/breaker.ts modelBreakerKeys`), so a model whose breaker is open is skipped with no call, and the two doors learn
from each other: a model the bots have just found dead costs an Ask step nothing, and the other way round.

The key convention moved into `guard/breaker.ts`, the leaf, and the gateway delegates to it, so there is ONE definition.
It could not be imported from `tiers.ts` (`familyOf`), because tiers.ts imports the planner and the planner imports the
breakers. An answer is a success; an empty answer, a timeout and a failure are the model's; a caller that stopped says
nothing and gives its probe back — the gateway's own rules. No `CallRecord` is written for a skip, because no call was
made (the ledger's outcome column is unchanged), so a skip is one line of the log, as it is in the gateway.
Two cases in `tests/agent-route.test.ts`: eight failing steps shut the model AND its whole provider, and a ladder nobody
has failed is untouched.

**A doc that was wrong is fixed too.** `docs/code-brain.md`'s known limits said "calls are not streamed", and the gateway
has streamed all along (`onText`, `drain()`, `firstTextMs`, `onReset`, and a stopped stream charged for what it used).
The real gap is narrower and now written down: the gateway voids what was shown and climbs, which is right for a job
nobody watches and wrong for a caller whose lines are ACTED on as they arrive — `onReset` can un-say words, it cannot
un-press a button. That one per-call policy is what a full move of `agent/llm.ts` onto the gateway needs first, and it is
the next step of this work, not a thing that was skipped.

### 16 Nov: RAISING THE CONTEXT ACTUALLY RAISES IT NOW (`docs/context.md` 2a; no switch, default unchanged)

**A correction worth reading.** It was said here that four times the person's context block was one env var away.
It was not. `CONTEXT_MAX_CHARS` is a CAP, and the section limits (eight facts about them, eight people, four pieces
of open work, three recent results) are applied BEFORE the cap is measured, while the cap only ever CUTS. So raising
it bought nothing: the sections never produced more than about 2,000 characters, and a bigger budget was a bigger
empty room.

The section limits lift with the configured budget now (`context/build.ts forBudget`), to four times at the config's
own ceiling of 8,000. **At 2,000 every number is exactly what it was**, so nothing changes until somebody raises it;
`CONTEXT_MAX_CHARS=8000` then gathers four times as much and costs accordingly. Held by `tests/context.test.ts`:
eight people at the default, twelve with it raised, and the trim order untouched.

The lift reads the CONFIGURED budget and never a caller's own `max` — the configured budget says how much is
GATHERED, a caller's `max` only CUTS. The first version tied it to the caller's number, which made a smaller `max`
produce a SHORTER text and so nothing to trim: "just over the cap" stopped being over it, and the trim order's own
test caught it. Worth keeping in mind for anything else that scales with a budget.

How many asks are KEPT does not scale (`keep.ts TURNS_KEPT`, 6): that is storage, one row per person, so more of
those is a decision about what is written down rather than what a model is shown. Above 8,000 is still a zod
`.max()` change; the env var higher than that fails validation rather than clamping.

**One more correction, from reading `agent/llm.ts`:** the gateway's `growing` prompt cache would NOT help Ask. It
needs messages that only grow at their end, and the planner sends a system block plus ONE user message that is
rebuilt every step (the run's history is inside it). Its cacheable part is the stable block, which it already marks
for Anthropic. So Ask's caching is already as good as that mechanism can make it, and the win there is the
breakers above, not caching.

### 16 Nov, late: four sessions' branches merged into main

One session walked every branch in the four repos and merged what was ready. **Every migration below was renumbered
on the way in**, because three branches were cut before their numbers were taken and `migrate-pending.sh` runs only
what is numbered above `LIVE_MIGRATION` — a colliding number does not fail, it is silently never run.

- **Discover, places worth keeping** (`claude/discover-travel-bot`, pull request 3), migration **0099**. The engine,
  the catalogue, the store and 2 test files are on main. **It is dark by construction**: `ports.discover` is declared
  but nothing supplies it, so the tools never attach to a bot. Wiring it up is what is left.
- **Xode's standing job, the reality trend, the design floor** (`claude/zen-bohr-7xgu6f`), migration **0095 -> 0100**.
  `CODE_SCHEDULES` is off. That migration is the one worth knowing about: as a second 0095 it would never have run,
  and `code_schedules` would simply have been missing from the database with nothing to say so.
- **The cinema bot's 3D and the bot at the foot of Home** (`claude/keen-allen-podunv`), across backend, phone and
  window. `CINEMA` and `HOME_UPDATES` are off. A scene is DATA: the model picks from shapes, lights and materials,
  the checker clamps it, and we write the Blender script, so nothing a model writes is executed.
- **The site's phone screen** (`claude/loving-goldberg-wvp95p`, TAILZU-WEB) and **the Blip structure sheet**
  (`claude/jolly-brown-p8nhu2`, brand assets only).

**A SWITCH PER BOT: `BOTS_OFF`** (17 Nov). The slugs not to list, comma separated. Until now the control was uneven —
Xode, Keylessbord, Plan Ease, Travel and Talk were listed the moment `BOTS` was on with no switch at all, Lingo and
the cinema had their own, and the Oracle, the mail bot and the meeting bot were gated by whether their service was
set up. This reaches all of them.

* **A deny list, not an allow list**, unlike `CONNECTORS_ENABLED_IDS`, and for a reason: every connector ships
  disabled, but five bots ship listed. An allow list would mean that naming one bot to switch it on silently
  switched off the ones already there — turning the cinema on and losing Xode.
* **The last word, not the only one.** A bot must be available before this can hide it; naming one that is not does
  nothing. Those switches say "this is set up", this says "and I want it listed".
* **Hiding a bot does NOT free its name.** `isBuiltinSlug` is deliberately not filtered, so nobody can take "travel"
  while the Travel bot is off and collide with it the day it comes back. There is a test for exactly that.
* Read in `defs()`, the one place every listing goes through, so a built-in added later is covered without anybody
  remembering to.

**HOME IS ONE BOT A ROW ON THE PHONE** (17 Nov). `tiles(ctx, 1, 104, 16, …)` — two columns of 132 gave the phone FOUR
slots, three bots and "Make a bot", so with five built-ins alone most bots were chips under a "More bots" label. One
column is full-width rows and everything fits.

**Only the width changed.** It is the same living tile at a different shape: the same Blip playing on it in the bot's
colour, the same tap (the tile presses in, the cloth is drawn under the finger, that bot perks up and every other bot
turns its head to it), the same moments and the same engine. `columns` was always a parameter of `BotTiles`, and the
app already honoured it — `const cols = Math.max(1, Number(props?.columns) || 2)` — so this is server side alone, no
app change. (The first answer given here was that it needed one: that was from looking only at `strip`, which is one
full-width row and singular. `columns: 1` was the whole of it.)

* **104, not 132**: a wide row needs less height to give its bot somewhere to play, and seven rows of 132 is three
  screens of scrolling.
* **`HOME_TILES = 8`** is the cap, and it is not a layout number — each row is a LIVING bot the app keeps for its
  lifetime, so it is how many animate at once. Past it they are chips, which `moreBots` already did and which now
  draws nothing, because nothing is left over.
* **`emptyHome` changed with it.** Its own comment says it shows the bots "as Home shows them once they've started",
  so leaving it at two columns would have changed the grid's shape under someone as they gained a bot.
* **The window keeps its four across** (`homeDesk`, `tiles(ctx, 4, 150, 18, …)`), untouched.
* Talk had no card line and was showing its purpose cut mid-word ("Just talk to it: questions, ideas, writ…"). It
  reads **"Answers your questions"** now, in the style of the others (`shell/parts.ts` idleLine).

**THE CHAT IS A TAB NOW, AND YOU IS NOT.** Tabs are **bots, talk, activity** (17 Nov). None of it needed an app
release: the tab bar is server data and the app maps whatever tabs it is given — `TabBar.tsx` hardcodes no ids — and a
tab's icon travels as `{viewBox, layers}` for the app to draw, so a new tab with a new glyph is entirely this side.

* **Talk is second, not first.** Bots is what this app IS and what it opens on, and a tab is one tap wherever it sits.
* **Its page is the usual chat as a TAB ROOT** (`bots.talk`, `screens/bots.ts` `chatPage(…, { root: true })`): no back
  button, the bot's head instead of the phone's back row, and the slug is FIXED in the screen because a tab root is
  fetched with no params. Warmed at launch like the other roots.
* **The balloons fill on the tab you are on**; the thread does not. Nothing in that glyph reads `live`, unlike the
  other three — a conversation has no count to show and no ring to fill, and a dot invented to match would be lying.
* **You left the tab bar for Home's header**, where it already was: `homeHead` has carried a person button labelled
  "Profile and settings" all along, it just did `toTab("you")`. It pushes the page now. It was also **phone-only**,
  because the window reached You through its sidebar tab — with the tab gone that was the only way in on desktop, so
  the button is on both. Spaces' own "You" link pushes too. The page is unchanged and still warmed; it gained a back
  bar, as every pushed page has. The You tab's living ring went with the tab.

**A FIFTH BUILT-IN: THE BOT YOU JUST TALK TO** (slug `talk`, name **provisional**). Every other built-in is for a job —
code, a trip, a calendar, a film — so a person who just wanted to ask something had nowhere to go. This is the plainest
bot here: no service, no store, no tick, no migration. It is the chat loop (`botsBots/chat.ts`) and the role `bot_run`,
with `web` and `files` on, so it can look things up and read what they attach.

THE NAMES ARE NOT SETTLED. All the bots get named together later; `talk` is a working slug and "Talk" a working name.
Until `BOTS` is on there is no chat history keyed to the slug, so renaming costs nothing. After that it does.

Three things found while adding it, each a trap somebody else would have hit:

* **`tailzu` is NOT free, and is not a bot.** It is X0 itself: `palette.ts` gives that slug the app's own ink and mark,
  and `live.ts` reads it back as **"X0"** on an approval that came from no bot. It was the obvious name to take and
  taking it would have put a bot's face on the app's own voice. `chat` is no better — a live route segment under the
  bots area. Both are in `RESERVED_SLUGS` now, with `lingo` (a built-in that was never listed there) and the other
  route segments a slug would be matched before: `listing`, `rules`, `session`, `sessions`, `share`, `store`, `trip`.
* **A built-in wearing a shipped-only colour could not pass its own schema.** `parseBotInput` refuses `ash` and
  `slate` on purpose — that refusal is what stops somebody's own bot coming out the colour of one of ours — but
  `bots-validate` puts every built-in through that same schema. Lingo has worn ash since it landed and only escapes
  because `builtinBots()` leaves it out while `LINGO` is off: **switching Lingo on would have failed that test.**
  The colour is held to its own rule now (PALETTE or SHIPPED_ONLY), and the schema check keeps the rest.
* **Order is not cosmetic.** Home's grid draws three bots and "Make a bot", and the Bots tab glyph draws four. A fifth
  built-in placed first silently pushed Plan off the grid and Travel off the glyph, so `talk` goes LAST.

It wears `slate` (#4A535C), a cool graphite added to `SHIPPED_ONLY` so it is never offered in the picker, and three
balloons on one thread (`glyphs.ts` `balloons`) rather than the sparkle every AI product uses — which is also X0's own
mark and had to stay that way. 12,435 tests pass. `BOTS` is off, so none of it is reachable yet.

## A RELEASE THAT SENT NOTHING IS RED NOW, NOT GREEN (20 Nov)

Three things in one day decided not to do their work, said so in small print, and finished green:

1. the migrate stage, `CACHED`, so pending migrations never ran;
2. the payment-key gate, dropping Android from every update for two months;
3. **"Native files untouched"**, which set `send=false` and `exit 0` — every later step skipped, tick green, nothing
   on anybody's phone.

The third one caught the commit that removed the billing keys, because `app/app.config.ts` is on its list. The list
is right to hold that file (it can carry permissions, plugins, the icon) and the check is the ONLY thing standing
between JavaScript written for new native code and a binary without it — `runtimeVersion` is a fixed string, so
nothing else stops it. What was wrong was finishing green: a commit that is on main and on no phone is a thing
somebody has to act on.

It fails the run now, and the summary says which files tripped it and what to do — a store build for a real native
change, or the workflow run by hand (where the check does not apply) when an update really can carry it. Checked by
extracting the step and running it against a throwaway git repository: a JavaScript-only commit still gives
`send=true` and exit 0; a commit touching `app.config.ts` exits 1 with the error and the file named in the summary.

**Not done, and worth knowing:** it still judges by WHICH file changed, not by what changed inside it. Removing two
strings from `extra` is blocked exactly as a new permission would be. Narrowing it means diffing
`expo config --type public` before and after and blocking only when something native really moved. That is a better
check and a riskier one — it is the only guard there is — so it was left alone rather than made clever.

## REVENUECAT NO LONGER TOUCHES A RELEASE (20 Nov)

The coupling is cut at the root rather than loosened. **The billing keys are out of the manifest.** `app.config.ts`
baked them from the environment, `eas update` re-evaluates that config on every publish, and the whole mess followed
from those two facts:

* an update published without the variables replaced working keys with empty strings — purchases stopped, nobody had
  touched billing, and the message blamed a build that was fine;
* the guard added for that refused to publish for a platform whose key the release could not read, which let a
  **payment integration decide who received JavaScript**. Stored as "secret" on expo.dev a variable reads empty to
  `eas env:exec`, so Android was dropped from every update for two months while the run stayed green on a warning.

The server already sent the keys (`bootstrap` → `billing.revenueCatKey.ios` / `.android`) and the app already took
them at boot over the manifest. So the manifest half was deleted, not patched: nothing for a publish to lose, nothing
to guard, and the key in exactly one place — the server's own `.env`, which is where keys belong here anyway.

What went with it: both store-build key gates (the binary carries no key either now), the update job's gate, the
check job's, and `tools/ci/eas-keys.mjs` itself. The release mentions RevenueCat nowhere.

**Verified rather than assumed.** `npx expo config --type public` gives the real manifest: no `revenueCat*` in
`extra`, `sentryDsn` / `posthogApiKey` / `metaAppId` still there, and **`runtimeVersion` still
`tailzu-2026-11-x0-blip`** — had that moved, every installed app would have stopped taking updates. The live server
still serves both keys, 32 characters each. `app/src/billing/keyFromServer.test.ts` fails if either half comes back.

**One consequence to know.** A store build CAN read a "secret" variable, so the binaries shipped with a key in their
manifest; an update replaces that manifest. Phones that took the 19 Nov update already have an empty key there, and
after this one no manifest anywhere carries one. Billing therefore depends on bootstrap reaching the phone — which
it does on every launch and from the disk cache after the first. The only uncovered case is a first-ever launch with
no network, which sits on the offline card and cannot reach RevenueCat regardless.

**The EAS variables are now unused.** `REVENUECAT_IOS_KEY` (two entries, one Sensitive and one Secret) and
`REVENUECAT_ANDROID_KEY` can be deleted. `SENTRY_DSN` and `POSTHOG_API_KEY` are a different matter: they are still
read by `app.config.ts`, still read empty on the runner, and so these releases still report no crashes and no
analytics. Those two want "sensitive" visibility.

## EVERY OTA HAS BEEN iOS ONLY. ANDROID HAS HAD NONE OF IT (18 Nov)

**Why "I don't see the changes in the app" was true, and not a caching story.** From the release log, verbatim:

```
##[warning] REVENUECAT_ANDROID_KEY is empty in the EAS production environment as read from here,
            so android is left out. On expo.dev → Environment variables, give it "sensitive"
            visibility, not "secret".
PLATFORMS: ios
Environment variables ... loaded from the "production" environment on EAS:
  META_APP_ID, META_CLIENT_TOKEN, REVENUECAT_IOS_KEY
Platform    ios
```

`eas-keys.mjs --any ios android` keeps only the platforms whose payment key it can READ. A variable stored as
**"secret"** on expo.dev is readable by Expo's own builders and by nothing else — `eas env:exec` gets an empty string
— so Android was dropped from `--platform`, and the export built an iOS bundle alone. **Every update went to iOS
only.** The gate itself is right: an Android bundle published without that key is an Android app that cannot take a
payment. What was wrong is that it said so with a `::warning::` in a run that stayed green.

**AND IT HID ITSELF TWICE OVER.** A phone with no update does not declare the new components, and the capability
handshake then withholds exactly the new work from it — correctly. So the peeker was not sent AND the bot at the foot
of Home stayed, which reads as "the server did not change" rather than "this phone is three OTAs behind". Server work
and app work looked equally dead from the outside.

**AND THE GATE WAS ALREADY OBSOLETE.** It exists because `eas update` re-bakes `app.config.ts`, so publishing
without the variable would have replaced a working key in the manifest with an empty string — "purchases worked,
nobody changed anything about billing, and then they stopped". That is handled now, and not in the workflow: the
server sends the key (`bootstrap.ts` → `billing.revenueCatKey.ios` / `.android`) and the app takes it at boot over
whatever the manifest holds (`billing/purchases.ts` `setBillingKey`). **The live server serves both**, 32 characters
each, checked against `POST /v1/app/bootstrap`. So the manifest is the fallback, and a key missing on the runner
costs that fallback — not the key, and certainly not everyone on that platform every other bit of work.

So the release publishes `--platform all` now and the key check is a warning that cannot gate. Android gets updates
again with nothing to change on expo.dev. **Setting `REVENUECAT_ANDROID_KEY` to "sensitive" there is still worth
doing** — it restores the fallback — but it is no longer what stands between Android and a release. These are the
public SDK keys: they ship inside the binary and sit in the manifest in plain text, so there is nothing in them to
keep secret, and "secret" visibility buys nothing while costing this.

`SENTRY_DSN` and `POSTHOG_API_KEY` read empty from the runner too, so these releases report no crashes and no
analytics. Same cause, same one-line fix, worth doing while you are in there.

## A PENDING MIGRATION CAN BE SKIPPED A SECOND WAY: THE BUILD CACHES IT (18 Nov)

**`LIVE_MIGRATION` says 0100 and seven files sit above it (0101–0107).** Both deploys today show the migrate stage as
`CACHED` and the script never ran:

```
#17 [migrate 2/5] COPY tulmi/supabase/migrations/ /migrations/   CACHED
#18 [migrate 3/5] COPY tulmi/supabase/LIVE_MIGRATION             CACHED
#19 [migrate 5/5] RUN ... sh /migrate-pending.sh                 CACHED
```

That is the script's own intent — "a deploy without a new migration does not run them again" — but it means pending
migrations run **only** on a build where one of those three files actually changed. A commit that touches no file under
`supabase/` cannot run them, however far behind `LIVE_MIGRATION` is. So this file already warned that a duplicate
number is never run and does not fail; **this is the second silent skip, and it needs no duplicate at all.**

The likely story is that each of 0101–0107 ran on the deploy right after it landed (adding a file does invalidate that
COPY layer) and only the bookkeeping was never bumped. **That is a guess, not a reading**: the logs cannot say, and
nothing here can reach the database.

**Nothing is broken by it today** — everything those tables serve is off (`CINEMA`, `LINGO`), and the peeker and the
insert card need no new table. It is latent: whoever turns one of those on finds out then.

**To settle it, in this order.** Leave `LIVE_MIGRATION` at 0100, change a comment in `migrate-pending.sh` to break the
cache, deploy: the script runs 0101→0107 in order, each whole or not at all, and they are written to be safe to run
again, so it is safe whether or not they already have. A failure stops the build and the server keeps serving. THEN
bump to 0107. **Do not bump it on its own** — if they have not run, that skips them for good, which is the worst of
the three outcomes.

## THE ASK BAR HAS AN INSERT KEY, AND A CARD THAT GROWS (18 Nov)

A round `+` in its own circle to the left of the type box, with a gap — not another thing crowded inside the box,
because inserting a file is not part of typing. It blurs the page and pops a card (a `BotCard` overlay, a real modal)
with the ways in: a photo, the camera, a file, a screenshot, the clipboard.

* **It grows with what you choose.** Every pick ADDS (`uploadAdd`), up to the eight the ask door takes, and the chosen
  files appear above the ways in as a wrapping strip of pictures. The card sets no height, so it is taller every time
  one is added: nothing animates a number.
* **A way in no longer shuts it.** The picker is a native sheet and goes above the modal, so the card is still there
  when it closes, holding the new file. Only Paste shuts it — there is nothing to come back to.
* **The pictures are the copies still on the phone.** Nothing serves an uploaded file's bytes back (`/v1/files`
  answers with the file's facts and no address), so the uploader leaves each one in state as an `{ url }` spec and the
  card binds an Image's `source` to it. A file with no picture leaves it empty, the Image draws nothing, and the clip
  behind it shows. Lint knew only literal urls and takes a bound source now — the same promise either way.
* **Nothing new was needed on the way out.** The ask already carried `attachments` and the door already routed on them
  (a bot with the `files` skill is worth 3 more when a file is there). This was only the key that was missing.

The bar moved out of the kit into `ask.ts`: it needs the media parts, and `media.ts` imports the kit, so the kit cannot
import it back. The camera glyph is path data like every other, so no build had to learn it.

**A cross per picture is missing on purpose.** No action in the vocabulary takes ONE item out of a list
(`appendState` adds, `clearState` empties, nothing removes an index), so Clear takes them all off. A cross per picture
needs a new action kind, which is a change to the contract both clients read.

**Two keys in one object literal.** The ask bar's state was added as a second `state:` in the spread at the end of the
window's Home opts, and being later in the same literal it REPLACED the first — taking with it every reading the
arrival card and the About-you card stand on, so both drew nothing. Four tests caught it. A key already in the opts is
merged into it, never added again.

## COMING BACK LANDS WHERE THEY WERE, NOT PART OF THE WAY THERE (18 Nov)

The scroll restore was a one-shot latch on the FIRST content-size event — and a page does not reach its full height in
one pass: tiles measure, pictures land, `Rise` nodes settle. The first height is shorter than the last, so the offset
was clamped to a fraction of where they were and, the latch being set, never corrected. The page landed PART of the
way down, which reads as nearly remembering: the worst of both answers.

It keeps asking as the page grows now and stops owing the offset only once the page is tall enough to hold it
(`scrollMemory.ts` `landing`), or after a moment, so a page whose content has changed since is not chased for the life
of the screen. **The viewport is measured on every page too** — it used to be read only on a page that opens at its
end, so everywhere else the clamp was computed against a height of 0, which makes every page look scrollable to its
last pixel and lets through an offset that snaps back. And **their finger wins**: taking hold of the page cancels what
it owes.

**Still not restored at all: a screen whose body holds a `List`.** That branch hands its scroll to the List and
returns before any of this runs. Nothing in the bots app uses it today (it needs the vocabulary-2 `list` block), so it
was left rather than built untested — worth knowing before anything starts using `List`.

## THE PEEKER IS HOME'S ASK NOW. THE BOTTOM BOT IS GONE (18 Nov)

**The decision:** there is no reason to keep a bot walking the foot of Home once the peeker can be called and talked
to. It was a second way to do the one thing he does. So where a build declares `BotPeek`, Home has no `BotStage` at
all — and typing is the ask bar, which is what Home had before that bot and still works.

How the one moment is put together, all of it from pieces that already existed:

* **The ear** — `homePeekEar()`, the same always-listening turn the updates bot uses (`voiceLive` on `onAppear`,
  guarded by `{ falsy: typing }` and `{ falsy: voice }`). It opens when Home comes forward and stays open with
  nothing to press; the keyboard shuts it, `HOME_LISTEN=false` shuts it everywhere. It hangs off **his** node, not
  the page, so a build that cannot draw him is never sent an open microphone it has nothing to show for.
* **The veil** — `BotPeekProps.veil`. The app's own `<Blur/>` (`sdui/components/blur.tsx`), the very component a
  thought's veil draws: expo-blur on the phone, `backdrop-filter` on the web. Nothing native, so this is an OTA.
* **The panel** — the node's CHILDREN, built by the server. `askExchange()` in `homeThought.ts` is now the one place
  the exchange is described (the words as he hears them, what was said, Thinking, the answer with who answered, Open),
  and **the thought and the panel draw the same nodes**. Two copies of an answer's layout drift apart the first time
  one of them is touched.
* **Who answers is not his to decide.** The words go to `POST /v1/shell/ask` with `bot: "any"` — the door the ask bar
  and the thought always used, which reads the ask and routes it. One road, with him as the way onto it.

**What a build gets, and why it differs.** A phone declaring `BotPeek` gets the peeker, the veil, the panel, the open
ear, no bottom bot, and the ask bar for typing. A phone that does not, and **the window**, keep the walking bot
exactly as it is — because that one can answer and until today he could not. The window has its own Blip in its own
frame, and no notch.

**The one case where something stays at the foot:** `HOME_UPDATES`. That bot is not an ask, it is what is happening,
and it already has an open ear on the same `voice` path. So the peeker is sent `asks: false` — he keeps the gesture
and the leaning-in, and that bot keeps the words and the answer. **Two things listening is a bug.**

The bottom edge is one of his spots now that nothing walks there; it stops where the tab bar ends, not where the
glass does. 32 server tests on the peek alone, every build case among them.

**Still to come:** he is called by voice and by the ask bar's mic key, and `FRONT_DOOR` (`front/decide.ts`) is still
off — the cheap-road router that would pick the shape of an answer before a model is asked. Turning it on is a
separate decision.

## HOME'S PEEKER IS BUILT, SERVER AND APP (18 Nov)

A small Blip rises from behind an edge of Home, looks out, and ducks back — the window's own gesture
(`TAILZU-DESKTOP src/shared/blip.js` `rise`, `guide/peek.js`: 280 ms up, 300 ms down, a 560 ms hop), with one move the
window cannot make: **he hangs upside down from the notch**, head first, so the hardware cuts off his crown.

TWO RULES HOLD IT UP, both in `app/src/sdui/bots/peekCore.ts` where they are tested (19 tests):

* **He is clipped.** He is drawn in a POCKET at the edge, `overflow: hidden`, and only three fifths of him is ever
  past it. The first version clipped him against the screen's own edge instead, which works beside a wide notch and
  draws him **over the clock** beside a narrow punch-hole. A pocket on the safe side of the edge cannot do that on
  any phone, whatever its cutout.
* **He never crosses the screen.** The next spot is taken at rise 0, with the animation off, below the edge where
  nobody can see it. The only movement anybody watches is straight over an edge and straight back.

**A bug worth remembering:** `placeOf` works in the WINDOW's coordinates, because that is the only frame the safe area
is written in — but the node is mounted inside a `SafeArea` that has already taken the notch's height as padding, and
an absolutely placed child is placed against its parent. A pocket at `top: 59` was drawn at 118: a bot standing
halfway down the page. The component measures its host (`measureInWindow`) and `pocketIn` takes that off. A host at the
window's own origin changes nothing, which is why it was easy to miss.

**THE ANTENNA IS THE MICROPHONE, and nothing had to be built for it.** The motion core already lights it from the
voice's own level in the `listen` act (`botTiles/core.ts`: `glowTo = level * 1.2`) — the same light the window's Blip
shows. The one thing missing was that `BotBuddy` only fed the level while a scene was playing; it feeds it while he
listens now. No new catalog moment: `blip` already wears two ball-tipped antennae in `shared/bots/looks.json`.

Server side: `canPeek` / `botPeek` in the kit, `homePeek` in `homeThought.ts`, in Home's `pinned` layer (over the page,
outside its scroll), `BotPeek` in `lint.ts`. He takes the right edge, the notch, the left edge and the right again —
**never the bottom**, because the bot with the thought walks there. Called by voice (`voice`, which `homeVoice`
already writes) he comes to the notch and holds, listening; when the answer lands (`asked.shell.text`) he hops once
and ducks away. 21 server tests.

**What he is not, yet.** Home's ask is still the bot walking the bottom with his thought: that one takes words,
streams an answer back and blurs Home behind it, and the peeker cannot answer anything at all. Swapping the bottom bot
out waits on the peeker being able to hold the whole conversation — the blur, the routing, the card or the text it
draws by itself. Until then both are there, out of each other's way.

## AN OTA CARRIES RENDERER WORK. A STORE BUILD IS FOR NATIVE CODE ONLY (17 Nov)

**Correcting something this file got wrong twice**, because it was costing real decisions. "The apps would have to learn
to draw it, so it needs a store build" was the reason given on 16 Nov for taking the bot's peek and the dotted mark out,
and the reason nearly given today for not letting the Home bot peek around the screen. **It is wrong.**

`eas-release.yml` publishes an OTA on any push to main touching `app/**`, and an OTA carries **all of the JavaScript**,
new SDUI components and renderer behaviour included. `BotStage.tsx` imports React, react-native primitives and
safe-area-context — nothing native; Skia is already in the binary. So a new way of drawing a bot ships the same day.

THE REAL LINE:

* **Store build** — native code only: a new native module, a permission, the app icon, anything in the Android or iOS
  project. Those cannot go over the air at any price.
* **OTA** — everything else, including a new component and a new capability, as long as the runtime version still
  matches (`tailzu-2026-11-x0-blip`, fixed). The capability handshake then does its job: the updated build declares the
  new component, and a phone still on an older runtime simply never gets sent it.

What this changes: a thing that "needs an app change" is not thereby weeks away. It is one OTA away unless it is native.

## WHAT IS OFF, AND WHICH KIND OF OFF IT IS (16 Nov)

Fifty-three switches are off and twenty-six are on, which sounds alarming and mostly is not: most of the off ones are
finished work waiting to be launched. But "off" hides three different things, and only two of them are fixed by a switch.

**AT THE ROOT: `BOTS` IS OFF.** Every bot-shaped thing is behind it — the server reads `bots && cinemaOn()`, and the same
for the rest — so the cinema, Lingo, the mail bot, the meeting bot and the Oracle are invisible no matter what their own
switch says. Nothing below matters until this one is on.

### 1. Waiting on a setting, not on code. Nothing to build.

A few features have no switch at all: THE KEY IS THE SWITCH, so they are simply absent until it is set, with nothing
anywhere saying why. The meeting bot is the live example — `meetOn()` is `Boolean(RECALL_API_KEY)` and the key has not
been added, so the bot is not listed and never has been.

| Feature | What it needs | How it is gated |
| --- | --- | --- |
| The meeting bot | `RECALL_API_KEY`, `RECALL_WEBHOOK_SECRET` | the key IS the switch — **not added yet** |
| Calls (video and audio) | `SFU_APP_ID` **and** `SFU_APP_SECRET` | without both there are no calls anywhere |
| The mail bot | `MAIL_WORKER_URL` **and** `MAIL_WORKER_SECRET` | the pair is the switch |
| Phone calls out | `PLIVO_AUTH_ID`, `PLIVO_AUTH_TOKEN`, `PLIVO_FROM_NUMBER` | plus `CHANNEL_PHONE_CALLS` |
| Media ingest | `MEDIA_WORKER_URL`, `MEDIA_WORKER_SECRET` | plus `MEDIA_INGEST` |
| Artifacts | `ARTIFACT_VIEWER_URL`, `ARTIFACT_APP_ORIGIN` | plus `ARTIFACTS` |
| Xode on GitHub | `GITHUB_APP_ID`, `_SLUG`, `_CLIENT_ID`, `_CLIENT_SECRET`, `_PRIVATE_KEY`, `_WEBHOOK_SECRET` | plus `CODE_GITHUB` |
| Connectors | `CONNECTOR_TOKEN_KEY`, `CONNECTOR_OAUTH_CLIENTS` | plus `CONNECTORS` |
| Places, in Discover and the Oracle | `GOOGLE_PLACES_API_KEY` | falls back to no suggestions |
| Films, pictures and 3D creations | `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET` | without them the bytes are in memory and a restart forgets them |

Known set, because the deploy's own live checks prove it: the Oracle's worker and its model keys, the payments webhook,
and `OPENROUTER_API_KEY`, which the config requires outright — the server does not start without it.

### 2. Off AND INCOMPLETE. A switch alone will not do it.

These are the ones worth knowing about, because turning them on gives you a feature that draws and does nothing.

* ~~**Lingo — a course cannot get any words.**~~ **CLOSED, 17 Nov**, by another session: `src/lingo/tool.ts` gives the
  bot `lingo_note_words`, which files the words a person reached for into the course they are on — the fix this entry
  called for. The sentence bank is still optional and still not seeded, which is a different thing: an empty bank is
  handled on purpose (the `blank` exercise is skipped and the ladder closes over it). Everything downstream is built and tested: the scheduler, marking on the
  server, the seven exercise kinds, the sets, the grader's gestures, the 85-language picker, 165 tests. But words arrive
  only through `POST /v1/lingo/words`, and **nothing calls it** — not the app, not a screen, and not the bot, which
  `builtin.ts` says outright has no tools. Switch it on today and you can start a Spanish course with nothing in it. The
  bot's own description is the answer ("teaches you a language by talking with you"): one tool on the bot, server side.
  *(The sentence bank is NOT this problem. An empty bank is handled on purpose — the `blank` exercise is skipped and the
  ladder closes over the gap. Seeding it adds the best exercise kind, a word used in a real sentence, but is optional.)*
* **Discover — dark by construction.** The engine, the catalogue, the store and its tests are on main, but `ports.discover`
  is declared and nothing supplies it, so the tools never attach to a bot. Wiring it up is what is left.
* **The cloud browser — never run against a real site.** Every test uses a fake browser. `CLOUD_BROWSER_SITES` is also
  inverted from every other list in the config: **empty means NONE**.
* **The sign-in card is not drawn anywhere.** The server sends it; the desktop app has to draw it. Until then every
  `FIELD` line ends in a correct plain handover, so nothing is broken — it is just never shown.
* **The cinema's 3D** is connected as of today, but the deploy that carries Blender has to land before it can render.

### 3. Off on purpose. Nothing is wrong.

Eighteen `PERM_*` switches are phone permissions, held until the stores approve each declaration — background location is
the one that blocks a `production` Android upload. `DEV_SKIP_AUTH` must stay off. The rest (`PLAN_SHARE`, `SPACES_ENABLED`,
`HOME_UPDATES`, `WIDGET_DIGEST`, `NATIVE_LOOKS`, `KEYBOARD_SKINS`, `USAGE_*`, `FRONT_DOOR`, `CODE_SCHEDULES`, `BOT_SHOW`,
`BOTS_SCENES`, `NOTIFY_REPLY`, `DEMO_ENABLED`, `AUTH_GOOGLE_WEB` and the others) are finished features waiting to launch.

**THE CINEMA IS IN, BOTH HALVES, AND THE 3D IS CONNECTED.** The film half merged (migrations 0101 and 0103, and bot
sessions as 0102); its seven prompts are roles in `roles.ts` with fixtures and known-good answers, so the sweep holds the
whole bot. The 3D half, which was wired to nothing, now has three doors under the cinema bot's own path
(`GET`/`POST /v1/cinema/scenes`, `GET /v1/cinema/scenes/:id`), a creation row a person comes back to (migration 0104,
`src/cinema/scene/service.ts` and `store.ts`), and Blender in the image behind `WITH_BLENDER=1`, which
`docker-compose.yml` sets for a deploy and CI leaves off. **`CINEMA` is still off**: nothing is reachable until it is
switched on, and this box has no graphics card, so a still is seconds to minutes and a moving scene wants their own
computer or a rented card (`docs/cinema-3d.md`). What follows is how it got here.

**THE CINEMA, TUNED AS FAR AS A MERGE CAN TAKE IT.** `src/cinema/` held the Blender half; the film bot wanted the same
paths. The 3D is a PART of the cinema bot — its own doc says so — so it took the sub-name: **`src/cinema/scene/` and
`docs/cinema-3d.md`**, and `src/cinema/` is free for the bot itself. One `CINEMA` switch for both halves; the 3D's keys
only say HOW it renders. Green, pushed, and it unblocks the film bot's rebase.

The film bot (`claude/kind-ptolemy-9f3jlg`, 25 commits) was then merged in full and backed out again. Everything
mechanical worked: 13 conflicts resolved, migrations renumbered 0089/0090/0091 -> 0101/0102/0103, the quota port
adapted to the `Quota` shape it grew since, **12,413 tests passing**. It stops on ONE thing, and it is the author's:

> **Its seven prompts do not go through `roles.ts`.** Every cinema model call funnels through one door (`index.ts`
> thinkAs) that writes `messages: [{ role: "system", content: o.system }, ...]` from inline constants — READ_SYSTEM,
> DIRECTOR_SYSTEM, REVISE_SYSTEM, PROPOSE_SYSTEM and four more. `principles-sweep` fails three ways on it: a system
> prompt written out, a model call that names no role, messages not built with `compose()`.
>
> The fix is to give each of the seven (`cinema.direct`, `cinema.revise`, `cinema.propose`, `cinema.picture.read`,
> `cinema.picture.check`, `cinema.check.still`, `cinema.check.take`) a role in `roles.ts` with a budget, an eval tier,
> a `prompt-sizes` entry and `evals/<role>.jsonl` with at least two fixtures, and have `thinkAs` compose from the role
> instead of taking a `system` string. **The 3D half already does exactly this** (`cinema_scene`, `cinema_eye`), so the
> pattern is in the same folder.
>
> A merge did not do it because moving those words into `compose()` changes what the models are told, and what they are
> told is what the films look like. That is a tuning decision, not a conflict resolution.

**Branches deliberately left alone**: `serene-lovelace-y9fcnj`, `keen-cori-wg8dpw`, `code-agent-core`,
`repo-analysis-verdict-6lpyaw`, `repos-deploy-analysis-w3uaxp`, `dreamy-franklin-rFLIX`. Each is 79 to 241 commits
behind a base from July to early November; merging one would undo months, not add to it.

**MIGRATIONS 0097, 0098, 0099, 0100 ARE ON THE LIVE DATABASE.** They went in by themselves, which is the whole point
of the arrangement: a deploy builds the new image before it touches the running server, and the image cannot be built
unless the migrations end well (`tulmi/supabase/migrate-pending.sh`, the `migrate` stage of the Dockerfile). The push of
`101ca707` built it at 14:00 on 16 November and the build said so — `migrations: running 0097 0098 0099 0100`, four
PASSes, `migrations: done` — and then the new container came up and the deploy's twelve live checks passed. So nobody
ran anything by hand, and nobody could have: the database address lives in `tulmi/.env` on the server and is given to
the build as a secret, so a laptop or a CI box skips this step entirely.

`LIVE_MIGRATION` is now `0100`, the last one known to be on the database. It had stayed at `0096`, which was not
dangerous — all four are guarded (`if not exists` throughout, and 0100's one policy is dropped if it exists first), so
re-running them changes nothing — but it meant every deploy did four pointless round trips and the build layer never
settled. **To put a migration live: write it, push it to main.** There is no hand step; the only hand step is moving
LIVE_MIGRATION afterwards, and the deploy log is where you read what happened.

- Native looks: the server draws the widgets, the Live Activity, the Android "Bots at work" notice and the keyboard's key
  faces (`docs/native-looks.md`). Every card shows its own bot.
- The bots' animation engine, format 2 (scenes), behind `BOTS_SCENES`.
- Location ("Use my location"), contacts (the phone's picker, no permission) and workouts (Apple Health / Health Connect),
  behind `PERM_LOCATION`, `PERM_CONTACT_PICK`, `PERM_HEALTH_IOS`, `PERM_HEALTH_ANDROID` (`docs/perms.md`).
- The runtime check: `tools/ci/check-runtime.mjs` and `app/native-inputs.lock` (phone). Native additions need no runtime
  bump; changing an existing native package does. Run `node tools/ci/check-runtime.mjs --write` after native changes.
- **Safety net** (one bad node cannot crash a screen; `sdui.safe` / `sdui.off` / `sdui.motion` switches; crash-loop safe
  mode), frontend `7ddcf31`. Not switched on until V1: the server sends no `sdui.*` knob yet.
- **Launch animation from the server**, frontend `7ddcf31`. It rides the bootstrap as `app.launch`. Launch **v5** (backend
  `41e9c38`) is the owner's original motion again (v1's, only `v` is new). Builds up to 8.9.1 give React Native their pivots
  as `transformOrigin` strings, whose parser drops decimals, so on those phones the gloves and feelers vanish while it plays
  (the owner chose this over an over-the-air update). Frontend `cba544d` on main gives numbers (`LaunchCurtain.tsx` `pivot`,
  guarded by `launchCore.test.ts`), so the NEXT store build draws all of it. **Before that build, bring the phone's own copy
  to v5** (held off main, because any push of `app/**` to main sends an over-the-air update): in TAILZU-FRONTEND run
  `node ../TAILZU-BACKEND/tulmi/scripts/gen-launch-starter.mjs`, restore `app/src/launch/launchCore.ts` and
  `launchCore.test.ts` from `2193692` (`git show 2193692:<path>`), keep the pivot test from `cba544d`, and push it WITH a
  native change. Until then `launchCore.test.ts` "the copy this build carries is the launch the backend generated it from"
  fails when the two repos sit side by side: expected, not a bug.
- **Paint, device facts, phone-local values, shell and data blocks**, frontend `7ddcf31`. Not switched on until V1: no
  screen can reach them.

## Landed: build 8.9.1 (14 Nov 2026; the three Android halves on, Health Connect and sleep off)

- **Build 8.9.1** (backend `e296bff`, frontend `84b67b0`). Calendar busy times and adding through the system editor, one
  "X0 Bot" Reminders list, the Focus Filter (iPhone) and Do Not Disturb (Android), steps and the driving check, sleep (Health /
  Health Connect), arrival reminders, App Attest / DeviceCheck / Play Integrity, and the server's abuse and fraud prevention
  signals (`docs/trust.md`; `TRUST` off, then shadow, then on; counted, never joined). The Android calendar, motion and arrival
  halves are behind build switches `TULMI_ANDROID_CALENDAR` / `_MOTION` / `_ARRIVAL` (**on in `preview` and `production`
  from 8.9.1**; `n0` is still the proof build, and Health Connect and sleep are the two that stay off) and their own server
  switches `PERM_*_ANDROID`. The Android release may not be uploaded until Play has approved the background-location
  declaration arrival needs, with its demo video. Migrations **0093** and **0094**. Owner steps:
  `TAILZU-BACKEND/docs/owner-8.9.1.md`. Every file it held is free again.
  Fixed on the server: `primed: true` (`shared/types/sdui.ts`) is set on the seven asks fired by our own explaining card's
  Continue (planCall `askMic`, `arrivalCard` and `keybotCard` mic, `notifyDesk` motion, `planItem` Android
  `backgroundLocation`, `keyboard_primer`, and the old onboarding voice step, whose ✕ is gone and whose pill now says
  Continue); every other ask keeps the phone's own box, which now names the permission (`experience/appKnobs.ts`
  `PERM_CARD_LABELS`). The asks that only existed to make iOS give the app a Settings page, and `flow_arm`'s ask on appear,
  read the permission first (`checkPermission`), so a phone that already allowed the microphone sees no box at all. Held by
  `tests/primed.test.ts`, which refuses both an unmarked ask behind our own card and a marked one anywhere else;
  `docs/perms.md` rule 2. The field is the phone's half only: the window and any build older than it draw no box.
- **8.9.1 store fixes** (backend `2af924d`). People no longer here: messages from a deleted account, or from someone the
  viewer no longer shares a space with, stay; the name is faded, says "No longer here" and opens nothing (`threads.ts` `gone`,
  `tests/spaces-gone.test.ts`). The About you card has Not now and saves with nothing filled in. The privacy policy names the
  AI services inline. The iPhone Meta knob is gone from the server. The AI permission card is unchanged ("Terms and privacy",
  the owner's decision). Owner checklist for both stores: `docs/owner-8.9.1.md` sections 7 and 7A.

## In progress

- Reviews of the pieces below may push small follow-up fixes to the same files.
- **The bot at the foot of Home, as what is happening** (server; `docs/home-updates.md`, behind `HOME_UPDATES`, off, staged by
  `HOME_UPDATES_USERS`; his ear is open the whole time Home is up, `HOME_LISTEN=false` shuts it). Instead of a box to type in, his thought holds what needs
  you, what your bots are working on and what just finished, each opening where it belongs. No microphone to press: his ear is open
  while the page is in front, and the key that opens the field is the one thing that shuts it (the ✕ beside the field gives it back;
  coming back by *speaking* is the wake word, which needs the apps). At rest he wears a mark, never a sentence, and nothing at all
  when there is nothing. He no longer stands in a white strip either: he lives behind the tab bar, only his head over the line, and
  jumps the ledge into full view now and then (`stand: "peek"` / `BotPeek`, the apps' `Peek` in botTiles' core; a tap anywhere in
  the room that is left opens what is happening). Three repos: the backend, TAILZU-FRONTEND and TAILZU-DESKTOP.
  Vocabulary 1, today's kit only. Built on `claude/keen-allen-podunv`, not on main yet. Holds
  `tulmi/src/experience/bots/screens/shell/homeUpdates.ts` (new), and the foot of Home in `screens/shell/home.ts` and
  `screens/shell.ts` (its load reads the activity feed only when the switch is on). It changes `homeThought.ts` not at all: with
  the switch off Home builds exactly as before.
- **Lingo, the language bot** (`docs/lingo.md`; switch `LINGO`, off). Re-added after a merge took it: the whole section was rewritten
  for 8.9.1 and git kept that side, so this entry went with it. Nothing of 8.9.1's is held here.
  ON MAIN and tested, nothing user-visible: the scheduler (FSRS), marking done on the SERVER and never in the app, the store, a
  session's seven kinds and the order they are asked in, sets whose difficulty follows the person, the shared sentence bank, the
  language picker (85 languages, the list is the server's), and seven routes under `/v1/lingo/`. 165 tests.
  Holds: `tulmi/src/lingo/**`, `tulmi/src/routes/bots/lingo.ts`, `tulmi/scripts/lingo-seed.ts`, `tulmi/tests/lingo-*.test.ts`,
  migrations **0087**, **0089**, **0092**.
  Its `l.*` moments are in `shared/bots/looks.json` (v5) and its four screens in `experience/bots/screens/bots/lingoPage.ts`,
  **vocabulary 1** so a lesson can never answer "Open X0 again". One gesture per grader reason, so the movement carries the
  information: the missing accent plucked out of the air and set over the word, the wrong letter spat out and the right one caught,
  two cards swapped for the wrong order, the right word mouthed slowly, a hand cupped to the ear when nothing was heard. Two more are
  idlings on a loop, asked for by its own screens and in nobody's `idle.moments`: `l.mutter` and `l.hum`. The territory wears one of
  them instead of a heading — Lingo alive across the top of the page, muttering while a word is due anywhere, humming once nothing
  is. Holds `shared/bots/looks.json` and, generated from it, `TAILZU-FRONTEND/app/src/botTiles/starter.ts` and
  `TAILZU-DESKTOP/botLooks.js` (`node src/botTiles/genStarter.mjs` in TAILZU-FRONTEND/app writes both).
  **The words gap is closed.** There was nowhere to ask Lingo anything — its tile opens the territory, not the shared
  bot page, and no screen of its own carried a chat bar — so the bot whose whole point is conversation could not be
  spoken to. The territory has one now, and `lingo_note_words` (`src/lingo/tool.ts`, Lingo's and no other bot's) is the
  one thing that chat can do besides talk: a word they reached for goes into the course, with how they met it, and a
  word already there keeps its whole history.
  The exercises are a grid now rather than a line — a word, an utterance, a turn of conversation, each asked both ways
  — so `reply` and `speak` are new and `talk` is real: marked on whether the word came out inside something of their
  own, not on saying it back. And a dry course draws short sentences from the shared bank first (`seed`), which
  `unseen` already ranks behind anything they reached for themselves.
  Next: the call that rings the phone to practise speaking; answer speed into the scheduler (it needs the time
  measured, which is an app change or another column); and a word earning its place by being reached for twice rather
  than once.
  **A colour question that was open here is now answered and done** (`6222f21`): `bots/builtin.ts` and `experience/bots/palette.ts`
  each carried their own copy of the four shipped bots' colours and had disagreed for as long as both existed — builtin.ts said Xode
  was pine while palette.ts drew it moss. palette.ts keeps the icons and reads the colour from builtin.ts now, and builtin.ts was set
  to the colours people actually SEE, so nothing shipped changed appearance; the API stopped contradicting the screen. Meetings moved
  off moss to pine, and Lingo wears `ash`, a neutral kept in `SHIPPED_ONLY` and out of `PALETTE` so it is never offered to anybody —
  in the palette it would change which colour `colourFor` hands every future bot a person makes. **The Oracle and the meeting bot
  still have no icon of their own** and get the generic `spark`: one line each in `palette.ts` `BUILTIN_ICON` when somebody wants to
  choose them. Not mine to pick.

## In progress (started 15 Nov 2026)

- **The brief: the document the bot makes while a meeting runs** (`docs/brief.md`; switch `MEETING_BRIEF`, off; migration **0095**).
  A meeting left a note behind — what was said. The brief is what it was about, written as it happens: the overview, the flow they
  described DRAWN, the numbers charted, the options as a table, what was decided, who does what, what is still open. Its blocks are
  the ones a bot already draws under its words (`src/show`), so nothing is new in the apps. It grows in edits, never rewrites, one
  model call a pass on the meeting's own tick, with a last pass when the meeting ends; the one line it may have for the people goes
  to the call's chat.
  **On main and tested, both halves.** Recall's meetings (`meet/service.ts`) and **our own calls**: the bot takes its seat with the
  first person in, hears the call through the SFU's WebSocket adapter (one a person, 48 kHz PCM, so who said what is never
  guessed), writes the note, makes the document, answers when asked, and on the last person out writes the last pass and
  organises the note. The call screen says it is there and draws the document beside the call (a window) or under it (a phone),
  and the link everyone joined by carries the document once the call is over — all server data, nothing new in either app.
  Migrations **0095** (meetings.brief) and **0096** (rooms.note_id, rooms.brief). Switch `MEETING_BRIEF`, off.
  **It speaks, too**: a session and a track of its own at the SFU (the same adapter the other way, `location: "local"`), a seat in
  the room that never beats and counts as nobody, the words read as 24 kHz PCM and let out in 20 ms frames — so every app hears
  it as it hears a person. And it answers to its name: a line that starts with "X0" is a question, out loud and in writing.

  Holds: `tulmi/src/brief/**`, `tulmi/src/rooms/**`, `tulmi/src/meet/**`, `tulmi/src/experience/bots/screens/bots/{meetScreens,callRoom}.ts`,
  the `MEETING_BRIEF*` lines of `config.ts`, migrations **0095** and **0096**, `docs/brief.md`.

- **One month to spend as you like** (`docs/bots-app.md` 12 and 12a). The month was cut into five "stretches" (4, 5, 6, 7 days
  then the rest), so a person could be refused on a Tuesday with two thirds of the month unspent. Now one allowance for the
  month, the same total as the five summed: Lite $35, Elite $450, Free $3. `USAGE_STRETCHES` (off) puts the windows back, and
  every screen already had the "this month" wording, so none of it needed an app update. What the stretch was quietly doing, a
  **burn brake** does on its own: a ceiling per hour of about ten heavy hours' spend (`USAGE_BURN_TIMES`, 48 — Lite $2.33/hour,
  Elite $30), so a looping job stops in an hour instead of eating the month. It is never advertised and meeting it says the
  server is busy, never that you have run out. A free account is no longer held to one request at a time; an account the
  signals slow down still gets exactly one, through `perUserSlowed`. 12a lists every per-day cap left and what must happen
  before each can go — several are the only brake on surfaces whose spend is not on the meter yet.

- **Sharing a plan with friends and family** (`docs/plan-share.md`; switch `PLAN_SHARE`, off, with `PLAN_SHARE_USERS`;
  migration **0096**). A plan is a month's allowance on ONE account, so sharing it means other accounts draw on that SAME
  allowance: one shared pot, no seat price and no seat count. `payerFor(userId)` (`src/billing/planShare.ts`) is the one rule —
  their own live plan always wins, only someone with none draws on another's — and the whole meter is keyed on its answer at
  two points and no others, `Spending.read` and `Spending.record`, so a member's spend lands on the owner's month. Spaces only
  (no email, no link, no code), nobody across a block, nothing about anybody else's money on any screen, and a held account may
  neither share, be shared with, nor ask. A `promised` ask becomes a real share the moment a plan is bought.
  **All of it is on main and tested** (`tests/plan-share.test.ts`, `tests/bots-plan-share.test.ts`, `tests/widgets.test.ts`):
  the store and routes, the screens (You > Plan and billing's sharing card, `bots.plan.share`, the row on a person's page, the
  second way out of the refused screen), the ask in Activity, and the notification's Share / Not now, which answers through
  `/v1/widgets/act` as `psa:<askId>`. Migration 0096 was run against a real Postgres 16, twice, to check it is safe to re-run.
  Also here: the usage gate `metering.enforceQuota` asks now answers a whole 429 body, not a sentence, so the **burn brake**
  guards Keylessbord's dictation and rewrites, the old Ask, notes and the front door too — with the `overloaded` code and the
  busy words, never the quota ones. It only ever guarded the bots platform and Xode's jobs before.
  Holds: `tulmi/src/billing/planShare.ts`, `tulmi/src/routes/bots/botsPlanShare.ts`, `tulmi/src/you/{limits,store}.ts`,
  `tulmi/src/usage/metering.ts` and its callers, the `PLAN_SHARE*` lines of `config.ts`, migration **0096**,
  `docs/plan-share.md`.

## Landed 14 Nov 2026 (all switched off)

- **The window asks on the card, where the phone asks** (`docs/window-setup.md`). The flow is the same on both — BOTS_APP is on,
  both builds declare `BotsKit`, so sign-in goes straight to Home and the asks are cards over a blurred Home. The two steps this
  session had added to the `onboard` screen (the window's terms and permissions) are **out again**: that screen is the older flow,
  for builds without `BotsKit`, and it is exactly what it was. What the window needs went onto the **arrival card** instead: its one
  Mac step now carries both switches as rows — typing for you, and answering about your screen, which was missing altogether — each
  named for what it does, with the Mac's own names in the line under them. The camera is asked for by the moment-of-need card when a
  call turns one on, never up front. One test of the primed walk went with the step it covered.

- **The permission card, over the app, where it was missed** (`docs/window-setup.md`, "When it is missed later"). The card the phone
  has, in the window: one permission, the page behind it blurred (the overlay `BotCard`'s veil), put up when a paste is refused for
  want of Accessibility, when Ask's look is refused for want of Screen Recording, when a call cannot open the microphone or the
  camera, and in place of the toast when a permissions row is refused for good. Only while the window is on screen; the main
  process keeps its notification for when it is not. It asks the system itself wherever the system will ask, and opens that
  computer's own page where it will not — `ms-settings:privacy-microphone` and `privacy-webcam` are new, so Windows is no longer a
  dead end. Words: `appKnobsData.ts` `desktop.perm.*`.

- **The window's terms and permissions, after onboarding** (`docs/window-setup.md`). A window finished its onboarding having agreed
  to nothing and granted nothing: `postAuthSteps` left Make me yours out ("the OS asks") and the AI permission is asked for by a Home
  card a window that lands on the desk never sees, so the first thing the person tried was refused by the gate. Two steps of the same
  stage Blip already walks through, between Languages and Try it — **Terms and privacy** (`onboard/terms.ts`: the phone's two answers
  and the same `PUT /v1/you/ai-consent`; Not now skips Try it, which the gate would refuse) and **Let me in, once**
  (`onboard/perms.ts`: a row each for the microphone, the camera, Accessibility and Screen recording, drawn only where the window
  declared the capability that reads it, and the Mac's two only on a Mac) — plus **Send to AI services** in the desk's
  Settings › Privacy and data, so the terms' promise is true there. Nothing is drawn or asked for on a phone; Make me yours, the Home
  card and the phone's permissions are exactly as they were.
  In the window: `NSCameraUsageDescription` and the camera entitlement (without which a hardened build is refused the camera, so the
  video half of a call could not work there at all), `app:camStatus` and `app:seeStatus` in the main process, `camReading`/`camFollow`,
  `seeReading`/`seeFollow` and `askCam` in the renderer, and the capabilities `DeskCamAsk` and `DeskSeeState`.

- **Calls, end to end** (`docs/rooms.md`): our own video and audio calls from the mail bot, on Cloudflare's Realtime SFU, and the
  **`call` block** (the 14th) that lets the apps be in one. Migration **0091**; settings `SFU_APP_ID` / `SFU_APP_SECRET` / `ROOM_*`,
  all off, so nothing is drawn until the owner turns them on. The kernel's block list grew by one, so
  `TAILZU-DESKTOP/src/app/sdui/kernel.js` and `TAILZU-BACKEND/shared/sdui/kernel.cjs` were regenerated
  (`node src/sdui/kernel/genKernel.mjs`). `BotsCtx` now carries `blocks`, the vocabulary-2 blocks the asking client really has, so a
  builder can tell before it writes a screen that states `needs`.

- Screen vocabulary 2 connected: phone renderer wiring (`app/src/sdui/blocks/**`, Renderer, actions, state), the server's
  checker (`tulmi/src/experience/sdui2/**`, switch `SDUI_V2` / `SDUI_V2_USERS`) and the window (`src/app/sdui/v2/**`).
  How to use it: `docs/renderer.md` section 3.
- Reply to a bot from its notification (`tulmi/src/bots/notifyReply.ts`, route `POST /v1/bots/:slug/notify-reply`,
  category `x0_bot_reply`, switch `NOTIFY_REPLY` / `NOTIFY_REPLY_USERS` / `NOTIFY_REPLY_PER_HOUR`). Server only.
- **What a bot draws under its words** (`docs/show.md`, switch `BOT_SHOW` / `BOT_SHOW_USERS`). Server only, vocabulary 1, so
  every build draws it with no release. After a bot answers in its chat, the `bot_show` role picks building blocks or none (a
  choice to tap, a callout, steps, a table, a chart, next questions, a form, a drawing), drawn as monochrome dot art whose
  pieces spring in on `Rise` on the newest answer, with Blip beside a drawing now and then. Why it is not vocabulary 2: the
  note below.
- The render check draws the phone again: `local.ts` requires `react-native-mmkv` and trusts what `createMMKV` returns, and
  `scripts/bots-render`'s catch-all stub answers null, so the first `local.*` read threw and the screen came out blank. The
  tool now stands in for a phone without MMKV (`phone/no-mmkv.js`), so the app takes its own AsyncStorage fallback. The phone
  itself would do the same on any binary where that require resolves but the native side is missing: `mmkvKV()` catches a
  failed require, not a `createMMKV` that answers nothing (`docs/renderer.md` section 7.2 asks for the `typeof` check). One
  line in the phone's court; not touched here.

## Numbers in use

- Migrations: 0087 lingo, 0088 native looks, 0089 lingo sentences, 0090 bot health days, 0091 rooms, 0092 lingo left,
  0093 trust signals, 0094 phone things, 0095 the meeting's brief, 0096 plan share, 0097 a call's note and brief,
  0098 a browser that belongs to the person, 0099 discover, 0100 Xode's standing job. **These are live.**
  Then, merged but NOT yet on the live database: 0101 the cinema's films, 0102 bot sessions, 0103 the cinema's places,
  0104 the cinema's 3D creations, 0105 what a learner wants a language FOR (another session's). They go in by
  themselves on the next deploy, and LIVE_MIGRATION moves to 0105 after.
  Next free: **0106**. Take the next free number and check both
  `git log origin/main -- tulmi/supabase/migrations` and the open branches first:
  sessions have collided three times now, and the third one nearly shipped.

  **The third collision, and what it teaches.** A call's note and brief was written as a second `0096` while
  `LIVE_MIGRATION` was already `0096`. `migrate-pending.sh` keeps a file only when its number is GREATER than that,
  so it was not pending, would never have run, and the deploy would have said there was nothing to do — the tables
  missing and the code that wants them failing at runtime, with nothing anywhere saying why. Renamed to
  `0097_room_brief.sql`, which the runner now picks up; it is two `add column if not exists`, so running it is safe
  whatever already reached the database. **A duplicate number does not fail loudly, it fails silently** — which is
  why the list above is worth keeping straight.
- Phone runtime: `tailzu-2026-11-x0-blip`. Do not change it.

## Notes from other sessions

- **16 Nov, the cloud browser, read-only half (`docs/sites.md`, `CLOUD_BROWSER` — off), on main.** A browser per
  person, signed in once, read when there is a reason: "where is my order" for a site with no API. Built:
  `src/sites/` (gate, store, service), `engine.visit()` in `src/web/browser/engine.ts`, the `site_read` role,
  migration **0098**, `tests/sites.test.ts`. The routes, the screens, the clock and signing in are all built now
  (see 16 Nov above); the whole feature is still behind `CLOUD_BROWSER`, off, which is why it is safe on main.
  **Not built: a run against a real site.** Every test uses a fake browser.
  Two things worth knowing before touching it. `CLOUD_BROWSER_SITES` is **empty means NONE**, inverted from every
  other list in the config on purpose. And the browser keeps nothing between visits: a fresh context filled from
  the saved session each time, so there is no live login anywhere and a crash costs a visit, not a sign-in.

- **16 Nov, the cloud browser can now be SIGNED IN, and the whole panel is server side (`docs/sites.md`).** On main,
  behind `CLOUD_BROWSER`, still off. The panel is a **page this server writes** (`src/sites/panelHost.ts`) shown in the
  `LiveView` node the apps already have — NOT a component of their own, which it nearly was. The reason is worth keeping:
  a component ships in a store build, and a store build is weeks. As a page, the frame clock, the tap arithmetic and the
  keyboard all ship when this server deploys, **and a phone that has never heard of sites can draw one today, with no app
  update at all.** Screen `bots.site.signin`; its own load is what opens the browser, so a build with no LiveView is sent
  no panel and opens none either.
  The page is given a **ticket**: one panel, nothing else, dead when the panel is, written into the HTML and nowhere else.
  A LiveView cannot see the app's token (SecureStore, behind the Keystore) and must not be handed one. The four ticket
  routes live under `/sites/panel/t/:ticket`, answer `Access-Control-Allow-Origin: *` and take no cookie — safe precisely
  because the ticket is the whole of the authority, and needed because Android gives an HTML-with-base-URL page an origin
  that is sometimes opaque. The screen is `keep: false`, so the ticket never reaches AsyncStorage.
  Nothing typed is kept: the box is emptied *before* each call goes out, so a password is in the page for one keystroke.
  Driven in real Chromium against a fake API: a tap at the frame's centre arrives within one pixel of the page's centre,
  a drag scrolls, Backspace on an empty box sends the key, the quiet clock holds at 700 ms and the asks stop when it ends.

- **15 Nov, the sign-in card (`docs/sign-in.md`), backend only, on main.** The planner can now describe a sign-in page's
  real boxes instead of only saying "sign in, then press Continue": `FIELD <id> <kind> | <label>` and `ALSO <id> | <label>`
  lines before a `HANDOVER`, which arrive on the `handover` event as `card`. Nothing is written per site — the boxes are
  read off `<screen>`, so a shop nobody has coded for works like one that was. The seven rules ride only on a screen that
  looks like a sign-in (`looksLikeSignIn`), the way `JOB_NOTE` does, so the stable block pays two verb lines and nothing else.
  Never a card for a payment or a CAPTCHA, and no boxes means no card, which shows them the page — so a client that ignores
  `card` behaves exactly as it does today. **The drawing of it is not built**: that is the desktop app, and the cloud browser
  when it exists. Until then every `FIELD` line still ends in a correct plain handover.

- **The planner's stable block is nearly full: 4889 of its 4904 budget** (`tests/principles.test.ts`, "stays inside its
  budget"). Fifteen characters. The budget is "measured + 10%" and the measured figure in that table, 4458, is long out of
  date — the block has drifted ~430 characters since someone last wrote it down. The next line anyone adds to
  `ROLES.ask_planner` will fail that test. Before raising the number, check the new text could not ride in a note at the
  head of the step instead (`JOB_NOTE`, `CONTEXT_NOTE`, `SIGN_IN_NOTE`), which is what the sign-in rules do and what the
  budget is there to make you ask. If it truly belongs in the block, re-measure and set the entry to measured + 10%,
  with the real measured figure in the comment.


- A wake word ("hey X0" with the microphone otherwise shut) and a press-and-hold on the walking bot are the two things the foot of
  Home cannot do from the server. The hold wants only the `gesture` block (SPEC 2.5) once `SDUI_V2` is on and the builds that carry
  it are out — no new app code. The wake word is native work in both apps (local listening, a permission, battery, review); nobody
  is building it.
- **14 Nov, from the window-permissions session:** the `perm-words.test.ts` failure over `NSHealthUpdateUsageDescription` is
  fixed by 8.9.1: the test now expects the string and checks it says only that nothing is written.
- **The bot drawings stay vocabulary 1, and that is now a decision, not a wait.** Yesterday's note said they would move to the
  `motion` block as soon as it could reach a screen. Reading `sdui2/gate.ts`: `needs` is worked out per SCREEN and a client
  missing a block is sent "Open X0 again" instead of the screen, never a lowered one. A chat must never do that for decoration,
  so the drawings keep `Rise`, which every build already draws, and the chat stays vocabulary 1 for everyone.
  Moving them to `motion` is still worth doing, but only emitted FOR CLIENTS THAT HAVE THE BLOCK (the screen is then
  vocabulary 2 for them alone and the gate passes), and only once `SDUI_V2` is on and the store build with the blocks is out.
  It would want `blocks` on `BotsCtx` (`experience/bots/kit.ts`, `registry.ts`, `screens.ts`), which the drawings do not touch
  today. What it buys: the window gets real springs (its v2 `motion` simulates one; a Rise there is a CSS ease), and fewer
  nodes. Say here when `SDUI_V2` goes on and I will do it.
- Calls, server side, are **on main** (`docs/rooms.md`, migration **0091**, settings `SFU_APP_ID` / `SFU_APP_SECRET` / `ROOM_*`, all
  off). Cloudflare's Realtime SFU carries the media: $0.05/GB out with the first 1,000 GB free, no per-minute charge, no webhook, and the
  App Secret never leaves the server. Joining from the apps is L1 above.- **7 Dec, Xobe from the owner's screenshots:** a picture ask about the photo sent one message earlier now uses that photo
  (`threadPhotos`); a file sent in Talk is read for whichever bot answers; Kutt answers what was asked and no longer opens with
  "nothing is waiting" or sends people to the cinema page for a picture. `docs/talk-door.md` 3b.
- **8 Dec, bots get hands in chat (first: Kutt):** the cinema bot and Talk make a picture themselves with the `make_picture` tool
  (`bots/tools.ts`), the photo being this message's or the one just sent. Next: the same for Sribbu, an honest picker, a test set of real asks.
- **8 Dec, the sign-in is the account's (server side in):** the server now holds a site's session (cookies + web storage, encrypted)
  and hands it to the person's own app for that one site (`GET`/`PUT /v1/botsapp/bots/sites/session/:site`, `sites/session.ts`,
  `docs/sites.md` "The sign-in is the account's"). The phone and desktop apps must declare `SiteViewSession` and implement the three
  steps in the `SiteViewProps.session` comment (`shared/types/sdui.ts`): GET before opening, PUT after sign-in (then onComplete), PUT
  after a read. Old builds keep working as before: they get no `session` on the node and keep the session in their own view.
  9 Dec: iPhones get the session only on `SiteViewSession2` (the first bundles crashed the iPhone holding on about:blank, 8.9.3 build 89); Android and the window on either name.
- **9 Dec, the sign-in code mail from the server:** `deploy/auth-mail.sh` shows what Supabase mails and `push` puts the two
  templates back (`docs/SUPABASE.md`). Needs `SUPABASE_ACCESS_TOKEN` in the env file.
- **9 Dec, the grey band behind the iPhone keys:** a light keyboard over dark content wore a paler band (white ground + white
  plane tint on dark glass). Both are a middle grey now (`LIGHT_KEYBOARD_GROUND`, `kb.keyPlane.touchColorLight`). Server only.
- **9 Dec, the number row:** 1..0 sits on top of the letters and stays on 123 and #+= (`experience/keyboard/config.ts`); every
  layer is five key rows (`KEY_ROWS`), the frame heights carry the fifth. Server only; not yet seen on a phone.
- **9 Dec, the keyboard mic route is the server's:** `kb.mic.route` ("app" / "page") and the recording page (`GET /v1/keyboard/mic-page`),
  behind `KEYBOARD_WEB_MIC` (off) and `KEYBOARD_WEB_MIC_USERS`; iPhone keyboards K46+ only (`docs/keyboard-web-mic.md`). The phone half is on
  the phone repo's work branch, not yet compiled.
