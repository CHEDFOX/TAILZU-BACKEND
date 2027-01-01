// A PERSON'S OWN MAILBOX, on the one domain everybody shares (MAIL_PERSONAL_DOMAIN: priya@<it>), beside the businesses, which each bring
// a domain of their own. It is kept as a business is (companies.ts: a mailbox, one address, a brief, the AI's log), so the inbox, the
// drafts and the chat work on it as they are. What is different is here, and it follows from the domain being shared:
//
//   the name     theirs for good. Once taken it is never given to anyone else, not when the mailbox is deleted and not when the account
//                goes: whoever got it next would get the last one's mail, and could reset their passwords with it. priya.k and priyak are one
//                name. Names that speak for us or run a domain (support, admin, postmaster, our own brands) are nobody's
//   the sender   a person's name, never ours or a team's
//   sending      never by itself: the AI drafts, the person sends. And so many recipients a day (MAIL_PERSONAL_SENDS), no forwarding rules
//                and no mail app, whose mail would go round that count: one person's spam is paid for by everyone on the domain
import { createHash } from "node:crypto";
import { config } from "./config.ts";
import { db, now } from "./db.ts";
import { InputError } from "./errors.ts";

const LOCAL = /^[a-z0-9](?:[a-z0-9._-]{1,28}[a-z0-9])$/;
const SEPARATORS = /[._-]+/g;

/** Digits people write for letters, and l for i: supp0rt and adm1n read as support and admin. */
const fold = (s: string): string => s.toLowerCase().normalize("NFKC").replace(/\p{Cf}/gu, "")
  .replace(/0/g, "o").replace(/[1l|!]/g, "i").replace(/3/g, "e").replace(/4/g, "a").replace(/5/g, "s").replace(/7/g, "t");

const words = (s: string): string[] => s.split(/\s+/).filter(Boolean);
const folded = (s: string): Set<string> => new Set(words(s).map(fold));

/** Ours, anywhere in a name. */
const BRANDS = ["x0bot", "xobot", "tailzu", "xooteq", "tulmi"].map(fold);
/** Whoever holds one of these speaks for the service, or can prove to others that they run the domain (a certificate is mailed to admin@). */
const STAFF = folded(`abuse account accounts admin administrator billing chatreport compliance customercare customerservice customplan
  help helpdesk hostmaster legal mailerdaemon moderator noreply donotreply notifications official password payment payments postmaster
  privacy refund refunds safety secure security signin staff support sysadmin verification verify webmaster xobe`);
/** Taken only as the whole name: a surname may be one of them (steve.jobs). */
const WHOLE = folded(`activity ads api app autoconfig autodiscover blip bot bots bounce bounces careers ceo contact dev dns email everyone
  feedback ftp hello hi hr imap info jobs list lists login mail mailbox marketing me media mx news newsletter null office ops orders
  pop press review root sales service services smtp spam ssl status system team test undefined update updates user users www you`);

/** A name that is not a person's to take. */
export function reserved(local: string): boolean {
  const parts = local.split(SEPARATORS).filter(Boolean);
  const whole = parts.join("");
  // "support24" is support.
  const bare = (s: string): string[] => [fold(s), fold(s.replace(/\d+$/, ""))];
  if (BRANDS.some((b) => fold(whole).includes(b))) return true;
  if ([whole, ...parts].some((p) => bare(p).some((x) => STAFF.has(x)))) return true;
  return bare(whole).some((x) => WHOLE.has(x));
}

/** The part before the @, as they typed it (the domain with it or not). */
export function cleanPersonalLocal(v: unknown): string {
  const s = String(v ?? "").trim().toLowerCase().replace(/@.*$/, "");
  if (!LOCAL.test(s) || /[._-]{2}/.test(s) || !/[a-z]/.test(s)) {
    throw new InputError("Use 3 to 30 letters, digits, dots or dashes, with at least one letter, starting and ending with a letter or a digit.");
  }
  if (reserved(s)) throw new InputError(`${s} can't be used. Try your own name.`);
  return s;
}

/** Which name it is, however it is punctuated (priya.k and priya-k are priyak), kept as a hash: a name outlives the account it was. */
const keyOf = (local: string, domain: string): string => createHash("sha256").update(`${local.replace(SEPARATORS, "")}@${domain}`).digest("hex");

