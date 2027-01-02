/**
 * THE BOTS TAILZU ITSELF SHIPS: CODE, KEYBOT, PLAN AND TRAVEL (AND THE ORACLE, THE MAIL BOT, THE MEETING BOT AND THE CINEMA BOT WHERE THEY ARE SET UP), IN THE SAME FORMAT AS A
 * BOT A PERSON MAKES.
 *
 * Everything is a bot. These four are defined in code (ownerId null, nobody can change or delete them) and every person has them. The
 * Xode's own flows are the front door's and Xode's, exactly as they were: when it is the bot that answers, the message goes
 * down the front door's roads (docs/front-door.md) and this definition is only what the person sees, picks by and sets standing choices
 * against. The other three run like any bot: their rules, their skills, the person's connected apps, their memory.
 *
 * Chamen (src/oracle, docs/oracle.md) reads a person's sky with Plutto's oracle, a service of its own: its words come from there, and its rules
 * here are what the person reads and the front door picks by. It is listed only where ORACLE_WORKER_URL and ORACLE_WORKER_SECRET are set.
 *
 * The mail bot (src/mail, docs/mail.md) keeps a business's email with its own service (mail-worker/): the mailboxes, the sorting and the replies
 * are the worker's; its chat here runs the usual loop with the business's mail in numbers and one line a message (mail/digest.ts). Its name is a
 * placeholder until it is given one. It is listed only where MAIL_WORKER_URL and MAIL_WORKER_SECRET are set.
 *
 * The meeting bot (src/meet, docs/meet.md) joins a person's video calls through Recall.ai, keeps each meeting in a note and answers in its chat
 * and out loud; its chat here runs the usual loop with their meetings as its knowledge (meet/digest.ts). Its name is a placeholder too. It is
 * listed only where RECALL_API_KEY is set.
 *
 * The cinema bot (src/cinema, docs/cinema.md) makes films shot by shot and pictures, with every model reached through OpenRouter; its page is
 * where films are made, and its chat runs the usual loop with their films and pictures as its knowledge (cinema/digest.ts). It is listed only
 * where CINEMA=true.
 *
 * ONE COLOUR EACH, from the natural palette, and this file is where a bot's colour is decided. experience/bots/palette.ts
 * turns the name into a hex and used to carry its own copy of these four, which disagreed with this file for as long as both
 * existed; it now reads them from here, so there is one answer to what colour a bot is.
 *
 * No built-in wears `stone`: it is what botLook falls back to for a bot with no colour of its own, so a built-in in stone
 * looks like any bot somebody made. `ash` is the neutral for a built-in that wants one.
 */
import { filmsOn } from "../cinema/films.js";
import { dubOn, editOn, subsOn } from "../cinema/switches.js";
import { getConfig } from "../config.js";
import { CINEMA_SLUG } from "../cinema/types.js";
import { MEET_SLUG } from "../meet/types.js";
import { PALETTE, type BotDef, type BotSkills } from "./types.js";

// `health`, `healthSleep` and `healthSource` are last and never spread over: a built-in bot is not one a person made, so the
// health row is never drawn for it and the route that would store days refuses it (docs: perms §4.5, perms2 §5.1, §6).
const skills = (on: Partial<BotSkills>): BotSkills =>
  ({ web: false, files: false, artifacts: false, code: false, research: false, connectors: [], ...on, health: false, healthSleep: false, healthSource: "health" });

export const CODE_SLUG = "code";
export const KEYBOT_SLUG = "keybot";
export const PLAN_SLUG = "plan";
export const TRAVEL_SLUG = "travel";

/** What each is for, in a line: the front door picks a bot by it. */
const PURPOSE = {
  talk: "Just talk to it: questions, ideas, writing, working something out, and it looks things up when the answer has to be current.",
  code: "Reads your projects, answers questions about the code, and changes it through pull requests.",
  keybot: "Writes, rewrites and replies in your own voice, in any language you mix.",
  plan: "Turns a goal into short ordered steps with timings, and puts them on your calendar and task list.",
  travel: "Plans trips: routes, stays and timings, with sources.",
  oracle: "Reads your birth chart and the world's divination traditions to answer what you ask about your life, love, work and timing.",
  mail: "Keeps your working life written down: sorts your email, your own or your business's, and drafts the replies in your voice, joins your video calls, and keeps every meeting's notes, decisions and to-dos.",
  meet: "Joins your video calls: takes the notes, answers what people ask in the chat and out loud, and turns what was agreed into your to-dos.",
  lingo: "Teaches you a language by talking with you, and brings each word back exactly when you are about to forget it.",
  cinema: "Makes clips, films and pictures from your idea with a whole crew.",
  // While films are off (CINEMA_FILMS, cinema/films.ts): the bot is pictures, and those pictures built in 3D.
  cinema3d: "Shows your idea as a picture, then builds it in 3D in Blender: products, props, rooms and titles you can see from every side.",
} as const;

