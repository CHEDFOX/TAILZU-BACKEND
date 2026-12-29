/**
 * THE MEETING BOT'S SCREENS (screens/bots/meetPage.ts, meetScreens.ts): its page (the join card — the link, and once there is one, when, for
 * who and the name it shows — what is in a call now, what is coming up, the recent ones, the row to its settings), its settings screen, and
 * one meeting's own screen (leave, answer out loud, the notes so far, call it off on a second yes, the questions it answered, the notes).
 * Every tree is drawn by the shipped app (the linter), on the phone and the window.
 */
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => { process.env.NODE_ENV = "test"; process.env.OPENROUTER_API_KEY = "k"; process.env.GROQ_API_KEY = "k"; process.env.DEV_SKIP_AUTH = "true"; });

type Node = import("../../shared/types/sdui.js").Node;
type ActionSpec = import("../../shared/types/sdui.js").ActionSpec;
const { buildBotsScreen } = await import("../src/experience/bots/index.js");
const { fakeDeps, FIXED_NOW, IST, SAMPLE_BOTS } = await import("./support/fixtures.js");
const { walk, lintTree } = await import("./support/lint.js");

const DRAWS = ["BotsKit", "BotsMotion", "BotBuddy", "BotMoments"];
const PURPOSE = "Joins your video calls, takes the notes and answers questions.";
const BOT = {
  slug: "meet", name: "Meetings", colour: "moss", builtin: true, publicCard: false, tone: "", principles: [], purpose: PURPOSE,
  skills: { web: false, files: false, artifacts: false, code: false, research: false, connectors: [] },
};
const SETTINGS = { autoJoin: false, voice: true, botName: "" };
const MIN = 60_000;
const meeting = (id: string, o: Record<string, unknown> = {}) => ({
  id, title: "Design review", platform: "google_meet", url: "https://meet.google.com/abc-defg-hij", status: "scheduled", voice: true, source: "link",
  joinAt: FIXED_NOW + 3_600_000, startedAt: null, endedAt: null, noteId: null, participants: [], error: null, liveNotes: null, ...o,
});
const OVERVIEW = (o: Record<string, unknown> = {}) => ({
  settings: SETTINGS, botName: "X0 Bot", live: [], upcoming: [], recent: [], minutesToday: 0, minutesCap: 120, calendar: true, ...o,
});

type Client = "phone" | "desktop";
async function build(o: { screen?: string; params?: Record<string, string>; client?: Client; overview?: unknown; detail?: unknown; down?: boolean; spaces?: boolean; scrollX?: boolean } = {}) {
  const calls: Array<{ method: string; path: string }> = [];
  const deps = fakeDeps({
    bots: [...SAMPLE_BOTS, { slug: "meet", name: "Meetings", colour: "moss", purpose: PURPOSE, builtin: true }], calls,
    api: {
      "GET /v1/bots/meet": { bot: BOT }, "GET /v1/bots/meet/memory": { facts: [], summary: "", turns: 0 }, "GET /v1/bots/meet/connectors": { connectors: [] },
      "GET /v1/botsapp/bots/chat/meet?limit=1": { turns: [] },
      ...(o.down ? {} : { "GET /v1/meet/overview": o.overview ?? OVERVIEW() }),
      ...(o.detail ? { "GET /v1/meet/meetings/m1": o.detail } : {}),
    },
  });
  const s = await buildBotsScreen({
    screenId: o.screen ?? "bots.bot", client: o.client ?? "phone", params: o.screen ? (o.params ?? {}) : { slug: "meet", ...(o.params ?? {}) }, tzOffsetMinutes: IST,
    user: { id: "u1", name: "Aanya" }, ...(o.spaces === false ? { spaces: false } : {}),
    can: new Set(o.scrollX ? [...DRAWS, "ScrollX"] : DRAWS), desk: { pages: false, notes: false },
  }, deps);
  const root = s.root as Node;
  const nodes = walk(root);
  const flat = (a: unknown): ActionSpec[] => {
    if (!a || typeof a !== "object") return [];
    const x = a as ActionSpec & { actions?: unknown[]; then?: unknown; else?: unknown; onSuccess?: unknown; onError?: unknown };
    return [x, ...(x.actions ?? []).flatMap(flat), ...flat(x.then), ...flat(x.else), ...flat(x.onSuccess), ...flat(x.onError)];
  };
  return {
    s, calls, nodes, root, lint: lintTree(root),
    state: (s as unknown as { state?: Record<string, unknown> }).state ?? {},
    live: (s as unknown as { liveTopics?: string[] }).liveTopics ?? [],
    texts: nodes.filter((n) => n.type === "Text").map((n) => String(n.props?.content)),
    fields: nodes.filter((n) => n.type === "TextField").map((n) => (n.bind as { value: string }).value),
    every: () => nodes.flatMap((n) => Object.values(n.on ?? {}) as ActionSpec[]).flatMap(flat),
  };
}
type Call = Extract<ActionSpec, { kind: "callEndpoint" }>;
const callsOf = (acts: ActionSpec[]) => acts.filter((a) => a.kind === "callEndpoint") as Call[];
const navs = (acts: ActionSpec[], screenId: string) => acts.filter((a) => a.kind === "navigate" && (a as { screenId: string }).screenId === screenId) as Array<{ params?: Record<string, string>; replace?: boolean }>;

