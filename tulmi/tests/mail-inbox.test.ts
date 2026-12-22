/**
 * THE MAIL BOT'S MAILBOX AND A DOMAIN'S ADDRESSES (screens/bots/mailInbox.ts, mailAliases.ts), as Xooteq Mail has them: a folder's
 * conversations under a chip per folder (all mail, the main address's own, each alias's, the system folders) and per domain, a page at a time;
 * one conversation read whole, with what to do with it and the AI's draft a tap away; mail written from any address, by hand or by the AI;
 * every address of a domain with its folder, its name, how the AI answers it and its auto-reply; an alias added and removed on a second yes;
 * rules as sentences. Every tree is drawn by the shipped app (the linter), on the phone and in the window.
 */
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => { process.env.NODE_ENV = "test"; process.env.OPENROUTER_API_KEY = "k"; process.env.GROQ_API_KEY = "k"; process.env.DEV_SKIP_AUTH = "true"; });

type Node = import("../../shared/types/sdui.js").Node;
type ActionSpec = import("../../shared/types/sdui.js").ActionSpec;
const { buildBotsScreen } = await import("../src/experience/bots/index.js");
const { fakeDeps, FIXED_NOW, IST, SAMPLE_BOTS } = await import("../src/experience/bots/fixtures.js");
const { walk, lintTree } = await import("../src/experience/bots/lint.js");

const DRAWS = ["BotsKit", "BotsMotion", "BotBuddy", "BotMoments"];
const B = "/v1/mail/businesses/leaf-co";
const address = (id: number, local: string, o: Record<string, unknown> = {}) => ({ id, email: `${local}@leafandco.in`, label: "", isPrimary: id === 1, aiMode: "draft", displayName: "", autoReply: null, ...o });
const BIZ = (o: Record<string, unknown> = {}) => ({
  id: "leaf-co", name: "Leaf & Co", domain: "leafandco.in", email: "hello@leafandco.in", signature: "", ready: true,
  allowance: { spentUsd: 0, capUsd: 1 }, addresses: [address(1, "hello"), address(2, "support", { label: "Support", aiMode: "send" })], ...o,
});
const TEA = BIZ({ id: "tea-house", name: "Tea House", domain: "teahouse.in", email: "hello@teahouse.in", addresses: [] });
const FOLDERS = [
  { key: "inbox", id: "in", name: "Inbox", role: "inbox", kind: "system", unread: 2, total: 31 },
  { key: "main", id: "in", name: "Hello", role: null, kind: "address", unread: 0, total: 0, email: "hello@leafandco.in" },
  { key: "f-sup", id: "sup", name: "Support", role: null, kind: "address", unread: 1, total: 4, email: "support@leafandco.in" },
  { key: "drafts", id: "dr", name: "Drafts", role: "drafts", kind: "system", unread: 0, total: 0 },
  { key: "sent", id: "snt", name: "Sent", role: "sent", kind: "system", unread: 0, total: 9 },
  { key: "trash", id: "tr", name: "Trash", role: "trash", kind: "system", unread: 0, total: 1 },
];
const asha = { name: "Asha", email: "asha@customer.test" };
const MSG = (id: string, o: Record<string, unknown> = {}) => ({
  id, threadId: `t${id}`, from: asha, to: [{ name: "", email: "support@leafandco.in" }], subject: "Where is my order?", preview: "Hi, I ordered on Monday…",
  at: FIXED_NOW - 3_600_000, unread: false, starred: false, count: 1, ...o,
});
const MESSAGES = (folder = FOLDERS[0], o: Record<string, unknown> = {}) => ({
  folder, folders: FOLDERS, page: 0, more: false, total: 2,
  messages: [MSG("1", { unread: true, count: 3, ai: { run: 7, status: "drafted" } }), MSG("2", { subject: "Thanks!", starred: true, from: { name: "", email: "ravi@customer.test" } })], ...o,
});
const THREAD = (o: Record<string, unknown> = {}) => ({
  threadId: "t1", subject: "Where is my order?", starred: false, where: ["inbox"], ai: { run: 7, status: "drafted" },
  messages: [
    { id: "m1", from: asha, to: [{ name: "", email: "support@leafandco.in" }], cc: [], at: FIXED_NOW - 7_200_000, text: "Hi, I ordered on Monday. Where is it?", unread: false, mine: false, attachments: [{ name: "receipt.pdf", size: 52_000, type: "application/pdf" }] },
    { id: "m2", from: { name: "Leaf & Co", email: "support@leafandco.in" }, to: [asha], cc: [], at: FIXED_NOW - 3_600_000, text: "It ships tomorrow.", unread: false, mine: true, attachments: [] },
  ],
  ...o,
});
const RULES = [
  { id: 1, name: "", enabled: true, line: "When From contains \"invoice\": move to Billing" },
  { id: 2, name: "", enabled: false, line: "When Subject contains \"sale\": mark as read" },
];

