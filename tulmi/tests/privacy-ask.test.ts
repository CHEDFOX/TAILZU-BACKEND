import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";

process.env.OPENROUTER_API_KEY = "k";
process.env.OPENAI_API_KEY = "k";
process.env.GROQ_API_KEY = "k";
process.env.STT_PROVIDER = "openai";
process.env.DEV_SKIP_AUTH = "true";
process.env.MEDIA_DIR = "/tmp/tailzu-test-media";
process.env.NODE_ENV = "test";
// No published site: /privacy serves this repo's copy of the policy.
process.env.SITE_DIR = "/tmp/tailzu-test-no-site";

// eslint-disable-next-line import/first
import { PRIVACY_POLICY_EFFECTIVE, PRIVACY_POLICY_HTML } from "../src/routes/site/policies/privacy.js";
// eslint-disable-next-line import/first
import { PROVIDERS_HTML } from "../src/routes/site/policies/providers.js";
// eslint-disable-next-line import/first
import { APP_KNOB_FLAGS } from "../src/experience/appKnobsData.js";
// eslint-disable-next-line import/first
import { getConfig } from "../src/config.js";
// eslint-disable-next-line import/first
import { modelLadder, visionLadder } from "../src/agent/llm.js";
// eslint-disable-next-line import/first
import { readStepRequest } from "../src/agent/protocol.js";
// eslint-disable-next-line import/first
import { sensitiveApp } from "../src/pipeline/sensitive.js";
// eslint-disable-next-line import/first
import { buildApp } from "../src/server.js";
// eslint-disable-next-line import/first
import { ALWAYS_ON, CATALOG } from "../src/connectors/catalog.js";
import { API_SPECS } from "../src/connectors/rest/apps/index.js";
// eslint-disable-next-line import/first
import { RESULT_MAX } from "../src/connectors/client.js";
// eslint-disable-next-line import/first
import { EventSink } from "../src/agent/protocol.js";
// eslint-disable-next-line import/first
import { MemoryRunStore, RunLedger, SWEEP_TIMES } from "../src/runs/index.js";

/**
 * THE PRIVACY POLICY'S ASK SECTION (permissions-spec §3).
 *
 * The permission cards only ask to see; this section is where what is read,
 * what is sent, what never is, where a picture goes and how to stop it are
 * said whole. Every claim in it is held to the code here where the backend
 * can see the code: a change to the models, the wire or the refusals that
 * makes the policy untrue fails this file, and the policy is changed with it.
 */

const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&rarr;/g, "→").replace(/\s+/g, " ").replace(/ ([,.;:)])/g, "$1");
const policy = text(PRIVACY_POLICY_HTML);
/** Service providers (/privacy/providers): part of the policy, and where each provider is named. */
const providers = text(PROVIDERS_HTML);
const ask = policy.slice(policy.indexOf("10. Ask, on the desktop app"), policy.indexOf("11. Google apps you connect"));
const google = policy.slice(policy.indexOf("11. Google apps you connect"), policy.indexOf("12. Xode and GitHub"));

describe("the policy's date and shape", () => {
  it("is effective from the day the Google apps and the other connected apps were written in", () => {
    expect(PRIVACY_POLICY_EFFECTIVE).toBe("December 13, 2026");
    expect(PRIVACY_POLICY_HTML).toContain("Effective: December 13, 2026");
  });

  it("numbers its sections 1 to 17, once each, in order", () => {
    const nums = [...PRIVACY_POLICY_HTML.matchAll(/<h2(?: id="[a-z-]+")?>(\d+)\. /g)].map((m) => Number(m[1]));
    expect(nums).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17]);
    const subs = [...PRIVACY_POLICY_HTML.matchAll(/<h3>10\.(\d) /g)].map((m) => Number(m[1]));
    expect(subs).toEqual([1, 2, 3, 4, 5, 6]);
    const xode = [...PRIVACY_POLICY_HTML.matchAll(/<h3(?: id="[a-z-]+")?>12\.(\d) /g)].map((m) => Number(m[1]));
    expect(xode).toEqual([1, 2, 3, 4, 5, 6, 7]);
    const google = [...PRIVACY_POLICY_HTML.matchAll(/<h3>11\.(\d) /g)].map((m) => Number(m[1]));
    expect(google).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it("points the advertising identifier at the advertising section", () => {
    expect(policy).toMatch(/one of our ads \(see 1\.6\)/);
  });

  it("says, with the terms, that deleting an account waits 7 days, stops the bots, and can be kept until then", async () => {
    const { TERMS_HTML, TERMS_EFFECTIVE } = await import("../src/routes/site/policies/terms.js");
    const terms = text(TERMS_HTML);
    expect(TERMS_EFFECTIVE).toBe("December 13, 2026");
    for (const words of [policy, terms]) {
      expect(words).toContain("7 days");
      expect(words).toContain("your bots stop working");
      expect(words).toContain("Keep my account");
    }
    expect(terms).not.toMatch(/It removes the account, the personality it learned, and the usage history, and it cannot be undone/);
    expect(policy).not.toContain("retained until you request deletion");
  });
});

