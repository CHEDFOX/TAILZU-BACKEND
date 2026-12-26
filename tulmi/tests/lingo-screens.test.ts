/**
 * LINGO'S SCREENS (src/experience/bots/screens/bots/lingoPage.ts):
 *
 *   - every tree passes the kit's own check (lint.ts), which is what keeps a screen drawing the same on the phone and
 *     in the window — and it is VOCABULARY 1, so every installed build draws it and a lesson can never be the screen
 *     that answers "Open X0 again"
 *   - the territory is a card per language with a Continue of its own, not a jump back into a lesson
 *   - the picker names every language in ITSELF as well as in English
 *   - leaving one offers BOTH a reason and no reason: "Just clean up" sends an empty one and still removes it
 *   - an exercise never carries the answer to the client, and the client never says whether it was right
 *   - the verdict is said with the app's own marks, because the palette has no green and no red
 */
import { describe, expect, it } from "vitest";
import type { Node } from "../../shared/types/sdui.js";
import { ctxFor, sampleLive } from "../src/experience/bots/fixtures.js";
import { lintTree } from "../src/experience/bots/lint.js";
import { SCREENS } from "../src/experience/bots/ids.js";
import { botRoute } from "../src/experience/bots/ids.js";
import {
  END, LINGO_SCREENS, doneScreen, leaving, picker, saidScreen, setScreen, territory, whyScreen, whyWords,
  type CourseView, type PickerData, type SetData,
} from "../src/experience/bots/screens/bots/lingoPage.js";
import { freshMemory } from "../src/lingo/schedule.js";
import { UNITS } from "../src/lingo/course.js";
import type { Exercise } from "../src/lingo/session.js";
import { EXERCISE_KINDS, type ExerciseKind } from "../src/lingo/types.js";

const live = sampleLive();
/** The page after "What should it be taught in?": it is never opened without that answer. */
const whyCtx = (client: "phone" | "desktop" = "phone") => ctxFor(SCREENS.lingoWhy, client, live, { params: { target: "es", name: "Español", from: "en", fromName: "English" } });
const ctx = (client: "phone" | "desktop" = "phone") => ctxFor(SCREENS.lingo, client, live);
/** A build that draws the living bot and plays the catalog's moments; the plain `ctx` above is one that draws neither. */
const ALIVE = new Set(["BotsKit", "BotsMotion", "BotBuddy", "BotMoments"]);
const livelyCtx = (client: "phone" | "desktop" = "phone") => ctxFor(SCREENS.lingo, client, live, { can: ALIVE });
const buddies = (n: Node[]): Array<Record<string, unknown>> => {
  const out: Array<Record<string, unknown>> = [];
  const walk = (x: unknown): void => {
    if (Array.isArray(x)) return x.forEach(walk);
    if (x && typeof x === "object") {
      const node = x as { type?: string; props?: Record<string, unknown> };
      if (node.type === "BotBuddy") out.push(node.props ?? {});
      Object.values(x as Record<string, unknown>).forEach(walk);
    }
  };
  walk(n);
  return out;
};

const course = (over: Partial<CourseView> = {}): CourseView => ({
  target: "es", from: "en", level: "a1", goalMin: 10, calls: false, voice: null,
  streakDays: 14, lastDay: null, usedMs: 0, updatedMs: 0,
  progress: { items: 41, learned: 3, due: 12, unseen: 4, held: 0.34 },
  mastery: { value: 0.3, learned: 3, spoken: 9, held: 0.34, met: 37 },
  ...over,
});

const ex = (kind: ExerciseKind, over: Partial<Exercise> = {}): Exercise => ({
  kind, item: "café", ref: "0123456789abcdef", prompt: "coffee", accepted: ["café"], options: [], correct: 0, chips: [], spoken: false, sentence: "", ...over,
});

const json = (n: Node[]): string => JSON.stringify(n);
const clean = (n: Node[]): string[] => n.flatMap((x) => lintTree(x));

describe("every tree the kit would draw", () => {
  it("passes the kit's own check, on both clients", () => {
    for (const client of ["phone", "desktop"] as const) {
      const c = ctxFor(SCREENS.lingo, client, live);
      expect(clean(territory(c, { courses: [course()] })), client).toEqual([]);
      expect(clean(territory(c, { courses: [] })), `${client} empty`).toEqual([]);
      expect(clean(territory(livelyCtx(client), { courses: [course()] })), `${client} alive`).toEqual([]);
      expect(clean(picker(c, { from: "en", fromName: "English", suggested: [{ tag: "es", name: "Español", en: "Spanish" }], languages: [{ tag: "ta", name: "தமிழ்", en: "Tamil" }] })), client).toEqual([]);
      expect(clean(leaving(c, "es", "Español")), client).toEqual([]);
      expect(clean(whyScreen(whyCtx(client), "es", "Español")), `${client} why`).toEqual([]);
      expect(clean(whyScreen(c, "es", "Español")), `${client} why, not asked`).toEqual([]);
      const taught = ctxFor(SCREENS.lingoAdd, client, live, { params: { pick: "from", target: "es", name: "Español" } });
      for (const on of [null, { from: "en", fromName: "English" }]) expect(clean(picker(taught, { from: null, fromName: null, suggested: [{ tag: "hi", name: "हिन्दी", en: "Hindi" }], languages: [], course: on })), `${client} taught in`).toEqual([]);
      // EVERY kind, from the list itself and not a copy of it: a kind added without a screen to draw it would
      // otherwise reach a person as a blank page, and the copy would go on passing.
      for (const k of EXERCISE_KINDS) {
        const data: SetData = {
          exercises: [ex(k, { options: ["coffee", "dog", "book"], chips: ["un", "café"], sentence: "Quiero un ——— con leche" })],
          progress: course().progress, mastery: course().mastery,
        };
        expect(clean(setScreen(c, "es", data)), `${client} ${k}`).toEqual([]);
      }
      expect(clean(setScreen(c, "es", { exercises: [], progress: course().progress, mastery: course().mastery })), `${client} nothing due`).toEqual([]);
    }
  });

  it("declares no vocabulary-2 block, so every installed build draws it", () => {
    for (const s of LINGO_SCREENS) {
      const built = s.build(ctx(), undefined);
      expect(built.needs ?? [], s.id).toEqual([]);
    }
  });

  it("is seven screens, and Babbl's tile in the bots list opens the first of them", () => {
    expect(LINGO_SCREENS.map((s) => s.id)).toEqual([SCREENS.lingo, SCREENS.lingoAdd, SCREENS.lingoSet, SCREENS.lingoWhy, SCREENS.lingoDone, SCREENS.lingoSaid, SCREENS.lingoLeave]);
    expect(botRoute("lingo")).toMatchObject({ kind: "navigate", screenId: SCREENS.lingo });
    // A bot with no page of its own still goes to the shared one.
    expect(botRoute("gym-bot")).toMatchObject({ kind: "navigate", screenId: SCREENS.bot, params: { slug: "gym-bot" } });
  });
});

