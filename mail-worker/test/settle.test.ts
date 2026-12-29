// What waits stops waiting once it is dealt with (ai/settle.ts), against a stand-in mail server and a stand-in model: a message answered by
// hand (from X0 Bot, or from any mail app), deleted or marked as spam ends the AI's reply to it and takes its draft away, a reply timed to
// send included; a message that came after the answer still waits; a reply that could not be sent waits for a person, who is told; and
// what was answered is counted by when it was sent.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";
import crypto from "node:crypto";
import { fakeStalwart } from "./fakeStalwart.ts";

const mail = fakeStalwart();
const port = await mail.listen();
after(() => mail.close());

const SECRET = "test-secret-0123456789abcdef0123456789";
Object.assign(process.env, {
  DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), "x0-mail-settle-")), STALWART_URL: `http://127.0.0.1:${port}`, STALWART_ADMIN_USER: "admin",
  STALWART_ADMIN_SECRET: "admin-secret", MAIL_WORKER_SECRET: SECRET, MAIL_WEBHOOK_SECRET: "hook-secret", MAIL_DOMAIN: "mail.example.online",
  VPS_IP: "203.0.113.7", OPENROUTER_API_KEY: "test-key", MAIL_NOTIFY_URL: "http://backend.test/v1/mail/notice",
});

const { buildApp } = await import("../server/app.ts");
const { sign } = await import("../server/security.ts");
const { useFetch } = await import("../server/ai/model.ts");
const { useNoticeFetch } = await import("../server/notice.ts");
const { sendDue } = await import("../server/ai/engine.ts");
const { settleAll } = await import("../server/ai/settle.ts").catch(() => ({ settleAll: async () => 0 }));
const { db } = await import("../server/db.ts");
const app = await buildApp();
after(() => app.close());

let decision = "escalate";
/** Runs as the model is asked, before it answers. */
let meanwhile: (() => void) | null = null;
useFetch(async (_url, init) => {
  meanwhile?.(); meanwhile = null;
  const a = { decision, reply: "The AI's words.", reason: "wants money back", kind: "complaint", priority: "normal", summary: "Wants a refund" };
  return { status: 200, json: async () => ({ model: (JSON.parse(init.body) as { model: string }).model, choices: [{ message: { content: JSON.stringify(a) } }], usage: { cost: 0.001 } }) };
});
const notices: Record<string, unknown>[] = [];
useNoticeFetch(async (_url, init) => { notices.push(JSON.parse(init.body.toString())); return { ok: true }; });

const A = "owner:dddddddddddddddddddddddd";
async function call(method: string, url: string, payload?: unknown) {
  const body = Buffer.from(payload === undefined ? "" : JSON.stringify(payload));
  const timestamp = Math.floor(Date.now() / 1000), nonce = crypto.randomBytes(16).toString("hex");
  const headers: Record<string, string> = { "x-tailzu-timestamp": String(timestamp), "x-tailzu-nonce": nonce, "x-tailzu-signature": sign(SECRET, { timestamp, nonce, method, pathWithQuery: url, body }) };
  if (payload !== undefined) headers["content-type"] = "application/json";
  const r = await app.inject({ method: method as "GET", url, headers, ...(payload === undefined ? {} : { payload: body }) });
  return { status: r.statusCode, json: r.json() as Record<string, any> };
}
const rowOf = (id: number) => db.prepare("SELECT * FROM ai_runs WHERE id = ?").get(id) as Record<string, any>;
/** One message from a customer, and what the AI made of it. */
async function arrive(id: string, o: { thread?: string; as?: string; to?: string } = {}): Promise<Record<string, any>> {
  decision = o.as ?? "escalate";
  const to = o.to ?? "hello@shop.test";
  mail.deliver({ id, messageId: `<${id}@x>`, from: "asha@customer.test", name: "Asha", to, subject: `About ${id}`, text: "I want my money back.", ...(o.thread ? { thread: o.thread } : {}) });
  const hook = Buffer.from(JSON.stringify({ events: [{ type: "message-ingest.ham", data: { to: [to], messageId: `<${id}@x>` } }] }));
  await app.inject({ method: "POST", url: "/hooks/stalwart", headers: { "content-type": "application/json", "x-signature": crypto.createHmac("sha256", "hook-secret").update(hook).digest("base64") }, payload: hook });
  for (let i = 0; i < 200; i++) {
    const r = db.prepare("SELECT * FROM ai_runs WHERE message_id = ?").get(`<${id}@x>`) as Record<string, any> | undefined;
    if (r && r.status !== "working") return r;
    await new Promise((res) => setTimeout(res, 10));
  }
  throw new Error("the run never settled");
}
const overview = async () => (await call("GET", `/v1/o/${A}/overview`)).json;
const waits = async (): Promise<number[]> => (await overview()).waiting.map((r: any) => r.id);
const there = (id: string) => mail.emails.some((e) => e.id === id);
const email = (id: string) => mail.emails.find((e) => e.id === id)!;
/** A reply sent from a mail app of their own: only the mailbox knows of it. */
function fromMailApp(id: string, o: { answers: string; thread: string; to?: string }) {
  mail.emails.push({ id, threadId: o.thread, mailboxIds: { se: true }, keywords: { $seen: true }, receivedAt: new Date(Date.now() + 60_000).toISOString(),
    from: [{ email: "hello@shop.test" }], to: [{ email: o.to ?? "asha@customer.test" }], subject: "Re:", messageId: [`${id}@phone`], inReplyTo: [`${o.answers}@x`] } as never);
}

