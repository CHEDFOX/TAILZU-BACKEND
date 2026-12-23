/**
 * SAYING YES TO A CHANGE IN AN APP, ON ITS OWN PAGE (src/experience/bots/screens/shell/approveTask.ts). A person says yes here to words, so what these hold down
 * is that the page tells the truth about them:
 *   THE WORDS    whole, exactly as the app would be sent them, never put into another language; the app by the name it goes by, an app added by link too
 *   THE YES      a yes to a change or a message covers every one of that kind in that app from then on, and it says so; a delete, a payment and an app added
 *                by link are asked every time, and it says that
 *   THE ANSWER   "Done" only when the app took it; when it refused, somebody was first, or the hour was up, that is what is said
 *   ONE PRESS    two taps are one yes; a press that did not arrive brings the buttons back; after its hour there is nothing to press
 */
import { describe, expect, it, vi } from "vitest";
import { noNetwork } from "./no-network.js";

vi.hoisted(() => {
  process.env.OPENROUTER_API_KEY = "k"; process.env.GROQ_API_KEY = "k"; process.env.DEV_SKIP_AUTH = "true"; process.env.NODE_ENV = "test";
});
noNetwork();

const { buildBotsScreen } = await import("../src/experience/bots/index.js");
const { fakeDeps } = await import("../src/experience/bots/fixtures.js");
const { lintTree, walk } = await import("../src/experience/bots/lint.js");
const { play, Refused, NoAnswer } = await import("./screen-player.js");
import type { Call } from "./screen-player.js";
type Client = "phone" | "desktop";

const IST = 330, HOUR = 3_600_000, MIN = 60_000;
const N = Date.UTC(2026, 9, 28, 9, 12);
const both: Client[] = ["phone", "desktop"];

const task = (o: Record<string, unknown> = {}, approval: Record<string, unknown> | null = {}) => ({
  id: "a1", state: "waiting", title: "tell riya i am running late", steps: [{ at: N - 5 * MIN, text: "Waiting for you: send message in Zoho Mail" }],
  approval: approval && { id: "ap1", connector: "zapier", tool: "send_message", risk: "send", preview: 'Send message in Zoho Mail — to: "riya@x.com"; body: "Running twenty minutes late."', ...approval },
  createdAt: N - 5 * MIN, updatedAt: N - 5 * MIN, ...o,
});
async function open(client: Client, tasks: unknown[], now = N) {
  return buildBotsScreen({
    screenId: "bots.approve", client, params: { task: "a1" }, tzOffsetMinutes: IST, user: { id: "u", name: "Aanya" },
    can: { has: () => true } as unknown as Set<string>, desk: { pages: client === "desktop", notes: true }, spaces: true,
  }, fakeDeps({ now, api: { "GET /v1/tasks": { tasks } } }));
}
type Page = Awaited<ReturnType<typeof open>>;
const start = (s: Page, answer?: (c: Call) => unknown) => play({ root: s.root!, state: s.initialState as Record<string, unknown>, actions: s.actions as never }, answer ? { answer } : {});

describe("what is read before a yes", () => {
  it("the exact words, a field to a line, as they are; the app by its name; until when", async () => {
    for (const client of both) {
      const s = await open(client, [task()]);
      const p = start(s), says = p.says();
      for (const words of ["Tell riya i am running late", "Send message: riya@x.com", "Body: Running twenty minutes late.", "The exact change · Zoho Mail", "Zoho Mail · Wants your yes by 3:37 pm"]) expect(says, `${client}: ${words}`).toContain(words);
      expect(lintTree(s.root!, { client }).filter((x) => !/needs/.test(x))).toEqual([]);
      expect([...walk(s.root!)].filter((n) => /riya|Running twenty/i.test(String(n.props?.content ?? "")))).toHaveLength(3);
    }
  });

  it("a sentence is read as a sentence", async () => {
    const s = await open("phone", [task({ steps: [{ at: N, text: "Waiting for you: create event in Google Calendar" }] }, { connector: "google-calendar", tool: "create_event", risk: "write", preview: "Put “Staff meeting” on Wed 28 Oct at 10 am" })]);
    expect(start(s).says()).toContain("Put “Staff meeting” on Wed 28 Oct at 10 am");
    expect(start(s).says()).toContain("The exact change · Google Calendar");
  });

  it("what a yes covers is what it does cover", async () => {
    const forAll = "After a yes, X0 won't ask again for this kind of change in Zoho Mail.", once = /does only this, once\.$/;
    const say = async (approval: Record<string, unknown>) => start(await open("phone", [task({}, approval)])).says();
    for (const risk of ["send", "write"]) {
      expect(await say({ risk })).toContain(forAll);
      // An app added by link asks every time.
      const own = await say({ risk, connector: "c_7f3a" });
      expect(own).not.toContain(forAll);
      expect(own.some((x) => once.test(x))).toBe(true);
      expect(own).toContain("The exact change · Zoho Mail");
    }
    for (const risk of ["delete", "money", undefined]) {
      const x = await say({ risk });
      expect(x, String(risk)).not.toContain(forAll);
      expect(x.some((y) => once.test(y)), String(risk)).toBe(true);
    }
    for (const x of [await say({}), await say({ risk: "delete" })]) expect(x.join(" ")).not.toMatch(/holds for an hour/);
  });
});

