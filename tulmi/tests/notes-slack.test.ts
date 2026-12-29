/**
 * NOTES IN SLACK (src/notes/slack.ts, routes/notesSlack.ts, screens/noteSlack.ts), with a fake Slack: only an address of Slack's own is taken,
 * tried before it is kept and never given back; a note goes there as its title, summary, decisions and to-dos (in the language it is shown in:
 * notes-translate.test.ts), never its transcript; every note by itself only for who asked; an address that is gone says so; "Add to Slack" is there with the app's keys;
 * and each page and button is drawn by the shipped apps.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";

vi.hoisted(() => {
  process.env.OPENROUTER_API_KEY = "k"; process.env.GROQ_API_KEY = "k"; process.env.DEV_SKIP_AUTH = "true"; process.env.NODE_ENV = "test";
  process.env.MEDIA_DIR = "/tmp/tailzu-test-media"; process.env.CONNECTOR_TOKEN_KEY = Buffer.alloc(32, 7).toString("base64");
  process.env.SLACK_CLIENT_ID = "c1"; process.env.SLACK_CLIENT_SECRET = "s1"; process.env.PUBLIC_ORIGIN = "https://api.test";
});

const { resetSlackForTests, setSlackFetch, slackMessage } = await import("../src/notes/slack.js");
const { noteReady } = await import("../src/notes/ready.js");
const { getNote, resetNotesForTests, updateNote } = await import("../src/notes/store.js");
const { buildApp } = await import("../src/server.js");
const { buildBotsScreen } = await import("../src/experience/bots/index.js");
const { fakeDeps, IST } = await import("./support/fixtures.js");
const { lintTree, walk } = await import("./support/lint.js");
type Node = import("../../shared/types/sdui.js").Node;
type Note = import("../../shared/types/api.js").Note;

/** Shaped like Slack's, and plainly nobody's. */
const ADDRESS = `https://hooks.slack.com/services/${"T".repeat(9)}/${"B".repeat(9)}/${"x".repeat(24)}`;
const slack = { posts: [] as Array<{ url: string; body: any }>, status: 200, oauth: null as unknown };

let app: FastifyInstance;
beforeAll(async () => { app = await buildApp(); await app.ready(); });
afterAll(async () => { await app.close(); });
beforeEach(() => {
  resetNotesForTests(); resetSlackForTests();
  Object.assign(slack, { posts: [], status: 200, oauth: null });
  setSlackFetch(async (url, init) => {
    if (url.includes("/api/oauth")) { slack.posts.push({ url, body: String(init?.body) }); return new Response(JSON.stringify(slack.oauth), { status: 200 }); }
    slack.posts.push({ url, body: JSON.parse(String(init?.body)) });
    return new Response(slack.status === 200 ? "ok" : "no_service", { status: slack.status });
  });
});

const call = (method: "GET" | "POST" | "PUT" | "DELETE", url: string, payload?: Record<string, unknown>) => app.inject({ method, url, ...(payload ? { payload } : {}) });
const CALLER = "dev-user";
async function ready(o: Partial<Note> = {}): Promise<Note> {
  const id = (await call("POST", "/v1/notes")).json().note.id as string;
  const n = await updateNote({ id: CALLER }, id, (x) => ({
    ...x, status: "ready", organised: true, durationSeconds: 1_800, title: "Salon <app>", summary: "Slots & deposits.", people: [{ label: "Speaker 1", name: "Kavya" }],
    highlights: [{ speaker: "Speaker 1", text: "Weekends are full." }], decisions: ["Deposit is ₹200"],
    todos: [{ id: "t1", text: "Send the deck", who: "Speaker 1", when: "by Friday", done: false }, { id: "t2", text: "Book the hall", done: true }],
    transcript: [{ at: 1, speaker: "Speaker 1", text: "a secret thing said aloud" }], ...o,
  }));
  expect(n, "the test server's caller").not.toBeNull();
  return n!;
}

