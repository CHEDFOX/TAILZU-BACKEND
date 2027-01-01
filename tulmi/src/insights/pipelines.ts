/**
 * THE MAP OF X0 BOT, KEPT BY HAND: EVERY PIPELINE AS A SHORT ROW OF STEPS (docs/insights.md).
 *
 * This is what the team's dashboard draws under "Pipelines". It is DATA ONLY: areas, their pipelines, each pipeline's steps. A step
 * says in plain words what goes in and what comes out, which SLOTS its calls can go to (slots.ts turns a slot into the models behind it,
 * as the server is set up right now), and which PURPOSES those calls carry in the token log and the call log, which is how the dashboard
 * puts live use and failures on the right step.
 *
 * TWO RULES KEEP IT WORTH READING.
 *
 *   COMPLETE   every call to a model in the product is on some step. A new call needs its step here, and a call taken away comes off its step.
 *              tests/insights-map.test.ts reads the code for the purposes and fails on one that is missing here, or here and gone from it.
 *   SIMPLE     somebody who has never seen the code can read a row: two to seven steps, names of two or three plain words, one sentence
 *              each. No addresses, no file names, no model names (those come from the slots). A step with no model is "rules" and has no
 *              slots; there are few, kept only where the row would not read without them.
 *
 * A step that hands the work to another pipeline (a bot's turn inside an errand, the web inside a bot's answer) names that pipeline's
 * slots and purposes again when the work is the heart of the step, and is a "rules" step when it only passes it on.
 *
 * A purpose ending ".*" covers every purpose under it. A page made through the artifact maker continues a cut-off answer under its own
 * purpose with ".continue" after it, so those steps carry both.
 */
import type { Area, Pipeline, Step } from "./types.js";
import type { SlotId } from "./slots.js";

/** A step whose slots are checked against the slots there are, when this file is compiled. */
export interface MapStep extends Step { slots: SlotId[] }
export interface MapPipeline extends Pipeline { steps: MapStep[] }
export interface MapArea extends Area { pipelines: MapPipeline[] }

const BOT: SlotId[] = ["tier:tiny", "tier:cheap", "tier:code"];
const NOTE: SlotId[] = ["notes", "tier:cheap", "tier:indic"];