async function build(screenId: string, params: Record<string, string>, o: { client?: "phone" | "desktop"; api?: Record<string, unknown>; spaces?: boolean; can?: string[] } = {}) {
  const calls: Array<{ method: string; path: string }> = [];
  const deps = fakeDeps({
    bots: [...SAMPLE_BOTS, { slug: "mail", name: "Mail", colour: "sand", purpose: "Mail", builtin: true }], calls,
    api: {
      "GET /v1/mail/businesses": { businesses: [BIZ(), TEA] },
      [`GET ${B}`]: { business: BIZ() },
      [`GET ${B}/messages?folder=inbox`]: MESSAGES(),
      [`GET ${B}/threads/t1`]: THREAD(),
      [`GET ${B}/rules`]: { rules: RULES },
      ...(o.api ?? {}),
    },
  });
  const s = await buildBotsScreen({
    screenId, client: o.client ?? "phone", params, tzOffsetMinutes: IST, user: { id: "u1", name: "Aanya" }, ...(o.spaces === false ? { spaces: false } : {}), can: new Set([...DRAWS, ...(o.can ?? [])]), desk: { pages: false, notes: false },
  }, deps);
  const root = s.root as Node;
  const nodes = walk(root);
  const flat = (a: unknown): ActionSpec[] => {
    if (!a || typeof a !== "object") return [];
    const x = a as ActionSpec & { actions?: unknown[]; then?: unknown; else?: unknown; onSuccess?: unknown };
    return [x, ...(x.actions ?? []).flatMap(flat), ...flat(x.then), ...flat(x.else), ...flat(x.onSuccess)];
  };
  const fromPage = (s as unknown as { back?: unknown; backRight?: Node }).backRight;
  const all = fromPage ? [...nodes, ...walk(fromPage)] : nodes;
  return {
    s, calls, nodes: all, lint: lintTree(root),
    state: (s as unknown as { state?: Record<string, unknown> }).state ?? {},
    texts: all.filter((n) => n.type === "Text").map((n) => String(n.props?.content)),
    fields: all.filter((n) => n.type === "TextField").map((n) => (n.bind as { value: string }).value),
    every: () => all.flatMap((n) => Object.values(n.on ?? {}) as ActionSpec[]).flatMap(flat),
  };
}
const callsOf = (acts: ActionSpec[]) => acts.filter((a) => a.kind === "callEndpoint") as Array<Extract<ActionSpec, { kind: "callEndpoint" }>>;
const navs = (acts: ActionSpec[]) => acts.filter((a) => a.kind === "navigate") as Array<{ screenId: string; params: Record<string, string>; replace?: boolean }>;

describe("the mailbox", () => {
  it("shows a folder's conversations under a chip per folder and per domain, newest first, with who, what, when and what the AI did", async () => {
    const p = await build("bots.mail.inbox", { b: "leaf-co", folder: "inbox" });
    expect(p.lint).toEqual([]);
    expect(p.calls.some((c) => c.path === `${B}/messages?folder=inbox`)).toBe(true);
    const t = p.texts;
    // The folders, the Inbox read as All mail, with what is unread.
    expect(t).toEqual(expect.arrayContaining(["All mail · 2", "Hello", "Support · 1", "Drafts", "Sent", "Trash"]));
    // A chip per domain once there are several.
    expect(t).toEqual(expect.arrayContaining(["leafandco.in", "teahouse.in"]));
    // Each conversation: who, how many, the subject, the start of the last message, and the AI's tag or a star.
    expect(t).toEqual(expect.arrayContaining(["Asha", "3", "Where is my order?", "Hi, I ordered on Monday…", "AI draft", "ravi@customer.test", "Thanks!", "Starred"]));
    const opens = navs(p.every()).filter((a) => a.screenId === "bots.mail.thread");
    expect(opens.map((a) => a.params)).toEqual([{ b: "leaf-co", tid: "t1", folder: "inbox" }, { b: "leaf-co", tid: "t2", folder: "inbox" }]);
    // A folder chip replaces the screen, so going back leaves the mailbox.
    const sup = navs(p.every()).find((a) => a.screenId === "bots.mail.inbox" && a.params.folder === "f-sup")!;
    expect(sup).toMatchObject({ params: { b: "leaf-co", folder: "f-sup" }, replace: true });
    expect(navs(p.every()).some((a) => a.screenId === "bots.mail.compose")).toBe(true);
  });

  it("shows an alias's own mail, and pages through a long folder", async () => {
    const sup = FOLDERS[2]!;
    const p = await build("bots.mail.inbox", { b: "leaf-co", folder: "f-sup", page: "1" }, { api: { [`GET ${B}/messages?folder=f-sup&page=1`]: MESSAGES(sup, { page: 1, more: true }) } });
    expect(p.lint).toEqual([]);
    expect(p.texts).toEqual(expect.arrayContaining(["Support · 1", "Mail to support@leafandco.in", "Newer", "Older"]));
    const pages = navs(p.every()).filter((a) => a.screenId === "bots.mail.inbox" && a.params.folder === "f-sup").map((a) => a.params.page ?? "0");
    expect(pages).toEqual(expect.arrayContaining(["0", "2"]));
  });

  it("says plainly when a folder is empty, and when the mailbox can't be read", async () => {
    const empty = await build("bots.mail.inbox", { b: "leaf-co", folder: "trash" }, { api: { [`GET ${B}/messages?folder=trash`]: MESSAGES(FOLDERS[5], { messages: [], total: 0 }) } });
    expect(empty.texts).toContain("Nothing in Trash.");
    const down = await build("bots.mail.inbox", { b: "leaf-co", folder: "junk" });
    expect(down.texts).toContain("The mailbox couldn't be read just now. Pull to try again.");
    expect(down.lint).toEqual([]);
  });

  it("never passes an unknown folder through: it reads All mail", async () => {
    const p = await build("bots.mail.inbox", { b: "leaf-co", folder: "../overview" });
    expect(p.calls.some((c) => c.path === `${B}/messages?folder=inbox`)).toBe(true);
    expect(p.calls.some((c) => c.path.includes("overview"))).toBe(false);
  });

  it("draws in the window too", async () => {
    const p = await build("bots.mail.inbox", { b: "leaf-co", folder: "inbox" }, { client: "desktop" });
    expect(p.lint).toEqual([]);
    expect(p.texts).toContain("Where is my order?");
  });
});

