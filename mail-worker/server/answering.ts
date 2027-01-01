// WHO A BUSINESS ANSWERS BY ITSELF. One setting for the whole business, beside each address's own mode (companies.ts):
//
//   auto      some address Sends: replies go by themselves (after the brief's short wait; money, legal matters, complaints and anything the
//             AI is unsure of still wait as drafts). Off: every reply waits in Drafts for a person. Turning it on sets every address the
//             AI answers to Send (all of them, where the AI was off on every one); turning it off sets each sending address to Draft.
//   to        "everyone": whoever writes. "selected": only the senders the business chose; a reply to anyone else waits in Drafts.
//   senders   the chosen ones, as email addresses.
//
// And the people to choose from (`contacts`): whoever the business has exchanged mail with, newest first, read from its mailbox.
import { db } from "./db.ts";
import { businessOnly, getCompany, InputError, type Company } from "./companies.ts";
import { Mailbox } from "./stalwart.ts";

export type Answering = { auto: boolean; to: "everyone" | "selected"; senders: string[] };
export type Contact = { email: string; name: string };

/** The most senders a business may choose, and the most people offered to choose from. */
export const SENDERS_MAX = 200;
export const CONTACTS_MAX = 60;
const EMAIL_RE = /^[^\s@<>"',;]{1,64}@[a-z0-9](?:[a-z0-9.-]{0,251}[a-z0-9])?\.[a-z]{2,63}$/;

export function cleanSender(v: unknown): string {
  const s = String(v ?? "").trim().toLowerCase();
  if (!EMAIL_RE.test(s)) throw new InputError(`"${s.slice(0, 80)}" is not an email address.`);
  return s;
}

export function answering(c: Company): Answering {
  return { auto: c.addresses.some((a) => a.aiMode === "send"), to: c.replyTo, senders: c.replySenders };
}

/** Whether a reply to this sender may go by itself: always where the business answers everyone, only the chosen where it chose. */
export function mayAnswer(c: Company, sender: string): boolean {
  return c.replyTo !== "selected" || c.replySenders.includes(sender.trim().toLowerCase());
}

/**
 * A change: any of auto, to, the whole list (`senders`), or one sender added or taken away.
 */
export function setAnswering(companyId: string, patch: { auto?: unknown; to?: unknown; senders?: unknown; add?: unknown; remove?: unknown }): Answering {
  const c = getCompany(companyId);
  businessOnly(c, "Replies from a personal address wait for you to send them.");
  let to = c.replyTo;
  if (patch.to !== undefined) {
    if (patch.to !== "everyone" && patch.to !== "selected") throw new InputError("Answer everyone, or the ones you select.");
    to = patch.to;
  }
  let senders = c.replySenders;
  if (patch.senders !== undefined) {
    if (!Array.isArray(patch.senders)) throw new InputError("The senders are a list of email addresses.");
    senders = [...new Set(patch.senders.map(cleanSender))];
  }
  if (patch.add !== undefined && String(patch.add).trim()) {
    const one = cleanSender(patch.add);
    if (c.addresses.some((a) => a.email === one)) throw new InputError("That is one of this business's own addresses.");
    senders = senders.includes(one) ? senders : [...senders, one];
  }
  if (patch.remove !== undefined && String(patch.remove).trim()) {
    const one = String(patch.remove).trim().toLowerCase();
    senders = senders.filter((x) => x !== one);
  }
  if (senders.length > SENDERS_MAX) throw new InputError(`That is more than ${SENDERS_MAX} senders. Answer everyone instead, or take some away.`);
  db.prepare("UPDATE companies SET reply_to = ?, reply_senders = ? WHERE id = ?").run(to, JSON.stringify(senders), companyId);
  if (patch.auto !== undefined) {
    const auto = patch.auto === true || patch.auto === "true";
    if (auto) {
      const some = c.addresses.some((a) => a.aiMode !== "off");
      db.prepare(`UPDATE addresses SET ai_mode = 'send' WHERE company_id = ?${some ? " AND ai_mode != 'off'" : ""}`).run(companyId);
    } else {
      db.prepare("UPDATE addresses SET ai_mode = 'draft' WHERE company_id = ? AND ai_mode = 'send'").run(companyId);
    }
  }
  return answering(getCompany(companyId));
}

type Addr = { name?: string | null; email?: string | null };
type Mail = { from?: Addr[] | null; to?: Addr[] | null; cc?: Addr[] | null; keywords?: Record<string, boolean> | null };

/** From a mailbox's latest mail, the people on the other side of it: never the business's own addresses, a robot's, or a draft's. */
export function contactsOf(emails: Mail[], c: Company, max = CONTACTS_MAX): Contact[] {
  const out = new Map<string, Contact>();
  for (const e of emails) {
    if (e.keywords?.$draft || e.keywords?.$junk) continue;
    for (const a of [...(e.from ?? []), ...(e.to ?? []), ...(e.cc ?? [])]) {
      const email = String(a?.email ?? "").trim().toLowerCase();
      if (!EMAIL_RE.test(email) || email.endsWith(`@${c.domain}`)) continue;
      if (/^(no-?reply|do-?not-?reply|mailer-daemon|postmaster|bounces?)([+.-]|@)/.test(email)) continue;
      const name = String(a?.name ?? "").trim().slice(0, 80);
      const had = out.get(email);
      if (!had) out.set(email, { email, name });
      else if (!had.name && name) had.name = name;
      if (out.size >= max) return [...out.values()];
    }
  }
  return [...out.values()];
}

/** Whoever the business has exchanged mail with, newest first. A mailbox that cannot be read just now: nobody (the page still adds by hand). */
export async function contacts(c: Company): Promise<Contact[]> {
  try {
    const box = new Mailbox(c.email);
    const ids = ((await box.call("Email/query", { sort: [{ property: "receivedAt", isAscending: false }], limit: 300 })).ids ?? []) as string[];
    if (!ids.length) return [];
    const list = ((await box.call("Email/get", { ids, properties: ["from", "to", "cc", "keywords"] })).list ?? []) as Mail[];
    return contactsOf(list, c);
  } catch {
    return [];
  }
}
