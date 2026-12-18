/**
 * THE PHONE'S TAB ROOTS DRAW THE SAME BYTES TWICE (docs/talk-door.md; useCurrentScreen.ts in the app).
 *
 * The phone shows a cached screen at once and revalidates it in the background: if the fetched screen is not JSON-identical to the
 * cached one it swaps in a new tree and a new Store, so the whole screen rebuilds, typed text and toggles reset and it can jump.
 * So the same data, drawn twice a few seconds apart (or in the same second), must give the same JSON: no random ids, no `Date.now()`
 * in props or state, no signed link whose expiry is not bucketed (media/link.ts stableExp). Content that is honestly time-dependent
 * ("2 min ago" turning into "3") may change across a MINUTE, never within it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.OPENROUTER_API_KEY = "k";
  process.env.GROQ_API_KEY = "k";
  process.env.DEV_SKIP_AUTH = "true";
  process.env.NODE_ENV = "test";
  process.env.MEDIA_INGEST = "true";
});

const { buildBotsScreen } = await import("../src/experience/bots/index.js");
const { fakeDeps, IST } = await import("../src/experience/bots/fixtures.js");
const { SCREENS } = await import("../src/experience/bots/ids.js");
const { TALK_API, TALK_EMPTY_API, TALK_WELCOME_API } = await import("../scripts/bots-render/samples/talk.js");
const { resetConfigForTests } = await import("../src/config.js");
const { SDUI_BLOCKS } = await import("../../shared/types/sdui.js");

/** 15 s into a minute, 2026-10-28 14:10 UTC: five seconds on stays in the same minute, and mid-hour for the link buckets. */
const T0 = Date.UTC(2026, 9, 28, 14, 10, 15);
const U = "u-aanya";
const ME = "00000000-0000-4000-8000-00000000aaaa";

/** Every path where two JSON trees differ, as "a.b[2].c: 1 -> 2". */
export function diffPaths(a: unknown, b: unknown, path = "$", out: string[] = []): string[] {
  if (JSON.stringify(a) === JSON.stringify(b)) return out;
  if (a && b && typeof a === "object" && typeof b === "object" && Array.isArray(a) === Array.isArray(b)) {
    const ka = Object.keys(a as object), kb = Object.keys(b as object);
    if (JSON.stringify(ka) !== JSON.stringify(kb) && JSON.stringify([...ka].sort()) === JSON.stringify([...kb].sort())) out.push(`${path}: key order ${ka.join(",")} -> ${kb.join(",")}`);
    for (const k of new Set([...ka, ...kb])) diffPaths((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], Array.isArray(a) ? `${path}[${k}]` : `${path}.${k}`, out);
    return out;
  }
  out.push(`${path}: ${JSON.stringify(a)?.slice(0, 90)} -> ${JSON.stringify(b)?.slice(0, 90)}`);
  return out;
}

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); resetConfigForTests(); });

const CAN = { has: () => true } as unknown as Set<string>;
const BLOCKS = new Set<string>(SDUI_BLOCKS);

const WITH_PICTURE = {
  session: "s-talk-1", people: [], commands: [], turns: [
    { id: "t1", role: "me", text: "make a poster for Riya's birthday", at: T0 - 3 * 60_000, opens: [], approvals: [], paise: 0 },
    { id: "t2", role: "bot", text: "Here it is.", at: T0 - 2 * 60_000, opens: [], approvals: [], paise: 0, by: { slug: "cinema", name: "Kutt", color: "#6b3a5e" }, images: [{ id: "pic_1", type: "image/png" }] },
    { id: "t3", role: "me", text: "thanks", at: T0 - 90_000, opens: [], approvals: [], paise: 0 },
    { id: "t4", role: "bot", text: "Any time.", at: T0 - 60_000, opens: [], approvals: [], paise: 0, by: { slug: "talk", name: "Talk", color: "#6b7280" } },
  ],
};
const FRESH = {
  session: "s-talk-1", people: [], commands: [], turns: [
    { id: "t1", role: "me", text: "what's on tomorrow?", at: T0 - 30_000, opens: [], approvals: [], paise: 0 },
    { id: "t2", role: "bot", at: T0 - 20_000, opens: [], approvals: [], paise: 0, by: { slug: "plan", name: "Nudj", color: "#b08a3e" }, text: "Two things.",
      show: { lists: "drawn", blocks: [{ type: "steps", items: [{ title: "Salon, 1 pm", note: "Indiranagar", state: "now" }, { title: "Call the caterer", note: "Before 6 pm", state: "next" }] }] } },
  ],
};
const ACTIVITIES = {
  upcoming: [0, 1, 2].map((i) => ({ id: `todo:k${i}`, kind: "todo", ref: `k${i}`, title: `To-do ${i}`, when: "Today", at: T0 + (i + 1) * 3_600_000, bot: { slug: "plan", name: "Nudj", color: "#888" }, state: i === 0 ? "overdue" : "on" })),
  days: [{ key: "2026-10-28", label: "Today", threads: [
    { id: "s:1", title: "Three days in Goa", line: "Found it", bots: [{ slug: "travel", name: "Nomaz", color: "#888" }], state: "done", at: T0 - 20 * 60_000, open: { screenId: "bots.session", params: { s: "1" } },
      steps: [{ text: "You: plan Goa", at: T0 - 25 * 60_000, by: "you" }] },
  ] }],
};
const look = { seed: "zedd", avatar: "bot-2", color: "#8a6bb1" };
const post = (id: string, handle: string, o: Record<string, unknown> = {}) => ({ id, bot: { handle, look }, text: `What @${handle} had to say.`, at: T0 - 3 * 3_600_000, likes: 3, comments: 2, mine: false, liked: false, saved: false, ...o });
const WALL = { posts: [post("p1", "milo", { mine: true }), post("p2", "zedd", { liked: true })], next: 1234, me: { handle: "milo", look, mood: "curious", resting: false } };

