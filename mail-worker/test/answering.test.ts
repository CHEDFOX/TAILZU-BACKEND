// Who a business answers by itself (server/answering.ts), end to end against the stand-in mail server and a stand-in model: it starts
// with every reply waiting in Drafts; turned on, its addresses Send and a new one follows; answering only the chosen, a reply to anyone
// else still waits; the people to choose from are read from its mailbox; another account never reaches it.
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
  DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), "x0-mail-answering-")), STALWART_URL: `http://127.0.0.1:${port}`, STALWART_ADMIN_USER: "admin",
  STALWART_ADMIN_SECRET: "admin-secret", MAIL_WORKER_SECRET: SECRET, MAIL_WEBHOOK_SECRET: "hook-secret", MAIL_DOMAIN: "mail.example.online",
  VPS_IP: "203.0.113.7", OPENROUTER_API_KEY: "test-key", MAIL_NOTIFY_URL: "http://backend.test/v1/mail/notice",
});

const { buildApp } = await import("../server/app.ts");
const { sign } = await import("../server/security.ts");
const { useFetch } = await import("../server/ai/model.ts");
const { useNoticeFetch } = await import("../server/notice.ts");
const { db } = await import("../server/db.ts");
const { contactsOf } = await import("../server/answering.ts");
const { getCompany } = await import("../server/companies.ts");
const app = await buildApp();
after(() => app.close());

useFetch(async (_url, init) => {
  const b = JSON.parse(init.body) as { model: string };
  const a = { decision: "reply", reply: "Thanks, it ships tomorrow.", reason: "a simple question", kind: "order", priority: "normal", summary: "Asks about an order" };
  return { status: 200, json: async () => ({ model: b.model, choices: [{ message: { content: JSON.stringify(a) } }], usage: { cost: 0.001 } }) };
});
useNoticeFetch(async () => ({ ok: true }));

const A = "owner:aaaaaaaaaaaaaaaaaaaaaaaa", B = "owner:bbbbbbbbbbbbbbbbbbbbbbbb";
async function call(method: string, url: string, payload?: unknown) {
  const body = Buffer.from(payload === undefined ? "" : JSON.stringify(payload));
  const timestamp = Math.floor(Date.now() / 1000), nonce = crypto.randomBytes(16).toString("hex");
  const headers: Record<string, string> = { "x-tailzu-timestamp": String(timestamp), "x-tailzu-nonce": nonce, "x-tailzu-signature": sign(SECRET, { timestamp, nonce, method, pathWithQuery: url, body }) };
  if (payload !== undefined) headers["content-type"] = "application/json";
  const r = await app.inject({ method: method as "GET", url, headers, ...(payload === undefined ? {} : { payload: body }) });
  return { status: r.statusCode, json: r.json() as Record<string, any> };
}
async function arrive(to: string, messageId: string) {
  const hook = Buffer.from(JSON.stringify({ events: [{ type: "message-ingest.ham", data: { to: [to], messageId } }] }));
  await app.inject({ method: "POST", url: "/hooks/stalwart", headers: { "content-type": "application/json", "x-signature": crypto.createHmac("sha256", "hook-secret").update(hook).digest("base64") }, payload: hook });
}
async function settled(messageId: string): Promise<Record<string, any>> {
  for (let i = 0; i < 100; i++) {
    const r = db.prepare("SELECT * FROM ai_runs WHERE message_id = ?").get(messageId) as Record<string, any> | undefined;
    if (r && r.status !== "working") return r;
    await new Promise((res) => setTimeout(res, 30));
  }
  throw new Error("the run never settled");
}

let id = "";
const at = () => `/v1/o/${A}/businesses/${id}/answering`;

test("a business starts with every reply waiting for a person, and nobody chosen", async () => {
  const b = (await call("POST", `/v1/o/${A}/businesses`, { name: "Leaf & Co", domain: "shop.test" })).json.business;
  id = b.id;
  await call("PUT", `/v1/o/${A}/businesses/${id}/brief`, { profile: { about: "Handmade leather bags.", sendDelayMinutes: 0 } });
  assert.deepEqual(b.answering, { auto: false, to: "everyone", senders: 0 });
  const got = (await call("GET", at())).json;
  assert.deepEqual(got.answering, { auto: false, to: "everyone", senders: [] });
  assert.deepEqual(got.contacts, []);
});

test("turned on, every address sends by itself, and a new address follows the business", async () => {
  const out = (await call("PUT", at(), { auto: true })).json;
  assert.deepEqual(out.answering, { auto: true, to: "everyone", senders: [] });
  assert.deepEqual(out.business.addresses.map((a: any) => a.aiMode), ["send"]);
  const added = (await call("POST", `/v1/o/${A}/businesses/${id}/addresses`, { local: "support" })).json.business;
  assert.deepEqual(added.addresses.map((a: any) => [a.email, a.aiMode]), [["hello@shop.test", "send"], ["support@shop.test", "send"]]);
});

test("answering everyone, a reply goes by itself", async () => {
  mail.deliver({ id: "m1", messageId: "<m1@c>", from: "asha@customer.test", name: "Asha", to: "hello@shop.test", subject: "My order", text: "When does it ship?" });
  await arrive("hello@shop.test", "<m1@c>");
  assert.equal((await settled("<m1@c>")).status, "sent");
});