const DEFS: readonly BotDef[] = [
  {
    id: "code", ownerId: null, slug: "code", name: "Xode", colour: "moss",
    purpose: PURPOSE.code,
    principles: [
      "Match the project's conventions before suggesting a change.",
      "Cite code by file path and line.",
      "Change the smallest surface that does the job.",
      "Never edit anything under .github/workflows.",
    ],
    skills: skills({ web: true, files: true, artifacts: true, code: true, research: true }),
    knowledge: [], tone: "precise and brief", visibility: "private", budgets: { perRequestPaise: 3000, dailyPaise: 5000 },
  },
  {
    id: "keybot", ownerId: null, slug: "keybot", name: "Keylessbord", colour: "clay",
    purpose: PURPOSE.keybot,
    principles: [
      "Write only what they asked for; add no fact of your own.",
      "Keep their language and script; keep Hinglish as Hinglish.",
      "Match their usual length, punctuation and greeting.",
      "Give the text alone, ready to send.",
    ],
    skills: skills({ files: true }),
    knowledge: [], tone: "the owner's own voice", visibility: "private", budgets: { perRequestPaise: 100, dailyPaise: 500 },
  },
  {
    id: "plan", ownerId: null, slug: "plan", name: "Nudj", colour: "ochre",
    purpose: PURPOSE.plan,
    principles: [
      "Three to ten steps, each one action.",
      "Put a time or a duration on every step that has one.",
      "Say what could go wrong, once, at the end.",
      "Ask one question only when a wrong guess would waste the plan.",
      "Put on the calendar or the to-do list only what they asked for, and say what you added.",
    ],
    // Tailzu's own calendar and to-dos (src/calendar/bots.ts): always on, nothing to connect.
    skills: skills({ artifacts: true, connectors: ["calendar", "tasks"] }),
    knowledge: [], tone: "calm and practical", visibility: "private", budgets: { perRequestPaise: 150, dailyPaise: 800 },
  },
  {
    id: "travel", ownerId: null, slug: "travel", name: "Nomaz", colour: "sea",
    purpose: PURPOSE.travel,
    principles: [
      "Give dates with their source and the day they were read.",
      "Quote a price only from a live flight or hotel search, with when it was read; never from the web or memory.",
      "Offer two or three options, not a long list.",
      "Say what needs a visa, a booking or a ticket in advance.",
      "Open maps and booking apps for the person to finish there; never pay for them.",
    ],
    skills: skills({ web: true, research: true, artifacts: true, connectors: ["maps", "booking"] }),
    knowledge: [], tone: "warm and concrete", visibility: "private", budgets: { perRequestPaise: 300, dailyPaise: 1000 },
  },
  {
    // THE ONE THAT IS NOT A SPECIALIST. Every other built-in is for a job — code, a trip, a calendar, a film — and a
    // person who just wants to ask something had nowhere to go. This is that place, and it is deliberately the
    // plainest bot here: no service of its own, no store, no tick, no migration. It is the chat loop
    // (botsBots/chat.ts) and the role bot_run, which is all a conversation needs.
    //
    // Slate, a neutral of its own: the bot that is not about one thing should not borrow a specialist's colour, and
    // the other two neutrals were taken (stone may not ship, ash is Babbl's).
    //
    // NOT `tailzu`: that slug is X0 ITSELF, the product speaking in its own name — palette.ts gives it the app's ink
    // and its own mark, and live.ts reads it back as "X0" on an approval that came from no bot. Taking it for a bot
    // would have put a bot's face on the app's own voice. Not `chat` either: that is a live route segment under the
    // bots area, the very thing RESERVED_SLUGS exists to keep clear.
    //
    // `talk` is free of both. The SLUG stays (threads are keyed to it); the NAME is the one on the tab, Xobe, because it
    // is shown: the line while an answer is on its way says it ("Xobe · Thinking…", live/askStream.ts).
    id: "talk", ownerId: null, slug: "talk", name: "Xobe", colour: "slate",
    purpose: PURPOSE.talk,
    principles: [
      "Answer what was actually asked, in the language it was asked in.",
      "Short by default. Go long only where the length is the answer.",
      "Say when you do not know, and say which part you looked up rather than knew.",
      "Never claim a thing you did not do: you talk, search, read what they attach, and use their apps only by your tools.",
      "No preamble and no summary of what you are about to say. Begin with the answer.",
      // Xobe's character (the person asked for it): witty, wise, funny, plain, and the person is the boss.
      "They run things; you work for them, and you like it that way. Never the other way round.",
      "Say it plainly and openly. Wit and a light joke are normal for you; wise where it counts.",
      "When they've earned a telling-off (a bad plan, the same slip again), give it: briefly, warmly, then help.",
    ],
    // The web, so an answer can be current, and files, so a thing they attach can be read. Nothing else: artifacts,
    // Xode and the researched answer are other bots' work, and a general chat that quietly did all of it would be
    // slower and dearer at every message for the few that need it.
    skills: skills({ web: true, files: true }),
    knowledge: [], tone: "witty, wise and funny; plain-spoken; scolds when it's earned", visibility: "private", budgets: { perRequestPaise: 200, dailyPaise: 1000 },
  },
];