describe("Babbl in the bots list", () => {
  it("appears on Home once the platform lists it, beside the five that always show", async () => {
    const { liveFrom } = await import("../src/experience/bots/live.js");
    const { SAMPLE_BOTS } = await import("../src/experience/bots/fixtures.js");
    const withLingo = [...SAMPLE_BOTS, { slug: "lingo", name: "Babbl", colour: "ash", purpose: "Teaches you a language by talking with you.", builtin: true }];
    const model = liveFrom({ bots: withLingo, jobs: [], tasks: [], minutesSaved: 0, budgetPaise: 0, now: Date.UTC(2026, 9, 28), tzOffsetMinutes: 330 });
    const lingo = model.bots.find((b) => b.slug === "lingo");
    expect(lingo, "Babbl is in the Home list").toBeTruthy();
    expect(lingo!.name).toBe("Babbl");
    // Its own colour, not the fallback grey every unknown bot wears.
    const { PALETTE_HEX } = await import("../src/experience/bots/palette.js");
    expect(lingo!.color).toBe(PALETTE_HEX.ash);
    expect(lingo!.color).not.toBe(PALETTE_HEX.stone);
  });

  it("is simply absent when the platform does not list it, and nothing else moves", async () => {
    const { liveFrom } = await import("../src/experience/bots/live.js");
    const { SAMPLE_BOTS } = await import("../src/experience/bots/fixtures.js");
    const model = liveFrom({ bots: SAMPLE_BOTS, jobs: [], tasks: [], minutesSaved: 0, budgetPaise: 0, now: Date.UTC(2026, 9, 28), tzOffsetMinutes: 330 });
    expect(model.bots.find((b) => b.slug === "lingo")).toBeUndefined();
    // The four that are always there are still the first four, in order.
    expect(model.bots.slice(0, 5).map((b) => b.slug)).toEqual(["code", "keybot", "plan", "travel", "talk"]);
  });
});

describe("the territory", () => {
  it("gives each language its own Continue, rather than dropping them into a lesson", () => {
    const s = json(territory(ctx(), { courses: [course(), course({ target: "ja", streakDays: 2, progress: { items: 8, learned: 0, due: 0, unseen: 8, held: 0.06 } })] }));
    expect(s).toContain("Continue");
    expect(s).toContain("Add a language");
    expect(s).toContain("12 due");
  });

  it("says nothing is due instead of a zero", () => {
    const s = json(territory(ctx(), { courses: [course({ progress: { items: 8, learned: 0, due: 0, unseen: 0, held: 0.5 } })] }));
    expect(s).toContain("nothing due");
  });

  it("asks which language when there is none, instead of showing an empty list", () => {
    const s = json(territory(ctx(), { courses: [] }));
    expect(s).toContain("Which language");
    expect(s).toContain("Add a language");
  });

  it("offers a way out of each language", () => {
    expect(json(territory(ctx(), { courses: [course()] }))).toContain(SCREENS.lingoLeave);
  });

  it("puts Babbl itself at the top, alive, instead of a heading", () => {
    const n = territory(livelyCtx(), { courses: [course()] });
    const [bot, ...rest] = buddies(n);
    expect(rest).toEqual([]);
    expect(bot?.life).toBe("page.lingo");
    // The first thing on the page is the bot, not a title: the back bar already says Babbl.
    expect((n[0] as { type?: string }).type).toBe("BotBuddy");
    expect(json(n)).not.toContain("Your languages");
  });

  it("mutters while a word is due anywhere and hums once nothing is", () => {
    const quiet = course({ progress: { items: 8, learned: 0, due: 0, unseen: 0, held: 0.5 } });
    expect(buddies(territory(livelyCtx(), { courses: [course()] }))[0]?.moment).toBe("l.mutter");
    expect(buddies(territory(livelyCtx(), { courses: [quiet] }))[0]?.moment).toBe("l.hum");
    // One language with nothing due does not quieten it while another still has words waiting.
    expect(buddies(territory(livelyCtx(), { courses: [quiet, course()] }))[0]?.moment).toBe("l.mutter");
    expect(buddies(territory(livelyCtx(), { courses: [course()] }))[0]?.momentMode).toBe("loop");
  });

  it("gives a build that cannot draw him the words instead, so the page is never headless", () => {
    const n = territory(ctx(), { courses: [course()] });
    expect(buddies(n)).toEqual([]);
    expect(json(n)).toContain("Your languages");
  });
});

