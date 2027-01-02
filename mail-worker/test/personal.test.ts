// People's own addresses on one shared domain (personal.ts, personalDomain.ts), over the signed API and against a stand-in mail server:
// nobody gets one until the domain is opened, and a domain with somebody else's mailboxes never is; the address is ready as it is made; a
// name taken is nobody else's for good, however it is punctuated; names and sender names that speak for us are refused; replies wait for the
// person; so many recipients a day; what is a business's alone is refused; one removed never takes the domain or another's mailbox with it.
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
  DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), "x0-mail-personal-")), STALWART_URL: `http://127.0.0.1:${port}`, STALWART_ADMIN_USER: "admin",
  STALWART_ADMIN_SECRET: "admin-secret", MAIL_WORKER_SECRET: SECRET, MAIL_WEBHOOK_SECRET: "hook-secret", MAIL_DOMAIN: "mail.example.online",
  VPS_IP: "203.0.113.7", OPENROUTER_API_KEY: "test-key", MAIL_PERSONAL_DOMAIN: "people.test", MAIL_PERSONAL_SENDS: "4", MAIL_PERSONAL_DAILY_USD: "0.01",
});

const { buildApp } = await import("../server/app.ts");
const { sign } = await import("../server/security.ts");
const { useFetch } = await import("../server/ai/model.ts");
const { db, now } = await import("../server/db.ts");
const { config } = await import("../server/config.ts");
const { cleanPersonalLocal, cleanPersonName, reserved } = await import("../server/personal.ts");
const { openDomain, openPersonalDomain } = await import("../server/personalDomain.ts");
const { companyForAddress } = await import("../server/companies.ts");
const app = await buildApp();
after(() => app.close());

const asked: string[] = [];
const answers: Record<string, unknown>[] = [];
useFetch(async (_url, init) => {
  const b = JSON.parse(init.body) as { model: string; messages: { content: string }[] };
  asked.push(b.messages[0]!.content);
  return { status: 200, json: async () => ({ model: b.model, choices: [{ message: { content: JSON.stringify(answers.shift()) } }], usage: { cost: 0.004 } }) };
});

const [PRIYA, RAVI, NEW] = ["mail:aaaaaaaaaaaaaaaaaaaaaaaa", "mail:bbbbbbbbbbbbbbbbbbbbbbbb", "mail:cccccccccccccccccccccccc"];
async function call(method: string, url: string, payload?: unknown) {
  const body = Buffer.from(payload === undefined ? "" : JSON.stringify(payload));
  const timestamp = Math.floor(Date.now() / 1000), nonce = crypto.randomBytes(16).toString("hex");
  const headers: Record<string, string> = { "x-tailzu-timestamp": String(timestamp), "x-tailzu-nonce": nonce, "x-tailzu-signature": sign(SECRET, { timestamp, nonce, method, pathWithQuery: url, body }) };
  if (payload !== undefined) headers["content-type"] = "application/json";
  const r = await app.inject({ method: method as "GET", url, headers, ...(payload === undefined ? {} : { payload: body }) });
  return { status: r.statusCode, json: r.json() as Record<string, any> };
}
const take = (owner: string, name: string, local: string) => call("POST", `/v1/o/${owner}/personal`, { name, local });
async function arrive(to: string, messageId: string): Promise<number> {
  const hook = Buffer.from(JSON.stringify({ events: [{ type: "message-ingest.ham", data: { to: [to], messageId } }] }));
  const r = await app.inject({ method: "POST", url: "/hooks/stalwart", headers: { "content-type": "application/json", "x-signature": crypto.createHmac("sha256", "hook-secret").update(hook).digest("base64") }, payload: hook });
  return (r.json() as { queued: number }).queued;
}
async function settled(messageId: string): Promise<Record<string, any>> {
  for (let i = 0; i < 100; i++) {
    const r = db.prepare("SELECT * FROM ai_runs WHERE message_id = ?").get(messageId) as Record<string, any> | undefined;
    if (r && r.status !== "working") return r;
    await new Promise((res) => setTimeout(res, 30));
  }
  throw new Error("the run never settled");
}

