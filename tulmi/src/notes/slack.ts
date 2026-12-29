/**
 * NOTES IN SLACK (docs/notes.md "Slack"): a meeting's notes as one message in a channel the person chose.
 *
 *   slackLink(userId)               their channel, or null; never the address
 *   linkSlack(userId, address)      an "incoming webhook" address they made in Slack and pasted
 *   beginSlack / completeSlack      "Add to Slack": they pick the channel in Slack itself (with SLACK_CLIENT_ID and SLACK_CLIENT_SECRET)
 *   sendToSlack(user, noteId)       the message, in the language the note is shown in
 *   startSlackByItself()            every note, when it is ready, for who switched that on
 *
 * Slack gives one address per channel, and whoever has it can write there, nothing else: it can't read a word. It is kept encrypted, is only
 * ever an address of Slack's own (hooks.slack.com), and is never shown again. Only the notes go: never the transcript.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Note } from "../../../shared/types/api.js";
import { supabase, type AuthedUser } from "../auth/supabase.js";
import { getConfig } from "../config.js";
import { decrypt, encrypt, tokenKey } from "../connectors/crypto.js";
import { signState, verifyState } from "../connectors/state.js";
import { onNoteReady } from "./ready.js";
import { getNote } from "./store.js";
import { inShown } from "./translate.js";

export interface SlackLink { channel: string; team: string; byItself: boolean }
interface Row extends SlackLink { address: string }

/** Said to the person as it is. */
export class SlackError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) { super(message); this.name = "SlackError"; }
}

const ADDRESS = /^https:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9]{6,20}\/[A-Za-z0-9]{6,20}\/[A-Za-z0-9]{10,64}$/;
const STATE = "notes-slack";

// ------------------------------------------------------------------ where it is kept

const memory = new Map<string, Row>();
const db = (): SupabaseClient | null => supabase();

async function rowOf(userId: string): Promise<Row | null> {
  const sb = db();
  if (!sb) return memory.get(userId) ?? null;
  const { data, error } = await sb.from("notes_slack").select("address,channel,team,by_itself").eq("user_id", userId).maybeSingle();
  if (error) throw new Error("notes_slack read failed");
  return data ? { address: String(data.address), channel: String(data.channel ?? ""), team: String(data.team ?? ""), byItself: !!data.by_itself } : null;
}
async function save(userId: string, r: Row): Promise<void> {
  const sb = db();
  if (!sb) { memory.set(userId, r); return; }
  const { error } = await sb.from("notes_slack")
    .upsert({ user_id: userId, address: r.address, channel: r.channel, team: r.team, by_itself: r.byItself, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
  if (error) throw new Error("notes_slack save failed");
}

// ------------------------------------------------------------------ connecting

/** This server can keep an address at all (CONNECTOR_TOKEN_KEY). */
export function slackOn(): boolean { try { tokenKey(); return true; } catch { return false; } }
/** "Add to Slack" is set up here; without it the address is pasted. */
export const slackOneTap = (): boolean => { const c = getConfig(); return slackOn() && !!(c.SLACK_CLIENT_ID && c.SLACK_CLIENT_SECRET); };

export async function slackLink(userId: string): Promise<SlackLink | null> {
  if (!slackOn()) return null;
  const r = await rowOf(userId);
  return r ? { channel: r.channel, team: r.team, byItself: r.byItself } : null;
}

/** Connected with a pasted address: one message goes there first, so a mistyped one is found out now. */
export async function linkSlack(userId: string, address: string, named: { channel?: string; team?: string } = {}): Promise<SlackLink> {
  if (!slackOn()) throw new SlackError(503, "not_configured", "Slack isn't set up on this server.");
  const url = address.trim();
  if (!ADDRESS.test(url)) throw new SlackError(400, "bad_address", "That isn't a Slack address. It starts with https://hooks.slack.com/services/");
  await post(url, { text: "X0 Bot is connected here. Meeting notes will come to this channel." });
  const was = await rowOf(userId);
  const r: Row = { address: encrypt(url), channel: (named.channel ?? "").slice(0, 120), team: (named.team ?? "").slice(0, 120), byItself: was?.byItself ?? false };
  await save(userId, r);
  return { channel: r.channel, team: r.team, byItself: r.byItself };
}

export async function setSlackByItself(userId: string, on: boolean): Promise<SlackLink> {
  const r = await rowOf(userId);
  if (!r) throw new SlackError(409, "not_connected", "Connect Slack first.");
  await save(userId, { ...r, byItself: on });
  return { channel: r.channel, team: r.team, byItself: on };
}

export async function unlinkSlack(userId: string): Promise<void> {
  const sb = db();
  if (!sb) { memory.delete(userId); return; }
  const { error } = await sb.from("notes_slack").delete().eq("user_id", userId);
  if (error) throw new Error("notes_slack delete failed");
}

const redirectUrl = (): string => `${(process.env.PUBLIC_ORIGIN || "https://api.x0bot.com").replace(/\/+$/, "")}/v1/notes/slack/callback`;

/** Slack's own page, where they pick the channel. */
export async function beginSlack(userId: string): Promise<string> {
  if (!slackOneTap()) throw new SlackError(503, "not_configured", "Paste a Slack address instead.");
  const u = new URL("https://slack.com/oauth/v2/authorize");
  u.search = new URLSearchParams({ client_id: getConfig().SLACK_CLIENT_ID!, scope: "incoming-webhook", redirect_uri: redirectUrl(), state: await signState(userId, STATE) }).toString();
  return u.toString();
}

/** Whose sign-in this is, from the state Slack brought back. */
export async function slackStateOf(state: string): Promise<string> {
  const st = await verifyState(state);
  if (st.connectorId !== STATE) throw new SlackError(400, "bad_state", "That link has expired. Start again from X0 Bot.");
  return st.userId;
}

export async function completeSlack(code: string, state: string): Promise<SlackLink> {
  const userId = await slackStateOf(state);
  const c = getConfig();
  const res = await http("https://slack.com/api/oauth.v2.access", {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: c.SLACK_CLIENT_ID ?? "", client_secret: c.SLACK_CLIENT_SECRET ?? "", code, redirect_uri: redirectUrl() }).toString(),
  });
  const got = await res.json().catch(() => null) as { ok?: boolean; team?: { name?: string }; incoming_webhook?: { url?: string; channel?: string } } | null;
  if (!got?.ok || !got.incoming_webhook?.url) throw new SlackError(502, "slack_refused", "Slack didn't connect. Try again.");
  return linkSlack(userId, got.incoming_webhook.url, { channel: got.incoming_webhook.channel, team: got.team?.name });
}

