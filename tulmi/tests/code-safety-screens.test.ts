/**
 * The safety check in the Bots app (src/experience/bots/screens/code/safety.ts): every state of its page, one finding and what was read, on a phone and
 * in a window; its button on a project's page; and a check's job, which leads back to it.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { ActionSpec, Node } from "../shared/types/sdui.js";
import { resetConfigForTests } from "../src/config.js";
import { buildBotsScreen } from "../src/experience/bots/index.js";
import { fakeDeps, IST } from "../src/experience/bots/fixtures.js";
import { lintTree, walk } from "../src/experience/bots/lint.js";
import * as W from "../src/code/safety/words.js";
import { isVerbatim } from "../src/experience/verbatim.js";
import { PROJECT_ID, RUN_ID, SAFETY_COVER, SAFETY_ONE, SAFETY_PAGES, safetySample } from "../scripts/bots-render/samples/safety.js";
import { CODEWORK_API, JOB_FAILED, PROJECT } from "./bots-codework-data.js";

type Client = "phone" | "desktop";
const BOTH = ["phone", "desktop"] as const;
type State = keyof typeof SAFETY_PAGES;
const STATES = Object.keys(SAFETY_PAGES) as State[];

// The switch is read from the settings, which want these to be there at all.
Object.assign(process.env, { OPENROUTER_API_KEY: "k", OPENAI_API_KEY: "k", GROQ_API_KEY: "k", STT_PROVIDER: "groq", DEV_SKIP_AUTH: "true" });
beforeEach(() => { process.env.CODE_SAFETY = "true"; delete process.env.CODE_SAFETY_USERS; resetConfigForTests(); });
afterEach(() => { delete process.env.CODE_SAFETY; resetConfigForTests(); });

async function build(screenId: string, client: Client, params: Record<string, string>, api: Record<string, unknown>) {
  const calls: Array<{ method: string; path: string }> = [];
  const s = await buildBotsScreen(
    { screenId, client, params, tzOffsetMinutes: IST, user: { id: "00000000-0000-4000-8000-00000000aaaa" }, can: new Set(["BotsKit"]), desk: { pages: false, notes: false } } as never,
    fakeDeps({ jobs: [], tasks: [], api, calls } as never),
  );
  const words = walk(s.root!).map((n) => String(n.props?.content ?? "")).filter(Boolean);
  return { s, calls, words, all: words.join("\n") };
}
const main = (state: State, client: Client, more: Record<string, string> = {}) => { const x = safetySample(state); return build("bots.code.safety", client, { ...x.params, ...more }, x.api); };
const one = (which: keyof typeof SAFETY_ONE, client: Client) => {
  const p = SAFETY_ONE[which];
  return build("bots.code.safety.one", client, { run: RUN_ID, no: String(p.row.no) }, { [`GET /v1/bots/code/safety/${RUN_ID}/findings/${p.row.no}`]: p });
};

/** Every action in a tree, those inside others too. */
function actionsOf(root: Node): ActionSpec[] {
  const out: ActionSpec[] = [];
  const visit = (a: unknown): void => {
    if (!a || typeof a !== "object") return;
    const x = a as ActionSpec & Record<string, unknown>;
    out.push(x);
    if (Array.isArray(x.actions)) (x.actions as unknown[]).forEach(visit);
    for (const k of ["then", "else", "onSuccess", "onError"]) visit(x[k]);
  };
  for (const n of walk(root)) for (const a of Object.values(n.on ?? {})) visit(a);
  return out;
}
const posts = (root: Node): Array<Record<string, any>> => actionsOf(root).filter((a) => a.kind === "callEndpoint") as never;
const depth = (n: Node): number => 1 + Math.max(0, ...(n.children ?? []).map(depth));
const goesTo = (root: Node, id: string): boolean => actionsOf(root).some((a) => JSON.stringify(a).includes(`"${id}"`));

/** Within what a phone will draw, by the kit's rules, and with no claim and no amount on it. */
function sound(root: Node, name: string): void {
  expect(lintTree(root), name).toEqual([]);
  expect(Buffer.byteLength(JSON.stringify(root)), name).toBeLessThan(512 * 1024);
  expect(walk(root).length, name).toBeLessThan(2500);
  expect(depth(root), name).toBeLessThan(48);
  for (const n of walk(root)) expect(String(n.props?.content ?? ""), name).not.toMatch(/\bsecure\b|safe now|100 ?%|hacker|[₹$€\u2014]/i);
}

