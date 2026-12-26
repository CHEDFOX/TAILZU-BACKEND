/**
 * A CARD OVER THE PAGE SAYS WHAT WENT WRONG IN ITSELF (src/experience/bots/cardSays.ts). Both apps draw such a card (BotCard `overlay`)
 * above their toasts, so a toast fired while it is still up is never read. Every overlay card is held to it here, on both clients: a
 * toast is only for a press that also takes the card away, and every key a card writes words to is one it draws. The words are still
 * translated, as a toast's are.
 */
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { describe, expect, it, vi } from "vitest";

const sent = vi.hoisted(() => {
  Object.assign(process.env, { NODE_ENV: "test", OPENROUTER_API_KEY: "k", GROQ_API_KEY: "k", OPENAI_API_KEY: "k", DEV_SKIP_AUTH: "true", MEDIA_INGEST: "true", SPACES_ENABLED: "true", WALL: "true" });
  return [] as string[];
});
vi.mock("openai", () => ({
  default: class {
    chat = { completions: { create: async (o: unknown) => { sent.push(JSON.stringify(o)); return { choices: [{ message: { content: '{"items":[]}' } }] }; } } };
  },
}));

import type { Node } from "../../shared/types/sdui.js";
const { fakeDeps, ctxFor, sampleLive, IST } = await import("../src/experience/bots/fixtures.js");
const { buildBotsScreen } = await import("../src/experience/bots/index.js");
const { lintTree, walk } = await import("../src/experience/bots/lint.js");
const { TALK_API } = await import("../scripts/bots-render/samples/talk.js");
const { localize } = await import("../src/experience/i18n.js");
const { aboutCard } = await import("../src/experience/bots/screens/firstRun/aboutCard.js");
const { aiConsentCard } = await import("../src/experience/bots/screens/firstRun/aiConsentCard.js");
const { arrivalCard } = await import("../src/experience/bots/screens/firstRun/arrivalCard.js");
const { oracleCards } = await import("../src/experience/bots/screens/bots/oracleCards.js");
const { addCards, peopleCard } = await import("../src/experience/bots/screens/bots/oraclePeople.js");
const { wallMakeCard } = await import("../src/experience/bots/screens/bots/wallMake.js");
const { insertCard } = await import("../src/experience/bots/ask.js");

type Any = Record<string, unknown>;
type Client = "phone" | "desktop";
const ALL = { has: () => true } as unknown as Set<string>;
const PLAIN = new Set(["BotsKit"]);
const LOOK = { color: "#0a0a0a" };
const isObj = (v: unknown): v is Any => !!v && typeof v === "object" && !Array.isArray(v);
const ctx = (client: Client, can = ALL) => ctxFor("bots.talk", client, sampleLive(), { can });

const PEOPLE = {
  active: "me", me: { ref: "me", name: "Aanya", gender: "female", line: "13 July 1994", ready: true, sharedIn: ["s1"] },
  others: [{ ref: "p1", name: "Mom", gender: "female", line: "2 March 1966", ready: true, sharedIn: [] }, { ref: "p2", name: "Dev", gender: null, line: null, ready: true, sharedIn: [] }],
  shared: [{ ref: "x1", name: "Kabir", by: "Kabir", space: "Family", ready: true }], spaces: [{ id: "s1", name: "Family" }],
} as unknown as Parameters<typeof peopleCard>[1];
const ABOUT = { due: true, username: "aanya", name: "Aanya", source: "saved", via: "google", gender: "female", botName: "" } as unknown as Parameters<typeof aboutCard>[1];

const page = async (screenId: string, client: Client, api: Any, params: Record<string, string> = {}): Promise<Node[]> =>
  [(await buildBotsScreen({ screenId, client, tzOffsetMinutes: IST, user: { id: "u1", name: "Aanya" }, can: ALL, desk: { pages: false, notes: false }, params }, fakeDeps({ api }))).root!];

/** Each card over a page, by the label it carries, and how to draw it. A new one is added here, or the test below says so. */
const CARDS: Record<string, (client: Client) => Node[] | Promise<Node[]>> = {
  "About you": (c) => aboutCard(ctx(c), ABOUT),
  "Terms and privacy": (c) => aiConsentCard(ctx(c), { agreed: false }),
  "Set up Keylessbord": (c) => arrivalCard(ctx(c)),
  "Chamen": (c) => oracleCards(ctx(c), { about: { ...ABOUT!, gender: "", source: "provider" } as never }, LOOK),
  "Chamen's people": (c) => [peopleCard(ctx(c), PEOPLE, LOOK)],
  "Add someone": (c) => [addCards(ctx(c), LOOK)],
  "Make your bot for the Wall": (c) => wallMakeCard(ctx(c)).overlay,
  "Insert a photo or a file": (c) => insertCard(ctx(c), "ask"),
  "Add a person": (c) => page("bots.talk", c, TALK_API as Any),
  "Your chats": (c) => page("bots.talk", c, TALK_API as Any),
  "Tell us what went wrong": (c) => page("bots.report", c, {
    "GET /v1/botsapp/bots/reports/preview?kind=answer&id=t1": { kind: "answer", what: "An answer", text: "It lands at 9.", person: { userId: null, name: "Nudj", blockedByYou: false }, reasons: [] },
  }, { kind: "answer", id: "t1", text: "It lands at 9.", bot: "Nudj" }),
};
const overlays = (roots: Node[]) => roots.flatMap((r) => walk(r)).filter((n) => n.type === "BotCard" && n.props?.overlay === true);
async function card(label: string, client: Client): Promise<Node> {
  const roots = await CARDS[label]!(client);
  const found = overlays(roots).filter((n) => n.props?.label === label);
  expect(found, `${label} on ${client}`).toHaveLength(1);
  return found[0]!;
}