describe("one conversation", () => {
  it("reads oldest first, whole, with its attachments, what to do with it, and the AI's draft a tap away", async () => {
    const p = await build("bots.mail.thread", { b: "leaf-co", tid: "t1", folder: "inbox" });
    expect(p.lint).toEqual([]);
    const t = p.texts;
    expect(t.indexOf("Hi, I ordered on Monday. Where is it?")).toBeLessThan(t.indexOf("It ships tomorrow."));
    expect(t).toEqual(expect.arrayContaining(["receipt.pdf", "51 KB", "1 attachment", "Archive", "Delete", "Spam", "Mark unread", "Star", "The AI drafted a reply.", "See the draft", "Reply", "Forward"]));
    const posts = callsOf(p.every()).filter((c) => c.method === "POST").map((c) => c.path);
    expect(posts).toEqual(expect.arrayContaining([`${B}/threads/t1/archive`, `${B}/threads/t1/trash`, `${B}/threads/t1/junk`, `${B}/threads/t1/unread`, `${B}/threads/t1/star`]));
    expect(navs(p.every()).find((a) => a.screenId === "bots.mail.reply")?.params).toEqual({ b: "leaf-co", run: "7" });
    // A reply answers the last message someone else sent; a forward carries the last message.
    const writes = navs(p.every()).filter((a) => a.screenId === "bots.mail.compose").map((a) => a.params);
    expect(writes).toEqual(expect.arrayContaining([{ b: "leaf-co", tid: "t1", re: "m1" }, { b: "leaf-co", tid: "t1", fwd: "m2" }]));
  });

  it("offers Back to inbox for one in Trash or Spam", async () => {
    const p = await build("bots.mail.thread", { b: "leaf-co", tid: "t1", folder: "trash" }, { api: { [`GET ${B}/threads/t1`]: THREAD({ where: ["trash"], ai: undefined }) } });
    expect(p.texts).toContain("Back to inbox");
    expect(p.texts).not.toContain("Archive");
    expect(callsOf(p.every()).some((c) => c.path === `${B}/threads/t1/inbox`)).toBe(true);
  });

  it("says so when it was deleted", async () => {
    const p = await build("bots.mail.thread", { b: "leaf-co", tid: "gone1", folder: "inbox" });
    expect(p.texts).toContain("This conversation was deleted.");
    expect(p.lint).toEqual([]);
  });
});

describe("writing", () => {
  it("writes new mail from any of the domain's addresses, and the AI writes it from what they ask", async () => {
    const p = await build("bots.mail.compose", { b: "leaf-co" });
    expect(p.lint).toEqual([]);
    expect(p.texts).toEqual(expect.arrayContaining(["New email", "hello@leafandco.in", "support@leafandco.in", "Write with AI", "Send"]));
    expect(p.fields).toEqual(expect.arrayContaining(["cm_to", "cm_cc", "cmw.subject", "cmw.text", "cm_ask"]));
    expect(p.state).toMatchObject({ cm_from: "hello@leafandco.in", cm_to: "", cmw: { text: "", subject: "" } });
    const send = callsOf(p.every()).find((c) => c.path === `${B}/send`)!;
    expect(send.body).toEqual({ from: "$state.cm_from", to: "$state.cm_to", cc: "$state.cm_cc", subject: "$state.cmw.subject", text: "$state.cmw.text" });
    const write = callsOf(p.every()).find((c) => c.path === `${B}/write`)!;
    expect(write).toMatchObject({ assignTo: "cmw", body: { instruction: "$state.cm_ask", from: "$state.cm_from" } });
  });

  it("replies from the address it was sent to, to the sender, with Re: and the AI's quick answers", async () => {
    const p = await build("bots.mail.compose", { b: "leaf-co", tid: "t1", re: "m1" });
    expect(p.lint).toEqual([]);
    expect(p.state).toMatchObject({ cm_from: "support@leafandco.in", cm_to: "Asha <asha@customer.test>", cm_subject: "Re: Where is my order?" });
    expect(p.texts).toEqual(expect.arrayContaining(["Reply", "Answer it", "Say no, kindly", "Hi, I ordered on Monday. Where is it?"]));
    expect(p.texts.some((x) => x.startsWith("Replying to Asha, "))).toBe(true);
    const send = callsOf(p.every()).find((c) => c.path === `${B}/send`)!;
    expect(send.body).toMatchObject({ subject: "$state.cm_subject", replyTo: "m1" });
    expect(callsOf(p.every()).filter((c) => c.path === `${B}/write`).every((c) => (c.body as { replyTo?: string }).replyTo === "m1")).toBe(true);
  });

  it("forwards with Fwd: and a note, without the AI", async () => {
    const p = await build("bots.mail.compose", { b: "leaf-co", tid: "t1", fwd: "m2" });
    expect(p.state).toMatchObject({ cm_to: "", cm_subject: "Fwd: Where is my order?" });
    expect(p.texts).toContain("Your note");
    expect(p.texts).not.toContain("Write with AI");
    expect(callsOf(p.every()).find((c) => c.path === `${B}/send`)?.body).toMatchObject({ forward: "m2" });
  });
});

