/**
 * THE ORACLE'S PAGE (src/experience/bots/screens/bots/oraclePage.ts, oracleCards.ts): its bot page and its chat are one page; what it needs is asked
 * as one card after another over it (when, where, and name and gender only when the app lacks them), each kept as it is answered; one of its two
 * characters on the page, never two: big on his own stage before the first question, up in the head once there are turns; Change opens the
 * cards again; a build without the living card gets the same steps in a plain card.
 */
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => { process.env.NODE_ENV = "test"; process.env.OPENROUTER_API_KEY = "k"; process.env.GROQ_API_KEY = "k"; process.env.DEV_SKIP_AUTH = "true"; });

type Node = import("../../shared/types/sdui.js").Node;
type ActionSpec = import("../../shared/types/sdui.js").ActionSpec;
const { buildBotsScreen } = await import("../src/experience/bots/index.js");
const { fakeDeps, FIXED_NOW, IST, SAMPLE_BOTS } = await import("../src/experience/bots/fixtures.js");
const { walk } = await import("../src/experience/bots/lint.js");
const { needsYou } = await import("../src/experience/bots/screens/bots/oracleCards.js");

const DRAWS = ["BotsKit", "BotsMotion", "BotBuddy", "BotMoments"];
const ORACLE = {
  slug: "oracle", name: "Chamen", colour: "plum", builtin: true, publicCard: false, tone: "", principles: [],
  purpose: "Reads your birth chart and the world's divination traditions to answer what you ask about your life, love, work and timing.",
  skills: { web: false, files: false, artifacts: false, code: false, research: false, connectors: [] },
};
const KNOWN = { due: false, name: "Aanya Sharma", source: "saved", via: "google", gender: "female", botName: "" };
const UNKNOWN = { due: false, name: "Aanya Sharma", source: "provider", via: "google", gender: null, botName: "" };
const WHOLE = { sky: { place: "Mumbai, Maharashtra, India" }, line: "13 July 1994, 9:30 am, Mumbai", when: { date: "13 July 1994", time: "9:30 am", line: "13 July 1994, 9:30 am" } };
const turn = (id: string, role: "me" | "bot", text: string) => ({ id, role, text, at: FIXED_NOW - 60_000, opens: [], approvals: [], paise: 0 });

async function oraclePage(o: { blocks?: string[]; client?: "phone" | "desktop"; sky?: unknown; about?: unknown; today?: unknown; turns?: ReturnType<typeof turn>[]; can?: string[]; now?: number; screen?: string; edit?: boolean; suggestions?: unknown[] } = {}) {
  const calls: Array<{ method: string; path: string }> = [];
  const deps = fakeDeps({
    bots: [...SAMPLE_BOTS, { slug: "oracle", name: "Chamen", colour: "plum", purpose: ORACLE.purpose, builtin: true }], calls,
    ...(o.now ? { now: o.now } : {}),
    api: {
      "GET /v1/bots/oracle": { bot: ORACLE }, "GET /v1/bots/oracle/memory": { facts: [], summary: "", turns: 0 }, "GET /v1/bots/oracle/connectors": { connectors: [] },
      "GET /v1/botsapp/bots/chat/oracle?limit=30": { turns: o.turns ?? [] },
      "GET /v1/oracle/sky": o.sky ?? { sky: null, line: null, when: null },
      "GET /v1/bots/first-run/about": o.about ?? KNOWN,
      ...(o.today !== undefined ? { "GET /v1/oracle/today": { today: o.today } } : {}),
      ...(o.suggestions ? { "GET /v1/oracle/suggestions": { items: o.suggestions } } : {}),
    },
  });
  const s = await buildBotsScreen({
    screenId: o.screen ?? "bots.bot", client: o.client ?? "phone", ...(o.blocks ? { blocks: new Set(o.blocks) } : {}), params: { slug: "oracle", ...(o.edit ? { edit: "1" } : {}) }, tzOffsetMinutes: IST,
    user: { id: "u1", name: "Aanya" }, can: new Set(o.can ?? DRAWS), desk: { pages: false, notes: false },
  }, deps);
  const root = s.root as Node;
  const nodes = walk(root);
  const card = nodes.find((n) => n.type === "BotCard");
  const actions = (n: Node): ActionSpec[] => walk(n).flatMap((x) => Object.values(x.on ?? {}) as ActionSpec[]);
  const flat = (a: unknown): ActionSpec[] => {
    if (!a || typeof a !== "object") return [];
    const x = a as ActionSpec & { actions?: unknown[]; then?: unknown; else?: unknown; onSuccess?: unknown };
    return [x, ...(x.actions ?? []).flatMap(flat), ...flat(x.then), ...flat(x.else), ...flat(x.onSuccess)];
  };
  return {
    screen: s, calls, nodes, card, state: (s as unknown as { state?: Record<string, unknown> }).state ?? {}, needs: (s as unknown as { needs?: string[] }).needs ?? [],
    texts: nodes.filter((n) => n.type === "Text").map((n) => String(n.props?.content)),
    // The page's own characters: not the one at his corner while an ask is out (askMoment.ts workLane, life "prepare.<slug>", hidden till then).
    buddies: nodes.filter((n) => n.type === "BotBuddy" && !String((n.props as { life?: unknown })?.life ?? "").startsWith("prepare.")).map((n) => n.props as Record<string, unknown>),
    every: (n: Node = root) => actions(n).flatMap(flat),
  };
}

