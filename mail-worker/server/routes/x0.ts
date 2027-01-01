/**
 * WHAT X0 BOT'S SERVER ASKS OF THE MAIL WORKER: every route signed (security.ts), every route inside one X0 account (`:owner`, in the
 * signed path, so no call can reach another account's businesses: another's is "no such business").
 *
 *   GET    /v1/o/:owner/businesses                          the account's businesses, their addresses and modes, whether each is set up
 *   POST   /v1/o/:owner/businesses                          { name, domain, local?, aliases?, dailyUsd? }: the domain and its mailbox made
 *   POST   /v1/o/:owner/personal                            { name, local }: a person's own address on the shared domain (personal.ts), then a
 *                                                           business like the rest to every route here, but those that are a business's alone
 *   GET    /v1/o/:owner/businesses/:id                      one
 *   PATCH  /v1/o/:owner/businesses/:id                      { name?, signature?, dailyUsd? }
 *   DELETE /v1/o/:owner/businesses/:id                      the business and its mailbox (its mail goes with it)
 *   GET    /v1/o/:owner/businesses/:id/dns                  the records to add at the domain's DNS, each checked live
 *   POST   /v1/o/:owner/businesses/:id/addresses            { local, label?, nameBefore?, nameAfter? }: the two words round the business's name it sends as
 *   PATCH  /v1/o/:owner/businesses/:id/addresses/:aid       { label?, aiMode?, displayName? | nameBefore?, nameAfter?, autoReply? }
 *   DELETE /v1/o/:owner/businesses/:id/addresses/:aid
 *   GET    /v1/o/:owner/businesses/:id/brief                { profile, saved }: what the AI knows and how it writes; saved once a person kept one
 *   PUT    /v1/o/:owner/businesses/:id/brief                { profile }
 *   POST   /v1/o/:owner/businesses/:id/brief/draft          { url?, web? }: a brief drafted from the business's website (its domain by default)
 *                                                           and from `web`, what other sites say of it (X0 Bot's own search); not kept
 *   GET    /v1/o/:owner/businesses/:id/activity?limit=      every message the AI looked at: how it was sorted, what it did and why
 *   GET    /v1/o/:owner/businesses/:id/replies/:run         a draft beside the message it answers
 *   PUT    /v1/o/:owner/businesses/:id/replies/:run         { text }: new words (a scheduled one stops); the AI learns from them
 *   POST   /v1/o/:owner/businesses/:id/replies/:run/rewrite { instruction }: written again as asked, still a draft
 *   POST   /v1/o/:owner/businesses/:id/replies/:run/send    sent now
 *   POST   /v1/o/:owner/businesses/:id/replies/:run/stop    a scheduled one waits as a draft
 *   DELETE /v1/o/:owner/businesses/:id/replies/:run         thrown away
 *   POST   /v1/o/:owner/businesses/:id/mail-app-password    { password }: for a phone or desktop mail app
 *   GET    /v1/o/:owner/businesses/:id/folders              all its mail, the main address's own, one per alias, the system folders, others
 *   GET    /v1/o/:owner/businesses/:id/messages?folder=&page=&q=  a folder's conversations, newest first, 30 a page, each with the AI's last word
 *   GET    /v1/o/:owner/businesses/:id/threads/:tid?peek=   one conversation, every message's text (the unread ones marked read; peek=1: left as they are)
 *   POST   /v1/o/:owner/businesses/:id/threads/:tid/:action read, unread, star, unstar, archive, trash, junk, inbox
 *   GET    /v1/o/:owner/businesses/:id/threads/:tid/files/:eid/:blob   one attachment's file (only one of that message, in that conversation)
 *   POST   /v1/o/:owner/businesses/:id/send                 { from, to, cc?, subject, text, replyTo? | forward? }: sent from one of its addresses
 *   POST   /v1/o/:owner/businesses/:id/write                { replyTo?, from?, instruction }: the AI writes it, a draft for the person
 *   GET    /v1/o/:owner/businesses/:id/rules                each rule as a sentence
 *   POST   /v1/o/:owner/businesses/:id/rules                { name?, field, op, value, action, target? }: one rule added
 *   DELETE /v1/o/:owner/businesses/:id/rules/:rid           removed
 *   POST   /v1/o/:owner/businesses/:id/rules/:rid/toggle    on, or off
 *   GET    /v1/o/:owner/businesses/:id/answering            { answering: { auto, to, senders }, contacts }: who it answers by itself, and who it has exchanged mail with
 *   PUT    /v1/o/:owner/businesses/:id/answering            { auto?, to?, senders?, add?, remove? } -> { answering, business }
 *   GET    /v1/o/:owner/overview                            the businesses, what waits for a person, the last 24 hours in numbers, and the
 *                                                           domain a personal address of theirs could be on, while they have none
 *   GET    /v1/o/:owner/spend?since=                        what each business's AI spent per day, for the account's bill
 *   DELETE /v1/o/:owner                                     every business of the account, with its mail (the account was deleted)
 *
 * Errors: { code, message } with the message in words for a person; 400 bad input, 404 not found, 409 too late, 401 not signed.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { config, hosts } from "../config.ts";
import { businessOnly, createCompany, createPersonal, deleteCompany, getCompany, InputError, listCompanies, setMailAppPassword, updateAddress, updateCompany,
  addAddress, removeAddress, type Company } from "../companies.ts";
import { answering, contacts, setAnswering } from "../answering.ts";
import { forgetOwner } from "../personal.ts";
import { openDomain } from "../personalDomain.ts";
import { check, expected } from "../dns.ts";
import { domains, StalwartError } from "../stalwart.ts";
import { getProfile, saveProfile } from "../ai/prompt.ts";
import { AiError } from "../ai/model.ts";
import { activityView, allowance, allowed, cancelScheduled, counts, discardDraft, draftView, editDraft, rewriteDraft, sendNow, spend, waiting } from "../ai/engine.ts";
import { draftBrief } from "../ai/brief.ts";
import { act, addRule, attachment, folders, messages, removeRule, ruleViews, send, thread, toggleRule, write, type ThreadAction } from "../inbox.ts";
import { NonceCache, refused } from "../security.ts";

const OWNER = /^[A-Za-z0-9:_-]{8,80}$/;
const nonces = new NonceCache();

type P = { owner: string; id?: string; aid?: string; run?: string; tid?: string; action?: string; rid?: string; eid?: string; blob?: string };
const params = (req: FastifyRequest) => req.params as P;
const body = (req: FastifyRequest) => (req.body ?? {}) as Record<string, unknown>;
const business = (req: FastifyRequest): Company => getCompany(String(params(req).id), params(req).owner);
const threadIdOf = (req: FastifyRequest): string => {
  const t = String(params(req).tid ?? "");
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(t)) throw new InputError("No such conversation.");
  return t;
};
const ruleIdOf = (req: FastifyRequest): number => {
  const n = Number(params(req).rid);
  if (!Number.isInteger(n) || n < 1) throw new InputError("No such rule.");
  return n;
};
const runId = (req: FastifyRequest): number => {
  const n = Number(params(req).run);
  if (!Number.isInteger(n) || n < 1) throw new InputError("No such reply.");
  return n;
};

/** What X0 Bot shows of a business: never the mail server's own ids. `ready` once its brief was kept (X0 Bot's set-up asks until then). */
export function view(c: Company) {
  const a = allowance(c);
  return {
    id: c.id, name: c.name, domain: c.domain, email: c.email, signature: c.signature, ready: getProfile(c.id).saved,
    // A person's own, on the shared domain; else where a phone's or a computer's mail app connects (once the business set a password for it).
    ...(c.personal ? { personal: true } : { mailApp: { incoming: hosts.imap, outgoing: hosts.smtp, user: c.email } }),
    allowance: { spentUsd: Math.round(a.spentUsd * 10_000) / 10_000, capUsd: a.capUsd },
    addresses: c.addresses.map((x) => ({ id: x.id, email: x.email, label: x.label, isPrimary: x.isPrimary, aiMode: x.aiMode, displayName: x.displayName, autoReply: x.autoReply })),
    // Who it answers by itself (answering.ts): the count, not the list, which the rules page reads on its own.
    answering: { auto: answering(c).auto, to: c.replyTo, senders: c.replySenders.length },
  };
}