describe("a domain's addresses and rules", () => {
  it("lists every address with how it answers, and adds one from a name in a pill before the fixed domain, with the name it sends as", async () => {
    const p = await build("bots.mail.addresses", { b: "leaf-co" });
    expect(p.lint).toEqual([]);
    expect(p.texts).toEqual(expect.arrayContaining(["Addresses", "leafandco.in", "hello@leafandco.in", "The main address · Drafts for you", "support@leafandco.in", "Support folder · Sends by itself", "Add"]));
    // The domain is fixed after the pill. A text that starts with "@" is read as a label's key by the apps, so it starts with a mark of no width.
    expect(p.texts.some((t) => t.startsWith("@"))).toBe(false);
    expect(p.texts).toContain("\u200B@leafandco.in");
    // The name it sends as: the business's name, a pill on each side. No folder's name is asked (it takes the address's).
    expect(p.texts).toContain("Leaf & Co");
    expect(p.fields).toEqual(["ma_local", "ma_before", "ma_after"]);
    expect(p.state).toMatchObject({ ma_local: "", ma_before: "", ma_after: "" });
    expect(callsOf(p.every()).find((c) => c.method === "POST" && c.path === `${B}/addresses`)?.body).toEqual({ local: "$state.ma_local", nameBefore: "$state.ma_before", nameAfter: "$state.ma_after" });
    expect(navs(p.every()).filter((a) => a.screenId === "bots.mail.address").map((a) => a.params.aid)).toEqual(["1", "2"]);
  });

  it("has a key at the top for another domain, for the owner only", async () => {
    const p = await build("bots.mail.addresses", { b: "leaf-co" });
    const adds = navs(p.every()).filter((a) => a.screenId === "bots.bot" && a.params.add === "1");
    expect(adds).toHaveLength(1);
    expect(p.nodes.some((n) => (n.props as { accessibilityLabel?: string } | undefined)?.accessibilityLabel === "Add another domain")).toBe(true);
    const admin = await build("bots.mail.addresses", { b: "leaf-co" }, { api: { [`GET ${B}`]: { business: BIZ({ access: "admin", owner: { id: "u9", name: "Ravi" } }) } } });
    expect(navs(admin.every()).filter((a) => a.screenId === "bots.bot" && a.params.add === "1")).toEqual([]);
  });

  it("changes one address: its folder, its name, how the AI answers it and its auto-reply; removes an alias on a second yes", async () => {
    const withAuto = BIZ({ addresses: [address(1, "hello"), address(2, "support", { label: "Support", autoReply: { enabled: true, subject: "Got it", body: "Back soon.", days: 3 } })] });
    const p = await build("bots.mail.address", { b: "leaf-co", aid: "2" }, { api: { [`GET ${B}`]: { business: withAuto } } });
    expect(p.lint).toEqual([]);
    expect(p.state).toMatchObject({ ma_label: "Support", ma_auto: true, ma_subject: "Got it", ma_body: "Back soon.", ma_days: "3", ma_sure: false });
    const puts = callsOf(p.every()).filter((c) => c.method === "PUT" && c.path === `${B}/addresses/2`);
    expect(puts.map((c) => c.body)).toEqual(expect.arrayContaining([{ aiMode: "draft" }, { aiMode: "send" }, { aiMode: "off" }]));
    expect(puts.find((c) => "autoReplyEnabled" in (c.body as object))?.body).toEqual({
      label: "$state.ma_label", nameBefore: "$state.ma_before", nameAfter: "$state.ma_after", autoReplyEnabled: "$state.ma_auto", autoReplySubject: "$state.ma_subject", autoReplyBody: "$state.ma_body", autoReplyDays: "$state.ma_days",
    });
    expect(p.texts).toContain("Remove support@leafandco.in");
    expect(callsOf(p.every()).some((c) => c.method === "DELETE" && c.path === `${B}/addresses/2`)).toBe(true);
    // The name it sends as is the two pills round the business's name, filled from the name it has.
    const named = async (displayName: string) => build("bots.mail.address", { b: "leaf-co", aid: "2" }, { api: { [`GET ${B}`]: { business: BIZ({ addresses: [address(1, "hello"), address(2, "support", { label: "Support", displayName })] }) } } });
    expect((await named("Leaf & Co Support")).state).toMatchObject({ ma_before: "", ma_after: "Support" });
    expect((await named("Support Leaf & Co")).state).toMatchObject({ ma_before: "Support", ma_after: "" });
    expect((await named("")).fields).toEqual(expect.arrayContaining(["ma_before", "ma_after"]));
    // A name written some other way, before the pills, keeps its one field and is saved whole.
    const old = await named("The Tea People");
    expect(old.fields).toContain("ma_name");
    expect(old.fields).not.toContain("ma_before");
    expect(callsOf(old.every()).find((c) => c.method === "PUT" && "autoReplyEnabled" in (c.body as object))?.body).toMatchObject({ displayName: "$state.ma_name" });
    // The main address has no folder of its own to rename, and is never removed.
    const main = await build("bots.mail.address", { b: "leaf-co", aid: "1" });
    expect(main.fields).not.toContain("ma_label");
    expect(main.texts).not.toContain("Remove hello@leafandco.in");
  });

  describe("who it answers by itself, on the rules page", () => {
    const WHO = (answering: Record<string, unknown>, contacts: unknown[] = []) => ({ api: { [`GET ${B}/answering`]: { answering, contacts } } });
    const ASHA = { email: "asha@customer.test", name: "Asha" }, RAVI = { email: "ravi@supplier.test", name: "" };
    const puts = (p: { every: () => ActionSpec[] }) => callsOf(p.every()).filter((c) => c.method === "PUT" && c.path === `${B}/answering`).map((c) => c.body);
    const shownWhen = (p: { nodes: Node[] }, cond: unknown) => p.nodes.filter((n) => JSON.stringify((n as { visibleIf?: unknown }).visibleIf) === JSON.stringify(cond));

    it.each(["phone", "desktop"] as const)("one switch, Do not auto reply: on, every reply waits for a person (%s)", async (client) => {
      const p = await build("bots.mail.rules", { b: "leaf-co" }, { client, ...WHO({ auto: false, to: "everyone", senders: [] }) });
      expect(p.lint).toEqual([]);
      expect(p.texts).toContain("Do not auto reply");
      expect(p.state).toMatchObject({ mr_quiet: true, mr_to: "everyone", mr_add: "" });
      // Turning it off is turning the answering on.
      expect(puts(p)).toContainEqual({ auto: true });
      // The choices are there for the moment it is switched off, hidden until then.
      expect(shownWhen(p, { falsy: "mr_quiet" })).toHaveLength(1);
      expect(shownWhen(p, { truthy: "mr_quiet" }).flatMap((n) => walk(n)).map((n) => String(n.props?.content))).toContain("Replies wait in Drafts for you to send.");
    });

    it("off: to everyone, or Select; each kept on the tap", async () => {
      const p = await build("bots.mail.rules", { b: "leaf-co" }, WHO({ auto: true, to: "everyone", senders: [] }, [ASHA]));
      expect(p.lint).toEqual([]);
      expect(p.state).toMatchObject({ mr_quiet: false, mr_to: "everyone" });
      expect(p.texts).toEqual(expect.arrayContaining(["To everyone", "Every email gets its reply.", "Select", "Only the people you choose."]));
      expect(puts(p)).toEqual(expect.arrayContaining([{ auto: false }, { to: "everyone" }, { to: "selected" }]));
      // What always waits is said in one short line, whoever it answers.
      expect(p.texts).toContain("Anything sensitive still waits in Drafts.");
    });

    it("Select: whoever the business has exchanged mail with, each a tap to choose or leave out, and a thin line to add an address", async () => {
      const p = await build("bots.mail.rules", { b: "leaf-co" }, WHO({ auto: true, to: "selected", senders: ["asha@customer.test", "byhand@elsewhere.test"] }, [ASHA, RAVI]));
      expect(p.lint).toEqual([]);
      expect(p.state.mr_to).toBe("selected");
      // (The choice's own mark is shown on the same condition: the list is the one with the field in it.)
      const list = shownWhen(p, { eq: ["mr_to", "selected"] }).filter((n) => walk(n).some((x) => x.type === "TextField"));
      expect(list).toHaveLength(1);
      const shown = walk(list[0]!).filter((n) => n.type === "Text").map((n) => String(n.props?.content));
      // A name with its address under it; an address alone; and one added by hand, which is not among the mail, last.
      expect(shown).toEqual(expect.arrayContaining(["Asha", "asha@customer.test", "ravi@supplier.test", "byhand@elsewhere.test"]));
      expect(shown.indexOf("byhand@elsewhere.test")).toBeGreaterThan(shown.indexOf("ravi@supplier.test"));
      // The chosen are taken away on a tap, the others added; then the page is read again.
      expect(puts(p)).toEqual(expect.arrayContaining([{ remove: "asha@customer.test" }, { remove: "byhand@elsewhere.test" }, { add: "ravi@supplier.test" }]));
      // The line to add one by hand.
      expect(p.fields).toContain("mr_add");
      expect(puts(p)).toContainEqual({ add: "$state.mr_add" });
    });

    it("Select with nobody yet: only the line to add an address", async () => {
      const p = await build("bots.mail.rules", { b: "leaf-co" }, WHO({ auto: true, to: "selected", senders: [] }));
      expect(p.lint).toEqual([]);
      const list = shownWhen(p, { eq: ["mr_to", "selected"] }).find((n) => walk(n).some((x) => x.type === "TextField"))!;
      expect(walk(list).filter((n) => n.type === "TextField")).toHaveLength(1);
      expect(puts(p).filter((b) => b && ("remove" in (b as object) || ("add" in (b as object) && (b as { add: string }).add !== "$state.mr_add")))).toEqual([]);
      expect(p.texts).toContain("Everyone else, and anything sensitive, waits in Drafts.");
    });

    it("many people scroll inside their own box, where the build draws one; a build that does not gets them all down the page", async () => {
      const many = Array.from({ length: 9 }, (_, i) => ({ email: `p${i}@customer.test`, name: `Person ${i}` }));
      const who = WHO({ auto: true, to: "selected", senders: [] }, many);
      const scrolls = (p: { nodes: Node[] }) => p.nodes.filter((n) => n.type === "Scroll");
      const plain = await build("bots.mail.rules", { b: "leaf-co" }, who);
      expect(scrolls(plain)).toEqual([]);
      expect(plain.texts.filter((t) => /^Person \d$/.test(t))).toHaveLength(9);
      const p = await build("bots.mail.rules", { b: "leaf-co" }, { ...who, can: ["Scroll"] });
      expect(p.lint).toEqual([]);
      expect(scrolls(p)).toHaveLength(1);
      expect((scrolls(p)[0]!.style as { maxHeight: number }).maxHeight).toBe(270);
      expect(walk(scrolls(p)[0]!).filter((n) => n.type === "Text" && /^Person \d$/.test(String(n.props?.content)))).toHaveLength(9);
      // A handful needs no scrolling.
      const few = await build("bots.mail.rules", { b: "leaf-co" }, { ...WHO({ auto: true, to: "selected", senders: [] }, many.slice(0, 4)), can: ["Scroll"] });
      expect(scrolls(few)).toEqual([]);
    });

    it("a mail server from before the setting: the page is the sorting rules it has, alone", async () => {
      const p = await build("bots.mail.rules", { b: "leaf-co" });
      expect(p.lint).toEqual([]);
      expect(p.texts).not.toContain("Do not auto reply");
      expect(p.texts).toContain("Sorting");
    });

    it("a business with no sorting rules has no Sorting section, and nothing offers to add one", async () => {
      const p = await build("bots.mail.rules", { b: "leaf-co" }, { api: { ...WHO({ auto: true, to: "everyone", senders: [] }).api, [`GET ${B}/rules`]: { rules: [] } } });
      expect(p.lint).toEqual([]);
      expect(p.texts).not.toContain("Sorting");
      expect(p.texts).not.toContain("Another rule");
      expect(p.texts).not.toContain("Add rule");
    });

    it("the settings say it in a line", async () => {
      const line = async (answering?: Record<string, unknown>) => (await build("bots.mail.settings", { b: "leaf-co" }, { api: { [`GET ${B}`]: { business: BIZ(answering ? { answering } : {}) } } })).texts;
      expect(await line({ auto: true, to: "everyone", senders: 0 })).toContain("Answers everyone by itself");
      expect(await line({ auto: true, to: "selected", senders: 3 })).toContain("Answers 3 chosen senders by itself");
      expect(await line({ auto: true, to: "selected", senders: 0 })).toContain("Nobody chosen yet: every reply waits for you");
      expect(await line({ auto: false, to: "everyone", senders: 0 })).toContain("Every reply waits for you");
    });
  });

  it("shows each sorting rule a business already has as a sentence, turned on or off and removed; no form adds another", async () => {
    const p = await build("bots.mail.rules", { b: "leaf-co" });
    expect(p.lint).toEqual([]);
    expect(p.texts).toEqual(expect.arrayContaining(["Rules for leafandco.in", "When From contains \"invoice\": move to Billing", "Turn off", "Turn on"]));
    expect(p.texts).not.toContain("Add rule");
    const c = callsOf(p.every());
    expect(c.some((x) => x.method === "POST" && x.path === `${B}/rules/1/toggle`)).toBe(true);
    expect(c.some((x) => x.method === "DELETE" && x.path === `${B}/rules/2`)).toBe(true);
    expect(c.some((x) => x.method === "POST" && x.path === `${B}/rules`)).toBe(false);
  });
});