describe("there is a way off the screen", () => {
  it("draws the Back itself, so a build already out there has one without waiting for a release", async () => {
    const q = await oraclePage({});
    const back = walk(q.card!).find((n) => (n.props as { accessibilityLabel?: string })?.accessibilityLabel === "Back");
    expect(back).toBeDefined();
    expect(back!.on?.onPress).toEqual({ kind: "navigateBack" });
    // and it is always there, not behind a step's own condition
    expect(back!.visibleIf).toBeUndefined();
  });

  it("the card carries a way back, because a card over the page is a modal with no back and no swipe of its own", async () => {
    const q = await oraclePage({});
    expect(q.card).toBeDefined();
    expect(q.card!.on?.onDismiss).toEqual({ kind: "navigateBack" });
  });

  it("asks for all three: the date, the time and the place, each named when it is the one missing", async () => {
    const q = await oraclePage({});
    const acts = JSON.stringify(q.every());
    // the time is no longer optional: nothing is sent until both are there, and each missing one says which
    expect(acts).toContain("Pick the day, the month, the year and the time you were born.");
    expect(acts).toContain("Type the town or city you were born in.");
    // and the words no longer invite them to leave the time out
    expect(q.texts.join(" ")).not.toMatch(/leave it empty|if you know it/i);
  });

  it("shows a clear only once there is something to clear, so an x is never mistaken for the way out", async () => {
    const q = await oraclePage({});
    const clears = q.nodes.filter((n) => String((n.props as { accessibilityLabel?: string })?.accessibilityLabel ?? "").startsWith("Clear "));
    expect(clears.length).toBeGreaterThan(0);
    for (const c of clears) expect(c.visibleIf, String((c.props as { accessibilityLabel?: string }).accessibilityLabel)).toBeDefined();
  });

  it("leaving is leaving Chamen, not putting the cards off: nothing marks them closed", async () => {
    const q = await oraclePage({});
    expect(JSON.stringify(q.card!.on?.onDismiss)).not.toContain("oc_closed");
  });
});