describe("what Ask reads, sends and never sends", () => {
  it("says what it reads on the computer", () => {
    expect(ask).toContain("through the system's accessibility interface");
    expect(ask).toContain("read into lines of text by your computer's own text recognition");
    expect(ask).toContain("Accessibility permission");
    expect(ask).toContain("Screen Recording permission");
  });

  it("says what it sends: a text list with rough positions, what was said, and one picture only when needed", () => {
    expect(ask).toContain("A text list of what is on the screen");
    expect(ask).toContain("a rough position (top left, centre, bottom right and so on)");
    expect(ask).toContain("the lines of text read off the window's pixels");
    expect(ask).toContain("What you said");
    expect(ask).toContain("One picture, only when a question needs it");
    expect(ask).toContain("Looking when it's needed is on from the start");
    expect(ask).toContain("Allow once, Always for that app");
    expect(ask).toContain("Not now");
  });

  it("says what never goes", () => {
    expect(ask).toContain("The window's title, beyond a browser's site name");
    expect(ask).toContain("Exact positions of anything on your screen");
    expect(ask).toContain("nothing in a password field; nothing in a browser's address bar, where Ask finds one;");
    expect(ask).toContain(`the part of a web address after "?" or "#"`);
    expect(ask).toContain("Private (incognito) windows.");
    expect(ask).toContain("Nothing from a private window is kept after your request is answered");
    expect(ask).not.toContain("Anything from a private window or a sensitive app");
    expect(ask).toContain("banking, payments, investing or crypto, tax, health, insurance, a wallet or a password manager");
  });

  it("does not promise more than the code keeps back", () => {
    // A browser's tabs are named with their pages' titles, and the tree's
    // tabs are sent like any other element (only a window's own label is
    // dropped): "window titles never leave" was not true of the tab that
    // repeats it.
    expect(ask).not.toMatch(/Window titles/);
    expect(ask).toContain("even where one of them repeats the title");
    const read = readStepRequest({
      runId: "run-123", step: 0, platform: "mac", app: "Chrome: Gmail", utterance: "what is this",
      screen: { elements: [{ id: "e1", role: "tab", label: "Inbox (3) - Gmail", region: "t" }] },
    }, { maxElements: 250, screenMaxChars: 24_000 });
    expect(JSON.stringify(read)).toContain("Inbox (3) - Gmail");
    // An answer "on your computer" still had its words streamed to be
    // transcribed: it was never "nothing sent at all".
    expect(ask).not.toContain("nothing is sent at all");
    expect(ask).toContain("your words still go to be turned into text (see 10.2), but nothing from your screen is sent");
    // The Mac's two permissions each stop one way of reading, not Ask as a
    // whole: with Screen Recording alone it still reads the window's text
    // off its pixels.
    expect(ask).toContain("with both off, it reads nothing on your screen");
    // The crop is cut below the chrome Ask finds; it cannot promise more.
    expect(ask).toContain("where it finds them");
  });

  it("and the wire does what it says: no window title, no address bar, no query or fragment", () => {
    const read = readStepRequest({
      runId: "run-123", step: 0, platform: "mac", app: "Chrome: Gmail", utterance: "what is this",
      screen: {
        elements: [
          { id: "e1", role: "window", label: "Q3 budget - Confidential", value: "/Users/me/q3.xlsx", region: "t" },
          { id: "e2", role: "field", label: "Address and search bar", value: "mail.google.com/mail/u/0?tok=SECRET", region: "t" },
          { id: "e3", role: "link", label: "https://x.example/reset?token=SECRET#frag", region: "c" },
          { id: "o1", role: "text", label: "see https://x.example/a?code=SECRET", region: "b" },
        ],
      },
    }, { maxElements: 250, screenMaxChars: 24_000 });
    expect("req" in read).toBe(true);
    const sent = JSON.stringify(read);
    expect(sent).not.toContain("SECRET");
    expect(sent).not.toContain("Confidential");
    expect(sent).not.toContain("q3.xlsx");
    expect(sent).toContain("https://x.example/reset");
    // Only the rough position, one of nine.
    for (const el of (read as { req: { screen: { elements: Array<{ region?: string }> } } }).req.screen.elements) {
      if (el.region) expect(["tl", "t", "tr", "l", "c", "r", "bl", "b", "br"]).toContain(el.region);
    }
  });

  it("and the server refuses the apps it names", () => {
    for (const app of ["Chase", "HDFC Bank", "1Password", "Robinhood", "Chrome: MyChart Health", "HMRC", "Chrome: tax return"]) {
      expect(sensitiveApp(app), app).toBe(true);
    }
  });

  it("the picture's size is the desktop's default", () => {
    expect(APP_KNOB_FLAGS["desktop.agent.pictureMaxSide"]).toBe(1024);
    expect(ask).toContain("no more than 1,024 pixels on its longer side by default");
  });
});