describe("sharing and handing over addresses", () => {
  const shares = (p: { every: () => ActionSpec[] }) => navs(p.every()).filter((a) => a.screenId === "bots.share");

  it.each(["phone", "desktop"] as const)("a conversation has Share with a space or person, as text, oldest first, on the %s", async (client) => {
    const p = await build("bots.mail.thread", { b: "leaf-co", tid: "t1", folder: "inbox" }, { client });
    expect(p.lint).toEqual([]);
    expect(p.texts).toContain("Share");
    const sh = shares(p);
    expect(sh).toHaveLength(1);
    const params = sh[0]!.params as Record<string, string>;
    expect(params).toMatchObject({ kind: "text", title: "Where is my order?", bot: "mail" });
    expect(params.text.startsWith("Asha, ")).toBe(true);
    expect(params.text.indexOf("Hi, I ordered on Monday")).toBeLessThan(params.text.indexOf("It ships tomorrow."));
    expect(params.text).toContain("Leaf & Co, ");
    expect(params.text.length).toBeLessThanOrEqual(4000);
  });

  it("a long conversation is cut to about 4000 characters", async () => {
    const long = THREAD({ messages: [{ ...THREAD().messages[0]!, text: "x".repeat(9000) }] });
    const p = await build("bots.mail.thread", { b: "leaf-co", tid: "t1", folder: "inbox" }, { api: { [`GET ${B}/threads/t1`]: long } });
    expect((shares(p)[0]!.params as Record<string, string>).text.length).toBe(4000);
  });

  it("has no Share while Spaces is off", async () => {
    const p = await build("bots.mail.thread", { b: "leaf-co", tid: "t1", folder: "inbox" }, { spaces: false });
    expect(p.lint).toEqual([]);
    expect(p.texts).not.toContain("Share");
    expect(shares(p)).toHaveLength(0);
  });

  it("a reply and a forward send the conversation's tid with the mail and with the AI's write; new mail has none", async () => {
    const re = await build("bots.mail.compose", { b: "leaf-co", tid: "t1", re: "m1" });
    expect(callsOf(re.every()).find((c) => c.path === `${B}/send`)!.body).toMatchObject({ replyTo: "m1", tid: "t1" });
    const writes = callsOf(re.every()).filter((c) => c.path === `${B}/write`);
    expect(writes.length).toBeGreaterThan(0);
    expect(writes.every((c) => (c.body as { tid?: string }).tid === "t1")).toBe(true);
    const fwd = await build("bots.mail.compose", { b: "leaf-co", tid: "t1", fwd: "m2" });
    expect(callsOf(fwd.every()).find((c) => c.path === `${B}/send`)!.body).toMatchObject({ forward: "m2", tid: "t1" });
    const fresh = await build("bots.mail.compose", { b: "leaf-co" });
    expect(callsOf(fresh.every()).find((c) => c.path === `${B}/send`)!.body).not.toHaveProperty("tid");
  });

  const RAVI = { id: "u2", name: "Ravi Kumar" }, MEERA = { id: "u3", name: "Meera" };
  const withHandlers = BIZ({ addresses: [address(1, "hello"), address(2, "support", { label: "Support", handledBy: [RAVI] })] });
  const addressApi = (people: unknown, business: unknown = withHandlers) => ({
    [`GET ${B}`]: { business }, "GET /v1/mail/overview": { businesses: [business], waiting: [], today: {}, ...(people ? { people } : {}) },
  });

  it.each(["phone", "desktop"] as const)("an address's page: Who answers it, a chip per person; a tap on a chosen one takes it back, on another gives it, on the %s", async (client) => {
    const p = await build("bots.mail.address", { b: "leaf-co", aid: "2" }, { client, api: addressApi([RAVI, MEERA]) });
    expect(p.lint).toEqual([]);
    expect(p.calls.some((c) => c.path === "/v1/mail/overview")).toBe(true);
    expect(p.texts).toEqual(expect.arrayContaining(["Who answers it", "Ravi", "Meera"]));
    const c = callsOf(p.every());
    expect(c.find((x) => x.method === "DELETE" && x.path === `${B}/addresses/2/handlers/u2`)).toBeTruthy();
    const give = c.find((x) => x.method === "POST" && x.path === `${B}/addresses/2/handlers`)!;
    expect(give.body).toEqual({ memberId: "u3" });
    expect(JSON.stringify(give.onSuccess)).toContain("Meera answers it now.");
    expect(JSON.stringify(c.find((x) => x.method === "DELETE")!.onSuccess)).toContain("Ravi doesn't answer it any more.");
    expect(c.some((x) => x.method === "POST" && x.path === `${B}/addresses/2/handlers` && (x.body as { memberId: string }).memberId === "u2")).toBe(false);
    expect(c.some((x) => x.method === "DELETE" && x.path.endsWith("/handlers/u3"))).toBe(false);
    // Ravi (who answers it) is the filled chip; Meera is not.
    const fill = (name: string) => p.nodes.find((n) => n.type === "Stack" && JSON.stringify(n.on ?? {}).includes(name === "Ravi" ? "handlers/u2" : '"memberId":"u3"'));
    expect(JSON.stringify(fill("Ravi")!.style)).toContain('"backgroundColor":"#');
    expect(JSON.stringify(fill("Ravi")!.style)).not.toEqual(JSON.stringify(fill("Meera")!.style));
  });

  it("without people in their spaces: one line says to add them first", async () => {
    const p = await build("bots.mail.address", { b: "leaf-co", aid: "2" }, { api: addressApi(undefined) });
    expect(p.lint).toEqual([]);
    expect(p.texts).toContain("People in your spaces can answer an address. Add them to a space first.");
    expect(p.texts).not.toContain("Who answers it");
  });

  it("a handler sees no section about who answers", async () => {
    const mine = { ...withHandlers, access: "handler", owner: RAVI };
    const p = await build("bots.mail.address", { b: "leaf-co", aid: "2" }, { api: addressApi([MEERA], mine) });
    expect(p.texts).not.toContain("Who answers it");
    expect(p.texts).not.toContain("People in your spaces can answer an address. Add them to a space first.");
  });

  it("the Addresses list names who answers each one, at most two", async () => {
    const biz = BIZ({ addresses: [address(1, "hello", { handledBy: [RAVI, MEERA, { id: "u4", name: "Sam" }] }), address(2, "support", { label: "Support", handledBy: [RAVI] }), address(3, "info")] });
    const p = await build("bots.mail.addresses", { b: "leaf-co" }, { api: { [`GET ${B}`]: { business: biz } } });
    expect(p.lint).toEqual([]);
    expect(p.texts).toEqual(expect.arrayContaining([
      "The main address · Drafts for you · Ravi and Meera answer it", "Support folder · Drafts for you · Ravi answers it",
    ]));
  });
});