describe("Chamen's cards", () => {
  it("ask when, then where, then name and gender (only when the app lacks them), over the page with the day's character", async () => {
    const p = await oraclePage({ about: UNKNOWN });
    expect(p.card?.props).toMatchObject({ overlay: true, kind: "custom", avatar: expect.stringMatching(/^(wanderer|seer)$/), doneWhen: { all: [{ truthy: "oc_when" }, { truthy: "oc_place" }, { truthy: "oc_you" }] } });
    const steps = walk(p.card!).filter((n) => n.type === "Text").map((n) => String(n.props?.content));
    expect(steps).toEqual(expect.arrayContaining(["When were you born?", "Where were you born?", "And you?", "Ask away."]));
    expect(p.state).toMatchObject({ oc_when: false, oc_place: false, oc_you: false, oc_date: "", oc_name: "Aanya Sharma", oc_gender: "" });
    expect(String(p.state.oc_s)).toMatch(/^[0-9a-f-]{36}$/);
    expect(p.calls.some((c) => c.method === "GET" && c.path === "/v1/oracle/sky")).toBe(true);

    const all = p.every(p.card!);
    // Picked on the wheels, nothing typed: the parts as picked.
    expect(all).toContainEqual(expect.objectContaining({ kind: "callEndpoint", method: "PUT", path: "/v1/oracle/sky",
      body: { day: "$state.oc_dd", month: "$state.oc_mm", year: "$state.oc_yy", hour: "$state.oc_hh", minute: "$state.oc_mi", ampm: "$state.oc_ap" } }));
    const wheels = walk(p.card!).filter((n) => n.type === "Scroll");
    expect(wheels.length).toBe(5);
    expect(walk(p.card!).some((n) => n.type === "TextField" && /Date, like|Time, like/.test(String(n.props?.placeholder)))).toBe(false);
    expect(all).toContainEqual(expect.objectContaining({ kind: "callEndpoint", method: "GET", path: "/v1/oracle/places?q=$state.oc_q&s=$state.oc_s", assignTo: "oc_found" }));
    expect(all).toContainEqual(expect.objectContaining({ kind: "callEndpoint", method: "PUT", path: "/v1/oracle/sky", body: { placeId: "$state.oc_found.places.0.id", place: "$state.oc_found.places.0.label", session: "$state.oc_s" } }));
    expect(all).toContainEqual(expect.objectContaining({ kind: "callEndpoint", method: "PUT", path: "/v1/profile", body: { full_name: "$state.oc_name", gender: "$state.oc_gender" } }));
    // Five rows for what the search found, each shown while its answer has one.
    const rows = walk(p.card!).filter((n) => (n.visibleIf as { truthy?: string } | undefined)?.truthy?.startsWith("oc_found.places."));
    expect(rows.map((n) => (n.visibleIf as { truthy: string }).truthy)).toEqual([0, 1, 2, 3, 4].map((i) => `oc_found.places.${i}`));
    expect(walk(rows[0]!).some((n) => (n.bind as { content?: string } | undefined)?.content === "oc_found.places.0.label")).toBe(true);
  });

  it("pass what is already kept; on the first chart the gender is asked with the profile's already picked, and saved for Chamen only", async () => {
    const parts = { day: "13", month: "July", year: "1994", hour: "9", minute: "30", ampm: "am" };
    const p = await oraclePage({ sky: { sky: null, line: null, when: { date: "13 July 1994", time: "9:30 am", line: "13 July 1994, 9:30 am" }, parts }, about: KNOWN });
    expect(p.state).toMatchObject({ oc_when: true, oc_place: false, oc_you: false, oc_gender: "female", oc_dd: "13", oc_mm: "July", oc_yy: "1994", oc_hh: "9", oc_mi: "30", oc_ap: "am" });
    expect(walk(p.card!).some((n) => n.props?.content === "And you?")).toBe(true);
    // No name field (the app has it), and the switch is Chamen's: the profile is not written.
    expect(walk(p.card!).some((n) => n.props?.placeholder === "Your name")).toBe(false);
    const all = p.every(p.card!);
    expect(all).toContainEqual(expect.objectContaining({ kind: "callEndpoint", method: "PUT", path: "/v1/oracle/people/me", body: { gender: "$state.oc_gender" } }));
    expect(all.some((a) => a.path === "/v1/profile")).toBe(false);
  });

  it("a date with no time is not an answered when: the engine would only get a noon nobody gave", async () => {
    const p = await oraclePage({ sky: { sky: null, line: null, when: { date: "13 July 1994", time: "", line: "13 July 1994, time not known" } }, about: KNOWN });
    expect(p.state).toMatchObject({ oc_when: false, oc_date: "13 July 1994", oc_time: "" });
    // the date they gave is still in the field: they are asked for the time, not for both again
    expect(walk(p.card!).some((n) => n.props?.content === "When were you born?")).toBe(true);
  });

  it("a sky saved before the time was asked for: the time is asked for, and the place they gave is kept", async () => {
    const p = await oraclePage({
      sky: { sky: null, line: null, place: "Mumbai, Maharashtra, India", when: { date: "13 July 1994", time: "", line: "13 July 1994, time not known" } },
      about: KNOWN,
    });
    expect(p.state).toMatchObject({ oc_when: false, oc_place: true, oc_you: false });
    // the place step is there but shut: it shows only while the place is still owed, and theirs is kept
    const where = walk(p.card!).find((n) => walk(n).some((x) => x.props?.content === "Where were you born?") && JSON.stringify(n.visibleIf ?? "").includes("oc_place"));
    // it waits for the when to be answered AND for the place to still be owed, and theirs is kept, so it never opens
    expect(where?.visibleIf).toEqual({ all: [{ truthy: "oc_when" }, { falsy: "oc_place" }] });
  });

  it("are not there once everything is kept: no birth line, the stage's circle and +; the cards can still open filled in (edit)", async () => {
    const p = await oraclePage({ sky: WHOLE, about: KNOWN });
    expect(p.card).toBeUndefined();
    expect(p.texts).not.toContain("13 July 1994, 9:30 am, Mumbai");
    expect(p.texts).toContain("Reading for you");
    expect(p.nodes.some((n) => String(n.props?.accessibilityLabel ?? "").startsWith("Reading for "))).toBe(true);
    expect(p.nodes.some((n) => n.props?.accessibilityLabel === "Add someone to read for")).toBe(true);

    const again = await oraclePage({ sky: WHOLE, about: KNOWN, edit: true, screen: "bots.chat" });
    expect(again.card).toBeDefined();
    expect(again.state).toMatchObject({ oc_when: false, oc_place: false, oc_date: "13 July 1994", oc_time: "9:30 am" });
    expect(again.card!.on?.onComplete).toMatchObject({ kind: "sequence" });
    expect(again.every(again.card!)).toContainEqual({ kind: "navigate", screenId: "bots.chat", params: { slug: "oracle" }, replace: true });
  });

  it("come as a plain card for a build without the living one, and go back to the page as the last step is kept", async () => {
    const p = await oraclePage({ can: ["BotsKit"], about: UNKNOWN });
    expect(p.card).toBeUndefined();
    expect(p.texts).toEqual(expect.arrayContaining(["When were you born?", "Where were you born?", "And you?"]));
    expect(p.every()).toContainEqual(expect.objectContaining({ kind: "condition", then: { kind: "navigate", screenId: "bots.chat", params: { slug: "oracle" }, replace: true } }));
  });

  it("cannot be put off: there is no Not now, and only Change's cards (a sky already kept) can be left as they were", async () => {
    const first = await oraclePage({ about: UNKNOWN });
    expect(walk(first.card!).some((n) => n.props?.content === "Not now")).toBe(false);
    expect(walk(first.card!).some((n) => n.props?.content === "Cancel")).toBe(false);
    const change = await oraclePage({ sky: WHOLE, about: KNOWN, edit: true, screen: "bots.chat" });
    expect(walk(change.card!).some((n) => n.props?.content === "Cancel")).toBe(true);
  });

  it("ask for name and gender only when they are owed", () => {
    expect(needsYou(KNOWN as never)).toBe(false);
    expect(needsYou(UNKNOWN as never)).toBe(true);
    expect(needsYou({ ...KNOWN, source: "email" } as never)).toBe(true);                    // a guess from the email is not their name
    expect(needsYou({ ...KNOWN, via: "apple", name: "", source: null } as never)).toBe(false); // Apple's sign-in: the name is never asked again
    expect(needsYou(undefined)).toBe(false);                                                  // unread: nothing is asked twice
  });
});