const MEETING_PAGE = { screen: "bots.meet.meeting", params: { m: "m1" } };
const DETAIL = (o: Record<string, unknown> = {}) => ({ meeting: meeting("m1", o), asks: [] });
/** The days the strip offers after "Now" on a build that cannot draw a row sideways (meetPage.ts STRIP_FIT). */
const STRIP_FIT = 5;

describe.each<Client>(["phone", "desktop"])("the meeting bot's page on the %s", (client) => {
  it("with no meeting is the link to paste and nothing else, and joins by it", async () => {
    const p = await build({ client });
    expect(p.lint).toEqual([]);
    // No card explaining itself: the field says what it takes, and the bot says who it is in the call.
    expect(p.texts.some((t) => /^Paste a meeting link and your bot joins/.test(t))).toBe(false);
    expect(p.texts).not.toContain("Everyone in the call sees it join, and it says so in the chat.");
    expect(p.texts).toContain("Joins your calls, takes the notes, answers questions");
    expect(p.fields).toEqual(expect.arrayContaining(["mj_url", "mj_name"]));
    expect(p.live).toContain("bot:meet");
    expect(p.state).toMatchObject({ mj_url: "", mj_day: "", mj_time: "", mj_for: "", mj_name: "", mj_hears: "en" });
    const join = callsOf(p.every()).find((c) => c.path === "/v1/meet/join")!;
    expect(join).toMatchObject({
      method: "POST",
      body: { url: "$state.mj_url", forUser: "$state.mj_for", botName: "$state.mj_name", hears: "$state.mj_hears", day: "$state.mj_day", time: "$state.mj_time", tz: IST },
    });
    expect(JSON.stringify(join.onSuccess)).toContain("Done. Let it in if the call asks.");
    expect(JSON.stringify(join.onSuccess)).toContain('"mj_url"');
    // An empty field is a toast, not a call.
    const guard = p.every().find((a) => a.kind === "condition" && JSON.stringify(a).includes("/v1/meet/join")) as { if: unknown; else: { message: string } };
    expect(guard.if).toEqual({ truthy: "mj_url" });
    expect(guard.else.message).toMatch(/link/);
    // No settings on the bot's page at all: whether it speaks belongs to a meeting, and nothing else was left to set.
    // ("Settings" itself is the window's own sidebar, not this page.)
    expect(p.every().filter((a) => a.kind === "navigate" && String((a as { screenId?: string }).screenId).startsWith("bots.meet.settings"))).toEqual([]);
    expect(p.texts).not.toContain("Name in calls");
    expect(p.texts).not.toContain("Save");
    expect(p.texts.some((t) => /minutes used today/.test(t))).toBe(false);
    expect(p.texts).not.toContain("Join my calendar's meetings");
  });

  it("the card holds the link alone until a link is in, and books the bot for a day and a time", async () => {
    const p = await build({ client });
    expect(p.texts).toEqual(expect.arrayContaining(["Meeting link", "When", "Time", "Name in the call", "Now", "Join"]));
    // Everything but the link is behind the link being there.
    const shown = (path: string) => p.nodes.filter((n) => JSON.stringify(n.visibleIf ?? "").includes(path)).length;
    expect(shown("mj_url")).toBeGreaterThan(0);
    // The day chips: Now is no day (join at once), then today and the next four.
    // The strip's cells, and the reset the join's answer runs: one value each, so count what is distinct.
    const days = [...new Set(p.every().filter((a) => a.kind === "setState" && (a as { path: string }).path === "mj_day").map((a) => (a as unknown as { value: string }).value))];
    expect(days[0]).toBe("");
    // A build that cannot draw a row sideways gets the few days that fit instead of the fortnight.
    expect(days).toHaveLength(1 + STRIP_FIT);
    expect(days.slice(1).every((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))).toBe(true);
    // The times a build without a sideways row gets, and the field for one off the grid, which is always there.
    const times = p.every().filter((a) => a.kind === "setState" && (a as { path: string }).path === "mj_time").map((a) => (a as unknown as { value: string }).value);
    expect(times).toEqual(expect.arrayContaining(["09:00", "12:00", "16:00", "18:00", "20:00"]));
    expect(p.fields).toContain("mj_time");
    expect(p.nodes.filter((n) => n.type === "TextField" && (n.bind as { value: string }).value === "mj_time")[0]?.visibleIf).toBeUndefined();
    // A day with no time is no moment: that is said here, not by the server.
    const guard = p.every().find((a) => a.kind === "condition" && JSON.stringify(a).includes("/v1/meet/join")) as { then: { if: unknown; then: { message: string } } };
    expect(guard.then.if).toEqual({ all: [{ truthy: "mj_day" }, { falsy: "mj_time" }] });
    expect(guard.then.then.message).toMatch(/time/);
  });

  it("asks what will be spoken, and says before they join when any language is heard late", async () => {
    const late = await build({ overview: OVERVIEW({ hears: "any", anyIsLate: true }) });
    expect(late.lint).toEqual([]);
    expect(late.state).toMatchObject({ mj_hears: "any" });
    expect(late.texts).toEqual(expect.arrayContaining(["You'll be speaking", "English", "Hindi, Hinglish or another"]));
    const said = "It takes the notes and answers in the chat, not out loud. The notes come a few minutes after the call.";
    expect(late.texts).toContain(said);
    const live = await build({ overview: OVERVIEW({ hears: "en", anyIsLate: false }) });
    expect(live.texts).not.toContain(said);
  });

  it("shows what is in a call now, what is coming up and the recent ones, each opening where it belongs", async () => {
    const p = await build({ client, overview: OVERVIEW({
      live: [
        meeting("l1", { status: "in_call", title: "Sprint planning", participants: ["Asha", "Ravi", "Meera"] }),
        meeting("l2", { status: "waiting", title: "" }),
        meeting("l3", { status: "joining", title: "Standup" }),
      ],
      upcoming: [meeting("u1", { title: "Board call", joinAt: FIXED_NOW + 26 * 3_600_000 })],
      recent: [
        meeting("r1", { status: "done", title: "Customer sync", noteId: "n7", startedAt: FIXED_NOW - 3 * 3_600_000, endedAt: FIXED_NOW - 3 * 3_600_000 + 42 * MIN }),
        meeting("r2", { status: "failed", title: "Vendor call", error: "the host never let it in", startedAt: null, joinAt: FIXED_NOW - 5 * 3_600_000 }),
        meeting("r3", { status: "ended", title: "Retro", startedAt: FIXED_NOW - 8 * 3_600_000, endedAt: FIXED_NOW - 8 * 3_600_000 + 65 * MIN }),
      ],
      minutesToday: 47, calendar: true,
    }) });
    expect(p.lint).toEqual([]);
    expect(p.texts).toEqual(expect.arrayContaining([
      "In a call now", "Coming up", "Recent", "In a call: Sprint planning",
      "Sprint planning", "In the call · 3 people", "Meeting", "Waiting to be let in", "Joining…",
      "Board call", "Customer sync", "Vendor call", "Retro",
    ]));
    // Sub lines: when, how long and the state.
    expect(p.texts.some((t) => /42 min · Notes ready$/.test(t))).toBe(true);
    expect(p.texts.some((t) => /Couldn't join: the host never let it in$/.test(t))).toBe(true);
    expect(p.texts.some((t) => /1 h 5 min/.test(t))).toBe(true);
    expect(p.texts.some((t) => /^Tomorrow, /.test(t))).toBe(true);
    const opens = navs(p.every(), "bots.meet.meeting").map((n) => n.params);
    expect(opens).toEqual(expect.arrayContaining([{ m: "l1" }, { m: "l2" }, { m: "l3" }, { m: "u1" }, { m: "r2" }, { m: "r3" }]));
    expect(navs(p.every(), "bots.note").map((n) => n.params)).toEqual([{ id: "n7" }]);
    expect(opens).not.toContainEqual({ m: "r1" });
    // Something to show: no explanation card.
    expect(p.texts).not.toContain("Everyone in the call sees it join, and it says so in the chat.");
  });

  it("shows Coming up and Recent open, the first three of each, and the rest behind See all", async () => {
    const many = Array.from({ length: 5 }, (_, i) => meeting(`r${i}`, { status: "done", title: `Sync ${i}`, startedAt: FIXED_NOW - (i + 1) * 3_600_000, endedAt: FIXED_NOW - (i + 1) * 3_000_000 }));
    const p = await build({ client, overview: OVERVIEW({
      upcoming: [meeting("u1", { title: "Board call" })],
      recent: many,
      live: [meeting("l1", { status: "in_call", title: "Sprint planning" })],
    }) });
    expect(p.lint).toEqual([]);
    // Nothing to open to see what is coming: the headings are words, the rows are under them.
    expect(p.texts).toEqual(expect.arrayContaining(["Coming up", "Board call", "Recent", "Sync 0", "Sync 1", "Sync 2", "See all 5"]));
    // Only the rest of Recent is behind a tap; Coming up has one, so no See all.
    const folds = p.every().filter((a) => a.kind === "toggleState").map((a) => (a as unknown as { path: string }).path);
    expect([...new Set(folds)]).toEqual(["mp_recent"]);
    const behind = p.nodes.find((n) => JSON.stringify(n.visibleIf ?? "") === JSON.stringify({ truthy: "mp_recent" }) && JSON.stringify(n).includes("Sync 3"));
    expect(behind).toBeTruthy();
    expect(p.texts).toContain("In a call now");
    expect(JSON.stringify(p.every())).not.toContain("mp_live");
  });

  it("swipes a fortnight of days where the build draws a row sideways", async () => {
    const p = await build({ client, scrollX: true });
    expect(p.lint).toEqual([]);
    const value = (path: string) => p.every().filter((a) => a.kind === "setState" && (a as { path: string }).path === path).map((a) => (a as unknown as { value: string }).value);
    // A fortnight, not the five that fit.
    const days = [...new Set(value("mj_day"))];
    expect(days).toHaveLength(1 + 14);
    // The time is not swiped: the chips stay put, so what is picked is always in sight, and anything else is typed.
    expect(p.texts).toEqual(expect.arrayContaining(["9 am", "12 pm", "4 pm", "6 pm", "8 pm"]));
    expect(p.fields).toContain("mj_time");
  });

  it("sets whether it speaks on the meeting itself, before it joins as well as during", async () => {
    const soon = await build({ client, ...MEETING_PAGE, detail: DETAIL({ status: "scheduled", voice: false }) });
    expect(soon.lint).toEqual([]);
    expect(soon.texts).toContain("Answer out loud");
    expect(soon.state).toMatchObject({ mm_voice: false });
    // Nothing to leave yet.
    expect(soon.texts).not.toContain("Leave the call");

    const inCall = await build({ client, ...MEETING_PAGE, detail: DETAIL({ status: "in_call", voice: true, startedAt: FIXED_NOW - MIN }) });
    expect(inCall.texts).toContain("Answer out loud");
    expect(inCall.texts).toContain("Leave the call");
    expect(callsOf(inCall.every()).some((c) => c.method === "PUT" && c.path === "/v1/meet/meetings/m1")).toBe(true);
  });

  it("says so when the meetings can't be read", async () => {
    const p = await build({ client, down: true });
    expect(p.lint).toEqual([]);
    expect(p.texts).toContain("The meetings couldn't be read just now. Pull to try again.");
    expect(p.fields).not.toContain("mj_url");
  });


  it("for an admin: For chips, the join carrying forUser, and the members' meetings", async () => {
    const p = await build({ client, overview: OVERVIEW({
      sendFor: [{ id: "u2", name: "Ravi" }, { id: "u3", name: "Meera" }],
      people: [
        meeting("p1", { status: "in_call", title: "Sales call", owner: { id: "u2", name: "Ravi" }, participants: ["Ravi", "Zed"] }),
        meeting("p2", { status: "scheduled", title: "Review", owner: { id: "u3", name: "Meera" }, by: "Aanya" }),
      ],
      recent: [meeting("r9", { status: "ended", title: "Sync", by: "Aanya", startedAt: FIXED_NOW - 3_600_000, endedAt: FIXED_NOW - 3_000_000 })],
    }) });
    expect(p.lint).toEqual([]);
    expect(p.texts).toEqual(expect.arrayContaining(["For", "Me", "Ravi", "Meera", "Your people's meetings", "Ravi · Sales call", "Meera · Review", "In the call · 2 people"]));
    expect(p.state.mj_for).toBe("");
    const chips = p.every().filter((a) => a.kind === "setState" && (a as { path: string }).path === "mj_for").map((a) => (a as unknown as { value: string }).value);
    expect(chips).toEqual(expect.arrayContaining(["", "u2", "u3"]));
    expect(callsOf(p.every()).find((c) => c.path === "/v1/meet/join")).toMatchObject({ body: { forUser: "$state.mj_for" } });
    expect(navs(p.every(), "bots.meet.meeting").map((n) => n.params)).toEqual(expect.arrayContaining([{ m: "p1" }, { m: "p2" }]));
    expect(p.texts.some((t) => /· Sent by Aanya$/.test(t))).toBe(true);
    expect(p.texts.some((t) => /^Paste a meeting link and your bot joins/.test(t))).toBe(false);
  });

  it("without anyone to send it for: no For chips and no people section", async () => {
    const p = await build({ client });
    expect(p.texts).not.toContain("For");
    expect(p.texts).not.toContain("Your people's meetings");
  });

  it("never starts a text with @, whatever the call was titled", async () => {
    const p = await build({ client, overview: OVERVIEW({ upcoming: [meeting("u1", { title: "@everyone sync" })] }) });
    expect(p.texts.filter((t) => t.startsWith("@"))).toEqual([]);
    expect(p.texts).toContain("everyone sync");
  });
});

describe.each<Client>(["phone", "desktop"])("one meeting on the %s", (client) => {
  it("in the call: Leave the call, Answer out loud and the notes so far", async () => {
    const p = await build({ ...MEETING_PAGE, client, detail: {
      meeting: meeting("m1", {
        status: "in_call", participants: ["Asha", "Ravi"], voice: false, noteId: "n9", startedAt: FIXED_NOW - 10 * MIN, joinAt: null,
        liveNotes: { points: ["Launch moves to March"], actions: [{ who: "Ravi", what: "send the plan" }], at: FIXED_NOW },
      }),
      asks: [
        { askedBy: "Asha", question: "When is the launch?", answer: "In March, as you agreed.", how: "voice", at: FIXED_NOW },
        { askedBy: "@Ravi", question: "Who sends the plan?", answer: "You do.", how: "chat", at: FIXED_NOW },
      ],
    } });
    expect(p.lint).toEqual([]);
    expect(p.texts).toEqual(expect.arrayContaining([
      "Design review", "In the call · 2 people", "Google Meet", "Asha", "Ravi", "Answer out loud", "Leave the call", "Notes so far",
      "Launch moves to March", "Ravi: send the plan", "Open the notes", "Questions it answered",
      "When is the launch?", "In March, as you agreed.", "out loud", "in the chat",
    ]));
    expect(p.texts.filter((t) => t.startsWith("@"))).toEqual([]);
    expect(p.state).toMatchObject({ mm_voice: false, mm_sure: false });
    expect(p.live).toEqual(expect.arrayContaining(["bot:meet", "note:n9"]));
    const calls = callsOf(p.every());
    expect(calls.find((c) => c.path === "/v1/meet/meetings/m1/leave")).toMatchObject({ method: "POST" });
    expect(calls.find((c) => c.path === "/v1/meet/meetings/m1" && c.method === "PUT")).toMatchObject({ body: { voice: "$state.mm_voice" } });
    expect(navs(p.every(), "bots.note").map((n) => n.params)).toEqual([{ id: "n9" }]);
    expect(p.texts).not.toContain("Call it off");
  });

  it("in the call before any notes: a quiet line", async () => {
    const p = await build({ ...MEETING_PAGE, client, detail: { meeting: meeting("m1", { status: "waiting", joinAt: null }), asks: [] } });
    expect(p.lint).toEqual([]);
    expect(p.texts).toEqual(expect.arrayContaining(["Waiting to be let in", "Notes appear a few minutes in."]));
    expect(p.texts).not.toContain("Questions it answered");
  });

  it("scheduled: Call it off asks again before it deletes, then goes back to the page", async () => {
    const p = await build({ ...MEETING_PAGE, client, detail: { meeting: meeting("m1"), asks: [] } });
    expect(p.lint).toEqual([]);
    expect(p.texts.some((t) => /^Scheduled for Today, /.test(t))).toBe(true);
    expect(p.texts).toEqual(expect.arrayContaining(["Call it off", "Keep it"]));
    // The first tap only asks; the delete is behind the second yes.
    const asks = p.nodes.filter((n) => n.visibleIf && JSON.stringify(n.visibleIf) === '{"falsy":"mm_sure"}');
    expect(asks).toHaveLength(1);
    expect(walk(asks[0]!).some((n) => n.type === "Text" && n.props?.content === "Call it off")).toBe(true);
    expect(JSON.stringify(asks[0]!.on)).toContain('"mm_sure"');
    expect(JSON.stringify(asks[0]!)).not.toContain("DELETE");
    const del = callsOf(p.every()).find((c) => c.method === "DELETE")!;
    expect(del.path).toBe("/v1/meet/meetings/m1");
    expect(JSON.stringify(del.onSuccess)).toContain("Called off.");
    expect(JSON.stringify(del.onSuccess)).toContain('{"kind":"navigate","screenId":"bots.bot","params":{"slug":"meet"},"replace":true}');
    expect(p.every().some((a) => a.kind === "setState" && (a as { path: string }).path === "mm_sure")).toBe(true);
    expect(p.texts).not.toContain("Leave the call");
  });

  it("failed: a notice with why", async () => {
    const p = await build({ ...MEETING_PAGE, client, detail: { meeting: meeting("m1", { status: "failed", error: "the link has expired", joinAt: null }), asks: [] } });
    expect(p.lint).toEqual([]);
    expect(p.texts.filter((t) => t === "Couldn't join: the link has expired").length).toBeGreaterThanOrEqual(1);
    expect(p.texts).not.toContain("Call it off");
  });

  it("done with notes: Open the notes", async () => {
    const p = await build({ ...MEETING_PAGE, client, detail: { meeting: meeting("m1", { status: "done", noteId: "n3", joinAt: null, startedAt: FIXED_NOW - 40 * MIN, endedAt: FIXED_NOW }), asks: [] } });
    expect(p.lint).toEqual([]);
    expect(p.texts).toEqual(expect.arrayContaining(["Notes ready", "Open the notes"]));
    expect(navs(p.every(), "bots.note").map((n) => n.params)).toEqual([{ id: "n3" }]);
  });


  it("read only (an admin looking at a member's meeting): whose it is, the notes, and nothing to press", async () => {
    const p = await build({ ...MEETING_PAGE, client, detail: {
      readOnly: true,
      meeting: meeting("m1", {
        status: "in_call", owner: { id: "u2", name: "Ravi" }, by: "Aanya", noteId: "n5", participants: ["Ravi"], joinAt: null,
        liveNotes: { points: ["Prices stay"], actions: [{ who: "Ravi", what: "call back" }], at: FIXED_NOW },
      }),
      asks: [{ askedBy: "Ravi", question: "Any dates?", answer: "Friday.", how: "chat", at: FIXED_NOW }],
    } });
    expect(p.lint).toEqual([]);
    expect(p.texts).toEqual(expect.arrayContaining(["Ravi's meeting", "Sent by Aanya", "Notes so far", "Prices stay", "Ravi: call back", "Questions it answered", "Friday.", "Ravi"]));
    expect(p.texts).not.toContain("Leave the call");
    expect(p.texts).not.toContain("Answer out loud");
    expect(p.texts).not.toContain("Open the notes");
    expect(callsOf(p.every())).toEqual([]);
    expect(navs(p.every(), "bots.note")).toEqual([]);
    const sched = await build({ ...MEETING_PAGE, client, detail: { readOnly: true, meeting: meeting("m1", { owner: { id: "u2", name: "Ravi" } }), asks: [] } });
    expect(sched.lint).toEqual([]);
    expect(sched.texts).not.toContain("Call it off");
    expect(callsOf(sched.every())).toEqual([]);
  });

  it("their own, with the admin who sent the bot named", async () => {
    const p = await build({ ...MEETING_PAGE, client, detail: { meeting: meeting("m1", { by: "Aanya" }), asks: [] } });
    expect(p.lint).toEqual([]);
    expect(p.texts).toContain("Sent by Aanya");
    expect(p.texts).toContain("Call it off");
  });

  it("gone: says so, with a way back", async () => {
    const p = await build({ ...MEETING_PAGE, client });
    expect(p.lint).toEqual([]);
    expect(p.texts).toContain("This meeting isn't here any more.");
    expect(navs(p.every(), "bots.bot").find((n) => n.params?.slug === "meet")).toMatchObject({ replace: true });
  });
});

describe.each<Client>(["phone", "desktop"])("sharing a meeting on the %s", (client) => {
  const shares = (p: { every: () => ActionSpec[] }) => navs(p.every(), "bots.share");
  const noted = (o: Record<string, unknown> = {}) => ({
    meeting: meeting("m1", { status: "done", noteId: "n3", joinAt: null, title: "Design review", liveNotes: { points: ["Launch moves to March"], actions: [{ who: "Ravi", what: "send the plan" }], at: FIXED_NOW }, ...o }),
    asks: [{ askedBy: "Asha", question: "When is the launch?", answer: "In March.", how: "voice", at: FIXED_NOW }],
  });

  it("has Share with the notes, who does what and the questions it answered", async () => {
    const p = await build({ ...MEETING_PAGE, client, detail: noted() });
    expect(p.lint).toEqual([]);
    expect(p.texts).toContain("Share");
    const sh = shares(p);
    expect(sh).toHaveLength(1);
    const params = sh[0]!.params as Record<string, string>;
    expect(params).toMatchObject({ kind: "text", title: "Design review", bot: "meet" });
    expect(params.text).toContain("Launch moves to March");
    expect(params.text).toContain("Who does what:");
    expect(params.text).toContain("Ravi: send the plan");
    expect(params.text).toContain("Q: When is the launch?\nA: In March.");
    expect(params.text.indexOf("Launch moves")).toBeLessThan(params.text.indexOf("Who does what:"));
  });

  it("has Share when only a question was answered, and none when there is nothing to share", async () => {
    const onlyAsks = await build({ ...MEETING_PAGE, client, detail: { ...noted({ liveNotes: null }) } });
    expect(shares(onlyAsks)).toHaveLength(1);
    const nothing = await build({ ...MEETING_PAGE, client, detail: { meeting: meeting("m1"), asks: [] } });
    expect(nothing.texts).not.toContain("Share");
    expect(shares(nothing)).toHaveLength(0);
  });

  it("has no Share while Spaces is off", async () => {
    const p = await build({ ...MEETING_PAGE, client, detail: noted(), spaces: false });
    expect(p.lint).toEqual([]);
    expect(p.texts).not.toContain("Share");
    expect(shares(p)).toHaveLength(0);
  });
});