describe("where a picture goes, and what is kept", () => {
  it("names the picture path's models as the config sends to them", () => {
    const cfg = getConfig();
    const ladder = visionLadder(false);
    expect(ladder[0]).toMatch(/^google\//);
    expect(ladder[1]).toMatch(/^anthropic\//);
    expect(ladder.at(-1)).toBe(cfg.CLEANUP_MODEL);
    expect(visionLadder(true)[0]).toMatch(/^google\//);
    // The policy says it in general terms; Service providers (part of it) names who does what.
    expect(ask).toContain("to the AI model that answers the question, from our AI service providers, with a second and a third model ready if the first fails");
    expect(providers).toContain("Gemini answers a question that comes with a picture of part of your screen");
    expect(providers).toContain("Claude answers either kind when the first model cannot");
    // The last rung is skipped when it is a model already tried (no model twice).
    const ladderLen = new Set([cfg.AGENT_VISION_MODEL, ...cfg.AGENT_VISION_FALLBACK_MODELS.split(",").map((m) => m.trim()).filter(Boolean), cfg.CLEANUP_MODEL]).size;
    expect(ladder).toHaveLength(ladderLen);
  });

  it("lists Ask's processors in Service providers, which Section 3 links to as part of the policy", () => {
    const s3 = policy.slice(policy.indexOf("3. Service providers we use"), policy.indexOf("4. Data retention"));
    expect(PRIVACY_POLICY_HTML).toContain('href="/privacy/providers"');
    expect(s3).toContain("which is part of this policy");
    const list = providers.slice(providers.indexOf("Ask, on the desktop app"));
    for (const name of ["OpenRouter", "OpenAI", "Google", "Anthropic"]) expect(list).toContain(name);
    // The text path's first model is OpenAI's, its fallback Anthropic's, and
    // the refinement model is its last rung, as it writes Ask's text.
    expect(modelLadder()[0]).toMatch(/^openai\//);
    expect(modelLadder()[1]).toMatch(/^anthropic\//);
    expect(modelLadder().at(-1)).toBe(getConfig().CLEANUP_MODEL);
    expect(list).toContain("The models under Language refinement above write and rewrite text for Ask");
    // OpenRouter, not Tailzu, picks who serves a model.
    expect(list).toContain("OpenRouter chooses which provider serves that model");
  });

  it("says the picture is not stored and not logged, and how to turn it off", () => {
    expect(ask).toContain("X0 Bot does not store the picture and does not log it.");
    expect(policy).toContain("Ask: what it reads off your screen, and any picture it sends, is not stored.");
    expect(ask).toContain("10.5 On from the start, and how to turn it off");
    expect(ask).toContain(`"Pictures sent without asking" → "Ask again for all of them"`);
    expect(ask).not.toContain("Unlock everything");
    expect(ask).toContain("System Settings → Privacy & Security");
  });
});

/**
 * THE GOOGLE SECTION (Google API Services User Data Policy, Limited Use).
 *
 * Google's review reads the policy linked on the consent screen: it must say
 * what Google data is read, how it is used, kept, shared and deleted, and
 * carry the Limited Use statement. The claims that rest on the catalog and the
 * planner are checked against them here.
 */
describe("the Google apps section", () => {
  const googleApps = CATALOG.filter((c) => c.provider === "google");

  it("carries the Limited Use statement, with its link", () => {
    expect(google).toContain("X0 Bot's use and transfer of information received from Google APIs to any other app will adhere to the Google API Services User Data Policy, including the Limited Use requirements.");
    expect(PRIVACY_POLICY_HTML).toContain(`<a href="https://developers.google.com/terms/api-services-user-data-policy">Google API Services User Data Policy</a>`);
    expect(google).toContain("X0 Bot uses your Google data only to do what you asked, when you ask.");
    expect(google).toContain("We never sell it.");
    expect(google).toContain("We never use it for advertising");
    expect(google).toContain("X0 Bot does not use it to create, train or improve AI or machine-learning models.");
    expect(google).toContain("No one at X0 Bot reads it, unless you ask us to");
  });

  it("names every Google app the catalog can connect, and no other", () => {
    expect(googleApps.map((c) => c.id).sort()).toEqual([
      "google-calendar", "google-classroom", "google-docs", "google-forms", "google-sheets", "google-tasks",
    ]);
    for (const c of googleApps) expect(google, c.id).toContain(`${c.name} —`);
  });

  it("says Classroom only reads, and Docs, Sheets and Forms reach only X0 Bot's own files, as their scopes allow", () => {
    const scopes = (id: string) => CATALOG.find((c) => c.id === id)!.scopes!;
    expect(scopes("google-classroom").every((s) => s.endsWith(".readonly"))).toBe(true);
    expect(google).toContain("Google Classroom — only reads");
    for (const id of ["google-docs", "google-sheets", "google-forms"]) {
      expect(scopes(id), id).toEqual(["https://www.googleapis.com/auth/drive.file"]);
    }
    expect(google).toContain("Google lets it reach only the files X0 Bot made, never the rest of your Drive.");
    expect(google).toContain("Google lets it reach only the sheets X0 Bot made.");
    expect(google).toContain("Google lets it reach only the forms X0 Bot made.");
  });

  it("says YouTube's search needs no sign-in, and your YouTube account is its own app with only the tools it says", () => {
    const yt = ALWAYS_ON.find((c) => c.id === "youtube")!;
    expect(yt.auth).toBe("none");
    expect(yt.scopes).toBeUndefined();
    expect(google).toContain("Searching YouTube needs no sign-in.");
    expect(google).toContain("it sends only the words to search for to Google's YouTube Data API, with X0 Bot's own key");
    // The account app: reads playlists, likes and subscriptions, and adds to a playlist; nothing else.
    const tools = API_SPECS["youtube-account"]!.tools.map((t) => t.name).sort();
    expect(tools).toEqual(["add_to_playlist", "list_liked_videos", "list_my_playlists", "list_playlist", "list_subscriptions"]);
    expect(google).toContain("It adds a video to one of your playlists when you ask. It does not upload, delete, like, comment or subscribe.");
  });

  it("says Gmail reads and drafts but never sends, and Maps is a hand-off, as the catalog has them", () => {
    for (const id of ["email-handoff", "maps"]) {
      const h = ALWAYS_ON.find((c) => c.id === id)!;
      expect(h.auth, id).toBe("none");
      expect(h.scopes, id).toBeUndefined();
    }
    // Google's Gmail server without send, reply and forward (/mcp/v1self), and only read + compose asked.
    const gmail = CATALOG.find((c) => c.id === "gmail")!;
    expect(gmail.url).toBe("https://gmailmcp.googleapis.com/mcp/v1self");
    expect(gmail.scopes).toEqual(["https://www.googleapis.com/auth/gmail.readonly", "https://www.googleapis.com/auth/gmail.compose"]);
    expect(google).toContain("It cannot send, reply to or forward an email: X0 Bot's connection to Gmail has no way to.");
    expect(google).toContain("it opens Gmail's own compose window with the email written, for you to check and send yourself; it never sends one for you.");
    expect(google).toContain("Google Maps is not a connected app");
    // Contacts only reads.
    expect(CATALOG.find((c) => c.id === "google-contacts")!.scopes).toEqual(["https://www.googleapis.com/auth/contacts.readonly", "https://www.googleapis.com/auth/userinfo.profile"]);
    expect(google).toContain("Google Contacts — only reads");
  });

  it("names every Google app a person can connect", () => {
    const names = CATALOG.filter((c) => (c.scopes ?? []).some((x) => x.startsWith("https://www.googleapis.com/auth/"))).map((c) => c.name.replace(/ \(your account\)$/, ""));
    for (const n of names) expect(google, n).toContain(n.replace(/^YouTube$/, "your YouTube account"));
  });

  it("says which Google apps are revoked at Google on disconnect, as the code does", () => {
    // Only provider "google" apps revoke there (routes/connectors/connectors.ts); the MCP ones and the Google API specs do not.
    const google6 = CATALOG.filter((c) => c.provider === "google").map((c) => c.name).sort();
    expect(google6).toEqual(["Google Calendar", "Google Classroom", "Google Docs", "Google Forms", "Google Sheets", "Google Tasks"]);
    for (const id of ["google-meet", "youtube-account"]) expect(API_SPECS[id]!.oauth.revokeUrl, id).toBeUndefined();
    expect(google).toContain("At Google's end, for Google Calendar, Docs, Tasks, Sheets, Forms and Classroom:");
    expect(google).toContain("At Google's end, for Gmail, Drive, Slides, Contacts, Chat, Meet and your YouTube account: disconnecting deletes X0 Bot's access and X0 Bot stops using it, but X0 Bot does not ask Google to revoke the permission.");
  });

  it("names the planner's models as the config sends to them, and the cut on what is read", () => {
    expect(modelLadder()[0]).toMatch(/^openai\//);
    expect(modelLadder()[1]).toMatch(/^anthropic\//);
    expect(modelLadder().at(-1)).toBe(getConfig().CLEANUP_MODEL);
    expect(google).toContain("to the AI model that answers you, from our AI service providers, with a second and a third model ready if the first fails");
    expect(RESULT_MAX).toBe(1500);
    expect(google).toContain("at most 1,500 characters at a time");
    expect(providers).toContain("Google apps you connect (see Section 11)");
  });

  it("says how to disconnect, the last-Google-app rule, and what stays", () => {
    expect(google).toContain("X0 Bot deletes its stored access to that app right away and stops using it.");
    expect(google).toContain("When you disconnect the last of them, X0 Bot also asks Google to revoke it.");
    expect(google).toContain("Until then, Google keeps X0 Bot's permission for every Google app you connected, including the one you just disconnected");
    expect(google).toContain("myaccount.google.com/connections");
    expect(google).toContain("What stays after you disconnect: your Tasks list, the record of actions, and any change still waiting for your OK");
    expect(google).toContain("It does not tell Google, so disconnect your Google apps first");
    expect(policy).toContain("Google apps you connect: what X0 Bot reads in them is not stored, except the details of a change waiting for your OK.");
    expect(google).toContain("Apart from a change waiting for your OK, what X0 Bot reads in your Google apps is used for that one request and not stored");
  });
});

/**
 * THE RECORD OF REQUESTS TO ASK (src/runs). What the policy says it keeps of
 * people's words, for how long, and that it is never Google data, held to
 * the ledger as it runs.
 */
describe("the record of requests to Ask", () => {
  const s4 = policy.slice(policy.indexOf("4. Data retention"), policy.indexOf("5. Your rights"));

  it("says how long each of their words is kept, as the sweep keeps them", () => {
    const day = 24 * 3_600_000;
    expect(SWEEP_TIMES).toMatchObject({ titleMs: 30 * day, retryMs: day, followUpMs: 5 * 60_000 });
    expect(s4).toContain("the first 80 characters of what you asked, for 30 days; your words to try again with, for a day; and a question X0 Bot asks you back, with your request, for five minutes.");
    expect(google).toContain("The first 80 characters of what you asked and how it ended, for 30 days, shown in Activity on the You tab");
    expect(ask).toContain("It holds nothing you said and nothing from your screen.");
    expect(google).toContain("The record X0 Bot keeps of your requests (see 11.4) says how each one went; it never holds your Google data.");
    // Off until it is switched on, once this policy is the one people are shown.
    expect(getConfig().AGENT_RUN_LEDGER).toBe(false);
  });

  it("keeps a phone request's first 80 characters, none of a desktop's, and a question after a Google read only in memory", async () => {
    const store = new MemoryRunStore();
    const ledger = new RunLedger({ store });
    const said = `add a dentist visit on friday at five and remind me the day before ${"please ".repeat(10)}`;
    const phone = ledger.begin({ userId: "u1", runId: "ask_p1", surface: "phone", platform: "ios", step: 0, said });
    new EventSink(() => {}, phone.sink).emit({ t: "done" });
    await phone.end({ path: "model", mode: "do", words: 0, audioSeconds: 0 });
    expect((await store.get("u1", "ask_p1"))!.title).toHaveLength(80);

    const desk = ledger.begin({ userId: "u1", runId: "run_d1", surface: "desktop", platform: "mac", step: 0, said });
    new EventSink(() => {}, desk.sink).emit({ t: "done" });
    await desk.end({ path: "model", mode: "do", words: 0, audioSeconds: 0 });
    expect(await store.get("u1", "run_d1")).toMatchObject({ title: "", said: null, turns: null });

    const read = ledger.begin({ userId: "u1", runId: "ask_p2", surface: "phone", platform: "ios", step: 0, said: "what's my first meeting, and move it" });
    const hub = { resolve: async (_u: string, id: string) => ({ id, name: id }), tools: async () => [{ name: "list_events", inputSchema: {} }], toolRisk: () => "read" };
    const rt = read.watch({ cards: async () => null, use: async () => ({ kind: "result", text: "9:00 Dr Mehra" }), settle: async () => {} }, hub as never);
    await rt.use("ask_p2", "x", { connector: "google-calendar", tool: "list_events", args: {} } as never, { allowWrite: true });
    read.waitForAnswer([{ said: "what's my first meeting, and move it", did: "ASK", note: "Dr Mehra at 9:00. Move it to when?" }]);
    await read.end({ path: "model", mode: "do", words: 0, audioSeconds: 0 });
    expect(JSON.stringify(await store.get("u1", "ask_p2"))).not.toContain("Mehra");
  });
});

describe("served at /privacy", () => {
  let app: FastifyInstance;
  beforeAll(async () => { app = await buildApp(); });
  afterAll(async () => { await app.close(); });

  it("with the Ask and Google sections and the new date", async () => {
    const res = await app.inject({ method: "GET", url: "/privacy" });
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain("<h2>10. Ask, on the desktop app</h2>");
    // The anchor the Google verification pack links to (docs/google-verification.md).
    expect(res.body).toContain(`<h2 id="google-user-data">11. Google apps you connect</h2>`);
    expect(res.body).toContain("including the Limited Use requirements.");
    expect(res.body).toContain("Effective: December 13, 2026");
    const meta = await app.inject({ method: "GET", url: "/policies.json" });
    expect(meta.json().privacy).toEqual({ url: "https://x0bot.com/privacy", effective: "December 13, 2026" });
  });
});

describe("Service providers (/privacy/providers), part of the policy", () => {
  it("names each AI company itself, where the AI permission is, and links to the page that lists every one", () => {
    // App Review 5.1.2(i): the policy must SAY who personal data goes to, not only point at another page (which was a dead link
    // on the live site). So "Who receives it" names them inline, and Service providers still carries what each does and its link.
    const who = policy.slice(policy.indexOf("Who receives it:"), policy.indexOf("Never sent:"));
    for (const name of ["OpenAI", "Anthropic", "Google", "Groq", "Deepgram", "Sarvam AI", "OpenRouter", "DeepSeek"]) {
      expect(who, name).toContain(name);
      expect(providers, name).toContain(name);
    }
    for (const name of ["Gemini", "Claude"]) expect(providers, name).toContain(name);
    expect(who).toContain("each only for its part of the answer");
    expect(PRIVACY_POLICY_HTML).toContain('href="/privacy/providers#ai"');
    expect(providers).toContain("Part of the X0 Bot Privacy Policy");
    expect(providers).toContain("only after you agree in the app");
  });

  // A call from Nudj has two AI parts: the live voice, and the model that decides what is worth a call.
  it("names who holds a call's voice and who routes the model that decides a call", () => {
    const calls = providers.slice(providers.indexOf("Calls from Nudj (see 1.2)"), providers.indexOf("Ask, on the desktop app"));
    expect(calls).toContain("holds the live voice conversation when Nudj calls you");
    expect(calls).toContain("abuse-monitoring logs are kept up to 30 days and not used for training");
    expect(calls).toContain("routes the text model that decides which things on your Plan are worth a call");
    // The policy's own words stay general: the provider, not the company.
    const section = policy.slice(policy.indexOf("Calls from Nudj."), policy.indexOf("Which things Nudj calls about."));
    expect(section).toContain("our realtime voice provider (see Section 3)");
  });
});
