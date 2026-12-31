/**
 * "DOWNLOAD MY DATA" AND "DELETE MY DATA" (Privacy, and Delete account's "Want a copy first?").
 *
 * The download is one JSON file of everything Tailzu holds for the person, built from the exports and reads that already exist: the bots
 * platform's own export (bots, keys masked, commands, what each bot remembers), the profile and writing style, Xode's projects and jobs,
 * the connected apps (never a token) and their tasks, meeting notes, dictation history, files (their names and sizes; the files themselves are
 * downloaded where they are), and the You tab's own rows. A read that fails is left out and named in `missing`, never faked.
 *
 * The browser opens it from a link (the phone's and the window's openUrl carry no session): /v1/you/export/file?t=<token>, the token signed for
 * one person and good for 30 minutes (a key derived from the server's service key, so it exists only where data does).
 *
 * Deleting takes chats, notes and files: dictation history, what the bots remember and their chat summaries, Xode's conversations, meeting
 * notes, video calls, and files (their bytes first). The account, the plan, the bots themselves and the projects stay. Like DELETE /v1/account it needs the
 * service key, and says so when it is missing.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import type { AuthedUser } from "../auth/supabase.js";
import { supabase } from "../auth/supabase.js";
import type { Bots } from "../bots/index.js";
import type { Code } from "../code/index.js";
import type { JobRouter } from "../code/jobs/router.js";
import { getConfig } from "../config.js";
import type { Connectors } from "../connectors/index.js";
import { listHistory } from "../history/store.js";
import type { MediaService } from "../media/index.js";
import { getNote, listNotes } from "../notes/store.js";
import { getPersonality } from "../personality/store.js";
import { getProfile } from "../profile/store.js";
import type { YouStore } from "./store.js";
import type { Book } from "../book/index.js";
import { callKeep } from "../botsBots/callKeep.js";
import { planBusy } from "../botsBots/planBusy.js";
import { remindersGone } from "../calendar/remindersGone.js";

export interface DataDeps {
  bots: Bots | null;
  code: Code | null;
  jobs: JobRouter | null;
  connectors: Connectors | null;
  media: MediaService | null;
  store: YouStore;
  /** Their portrait (src/portrait), as it is kept and as it reads; undefined when they have none. */
  portrait?: (userId: string) => Promise<Record<string, unknown> | undefined>;
  /** The person's book (src/book), when it is on: their entries go in the download, as they were kept. */
  book?: Book | null;
}

const LINK_MS = 30 * 60_000;
const UUIDISH = /^[A-Za-z0-9_-]{1,64}$/;

function linkKey(): string | null {
  const c = getConfig();
  const secret = c.SUPABASE_SERVICE_KEY || c.BOT_KEY_PEPPER || c.RAZORPAY_KEY_SECRET;
  return secret ? createHmac("sha256", secret).update("tailzu-you-export-v1").digest("hex") : null;
}

const sign = (key: string, body: string) => createHmac("sha256", key).update(body).digest("base64url").slice(0, 32);

/** The download link for one person, good for 30 minutes; null when the server has no secret to sign it with. */
export function exportLink(userId: string, now: number, origin = process.env.PUBLIC_ORIGIN || "https://api.x0bot.com"): { url: string; expiresAt: number } | null {
  const key = linkKey();
  if (!key || !UUIDISH.test(userId)) return null;
  const exp = Math.floor((now + LINK_MS) / 1000);
  const body = `${userId}.${exp}`;
  return { url: `${origin.replace(/\/+$/, "")}/v1/you/export/file?t=${body}.${sign(key, body)}`, expiresAt: exp * 1000 };
}

/** Who a link was signed for, while it is good; else null. */
export function exportLinkUser(t: unknown, now: number): string | null {
  const key = linkKey();
  const parts = typeof t === "string" ? t.split(".") : [];
  if (!key || parts.length !== 3) return null;
  const [userId, exp, sig] = parts as [string, string, string];
  if (!UUIDISH.test(userId) || !/^\d{1,12}$/.test(exp) || Number(exp) * 1000 < now) return null;
  const want = Buffer.from(sign(key, `${userId}.${exp}`)), got = Buffer.from(sig);
  return want.length === got.length && timingSafeEqual(want, got) ? userId : null;
}