describe("Chamen's page", () => {
  it("shows the day's character big on his own stage before the first question, with a way back to the cards", async () => {
    const p = await oraclePage({ about: KNOWN });
    expect(p.texts).toContain("Ask Chamen anything");
    expect(p.buddies).toHaveLength(1);                                   // one character: on the stage, none in the head
    expect(p.buddies[0]).toMatchObject({ kind: "custom", life: "page.oracle", avatar: expect.stringMatching(/^(wanderer|seer)$/) });
    expect(Number(p.buddies[0]!.size)).toBeGreaterThan(60);
    expect(p.texts).toContain("Add your birth details");
  });

  it("has nothing to ask with until the sky is kept, and the ask bar once it is", async () => {
    const bar = (p: Awaited<ReturnType<typeof oraclePage>>) => p.nodes.some((n) => n.type === "TextField" && n.props?.placeholder === "Ask Chamen…  / a system");
    expect(bar(await oraclePage({ about: KNOWN }))).toBe(false);
    expect(bar(await oraclePage({ sky: { sky: null, line: null, when: { date: "13 July 1994", time: "", line: "13 July 1994, time not known" } }, about: KNOWN }))).toBe(false);
    expect(bar(await oraclePage({ sky: WHOLE, about: KNOWN }))).toBe(true);
  });

  it("is a tap away from Ask's answer when Chamen answered", async () => {
    const deps = fakeDeps({ bots: [...SAMPLE_BOTS, { slug: "oracle", name: "Chamen", colour: "plum", purpose: ORACLE.purpose, builtin: true }] });
    const s = await buildBotsScreen({
      screenId: "bots.ask", client: "phone", params: { message: "meri shaadi kab hogi", answer: "To read this, I need to know when and where you were born.", bot: "oracle" },
      tzOffsetMinutes: IST, user: { id: "u1", name: "Aanya" }, can: new Set(DRAWS), desk: { pages: false, notes: false },
    }, deps);
    const nodes = walk(s.root as Node);
    const open = nodes.find((n) => n.props?.label === "Open Chamen" || n.props?.content === "Open Chamen");
    expect(open).toBeDefined();
    expect(JSON.stringify(nodes.map((n) => n.on ?? {}))).toContain('"screenId":"bots.chat","params":{"slug":"oracle"}');
  });

  it("is the Wanderer on one day and the Seer on the next", async () => {
    const a = (await oraclePage()).buddies[0]!.avatar;
    const b = (await oraclePage({ now: FIXED_NOW + 86_400_000 })).buddies[0]!.avatar;
    expect(new Set([a, b])).toEqual(new Set(["wanderer", "seer"]));
  });

  it("once the sky is kept: first questions under the stage", async () => {
    const p = await oraclePage({ sky: WHOLE });
    expect(p.texts).toContain("Tell me something I don't want to hear");
    // one open question and one yes-or-no question, changing with the day; the shells one day, a tarot card the next
    expect(p.texts.filter((t) => t === "Throw the shells for me" || t === "Pull a tarot card for me")).toHaveLength(1);
    const next = await oraclePage({ sky: WHOLE, now: FIXED_NOW + 86_400_000 });
    expect(next.texts.filter((t) => t.endsWith("?")).join()).not.toBe(p.texts.filter((t) => t.endsWith("?")).join());
    expect(p.texts).not.toContain("Add your birth details");
    expect(p.buddies).toHaveLength(1);
  });

  it("once there are turns, the character is up in the head, small, and the stage is gone", async () => {
    const p = await oraclePage({ sky: WHOLE, screen: "bots.chat", turns: [turn("t1", "me", "Will I find the right person?"), turn("t2", "bot", "Yes, though not in the season you're standing in.")] });
    expect(p.texts).not.toContain("Ask Chamen anything");
    expect(p.buddies).toHaveLength(1);
    expect(Number(p.buddies[0]!.size)).toBeLessThan(60);
    expect(p.texts.some((t) => t.includes("not in the season"))).toBe(true);
  });

  it("a build that cannot draw him gets the plain empty state, and no character anywhere", async () => {
    const p = await oraclePage({ can: ["BotsKit"], sky: WHOLE });
    expect(p.buddies).toHaveLength(0);
    expect(p.texts).toContain("Ask Chamen anything");
  });
});