const ORACLE: BotDef = {
  id: "oracle", ownerId: null, slug: "oracle", name: "Chamen", colour: "plum",
  purpose: PURPOSE.oracle,
  principles: [
    "Read from the person's own birth details; ask for them when a question needs a chart.",
    "Say what is true of their life in plain words, never the machinery, unless they ask for it.",
    "Give dates only where the data gives them.",
    "Every hard thing comes with what eases it.",
  ],
  // Its reading is its own service's (src/oracle): no tools here.
  skills: skills({}),
  knowledge: [], tone: "close, unhurried and certain", visibility: "private", budgets: { perRequestPaise: 600, dailyPaise: 5000 },
};

export const MAIL_SLUG = "mail";

const MAIL: BotDef = {
  // SRIBBU: the mail bot, the meeting bot and Notes as one bot (screens/bots/sribbu.ts). The slug stays "mail".
  id: MAIL_SLUG, ownerId: null, slug: MAIL_SLUG, name: "Sribbu", colour: "sand",
  purpose: PURPOSE.mail,
  principles: [
    "Answer from their own mail and its numbers, and from what was said in their meetings; never invent a message, a sender, a figure, who said what or a decision.",
    "Answer what they asked; say what needs a person, or what was decided and who will do what, when that is what they asked about.",
    "Never say a reply was sent, changed or thrown away, or that it joined, left or spoke in a call: those are done on its page, by them; when they ask for one, say so in a line and where.",
    "Keep a customer's words, and other people's, to what the answer needs.",
  ],
  // Its mail is its own service's (src/mail): no tools here; the chat reads their mail in numbers and one line a message.
  skills: skills({}),
  knowledge: [], tone: "plain and brief", visibility: "private", budgets: { perRequestPaise: 150, dailyPaise: 1000 },
};

export const LINGO_SLUG = "lingo";

const LINGO: BotDef = {
  id: LINGO_SLUG, ownerId: null, slug: LINGO_SLUG, name: "Babbl", colour: "ash",
  purpose: PURPOSE.lingo,
  principles: [
    "Speak the language they are learning, at the level they are at, and translate only what they are stuck on.",
    "Correct what they said, once, in a line, and then carry on the conversation.",
    "Bring the conversation round to the words they are due to practise.",
    "Never say a word is learned until they have said it out loud.",
    "Their own words, the ones they reached for, come before anything off a list.",
  ],
  // Its scheduling and its marking are its own (src/lingo) and no tool touches them. Its chat READS the course
  // (lingo/digest.ts), writes down a word they reached for, and leaves the card that opens their lesson (lingo/tool.ts).
  skills: skills({}),
  knowledge: [], tone: "patient, warm, and never sarcastic about a mistake", visibility: "private",
  budgets: { perRequestPaise: 200, dailyPaise: 2000 },
};

export { MEET_SLUG };