/** Everything held for the person, as one object. */
export async function gatherExport(user: AuthedUser, d: DataDeps, now: number): Promise<Record<string, unknown>> {
  const missing: string[] = [];
  const read = async <T>(name: string, p: () => Promise<T>): Promise<T | undefined> => {
    try { return await p(); } catch { missing.push(name); return undefined; }
  };
  const history: unknown[] = [];
  await read("history", async () => {
    let before: string | undefined, beforeId: string | undefined;
    for (let page = 0; page < 25; page++) {
      const r = await listHistory(user, { limit: 200, ...(before ? { before } : {}), ...(beforeId ? { beforeId } : {}) });
      history.push(...r.entries);
      if (!r.nextBefore || !r.entries.length) break;
      before = r.nextBefore; beforeId = r.nextBeforeId;
    }
  });
  const notes = await read("notes", async () => {
    const list = await listNotes(user, 500);
    const out: unknown[] = [];
    for (const n of list.slice(0, 200)) out.push((await getNote(user, n.id).catch(() => null)) ?? n);
    return out;
  });
  // The book: every entry as kept (newest first), money signed in minor units. Left out while BOOK is off.
  const book = d.book ? await read("book", () => d.book!.entries(user.id, { limit: 5000 })) : undefined;
  const portrait = d.portrait ? await read("portrait", () => d.portrait!(user.id)) : undefined;
  const [profile, personality, bots, projects, jobs, apps, tasks, files, you] = await Promise.all([
    read("profile", () => getProfile(user)),
    read("writing style", () => getPersonality(user)),
    d.bots ? read("bots", () => d.bots!.exportAll(user.id)) : undefined,
    d.code ? read("projects", async () => (await d.code!.store.listProjects(user.id)).map((p) => ({ id: p.id, repo: p.fullName, defaultBranch: p.defaultBranch, private: p.private, addedAt: p.createdAt }))) : undefined,
    d.jobs ? read("jobs", async () => (await d.jobs!.listJobs(user.id, 200)).map((j) => ({
      id: j.id, task: j.task, state: j.state, branch: j.branch, projectId: j.projectId, budgetPaise: j.budgetPaise, spentPaise: j.spentPaise, createdAt: j.createdAt, updatedAt: j.updatedAt,
    }))) : undefined,
    d.connectors ? read("connected apps", async () => (await d.connectors!.store.listConnections(user.id)).map((c) => ({
      app: c.connectorId, connected: !!c.tokensEnc, level: c.level, allowedWithoutAsking: c.autoOk, lastUsedAt: c.lastUsedAt, since: c.createdAt,
    }))) : undefined,
    d.connectors ? read("tasks", () => d.connectors!.tasks.list(user.id, 100)) : undefined,
    d.media ? read("files", async () => (await d.media!.store.list(user.id, 500)).map((m) => ({ id: m.id, name: m.name, kind: m.kind, type: m.mime, bytes: m.bytes }))) : undefined,
    read("you", () => d.store.exportRows(user.id)),
  ]);
  // The busy times read from the phone's own calendars (docs: perms2 §2.4): start, end and all-day, which is all there is.
  const busy = await read("busy times", async () => {
    const blocks = await planBusy().inRange(user.id, now - 31 * 86_400_000, now + 31 * 86_400_000);
    return blocks.map((b) => ({ startsAt: new Date(b.s).toISOString(), endsAt: new Date(b.e).toISOString(), allDay: b.allDay, syncedAt: new Date(b.syncedAt).toISOString() }));
  });
  // Video calls with X0: what was said, the steps and the write-up. How many pictures there are; the pictures themselves are saved from the call's own page.
  const calls = await read("video calls", async () => (await callKeep().list(user.id, 200)).map((c) => ({
    at: c.at, seconds: c.seconds, ...(c.notes ? { notes: c.notes } : {}), beats: c.beats, pictures: c.pics.map((p) => ({ at: p.at, shown: p.shown, ...(p.asked ? { asked: p.asked } : {}) })),
  })));
  return {
    about: "Everything X0 Bot holds for you, as of exportedAt. Times are milliseconds since 1970 (UTC) unless written as a date.",
    exportedAt: new Date(now).toISOString(),
    account: { id: user.id, ...(user.email ? { email: user.email } : {}) },
    profile, writingStyle: personality, bots, code: { projects, jobs }, connectedApps: apps, tasks, notes, history, files,
    budgetAndSettings: you,
    ...(book?.length ? { book } : {}),
    ...(portrait ? { portrait } : {}),
    ...(busy?.length ? { calendarBusyTimes: busy } : {}),
    ...(calls?.length ? { videoCalls: calls } : {}),
    ...(missing.length ? { missing } : {}),
  };
}