describe("the answer", () => {
  it("done is said only when the app took it", async () => {
    for (const client of both) {
      const p = start(await open(client, [task()]), () => ({ ok: true, task: {} }));
      await p.tap("Yes, do it");
      await p.wait(0);
      expect(p.calls.map((c) => [c.method, c.path, c.body])).toEqual([["POST", "/v1/tasks/a1/approve", { approvalId: "ap1" }]]);
      expect(p.toasts).toEqual(["Done"]);
      expect(p.went.map((a) => a.kind)).toEqual(["navigateBack"]);

      const q = start(await open(client, [task()]), () => ({ ok: false, error: { code: "not_connected", message: "raw" }, task: {} }));
      await q.tap("Yes, do it");
      await q.wait(0);
      expect(q.toasts).toEqual(["It didn't go through. Ask X0 again."]);
      expect(q.went.map((a) => a.kind)).toEqual(["navigateBack"]);
    }
  });

  it("no is no", async () => {
    const p = start(await open("phone", [task()]), () => ({ ok: true }));
    await p.tap("No");
    await p.wait(0);
    expect(p.calls.map((c) => c.path)).toEqual(["/v1/tasks/a1/deny"]);
    expect(p.toasts).toEqual(["Left it"]);
  });

  it("two taps are one yes, and one page back", async () => {
    let give: (v: unknown) => void = () => {};
    const p = start(await open("phone", [task()]), () => new Promise((ok) => { give = ok; }));
    await p.tap("Yes, do it");
    expect([p.has("Yes, do it"), p.has("No"), p.says().includes("One moment…")]).toEqual([false, false, true]);
    give({ ok: true });
    await p.wait(0);
    expect([p.calls.length, p.went.length]).toEqual([1, 1]);
  });

  it("answered somewhere else, or out of time: said, and back", async () => {
    for (const [code, words] of [["not_waiting", "That was already answered"], ["not_found", "That was already answered"], ["expired", "That ran out of time. Ask X0 again."]] as const) {
      const p = start(await open("phone", [task()]), () => { throw new Refused(code); });
      await p.tap("Yes, do it");
      await p.wait(0);
      expect(p.toasts, code).toEqual([words]);
      expect(p.went, code).toHaveLength(1);
    }
  });

  it("a press that did not arrive leaves them on the page, with the buttons back", async () => {
    let n = 0;
    const p = start(await open("phone", [task()]), () => { n += 1; if (n === 1) throw new NoAnswer(); return { ok: true }; });
    await p.tap("Yes, do it");
    await p.wait(0);
    expect(p.toasts).toEqual(["Couldn't do that. Try again."]);
    expect(p.went).toEqual([]);
    await p.tap("Yes, do it");
    await p.wait(0);
    expect(p.toasts.at(-1)).toBe("Done");
  });
});

describe("nothing left to answer", () => {
  it("after its hour there is nothing to press, whatever the record still says", async () => {
    for (const client of both) {
      expect(start(await open(client, [task({ updatedAt: N - HOUR })])).has("Yes, do it")).toBe(true);
      for (const t of [task({ updatedAt: N - HOUR - MIN }), task({ state: "cancelled", steps: [{ at: N, text: "That request expired before you answered" }] }, null)]) {
        const p = start(await open(client, [t]));
        expect(p.says()).toContain("That ran out of time");
        expect(p.has("Yes, do it")).toBe(false);
        await p.tap("Open Activities");
        expect(p.went).toEqual([{ kind: "switchTab", tabId: "activity" }]);
      }
    }
  });

  it("answered already, or gone", async () => {
    for (const t of [task({ state: "done" }, null), task({ state: "cancelled", steps: [{ at: N, text: "You said no" }] }, null), task({ state: "failed" }, null)]) {
      expect(start(await open("phone", [t])).says()).toContain("This one was already answered.");
    }
    expect(start(await open("phone", [])).says()).toContain("It isn't here any more. Anything that needs you is in Activities.");
  });
});

describe("leaving the page", () => {
  it("opened from the Home Screen it is the only page there is: answered or Back, they end up on Activities, not on a dead end", async () => {
    for (const press of ["Yes, do it", "No", "Back"]) {
      const p = play(await open("phone", [task()]), { alone: true, answer: () => ({ ok: true }) });
      await p.tap(press);
      await p.wait(1_000);
      expect(p.went.map((a) => a.kind), press).toEqual(["navigateBack", "switchTab"]);
    }
  });
  it("opened from the app it closes, once, and nothing else moves", async () => {
    const p = play(await open("phone", [task()]), { answer: () => ({ ok: true }) });
    await p.tap("Yes, do it");
    await p.wait(1_000);
    expect(p.went.map((a) => a.kind)).toEqual(["navigateBack"]);
  });
});