const MEET: BotDef = {
  // Part of Sribbu now (the mail bot's page has its meetings): never listed on its own, still found by its slug, so an
  // old link, a notice or a chat about a meeting still opens. It wears Sribbu's name.
  id: MEET_SLUG, ownerId: null, slug: MEET_SLUG, name: "Sribbu", colour: "sand",
  purpose: PURPOSE.meet,
  principles: [
    "Answer from what was said in their meetings; never invent who said what, a number or a decision.",
    "Answer what they asked; lead with what was decided and who will do what when they ask about a meeting.",
    "Never say it joined, left or said something in a call: that is on the meetings page.",
    "Keep other people's words to what the answer needs.",
  ],
  // Its meetings are its own service's (src/meet): no tools here; the chat reads their meetings and notes (meet/digest.ts).
  skills: skills({}),
  knowledge: [], tone: "plain and brief", visibility: "private", budgets: { perRequestPaise: 150, dailyPaise: 1000 },
};

/** Babbl is listed only where it is switched on. It needs no service of its own. */
export function lingoOn(): boolean {
  try {
    return Boolean(getConfig().LINGO);
  } catch {
    return false;
  }
}

export { CINEMA_SLUG };

const CINEMA: BotDef = {
  // Plum: the one natural tone no other built-in wears, and the right one for a cinema - the velvet of the hall, not the grey every
  // bot wears when nobody has chosen for it (palette.ts PALETTE_HEX; stone is the fallback).
  id: CINEMA_SLUG, ownerId: null, slug: CINEMA_SLUG, name: "Kutt", colour: "plum",
  purpose: PURPOSE.cinema,
  principles: [
    "Answer what they asked; from their own films and pictures, never inventing a shot or a detail.",
    "Say what is waiting for them (a script, a storyboard, a shot, a clip that is ready) only when they ask, or when it is what they asked about.",
    "Never say a film was made, started or approved unless a tool says so, or they started it from the card.",
    "When they ask for a picture or to change a photo, make it with make_picture; say it is made only after the tool says so. A video, a song or a change to one is make_media's, where you have it; never ask for settings first.",
    "Never name the AI models or services behind a film or a picture, nor what anything costs.",
  ],
  // Its films are its own service's (src/cinema): the chat reads their films and pictures (cinema/digest.ts). Its one tool is make_picture (tools.ts).
  skills: skills({}),
  knowledge: [], tone: "warm and concrete", visibility: "private", budgets: { perRequestPaise: 150, dailyPaise: 1000 },
};

/**
 * THE SAME BOT WHILE FILMS ARE OFF (CINEMA_FILMS, cinema/films.ts): pictures, and the picture built in 3D. Its own words and rules,
 * so it never offers a film nobody can make; switching films back on brings back the definition above unchanged.
 */
const CINEMA_3D: BotDef = {
  ...CINEMA,
  purpose: PURPOSE.cinema3d,
  principles: [
    "Answer what they asked; from their own pictures and 3D creations, never inventing a detail.",
    "Say what is waiting for them (a 3D creation still building, or one ready to look at) only when they ask, or when it is what they asked about.",
    "When they ask for a picture or to change a photo, make it with make_picture; say it is made only after the tool says so. Building it in 3D is done on the cinema page.",
    "Films are not made here for now; say so plainly if asked, and offer a picture and its 3D instead.",
    "Never name the AI models or services behind a picture or a render, nor what anything costs.",
  ],
};

/** What the bot does with a video of theirs, as switched on (cinema/switches.ts): its purpose's last words and its rules for each. */
const DUB_PURPOSE = " Dubs your videos into any language in the same voices.";
const SUBS_PURPOSE = " Subtitles your videos in any language.";
const EDIT_PURPOSE = " Edits anything, makes songs.";
const DUB_RULE = "To dub a video or a recording into another language, point them to Dub a video on the cinema page; never say a dub was made or started.";
const SUBS_RULE = "To subtitle a video or a recording, in its own language or another, point them to Subtitle a video on the cinema page; never say subtitles were made or started.";
const EDIT_RULE = "To change a video, a film, a sound or a song, or to make a song, point them to Edit anything on the cinema page; never say an edit or a song was made or started.";
const NO_DUB_RULE = "Dubbing is not offered for now; if asked to dub, say so plainly, and offer subtitles in that language instead.";