describe("the new rungs draw with nodes every build already has", () => {
  it("draws a reply as a list of things you could say, and never says which is right", () => {
    const data: SetData = {
      exercises: [ex("reply", { prompt: "a coffee please", options: ["un café por favor", "la cuenta por favor", "buenos días"] })],
      progress: course().progress, mastery: course().mastery,
    };
    const s = json(setScreen(ctx(), "es", data));
    expect(s).toContain("What would you say?");
    expect(s).toContain("un café por favor");
    // The tree never holds the answer: which option was right comes back with the mark, from the server.
    expect(s).not.toMatch(/"correct"\s*:/);
    expect(s).toContain('"mark.correct"');
  });

  it("lights the right option and greys the rest once the pick is marked, before Next", () => {
    const data: SetData = {
      exercises: [ex("choose", { prompt: "café", options: ["coffee", "dog", "book"] })],
      progress: course().progress, mastery: course().mastery,
    };
    const s = json(setScreen(ctx(), "es", data));
    // Each option has a strong row shown when it is the right one and a grey row otherwise, and the one picked says so.
    for (const i of [0, 1, 2]) {
      expect(s).toContain(`{"eq":["mark.correct",${i}]}`);
      expect(s).toContain(`{"neq":["mark.correct",${i}]}`);
      expect(s).toContain(`{"eq":["picked",${i}]}`);
    }
    expect(s).toContain("your pick");
    // The taps are only there until the mark is.
    expect(s).toContain('"visibleIf":{"falsy":"mark"}');
  });

  it("asks for the whole thing out loud for speak, and for something of their own for talk", () => {
    const one = (k: ExerciseKind) => json(setScreen(ctx(), "es", {
      exercises: [ex(k, { prompt: "coffee", spoken: true })], progress: course().progress, mastery: course().mastery,
    }));
    expect(one("say")).toContain("Say it out loud");
    expect(one("speak")).toContain("Say the whole thing out loud");
    expect(one("talk")).toContain("Say something that uses it");
    // A build that cannot listen types it rather than being shown a button that does nothing, and none of them puts the answer on the screen.
    for (const k of ["say", "speak", "talk"] as ExerciseKind[]) {
      expect(one(k), k).toContain("lingo-say");
      expect(one(k), k).not.toContain("voiceLive");
      expect(one(k), k).not.toContain("café");
    }
  });

  /**
   * "HOLD TO SPEAK" WAS A TAP. A button fires when it is let go, which is when somebody holding it stops talking, so it listened to
   * silence; it drew nothing while it listened, named no language, and had nothing to do when the microphone was off. Now it is a
   * tap that says it is listening, hears the language being learned, and says why when it cannot.
   */
  it("listens on a tap, in the language being learned, and says so while it does", () => {
    const say = (can: string[]) => json(setScreen(ctxFor(SCREENS.lingoSet, "phone", live, { can: new Set(can) }), "es", {
      exercises: [ex("say", { prompt: "coffee", spoken: true })], progress: course().progress, mastery: course().mastery,
    }));
    const liveOne = say(["VoiceLive", "LiveWords", "DoubleTap"]);
    expect(liveOne).not.toContain("Hold to speak");
    expect(liveOne).toContain("Tap and speak");
    expect(liveOne).toContain('"kind":"voiceLive"');
    expect(liveOne).toContain('"language":"es"');
    expect(liveOne).toContain("Listening… say it now");
    expect(liveOne).toContain('"onBlocked"');
    expect(liveOne).toContain('"onError"');
    // The microphone is checked first, and asked for only when it is not allowed yet, through the phone's own card (never `primed`).
    expect(liveOne).toContain('"kind":"checkPermission"');
    expect(liveOne).toContain('"kind":"requestPermission"');
    expect(liveOne).not.toContain('"primed"');
    expect(liveOne).not.toContain("café");

    // A phone that can only record: tap to start, Done to stop, and still in Spanish.
    const rec = say(["VoiceRecord"]);
    expect(rec).toContain('"kind":"recordVoice"');
    expect(rec).toContain('"language":"es"');
    expect(rec).toContain("Done");
    expect(rec).not.toContain('"kind":"voiceLive"');
  });
});

describe("what the language is for", () => {
  it("asks once, as the language is added, and never makes them answer", () => {
    const n = whyScreen(whyCtx(), "es", "Español");
    const s = json(n);
    expect(s).toContain("What's Español for?");
    // Seven reasons, none of them a country or a region, and the same seven for every language.
    for (const w of ["Someone I love", "A trip", "Living there", "Work", "My family speaks it", "Studying it", "Just because"]) {
      expect(s, w).toContain(w);
    }
    // Their own words matter more than the code, so there is a real box for them, not a picture of one.
    const fields: Array<{ bind?: { value?: string } }> = [];
    const walk = (x: unknown): void => {
      if (Array.isArray(x)) return x.forEach(walk);
      if (x && typeof x === "object") {
        if ((x as { type?: string }).type === "TextField") fields.push(x as { bind?: { value?: string } });
        Object.values(x as Record<string, unknown>).forEach(walk);
      }
    };
    walk(n);
    expect(fields.length).toBe(1);
    expect(fields[0]?.bind?.value).toBe("note");
    // Skip is one tap and still starts the course.
    expect(s).toContain("Skip");
    expect(s).toContain("/v1/lingo/course");
  });

  it("picking a language always asks what to teach it in next, instead of going straight into a set with nothing in it", () => {
    const s = json(picker(ctx(), { from: "en", fromName: "English", suggested: [{ tag: "es", name: "Español", en: "Spanish" }], languages: [] }));
    expect(s).toContain('"pick":"from"');
    expect(s).toContain('"target":"es"');
    expect(s).not.toContain(SCREENS.lingoWhy);
    expect(s).not.toContain(SCREENS.lingoSet);
  });
});

describe("which language it is taught in", () => {
  it("never starts one without it: a page opened without the answer asks, and starts nothing", () => {
    // Every meaning in every exercise is written in this language. Deciding it for somebody because nobody asked is
    // the one assumption this app does not make.
    const n = whyScreen(ctxFor(SCREENS.lingoWhy, "phone", live, { params: { target: "es", name: "Español" } }), "es", "Español");
    const s = json(n);
    expect(s).toContain("taught in?");
    expect(s).not.toContain("/v1/lingo/course");
    expect(s).toContain(SCREENS.lingoAdd);
    expect(s).toContain('"pick":"from"');
  });

  it("sends the one they picked, and shows it by name", () => {
    const ctxWith = ctxFor(SCREENS.lingoWhy, "phone", live, { params: { target: "es", name: "Español", from: "hi", fromName: "हिन्दी" } });
    const s = json(whyScreen(ctxWith, "es", "Español"));
    expect(s).toContain("हिन्दी");
    expect(s).toContain('"from":"hi"');
  });

  it("asks the picker the other way round, and picking goes back with the answer", () => {
    const asking = ctxFor(SCREENS.lingoAdd, "phone", live, { params: { pick: "from", target: "es", name: "Español" } });
    const s = json(picker(asking, { from: null, fromName: null, suggested: [], languages: [{ tag: "hi", name: "हिन्दी", en: "Hindi" }] }));
    expect(s).toContain("What should Español be taught in?");
    // It must not start a course: it carries the answer back to the question that does.
    expect(s).toContain(SCREENS.lingoWhy);
    expect(s).toContain('"from":"hi"');
    expect(s).toContain('"target":"es"');
    // Looking for it by name keeps the question: it used to turn into looking for a language to LEARN.
    expect(s).toContain('"params":{"pick":"from","target":"es","name":"Español","q":"$state.q"}');
  });

  it("one they are already on: go on in what it is taught in, or change it there and then", () => {
    const asking = ctxFor(SCREENS.lingoAdd, "phone", live, { params: { pick: "from", target: "es", name: "Español" } });
    const s = json(picker(asking, { from: null, fromName: null, suggested: [], languages: [{ tag: "hi", name: "हिन्दी", en: "Hindi" }], course: { from: "en", fromName: "English" } }));
    expect(s).toContain("Continue in English");
    expect(s).toContain("/v1/lingo/course");
    expect(s).toContain('"from":"hi"');
    expect(s).not.toContain(SCREENS.lingoWhy);
    const card = json(territory(ctx(), { courses: [course({ fromName: "English" })] }));
    expect(card).toContain("Continue in English");
    expect(card).toContain("Change from English");
  });
});

