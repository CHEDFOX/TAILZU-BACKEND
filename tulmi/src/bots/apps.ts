/**
 * WHICH OF THEIR CONNECTED APPS A MESSAGE IS ABOUT, READ FOR NOTHING (docs/talk-door.md section 6b).
 *
 *   appsAbout(message, connected, before?) -> ids
 *
 * In Talk the bot that answers may use every app the person connected. Handing it all of them on every message is the
 * dear way to be wrong: each app's tools are sent with every turn of the request, the cap (tools.ts) is reached long
 * before the list ends, and a model shown forty tools picks a near miss more often than one shown the four that matter.
 * So the words are read first, by the rules the assistant already routes with (connectors/intent.ts): the app they
 * NAMED, else the apps that do the JOB the words are (an event, a to-do, an email). Those are the apps the bot gets.
 *
 * When the words say nothing about which (a follow-up like "and yesterday's?"), the message just before is read the
 * same way. When that says nothing either, the answer is every connected app, as before: no rule knows better, so the
 * model chooses, and tools.ts shares the room between the apps so one long list cannot crowd the rest out.
 *
 * ONLY WHERE NOBODY READ IT. For a message the router read, its one call names the apps too (door.ts `apps`), and idsOf below turns those
 * names into ids; the words are read here for a bot the person chose themselves, and when the model is down.
 *
 * Pure: no model, no store, the same answer every time.
 */
import { JOB_APPS, JOB_HUBS, readIntent, type Intent } from "../connectors/intent.js";

export interface ConnectedApp { id: string; name: string }

/** The ids of the apps a model named, by name or by id, among the ones there are (connected or not). One it made up is none. */
export function idsOf(names: readonly string[], apps: readonly ConnectedApp[]): string[] {
  const k = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
  const said = new Set(names.map(k).filter(Boolean));
  return apps.filter((a) => said.has(k(a.id)) || said.has(k(a.name))).map((a) => a.id);
}

const flat = (i: Intent): Intent[] => [i, ...(i.more ?? []).flatMap(flat)];

/** A name said as a word of its own: "gmail" in "check my gmail", never "linear" in "nonlinear". */
function says(words: string, name: string): boolean {
  const n = name.trim().toLowerCase();
  if (n.length < 3) return false;
  const at = words.indexOf(n);
  if (at < 0) return false;
  const edge = (c: string | undefined) => !c || !/[a-z0-9]/.test(c);
  return edge(words[at - 1]) && edge(words[at + n.length]);
}

function read(message: string, connected: readonly ConnectedApp[]): string[] {
  const words = message.toLowerCase();
  const want = new Set<string>();
  for (const i of flat(readIntent(message))) {
    for (const n of i.named) for (const id of n.ids) want.add(id);
    if (i.job) for (const id of [...JOB_APPS[i.job], ...(JOB_HUBS[i.job] ?? [])]) want.add(id);
  }
  // An app the tables do not know (one they added by link) is theirs to name: by its own name, as a word.
  return connected.filter((a) => want.has(a.id) || says(words, a.name)).map((a) => a.id);
}

/**
 * The connected apps this message is about, in the order they were given. When the words do not say: every one of them with
 * `all` (the bot whose job IS their apps: Talk's own, for "where's my parcel"), else none. Every bot used to get them all, so
 * "rewrite this politely" was answered by a model shown some forty tools it had no use for, and picked a near miss among them.
 */
export function appsAbout(message: string, connected: readonly ConnectedApp[], before = "", o: { all?: boolean } = {}): string[] {
  const all = o.all !== false;
  const now = read(message, connected);
  if (now.length) return now;
  const then = before.trim() ? read(before, connected) : [];
  if (then.length) return then;
  return all ? connected.map((a) => a.id) : [];
}

/**
 * How many tools each app gets when there is room for `max` in all: every app its whole list if they fit, else an even
 * share, with what a short list leaves unused handed on to the longer ones. Filling the room app by app, as it was done,
 * gave the first app everything and the last nothing at all.
 */
export function fairShare(counts: readonly number[], max: number): number[] {
  const out = counts.map(() => 0);
  let left = Math.max(0, max);
  let open = counts.map((_c, i) => i).filter((i) => counts[i]! > 0);
  while (left > 0 && open.length) {
    const each = Math.max(1, Math.floor(left / open.length));
    for (const i of open) {
      if (left <= 0) break;
      const take = Math.min(each, counts[i]! - out[i]!, left);
      out[i]! += take;
      left -= take;
    }
    open = open.filter((i) => out[i]! < counts[i]!);
  }
  return out;
}