describe("the page of a safety check", () => {
  it("every state is sound on both, and says what was read or what can't be seen", async () => {
    for (const state of STATES) {
      for (const client of BOTH) {
        const { s, words, all } = await main(state, client);
        sound(s.root!, `${state} ${client}`);
        expect(words, `${state} ${client}`).toContain(SAFETY_PAGES[state].headline);
        if (state !== "empty") expect(all, `${state} ${client}`).toContain(SAFETY_PAGES[state].coverage);
      }
    }
  });

  it("300 findings come 100 at a time, and all of them can be reached", async () => {
    for (const client of BOTH) {
      const seen = new Set<string>();
      let from: number | null = 0;
      let pages = 0;
      while (from !== null && pages < 6) {
        const { s } = await main("huge", client, from ? { from: String(from) } : {});
        sound(s.root!, `huge ${client} ${from}`);
        const before = seen.size;
        for (const m of JSON.stringify(s.root).matchAll(/"no":"?(\d+)"?/g)) seen.add(m[1]!);
        expect(seen.size - before).toBeLessThanOrEqual(100);
        const next = [...JSON.stringify(s.root).matchAll(/"from":"?(\d+)"?/g)].map((m) => Number(m[1])).filter((n) => n > (from as number));
        from = next.length ? Math.min(...next) : null;
        pages += 1;
      }
      expect(seen.size, client).toBe(300);
    }
  });

  it("starts, stops, fixes and carries on through its own routes, at the version that was looked at", async () => {
    const paths = async (state: State) => posts((await main(state, "phone")).s.root!).map((a) => a.path);
    expect(await paths("new")).toEqual([`/v1/bots/code/projects/${PROJECT_ID}/safety`]);
    expect(await paths("empty")).toEqual([]);
    expect(new Set(await paths("working"))).toEqual(new Set([`/v1/bots/code/safety/${RUN_ID}/stop`]));
    expect(await paths("partial")).toEqual(expect.arrayContaining([`/v1/bots/code/safety/${RUN_ID}/fix`, `/v1/bots/code/safety/${RUN_ID}/carry-on`]));
    const fix = posts((await main("many", "phone")).s.root!).find((a) => String(a.path).endsWith("/fix"))!;
    expect(JSON.stringify(fix.body)).toContain('"v":3');
  });

  it("a tick is there only for what Xode can still fix", async () => {
    const ticks = async (state: State) => new Set([...JSON.stringify((await main(state, "phone")).s.root).matchAll(/"path":"picks\.(\d+)"/g)].map((m) => Number(m[1])));
    expect(await ticks("many")).toEqual(new Set([1, 2, 3, 4, 5, 6, 7]));
    expect(await ticks("fixing")).toEqual(new Set());
    expect(await ticks("checked")).toEqual(new Set([3, 5, 6, 7]));
  });

  it("a public repo is warned about before a fix, and a private one is not", async () => {
    for (const client of BOTH) {
      expect((await main("public", client)).all).toContain("This repository is public. The change can be read as soon as I push it, so plan to merge it today.");
      expect((await main("many", client)).all).not.toContain("This repository is public");
    }
  });

  it("the words of a finding are not sent to be translated", async () => {
    const { s } = await main("many", "phone");
    const title = walk(s.root!).find((n) => n.props?.content === SAFETY_PAGES.many.groups[0]!.rows[0]!.title)!;
    expect(isVerbatim(title)).toBe(true);
  });

  it("switched off, gone or refused: a plain page and a way back, never a crash", async () => {
    for (const client of BOTH) {
      for (const [id, params] of [["bots.code.safety", { project: PROJECT_ID }], ["bots.code.safety", {}], ["bots.code.safety.one", { run: RUN_ID, no: "1" }], ["bots.code.safety.one", { run: "../x", no: "z" }], ["bots.code.safety.cover", { run: RUN_ID }]] as Array<[string, Record<string, string>]>) {
        const { s, words } = await build(id, client, params, {});
        sound(s.root!, `${id} ${client}`);
        expect(words.length).toBeGreaterThan(0);
      }
    }
  });
});