let B = "";
test("a business whose support address sends by itself", async () => {
  const made = await call("POST", `/v1/o/${A}/businesses`, { name: "Leaf & Co", domain: "shop.test" });
  B = `/v1/o/${A}/businesses/${made.json.business.id}`;
  const b = (await call("POST", `${B}/addresses`, { local: "support", label: "Support" })).json.business;
  await call("PATCH", `${B}/addresses/${b.addresses.find((a: any) => a.email === "support@shop.test").id}`, { aiMode: "send" });
  await call("PUT", `${B}/brief`, { profile: { about: "Bags.", sendDelayMinutes: 5, maxAutoPerSenderPerDay: 50 } });
});

test("answered by hand in X0 Bot: it stops waiting, the AI's draft goes, and what came later still waits", async () => {
  const one = await arrive("a1", { thread: "ta" }), two = await arrive("a2", { thread: "ta", as: "reply" }), other = await arrive("a9");
  const later = await arrive("a3", { thread: "ta" });
  assert.deepEqual([one.status, two.status, later.status], ["needs_person", "drafted", "needs_person"]);
  // They answered the second: the first, which it followed, is answered with it. The third came after.
  assert.equal((await call("POST", `${B}/send`, { to: "asha@customer.test", text: "Refunded today.", replyTo: "a2" })).status, 200);
  assert.deepEqual((await waits()).sort(), [other.id, later.id].sort());
  assert.deepEqual([rowOf(one.id).status, rowOf(two.id).status], ["answered", "answered"]);
  assert.deepEqual([there(one.draft_id), there(two.draft_id), there(later.draft_id)], [false, false, true]);
  assert.equal(email("a2").keywords.$ai_draft, undefined);
  // The AI's reply to it can no longer be sent.
  const before = mail.submitted.length;
  assert.equal((await call("POST", `${B}/replies/${two.id}/send`)).status, 409);
  assert.equal(mail.submitted.length, before);
  // Not the AI's work: it is not counted among what was answered for them.
  assert.equal((await overview()).today.answered, 0);
});

test("a forward is not an answer, nor is a reply that could not be sent", async () => {
  const r = await arrive("b1");
  await call("POST", `${B}/send`, { to: "team@shop.test", text: "Can you look?", forward: "b1" });
  assert.equal(rowOf(r.id).status, "needs_person");
  mail.next.send.push("refused");
  assert.equal((await call("POST", `${B}/send`, { to: "asha@customer.test", text: "Sorry!", replyTo: "b1" })).status, 502);
  assert.equal(rowOf(r.id).status, "needs_person");
  assert.equal(there(r.draft_id), true);
});