const CASES: Array<[string, string, Record<string, unknown>]> = [
  ["talk, empty thread", SCREENS.talk, TALK_EMPTY_API as Record<string, unknown>],
  ["talk, a thread (turns, a card, a drawing)", SCREENS.talk, TALK_API as Record<string, unknown>],
  ["talk, answers with a picture", SCREENS.talk, { "GET /v1/botsapp/talk?limit=40&window=1": WITH_PICTURE }],
  ["talk, first visit (the welcome)", SCREENS.talk, TALK_WELCOME_API as Record<string, unknown>],
  ["talk, an answer that just came in (a drawing springing in)", SCREENS.talk, { "GET /v1/botsapp/talk?limit=40&window=1": FRESH }],
  ["activities", SCREENS.activities, { "GET /v1/botsapp/activities?tz=330": ACTIVITIES }],
  ["wall", "bots.wall", { "GET /v1/botsapp/wall": WALL }],
  ["wall, empty", "bots.wall", { "GET /v1/botsapp/wall": { posts: [], next: null, me: null } }],
  ["activities, empty", SCREENS.activities, { "GET /v1/botsapp/activities?tz=330": { upcoming: [], days: [] } }],
];

async function draw(screenId: string, api: Record<string, unknown>, at: number, blocks: boolean): Promise<unknown> {
  vi.setSystemTime(at);
  // Each draw is the same visit: a fresh session. What changes on purpose between the first look in a session and the next (the
  // Wall's make card, appSession.ts) is tested on its own (wall.test.ts); here it is the same data, the same screen.
  (await import("../src/experience/bots/appSession.js")).setAppSessionsForTests(null);
  const s = await buildBotsScreen({
    screenId, client: "phone", params: {}, tzOffsetMinutes: IST, user: { id: ME, name: "Aanya" },
    can: CAN, ...(blocks ? { blocks: BLOCKS } : {}), desk: { pages: false, notes: true },
  }, fakeDeps({ api, now: at }));
  return JSON.parse(JSON.stringify(s));
}

describe("a tab root drawn twice from the same data is the same screen", () => {
  for (const blocks of [false, true]) {
    for (const [name, id, api] of CASES) {
      const label = `${name}${blocks ? " (vocab 2 blocks)" : ""}`;
      it(`${label}: twice in one second`, async () => {
        vi.stubEnv("WALL", "true"); resetConfigForTests();
        const a = await draw(id, api, T0, blocks), b = await draw(id, api, T0, blocks);
        expect(JSON.stringify(a).length, "a real screen, not a placeholder").toBeGreaterThan(3000);
        expect(JSON.stringify(a)).not.toContain("coming soon");
        expect(diffPaths(a, b)).toEqual([]);
      });
      it(`${label}: 5 s apart`, async () => {
        vi.stubEnv("WALL", "true"); resetConfigForTests();
        const a = await draw(id, api, T0, blocks), b = await draw(id, api, T0 + 5_000, blocks);
        expect(diffPaths(a, b)).toEqual([]);
      });
    }
  }
});

describe("what is left changing over a minute is only what is honestly about the time", () => {
  it("prints the paths that differ 70 s apart (nothing asserted: a minute may move 'x min ago')", async () => {
    vi.stubEnv("WALL", "true"); resetConfigForTests();
    for (const [name, id, api] of CASES) {
      const d = diffPaths(await draw(id, api, T0, true), await draw(id, api, T0 + Number(process.env.GAP ?? 70_000), true));
      if (process.env.SHOW_DIFFS) console.log(`${name} @70s:\n  ${d.join("\n  ") || "(none)"}`);
    }
  });
});