describe("one finding, and what was read", () => {
  it("every kind of finding is sound, with how, what, and how sure", async () => {
    for (const which of Object.keys(SAFETY_ONE) as Array<keyof typeof SAFETY_ONE>) {
      for (const client of BOTH) {
        const { s, all } = await one(which, client);
        sound(s.root!, `${which} ${client}`);
        const p = SAFETY_ONE[which];
        for (const w of [p.row.title, p.row.at, p.how, p.impact, p.sure]) expect(all, `${which} ${client}`).toContain(w);
        for (const w of p.steps) expect(all).toContain(w);
      }
    }
    expect((await one("likely", "phone")).all).toContain("This file is not there any more.");
    expect((await one("yours", "phone")).all).toContain("I don't show these lines: they hold a key.");
  });

  it("marks go to its own route", async () => {
    const acts = async (which: keyof typeof SAFETY_ONE) => posts((await one(which, "phone")).s.root!).map((a) => (a.body as { act: string }).act).sort();
    expect(await acts("fix")).toEqual(["dismiss"]);
    expect(await acts("yours")).toEqual(["dismiss", "done"]);
    expect(await acts("aside")).toEqual(["undo"]);
  });

  it("what was read: the summary, every class, a hundred files", async () => {
    for (const client of BOTH) {
      const { s, all } = await build("bots.code.safety.cover", client, { run: RUN_ID }, { [`GET /v1/bots/code/safety/${RUN_ID}/coverage?page=1`]: SAFETY_COVER });
      sound(s.root!, `cover ${client}`);
      for (const w of [...SAFETY_COVER.summary, SAFETY_COVER.classes[0]!.name, SAFETY_COVER.files[0]!.path, SAFETY_COVER.files[99]!.path]) expect(all).toContain(w);
    }
  });
});

describe("the ways to it", () => {
  it("the shield is on a project's page only while the check is on for that person", async () => {
    for (const client of BOTH) {
      const project = { id: PROJECT, fullName: "aanya/shop-api", defaultBranch: "main", private: true, createdAt: 1 };
      const page = async () => (await build("bots.code", client, { project: PROJECT }, { "GET /v1/code/projects": { projects: [project] }, "GET /v1/code/jobs": { jobs: [] } })).s.root!;
      expect(lintTree(await page())).toEqual([]);
      expect(goesTo(await page(), "bots.code.safety"), client).toBe(true);
      process.env.CODE_SAFETY_USERS = "somebody-else"; resetConfigForTests();
      expect(goesTo(await page(), "bots.code.safety"), client).toBe(false);
      delete process.env.CODE_SAFETY_USERS;
      process.env.CODE_SAFETY = "false"; resetConfigForTests();
      expect(goesTo(await page(), "bots.code.safety"), client).toBe(false);
      process.env.CODE_SAFETY = "true"; resetConfigForTests();
    }
  });

  it("a check's failed job leads to the check and offers no other try", async () => {
    const key = `GET /v1/code/jobs/${JOB_FAILED}`;
    const plain = await build("bots.failed", "phone", { id: JOB_FAILED }, CODEWORK_API);
    expect(goesTo(plain.s.root!, "bots.code.safety")).toBe(false);
    for (const client of BOTH) {
      const { s, all } = await build("bots.failed", client, { id: JOB_FAILED }, { ...CODEWORK_API, [key]: { ...(CODEWORK_API as Record<string, any>)[key], safety: { run: RUN_ID, kind: "audit" } } });
      expect(lintTree(s.root!)).toEqual([]);
      expect(all).toContain("Open the safety check");
      expect(goesTo(s.root!, "bots.code.safety")).toBe(true);
      expect(posts(s.root!).filter((a) => /replan|change|retry|\/jobs$/.test(String(a.path)))).toEqual([]);
      expect(all).not.toMatch(/try again deeper/i);
    }
  });
});

describe("a fix whose branch changed after it was closed", () => {
  it.each(BOTH)("is looked at again with one press, and nobody is sent to fix it (%s)", async (client) => {
    const x = safetySample("checked");
    const [at, was] = Object.entries(x.api).find(([, v]) => (v as { can?: object }).can)! as [string, { can: object }];
    const s = await build("bots.code.safety", client, x.params, { ...x.api, [at]: { ...was, can: { ...was.can, look: true } } });
    expect(s.all).toContain("Look at it again");
    expect(s.all).not.toContain("Try the open ones again");
    expect(posts(s.s.root!).some((a) => JSON.stringify(a).includes('"picks":"look"'))).toBe(true);
    sound(s.s.root!, client);
    expect((await main("checked", client)).all).not.toContain("Look at it again");
  });
});

describe("what is outside the code", () => {
  it.each(BOTH)("ends the result with what only the person can do, and never says it was looked at (%s)", async (client) => {
    for (const state of ["many", "none", "partial", "checked"] as const) {
      const { s, words } = await main(state, client);
      expect(words, state).toEqual(expect.arrayContaining([W.OUTSIDE_NOTE, ...W.OUTSIDE_LIST.flatMap((x) => [x.what, x.how])]));
      expect(words.indexOf(W.OUTSIDE_NOTE)).toBeGreaterThan(words.indexOf("What I didn't cover"));
      sound(s.root!, state);
    }
    expect((await main("new", client)).words).not.toContain(W.OUTSIDE_NOTE);
  });
});