describe("connecting", () => {
  it("takes only an address of Slack's own, tries it first, and never gives it back", async () => {
    for (const address of ["http://hooks.slack.com/services/T/B/x", "https://hooks.slack.com.evil.test/services/TTTTTTTTT/BBBBBBBBB/xxxxxxxxxxxx", "https://example.com", ""]) {
      expect((await call("PUT", "/v1/notes/slack", { address })).statusCode).toBe(400);
    }
    expect(slack.posts).toHaveLength(0);
    slack.status = 404;
    expect((await call("PUT", "/v1/notes/slack", { address: ADDRESS })).json().code).toBe("slack_gone");
    expect((await call("GET", "/v1/notes/slack")).json().link).toBeNull();
    slack.status = 200;
    const res = await call("PUT", "/v1/notes/slack", { address: ` ${ADDRESS} ` });
    expect(res.json()).toEqual({ link: { channel: "", team: "", byItself: false } });
    const read = await call("GET", "/v1/notes/slack");
    expect(read.json()).toEqual({ on: true, oneTap: true, link: { channel: "", team: "", byItself: false } });
    expect(res.body + read.body).not.toContain("hooks.slack.com");
  });

  it("Add to Slack: their own page, and back with the channel they picked", async () => {
    const { authorizeUrl } = (await call("POST", "/v1/notes/slack/connect", {})).json() as { authorizeUrl: string };
    const u = new URL(authorizeUrl);
    expect(u.origin + u.pathname).toBe("https://slack.com/oauth/v2/authorize");
    expect(Object.fromEntries(u.searchParams)).toMatchObject({ client_id: "c1", scope: "incoming-webhook", redirect_uri: "https://api.test/v1/notes/slack/callback" });
    slack.oauth = { ok: true, team: { name: "Leaf & Co" }, incoming_webhook: { url: ADDRESS, channel: "#notes" } };
    const back = await call("GET", `/v1/notes/slack/callback?code=abc&state=${encodeURIComponent(u.searchParams.get("state")!)}`);
    expect(back.statusCode).toBe(200);
    expect(back.body).toContain("#notes");
    expect((await call("GET", "/v1/notes/slack")).json().link).toEqual({ channel: "#notes", team: "Leaf & Co", byItself: false });
    // A made-up state connects nothing.
    expect((await call("GET", "/v1/notes/slack/callback?code=abc&state=nope")).statusCode).toBe(400);
    expect((await call("GET", "/v1/notes/slack/callback?error=access_denied")).body).toContain("Nothing was connected");
  });

  it("is forgotten when disconnected", async () => {
    await call("PUT", "/v1/notes/slack", { address: ADDRESS });
    await call("DELETE", "/v1/notes/slack");
    expect((await call("GET", "/v1/notes/slack")).json().link).toBeNull();
    expect((await call("POST", `/v1/notes/${(await ready()).id}/slack`, {})).json().code).toBe("not_connected");
  });
});

describe("the message", () => {
  it("is the title, the summary, the decisions and the to-dos, and never the transcript", async () => {
    await call("PUT", "/v1/notes/slack", { address: ADDRESS });
    const n = await ready();
    expect((await call("POST", `/v1/notes/${n.id}/slack`, {})).statusCode).toBe(200);
    const { url, body } = slack.posts.at(-1)!;
    expect(url).toBe(ADDRESS);
    const all = body.blocks.map((b: any) => b.text?.text ?? b.elements[0].text).join("\n");
    expect(all).toBe([
      "Salon <app>", "30 min · Kavya", "Slots &amp; deposits.", "*Decisions*", "• Deposit is ₹200", "*To-dos*", "☐ Send the deck (Kavya, by Friday)", "☑ Book the hall",
    ].join("\n"));
    expect(JSON.stringify(body)).not.toContain("secret thing");
  });

  it("stays inside Slack's sizes", async () => {
    const n = await ready({ decisions: Array.from({ length: 12 }, (_, i) => `${i} ${"long ".repeat(120)}`) });
    for (const b of slackMessage(n).blocks as Array<{ text?: { text: string } }>) expect((b.text?.text ?? "").length).toBeLessThanOrEqual(3_000);
    expect(JSON.stringify(slackMessage(n))).toContain("more");
    const plain = slackMessage({ ...n, decisions: [], todos: [], title: "x".repeat(400) });
    expect(plain.text).toHaveLength(150);
    expect(JSON.stringify(plain)).toContain("What was said");
  });

  it("a note not ready is not sent, and an address that is gone says so", async () => {
    await call("PUT", "/v1/notes/slack", { address: ADDRESS });
    const raw = (await call("POST", "/v1/notes")).json().note.id as string;
    expect((await call("POST", `/v1/notes/${raw}/slack`, {})).json().code).toBe("not_ready");
    slack.status = 410;
    const r = await call("POST", `/v1/notes/${(await ready()).id}/slack`, {});
    expect([r.statusCode, r.json().code]).toEqual([409, "slack_gone"]);
  });
});