describe("today, on Chamen's page", () => {
  const TODAY = {
    date: "2026-10-28", line: "A soft day for asking. Say the thing before lunch.", written: true,
    dead: { start: "13:51", end: "15:14", startHour: 13.85, endHour: 15.23, why: "Not a time to begin anything new." }, sun: { rise: "06:31", set: "18:05" },
    receipt: ["The Moon today is in Rohini (ruled by Moon); yours is in Hasta", "Running period: Jupiter-Saturn-Mercury"],
  };

  it("the day's line, the hour to leave alone in their own clock words, and what it was read from behind a tap", async () => {
    const p = await oraclePage({ sky: WHOLE, today: TODAY });
    expect(p.calls.some((c) => c.path === "/v1/oracle/today")).toBe(true);
    expect(p.texts).toContain(TODAY.line);
    expect(p.texts).toContain("Leave 1:51–3:14 pm alone");
    expect(p.nodes.some((n) => n.type === "SVG" && (n.props as { accessibilityLabel?: string }).accessibilityLabel?.includes("hour to leave alone"))).toBe(true);
    // The technical words only behind "How do you know?", closed until tapped, and no round trip to open it.
    const why = p.nodes.find((n) => (n.props as { accessibilityLabel?: string })?.accessibilityLabel?.startsWith("How do you know?"))!;
    expect(why.on?.onPress).toEqual({ kind: "toggleState", path: "oracleTodayKnow" });
    const behind = p.nodes.find((n) => (n.visibleIf as { truthy?: string } | undefined)?.truthy === "oracleTodayKnow")!;
    expect(walk(behind).some((n) => n.props?.content === TODAY.receipt[0])).toBe(true);
    expect(p.state.oracleTodayKnow).toBe(false);
  });

  it("once there is a conversation, it folds to one line so the chat comes first; a tap opens the rest", async () => {
    const p = await oraclePage({ sky: WHOLE, today: TODAY, turns: [turn("t1", "me", "Will I get the Pune job?"), turn("t2", "bot", "Yes, after the 20th.")] });
    expect(p.texts).toContain("Leave 1:51–3:14 pm alone");
    const head = p.nodes.find((n) => (n.props as { accessibilityLabel?: string })?.accessibilityLabel === "Today. Open the day's line")!;
    expect(head.on?.onPress).toEqual({ kind: "toggleState", path: "oracleTodayOpen" });
    const rest = p.nodes.find((n) => (n.visibleIf as { truthy?: string } | undefined)?.truthy === "oracleTodayOpen" && walk(n).some((x) => x.props?.content === TODAY.line));
    expect(rest).toBeDefined();
    expect(p.state.oracleTodayOpen).toBe(false);
  });

  it("nothing in its place while the chart isn't whole, or when the worker had no answer", async () => {
    expect((await oraclePage({ today: TODAY })).texts).not.toContain(TODAY.line);
    const none = await oraclePage({ sky: WHOLE, today: null });
    expect(none.texts.some((t) => t.startsWith("Leave "))).toBe(false);
  });

  it("without the hour (the engine had none), the line alone", async () => {
    const p = await oraclePage({ sky: WHOLE, today: { ...TODAY, dead: null, receipt: [] } });
    expect(p.texts).toContain(TODAY.line);
    expect(p.texts.some((t) => t.startsWith("Leave ") || t === "How do you know?")).toBe(false);
  });
});