/**
 * Chats, notes and files go; the account, the plan, the bots and the projects stay.
 *
 * The bots stay, so the days a fitness bot counted would stay with them: they go here too, and every bot of this person has
 * its health switch turned off, so nothing starts counting again by itself. Delete my data means it (docs: perms §4.5).
 */
export async function deleteMyData(userId: string, d: Pick<DataDeps, "media">, log?: { error: (o: object, m: string) => void }): Promise<{ ok: boolean; cleared: string[] }> {
  const admin = supabase();
  if (!admin) return { ok: false, cleared: [] };
  const cleared: string[] = [];
  // The bytes are in a bucket, not in the database: they go first, then the rows below.
  try { await d.media?.forAccountDelete(userId); } catch (err) { log?.error({ err }, "you: delete file bytes"); }
  // So are the pictures kept of their video calls with X0: they go with the calls (botsBots/callKeep.ts).
  try { await callKeep().forAccountDelete(userId); cleared.push("video_calls"); } catch (err) { log?.error({ err: (err as Error)?.message }, "you: delete video calls"); }
  // `plan_busy` (0094): the busy times read from the phone's own calendars go with the chats and the notes, and the switch
  // behind them is turned off below, so nothing starts reading again by itself (docs: perms2 §2.4).
  for (const table of ["cleanup_history", "bot_facts", "bot_threads", "bot_records", "bot_looks", "bot_finds", "bot_health_days", "oracle_people", "oracle_shares", "oracle_reels", "code_chat_threads", "notes", "media_items", "plan_busy"]) {
    try {
      const { error } = await admin.from(table).delete().eq("user_id", userId);
      if (error) log?.error({ err: error }, `you: delete ${table}`); else cleared.push(table);
    } catch (err) { log?.error({ err }, `you: delete ${table}`); }
  }
  // The bots stay, so their switches are turned off by hand: a bot left with skills.health true and no days would draw a row
  // saying it is counting when it is not. Each bot's other skills are kept, so this reads them and writes them back.
  try {
    const { data, error } = await admin.from("bots").select("id, skills").eq("user_id", userId);
    if (error) log?.error({ err: error }, "you: read bots to switch health off");
    for (const b of (data ?? []) as Array<{ id: string; skills: Record<string, unknown> | null }>) {
      if (b.skills?.health !== true && b.skills?.healthSleep !== true) continue;
      const { error: e } = await admin.from("bots").update({ skills: { ...b.skills, health: false, healthSleep: false } }).eq("id", b.id);
      if (e) log?.error({ err: e }, "you: switch health off");
    }
  } catch (err) { log?.error({ err }, "you: switch health off"); }
  // The phone's own switches (0094): the busy times and the Reminders links are gone above, so the flags that say they are on
  // go with them, and the Focus state too. The links on the to-dos are dropped; the to-dos themselves stay, as they always do.
  try {
    const { error } = await admin.from("plan_prefs").update({ calendar_busy: false, reminders_on: false, focus: null }).eq("user_id", userId);
    if (error) log?.error({ err: error }, "you: switch the phone's calendar off");
    else cleared.push("plan_prefs.phone_switches");
  } catch (err) { log?.error({ err }, "you: switch the phone's calendar off"); }
  try {
    const { error } = await admin.from("calendar_tasks").update({ ext_src: null, ext_ref: null }).eq("user_id", userId).not("ext_ref", "is", null);
    if (error) log?.error({ err: error }, "you: unlink reminders");
  } catch (err) { log?.error({ err }, "you: unlink reminders"); }
  // The marks of to-dos deleted here whose item was still in the list: nothing is linked any more, so there is nothing left
  // for them to take out (calendar/remindersGone.ts).
  try { await remindersGone().clear(userId); } catch (err) { log?.error({ err }, "you: clear reminders marks"); }
  return { ok: cleared.length > 0, cleared };
}