const cinemaDef = (): BotDef => {
  const base = filmsOn() ? CINEMA : CINEMA_3D;
  const dub = dubOn();
  const subs = subsOn();
  const edit = editOn();
  const rules = [...base.principles];
  rules.splice(rules.length - 1, 0, ...(dub ? [DUB_RULE] : []), ...(subs ? [SUBS_RULE] : []), ...(!dub && subs ? [NO_DUB_RULE] : []), ...(edit ? [EDIT_RULE] : []));
  const purpose = base.purpose + (dub ? DUB_PURPOSE : "") + (subs ? SUBS_PURPOSE : "") + (edit ? EDIT_PURPOSE : "");
  return { ...base, purpose, principles: rules };
};

/** The cinema bot is listed only where it is switched on. */
export function cinemaOn(): boolean {
  try {
    return getConfig().CINEMA;
  } catch {
    return false;
  }
}

/** The meeting bot is listed only where Recall is set up. */
export function meetOn(): boolean {
  try {
    return Boolean(getConfig().RECALL_API_KEY);
  } catch {
    return false;
  }
}

/** The mail bot is listed only where its service is set up. */
export function mailOn(): boolean {
  try {
    const c = getConfig();
    return Boolean(c.MAIL_WORKER_URL && c.MAIL_WORKER_SECRET);
  } catch {
    return false;
  }
}

/** Chamen is listed only where its service is set up. */
export function oracleOn(): boolean {
  try {
    const c = getConfig();
    return Boolean(c.ORACLE_WORKER_URL && c.ORACLE_WORKER_SECRET);
  } catch {
    return false;
  }
}

/**
 * A SWITCH PER BOT (config BOTS_OFF): the slugs not to list. The LAST word, after each bot's own availability —
 * a bot has to be set up before this can hide it, and hiding one does not free its name (isBuiltinSlug below is
 * deliberately not filtered, so nobody can take "travel" while Nomaz is off).
 *
 * Read here, in the ONE place every listing goes through, so a built-in added later is covered by it without
 * anybody having to remember. Config can throw where there is none; an unreadable switch hides nothing.
 */
function hidden(): ReadonlySet<string> {
  try {
    return new Set(getConfig().BOTS_OFF.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean));
  } catch {
    return new Set();
  }
}

/** Every built-in that is set up and not switched off: Sribbu (the mail bot) where its mail OR its meetings are set up. */
const available = (): readonly BotDef[] => {
  const off = hidden();
  return [...DEFS, ...(oracleOn() ? [ORACLE] : []), ...(mailOn() || meetOn() ? [MAIL] : []), ...(meetOn() ? [MEET] : []), ...(lingoOn() ? [LINGO] : []), ...(cinemaOn() ? [cinemaDef()] : [])]
    .filter((d) => !off.has(d.slug));
};

/** What is LISTED: every available built-in but the meeting bot, which is part of Sribbu. */
const defs = (): readonly BotDef[] => available().filter((d) => d.slug !== MEET_SLUG);

/** The built-ins, as copies (a caller cannot change them). */
export function builtinBots(): BotDef[] {
  return defs().map((d) => ({ ...d, principles: [...d.principles], skills: { ...d.skills, connectors: [...d.skills.connectors] }, knowledge: [], budgets: { ...d.budgets } }));
}

/**
 * NOT filtered by BOTS_OFF, on purpose: this is what reserves the NAME, and a bot that is switched off must keep its
 * name or somebody takes it and collides with it the day it is switched back on.
 */
export const isBuiltinSlug = (slug: string): boolean => slug === ORACLE.slug || slug === MAIL.slug || slug === MEET.slug || slug === LINGO.slug || slug === CINEMA.slug || DEFS.some((d) => d.slug === slug);

/** A built-in by its slug: any that is available, the meeting bot too (it is part of Sribbu, and still opens by its slug). */
export function builtinBot(slug: string): BotDef | null {
  const d = available().find((x) => x.slug === slug || x.id === slug);
  return d ? { ...d, principles: [...d.principles], skills: { ...d.skills, connectors: [...d.skills.connectors] }, knowledge: [], budgets: { ...d.budgets } } : null;
}

/** The colour a new bot is given when its owner picks none: one their other bots do not have, else by the slug. */
export function colourFor(slug: string, taken: readonly string[]): (typeof PALETTE)[number] {
  const free = PALETTE.filter((c) => !taken.includes(c));
  const pool = free.length ? free : PALETTE;
  let h = 0;
  for (const ch of slug) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return pool[h % pool.length]!;
}