test("deleted or marked as spam: it stops waiting; archived, it still does", async () => {
  const bin = await arrive("c1"), spam = await arrive("c2"), kept = await arrive("c3");
  await call("POST", `${B}/threads/t-c1/trash`);
  await call("POST", `${B}/threads/t-c2/junk`);
  await call("POST", `${B}/threads/t-c3/archive`);
  assert.deepEqual([bin, spam, kept].map((r) => rowOf(r.id).status), ["discarded", "discarded", "needs_person"]);
  assert.deepEqual([bin, spam, kept].map((r) => there(r.draft_id)), [false, false, true]);
});

test("a reply timed to send never goes after theirs, wherever they answered", async () => {
  const here = await arrive("d1", { to: "support@shop.test", as: "reply" }), phone = await arrive("d2", { to: "support@shop.test", as: "reply" });
  assert.deepEqual([here.status, phone.status], ["scheduled", "scheduled"]);
  await call("POST", `${B}/send`, { to: "asha@customer.test", text: "Done.", replyTo: "d1" });
  fromMailApp("d2r", { answers: "d2", thread: "t-d2" });
  db.prepare("UPDATE ai_runs SET send_at = 1 WHERE id IN (?, ?)").run(here.id, phone.id);
  const before = mail.submitted.length;
  await sendDue();
  assert.equal(mail.submitted.length, before);
  assert.deepEqual([rowOf(here.id).status, rowOf(phone.id).status], ["answered", "answered"]);
  assert.deepEqual([there(here.draft_id), there(phone.draft_id)], [false, false]);
});

test("a reply timed to send is held while theirs goes, and still goes when theirs could not", async () => {
  const r = await arrive("d3", { to: "support@shop.test", as: "reply" });
  db.prepare("UPDATE ai_runs SET send_at = 1 WHERE id = ?").run(r.id);
  mail.next.send.push("refused");
  await call("POST", `${B}/send`, { to: "asha@customer.test", text: "Hm.", replyTo: "d3" });
  assert.equal(rowOf(r.id).status, "scheduled");
  assert.ok(rowOf(r.id).send_at > Date.now());
  db.prepare("UPDATE ai_runs SET send_at = 1 WHERE id = ?").run(r.id);
  await sendDue();
  assert.equal(rowOf(r.id).status, "sent");
});

test("answered, starred or deleted in a mail app: found by looking at the mailbox", async () => {
  const flag = await arrive("e1"), reply = await arrive("e2"), bin = await arrive("e3"), gone = await arrive("e4"), team = await arrive("e5"), star = await arrive("e6");
  email("e1").keywords.$answered = true;
  fromMailApp("e2r", { answers: "e2", thread: "t-e2" });
  email("e3").mailboxIds = { tr: true };
  mail.emails.splice(mail.emails.findIndex((e) => e.id === "e4"), 1);
  fromMailApp("e5r", { answers: "e5", thread: "t-e5", to: "team@shop.test" });    // passed on to somebody else, not an answer
  email("e6").keywords.$flagged = true;
  await settleAll();
  assert.deepEqual([flag, reply, bin, gone, team, star].map((r) => rowOf(r.id).status), ["answered", "answered", "discarded", "discarded", "needs_person", "needs_person"]);
  assert.deepEqual([flag, reply, bin, gone, team, star].map((r) => there(r.draft_id)), [false, false, false, false, true, true]);
});

test("the AI answering a later message does not answer the one that needs a person", async () => {
  const money = await arrive("f1", { thread: "tf" }), hours = await arrive("f2", { thread: "tf", to: "support@shop.test", as: "reply" });
  db.prepare("UPDATE ai_runs SET send_at = 1 WHERE id = ?").run(hours.id);
  await sendDue();
  await settleAll();
  assert.deepEqual([rowOf(hours.id).status, rowOf(money.id).status], ["sent", "needs_person"]);
});

test("a person sending the AI's draft answers what the same customer wrote before it, not what came after", async () => {
  const first = await arrive("k1", { thread: "tk" }), again = await arrive("k2", { thread: "tk" }), after = await arrive("k3", { thread: "tk" });
  assert.equal((await call("POST", `${B}/replies/${again.id}/send`)).status, 200);
  assert.deepEqual([first, again, after].map((r) => rowOf(r.id).status), ["answered", "sent", "needs_person"]);
  assert.equal(there(first.draft_id), false);
  // The same for a timed one they send now.
  const waiting = await arrive("k4", { thread: "tk4" }), timed = await arrive("k5", { thread: "tk4", to: "support@shop.test", as: "reply" });
  assert.equal((await call("POST", `${B}/replies/${timed.id}/send`)).status, 200);
  assert.deepEqual([rowOf(waiting.id).status, rowOf(timed.id).status], ["answered", "sent"]);
});