function failed(reply: FastifyReply, e: unknown) {
  if (e instanceof InputError) return reply.code(/no such/i.test(e.message) ? 404 : 400).send({ code: "bad_request", message: e.message });
  if (e instanceof AiError) return reply.code(e.status && e.status >= 400 && e.status < 500 ? e.status : 502).send({ code: "ai", message: e.message });
  if (e instanceof StalwartError) return reply.code(502).send({ code: "mail_server", message: `The mail server said: ${e.message}` });
  console.error("[mail-worker] failed:", (e as Error)?.message);
  return reply.code(500).send({ code: "failed", message: "Something went wrong on the mail server. Try again in a moment." });
}

export async function x0Routes(app: FastifyInstance) {
  // Signed by X0 Bot's server, and inside one account, before anything else is read.
  app.addHook("preHandler", async (req, reply) => {
    const why = refused(config.workerSecret, req.headers, req.method, req.url, (req as unknown as { rawBody?: Buffer }).rawBody ?? Buffer.alloc(0), nonces);
    if (why) return reply.code(401).send({ code: "auth", message: "Not signed." });
    if (!OWNER.test(params(req).owner ?? "")) return reply.code(400).send({ code: "bad_request", message: "No such account." });
  });
  const route = (fn: (req: FastifyRequest, reply: FastifyReply) => Promise<unknown> | unknown) =>
    async (req: FastifyRequest, reply: FastifyReply) => { try { return await fn(req, reply); } catch (e) { return failed(reply, e); } };

  app.get("/v1/o/:owner/businesses", route((req) => ({ businesses: listCompanies(params(req).owner).map(view) })));
  app.post("/v1/o/:owner/businesses", route(async (req, reply) => {
    const b = body(req);
    const c = await createCompany({ owner: params(req).owner, name: b.name, domain: b.domain, local: b.local, aliases: b.aliases, dailyUsd: b.dailyUsd });
    return reply.code(201).send({ business: view(c) });
  }));
  app.post("/v1/o/:owner/personal", route(async (req, reply) =>
    reply.code(201).send({ business: view(await createPersonal({ owner: params(req).owner, name: body(req).name, local: body(req).local })) })));
  app.get("/v1/o/:owner/businesses/:id", route((req) => ({ business: view(business(req)) })));
  app.patch("/v1/o/:owner/businesses/:id", route(async (req) => {
    const c = business(req);
    const b = body(req);
    return { business: view(await updateCompany(c.id, { name: b.name, signature: b.signature, dailyUsd: b.dailyUsd })) };
  }));
  app.delete("/v1/o/:owner/businesses/:id", route(async (req) => {
    await deleteCompany(business(req).id);
    return { ok: true };
  }));

  app.get("/v1/o/:owner/businesses/:id/dns", route(async (req) => {
    const c = business(req);
    businessOnly(c, "A personal address needs no records of its own.");
    const d = (await domains.list()).find((x) => x.name.toLowerCase() === c.domain);
    const zone = d ? (await domains.get(d.id))?.dnsZoneFile ?? "" : "";
    return { domain: c.domain, records: await check(expected(c.domain, zone)) };
  }));

  app.post("/v1/o/:owner/businesses/:id/addresses", route(async (req) => {
    const b = body(req);
    return { business: view(await addAddress(business(req).id, { local: b.local, label: b.label, nameBefore: b.nameBefore, nameAfter: b.nameAfter })) };
  }));
  app.patch("/v1/o/:owner/businesses/:id/addresses/:aid", route(async (req) => {
    const b = body(req);
    return { business: view(await updateAddress(business(req).id, Number(params(req).aid), { label: b.label, aiMode: b.aiMode, displayName: b.displayName, autoReply: b.autoReply, nameBefore: b.nameBefore, nameAfter: b.nameAfter })) };
  }));
  app.delete("/v1/o/:owner/businesses/:id/addresses/:aid", route(async (req) => ({ business: view(await removeAddress(business(req).id, Number(params(req).aid))) })));

  app.get("/v1/o/:owner/businesses/:id/brief", route((req) => getProfile(business(req).id)));
  app.put("/v1/o/:owner/businesses/:id/brief", route((req) => ({ profile: saveProfile(business(req).id, (body(req).profile ?? {}) as Record<string, unknown>) })));
  app.post("/v1/o/:owner/businesses/:id/brief/draft", route(async (req) => {
    const c = business(req);
    businessOnly(c, "A personal address has no website to read.");
    allowed(c);
    const url = typeof body(req).url === "string" ? String(body(req).url).slice(0, 300) : undefined;
    // What the web says of it, where X0 Bot's server looked (its own search; this worker reaches only the business's site).
    return draftBrief(c, url, undefined, body(req).web);
  }));

  app.get("/v1/o/:owner/businesses/:id/activity", route((req) => {
    const limit = Math.min(200, Math.max(1, Number((req.query as { limit?: string }).limit) || 50));
    return { runs: activityView(business(req).id, limit) };
  }));
  app.get("/v1/o/:owner/businesses/:id/replies/:run", route(async (req) => draftView(business(req).id, runId(req))));
  app.put("/v1/o/:owner/businesses/:id/replies/:run", route(async (req) => {
    await editDraft(business(req).id, runId(req), String(body(req).text ?? ""));
    return { ok: true };
  }));
  app.post("/v1/o/:owner/businesses/:id/replies/:run/rewrite", route(async (req) => rewriteDraft(business(req).id, runId(req), String(body(req).instruction ?? ""))));
  app.post("/v1/o/:owner/businesses/:id/replies/:run/send", route(async (req) => {
    await sendNow(business(req).id, runId(req));
    return { ok: true };
  }));
  app.post("/v1/o/:owner/businesses/:id/replies/:run/stop", route(async (req) => {
    await cancelScheduled(business(req).id, runId(req));
    return { ok: true };
  }));
  app.delete("/v1/o/:owner/businesses/:id/replies/:run", route(async (req) => {
    await discardDraft(business(req).id, runId(req));
    return { ok: true };
  }));

  app.post("/v1/o/:owner/businesses/:id/mail-app-password", route(async (req) => {
    await setMailAppPassword(business(req).id, body(req).password);
    return { ok: true };
  }));

  // The mailbox itself (inbox.ts): its folders, its conversations, what can be done to one, mail sent from it, and its rules.
  app.get("/v1/o/:owner/businesses/:id/folders", route(async (req) => ({ folders: await folders(business(req)) })));
  app.get("/v1/o/:owner/businesses/:id/messages", route(async (req) => {
    const q = (req.query ?? {}) as { folder?: unknown; page?: unknown; q?: unknown };
    return messages(business(req), {
      ...(typeof q.folder === "string" ? { folder: q.folder.slice(0, 80) } : {}), page: Number(q.page) || 0,
      ...(typeof q.q === "string" && q.q.trim() ? { q: q.q.slice(0, 100) } : {}),
    });
  }));
  app.get("/v1/o/:owner/businesses/:id/threads/:tid", route(async (req) => thread(business(req), threadIdOf(req), { peek: (req.query as { peek?: unknown }).peek === "1" })));
  // One attachment's file, as itself (not JSON): X0 Bot streams it on to the person who may see it.
  app.get("/v1/o/:owner/businesses/:id/threads/:tid/files/:eid/:blob", route(async (req, reply) => {
    const p = params(req);
    const eid = String(p.eid ?? ""), blob = String(p.blob ?? "");
    if (!/^[A-Za-z0-9_-]{1,80}$/.test(eid) || !/^[A-Za-z0-9_.:-]{1,200}$/.test(blob)) throw new InputError("No such attachment.");
    const f = await attachment(business(req), threadIdOf(req), eid, blob);
    return reply.header("content-type", f.type).header("content-length", String(f.body.length))
      .header("content-disposition", `inline; filename*=UTF-8''${encodeURIComponent(f.name)}`).header("cache-control", "private, no-store").send(f.body);
  }));
  app.post("/v1/o/:owner/businesses/:id/threads/:tid/:action", route(async (req) => {
    await act(business(req), threadIdOf(req), String(params(req).action) as ThreadAction);
    return { ok: true };
  }));
  app.post("/v1/o/:owner/businesses/:id/send", route(async (req) => {
    const b = body(req);
    return { ok: true, ...(await send(business(req), { from: b.from, to: b.to, cc: b.cc, subject: b.subject, text: b.text, replyTo: b.replyTo, forward: b.forward })) };
  }));
  app.post("/v1/o/:owner/businesses/:id/write", route(async (req) => {
    const b = body(req);
    return write(business(req), { replyTo: b.replyTo, from: b.from, instruction: b.instruction });
  }));
  app.get("/v1/o/:owner/businesses/:id/rules", route((req) => ({ rules: ruleViews(business(req).id) })));
  app.post("/v1/o/:owner/businesses/:id/rules", route(async (req) => {
    const b = body(req);
    return { rules: await addRule(business(req).id, { name: b.name, field: b.field, op: b.op, value: b.value, action: b.action, target: b.target }) };
  }));
  app.delete("/v1/o/:owner/businesses/:id/rules/:rid", route(async (req) => ({ rules: await removeRule(business(req).id, ruleIdOf(req)) })));
  app.post("/v1/o/:owner/businesses/:id/rules/:rid/toggle", route(async (req) => ({ rules: await toggleRule(business(req).id, ruleIdOf(req)) })));

  app.get("/v1/o/:owner/businesses/:id/answering", route(async (req) => {
    const c = business(req);
    businessOnly(c, "Replies from a personal address wait for you to send them.");
    return { answering: answering(c), contacts: await contacts(c) };
  }));
  app.put("/v1/o/:owner/businesses/:id/answering", route((req) => {
    const c = business(req);
    const b = body(req);
    const out = setAnswering(c.id, { auto: b.auto, to: b.to, senders: b.senders, add: b.add, remove: b.remove });
    return { answering: out, business: view(getCompany(c.id)) };
  }));

  app.get("/v1/o/:owner/overview", route((req) => {
    const list = listCompanies(params(req).owner);
    const ids = list.map((c) => c.id);
    const domain = list.some((c) => c.personal) ? "" : openDomain();
    return { businesses: list.map(view), waiting: waiting(ids), today: counts(ids, Date.now() - 86_400_000), ...(domain ? { personalDomain: domain } : {}) };
  }));
  app.get("/v1/o/:owner/spend", route((req) => {
    const since = Math.max(0, Number((req.query as { since?: string }).since) || Date.now() - 31 * 86_400_000);
    return { days: spend(listCompanies(params(req).owner).map((c) => c.id), since) };
  }));
  app.delete("/v1/o/:owner", route(async (req) => {
    for (const c of listCompanies(params(req).owner)) await deleteCompany(c.id);
    forgetOwner(params(req).owner);
    return { ok: true };
  }));
}