describe("an attachment in a conversation", () => {
  it("opens in the app's viewer when it has its link; without one (an older worker) it is its name", async () => {
    const url = "/v1/mail/businesses/leaf-co/threads/t1/files/m1/blob-1?v=u1&exp=9&sig=x";
    const withLink = THREAD();
    (withLink.messages[0] as { attachments: unknown[] }).attachments = [{ name: "receipt.pdf", size: 52_000, type: "application/pdf", url }];
    const p = await build("bots.mail.thread", { b: "leaf-co", tid: "t1", folder: "inbox" }, { api: { [`GET ${B}/threads/t1`]: withLink } });
    expect(p.lint).toEqual([]);
    const opens = navs(p.every()).filter((a) => a.screenId === "bots.media");
    expect(opens).toEqual([expect.objectContaining({ params: { u: url, n: "receipt.pdf", m: "application/pdf", s: "51 KB" } })]);
    expect(p.texts).toContain("Open");
    const plain = await build("bots.mail.thread", { b: "leaf-co", tid: "t1", folder: "inbox" });
    expect(navs(plain.every()).some((a) => a.screenId === "bots.media")).toBe(false);
  });
});

describe("searching the mail", () => {
  it("finds in the folder with the words: the thin round field keeps them, says what was found, and pages keep the search", async () => {
    const found = MESSAGES(FOLDERS[0], { more: true, total: 34 });
    const p = await build("bots.mail.inbox", { b: "leaf-co", folder: "inbox", q: "order" }, { api: { [`GET ${B}/messages?folder=inbox&q=order`]: found } });
    expect(p.lint).toEqual([]);
    expect(p.texts).toEqual(expect.arrayContaining(["Search", "34 found for \"order\""]));
    expect(p.state).toMatchObject({ mailQ: "order" });
    const older = p.every().find((a) => a.kind === "navigate" && (a as { params?: Record<string, string> }).params?.page === "1") as { params: Record<string, string> };
    expect(older.params).toMatchObject({ folder: "inbox", q: "order" });
    const none = await build("bots.mail.inbox", { b: "leaf-co", folder: "inbox", q: "zebra" }, { api: { [`GET ${B}/messages?folder=inbox&q=zebra`]: MESSAGES(FOLDERS[0], { messages: [], total: 0 }) } });
    expect(none.texts).toContain("Nothing in All mail has \"zebra\".");
  });
});