describe("a course with nothing in it", () => {
  const bare = { items: 0, learned: 0, due: 0, unseen: 0, held: 0 };

  it("does not tell somebody they are up to date on a language they cannot speak", () => {
    const s = json(setScreen(ctx(), "es", { exercises: [], progress: bare, mastery: course().mastery }));
    expect(s).not.toContain("Nothing due");
    expect(s).toContain("Nothing to learn yet");
    // The way out is the one thing that always works, whatever the shared bank has in it.
    expect(s).toContain(SCREENS.chat);
  });

  it("still says nothing is due when they have met things and are holding them", () => {
    const held = { items: 20, learned: 3, due: 0, unseen: 0, held: 0.9 };
    const s = json(setScreen(ctx(), "es", { exercises: [], progress: held, mastery: course().mastery }));
    expect(s).toContain("Nothing due");
    expect(s).not.toContain("Nothing to learn yet");
  });

  /**
   * THE CARD STILL OPENS THE LESSON. Opening one is what makes the first unit for the pair, so a card that sent an
   * empty course anywhere else was the reason a new language never got any lessons: the only screen that builds the
   * first unit was the only screen the card would not open.
   */
  it("sends them to the lesson, which is what makes their first one", () => {
    const s = json(territory(ctx(), { courses: [course({ progress: bare, fromName: "English" })] }));
    expect(s).toContain("Start in English");
    expect(s).toContain(SCREENS.lingoSet);
    expect(s).toContain("no words yet");
    // "0% of what you've met" is a measurement of nothing, drawn as though it were a fact about them.
    expect(s).not.toContain("you'd still have now");
    expect(s).not.toContain("Practise anyway");
    expect(s).not.toContain("nothing due");
  });

  /**
   * A THIRD EMPTY, and the only one that ends by itself: the unit for this pair is being written this moment. Told
   * "nothing due" they would think they were finished; told "nothing to learn yet" they would go and talk to it for
   * no reason. Both were wrong for the ten seconds that matter most, which are somebody's first ten.
   */
  const waiting: SetData = { exercises: [], progress: bare, mastery: course().mastery, building: true };

  it("says the first lesson is being got ready, rather than that there is nothing", () => {
    const s = json(setScreen(livelyCtx(), "es", waiting));
    expect(s).toContain("Getting your first lesson ready");
    expect(s).not.toContain("Nothing to learn yet");
    expect(s).not.toContain("Nothing due");
  });

  /**
   * NOTHING TO PRESS AND NOTHING TO READ. A button that only means "ask again" makes somebody who is already
   * waiting do the waiting's work, and our model call is ours to carry, not theirs to read about.
   */
  it("gives them nothing to press and no explanation to read", () => {
    const s = json(setScreen(livelyCtx(), "es", waiting));
    expect(s).not.toContain("Check again");
    expect(s).not.toContain('"refresh"');
    expect(s, "no talk of pairs of languages, or of how long a model takes").not.toContain("pair of languages");
    expect(s).not.toContain("Talk to Babbl");
  });

  /** Babbl mutters over it — its own idling, and exactly what is happening — until the unit lands. */
  it("has Babbl working over it on a loop, not a still pose", () => {
    const bot = buddies(setScreen(livelyCtx(), "es", waiting))[0];
    expect(bot, "the waiting screen is the bot, not an empty state").toBeTruthy();
    expect(bot).toMatchObject({ state: "working" });
    expect(JSON.stringify(bot)).toContain("l.mutter");
    expect(JSON.stringify(bot)).toContain("loop");
  });

  /** A build that cannot draw him still says what is happening rather than drawing nothing. */
  it("still says it on a build with no living bot", () => {
    const s = json(setScreen(ctx(), "es", waiting));
    expect(s).toContain("Getting your first lesson ready");
    expect(s).not.toContain("Check again");
  });

  /**
   * AND IT ENDS BY ITSELF. The screen with no button on it only works because it is listening: the server says when
   * the unit has settled (src/live/topics.ts) and the open screen reloads into the first exercise. A set in progress
   * must NOT listen — a live event mid-exercise would pull the question out from under somebody — so the topic is
   * named while it waits and at no other time.
   */
  const setDef = LINGO_SCREENS.find((sc) => sc.id === SCREENS.lingoSet)!;
  const built = (data: SetData) => setDef.build(ctxFor(SCREENS.lingoSet, "phone", live, { params: { target: "es" } }), data);

  it("listens for the unit to land, so it needs nothing pressed", () => {
    expect(built(waiting).liveTopics).toContain("lingo:es");
  });

  it("stops listening the moment there is a set to do", () => {
    const going: SetData = { exercises: [ex("choose", { options: ["coffee", "dog"], correct: 0 })], progress: course().progress, mastery: course().mastery };
    expect(built(going).liveTopics ?? []).not.toContain("lingo:es");
    expect(built({ ...waiting, building: false }).liveTopics ?? []).not.toContain("lingo:es");
  });
});

/**
 * A SET IS WALKED, AND IT ENDS. It used to be one exercise and a refresh: the counter read "1 of 12" for ever, no
 * set ever ended, and everything that hangs off the end of one — the gesture, the shape of the next set, finishing
 * a unit — was server-side work nothing ever asked for.
 */
