/** A job's card while its makers work (screens/bots/errandCard.ts), and the turn it ends with, drawn on the phone and in the window. */
import { describe, expect, it, vi } from "vitest";
vi.hoisted(() => { process.env.NODE_ENV = "test"; process.env.OPENROUTER_API_KEY = "k"; process.env.GROQ_API_KEY = "k"; process.env.CINEMA = "true"; });
type Node = import("../../shared/types/sdui.js").Node;
const { buildBotsScreen } = await import("../src/experience/bots/index.js");
const { fakeDeps, IST } = await import("./support/fixtures.js");
const { walk, lintTree } = await import("./support/lint.js");

const AT = Date.UTC(2026, 9, 28, 13);
const turn = (id: string, text: string, did: object, more: object = {}) => ({ id, role: "bot", text, at: AT + 1, opens: [], approvals: [], paise: 0, by: { slug: "talk", name: "Xobe", color: "#333333" }, did, ...more });
const scene = (o: object = {}) => ({ kind: "scene", scene: { id: "s1", creation: "c", version: 1, ask: "a lamp", status: "working", stage: "Building the shade, 2 of 5", rounds: 1, objects: 2, preview: "/v1/cinema/media/preview?sig=1", createdAt: AT, ...o } });
async function draw(client: "phone" | "desktop", turns: unknown[], o: object) {
  const s = await buildBotsScreen({ screenId: "bots.talk", client, params: {}, tzOffsetMinutes: IST, user: { id: "u1", name: "Aanya" }, can: { has: () => true } as unknown as Set<string>, desk: { pages: false, notes: true } },
    fakeDeps({ api: { "GET /v1/botsapp/talk?limit=40&window=1": { session: null, people: [], commands: [], turns, ...o } } }));
  const all = walk(s.root as Node);
  return { root: s.root as Node, texts: all.filter((n) => n.type === "Text").map((n) => String(n.props?.content)), json: JSON.stringify(s) };
}
const me = { id: "a", role: "me", text: "a 3D lamp on my site", at: AT, opens: [], approvals: [], paise: 0 };
const steps = [{ title: "A picture of it first", state: "done", ref: "idea:p1" }, { title: "The brass lamp", state: "making", who: "Kutt", line: "Building the shade, 2 of 5", ref: "scene:s1" }, { title: "Put it on the site", state: "todo", who: "Xode" }];

describe.each(["phone", "desktop"] as const)("on the %s", (client) => {
  it("says what is being made under its step, and shows the newest thing there is to see", async () => {
    const p = await draw(client, [me, turn("b", "On it.", { errand: "e1" })], { errands: { e1: { id: "e1", title: "The lamp", state: "working", yes: [], steps } }, makes: { "scene:s1": scene(), "idea:p1": { kind: "idea", idea: { state: "there", picture: { id: "p1", url: "/v1/cinema/media/idea?sig=1" } } } } });
    expect(lintTree(p.root)).toEqual([]);
    for (const t of ["On it.", "The brass lamp", "Kutt · Building the shade, 2 of 5", "Xode", "Stop"]) expect(p.texts).toContain(t);
    expect(p.json).toContain("media/preview");
    expect(p.json).not.toContain("media/idea");
    // A part of a job has no buttons of its own: nothing here begins a second one.
    expect(p.json).not.toContain("/v1/botsapp/talk/make");
  });
  it("shows the picture until there is more, and who needs them", async () => {
    const waits = [steps[0]!, { title: "Put it on the site", state: "making", waits: true }];
    const p = await draw(client, [me, turn("b", "On it.", { errand: "e1" })], { errands: { e1: { id: "e1", title: "The lamp", state: "working", yes: [], steps: waits } }, makes: { "idea:p1": { kind: "idea", idea: { state: "there", picture: { id: "p1", url: "/v1/cinema/media/idea?sig=1" } } } } });
    expect(lintTree(p.root)).toEqual([]);
    expect(p.texts).toContain("Needs you");
    expect(p.json).toContain("media/idea");
  });
  it("offers to try again when something was not done, and only then", async () => {
    const over = [steps[0]!, { title: "The brass lamp", state: "failed", who: "Kutt" }, { title: "Put it on the site", state: "skipped", who: "Xode" }];
    const at = (o: object) => draw(client, [me, turn("b", "On it.", { errand: "e1" })], { errands: { e1: { id: "e1", title: "The lamp", state: "done", yes: [], steps: over, ...o } }, makes: {} });
    const p = await at({ again: true });
    expect(lintTree(p.root)).toEqual([]);
    expect(p.texts).toContain("Try again");
    expect(p.json).toContain("/v1/errands/e1/again");
    expect((await at({})).texts).not.toContain("Try again");
  });
  it("ends with its words and what was made, side by side", async () => {
    const film = { kind: "film", film: { id: "f1", title: "Lamp", status: "done", hold: null, shots: 1, done: 1, aspect: "9:16", poster: "/v1/cinema/media/p?sig=1", film: "/v1/cinema/media/f?sig=1", animatic: null } };
    const p = await draw(client, [me, turn("b", "Done: The lamp.", { make: "film:f1", told: "1" })], { makes: { "film:f1": film } });
    expect(lintTree(p.root)).toEqual([]);
    expect(p.texts).toContain("Done: The lamp.");
    expect(p.json).toContain("media/f?sig=1");
    const s = await draw(client, [me, turn("b", "Done: The lamp.", { make: "scene:s1", told: "1" })], { makes: { "scene:s1": scene({ status: "done", picture: "/v1/cinema/media/final?sig=1", glb: "/v1/cinema/media/glb?sig=1" }) } });
    expect(s.texts).toContain("Done: The lamp.");
    expect(s.json).toContain("media/final");
    expect(s.json).not.toContain("/v1/botsapp/talk/make");
  });
});