describe("the hours, said", () => {
  it("in the 12-hour words the rest of Chamen uses", async () => {
    const { hourRange } = await import("../src/experience/bots/screens/bots/oraclePage.js");
    expect(hourRange("13:51", "15:14")).toBe("1:51–3:14 pm");
    expect(hourRange("07:30", "09:00")).toBe("7:30–9:00 am");
    expect(hourRange("11:20", "12:45")).toBe("11:20 am–12:45 pm");
    expect(hourRange("00:05", "01:30")).toBe("12:05–1:30 am");
  });
});

describe("the row: the stage and the cards beside it", () => {
  const TODAY = { date: "d", line: "A plain day. Finish one thing.", written: true, dead: { start: "13:51", end: "15:14", startHour: 13.85, endHour: 15.23, why: "w" }, sun: { rise: null, set: null }, receipt: [] };
  const rowOf = (p: Awaited<ReturnType<typeof oraclePage>>) => p.nodes.find((n) => n.type === "Scroll" && (n.props as { horizontal?: boolean })?.horizontal === true);

  it("a phone that scrolls sideways: one row, each card narrower than the screen so the next shows at the edge", async () => {
    const p = await oraclePage({ sky: WHOLE, today: TODAY, can: [...DRAWS, "ScrollX"] });
    const r = rowOf(p)!;
    expect(r).toBeDefined();
    expect(walk(r).some((n) => n.type === "BotBuddy")).toBe(true);
    expect(walk(r).some((n) => n.props?.content === TODAY.line)).toBe(true);
    expect(walk(r).filter((n) => n.style?.width === 300)).toHaveLength(2);
    // no nudge without the motion block: a plain vocabulary-1 screen, byte for byte as before
    expect(walk(r).some((n) => n.motion)).toBe(false);
    expect(p.needs).toEqual([]);
  });

  it("with the motion block: the row leans to show the next card and springs back, two springs that start and end at rest", async () => {
    const p = await oraclePage({ sky: WHOLE, today: TODAY, can: [...DRAWS, "ScrollX"], blocks: ["motion"] });
    const springs = walk(rowOf(p)!).filter((n) => n.motion).map((n) => (n.motion as { enter: { translateX: { spring: number; from: number; k: number; damp: number } } }).enter.translateX);
    expect(springs).toHaveLength(2);
    expect(springs.every((s) => s.from === 0)).toBe(true);
    expect(springs[0]!.spring + springs[1]!.spring).toBe(0);
    // the outer (left) one is the faster, so the sum leans left first
    expect(springs[0]!.spring).toBeLessThan(0);
    expect(springs[0]!.k).toBeGreaterThan(springs[1]!.k);
    expect(p.needs).toContain("motion");
    // and it passes the publish gate (a screen that fails it is never served: the phone would get a waiting screen instead)
    const { lintScreen } = await import("../src/experience/sdui2/lint.js");
    expect(lintScreen(p.screen as never).errors).toEqual([]);
  });

  it("the window: side by side, nothing to scroll; an older phone: one under the other; alone, the stage as it was", async () => {
    const desk = await oraclePage({ sky: WHOLE, today: TODAY, client: "desktop", blocks: ["motion"] });
    expect(rowOf(desk)).toBeUndefined();
    expect(desk.texts).toContain(TODAY.line);
    expect(desk.needs).toEqual([]);
    const old = await oraclePage({ sky: WHOLE, today: TODAY });
    expect(rowOf(old)).toBeUndefined();
    expect(old.texts).toContain(TODAY.line);
    expect(rowOf(await oraclePage({ sky: WHOLE, can: [...DRAWS, "ScrollX"], blocks: ["motion"] }))).toBeUndefined();
  });
});