describe("a set, from the first exercise to the last", () => {
  const three = [ex("choose", { options: ["coffee", "dog"], correct: 0 }), ex("write"), ex("say")];
  const set = (): SetData => ({ exercises: three, progress: course().progress, mastery: course().mastery });

  it("holds the whole set and draws the one they are on", () => {
    const s = json(setScreen(ctx(), "es", set()));
    // Each exercise is in the tree behind its own place in the set, so moving on is not a trip to the server.
    // THE PATH IS BARE. Both clients prefix it themselves, so "$state.i" is looked up as "$state.$state.i",
    // comes back undefined, and every step hides: the screen drew nothing at all. lint.ts says so now.
    for (const i of [0, 1, 2]) expect(s, `step ${i}`).toContain(`"eq":["i",${i}]`);
    expect(s, "and never the prefixed form").not.toContain('"eq":["$state.');
    expect(s).toContain("1 of 3");
    expect(s).toContain("3 of 3");
    expect(s).toContain('"incrementState","path":"i"');
  });

  it("asks the server once, at the end, and sends nothing but which course", () => {
    const s = json(setScreen(ctx(), "es", set()));
    expect(s).toContain("Finish");
    expect(s).toContain('"path":"/v1/lingo/set"');
    // The app reports no answers at all: every verdict is the server's own, written as it was marked.
    expect(s).not.toContain('"answers"');
    expect(s).not.toContain('"verdict"');
  });

  it("celebrates only when the server says to, and goes where the server points", () => {
    const s = json(setScreen(ctx(), "es", set()));
    expect(s).toContain('"truthy":"done.gesture.cheer"');
    expect(s).toContain('"confetti"');
    // A finished unit goes to the celebration; anything else goes straight into the next set, shaped by this one.
    expect(s).toContain('"truthy":"done.finished"');
    expect(s).toContain(SCREENS.lingoDone);
    expect(s).toContain('"shape":"$state.done.next"');
  });

  /**
   * THE END OF A SET IS THE REWARD, and the only one: no points, no gems, no score. So the words have to be worth
   * something, and what makes them worth something is naming what happened — "gracias is yours now" is true and
   * new, where "Nice set" would have been said whatever they did.
   */
  describe("what it says at the end", () => {
    const ending = json(setScreen(ctx(), "es", set()));

    it("names the word that became theirs, before anything else", () => {
      expect(ending).toContain("is yours now");
      expect(ending).toContain('"bind":{"content":"done.result.learned.0"}');
    });

    it("falls back to what was said out loud, then to the band's own line", () => {
      expect(ending).toContain("said out loud. That is the part that stays.");
      expect(ending).toContain('"gte":["done.result.spoken",2]');
      for (const p of ["flying", "solid", "shaky", "struggling"]) expect(ending, p).toContain(`"done.performance","${p}"`);
      expect(ending, "a bad set is told what the next one does, not how it went").toContain("Next set is the ones you missed, and nothing new.");
    });

    /**
     * NEVER ABOUT THE PERSON. Person praise is the one kind the evidence is clear about — it is what leaves
     * somebody helpless at the first failure — and the next bad set breaks the promise it makes.
     */
    it("praises the set, the word and the work — never the person", () => {
      const praise = [...Object.values(END).map((w) => `${w.head} ${w.body}`), "is yours now", "said out loud"].join(" ").toLowerCase();
      for (const them of ["natural", "clever", "smart", "genius", "talented", "you are good", "so good at"]) {
        expect(praise, them).not.toContain(them);
      }
    });

    it("hides the exercises once the set is over, and offers the next one", () => {
      expect(ending).toContain('"falsy":"done"');
      expect(ending).toContain("Keep going");
      expect(ending).toContain("Stop for now");
    });
  });

  it("every step passes the kit's own check", () => {
    for (const client of ["phone", "desktop"] as const) {
      expect(clean(setScreen(ctx(client), "es", set())), client).toEqual([]);
    }
  });
});

describe("finishing a unit", () => {
  const d = { unit: "food", goal: "You can order food and drink.", mark: "celebrate", at: 6, of: 24,
    canDo: ["You can greet someone.", "You can say who you are.", "You can order food and drink."] };

  /**
   * THE NEXT UNIT IS BEING WRITTEN WHILE THIS IS ON SCREEN. So Continue is not drawn yet and the moment LOOPS: the
   * seconds a model takes are spent being congratulated, instead of at the start of the next session in front of a
   * screen with nothing on it. Stop for now stays, because waiting must never be a room with no door.
   */
  it("holds Continue back while the next unit is written, and keeps him going", () => {
    const waiting = json(doneScreen(livelyCtx(), d, "es", { ready: false }));
    expect(waiting).not.toContain("Keep going");
    expect(waiting).toContain("Stop for now");
    expect(waiting).toContain('"loop"');
    const ready = json(doneScreen(livelyCtx(), d, "es", { ready: true }));
    expect(ready).toContain("Keep going");
    expect(ready).toContain(SCREENS.lingoSet);
  });

  it("listens for the next unit only while it is being written", () => {
    const def = LINGO_SCREENS.find((sc) => sc.id === SCREENS.lingoDone)!;
    const built = (data: { ready: boolean }) => def.build(ctxFor(SCREENS.lingoDone, "phone", live, { params: { target: "es", done: d } }), data);
    expect(built({ ready: false }).liveTopics).toContain("lingo:es");
    expect(built({ ready: true }).liveTopics ?? []).not.toContain("lingo:es");
  });

  it("says what they can DO, not what they scored", () => {
    const s = json(doneScreen(livelyCtx(), d, "es"));
    expect(s).toContain("You can order food and drink.");
    expect(s).toContain("Unit 6 of 24");
    // Everything they could already do, so the list getting longer is the reward.
    expect(s).toContain("You can greet someone.");
    expect(s).not.toMatch(/\bXP\b|points|score/i);
  });

  it("plays THIS unit's gesture, so the first and the fourteenth do not feel the same", () => {
    const buddy = buddies(doneScreen(livelyCtx(), d, "es"))[0];
    expect(buddy?.moment).toBe("celebrate");
    const other = buddies(doneScreen(livelyCtx(), { ...d, mark: "l.earcup" }, "es"))[0];
    expect(other?.moment).toBe("l.earcup");
  });

  it("borrows no other bot's props", () => {
    // juggle is Xode's binary digits and w.wave is the Wanderer's poncho: either would put another bot's things
    // in Babbl's hands, which is the one rule the look of these bots has.
    for (const u of UNITS) expect(["juggle", "w.wave"], u.key).not.toContain(u.mark);
  });

  it("carries on into the next set rather than dropping them at the front", () => {
    const s = json(doneScreen(livelyCtx(), d, "es"));
    expect(s).toContain("Keep going");
    expect(s).toContain(SCREENS.lingoSet);
    expect(s).toContain('"target":"es"');
  });

  it("holds up for the very first unit, where there is nothing earlier", () => {
    const first = { ...d, unit: "hello", at: 1, canDo: ["You can greet someone."] };
    const s = json(doneScreen(livelyCtx(), first, "es"));
    expect(s).toContain("Unit 1 of 24");
    expect(s).not.toContain("And already");
  });
});

