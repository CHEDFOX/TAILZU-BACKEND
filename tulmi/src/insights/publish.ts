/**
 * WHAT THE SERVER TELLS THE TEAM ABOUT ITSELF, SWITCHED ON (docs/insights.md; the INSIGHTS switch, server.ts).
 *
 * Two things, both written to the database the team's dashboard reads, neither with a word anybody said:
 *
 *   THE MAP     the pipelines and the models behind each step as this server is configured right now (insights/manifest.ts
 *               buildManifest), written to insight_manifest as the one row of app 'x0' shortly after boot and every six hours. A
 *               setting changes with a restart, so the row is never older than the server; its at_ms also says the server was up then.
 *   THE CALLS   the call log started (insights/calls.ts startCallLog): how every try at a model ended, counted.
 *
 * With no Supabase there is nowhere to write and nobody to read it, so nothing is started and nothing is counted. Nothing here can
 * throw into the server's start, and a map that could not be built or written is one line of the log and the next try in six hours.
 * The tables are migration 0146's; until it is run every write fails quietly.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "../auth/supabase.js";
import { callStore, startCallLog, type CallStore } from "./calls.js";
import { buildManifest } from "./manifest.js";
import type { Manifest } from "./types.js";

/** How long after boot the map is first written: after the server has started answering, not in the way of it. */
export const FIRST_MAP_MS = 20_000;
export const MAP_EVERY_MS = 6 * 3_600_000;

// ===================================================================== the store

export interface ManifestStore {
  /** The map, as the one row of its app. */
  put(m: Manifest): Promise<void>;
}

export class MemoryManifestStore implements ManifestStore {
  last: Manifest | null = null;
  puts = 0;
  async put(m: Manifest): Promise<void> { this.last = m; this.puts += 1; }
}

class SupabaseManifestStore implements ManifestStore {
  constructor(private readonly db: SupabaseClient) {}
  async put(m: Manifest): Promise<void> {
    const { error } = await this.db.from("insight_manifest").upsert({ app: m.app, body: m, at_ms: m.atMs }, { onConflict: "app" });
    if (error) throw new Error(`insight_manifest write: ${error.message}`);
  }
}

let shared: ManifestStore | null | undefined;
/** Where the map is written: the database, or nowhere (null) when there is none. */
export function manifestStore(): ManifestStore | null {
  if (shared === undefined) { const db = supabase(); shared = db ? new SupabaseManifestStore(db) : null; }
  return shared;
}
/** Tests: a store of their own (null: no database). `undefined` puts the real one back. */
export function setManifestStoreForTests(s: ManifestStore | null | undefined): void { shared = s; }

// ===================================================================== publishing

type Log = { warn: (o: object, m: string) => void };

/** The map built now and written. False when it could not be built or written (said in the log); never throws. */
export async function publishManifest(store: ManifestStore, log?: Log, now: number = Date.now()): Promise<boolean> {
  try {
    await store.put(buildManifest(now));
    return true;
  } catch (err) {
    try { log?.warn({ err: (err as Error)?.message }, "insights: the map was not written (is migration 0146 run?)"); } catch { /* the log is not ours to fix */ }
    return false;
  }
}

/**
 * Starts both: the map shortly after boot and every six hours, and the call log. Returns the one stop. With no Supabase it starts
 * nothing. `store` and `calls` are for tests.
 */
export function startInsights(o: { log?: Log; store?: ManifestStore | null; calls?: CallStore; firstMs?: number; everyMs?: number } = {}): () => void {
  try {
    const store = o.store !== undefined ? o.store : manifestStore();
    if (!store) return () => undefined;
    const stopCalls = startCallLog({ store: o.calls ?? callStore(), ...(o.log ? { log: o.log } : {}) });
    let busy = false;
    const publish = (): void => {
      if (busy) return;
      busy = true;
      void publishManifest(store, o.log).finally(() => { busy = false; });
    };
    const first = setTimeout(publish, o.firstMs ?? FIRST_MAP_MS);
    first.unref?.();
    const every = setInterval(publish, o.everyMs ?? MAP_EVERY_MS);
    every.unref?.();
    return () => { clearTimeout(first); clearInterval(every); stopCalls(); };
  } catch (err) {
    try { o.log?.warn({ err: (err as Error)?.message }, "insights: not started"); } catch { /* the log is not ours to fix */ }
    return () => undefined;
  }
}