const gone = Object.assign(new Error("none"), { code: "ENOTFOUND" });
const NO_DNS = { resolveMx: async () => { throw gone; }, resolveTxt: async () => { throw gone; }, resolveSrv: async () => { throw gone; } } as never;
const DNS = {
  resolveMx: async () => [{ exchange: "mx.mail.example.online", priority: 10 }],
  resolveTxt: async (name: string) => [[name.includes("._domainkey.") ? "v=DKIM1; k=rsa; p=KEY" : name.startsWith("_dmarc.") ? "v=DMARC1; p=quarantine; adkim=r; aspf=r" : "v=spf1 mx include:spf.mail.example.online ~all"]],
  resolveSrv: async () => { throw gone; },
} as never;

test("nobody gets an address until the domain is open: on the mail server, nobody else's, and its records in place", async () => {
  assert.equal((await call("GET", `/v1/o/${PRIYA}/overview`)).json.personalDomain, undefined);
  assert.match((await take(PRIYA, "Priya Nair", "priya")).json.message, /aren't open yet/);

  // A slip in the setting: a domain with a mailbox that is not one of ours here.
  mail.store.Domain.push({ id: "dc", name: "company.test" });
  mail.store.Account.push({ id: "ac", name: "support", domainId: "dc" });
  config.personalDomain = "company.test";
  await assert.rejects(openPersonalDomain(DNS), /somebody else's mailboxes/);
  assert.equal(openDomain(), "");
  config.personalDomain = "people.test";

  const first = await openPersonalDomain(NO_DNS);
  assert.equal(first.open, false);
  assert.deepEqual(first.records.map((r) => [r.kind, r.status]), [["MX", "missing"], ["SPF", "missing"], ["DMARC", "missing"]]);
  assert.match((await take(PRIYA, "Priya Nair", "priya")).json.message, /aren't open yet/);

  // No signing key made for it yet: not open, whatever its DNS says.
  assert.equal((await openPersonalDomain(DNS)).open, false);
  mail.store.Domain.find((d) => d.name === "people.test")!.dnsZoneFile = 's1._domainkey.people.test. IN TXT "v=DKIM1; k=rsa; p=KEY"\n';
  assert.equal((await openPersonalDomain(DNS)).open, true);
  assert.equal(mail.store.Domain.filter((d) => d.name === "people.test").length, 1);
  assert.equal((await call("GET", `/v1/o/${PRIYA}/overview`)).json.personalDomain, "people.test");
});

let P = "";
test("a person's address is ready as it is made, with a mailbox that holds so much, and only one each", async () => {
  const made = await take(PRIYA, "  Priya   Nair ", "Priya.Nair@people.test");
  assert.equal(made.status, 201);
  const b = made.json.business;
  P = `/v1/o/${PRIYA}/businesses/${b.id}`;
  assert.deepEqual([b.personal, b.name, b.domain, b.email, b.ready, b.mailApp], [true, "Priya Nair", "people.test", "priya.nair@people.test", true, undefined]);
  assert.deepEqual(b.addresses.map((a: any) => [a.email, a.aiMode]), [["priya.nair@people.test", "draft"]]);
  assert.equal(b.id.includes("priya"), false);
  assert.deepEqual(mail.store.Account.find((a) => a.name === "priya.nair")!.quotas, { maxDiskQuota: 1024 ** 3 });
  assert.match((await take(PRIYA, "Priya", "priya2")).json.message, /already have priya\.nair@people\.test/);
  const over = (await call("GET", `/v1/o/${PRIYA}/overview`)).json;
  assert.deepEqual([over.businesses.length, over.personalDomain], [1, undefined]);
});

test("a name taken is taken however it is punctuated, and the next person's mailbox is their own", async () => {
  assert.match((await take(RAVI, "Ravi", "priyanair")).json.message, /is taken/);
  assert.match((await take(RAVI, "Ravi", "priya-nair")).json.message, /is taken/);
  assert.equal((await take(RAVI, "Ravi Rao", "ravi")).status, 201);
  assert.equal(companyForAddress("priya.nair+shop@people.test")!.company.name, "Priya Nair");
  assert.equal(companyForAddress("ravi@people.test")!.company.name, "Ravi Rao");
  assert.equal(companyForAddress("someone@people.test"), null);
  assert.equal((await call("GET", `${P.replace(PRIYA, RAVI)}`)).status, 404);
});

test("a name the mail server already has is refused as taken, and not kept as theirs", async () => {
  mail.store.Account.push({ id: "ax", name: "meera", domainId: mail.store.Domain.find((d) => d.name === "people.test")!.id });
  const r = await take(NEW, "Meera", "meera");
  assert.deepEqual([r.status, r.json.message], [400, "meera@people.test is taken. Try another."]);
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM personal_names WHERE owner = ?").get(NEW) as { n: number }).n, 0);
});

test("names that speak for us, run a domain or wear our brand are nobody's; people's names are", () => {
  for (const x of ["admin", "adm1n", "supp0rt", "support24", "priya.support", "post-master", "postmaster", "hostmaster", "webmaster", "no-reply", "noreply", "security", "billing",
    "x0bot", "xobot", "x0-bot", "my.x0bot", "xobe", "x0be", "tailzu", "abuse", "hello", "info", "root"]) assert.equal(reserved(x), true, x);
  for (const x of ["priya", "priya.nair", "steve.jobs", "joe.root", "bill", "ali", "amelia.pope", "hellen", "sam99", "li-wei"]) assert.equal(reserved(x), false, x);
  for (const x of ["ab", "a".repeat(31), ".priya", "priya.", "pri..ya", "priya+shop", "12345", "pri ya", "प्रिया", ""]) assert.throws(() => cleanPersonalLocal(x), /Use 3 to 30/, x);
  assert.equal(cleanPersonalLocal(" Priya.Nair@else.test "), "priya.nair");
});

test("a sender's name is a person's: never ours, a team's, an address, or letters made to look like others", () => {
  for (const x of ["X0 Bot", "x0bot Support", "Xob0t", "Tailzu Security", "Support", "Supp0rt", "Admin", "priya@bank.test", "Suppоrt"]) assert.throws(() => cleanPersonName(x), /own name/, x);
  for (const x of ["Priya Nair", "प्रिया नायर", "Anne-Marie O'Neil", "Ольга Иванова", "Olga Иванова", "李伟"]) assert.equal(cleanPersonName(x), x);
  assert.equal(cleanPersonName("Priya\u202e <Nair>\r\nBcc: x"), "Priya Nair Bcc: x");
  assert.throws(() => cleanPersonName(" \u200b "), /Add your name/);
});

test("mail between two people there is read like anyone's, as a person's and not a business's, and the reply waits for them", async () => {
  mail.deliver({ id: "p1", messageId: "<p1@x>", from: "ravi@people.test", name: "Ravi", to: "priya.nair@people.test", subject: "Dinner on Friday?", text: "Are you free on Friday?" });
  answers.push({ decision: "reply", reply: "Hi Ravi, let me check and come back to you.", reason: "a plan", kind: "personal", priority: "normal", summary: "Asks about dinner on Friday" });
  assert.equal(await arrive("priya.nair@people.test", "<p1@x>"), 1);
  const run = await settled("<p1@x>");
  assert.deepEqual([run.status, run.kind, run.address], ["drafted", "personal", "priya.nair@people.test"]);
  assert.match(asked[0]!, /for Priya Nair, a person, from priya\.nair@people\.test/);
  assert.match(asked[0]!, /Never agree to money/);
  assert.doesNotMatch(asked[0]!, /company|the team|customer/);
  assert.equal(mail.submitted.length, 0);
  // Their own mail to themselves costs nothing.
  mail.deliver({ id: "p2", messageId: "<p2@x>", from: "priya.nair@people.test", to: "priya.nair@people.test", subject: "Note", text: "Milk" });
  await arrive("priya.nair@people.test", "<p2@x>");
  assert.equal((await settled("<p2@x>")).reason, "from themselves");

  assert.equal((await call("POST", `${P}/replies/${run.id}/send`)).status, 200);
  const sent = mail.emails.find((e) => e.id === mail.submitted[0])! as Record<string, any>;
  assert.deepEqual(sent.from, [{ name: "Priya Nair", email: "priya.nair@people.test" }]);
});

test("so many people a day, whoever sends: one message past it sends nothing, and a day later it opens again", async () => {
  // One went above, as the AI's reply; the day holds four.
  assert.equal((await call("POST", `${P}/send`, { to: "a@x.test, b@x.test", cc: "c@x.test", subject: "Hi", text: "Hello" })).status, 200);
  const before = mail.emails.length;
  const r = await call("POST", `${P}/send`, { to: "d@x.test", subject: "Hi", text: "Hello" });
  assert.equal(r.status, 400);
  assert.match(r.json.message, /4 people a day.*Nothing was sent/);
  assert.equal(mail.emails.length, before);
  db.prepare("UPDATE personal_use SET at = ?").run(now() - 86_400_001);
  assert.equal((await call("POST", `${P}/send`, { to: "d@x.test", subject: "Hi", text: "Hello" })).status, 200);
});

test("what is a business's alone is refused, in words", async () => {
  const A = (await call("GET", P)).json.business.addresses[0].id;
  const no: Array<[string, string, unknown]> = [
    ["POST", "/addresses", { local: "second" }], ["PATCH", `/addresses/${A}`, { aiMode: "send" }], ["PUT", "/answering", { auto: true }], ["GET", "/answering", undefined],
    ["GET", "/dns", undefined], ["POST", "/brief/draft", {}], ["POST", "/mail-app-password", { password: "long-enough-password" }],
    ["POST", "/rules", { field: "from", value: "x", action: "forward", target: "me@else.test" }], ["PATCH", "", { name: "X0 Bot Support" }],
  ];
  for (const [m, p, b] of no) assert.equal((await call(m, `${P}${p}`, b)).status, 400, `${m} ${p}`);
  // Its one address keeps the person's own name, which is changed in one place.
  await call("PATCH", `${P}/addresses/${A}`, { displayName: "X0 Bot", aiMode: "off" });
  assert.deepEqual((({ displayName, aiMode }) => [displayName, aiMode])((await call("GET", P)).json.business.addresses[0]), ["", "off"]);
  assert.equal((await call("PATCH", P, { name: "Priya N" })).json.business.name, "Priya N");
  // And nobody's business may be set up on the shared domain.
  assert.match((await call("POST", `/v1/o/${NEW}/businesses`, { name: "Mine", domain: "people.test" })).json.message, /isn't a business's own domain/);
});

test("removed: only their mailbox goes, their name stays theirs, and the day's use goes on counting", async () => {
  answers.push({ subject: "Hi", text: "Hello" }, { subject: "Hi", text: "Hello" });
  assert.equal((await call("POST", `${P}/write`, { instruction: "Say hi" })).status, 200);
  const spent = (await call("GET", P)).json.business.allowance;
  assert.deepEqual(spent, { spentUsd: 0.008, capUsd: 0.01 });
  assert.equal((await call("DELETE", P)).status, 200);
  assert.ok(mail.store.Domain.some((d) => d.name === "people.test"));
  assert.ok(mail.store.Account.some((a) => a.name === "ravi"));
  assert.equal(mail.store.Account.some((a) => a.name === "priya.nair"), false);

  assert.match((await take(NEW, "Meera", "priya.nair")).json.message, /is taken/);
  assert.match((await take(PRIYA, "Priya", "priyanair")).json.message, /You had priya\.nair@people\.test/);
  const again = await take(PRIYA, "Priya", "priya.nair");
  assert.equal(again.status, 201);
  P = `/v1/o/${PRIYA}/businesses/${again.json.business.id}`;
  assert.equal(again.json.business.allowance.spentUsd, 0.008);
  assert.equal((await call("POST", `${P}/write`, { instruction: "Say hi" })).status, 200);
  const r = await call("POST", `${P}/write`, { instruction: "Say hi" });
  assert.deepEqual([r.status, /^Your AI allowance/.test(r.json.message)], [429, true]);
});

test("the account deleted: its mailbox goes, its name is nobody's for good, and nothing says whose it was", async () => {
  assert.equal((await call("DELETE", `/v1/o/${PRIYA}`)).status, 200);
  assert.equal(mail.store.Account.some((a) => a.name === "priya.nair"), false);
  assert.match((await take(NEW, "Meera", "priya.nair")).json.message, /is taken/);
  const kept = JSON.stringify(db.prepare("SELECT * FROM personal_names").all());
  assert.equal(kept.includes("priya") || kept.includes(PRIYA), false);
});

test("three names a person, ever", async () => {
  for (const x of ["meera.one", "meera.two", "meera.three"]) {
    const made = await take(NEW, "Meera", x);
    assert.equal(made.status, 201);
    await call("DELETE", `/v1/o/${NEW}/businesses/${made.json.business.id}`);
  }
  assert.match((await take(NEW, "Meera", "meera.four")).json.message, /3 addresses already/);
  assert.equal((await take(NEW, "Meera", "meera.two")).status, 201);
});