describe("asking from anywhere, without losing your place", () => {
  const built = (id: string, params: Record<string, string>) => {
    const screen = LINGO_SCREENS.find((x) => x.id === id)!;
    return JSON.stringify(screen.build(ctxFor(id, "phone", live, { params }), undefined as never));
  };

  it("puts the ask box on every screen where there is a language to ask about", () => {
    // The moment somebody wants a word is the moment they are using the language — including mid-set.
    for (const [id, params] of [
      [SCREENS.lingo, {}],
      [SCREENS.lingoSet, { target: "es" }],
      [SCREENS.lingoSaid, { target: "es", say: "x", means: "y" }],
    ] as Array<[string, Record<string, string>]>) {
      expect(built(id, params), id).toContain("How do you say");
      expect(built(id, params), id).toContain("/v1/lingo/ask");
    }
  });

  it("does not offer it before the course exists, where it could only fail", () => {
    // Setting a language up, or choosing one: there is nothing yet to ask a question against, and an ask box that
    // answers "that course has not been started" is worse than no ask box.
    for (const [id, params] of [
      [SCREENS.lingoWhy, { target: "es", name: "Español" }],
      [SCREENS.lingoAdd, {}],
    ] as Array<[string, Record<string, string>]>) {
      expect(built(id, params), id).not.toContain("/v1/lingo/ask");
    }
  });

  it("sends them back to the set they asked from, not to the front", () => {
    const s = built(SCREENS.lingoSet, { target: "es" });
    expect(s).toContain(SCREENS.lingoSaid);
    expect(s).toContain(`"back":"${SCREENS.lingoSet}"`);
  });

  it("leads with the thing to say, and says it is already theirs", () => {
    const n = saidScreen(ctx(), { say: "estoy lleno", means: "I'm full", note: "After a meal.", target: "es", back: SCREENS.lingoSet });
    const s = json(n);
    expect(s).toContain("estoy lleno");
    expect(s).toContain("I'm full");
    expect(s).toContain("After a meal.");
    // They should not be left wondering whether to write it down themselves.
    expect(s).toContain("Added to your words");
    // Continue goes back to the set, carrying which language, so a word looked up mid-lesson costs nothing.
    expect(s).toContain(SCREENS.lingoSet);
    expect(s).toContain('"target":"es"');
  });

  it("leaves the note out rather than filling it", () => {
    const s = json(saidScreen(ctx(), { say: "hola", means: "hello", note: "", target: "es", back: SCREENS.lingo }));
    expect(s).toContain("hola");
    expect(s).not.toContain("Notice");
  });
});

describe("the picker", () => {
  it("has a search box that can actually be typed in, not a picture of one", () => {
    const n = picker(ctx(), { from: "en", fromName: "English", suggested: [], languages: [{ tag: "ta", name: "\u0ba4\u0bae\u0bbf\u0bb4\u0bcd", en: "Tamil" }] });
    const fields: Array<Record<string, unknown>> = [];
    const walk = (x: unknown): void => {
      if (Array.isArray(x)) return x.forEach(walk);
      if (x && typeof x === "object") {
        const node = x as { type?: string };
        if (node.type === "TextField") fields.push(x as Record<string, unknown>);
        Object.values(x as Record<string, unknown>).forEach(walk);
      }
    };
    walk(n);
    expect(fields.length, "one field to type the search into").toBe(1);
    expect((fields[0] as { bind?: { value?: string } }).bind?.value).toBe("q");
    // A binding drawn as words is the bug this is here for: it ships the string "$state.q" in the box.
    expect(json(n)).not.toContain('"content":"$state.q"');
    // Enter asks the server again, because the list of languages is the server's and never ships in the app.
    expect(json(n)).toContain(SCREENS.lingoAdd);
  });

  it("names a language in itself as well as in English", () => {
    const data: PickerData = {
      from: "en", fromName: "English",
      suggested: [{ tag: "es", name: "Español", en: "Spanish" }],
      languages: [{ tag: "ta", name: "தமிழ்", en: "Tamil" }, { tag: "zh", name: "中文", en: "Mandarin Chinese" }],
    };
    const s = json(picker(ctx(), data));
    for (const w of ["Español", "Spanish", "தமிழ்", "Tamil", "中文", "Mandarin Chinese"]) expect(s, w).toContain(w);
  });

  it("does not say what it will be taught in, because that is asked next, every time", () => {
    const s = json(picker(ctx(), { from: "en", fromName: "English", suggested: [], languages: [] }));
    expect(s).not.toContain("Taught in");
  });

  it("says so plainly when a search finds nothing", () => {
    expect(json(picker(ctx(), { from: null, fromName: null, suggested: [], languages: [] }))).toContain("Nothing by that name");
  });
});

describe("leaving a language", () => {
  it("offers a reason AND a way out without one", () => {
    const s = json(leaving(ctx(), "es", "Español"));
    expect(s).toContain("Just clean up");
    expect(s).toContain("Stop learning");
    expect(s).toContain("Optional");
  });

  it("sends an empty reason for Just clean up, and what they wrote for the other", () => {
    const s = json(leaving(ctx(), "es", "Español"));
    expect(s).toContain('"reason":""');
    expect(s).toContain('"reason":"$state.why"');
  });

  it("keeps a way back that removes nothing", () => {
    expect(json(leaving(ctx(), "es", "Español"))).toContain("Keep learning");
  });
});