describe("a mail's files in the list", () => {
  it("shows a small preview under its text: a photo as itself, a video with a play mark, any file by its name; each opens the viewer, then +N", async () => {
    const u = (n: string) => `${B}/threads/t1/files/1/${n}?v=u&exp=9&sig=s`;
    const files = [
      { name: "label.jpg", size: 210_000, type: "image/jpeg", url: u("b1") }, { name: "unboxing.mp4", size: 4_000_000, type: "video/mp4", url: u("b2") },
      { name: "receipt.pdf", size: 52_000, type: "application/pdf", url: u("b3") }, { name: "more.png", size: 1, type: "image/png", url: u("b4") },
    ];
    const list = MESSAGES(FOLDERS[0], { messages: [MSG("1", { files, fileCount: 5 }), MSG("2")] });
    const p = await build("bots.mail.inbox", { b: "leaf-co", folder: "inbox" }, { api: { [`GET ${B}/messages?folder=inbox`]: list } });
    expect(p.lint).toEqual([]);
    expect(p.nodes.some((n) => n.type === "Image" && JSON.stringify(n.props).includes("/b1?"))).toBe(true);
    expect(p.texts).toEqual(expect.arrayContaining(["▶", "receipt.pdf", "+2"]));
    const opened = p.every().filter((a) => a.kind === "navigate" && (a as { screenId: string }).screenId === "bots.media").map((a) => (a as { params: Record<string, string> }).params);
    expect(opened.map((o) => o.n)).toEqual(["label.jpg", "unboxing.mp4", "receipt.pdf"]);
    expect(opened[0]).toMatchObject({ m: "image/jpeg", s: "205 KB" });
  });
});