test("a timed reply sent now says so only when it went", async () => {
  const done = await arrive("l1", { to: "support@shop.test", as: "reply" }), refused = await arrive("l2", { to: "support@shop.test", as: "reply" });
  fromMailApp("l1r", { answers: "l1", thread: "t-l1" });
  const before = mail.submitted.length;
  const r = await call("POST", `${B}/replies/${done.id}/send`);
  assert.deepEqual([r.status, r.json.message], [409, "Not sent: answered by a person."]);
  assert.equal(mail.submitted.length, before);
  mail.next.send.push("refused");
  assert.equal((await call("POST", `${B}/replies/${refused.id}/send`)).status, 502);
  assert.equal(rowOf(refused.id).status, "needs_person");
});

test("answered while the AI was still writing: no draft is made of it", async () => {
  meanwhile = () => { email("g1").keywords.$answered = true; };
  const r = await arrive("g1");
  assert.deepEqual([r.status, r.draft_id], ["answered", null]);
});

test("a reply that could not be sent waits for a person, who is told, and can send it", async () => {
  const r = await arrive("h1", { to: "support@shop.test", as: "reply" });
  db.prepare("UPDATE ai_runs SET send_at = 1 WHERE id = ?").run(r.id);
  mail.next.send.push("refused");
  await sendDue();
  const w = (await overview()).waiting.find((x: any) => x.id === r.id);
  assert.equal(w?.status, "needs_person");
  assert.match(w.reason, /could not be sent/);
  assert.deepEqual(notices.find((n) => n.run === r.id), { owner: A, business: B.split("/").pop(), name: "Leaf & Co", status: "needs_person", run: r.id, kind: "complaint", priority: "normal", address: "support@shop.test" });
  assert.equal((await call("GET", `${B}/replies/${r.id}`)).status, 200);
  assert.equal((await call("POST", `${B}/replies/${r.id}/send`)).status, 200);
  assert.equal(rowOf(r.id).status, "sent");
});

test("a send whose answer was lost did go: it is not offered again", async () => {
  const r = await arrive("h2", { to: "support@shop.test", as: "reply" });
  db.prepare("UPDATE ai_runs SET send_at = 1 WHERE id = ?").run(r.id);
  mail.next.send.push("lost");
  await sendDue();
  assert.equal(rowOf(r.id).status, "sent");
  // A person's own press, the same: they are told it failed, and the next look finds it went.
  const p = await arrive("h3");
  mail.next.send.push("lost");
  await call("POST", `${B}/replies/${p.id}/send`);
  await settleAll();
  assert.equal(rowOf(p.id).status, "sent");
  assert.equal(mail.submitted.filter((x) => x === p.draft_id).length, 1);
});

test("an address that sends at once: refused, its draft waits for a person", async () => {
  await call("PUT", `${B}/brief`, { profile: { about: "Bags.", sendDelayMinutes: 0, maxAutoPerSenderPerDay: 50 } });
  mail.next.send.push("refused");
  const r = await arrive("h4", { to: "support@shop.test", as: "reply" });
  assert.equal(r.status, "needs_person");
  assert.equal(there(r.draft_id), true);
});

test("answered is counted by when the reply was sent, not by when the message came", async () => {
  const before = (await overview()).today;
  const r = await arrive("i1");
  db.prepare("UPDATE ai_runs SET created_at = ? WHERE id = ?").run(Date.now() - 2 * 86_400_000, r.id);
  await call("POST", `${B}/replies/${r.id}/send`);
  const today = (await overview()).today;
  assert.equal(today.answered, before.answered + 1);
  assert.equal(today.received, before.received);
  db.prepare("UPDATE ai_runs SET sent_at = ? WHERE id = ?").run(Date.now() - 2 * 86_400_000, r.id);
  assert.equal((await overview()).today.answered, before.answered);
});