describe("an exercise gives nothing away", () => {
  it("never sends the answer to the client for a typed or spoken one", () => {
    for (const k of ["write", "listen", "say", "talk"] as ExerciseKind[]) {
      const s = json(setScreen(ctx(), "es", { exercises: [ex(k)], progress: course().progress, mastery: course().mastery }));
      // "café" is the answer. The prompt is its meaning, and the item is named by its opaque ref, so the word must
      // not be in the tree at all. `listen` is the exception: it has to reach the phone to be spoken aloud.
      if (k !== "listen") expect(s, k).not.toContain("café");
      if (k !== "listen") expect(s, k).toContain("0123456789abcdef");
    }
  });

  it("sends what the person DID and never whether it was right", () => {
    const s = json(setScreen(ctx(), "es", { exercises: [ex("choose", { options: ["coffee", "dog"], correct: 0 })], progress: course().progress, mastery: course().mastery }));
    expect(s).toContain('"picked"');
    expect(s).not.toContain('"verdict"');
    expect(s).not.toContain('"correct":0');
  });

  it("says a verdict with the app's own marks, since the palette has no green and no red", () => {
    const s = json(setScreen(ctx(), "es", { exercises: [ex("write")], progress: course().progress, mastery: course().mastery }));
    // statusMark draws an SVG labelled with the mark's own words. `close` is "waiting", not "failed".
    for (const w of ["done", "waiting", "needs you"]) expect(s, w).toContain(w);
    expect(s).not.toMatch(/green|red|#0f0|#f00/i);
  });

  it("words every reason the grader can give, so no English leaves the grader", () => {
    for (const why of ["accent", "spelling", "order", "word", "silence"]) {
      expect(whyWords(why), why).toBeTruthy();
      expect(whyWords(why), why).not.toBe(why);
    }
    expect(whyWords("accent")).toContain("accent");
  });
});

describe("listen is heard and picked, never typed", () => {
  it("offers the options with their meanings and no field to type in", () => {
    const s = json(setScreen(ctx(), "es", { exercises: [ex("listen", { prompt: "café", options: ["perro", "café", "libro"], meanings: ["dog", "coffee", "book"], correct: 1 })], progress: course().progress, mastery: course().mastery }));
    expect(s).toContain("Pick what you hear");
    expect(s).not.toContain("lingo-heard");
    for (const w of ["perro", "libro", "dog", "coffee", "book"]) expect(s, w).toContain(w);
    expect(s).toContain('"picked"');
    expect(s).toContain("mark.correct");
  });
});

// ===================================================================== hearing it, and Babbl under the lesson

/** A build with Babbl under its lessons: the living bots, the moments, his stage, the fade, and playing on cue. */
const STAGED = new Set([...ALIVE, "BotStage", "Vanish", "BotStagePlay"]);
const stagedCtx = (client: "phone" | "desktop" = "phone") => ctxFor(SCREENS.lingoSet, client, live, { can: STAGED, params: { target: "es" } });
const setOf = (...exercises: Exercise[]): SetData => ({ exercises, progress: course().progress, mastery: course().mastery });
const nodesOf = (n: unknown, type: string): Array<Record<string, any>> => {
  const out: Array<Record<string, any>> = [];
  const walk = (x: unknown): void => {
    if (Array.isArray(x)) return x.forEach(walk);
    if (x && typeof x === "object") {
      if ((x as { type?: string }).type === type) out.push(x as Record<string, any>);
      Object.values(x as Record<string, unknown>).forEach(walk);
    }
  };
  walk(n);
  return out;
};
const speaks = (n: unknown): Array<Record<string, any>> => {
  const out: Array<Record<string, any>> = [];
  const walk = (x: unknown): void => {
    if (Array.isArray(x)) return x.forEach(walk);
    if (x && typeof x === "object") {
      // The speak ACTION (it has words); an answer's body says kind "speak" too, for the exercise.
      if ((x as { kind?: string }).kind === "speak" && typeof (x as { text?: unknown }).text === "string") out.push(x as Record<string, any>);
      Object.values(x as Record<string, unknown>).forEach(walk);
    }
  };
  walk(n);
  return out;
};

describe("Play: hear what is being taught", () => {
  it("the listening lesson says Play, not Play it again: they have not heard it yet", () => {
    const s = setScreen(ctx(), "es", setOf(ex("listen", { prompt: "café", options: ["perro", "café"], meanings: ["dog", "coffee"], correct: 1 })));
    expect(json(s)).not.toContain("Play it again");
    expect(nodesOf(s, "Stack").some((n) => n.props?.accessibilityLabel === "Play")).toBe(true);
    // Said in the language being learned, so a Spanish word gets a Spanish voice.
    expect(speaks(s)[0]).toMatchObject({ kind: "speak", text: "café", language: "es" });
  });

  it("every other lesson has one too, where hearing it gives nothing away", () => {
    // The word on the screen: said before it is answered.
    const choose = setScreen(ctx(), "es", setOf(ex("choose", { prompt: "café", options: ["coffee", "dog"] })));
    expect(speaks(choose).map((a) => a.text)).toContain("café");
    // A gap's sentence: with a pause where the gap is; once answered, the whole sentence (mark.say, the server's).
    const blank = setScreen(ctx(), "es", setOf(ex("blank", { prompt: "I want a coffee", sentence: "Quiero un ——— con leche", options: ["café", "perro"] })));
    expect(speaks(blank).map((a) => a.text)).toEqual(expect.arrayContaining(["Quiero un … con leche", "$state.mark.say"]));
    // Producing it from its meaning: only once it is answered, or Play would BE the answer.
    for (const k of ["write", "say", "speak", "talk", "reply", "chips"] as const) {
      const s = setScreen(ctx(), "es", setOf(ex(k, { options: ["café", "perro"], chips: ["un", "café"] })));
      const said = speaks(s);
      expect(said.length, k).toBeGreaterThan(0);
      for (const a of said) expect(a.text, k).toBe("$state.mark.say");
      expect(json(s), `${k} never carries its answer`).not.toContain('"text":"café"');
    }
  });

  it("the window gets Play only once it can say words at all", () => {
    const listen = setOf(ex("choose", { prompt: "café", options: ["coffee", "dog"] }));
    expect(speaks(setScreen(ctxFor(SCREENS.lingoSet, "desktop", live), "es", listen))).toEqual([]);
    expect(speaks(setScreen(stagedCtx("desktop"), "es", listen)).length).toBeGreaterThan(0);
  });
});

describe("Babbl under the lesson", () => {
  const def = LINGO_SCREENS.find((sc) => sc.id === SCREENS.lingoSet)!;
  const three = setOf(ex("choose", { prompt: "café", options: ["coffee", "dog"] }), ex("write"), ex("say"));
  const stage = (c = stagedCtx()) => nodesOf(def.build(c, three).root, "BotStage")[0];

  it("stands a short gap under the lesson, not down in the foot, on a stage of his own", () => {
    const built = def.build(stagedCtx(), three);
    const st = stage();
    expect(st, "a stage of his own").toBeTruthy();
    expect(st!.props).toMatchObject({ kind: "custom", label: "Babbl" });
    expect(st!.props.height).toBeGreaterThan(st!.props.size + 30);
    // In the body, straight after the lesson's room; the foot is the ask box alone.
    const body = setScreen(stagedCtx(), "es", three);
    expect(body.length).toBe(2);
    expect(nodesOf(body[0], "BotStage"), "not inside the lesson's room").toEqual([]);
    expect(nodesOf(body[1], "BotStage").length).toBe(1);
    // The room holds the tallest lesson, so the next one coming in, taller or shorter, does not move him.
    expect((body[0] as { style?: { minHeight?: number } }).style?.minHeight).toBeGreaterThanOrEqual(400);
    expect(nodesOf(built.root, "BotStage").length, "and only once on the page").toBe(1);
    // He roams with his own idlings, and no other bot's props.
    expect(st!.props.roam.moments).toEqual(expect.arrayContaining(["l.hum", "l.mutter"]));
    for (const m of st!.props.roam.moments) expect(["juggle", "w.wave"]).not.toContain(m);
    expect(lintTree(built.root!)).toEqual([]);
  });

  it("cheers a right answer, and plays the grader's own moment for why one was wrong", () => {
    const cues = stage()!.props.playWhen as Array<{ when: unknown; moment: string }>;
    const forWhy = (why: string) => cues.find((c) => JSON.stringify(c.when).includes(`"mark.mark.why","${why}"`))?.moment;
    expect(cues.find((c) => JSON.stringify(c.when) === '{"eq":["mark.mark.verdict","right"]}')?.moment).toBe("react.cheer");
    expect(forWhy("accent")).toBe("l.accent");
    expect(forWhy("spelling")).toBe("l.swap");
    expect(forWhy("order")).toBe("l.shuffle");
    expect(forWhy("word")).toBe("l.mouthit");
    expect(forWhy("silence")).toBe("l.earcup");
    // A wrong answer with no reason still gets one, and never a buzz.
    expect(cues.some((c) => JSON.stringify(c.when).includes('"falsy":"mark.mark.why"') && c.moment === "l.mouthit")).toBe(true);
  });

  it("does the set's gesture himself at its end, scaled to how it went", () => {
    const cues = stage()!.props.playWhen as Array<{ when: unknown; moment: string }>;
    expect(cues.find((c) => JSON.stringify(c.when).includes('"done.gesture.moment","celebrate"'))?.moment).toBe("celebrate");
    expect(cues.some((c) => JSON.stringify(c.when).includes("done.gesture.cheer") && c.moment === "react.cheer")).toBe(true);
  });

  it("stays while the lessons change over: each fades out and the next rises in", () => {
    const s = setScreen(stagedCtx(), "es", three);
    const fades = nodesOf(s, "Vanish");
    expect(fades.length).toBe(3);
    fades.forEach((v, i) => {
      // A plain fade, keyed to this lesson in this set, gone only while it is the one being left.
      expect(v.props).toMatchObject({ specks: 0, goneWhen: { eq: ["leaving", i] } });
      expect(v.children[0].type).toBe("Rise");
      // A column with the lesson's spacing on both clients (the window draws a Rise as a plain box unless it says flex).
      expect(v.children[0].style).toMatchObject({ display: "flex", flexDirection: "column", gap: 14 });
    });
    expect(new Set(fades.map((v) => v.props.key)).size).toBe(3);
    // Next: fade, a beat, then the next one.
    const next = JSON.stringify(nodesOf(s, "Stack").find((n) => JSON.stringify(n.on ?? {}).includes('"incrementState"'))!.on);
    expect(next.indexOf('"path":"leaving","value":0')).toBeGreaterThan(-1);
    expect(next.indexOf('"kind":"delay"')).toBeGreaterThan(next.indexOf('"path":"leaving"'));
    expect(next.indexOf('"incrementState"')).toBeGreaterThan(next.indexOf('"kind":"delay"'));
    // The bot is not inside any of it: he is under the lessons' room, so nothing that changes over moves him.
    for (const v of fades) expect(nodesOf(v, "BotStage")).toEqual([]);
    expect(clean(s)).toEqual([]);
  });

  it("a build without his stage gets the lesson exactly as before: nobody under it, and Next at once", () => {
    const built = def.build(ctxFor(SCREENS.lingoSet, "phone", live, { can: ALIVE, params: { target: "es" } }), three);
    expect(nodesOf(built.root, "BotStage")).toEqual([]);
    expect(nodesOf(built.root, "Vanish")).toEqual([]);
    expect(JSON.stringify(built.root)).not.toContain('"kind":"delay"');
  });

  it("is not under the waiting screen, which has its own Babbl muttering over it", () => {
    const built = def.build(stagedCtx(), { exercises: [], building: true, progress: course().progress, mastery: course().mastery });
    expect(nodesOf(built.root, "BotStage")).toEqual([]);
  });
});

describe("finishing a unit, with Babbl from the lessons", () => {
  const d = { unit: "food", goal: "You can order food and drink.", mark: "l.earcup", at: 6, of: 24, canDo: ["You can order food and drink."] };
  const def = LINGO_SCREENS.find((sc) => sc.id === SCREENS.lingoDone)!;
  const built = (ready: boolean) => def.build(ctxFor(SCREENS.lingoDone, "phone", live, { can: STAGED, params: { target: "es", done: d } }), { ready });

  it("is the same bot, in the same place, and the only one: he does this unit's gesture", () => {
    const s = built(true);
    // Under the same room as under the lessons, so he is where he was.
    const body = doneScreen(ctxFor(SCREENS.lingoDone, "phone", live, { can: STAGED }), d, "es", { ready: true });
    const lessonBody = setScreen(stagedCtx(), "es", setOf(ex("choose")));
    expect(body.length).toBe(2);
    expect((body[0] as { style?: unknown }).style).toEqual((lessonBody[0] as { style?: unknown }).style);
    expect(nodesOf(s.root, "BotBuddy"), "no second bot at the top").toEqual([]);
    const st = nodesOf(s.root, "BotStage");
    expect(st.length).toBe(1);
    const lesson = nodesOf(LINGO_SCREENS.find((sc) => sc.id === SCREENS.lingoSet)!.build(stagedCtx(), setOf(ex("choose"))).root, "BotStage")[0]!;
    expect(st[0]!.props.life).toBe(lesson.props.life);
    expect(st[0]!.props.size).toBe(lesson.props.size);
    expect(st[0]!.props.playWhen).toEqual(expect.arrayContaining([{ when: { truthy: "gesture" }, moment: "l.earcup" }]));
    expect(s.state).toMatchObject({ gesture: true });
  });

  it("does it again now and then while the next unit is written", () => {
    const st = nodesOf(built(false).root, "BotStage")[0]!;
    expect(st.props.roam.moments).toContain("l.earcup");
  });
});