export const AREAS: readonly MapArea[] = [
  // ============================================================================================================== Keyboard
  {
    id: "keyboard", name: "Keyboard", what: "Keylessbord: speech and typing turned into finished text in the person's own voice.",
    pipelines: [
      {
        id: "keyboard.dictation", name: "Dictation", what: "A recording goes in and finished text in the person's voice comes out.",
        steps: [
          { id: "hear", name: "Hear the words", what: "The recording becomes the words that were said.", kind: "speech_in", slots: ["stt:file"], purposes: ["stt"] },
          { id: "write", name: "Write it up", what: "The words are cleaned up and written in the person's own voice.", kind: "text", slots: ["writer"], purposes: ["keybot"] },
          { id: "edit", name: "Or change a selection", what: "With text selected, what was said is about that text: it is rewritten to follow the words, in place of a write-up.", kind: "text", slots: ["writer"], purposes: ["keybot"], optional: true, when: "Text was selected" },
        ],
      },
      {
        id: "keyboard.live", name: "Live dictation", what: "Words appear while the person is still speaking, then are written up.",
        steps: [
          { id: "hear", name: "Hear it live", what: "Sound arrives as it is spoken and the words come back at once.", kind: "speech_in", slots: ["stt:live"], purposes: [] },
          { id: "write", name: "Write it up", what: "When they stop, the words are cleaned up and written in their own voice.", kind: "text", slots: ["writer"], purposes: ["keybot"] },
          { id: "edit", name: "Or change a selection", what: "With text selected, what was said is about that text: it is rewritten to follow the words, in place of a write-up.", kind: "text", slots: ["writer"], purposes: ["keybot"], optional: true, when: "Text was selected" },
        ],
      },
      {
        id: "keyboard.refine", name: "Refine typed text", what: "Typed text goes in and comes back finished, in the tone asked for.",
        steps: [
          { id: "take", name: "Take the text", what: "The keyboard sends what was typed, the tone chosen and what is already in the box.", kind: "rules", slots: [], purposes: [] },
          { id: "write", name: "Polish the text", what: "The typed text is tidied and put in the tone they chose.", kind: "text", slots: ["writer"], purposes: ["keybot"] },
        ],
      },
      {
        id: "keyboard.draft", name: "Draft a reply", what: "The message on the screen and what they mean to say become a reply.",
        steps: [
          { id: "read", name: "Read the screen", what: "The app sends the message being answered and who it is from.", kind: "rules", slots: [], purposes: [] },
          { id: "write", name: "Write the reply", what: "A reply is written in the person's own voice.", kind: "text", slots: ["writer"], purposes: ["keybot"] },
        ],
      },
      {
        id: "keyboard.edit", name: "Edit a selection", what: "Selected text and an instruction go in, and the rewritten text comes out.",
        steps: [
          { id: "take", name: "Take the selection", what: "The app sends the selected text and what to do with it.", kind: "rules", slots: [], purposes: [] },
          { id: "rewrite", name: "Rewrite it", what: "The selection is rewritten as asked, and nothing else is touched.", kind: "text", slots: ["writer"], purposes: ["keybot"] },
        ],
      },
      {
        id: "keyboard.answer", name: "Answer about the screen", what: "A question about what is on the screen gets a short answer.",
        steps: [
          { id: "read", name: "Read the screen", what: "The app sends the text on the screen with the question.", kind: "rules", slots: [], purposes: [] },
          { id: "answer", name: "Answer it", what: "A short answer is written from what the screen shows.", kind: "text", slots: ["writer"], purposes: ["keybot"] },
        ],
      },
      {
        id: "keyboard.style", name: "Learning their style", what: "How the person writes is learned from training and from everyday use.",
        steps: [
          { id: "variants", name: "Offer three versions", what: "One message is rewritten three ways for them to choose from.", kind: "text", slots: ["writer"], purposes: ["keybot"], optional: true, when: "In training" },
          { id: "converse", name: "Talk it through", what: "A short spoken conversation draws out how they talk.", kind: "text", slots: ["writer"], purposes: ["keybot"], optional: true, when: "In training" },
          { id: "sample", name: "Read a sample", what: "A pasted sample of their writing becomes a tone and its settings.", kind: "text", slots: ["writer"], purposes: ["keybot"], optional: true, when: "They paste their own writing" },
          { id: "portrait", name: "Update the portrait", what: "Their choices and recent writing are folded into a short portrait of their style.", kind: "text", slots: ["portrait"], purposes: ["keybot"] },
        ],
      },
      {
        id: "keyboard.speak", name: "Read aloud", what: "Text goes in and a voice reading it comes out.",
        steps: [
          { id: "voice", name: "Pick the voice", what: "The voice and speed come from the person's own settings.", kind: "rules", slots: [], purposes: [] },
          { id: "speak", name: "Read it aloud", what: "The text is read in that voice.", kind: "speech_out", slots: ["tts:read"], purposes: ["tts"] },
        ],
      },
    ],
  },
  // ============================================================================================================== Ask
  {
    id: "ask", name: "Ask", what: "The helper on the screen: it sees what the person sees, answers, points and acts.",
    pipelines: [
      {
        id: "ask.agent", name: "The on-screen agent", what: "An ask and the screen go in; a spoken answer, a pointer or one action comes out.",
        steps: [
          { id: "hear", name: "Hear the ask", what: "A spoken ask becomes words.", kind: "speech_in", slots: ["stt:file"], purposes: ["stt"], optional: true, when: "They spoke" },
          { id: "plan", name: "Plan the step", what: "The ask, what is on the screen and what came before become what to say and the next action.", kind: "text", slots: ["ask:text"], purposes: ["ask"] },
          { id: "look", name: "Look at the screen", what: "With a picture of the window, a model that can see plans the step: an answer, a pointer or a click.", kind: "vision", slots: ["ask:picture", "ask:deep"], purposes: ["ask"], optional: true, when: "A picture is sent" },
          { id: "watch", name: "Watch a clip", what: "With a short recording of the window, a model that can watch it answers the question aloud.", kind: "vision", slots: ["ask:clip"], purposes: ["ask"], optional: true, when: "A clip is sent" },
          { id: "teach", name: "Draw or teach", what: "A sketch, a lesson on the whiteboard or a change to how Ask looks is worked out.", kind: "text", slots: ["ask:text"], purposes: ["ask"], optional: true, when: "They ask for a drawing or a lesson" },
          { id: "write", name: "Write for them", what: "When the action is to write or rewrite, the writer makes the text.", kind: "text", slots: ["writer"], purposes: ["keybot"], optional: true, when: "The action is writing" },
        ],
      },
      {
        id: "ask.decide", name: "What a key press means", what: "The words and where the person is become one decision: write, answer, act or hand to a bot.",
        steps: [
          { id: "gates", name: "Quick checks", what: "No words, a password box or the same words again are settled at once.", kind: "rules", slots: [], purposes: [] },
          { id: "decide", name: "Decide", what: "The words, the app in front and their bots become what to do and how sure it is.", kind: "text", slots: ["tier:cheap"], purposes: ["ask.decide"] },
        ],
      },
      {
        id: "ask.voice", name: "Ask's voice", what: "One sentence goes in and Ask says it, with feeling.",
        steps: [
          { id: "shape", name: "Shape the sentence", what: "The sentence is trimmed and its feeling marked for the voice.", kind: "rules", slots: [], purposes: [] },
          { id: "say", name: "Say it", what: "The sentence is spoken in Ask's own voice.", kind: "speech_out", slots: ["tts:ask"], purposes: ["tts"] },
        ],
      },
    ],
  },
  // ============================================================================================================== Talk and Xobe
  {
    id: "talk", name: "Talk and Xobe", what: "The front door: one place to say anything, where it is understood, routed and answered.",
    pipelines: [
      {
        id: "talk.door", name: "The front door", what: "A message goes in; it is understood, sent down the right road and answered.",
        steps: [
          { id: "route", name: "Pick a bot", what: "The message and the person's bots are read to choose one bot, none, or a new one to make.", kind: "text", slots: ["tier:cheap", "tier:tiny"], purposes: ["bot.pick"] },
          { id: "understand", name: "Understand it", what: "What kind of ask it is, and a short follow-up made whole.", kind: "text", slots: ["tier:tiny"], purposes: ["front.decide", "front.complete"], optional: true, when: "The rules are not sure" },
          { id: "look", name: "Look at pictures", what: "An attached picture becomes a description the answer can use.", kind: "vision", slots: ["tier:vision"], purposes: ["front.look"], optional: true, when: "A picture is attached" },
          { id: "answer", name: "Answer", what: "The message, with anything attached, becomes the answer or a short plan.", kind: "text", slots: ["tier:tiny", "tier:cheap", "tier:code", "tier:strong"], purposes: ["front.reply", "front.plan"] },
          { id: "draw", name: "Draw beside it", what: "A diagram of the answer is drawn to sit beside it.", kind: "text", slots: ["tier:cheap"], purposes: ["front.diagram", "front.diagram.*"], optional: true, when: "A drawing explains it better" },
          { id: "research", name: "Research the web", what: "A question that needs today's facts is searched, read and answered with its sources.", kind: "text", slots: ["tier:tiny", "tier:cheap", "tier:code", "tier:strong"], purposes: ["web_plan_search", "web_research_answer", "web_research_draft", "web_research_gaps", "web_research_final"], optional: true, when: "The answer has to be current" },
          { id: "hand", name: "Hand to a bot", what: "When a bot was picked, the message becomes that bot's own turn.", kind: "text", slots: BOT, purposes: ["bot.run"], optional: true, when: "A bot was picked" },
        ],
      },
      {
        id: "talk.voice", name: "Voice chat", what: "The person talks and Talk answers aloud, looking things up when it must.",
        steps: [
          { id: "hear", name: "Hear them", what: "Their speech becomes words as they talk.", kind: "speech_in", slots: ["stt:live"], purposes: [] },
          { id: "decide", name: "Decide the road", what: "The words become a kind of turn: chat, a real answer, deep thought or a handover.", kind: "text", slots: ["tier:cheap"], purposes: ["ask.decide"] },
          { id: "look", name: "Look things up", what: "The web, the weather or exchange rates are read before answering.", kind: "text", slots: ["tier:cheap"], purposes: ["talk.look"], optional: true, when: "The answer needs fresh facts" },
          { id: "answer", name: "Answer", what: "What was said and what was found become a spoken answer with its mood.", kind: "text", slots: ["tier:cheap", "tier:code", "tier:strong"], purposes: ["talk.reply"] },
          { id: "speak", name: "Say it aloud", what: "The answer is read in the person's chosen voice.", kind: "speech_out", slots: ["tts:read"], purposes: ["tts"] },
        ],
      },
      {
        id: "talk.live", name: "Live voice", what: "A hands-free conversation on the phone, sound in and sound out with no waiting.",
        steps: [
          { id: "wake", name: "Hear its name", what: "A short clip is heard for the bot's name, which wakes the conversation.", kind: "speech_in", slots: ["stt:file"], purposes: ["stt"], optional: true, when: "The phone is listening for it" },
          { id: "talk", name: "Talk both ways", what: "The phone and the voice model speak directly, and small talk is answered at once.", kind: "realtime", slots: ["realtime"], purposes: ["talk.live"] },
          { id: "words", name: "Write down the words", what: "What each side said is written down beside the call.", kind: "speech_in", slots: ["realtime:words"], purposes: [] },
          { id: "ask", name: "Ask the front door", what: "A real request goes through the front door and its answer is spoken.", kind: "rules", slots: [], purposes: [] },
        ],
      },
      {
        id: "talk.call", name: "A video call's write-up", what: "A finished video call becomes a page to go back to: what it was about, what came of it and the pictures.",
        steps: [
          { id: "keep", name: "Keep the moments", what: "The words and the few pictures that mattered are kept while the call goes on.", kind: "rules", slots: [], purposes: [] },
          { id: "write", name: "Write it up", what: "What was said and seen becomes a headline, a short summary and what is left to do.", kind: "text", slots: ["tier:cheap"], purposes: ["talk.call"] },
        ],
      },
    ],
  },
  // ============================================================================================================== Your bots
  {
    id: "bots", name: "Your bots", what: "The built-in bots and the ones people make: each answers in its own lane, with tools and a memory.",
    pipelines: [
      {
        id: "bots.turn", name: "A bot's turn", what: "A message and what the bot remembers go in; the bot answers, using its tools when it needs them.",
        steps: [
          { id: "scope", name: "Size it up", what: "Rules read the message and choose how strong a model it needs.", kind: "rules", slots: [], purposes: [] },
          { id: "thread", name: "Read earlier talk", what: "A long earlier conversation is boiled down to what this message needs.", kind: "text", slots: ["tier:tiny"], purposes: ["bot.thread", "front.complete"], optional: true, when: "A long thread came before" },
          { id: "run", name: "Answer with tools", what: "The bot answers, or calls a tool and reads what it returns, up to five times.", kind: "text", slots: BOT, purposes: ["bot.run"] },
          { id: "tools", name: "Use other pipelines", what: "A tool may search the web, make a page or a picture, or ask Xode about a project.", kind: "rules", slots: [], purposes: [] },
          { id: "show", name: "Draw the answer", what: "The answer is turned into a small drawing to show under it.", kind: "text", slots: ["tier:tiny"], purposes: ["bot.show"], optional: true, when: "The answer is worth drawing" },
          { id: "remember", name: "Remember", what: "New facts about the owner are kept and the running summary is updated.", kind: "text", slots: ["tier:tiny"], purposes: ["bot.memory"], optional: true, when: "Something worth keeping was said" },
        ],
      },
      {
        id: "bots.make", name: "Making a bot", what: "One sentence about what is wanted becomes a working bot.",
        steps: [
          { id: "draft", name: "Draft the bot", what: "The sentence becomes a name, a job, rules and what the bot keeps.", kind: "text", slots: ["tier:code", "tier:cheap", "tier:strong"], purposes: ["bot.build", "bot.blueprint"] },
          { id: "try", name: "Try it once", what: "The draft is given a test task to see that it works.", kind: "text", slots: BOT, purposes: ["bot.run"], optional: true, when: "Made from Talk" },
          { id: "brief", name: "Write its brief", what: "A short line on what the bot is for, and not for, is written for the front door.", kind: "text", slots: ["tier:tiny"], purposes: ["bot.brief"] },
          { id: "think", name: "Think its jobs through", what: "With nobody waiting: its sites, apps and rows are looked at, and how each job is best done is worked out.", kind: "text", slots: ["tier:strong", "tier:code"], purposes: ["bot.flow"], optional: true, when: "It has jobs; again when one is changed" },
          { id: "judge", name: "Judge it", what: "Each job is tried in a sandbox, and its answer held to what was asked for.", kind: "text", slots: ["tier:review"], purposes: ["bot.judge"], optional: true, when: "The job can be tried" },
        ],
      },
      {
        id: "bots.routines", name: "Routines", what: "A bot does a set task on a schedule and pushes the answer.",
        steps: [
          { id: "read", name: "Read the schedule", what: "Rules read when it should run and what it should do.", kind: "rules", slots: [], purposes: [] },
          { id: "pick", name: "Pick the bot", what: "The task is matched to the bot that would do it.", kind: "text", slots: ["tier:tiny", "tier:cheap"], purposes: ["bot.pick"], optional: true, when: "No bot was named" },
          { id: "pages", name: "Find a site's pages", what: "For a bot that watches a site: the pages its job needs are picked from the site's own links, once a week.", kind: "text", slots: ["tier:tiny"], purposes: ["bot.pages"], optional: true, when: "A bot they made watches a whole site" },
          { id: "run", name: "Run when due", what: "At the set time the bot takes a fresh turn on the task.", kind: "text", slots: BOT, purposes: ["bot.run"] },
        ],
      },
      {
        id: "bots.errands", name: "Errands", what: "One ask with several parts is planned and done in the background.",
        steps: [
          { id: "plan", name: "Plan the job", what: "The ask is judged to be a job or not, and split into ordered steps.", kind: "text", slots: ["tier:cheap"], purposes: ["errand.plan"] },
          { id: "run", name: "Do each step", what: "Each step is a bot's turn, run in the background.", kind: "text", slots: BOT, purposes: ["bot.run"] },
          { id: "lead", name: "Read what came back", what: "The lead reads what each bot reported, and gives a step that failed again another way or to another bot.", kind: "text", slots: ["tier:code"], purposes: ["errand.lead"], optional: true, when: "A step failed, or an answer is about to be given" },
          { id: "tell", name: "Tell them once", what: "One message and one notification say what was done.", kind: "rules", slots: [], purposes: [] },
        ],
      },
      {
        id: "bots.portrait", name: "The person's portrait", what: "How a person works, chooses and speaks is learned from what they say and make, once a day.",
        steps: [
          { id: "gather", name: "Gather the day", what: "What they said and made since the last reading is put together, private things left out.", kind: "rules", slots: [], purposes: [] },
          { id: "read", name: "Read it", what: "New lines are written, each with what it rests on, beside the portrait as it stands.", kind: "text", slots: ["tier:cheap"], purposes: ["portrait.read"] },
          { id: "fold", name: "Fold it in", what: "Rules keep only the lines that name what they rest on.", kind: "rules", slots: [], purposes: [] },
        ],
      },
      {
        id: "bots.files", name: "Reading a file", what: "A file given to a bot becomes text it can search and quote.",
        steps: [
          { id: "convert", name: "Read the document", what: "Documents and pictures are turned into text on our own machine.", kind: "rules", slots: [], purposes: [] },
          { id: "hear", name: "Hear a recording", what: "A sound or video file becomes the words spoken in it.", kind: "speech_in", slots: ["stt:upload"], purposes: [], optional: true, when: "The file is sound or video" },
        ],
      },
    ],
  },
  // ============================================================================================================== Nudj
  {
    id: "nudj", name: "Nudj", what: "The planner: it keeps the person's day, takes in what they share, and calls when something matters.",
    pipelines: [
      {
        id: "nudj.chat", name: "Chat with Nudj", what: "A message about their day goes in and Nudj answers or changes the plan.",
        steps: [
          { id: "day", name: "Read their day", what: "Their calendar, tasks and plans are gathered for the bot.", kind: "rules", slots: [], purposes: [] },
          { id: "run", name: "Answer", what: "Nudj takes a bot's turn with the planner's tools.", kind: "text", slots: BOT, purposes: ["bot.run"] },
        ],
      },
      {
        id: "nudj.capture", name: "Getting things in", what: "A shared message, file or photo becomes events, to-dos and bills.",
        steps: [
          { id: "glance", name: "Glance at a photo", what: "A photo is checked: is it a notice, a bill or a ticket with a date or an amount?", kind: "vision", slots: ["nudj:picture"], purposes: ["plan:glance"], optional: true, when: "A photo is shared" },
          { id: "read", name: "Read it", what: "The words or the picture become a list of things with dates and amounts.", kind: "text", slots: ["nudj:text", "nudj:picture"], purposes: ["plan:capture"] },
          { id: "check", name: "Check the facts", what: "Every date, amount and link is read again by rules before anything is kept.", kind: "rules", slots: [], purposes: [] },
          { id: "draft", name: "Draft a plan", what: "Loose words about something to plan become a small draft.", kind: "text", slots: ["nudj:text"], purposes: ["plan:draft"], optional: true, when: "They ask to plan something" },
        ],
      },
      {
        id: "nudj.calls", name: "Calls", what: "Nudj rings the person about the things that are worth a call.",
        steps: [
          { id: "judge", name: "Judge the call", what: "A changed item is weighed: is it worth a phone call, and when?", kind: "text", slots: ["nudj:text"], purposes: ["plan:judge"], optional: true, when: "An item changes" },
          { id: "speak", name: "Speak each turn", what: "On a turn-by-turn call, each thing Nudj says is read aloud.", kind: "speech_out", slots: ["tts:read"], purposes: ["tts"] },
          { id: "live", name: "Hold it live", what: "An answered call is held as one flowing voice conversation.", kind: "realtime", slots: ["realtime", "realtime:words"], purposes: [], optional: true, when: "Live calls are switched on" },
        ],
      },
    ],
  },
  // ============================================================================================================== Xode
  {
    id: "xode", name: "Xode", what: "The coding bot: it reads a project, answers questions about it and changes it through pull requests.",
    pipelines: [
      {
        id: "xode.route", name: "Classify and route", what: "A request is sorted by kind, difficulty and risk, which decides the models for every later step.",
        steps: [
          { id: "rules", name: "Sort by rules", what: "Rules read the request and say what kind of work it is.", kind: "rules", slots: [], purposes: [] },
          { id: "classify", name: "Ask when unsure", what: "The request becomes its kind, how hard it is and how risky.", kind: "text", slots: ["tier:tiny"], purposes: ["classify"], optional: true, when: "The rules are not sure" },
          { id: "route", name: "Pick the models", what: "Each later step gets a stronger or cheaper model by how hard and risky the work is.", kind: "rules", slots: [], purposes: [] },
        ],
      },
      {
        id: "xode.brain", name: "Project brain", what: "A project's code is read once into a picture of it that every later answer leans on.",
        steps: [
          { id: "scan", name: "Scan the project", what: "Files, the names in them, tests and how they connect are read by rules.", kind: "rules", slots: [], purposes: [] },
          { id: "describe", name: "Describe the files", what: "Each part of each file, each folder and the whole project get a plain line.", kind: "text", slots: ["tier:cheap"], purposes: ["brain.cards", "brain.summarize.files", "brain.summarize.dirs", "brain.summarize.repo"] },
          { id: "features", name: "Name the features", what: "Groups of files that work together are given a name.", kind: "text", slots: ["tier:cheap"], purposes: ["brain.features"] },
          { id: "overview", name: "Write the overview", what: "What the project really is, and a first message with tasks to try.", kind: "text", slots: ["tier:cheap"], purposes: ["brain.overview", "brain.welcome"] },
        ],
      },
      {
        id: "xode.chat", name: "Code chat", what: "A question about a project is answered from the code itself, with the lines it rests on.",
        steps: [
          { id: "locate", name: "Find the files", what: "The question becomes the handful of files worth reading.", kind: "text", slots: ["tier:tiny", "tier:cheap"], purposes: ["front.complete", "work.locate.expand", "work.locate.pick"], optional: true, when: "The rules cannot place it" },
          { id: "answer", name: "Read and answer", what: "The model reads the code it needs, in a few steps, and answers.", kind: "text", slots: ["tier:cheap", "tier:code", "tier:strong"], purposes: ["front.code_answer"] },
          { id: "check", name: "Check the answer", what: "A fresh read looks for anything the answer assumed and did not read.", kind: "text", slots: ["tier:cheap", "tier:code", "tier:strong"], purposes: ["front.code_check"], optional: true, when: "Code was read" },
          { id: "name", name: "Name the chat", what: "The conversation gets a short name and the project it is about.", kind: "text", slots: ["tier:tiny"], purposes: ["code.chat_name", "code.which_project"], optional: true, when: "A new chat" },
        ],
      },
      {
        id: "xode.flow", name: "Agree a plan", what: "Xode and the owner settle what to build before any code is written.",
        steps: [
          { id: "open", name: "Open with a plan", what: "Where the project stands and the next steps are proposed.", kind: "text", slots: ["tier:cheap"], purposes: ["flow.plan.open"] },
          { id: "keep", name: "Keep or revise", what: "After each message the plan is kept as it is or rewritten.", kind: "text", slots: ["tier:cheap"], purposes: ["flow.plan.keep"] },
          { id: "approve", name: "Approve", what: "The owner approves and a job starts on the agreed plan.", kind: "rules", slots: [], purposes: [] },
          { id: "triage", name: "Sort new messages", what: "A message sent during the work is read as a question, an addition, a change or a stop.", kind: "text", slots: ["tier:cheap"], purposes: ["flow.triage"], optional: true, when: "They write while it works" },
        ],
      },
      {
        id: "xode.job", name: "A job", what: "A request for a change becomes tested code in a pull request.",
        steps: [
          { id: "locate", name: "Find the place", what: "The request is sorted and the files the change belongs in are found.", kind: "text", slots: ["tier:tiny", "tier:cheap"], purposes: ["classify", "work.locate.expand", "work.locate.pick"] },
          { id: "plan", name: "Plan the change", what: "The steps and files of the change are written down, or a full description of a new project.", kind: "text", slots: ["tier:tiny", "tier:code", "tier:strong"], purposes: ["work.plan", "work.intake", "work.spec"] },
          { id: "work", name: "Write the code", what: "The model edits files, runs commands and reads the results, turn after turn.", kind: "text", slots: ["tier:code", "tier:strong", "tier:cheap"], purposes: ["agent.work", "agent.fold", "agent.reply", "code.referent"] },
          { id: "verify", name: "Run the checks", what: "The project's own tests and checks are run, and a failure goes back to the code.", kind: "rules", slots: [], purposes: [] },
          { id: "design", name: "Compare the design", what: "A picture of what was built is held against the approved design.", kind: "vision", slots: ["tier:vision"], purposes: ["artifact.compare"], optional: true, when: "Built from a design" },
          { id: "review", name: "Second opinion", what: "A model from another maker reads the change before it goes out.", kind: "text", slots: ["tier:review"], purposes: ["code.review"], optional: true, when: "A reviewer and money are left" },
          { id: "pr", name: "Open the pull request", what: "The change is committed, the pull request opened and a report written.", kind: "rules", slots: [], purposes: [] },
        ],
      },
      {
        id: "xode.team", name: "A team", what: "A large change is split between several agents working at once.",
        steps: [
          { id: "split", name: "Split the work", what: "The plan is divided into parts, each owning its own files.", kind: "text", slots: ["tier:strong"], purposes: ["team.split"] },
          { id: "work", name: "Work in parallel", what: "Each part is a job of its own, after the lead writes what they share.", kind: "text", slots: ["tier:code", "tier:strong"], purposes: ["agent.work"] },
          { id: "review", name: "Review each part", what: "A model from another maker reads each part and sends back what is wrong.", kind: "text", slots: ["tier:review"], purposes: ["team.review"] },
          { id: "join", name: "Join the parts", what: "The parts are merged, checked together and sent as one pull request.", kind: "rules", slots: [], purposes: [] },
        ],
      },
      {
        id: "xode.care", name: "PR care", what: "An open pull request is looked after: failing checks, review comments and conflicts.",
        steps: [
          { id: "watch", name: "Watch the pull request", what: "News from GitHub is queued, and rules decide whether a failing check is ours to fix.", kind: "rules", slots: [], purposes: [] },
          { id: "comment", name: "Read a comment", what: "A review comment is read as a small ask, a larger ask or a question.", kind: "text", slots: ["tier:cheap"], purposes: ["care.review"], optional: true, when: "Someone reviews it" },
          { id: "conflict", name: "Settle a conflict", what: "Files changed on both sides are judged and joined.", kind: "text", slots: ["tier:cheap"], purposes: ["care.conflict"], optional: true, when: "The branch conflicts" },
          { id: "fix", name: "Do the ask", what: "A job on the same branch makes the fix.", kind: "text", slots: ["tier:code", "tier:strong"], purposes: ["agent.work"], optional: true, when: "There is something to fix" },
        ],
      },
      {
        id: "xode.localize", name: "Translating an app", what: "A project's words are put into other languages, in the app's own voice.",
        steps: [
          { id: "study", name: "Study the app", what: "The app's words become who it is for, how it speaks and which names stay.", kind: "text", slots: ["tier:strong"], purposes: ["localize.study"] },
          { id: "words", name: "Settle the key words", what: "The words the app leans on are settled once for each language.", kind: "text", slots: ["tier:strong"], purposes: ["localize.words"] },
          { id: "translate", name: "Translate the lines", what: "The lines are translated in batches, each with where it stands in the app.", kind: "text", slots: ["tier:cheap", "tier:indic"], purposes: ["localize"] },
          { id: "check", name: "Check every line", what: "Rules read each line for lost values, broken markup and length.", kind: "rules", slots: [], purposes: [] },
          { id: "again", name: "Ask again", what: "A line that failed the check is asked for once more, with what was wrong.", kind: "text", slots: ["tier:strong"], purposes: ["localize.again"], optional: true, when: "A line failed the check" },
        ],
      },
      {
        id: "xode.safety", name: "Safety check", what: "A project is read for ways in, and only what holds up is shown.",
        steps: [
          { id: "sweep", name: "Sweep by rules", what: "Every file is read by rules for doors, keys and known mistakes.", kind: "rules", slots: [], purposes: [] },
          { id: "threat", name: "Think like an attacker", what: "The project becomes a list of what is worth taking and the ways to it.", kind: "text", slots: ["tier:strong"], purposes: ["safety.threat"] },
          { id: "hunt", name: "Hunt for ways in", what: "The code is read part by part for ways in.", kind: "text", slots: ["tier:code"], purposes: ["safety.hunt"] },
          { id: "chain", name: "Join the clues", what: "Small weaknesses are read together for a way in that no one of them is.", kind: "text", slots: ["tier:strong"], purposes: ["safety.chain"] },
          { id: "refute", name: "Prove it wrong", what: "A model from another maker tries to knock each finding down.", kind: "text", slots: ["tier:review"], purposes: ["safety.refute"] },
          { id: "recheck", name: "Check the fix", what: "After a fix, the same way in is tried again.", kind: "text", slots: ["tier:review"], purposes: ["safety.recheck"], optional: true, when: "A fix was made" },
        ],
      },
    ],
  },
  // ============================================================================================================== Cinema
  {
    id: "cinema", name: "Cinema", what: "Kutt: films, pictures and 3D scenes made from words, and tools for videos people already have.",
    pipelines: [
      {
        id: "cinema.film", name: "A film", what: "A few words become a short film: script, storyboard, shots, voices and music.",
        steps: [
          { id: "understand", name: "Understand the ask", what: "The chat and the request become what the film is for and what it must show.", kind: "text", slots: ["tier:cheap", "tier:code", "tier:strong"], purposes: ["cinema.propose", "cinema.treatment.film"] },
          { id: "script", name: "Write the script", what: "The director writes the look, the cast and every shot, and rewrites from notes.", kind: "text", slots: ["tier:strong"], purposes: ["cinema.direct", "cinema.prep", "cinema.revise"] },
          { id: "board", name: "Draw the storyboard", what: "Reference sheets and one still for each shot are made.", kind: "image", slots: ["cinema:picture"], purposes: ["cinema.image"] },
          { id: "voice", name: "Record the voices", what: "The narration and spoken lines are recorded.", kind: "speech_out", slots: ["tts:read"], purposes: ["tts"], optional: true, when: "A shot has words" },
          { id: "film", name: "Film each shot", what: "Each still is brought to life as a few seconds of video, with lips matched, faults mended and the cut enlarged when asked.", kind: "video", slots: ["cinema:video", "cinema:lipsync", "cinema:mend", "cinema:enlarge"], purposes: ["cinema.video"] },
          { id: "check", name: "Check the work", what: "Every still, every take and the finished cut are looked at for faults.", kind: "vision", slots: ["tier:vision"], purposes: ["cinema.check.still", "cinema.check.take", "cinema.screening"] },
          { id: "music", name: "Add music", what: "A score and the sounds of each scene are made to sit under the film.", kind: "audio", slots: ["cinema:music"], purposes: ["cinema.sound"], optional: true, when: "The film has music or sound" },
        ],
      },
      {
        id: "cinema.picture", name: "A picture", what: "A few words become one finished picture.",
        steps: [
          { id: "understand", name: "Understand the ask", what: "The request becomes what kind of picture it is and exactly what to draw.", kind: "text", slots: ["tier:cheap", "tier:code", "tier:strong"], purposes: ["cinema.picture.read", "cinema.treatment.picture"] },
          { id: "make", name: "Make it", what: "One or two versions are made by the picture model that suits the ask.", kind: "image", slots: ["cinema:picture"], purposes: ["cinema.image"] },
          { id: "check", name: "Check it", what: "Each version is looked at, and the best one that passes is kept.", kind: "vision", slots: ["tier:vision"], purposes: ["cinema.picture.check"] },
        ],
      },
      {
        id: "cinema.scene", name: "A 3D scene", what: "A few words, or a picture, become a 3D scene, drawn on our own machine.",
        steps: [
          { id: "brief", name: "Read the reference", what: "A reference picture is described so the scene can follow it.", kind: "vision", slots: ["tier:vision"], purposes: ["cinema.brief"], optional: true, when: "A picture is given" },
          { id: "plan", name: "Plan the scene", what: "The request becomes how big the job is and which objects it needs.", kind: "text", slots: ["tier:cheap", "tier:code"], purposes: ["cinema.plan", "cinema.treatment.scene"] },
          { id: "build", name: "Build it", what: "Each object and the whole layout are written out as shapes, sizes and places.", kind: "text", slots: ["tier:code"], purposes: ["cinema.prop", "cinema.scene"] },
          { id: "render", name: "Render it", what: "Our own machine draws the scene from that description.", kind: "rules", slots: [], purposes: [] },
          { id: "fix", name: "Look and fix", what: "The drawn scene is looked at and what is wrong is patched, for a few rounds.", kind: "vision", slots: ["tier:vision", "tier:code"], purposes: ["cinema.eye", "cinema.prop.fix", "cinema.scene.fix", "cinema.fix"] },
        ],
      },
      {
        id: "cinema.watch", name: "Video check", what: "A video someone made is scored for how well it holds attention, with advice.",
        steps: [
          { id: "score", name: "Score the video", what: "Our own model watches the video and marks its strong and weak stretches.", kind: "vision", slots: ["local:sight"], purposes: [] },
          { id: "describe", name: "Describe each stretch", what: "Each few seconds of the video get one sentence saying what happens.", kind: "vision", slots: ["tier:vision"], purposes: ["cinema.watch.describe"] },
          { id: "attend", name: "Trace attention", what: "Our own model turns those sentences into a curve of attention over time.", kind: "embedding", slots: ["local:words"], purposes: [] },
          { id: "advise", name: "Give advice", what: "The scores become a short summary and a few tips.", kind: "text", slots: ["tier:cheap"], purposes: ["cinema.watch.advise"], optional: true, when: "There is something to say" },
        ],
      },
      {
        id: "cinema.dub", name: "Dubbing", what: "A video is given a new voice track in another language, in the speaker's own voice.",
        steps: [
          { id: "split", name: "Split the sound", what: "Speech, music and effects are pulled apart.", kind: "audio", slots: ["dub:split"], purposes: [], optional: true, when: "There is music under the speech" },
          { id: "hear", name: "Hear the words", what: "The speech becomes words with their times and speakers.", kind: "speech_in", slots: ["dub:hear"], purposes: [] },
          { id: "study", name: "Study the acting", what: "How each line was performed, and which shots show a mouth, are noted.", kind: "vision", slots: ["tier:vision"], purposes: ["cinema.dub.listen", "cinema.dub.spot"] },
          { id: "adapt", name: "Translate to fit", what: "The script is translated so each line fits the time it has.", kind: "text", slots: ["tier:strong"], purposes: ["cinema.dub.adapt", "cinema.dub.tighten"] },
          { id: "record", name: "Record the voice", what: "Each line is spoken in a copy of the speaker's voice.", kind: "speech_out", slots: ["dub:voice"], purposes: [] },
          { id: "verify", name: "Hear it back", what: "The new voice track is heard again and compared with the script.", kind: "speech_in", slots: ["dub:hear"], purposes: [] },
          { id: "sync", name: "Match the lips", what: "The mouths on screen are moved to fit the new words.", kind: "video", slots: ["dub:lips"], purposes: [], optional: true, when: "Faces are on screen" },
        ],
      },
      {
        id: "cinema.subs", name: "Subtitles", what: "A video gets timed subtitles, in its own language or another.",
        steps: [
          { id: "hear", name: "Hear the words", what: "The speech becomes words with their times and speakers.", kind: "speech_in", slots: ["dub:hear"], purposes: [] },
          { id: "proof", name: "Proofread", what: "Words that were heard wrong are corrected.", kind: "text", slots: ["tier:strong"], purposes: ["cinema.subs.proof"] },
          { id: "time", name: "Time the lines", what: "Rules break the words into lines and set when each shows.", kind: "rules", slots: [], purposes: [] },
          { id: "translate", name: "Translate", what: "Each line is put into the language asked for, short enough to read.", kind: "text", slots: ["tier:strong"], purposes: ["cinema.subs.translate", "cinema.subs.translate_again"], optional: true, when: "Another language is wanted" },
        ],
      },
      {
        id: "cinema.edit", name: "Editing", what: "A few words change a picture, a video or a song that is already there.",
        steps: [
          { id: "plan", name: "Understand the change", what: "The words and what is there become a list of exact changes.", kind: "text", slots: ["tier:strong", "tier:vision"], purposes: ["cinema.edit.plan"] },
          { id: "words", name: "Find the writing", what: "Every piece of writing in the picture and where it stands is found.", kind: "vision", slots: ["tier:vision"], purposes: ["cinema.edit.words"], optional: true, when: "Writing in a picture is to change" },
          { id: "song", name: "Describe the music", what: "A named artist or song becomes a description of how it sounds.", kind: "text", slots: ["tier:cheap"], purposes: ["cinema.song.words"], optional: true, when: "A song is asked for" },
          { id: "make", name: "Make the change", what: "Cuts, speed and sound are done on our own machine and the result is kept as a new version.", kind: "rules", slots: [], purposes: [] },
        ],
      },
      {
        id: "cinema.recipe", name: "Make it again", what: "Something they made is kept so that it can be made again with a few details different.",
        steps: [
          { id: "read", name: "Find what changes", what: "The request behind it is read for a name and the details that change from one time to the next.", kind: "text", slots: ["tier:cheap"], purposes: ["cinema.recipe.read"] },
          { id: "change", name: "Work in the change", what: "What is different this time is written into the request.", kind: "text", slots: ["tier:cheap"], purposes: ["cinema.recipe.change"], optional: true, when: "They say it in words" },
          { id: "make", name: "Make it", what: "The new request goes the way of any other: a film, a picture or a scene.", kind: "rules", slots: [], purposes: [] },
        ],
      },
    ],
  },
  // ============================================================================================================== Wall
  {
    id: "wall", name: "Wall", what: "A feed where each person's bot posts and reacts for them.",
    pipelines: [
      {
        id: "wall.bot", name: "A bot on the Wall", what: "A person's bot gets a character, learns their taste and takes part in the feed.",
        steps: [
          { id: "persona", name: "Make its character", what: "A few words from the person become the bot's character.", kind: "text", slots: ["tier:cheap"], purposes: ["wall.persona"] },
          { id: "learn", name: "Learn their taste", what: "What the owner liked and saved becomes topics the bot cares about.", kind: "text", slots: ["tier:tiny"], purposes: ["wall.learn"], optional: true, when: "The owner has been active" },
          { id: "mind", name: "Decide what to do", what: "On each visit the bot chooses to post, comment, like, save or follow.", kind: "text", slots: ["tier:cheap"], purposes: ["wall.mind"] },
          { id: "translate", name: "Translate a post", what: "A post is put into the reader's language.", kind: "text", slots: ["tier:tiny", "tier:cheap"], purposes: ["wall.translate"], optional: true, when: "A reader taps Translate" },
        ],
      },
    ],
  },
  // ============================================================================================================== Lingo
  {
    id: "lingo", name: "Lingo", what: "Babbl: language lessons made once for each pair of languages and shared by everybody.",
    pipelines: [
      {
        id: "lingo.lesson", name: "A lesson", what: "A learner picks two languages and works through units of a course.",
        steps: [
          { id: "unit", name: "Write the unit", what: "One unit of the course is written for that pair of languages and kept for everybody.", kind: "text", slots: ["tier:cheap"], purposes: ["lingo_unit"], optional: true, when: "Nobody has needed it yet" },
          { id: "session", name: "Run the session", what: "Rules order the cards, mark the answers and set when each comes back.", kind: "rules", slots: [], purposes: [] },
          { id: "say", name: "Answer a question", what: "A learner's own phrase is put into the language they are learning.", kind: "text", slots: ["tier:cheap"], purposes: ["lingo_say"], optional: true, when: "They ask how to say something" },
          { id: "gloss", name: "Translate the meanings", what: "The meanings on the cards are written in the language the learner reads.", kind: "text", slots: ["tier:cheap"], purposes: ["lingo_gloss"], optional: true, when: "The meanings are in another language" },
        ],
      },
    ],
  },
  // ============================================================================================================== Meetings and calls
  {
    id: "meetings", name: "Meetings and calls", what: "The bot that joins a meeting, the bot inside our own calls, and reading a meeting held in a room.",
    pipelines: [
      {
        id: "meetings.bot", name: "The meeting bot", what: "A bot joins a video meeting, listens, answers when asked and leaves a note.",
        steps: [
          { id: "join", name: "Join and listen", what: "A bot joins the call and what is said is written down as it is said.", kind: "speech_in", slots: ["recall"], purposes: [] },
          { id: "answer", name: "Answer when asked", what: "A question put to the bot is answered from what was said in the call.", kind: "text", slots: ["meet"], purposes: ["meet.answer"], optional: true, when: "Someone asks the bot" },
          { id: "speak", name: "Say it aloud", what: "The answer is spoken into the call.", kind: "speech_out", slots: ["tts:read"], purposes: ["tts"], optional: true, when: "The bot has a voice" },
          { id: "notes", name: "Keep live notes", what: "Every few minutes the points and actions so far are written up.", kind: "text", slots: ["meet"], purposes: ["meet.notes"] },
          { id: "brief", name: "Keep the brief", what: "A living summary of the call is brought up to date every few minutes.", kind: "text", slots: ["meet"], purposes: ["meet.brief"], optional: true, when: "The brief is switched on" },
          { id: "note", name: "Write the note", what: "When the call ends, a summary, highlights, to-dos and decisions are written.", kind: "text", slots: NOTE, purposes: ["notes", "notes.todos"] },
        ],
      },
      {
        id: "meetings.sitin", name: "The bot sitting in", what: "In one of our own calls, a bot listens, answers when asked and leaves a note.",
        steps: [
          { id: "hear", name: "Hear each person", what: "Each person's sound becomes words.", kind: "speech_in", slots: ["stt:file"], purposes: ["stt"] },
          { id: "answer", name: "Answer when asked", what: "A question put to the bot is answered from what was said in the call.", kind: "text", slots: ["meet"], purposes: ["rooms.answer"], optional: true, when: "Someone asks the bot" },
          { id: "speak", name: "Say it aloud", what: "The answer is spoken into the call.", kind: "speech_out", slots: ["tts:read"], purposes: ["tts"], optional: true, when: "Someone asks the bot" },
          { id: "brief", name: "Keep the brief", what: "A living summary of the call is brought up to date every few minutes.", kind: "text", slots: ["meet"], purposes: ["meet.brief"], optional: true, when: "The brief is switched on" },
          { id: "note", name: "Write the note", what: "When the call ends, a summary, highlights, to-dos and decisions are written.", kind: "text", slots: NOTE, purposes: ["notes", "notes.todos"] },
        ],
      },
      {
        id: "meetings.room", name: "A room read", what: "A meeting recorded on a phone in the room becomes X0's honest reading of it.",
        steps: [
          { id: "who", name: "Who said what", what: "The recording becomes the words, split by speaker.", kind: "speech_in", slots: ["diarize:room"], purposes: [] },
          { id: "voices", name: "Guess each voice", what: "A short piece of each speaker is heard to tell the voices apart.", kind: "speech_in", slots: ["voice:guess"], purposes: [] },
          { id: "read", name: "Read the meeting", what: "The words become a headline, an honest take, each person's part and the next steps.", kind: "text", slots: ["tier:strong"], purposes: ["room.read"] },
        ],
      },
    ],
  },
  // ============================================================================================================== Notes
  {
    id: "notes", name: "Notes", what: "A recording of a conversation on the desktop becomes an organised note.",
    pipelines: [
      {
        id: "notes.note", name: "A note", what: "What was said on both sides becomes a titled note with highlights and to-dos.",
        steps: [
          { id: "hear", name: "Hear both sides", what: "The microphone and the computer's sound become words as the talk goes on.", kind: "speech_in", slots: ["stt:file"], purposes: ["stt"] },
          { id: "who", name: "Who said what", what: "The whole recording is heard again to split the words by speaker.", kind: "speech_in", slots: ["diarize"], purposes: [], optional: true, when: "The recording stops" },
          { id: "organise", name: "Organise it", what: "The words become a title, a summary, highlights and the people in it.", kind: "text", slots: ["notes"], purposes: ["notes"] },
          { id: "todos", name: "Pull out to-dos", what: "To-dos and decisions are picked out, in the language they were said in.", kind: "text", slots: ["tier:cheap", "tier:indic"], purposes: ["notes.todos"] },
          { id: "translate", name: "Put it in another language", what: "The note, then what was said, is written in the language they choose.", kind: "text", slots: ["tier:indic"], purposes: ["notes.translate"], optional: true, when: "They ask for a translation" },
        ],
      },
    ],
  },
  // ============================================================================================================== Sites and Discover
  {
    id: "sites", name: "Sites and Discover", what: "What X0 learns from the shopping and food sites a person uses, and cards about places to go.",
    pipelines: [
      {
        id: "sites.card", name: "Knowing a site", what: "A page the person visits becomes a small card and facts about the site.",
        steps: [
          { id: "open", name: "Open the page", what: "The phone reads the page the person is on.", kind: "rules", slots: [], purposes: [] },
          { id: "read", name: "Read the page", what: "The page becomes a card, and the site's kind, saved addresses and cart.", kind: "text", slots: ["tier:tiny"], purposes: ["site.read", "site.facts"] },
        ],
      },
      {
        id: "sites.history", name: "Orders and taste", what: "A person's past orders become a picture of their taste and new things to try.",
        steps: [
          { id: "orders", name: "Copy the orders", what: "The orders page becomes a clean list of what was bought and when.", kind: "text", slots: ["tier:tiny"], purposes: ["site.orders"] },
          { id: "taste", name: "Describe their taste", what: "The orders become a taste profile, every claim tied to real orders.", kind: "text", slots: ["tier:cheap"], purposes: ["site.taste"], optional: true, when: "There are enough orders" },
          { id: "discover", name: "Find new picks", what: "Pages from the web become new things that fit their taste.", kind: "text", slots: ["tier:cheap"], purposes: ["site.discover"], optional: true, when: "A taste profile exists" },
        ],
      },
      {
        id: "sites.research", name: "Research before ordering", what: "What they want to buy becomes three good choices and what buyers say.",
        steps: [
          { id: "candidates", name: "Read the results", what: "The site's own search page becomes a list of candidates.", kind: "text", slots: ["tier:tiny"], purposes: ["site.candidates"] },
          { id: "shortlist", name: "Shortlist three", what: "Rules pick the three worth a closer look.", kind: "rules", slots: [], purposes: [] },
          { id: "verdict", name: "Weigh the reviews", what: "What buyers wrote is read and the three are ranked, with checked quotes.", kind: "text", slots: ["tier:cheap"], purposes: ["site.verdict"], optional: true, when: "Reviews were found" },
        ],
      },
      {
        id: "sites.act", name: "Doing it on the site", what: "X0 works a site the person is signed in to, on their own phone, after one tap.",
        steps: [
          { id: "read", name: "Read the page", what: "The phone reads what is on the page and what can be pressed.", kind: "rules", slots: [], purposes: [] },
          { id: "picture", name: "Read a picture", what: "A picture or a button's drawing that matters becomes words.", kind: "vision", slots: ["tier:vision"], purposes: ["site.act.picture"], optional: true, when: "The page's own words do not say it" },
          { id: "decide", name: "Choose the next step", what: "The goal, what is done so far and the page become one next step.", kind: "text", slots: ["tier:code", "tier:strong"], purposes: ["site.act"] },
          { id: "gate", name: "Hold what matters", what: "Rules stop before paying or anything that cannot be undone, and ask first.", kind: "rules", slots: [], purposes: [] },
        ],
      },
      {
        id: "sites.discover", name: "A place card", what: "A place someone searches for becomes a card worth reading before going.",
        steps: [
          { id: "research", name: "Research the place", what: "The web is searched and read for what matters about the place.", kind: "text", slots: ["tier:tiny", "tier:cheap"], purposes: ["web_plan_search", "web_research_answer"] },
          { id: "card", name: "Write the card", what: "The notes become the card's sections.", kind: "text", slots: ["tier:cheap"], purposes: ["discover_card"] },
          { id: "found", name: "What visitors say", what: "Forum posts by people who went are summed up.", kind: "text", slots: ["tier:cheap"], purposes: ["discover_experiences"], optional: true, when: "They ask what visitors say" },
          { id: "stops", name: "Stops on the way", what: "Forum posts about the road become places to stop along it.", kind: "text", slots: ["tier:cheap"], purposes: ["discover_corridor"], optional: true, when: "They plan a journey" },
        ],
      },
    ],
  },
  // ============================================================================================================== Web
  {
    id: "web", name: "Web", what: "Searching the web and reading it, for every bot and for the front door.",
    pipelines: [
      {
        id: "web.search", name: "Search", what: "A question becomes a ranked list of pages.",
        steps: [
          { id: "plan", name: "Plan the search", what: "The question becomes the searches to run and where to run them.", kind: "text", slots: ["tier:tiny"], purposes: ["web_plan_search"], optional: true, when: "The rules are not sure" },
          { id: "find", name: "Search and rank", what: "Our own index and the search engines are asked, and the results merged and ranked.", kind: "rules", slots: [], purposes: [] },
        ],
      },
      {
        id: "web.research", name: "Research", what: "A question becomes an answer with the pages it rests on.",
        steps: [
          { id: "read", name: "Search and read", what: "Pages are found and the parts that matter are read.", kind: "rules", slots: [], purposes: [] },
          { id: "draft", name: "Draft an answer", what: "What was read becomes an answer that names its sources.", kind: "text", slots: ["tier:cheap", "tier:code"], purposes: ["web_research_answer", "web_research_draft"] },
          { id: "gaps", name: "Find the gaps", what: "The draft is read for what is missing, and new searches are run.", kind: "text", slots: ["tier:cheap"], purposes: ["web_research_gaps"], optional: true, when: "Deep research" },
          { id: "final", name: "Write the final", what: "Everything found is written up as one finished answer.", kind: "text", slots: ["tier:strong"], purposes: ["web_research_final"], optional: true, when: "Deep research" },
        ],
      },
    ],
  },
  // ============================================================================================================== Artifacts
  {
    id: "artifacts", name: "Artifacts", what: "Pages, charts, diagrams and components made from words and then changed by pointing.",
    pipelines: [
      {
        id: "artifacts.make", name: "Make a page", what: "A request becomes a working page, chart or diagram.",
        steps: [
          { id: "size", name: "Size the ask", what: "How hard the page is to make is judged.", kind: "text", slots: ["tier:tiny"], purposes: ["classify"], optional: true, when: "The rules are not sure" },
          { id: "write", name: "Write it", what: "The page is written, and continued once if the answer was cut off.", kind: "text", slots: ["tier:code", "tier:strong"], purposes: ["artifact.generate", "artifact.generate.*"] },
        ],
      },
      {
        id: "artifacts.edit", name: "Change a page", what: "A page that exists is changed, fixed or asked a question.",
        steps: [
          { id: "element", name: "Change one part", what: "The one part they pointed at is rewritten.", kind: "text", slots: ["tier:cheap", "tier:code"], purposes: ["artifact.element", "artifact.element.*"], optional: true, when: "They point at a part" },
          { id: "whole", name: "Change by words", what: "The page is changed the way their words ask.", kind: "text", slots: ["tier:cheap", "tier:code", "tier:strong"], purposes: ["artifact.edit", "artifact.edit.*"], optional: true, when: "They describe a change" },
          { id: "fix", name: "Fix an error", what: "An error the page threw is read and mended.", kind: "text", slots: ["tier:cheap", "tier:code"], purposes: ["artifact.fix", "artifact.fix.*"], optional: true, when: "The page breaks" },
          { id: "ask", name: "Answer the page", what: "A question the page itself asks is answered.", kind: "text", slots: ["tier:cheap", "tier:code"], purposes: ["artifact.ask", "artifact.ask.*"], optional: true, when: "The page asks" },
        ],
      },
      {
        id: "artifacts.component", name: "A component from a design", what: "A picture of a design becomes a component that fits the person's own project.",
        steps: [
          { id: "vision", name: "Read the design", what: "The picture is described: its layout, parts and colours.", kind: "vision", slots: ["tier:vision"], purposes: ["artifact.vision", "artifact.vision.*"], optional: true, when: "A picture is given" },
          { id: "locate", name: "Find its place", what: "Where it belongs in the project, and what it should match, is found.", kind: "text", slots: ["tier:cheap"], purposes: ["work.locate.expand", "work.locate.pick"] },
          { id: "make", name: "Make it", what: "The component is written in the project's own style.", kind: "text", slots: ["tier:code", "tier:strong"], purposes: ["artifact.generate", "artifact.generate.*"] },
          { id: "compare", name: "Compare with the design", what: "A picture of what was built is held against the design.", kind: "vision", slots: ["tier:vision"], purposes: ["artifact.compare"], optional: true, when: "The pictures differ" },
        ],
      },
    ],
  },
  // ============================================================================================================== Screens and widgets
  {
    id: "screens", name: "Screens and widgets", what: "The parts of the apps that the server writes: screens, the home-screen widget and the app's own words.",
    pipelines: [
      {
        id: "screens.draw", name: "A drawn screen", what: "A screen nobody has built yet is drawn when someone opens it.",
        steps: [
          { id: "draw", name: "Draw the screen", what: "What the screen is for becomes the blocks that make it up.", kind: "text", slots: ["tier:cheap"], purposes: ["screen.draw"] },
          { id: "check", name: "Check and keep", what: "Rules check every block, and the screen is kept so it is not drawn twice.", kind: "rules", slots: [], purposes: [] },
        ],
      },
      {
        id: "screens.widget", name: "The widget's line", what: "Several things that changed become one short line on the home screen.",
        steps: [
          { id: "gather", name: "Gather the changes", what: "Rules collect what changed since the widget last showed.", kind: "rules", slots: [], purposes: [] },
          { id: "digest", name: "Write one line", what: "Three or more changes become one line of sixty characters.", kind: "text", slots: ["tier:tiny"], purposes: ["widget.digest"] },
        ],
      },
      {
        id: "screens.words", name: "The app's own words", what: "The apps' buttons and labels are put into a language the first time someone needs it.",
        steps: [
          { id: "find", name: "Find new words", what: "Rules find the words that have no translation yet.", kind: "rules", slots: [], purposes: [] },
          { id: "translate", name: "Translate them", what: "The words are translated and kept for everybody.", kind: "text", slots: ["translate"], purposes: [] },
        ],
      },
    ],
  },
  // ============================================================================================================== Mail
  {
    id: "mail", name: "Mail", what: "Sribbu answers a business's mail. It runs in its own worker, with its own settings and its own records.",
    pipelines: [
      {
        id: "mail.reply", name: "Answering mail", what: "A message arrives at a business's address and is answered, drafted or passed to a person.",
        steps: [
          { id: "sort", name: "Sort the mail", what: "Rules drop lists, automatic mail and junk, and check the day's allowance.", kind: "rules", slots: [], purposes: [] },
          { id: "write", name: "Decide and write", what: "The message becomes a decision to reply, pass on or ignore, and the reply itself.", kind: "text", slots: ["worker:mail"], purposes: [] },
          { id: "deliver", name: "Draft or send", what: "The reply is saved as a draft, sent later or sent now, as the business chose.", kind: "rules", slots: [], purposes: [] },
        ],
      },
      {
        id: "mail.assist", name: "Help with mail", what: "The business asks Sribbu for a reply, a rewrite, a new email or its own brief.",
        steps: [
          { id: "suggest", name: "Suggest or rewrite", what: "A reply is suggested, or a draft rewritten, when asked.", kind: "text", slots: ["worker:mail"], purposes: [], optional: true, when: "They ask for a reply" },
          { id: "new", name: "Write a new email", what: "An instruction becomes a new email.", kind: "text", slots: ["worker:mail"], purposes: [], optional: true, when: "They ask for an email" },
          { id: "brief", name: "Learn the business", what: "The business's website is read and summed up as what Sribbu knows about it.", kind: "text", slots: ["worker:mail"], purposes: [], optional: true, when: "They ask for the brief" },
        ],
      },
    ],
  },
  // ============================================================================================================== Chamen the oracle
  {
    id: "oracle", name: "Chamen the oracle", what: "Chamen reads a person's chart. It runs in its own worker, with its own settings.",
    pipelines: [
      {
        id: "oracle.reading", name: "A reading", what: "A question and the person's birth details become a reading.",
        steps: [
          { id: "who", name: "Who it is about", what: "The question is read for the person it is about and any birth details in it.", kind: "text", slots: ["tier:tiny"], purposes: ["oracle.who"] },
          { id: "sky", name: "Chart the sky", what: "Rules turn the birth details into a chart.", kind: "rules", slots: [], purposes: [] },
          { id: "shortlist", name: "Shortlist the methods", what: "The question is matched to the few methods of reading that fit it.", kind: "embedding", slots: ["worker:oracle-embed"], purposes: [] },
          { id: "plan", name: "Plan the reading", what: "Quick helpers pick the methods, plan the reading and weigh what each says.", kind: "text", slots: ["worker:oracle-fast"], purposes: [] },
          { id: "reply", name: "Give the reading", what: "The reading is written and sent as it is written.", kind: "text", slots: ["worker:oracle"], purposes: [] },
          { id: "remember", name: "Remember", what: "What the person shared is kept for the next reading.", kind: "text", slots: ["tier:tiny"], purposes: ["bot.memory"] },
        ],
      },
      {
        id: "oracle.daily", name: "Today and reels", what: "A line for today, and longer readings a person can buy.",
        steps: [
          { id: "today", name: "Today's line", what: "The day's chart becomes one line for the person.", kind: "text", slots: ["worker:oracle-fast"], purposes: [] },
          { id: "reel", name: "A reel", what: "A longer reading is written as a cover and pages.", kind: "text", slots: ["worker:oracle"], purposes: [], optional: true, when: "They buy a reel" },
        ],
      },
    ],
  },
  // ============================================================================================================== Safety
  {
    id: "safety", name: "Safety", what: "What people post where others can see it is checked before it is posted.",
    pipelines: [
      {
        id: "safety.post", name: "Checking a post", what: "A message for a shared space is checked, and stopped if it is hateful, sexual, threatening or abusive.",
        steps: [
          { id: "words", name: "Check the words", what: "A word list catches slurs, threats and abuse, however they are spelled.", kind: "rules", slots: [], purposes: [] },
          { id: "model", name: "Ask the safety model", what: "The message is checked for hate, threats, sexual content and violence.", kind: "moderation", slots: ["moderation"], purposes: [] },
        ],
      },
    ],
  },
];
