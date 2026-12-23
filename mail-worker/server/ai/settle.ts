// What waits for a person stops waiting once it is dealt with. The AI's row says only what the AI did; whether the message still wants an
// answer is what the mailbox says, so this looks there: the person answered it (from X0 Bot, or from any mail app), deleted it, or marked
// it as spam. Then the AI's reply to it is over: its draft is taken away, and one timed to send does not go. A second reply to the same
// customer is the one thing this must never let through.
//
//   settle(company, { threadId })   right after a person answers, deletes or marks as spam in X0 Bot
//   endsOf(box, company, runs)      just before anything is sent
//   settleAll()                     every two minutes, for what was done in a mail app, which tells nobody
import { db, now } from "../db.ts";
import { getCompany, type Company } from "../companies.ts";
import { Mailbox, unwrap } from "../stalwart.ts";

type Addr = { email: string };
type Mail = { id: string; threadId: string; mailboxIds: Record<string, boolean>; keywords: Record<string, boolean>; receivedAt: string;
  from?: Addr[] | null; to?: Addr[] | null; cc?: Addr[] | null; replyTo?: Addr[] | null; messageId?: string[] | null; inReplyTo?: string[] | null };
export type OpenRun = { id: number; email_id: string; draft_id: string | null; send_at?: number | null };
export type End = { status: "answered" | "discarded" | "sent"; reason: string };

const PROPS = ["id", "threadId", "mailboxIds", "keywords", "receivedAt", "from", "to", "cc", "replyTo", "messageId", "inReplyTo"];
const emailsOf = (...lists: (Addr[] | null | undefined)[]) => lists.flatMap((l) => (l ?? []).map((a) => a.email.toLowerCase()));

/** Which of these are over, and why, by what the mailbox holds now. One that still waits is not in the answer. */
export async function endsOf(box: Mailbox, company: Company, runs: OpenRun[]): Promise<Map<number, End>> {
  const out = new Map<number, End>();
  if (!runs.length) return out;
  const [b, m, , t, d] = await box.request([
    ["Mailbox/get", { properties: ["role"] }, "b"],
    ["Email/get", { ids: [...new Set(runs.map((r) => r.email_id))], properties: PROPS }, "m"],
    ["Thread/get", { "#ids": { resultOf: "m", name: "Email/get", path: "/list/*/threadId" } }, "h"],
    ["Email/get", { "#ids": { resultOf: "h", name: "Thread/get", path: "/list/*/emailIds" }, properties: PROPS }, "t"],
    ["Email/get", { ids: runs.flatMap((r) => (r.draft_id ? [r.draft_id] : [])), properties: ["id", "keywords", "mailboxIds"] }, "d"],
  ]);
  const boxes = unwrap("Mailbox/get", b!).list as { id: string; role: string | null }[];
  const role = (r: string) => boxes.find((x) => x.role === r)?.id ?? "";
  const messages = new Map((unwrap("Email/get", m!).list as Mail[]).map((e) => [e.id, e]));
  const drafts = new Map((unwrap("Email/get", d!).list as Mail[]).map((e) => [e.id, e]));
  const threads = new Map<string, Mail[]>();
  for (const e of unwrap("Email/get", t!).list as Mail[]) threads.set(e.threadId, [...(threads.get(e.threadId) ?? []), e]);
  const ours = new Set(company.addresses.map((a) => a.email.toLowerCase()));

  for (const r of runs) {
    const e = messages.get(r.email_id);
    // Its own reply went: the mail server sent it and its answer was lost, or a person sent the draft from their mail app.
    const draft = r.draft_id ? drafts.get(r.draft_id) : undefined;
    if (draft && !draft.keywords.$draft && draft.mailboxIds[role("sent")]) { out.set(r.id, { status: "sent", reason: "sent" }); continue; }
    if (!e) { out.set(r.id, { status: "discarded", reason: "the message was deleted" }); continue; }
    if (answered(e, threads.get(e.threadId) ?? [], ours)) { out.set(r.id, { status: "answered", reason: "answered by a person" }); continue; }
    if (e.mailboxIds[role("trash")]) out.set(r.id, { status: "discarded", reason: "the message was deleted" });
    else if (e.keywords.$junk || e.mailboxIds[role("junk")]) out.set(r.id, { status: "discarded", reason: "marked as spam" });
  }
  return out;
}

/**
 * Did a person answer this message? They did when it, or one that came after it in the same conversation, is marked answered, or has a
 * reply from one of the business's addresses to whoever wrote it. What the AI sent by itself does not count ($ai on its replies,
 * $ai_replied on what they answer): its answer about opening hours is not an answer to the refund asked for before it. Its words sent by
 * a person do ($by_person). A message passed on to somebody else is no answer.
 */
