/**
 * WHICH COMPUTERS ARE THEIRS (migration 0152, computers), so a job from the phone goes to the one it is for (service.ts).
 *
 * A computer is known by its SIGN-IN (auth/signIn.ts): every request of the app on it carries the same one, and no other computer has it. Its
 * tasks page says it is running every two minutes, and that writes it here. So nothing has to be set up.
 *
 *   its name    what the app there says it is called; on an app from before it said so, what it was called when a phone signed it in
 *               (auth/deviceLink.ts); with neither, its system ("Windows PC"), and a number where two would read the same
 *   on          it is asking for work this moment (agent/relay.ts)
 *   theirs      signed in still, and used within a month. One they signed out of is not theirs any more (left)
 *
 * A COMPUTER SIGNED IN AGAIN IS THE SAME ONE. The app signs itself in anew when a sign-in ends (auth/deviceTokens.ts, the desktop's key), and a
 * person may too. The tasks page keeps a mark of its own there (`machine`), so the sign-in before gives way to this one, with its name, its
 * place and what was waiting for it. Where the mark was lost, the same name on the same system, not used since, says so as well.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Relay } from "../agent/relay.js";
import type { SignIn } from "../auth/signIn.js";
import { supabase } from "../auth/supabase.js";

export type ComputerOs = "mac" | "windows" | "linux" | "";
export interface Computer { id: string; userId: string; name: string; os: ComputerOs; machine: string; createdAt: number; seenAt: number }
/** `named`: it has a name of its own, and `name` is it. */
export interface ComputerView { id: string; name: string; named: boolean; os: ComputerOs; on: boolean; seenAt: number }
/** What a computer says of itself. */
export interface ComputerSays { name?: unknown; os?: unknown; machine?: unknown }

/** Not used for this long: not offered. It is again the moment it comes on. */
export const KEPT_MS = 30 * 24 * 60 * 60_000;
/** A computer that is on says so every two minutes; that is written down this often. */
export const WRITE_MS = 10 * 60_000;
/** Which sign-ins are good is asked again after this long. */
const SIGNED_MS = 5 * 60_000;
const CACHE_MAX = 5_000;

export interface ComputerStore {
  list(userId: string): Promise<Computer[]>;
  put(c: Computer): Promise<void>;
  drop(userId: string, id: string): Promise<void>;
  /** The person's sign-ins that are still good; null when that cannot be told. */
  signedIn(userId: string): Promise<ReadonlySet<string> | null>;
}

export class MemoryComputerStore implements ComputerStore {
  readonly rows = new Map<string, Computer>();
  /** Tests: the sign-ins that are over. */
  readonly out = new Set<string>();
  async list(userId: string) { return [...this.rows.values()].filter((c) => c.userId === userId).map((c) => ({ ...c })); }
  async put(c: Computer) { this.rows.set(c.id, { ...c }); }
  async drop(userId: string, id: string) { if (this.rows.get(id)?.userId === userId) this.rows.delete(id); }
  async signedIn(userId: string) { return new Set([...this.rows.values()].filter((c) => c.userId === userId && !this.out.has(c.id)).map((c) => c.id)); }
}

const TABLE = "computers";
interface Row { id: string; user_id: string; name: string; os: ComputerOs; machine: string; created_at: string; seen_at: string }

export class SupabaseComputerStore implements ComputerStore {
  constructor(private readonly sb: SupabaseClient) {}
  async list(userId: string) {
    const { data, error } = await this.sb.from(TABLE).select("*").eq("user_id", userId).order("seen_at", { ascending: false }).limit(50);
    if (error) throw new Error(`${TABLE}: list failed: ${error.message}`);
    return ((data ?? []) as Row[]).map((r) => ({ id: r.id, userId: r.user_id, name: r.name, os: r.os, machine: r.machine, createdAt: Date.parse(r.created_at), seenAt: Date.parse(r.seen_at) }));
  }
  async put(c: Computer) {
    const { error } = await this.sb.from(TABLE).upsert({ id: c.id, user_id: c.userId, name: c.name, os: c.os, machine: c.machine, created_at: new Date(c.createdAt).toISOString(), seen_at: new Date(c.seenAt).toISOString() });
    if (error) throw new Error(`${TABLE}: write failed: ${error.message}`);
  }
  async drop(userId: string, id: string) {
    const { error } = await this.sb.from(TABLE).delete().eq("user_id", userId).eq("id", id);
    if (error) throw new Error(`${TABLE}: delete failed: ${error.message}`);
  }
  async signedIn(userId: string) {
    const { data, error } = await this.sb.rpc("signed_in", { p_user: userId });
    return error || !Array.isArray(data) ? null : new Set((data as unknown[]).map(String));
  }
}

const OS_NAME: Record<ComputerOs, string> = { windows: "Windows PC", mac: "Mac", linux: "Linux PC", "": "Computer" };
const cleanOs = (v: unknown): ComputerOs => (v === "mac" || v === "windows" || v === "linux" ? v : "");
const cleanMachine = (v: unknown): string => (typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v) ? v.toLowerCase() : "");
// eslint-disable-next-line no-control-regex
const cleanName = (v: unknown): string => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 48).trim() : "");