describe("every note by itself", () => {
  it("goes only for who switched it on", async () => {
    await call("PUT", "/v1/notes/slack", { address: ADDRESS });
    const n = await ready();
    const before = slack.posts.length;
    noteReady(CALLER, n);
    await new Promise((r) => setTimeout(r, 20));
    expect(slack.posts).toHaveLength(before);
    expect((await call("PUT", "/v1/notes/slack", { byItself: true })).json().link.byItself).toBe(true);
    noteReady(CALLER, n);
    noteReady("someone-else", n);
    await vi.waitFor(() => expect(slack.posts).toHaveLength(before + 1));
    expect((await getNote({ id: CALLER }, n.id))!.title).toBe("Salon <app>");
  });
});

describe("the pages", () => {
  const texts = (n: Node): string[] => walk(n).filter((x) => x.type === "Text").map((x) => String(x.props?.content));
  const draw = (screenId: string, client: "phone" | "desktop", api: Record<string, unknown>) => buildBotsScreen({
    screenId, client, params: { id: "n1" }, tzOffsetMinutes: IST, user: { id: "u1", name: "Aanya" }, can: new Set(["BotsKit"]),
    desk: { pages: client === "desktop", notes: client === "desktop" },
  }, fakeDeps({ api }));
  const link = { channel: "#notes", team: "Leaf & Co", byItself: true };

  it.each(["phone", "desktop"] as const)("connect, and connected, on the %s", async (client) => {
    const paste = await draw("bots.note.slack", client, { "GET /v1/notes/slack": { on: true, oneTap: false, link: null } });
    expect(lintTree(paste.root!)).toEqual([]);
    expect(texts(paste.root!)).toEqual(expect.arrayContaining(["Connect", "Open Slack's page"]));
    const tap = await draw("bots.note.slack", client, { "GET /v1/notes/slack": { on: true, oneTap: true, link: null } });
    expect(lintTree(tap.root!)).toEqual([]);
    expect(texts(tap.root!)).toContain("Add to Slack");
    const done = await draw("bots.note.slack", client, { "GET /v1/notes/slack": { on: true, oneTap: true, link } });
    expect(lintTree(done.root!)).toEqual([]);
    expect(texts(done.root!)).toEqual(expect.arrayContaining(["Send every note by itself", "Disconnect Slack"]));
    expect((done as unknown as { state: Record<string, unknown> }).state).toMatchObject({ sl_auto: true });
  });

  it("the note's button sends when connected, leads to the page when not, and is not there when Slack can't be connected", async () => {
    const note = await ready();
    const has = async (slackAnswer: unknown) => {
      const s = await draw("bots.note", "phone", { "GET /v1/notes/n1": { note }, ...(slackAnswer ? { "GET /v1/notes/slack": slackAnswer } : {}) });
      return { shown: texts(s.root!).includes("Send to Slack"), json: JSON.stringify(s.root) };
    };
    expect(await has({ on: true, oneTap: false, link })).toMatchObject({ shown: true, json: expect.stringContaining(`/v1/notes/${note.id}/slack`) });
    const none = await has({ on: true, oneTap: false, link: null });
    expect(none.shown).toBe(true);
    expect(none.json).toContain('"screenId":"bots.note.slack"');
    expect((await has({ on: false, oneTap: false, link: null })).shown).toBe(false);
    expect((await has(null)).shown).toBe(false);
  });
});