// ------------------------------------------------------------------ the message

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;
let http: Fetch = (url, init) => fetch(url, { ...init, redirect: "error", signal: AbortSignal.timeout(15_000) });
/** Tests answer for Slack. */
export function setSlackFetch(f: Fetch): void { http = f; }

async function post(address: string, body: Record<string, unknown>): Promise<void> {
  let res: Response;
  try {
    res = await http(address, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  } catch {
    throw new SlackError(502, "slack_down", "Slack didn't answer. Try again.");
  }
  if (res.ok) return;
  // Slack's own words for an address that is gone, a channel that is archived, a workspace that stopped the app.
  if ([403, 404, 410].includes(res.status)) throw new SlackError(409, "slack_gone", "Slack no longer takes messages there. Connect it again.");
  throw new SlackError(502, "slack_refused", "Slack didn't take the message. Try again.");
}

const esc = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const cut = (s: string, max: number): string => (s.length > max ? `${s.slice(0, max - 1)}…` : s);
const TEXT_MAX = 2_900;

/** Lines as one section, as many as fit, and how many didn't. */
function listed(title: string, lines: readonly string[]): string {
  let out = `*${title}*`, i = 0;
  for (; i < lines.length; i++) {
    const next = `${out}\n${lines[i]}`;
    if (next.length > TEXT_MAX) break;
    out = next;
  }
  return i < lines.length ? `${out}\n…and ${lines.length - i} more` : out;
}

/** The notes as Slack's blocks: the title, what it was, what was decided, who does what. */
export function slackMessage(original: Note): { text: string; blocks: Array<Record<string, unknown>> } {
  const n = inShown(original);
  const nameOf = (label?: string): string => (!label ? "" : n.people.find((p) => p.label === label)?.name ?? label);
  const section = (t: string) => ({ type: "section", text: { type: "mrkdwn", text: cut(t, 3_000) } });
  const title = cut(n.title || "Meeting notes", 150);
  const people = [...new Set(n.people.map((p) => p.name).filter((x): x is string => !!x))];
  const under = [`${Math.max(1, Math.round(n.durationSeconds / 60))} min`, ...(people.length ? [people.slice(0, 12).join(", ")] : [])].join(" · ");
  const todo = (t: NonNullable<Note["todos"]>[number]): string => {
    const who = [nameOf(t.who), t.when ?? ""].filter(Boolean).join(", ");
    return `${t.done ? "☑" : "☐"} ${esc(cut(t.text, 300))}${who ? ` (${esc(who)})` : ""}`;
  };
  return {
    text: esc(title),
    blocks: [
      { type: "header", text: { type: "plain_text", text: title } },
      { type: "context", elements: [{ type: "mrkdwn", text: cut(esc(under), TEXT_MAX) }] },
      ...(n.summary ? [section(cut(esc(n.summary), TEXT_MAX))] : []),
      ...(n.decisions?.length ? [section(listed("Decisions", n.decisions.map((d) => `• ${esc(cut(d, 300))}`)))] : []),
      ...(n.todos?.length ? [section(listed("To-dos", n.todos.map(todo)))] : []),
      ...(!n.decisions?.length && !n.todos?.length && n.highlights.length
        ? [section(listed("What was said", n.highlights.map((h) => `• ${esc(nameOf(h.speaker))}: ${esc(cut(h.text, 300))}`)))] : []),
    ],
  };
}

async function send(userId: string, note: Note): Promise<SlackLink> {
  const r = await rowOf(userId);
  if (!r) throw new SlackError(409, "not_connected", "Connect Slack first.");
  let address: string;
  // The server's key was changed: what it kept can't be read any more.
  try { address = decrypt(r.address); } catch { throw new SlackError(409, "slack_gone", "Connect Slack again."); }
  await post(address, slackMessage(note));
  return { channel: r.channel, team: r.team, byItself: r.byItself };
}

export async function sendToSlack(user: AuthedUser, noteId: string): Promise<SlackLink> {
  const note = await getNote(user, noteId);
  if (!note) throw new SlackError(404, "not_found", "No such note");
  if (note.status !== "ready" || !(note.title || note.summary)) throw new SlackError(409, "not_ready", "Its notes aren't ready yet.");
  return send(user.id, note);
}

/** Every note that is ready goes to the channel of who asked for that. Returns what stops it. */
export function startSlackByItself(): () => void {
  return onNoteReady(async (userId, note) => {
    if (!slackOn() || !note.summary) return;
    if (!(await rowOf(userId))?.byItself) return;
    await send(userId, note).catch((err: unknown) => console.warn(`[notes] a note did not reach Slack: ${err instanceof SlackError ? err.code : "error"}`));
  });
}

/** For tests. */
export function resetSlackForTests(): void { memory.clear(); }