function answered(e: Mail, thread: Mail[], ours: Set<string>): boolean {
  const from = Date.parse(e.receivedAt);
  const replies = thread.filter((x) => !x.keywords.$draft && !x.keywords.$ai && x.inReplyTo?.length && ours.has(x.from?.[0]?.email.toLowerCase() ?? ""));
  return [e, ...thread.filter((x) => x.id !== e.id && Date.parse(x.receivedAt) >= from)].some((x) => {
    if (x.keywords.$answered && (!x.keywords.$ai_replied || x.keywords.$by_person)) return true;
    const writer = emailsOf(x.from, x.replyTo);
    return !ours.has(x.from?.[0]?.email.toLowerCase() ?? "")
      && replies.some((r) => r.inReplyTo!.some((id) => x.messageId?.includes(id)) && emailsOf(r.to, r.cc).some((a) => writer.includes(a)));
  });
}

/**
 * Ends one: its draft is taken away, then its row says how it ended. In that order, so one whose draft could not be taken away still waits,
 * and is ended at the next look. A timed one is stopped before anything else. False when it was sent or thrown away meanwhile.
 */
export async function end(box: Mailbox, runId: number, how: End): Promise<boolean> {
  db.prepare("UPDATE ai_runs SET status = 'drafted' WHERE id = ? AND status = 'scheduled'").run(runId);
  const r = db.prepare("SELECT email_id, draft_id, send_at FROM ai_runs WHERE id = ? AND status IN ('drafted', 'needs_person')").get(runId) as Omit<OpenRun, "id"> | undefined;
  if (!r) return false;
  if (how.status !== "sent" && r.draft_id) {
    const d = ((await box.call("Email/get", { ids: [r.draft_id], properties: ["id", "keywords"] })).list as Mail[])[0];
    if (d?.keywords.$draft) await box.call("Email/set", { destroy: [r.draft_id] });
  }
  await box.call("Email/set", { update: { [r.email_id]: { "keywords/$ai_draft": null, "keywords/$ai_scheduled": null, ...(how.status === "sent" ? { "keywords/$answered": true, "keywords/$ai_replied": true } : {}) } } }).catch(() => undefined);
  return db.prepare("UPDATE ai_runs SET status = ?, reason = ?, sent_at = ? WHERE id = ? AND draft_id IS ? AND status IN ('drafted', 'needs_person')")
    .run(how.status, how.reason, how.status === "sent" ? Math.min(r.send_at ?? now(), now()) : null, runId, r.draft_id).changes === 1;
}

/** Looks at what waits, in one conversation or the whole business, and ends what is over. Returns how many. */
export async function settle(company: Company, o: { threadId?: string } = {}): Promise<number> {
  const runs = db.prepare(`SELECT id, email_id, draft_id FROM ai_runs WHERE company_id = ? AND status IN ('drafted', 'needs_person', 'scheduled') AND email_id IS NOT NULL
    ${o.threadId ? "AND thread_id = ?" : ""} ORDER BY id DESC`).all(...(o.threadId ? [company.id, o.threadId] : [company.id])) as OpenRun[];
  const box = new Mailbox(company.email);
  let n = 0;
  for (let i = 0; i < runs.length; i += 20) {
    // One that cannot be looked at now is looked at again; the others are not kept waiting for it.
    try {
      for (const [id, how] of await endsOf(box, company, runs.slice(i, i + 20))) if (await end(box, id, how)) n++;
    } catch (e) {
      console.error("ai: could not look at what waits:", (e as Error).message);
    }
  }
  return n;
}

/** A person is about to answer this conversation: a reply timed to send in it waits, so the two cannot go together. Theirs fails, it goes then. */
export function hold(companyId: string, threadId: string): void {
  const until = now() + 5 * 60_000;
  db.prepare("UPDATE ai_runs SET send_at = ? WHERE company_id = ? AND thread_id = ? AND status = 'scheduled' AND send_at < ?").run(until, companyId, threadId, until);
}

let looking = false;
export async function settleAll(): Promise<number> {
  if (looking) return 0;
  looking = true;
  let n = 0;
  try {
    const ids = db.prepare("SELECT DISTINCT company_id AS id FROM ai_runs WHERE status IN ('drafted', 'needs_person', 'scheduled') AND email_id IS NOT NULL").all() as { id: string }[];
    for (const { id } of ids) n += await settle(getCompany(id));
  } finally {
    looking = false;
  }
  return n;
}