/** The state paths that take this card away, and the actions that leave its page or fetch it again (which draws it shut). */
const LEAVES = new Set(["navigateBack", "navigate", "refresh"]);
const SHUTS = new Set(["insert", "addingPerson", "pp_open", "ap_open", "talkChatsOpen", "permitClosed", "aboutClosed", "aiClosed", "aiLater", "wClosed"]);
const takesAway = (a: unknown): boolean => {
  if (Array.isArray(a)) return a.some(takesAway);
  if (!isObj(a)) return false;
  if (LEAVES.has(String(a.kind)) || (a.kind === "setState" && SHUTS.has(String(a.path)))) return true;
  return a.kind === "sequence" && takesAway(a.actions);
};
/** Every toast in an action that is fired with the card still up. */
function hidden(a: unknown, going = false, out: string[] = []): string[] {
  if (Array.isArray(a)) { for (const x of a) hidden(x, going, out); return out; }
  if (!isObj(a)) return out;
  if (a.kind === "toast" && !going) out.push(String(a.message));
  const now = going || (a.kind === "sequence" && takesAway(a.actions));
  for (const [k, v] of Object.entries(a)) if (isObj(v) || Array.isArray(v)) hidden(v, k === "onSuccess" || k === "onError" ? going : now, out);
  return out;
}
const said = (n: Node): Array<{ path: string; value: string }> => {
  const out: Array<{ path: string; value: string }> = [];
  const visit = (v: unknown): void => {
    if (Array.isArray(v)) return v.forEach(visit);
    if (!isObj(v)) return;
    if (v.kind === "setState" && /(^|_|[a-z])[sS]aid(\.\w+)?\.text$/.test(String(v.path)) && v.value) out.push({ path: String(v.path), value: String(v.value) });
    Object.values(v).forEach(visit);
  };
  visit(n);
  return out;
};
const HOSTS = Object.keys(CARDS);
/** The cards where something can go wrong while they are up. */
const SAY = HOSTS.filter((l) => !["Set up Keylessbord", "Your chats"].includes(l));

describe("a card over the page", () => {
  it("is on the list above, so a new one is held to this too", () => {
    const files = execFileSync("grep", ["-rl", "overlay: true", "src/experience", "--include=*.ts"], { encoding: "utf8" }).trim().split("\n");
    const drawn = files.reduce((n, f) => n + readFileSync(f, "utf8").split("overlay: true").length - 1, 0);
    expect(drawn).toBe(HOSTS.length);
  });

  for (const client of ["phone", "desktop"] as const) {
    it.each(HOSTS)(`%s (${client}) fires no toast while it is up`, async (label) => {
      const c = await card(label, client);
      expect(walk(c).flatMap((n) => Object.values(n.on ?? {}).flatMap((a) => hidden(a)))).toEqual([]);
    });

    it.each(SAY)(`%s (${client}) says it in the card, in a line that is there for every place it writes to`, async (label) => {
      const c = await card(label, client);
      const words = said(c);
      expect(words.length).toBeGreaterThan(0);
      const lines = new Set(walk(c).filter((n) => n.type === "Text").map((n) => (n.bind as Any | undefined)?.content));
      for (const w of words) expect(lines, w.path).toContain(w.path);
      expect(lintTree(c)).toEqual([]);
    });
  }

  it("the ones that go wrong say it, and a server's own reason comes first where there is one", async () => {
    const all = async (label: string) => said(await card(label, "phone")).map((w) => w.value);
    expect(await all("About you")).toEqual(expect.arrayContaining(["That username is taken, or you changed it recently. Try another.", "Couldn't save that. Try again."]));
    expect(await all("Terms and privacy")).toContain("Couldn't save that. Try again.");
    expect(await all("Chamen")).toEqual(expect.arrayContaining(["That date doesn't exist. Check the day and the month.", "Add your name and pick one."]));
    expect(await all("Add someone")).toEqual(expect.arrayContaining(["Add their name.", "Couldn't add them. Check the date and the place."]));
    expect(await all("Add a person")).toEqual(expect.arrayContaining(["$state.lastError.message", "Type their username first"]));
    expect(await all("Insert a photo or a file")).toContain("$event");
    expect(await all("Tell us what went wrong")).toContain("Couldn't send that. Try again.");
  });

  it("each of Chamen's people has a line of its own, so it shows beside the row that was pressed", async () => {
    const paths = new Set(said(await card("Chamen's people", "phone")).map((w) => w.path));
    expect([...paths].sort()).toEqual(["pp_said.me.text", "pp_said.o0.text", "pp_said.o1.text", "pp_said.s0.text"]);
  });

  it("a build without the living card shows the same line in its plain one", () => {
    const plain = [...aboutCard(ctx("phone", PLAIN), ABOUT), ...aiConsentCard(ctx("phone", PLAIN), { agreed: false })];
    const lines = plain.flatMap((n) => walk(n)).map((n) => (n.bind as Any | undefined)?.content);
    expect(lines).toEqual(expect.arrayContaining(["aboutSaid.text", "aiSaid.text"]));
  });

  it("what it says is translated, as a toast's words are", async () => {
    const root = { type: "Stack", children: [...await CARDS["About you"]!("phone"), ...await CARDS["Make your bot for the Wall"]!("phone"), ...await CARDS["Chamen"]!("phone")] };
    await localize({ title: "Hello", root } as never, "ml");
    const asked = sent.join("\n");
    for (const s of ["That username is taken, or you changed it recently.", "s free first.", "That date doesn"]) expect(asked).toContain(s);
  });
});