describe("the nudge's springs", () => {
  it("lean about 44 pt in a fifth of a second, pass rest by under 3 pt, and settle within a second and a half", async () => {
    const { NUDGE } = await import("../src/experience/bots/screens/bots/oraclePage.js");
    // The device's spring (mass 1, damping 2·damp·√k), stepped the same way.
    const run = (to: number, s: { k: number; damp: number }) => {
      let x = 0, v = 0; const out: number[] = [], dt = 1 / 400, c = 2 * s.damp * Math.sqrt(s.k);
      for (let i = 0; i < 800; i++) { v += (-s.k * (x - to) - c * v) * dt; x += v * dt; out.push(x); }
      return out;
    };
    const a = run(-NUDGE.A, NUDGE.fast), b = run(NUDGE.A, NUDGE.slow);
    const sum = a.map((x, i) => x + b[i]!);
    const lo = Math.min(...sum), at = sum.indexOf(lo) / 400;
    expect(lo).toBeLessThan(-35);
    expect(lo).toBeGreaterThan(-60);
    expect(at).toBeLessThan(0.35);
    expect(Math.max(...sum.slice(sum.indexOf(lo)))).toBeLessThan(3);
    expect(Math.abs(sum[600]!)).toBeLessThan(1);
  });
});


describe("the bar's \"/\": one system, by name", () => {
  it("lists the systems where the build draws the \"/\" field, and sends what was typed", async () => {
    const p = await oraclePage({ sky: WHOLE, can: [...DRAWS, "MentionField", "MentionCommands"] });
    const f = p.nodes.find((n) => n.type === "MentionField")!;
    expect(f).toBeDefined();
    const props = f.props as { commands: Array<{ name: string; line?: string }>; bots: unknown[]; people: unknown[]; draftPath: string; placeholder: string };
    expect(props.commands.slice(0, 2)).toEqual([{ name: "vedic", line: "Vedic astrology, your birth chart" }, { name: "bazi", line: "BaZi, the four pillars" }]);
    expect(props.bots).toEqual([]);
    expect(props.people).toEqual([]);
    expect(props.draftPath).toBe("sayDraft");
    expect(p.state.sayDraft).toEqual({});
    expect(p.every(f).some((a) => a.kind === "setState" && a.path === "sent" && a.value === "$state.sayDraft.text")).toBe(true);
  });

  it("an older build keeps the plain box, where typing /vedic does the same", async () => {
    const p = await oraclePage({ sky: WHOLE });
    expect(p.nodes.some((n) => n.type === "MentionField")).toBe(false);
    expect(p.nodes.some((n) => String(n.props?.placeholder ?? "").includes("/ a system"))).toBe(true);
  });
});

describe("what to open next, under the answer", () => {
  const ITEM = { id: "bphs.house_detail:10", label: "Your 10th house", line: "Action, career", system: "Vedic (BPHS)", group: "bphs", fresh: "day" };
  it("the last answer's suggestions as chips, each opening its reel; none before there is a conversation", async () => {
    const turns = [turn("t1", "me", "Will I get the job?"), turn("t2", "bot", "Yes, after a second call.")];
    const p = await oraclePage({ sky: WHOLE, turns, suggestions: [ITEM] });
    expect(p.texts).toEqual(expect.arrayContaining(["Go deeper · Vedic (BPHS)", "Your 10th house", "Action, career"]));
    expect(p.every().some((a) => a.kind === "navigate" && (a as { screenId?: string }).screenId === "bots.oracle.reel" && JSON.stringify(a).includes("bphs.house_detail:10"))).toBe(true);
    const fresh = await oraclePage({ sky: WHOLE, suggestions: [ITEM] });
    expect(fresh.texts).not.toContain("Go deeper");
  });
});