/** As it is spoken of: by its name, or as theirs ("your Windows PC"). */
export const spokenOf = (c: Pick<ComputerView, "name" | "named">): string => (c.named ? c.name : `your ${c.name}`);

/** Each by a name no other has, the same one every time: the first signed in keeps it plain. */
function viewsOf(list: readonly Computer[], on: (id: string) => boolean): ComputerView[] {
  const taken = new Set<string>();
  const views = [...list].sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1)).map((c): ComputerView => {
    const plain = c.name || OS_NAME[c.os];
    let name = plain;
    for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${plain} ${n}`;
    taken.add(name.toLowerCase());
    return { id: c.id, name, named: !!c.name, os: c.os, on: on(c.id), seenAt: c.seenAt };
  });
  return views.sort((a, b) => Number(b.on) - Number(a.on) || b.seenAt - a.seenAt);
}

export interface ComputersDeps {
  store: ComputerStore;
  relay: Pick<Relay, "on">;
  /** What a computer was called when a phone signed it in, by who and when. */
  linked?: (userId: string, at: number) => Promise<{ name: string; os: ComputerOs } | null>;
  /** A computer has a new sign-in: what was for the one before is for this one. */
  moved?: (userId: string, from: string, to: string) => Promise<unknown>;
  now?: () => number;
}

export function makeComputers(deps: ComputersDeps) {
  const now = deps.now ?? Date.now;
  /** As each was last written. */
  const written = new Map<string, Computer>();
  const signed = new Map<string, { ids: ReadonlySet<string> | null; until: number }>();
  const goodOf = async (userId: string): Promise<ReadonlySet<string> | null> => {
    const hit = signed.get(userId);
    if (hit && hit.until > now()) return hit.ids;
    const ids = await deps.store.signedIn(userId).catch(() => null);
    if (signed.size >= CACHE_MAX) signed.delete(signed.keys().next().value!);
    signed.set(userId, { ids, until: now() + SIGNED_MS });
    return ids;
  };

  return {
    /** This computer is running, and what it says of itself. A computer that says nothing keeps what is known of it. */
    async seen(userId: string, at: SignIn, says: ComputerSays = {}): Promise<void> {
      const name = cleanName(says.name), os = cleanOs(says.os), machine = cleanMachine(says.machine);
      const said = (c: Computer): boolean => (!name || name === c.name) && (!os || os === c.os) && (!machine || machine === c.machine);
      let was = written.get(at.id) ?? null;
      if (was && was.userId === userId && now() - was.seenAt < WRITE_MS && said(was)) return;
      const rows = was?.userId === userId && said(was) ? [] : await deps.store.list(userId);
      if (was?.userId !== userId) was = rows.find((c) => c.id === at.id) ?? null;
      const since = at.at || now();
      const known = name || was?.name ? null : at.at ? await deps.linked?.(userId, at.at).catch(() => null) ?? null : null;
      const c: Computer = {
        id: at.id, userId, name: name || was?.name || cleanName(known?.name), os: os || was?.os || known?.os || "", machine: machine || was?.machine || "", createdAt: was?.createdAt ?? since, seenAt: now(),
      };
      const before = rows.filter((o) => o.id !== c.id && ((c.machine && o.machine === c.machine) || (c.name && o.name === c.name && o.os === c.os && o.seenAt <= since)));
      if (before.length) { c.name ||= before[0]!.name; c.createdAt = Math.min(c.createdAt, ...before.map((o) => o.createdAt)); }
      await deps.store.put(c);
      if (written.size >= CACHE_MAX) written.delete(written.keys().next().value!);
      written.set(c.id, c);
      for (const o of before) {
        await deps.moved?.(userId, o.id, c.id);
        await deps.store.drop(userId, o.id);
        written.delete(o.id);
      }
      if (!was) signed.delete(userId);
    },

    /**
     * They signed out on a computer of this system. Which one is not said, only that it was on: every one that is goes, and one that is
     * signed in still says so again at once (index.ts computerLeft asks them to).
     */
    async left(userId: string, os: ComputerOs): Promise<void> {
      for (const c of await deps.store.list(userId)) {
        if (!deps.relay.on(userId, c.id) || (os && c.os && c.os !== os)) continue;
        await deps.store.drop(userId, c.id);
        written.delete(c.id);
      }
    },

    /** Theirs, the ones that are on first. */
    async list(userId: string): Promise<ComputerView[]> {
      const [rows, good] = await Promise.all([deps.store.list(userId), goodOf(userId)]);
      const on = (id: string): boolean => deps.relay.on(userId, id);
      return viewsOf(rows.filter((c) => on(c.id) || (now() - c.seenAt < KEPT_MS && (!good || good.has(c.id)))), on);
    },
  };
}
export type Computers = ReturnType<typeof makeComputers>;

/** Supabase when the server has it, else memory. */
export function computerStore(): ComputerStore {
  const sb = supabase();
  return sb ? new SupabaseComputerStore(sb) : new MemoryComputerStore();
}