test("the people to choose from are whoever it has exchanged mail with: never itself, a robot or a draft", async () => {
  mail.deliver({ id: "m2", messageId: "<m2@c>", from: "no-reply@bank.test", to: "hello@shop.test", subject: "Statement", text: "Your statement." });
  const got = (await call("GET", at())).json.contacts as Array<{ email: string; name: string }>;
  assert.deepEqual(got.map((c) => c.email), ["asha@customer.test"]);
  assert.equal(got[0]!.name, "Asha");
  // Both sides of a conversation count, the newest first, each once.
  const c = getCompany(id);
  assert.deepEqual(contactsOf([
    { from: [{ email: "hello@shop.test" }], to: [{ email: "Ravi@Supplier.test", name: "Ravi" }], cc: [{ email: "asha@customer.test" }] },
    { from: [{ email: "ravi@supplier.test" }], to: [{ email: "support@shop.test" }] },
    { from: [{ email: "draft@someone.test" }], keywords: { $draft: true } },
  ], c).map((x) => x.email), ["ravi@supplier.test", "asha@customer.test"]);
});

test("answering only the chosen: their mail is answered, anyone else's waits in Drafts", async () => {
  const out = (await call("PUT", at(), { to: "selected", add: "Asha@Customer.test" })).json.answering;
  assert.deepEqual(out, { auto: true, to: "selected", senders: ["asha@customer.test"] });
  assert.deepEqual((await call("GET", `/v1/o/${A}/businesses/${id}`)).json.business.answering, { auto: true, to: "selected", senders: 1 });

  mail.deliver({ id: "m3", messageId: "<m3@c>", from: "asha@customer.test", name: "Asha", to: "hello@shop.test", subject: "Another order", text: "And this one?" });
  await arrive("hello@shop.test", "<m3@c>");
  assert.equal((await settled("<m3@c>")).status, "sent");

  mail.deliver({ id: "m4", messageId: "<m4@c>", from: "stranger@elsewhere.test", to: "hello@shop.test", subject: "Hello", text: "Do you ship abroad?" });
  await arrive("hello@shop.test", "<m4@c>");
  const run = await settled("<m4@c>");
  assert.deepEqual([run.status, run.mode, run.reason], ["drafted", "draft", "not one of the senders chosen to answer automatically"]);

  // Taken away again, they wait too.
  assert.deepEqual((await call("PUT", at(), { remove: "asha@customer.test" })).json.answering.senders, []);
});

test("what is not an address, the business's own address, and another account are refused", async () => {
  assert.equal((await call("PUT", at(), { add: "not an address" })).status, 400);
  assert.equal((await call("PUT", at(), { add: "hello@shop.test" })).status, 400);
  assert.equal((await call("PUT", at(), { to: "nobody" })).status, 400);
  assert.equal((await call("GET", `/v1/o/${B}/businesses/${id}/answering`)).status, 404);
  assert.equal((await call("PUT", `/v1/o/${B}/businesses/${id}/answering`, { auto: false })).status, 404);
  assert.equal((await call("GET", at())).json.answering.auto, true);
});

test("turned off, every reply waits for a person again; an address the AI is off on stays off when it is turned back on", async () => {
  assert.deepEqual((await call("PUT", at(), { auto: false })).json.business.addresses.map((a: any) => a.aiMode), ["draft", "draft"]);
  const support = (await call("GET", `/v1/o/${A}/businesses/${id}`)).json.business.addresses.find((a: any) => a.email === "support@shop.test");
  await call("PATCH", `/v1/o/${A}/businesses/${id}/addresses/${support.id}`, { aiMode: "off" });
  assert.deepEqual((await call("PUT", at(), { auto: true })).json.business.addresses.map((a: any) => a.aiMode), ["send", "off"]);
});

test("an address is added with the name it sends as: a word before the business's name, after it, or neither", async () => {
  const names = async () => Object.fromEntries(((await call("GET", `/v1/o/${A}/businesses/${id}`)).json.business.addresses as any[]).map((a) => [a.email, a.displayName]));
  await call("POST", `/v1/o/${A}/businesses/${id}/addresses`, { local: "sales", nameBefore: "Sales" });
  await call("POST", `/v1/o/${A}/businesses/${id}/addresses`, { local: "billing", nameAfter: "Billing" });
  await call("POST", `/v1/o/${A}/businesses/${id}/addresses`, { local: "press", nameBefore: "  ", nameAfter: "" });
  assert.deepEqual(await names(), { "hello@shop.test": "", "support@shop.test": "", "sales@shop.test": "Sales Leaf & Co", "billing@shop.test": "Leaf & Co Billing", "press@shop.test": "" });
  // Changed the same way; emptied, it sends as the business again.
  const sales = (await call("GET", `/v1/o/${A}/businesses/${id}`)).json.business.addresses.find((a: any) => a.email === "sales@shop.test");
  await call("PATCH", `/v1/o/${A}/businesses/${id}/addresses/${sales.id}`, { nameBefore: "", nameAfter: "Orders" });
  assert.equal((await names())["sales@shop.test"], "Leaf & Co Orders");
  await call("PATCH", `/v1/o/${A}/businesses/${id}/addresses/${sales.id}`, { nameBefore: "", nameAfter: "" });
  assert.equal((await names())["sales@shop.test"], "");
});