/** Names a sender may not go by: ours, or a team's. (Official, Sales: a person's own business; not ours to say.) */
const TEAMS = folded("admin administrator billing helpdesk noreply postmaster security support verification webmaster");

/** The name their mail goes out under: a person's, in one script a word, with nothing in it that turns the line around. */
export function cleanPersonName(v: unknown): string {
  const s = String(v ?? "").replace(/[\u200b\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, "").replace(/[\r\n\t"<>\\]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);
  if (!s) throw new InputError("Add your name.");
  const parts = s.split(/[^\p{L}\p{N}\p{M}]+/u).filter(Boolean);
  // A Cyrillic "о" in a Latin word is there to look like something it is not.
  const mixed = parts.some((w) => /\p{Script=Latin}/u.test(w) && /[\p{Script=Cyrillic}\p{Script=Greek}]/u.test(w));
  if (/@/.test(s) || mixed || BRANDS.some((b) => fold(parts.join("")).includes(b)) || parts.some((w) => TEAMS.has(fold(w)))) {
    throw new InputError("Use your own name: it's what people see your mail is from.");
  }
  return s;
}

/** How many names one person may ever take: they are never given back. */
export const NAMES_MAX = 3;

/** The name made theirs, before its mailbox is: two people asking at once cannot both have it. Returns how to let it go if the mailbox fails. */
export function takeName(owner: string, local: string, domain: string): () => void {
  const key = keyOf(local, domain);
  const row = db.prepare("SELECT owner, local FROM personal_names WHERE key = ?").get(key) as { owner: string; local: string } | undefined;
  // Theirs from before: the same spelling, so it is the same address as it was.
  if (row && row.owner === owner && row.local === local) return () => undefined;
  if (row) throw new InputError(row.owner === owner ? `You had ${row.local}@${domain}: that is the spelling you can have again.` : `${local}@${domain} is taken. Try another.`);
  const had = (db.prepare("SELECT COUNT(*) AS n FROM personal_names WHERE owner = ?").get(owner) as { n: number }).n;
  if (had >= NAMES_MAX) throw new InputError(`You've taken ${NAMES_MAX} addresses already. You can have one of those again.`);
  db.prepare("INSERT INTO personal_names (key, local, owner, taken_at) VALUES (?, ?, ?, ?)").run(key, local, owner, now());
  return () => { db.prepare("DELETE FROM personal_names WHERE key = ?").run(key); };
}

/** The account was deleted: its names stay taken, and nothing says by whom or what they were. */
export function forgetOwner(owner: string): void {
  db.prepare("UPDATE personal_names SET owner = '', local = '' WHERE owner = ?").run(owner);
  db.prepare("DELETE FROM personal_use WHERE owner = ?").run(owner);
}

const DAY = 86_400_000;

/** What a person used in the last day that their mailbox's own log does not say: who they wrote to, and the AI of a mailbox since removed. */
export function usedToday(owner: string): { recipients: number; usd: number } {
  return db.prepare("SELECT COALESCE(SUM(recipients), 0) AS recipients, COALESCE(SUM(usd), 0) AS usd FROM personal_use WHERE owner = ? AND at > ?")
    .get(owner, now() - DAY) as { recipients: number; usd: number };
}

function use(owner: string, recipients: number, usd: number): void {
  db.prepare("DELETE FROM personal_use WHERE at <= ?").run(now() - DAY);
  db.prepare("INSERT INTO personal_use (owner, recipients, usd, at) VALUES (?, ?, ?, ?)").run(owner, recipients, usd, now());
}

/** A mailbox removed takes its log with it: what its AI spent today still counts, or making it again would start the day afresh. */
export const keepSpend = (owner: string, usd: number): void => { if (usd > 0) use(owner, 0, usd); };

/**
 * So many more recipients today, or a refusal. Counted for the person and not the mailbox, and before the send: one the mail server then
 * refuses still counts.
 */
export function countSend(owner: string, recipients: number): void {
  if (usedToday(owner).recipients + recipients > config.personalSends) {
    throw new InputError(`You can write to ${config.personalSends} people a day from here, and this goes past it. Nothing was sent; try again tomorrow.`);
  }
  use(owner, recipients, 0);
}
