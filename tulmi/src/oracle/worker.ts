/**
 * THE ORACLE, FROM THE VPS'S SIDE: A SIGNED, STREAMED CALL TO THE PYTHON SERVICE IN oracle-worker/ (docs/oracle.md).
 *
 * The service is Plutto's oracle: it routes the question to the subsystems that answer it, computes them from the person's birth details, weighs
 * them, and writes the reply (Claude Sonnet 5.5 at low thinking, with spares from other companies, chosen and failed over on its side). Every call
 * is signed exactly as the media worker's are (media/worker.ts `workerSignature`: timestamp, nonce, method, path and the body's hash), with
 * ORACLE_WORKER_SECRET. The answer comes back as NDJSON: status lines, the words as they are written, and the result (or one error line, with
 * a message already written for a person).
 *
 * TODAY (POST /v1/today, one JSON): the day's line for one person and the hour to leave alone (oracle-worker/server/today.py), for Chamen's page.
 */
import { randomBytes } from "node:crypto";
import { getConfig } from "../config.js";
import { workerSignature } from "../media/worker.js";
import type { Sky } from "./birth.js";

export interface OracleTurn { role: "user" | "assistant"; content: string }

/** Who is asking, from their profile: the oldest ways of reading a life use the name, and some read a woman's chart differently from a man's. */
export interface OraclePerson { name?: string; gender?: "male" | "female" }

export interface OracleAsk {
  message: string;
  history: OracleTurn[];
  sky: Sky | null;
  /** Sent with the birth details only (the engine reads them per request, never into its shared chart cache). */
  person?: OraclePerson | null;
  route: unknown;
  /** Not the person's id: a hash of it, so the service can keep one model for the whole conversation (core/llm.py on its side). */
  session: string;
  language?: string;
  /** One system to read through (systems.ts): the worker's id, "bphs", "kabbalah", "tarot", "shells", ... Absent: all of them. */
  system?: string;
}

export interface OracleCast { deck: string; title: string; spread: string; picks: Array<{ position: string; name: string; reversed: boolean }> }

export interface OracleAnswer {
  text: string;
  route: unknown;
  cast: OracleCast | null;
  /** The sixteen cowries as they fell (true: mouth up), when the shells were thrown (oracle-worker/server/moment.py). */
  shells?: boolean[] | null;
  /** A yes-or-no question read from the minute it was asked (Prashna): when, and the verdict. */
  moment?: { atMs: number; verdict: string } | null;
  /** Whether a chart was read (birth details were known). */
  chart: boolean;
  model: string | null;
  usd: number;
}

export type OracleEvent = { t: "status"; stage: string } | { t: "text"; text: string };

/** The day for one person (oracle-worker/server/today.py): the line, the hour to leave alone, and what it was read from. */
export interface OracleToday {
  date: string;
  line: string;
  /** The model wrote the line (false: the written line for the day stood in). */
  written: boolean;
  dead: { start: string; end: string; startHour: number; endHour: number; why: string } | null;
  sun: { rise: string | null; set: string | null };
  receipt: string[];
}

export interface OracleWorker {
  answer(ask: OracleAsk, on: (e: OracleEvent) => void, signal?: AbortSignal): Promise<OracleAnswer>;
  today?(o: { sky: Sky; person?: OraclePerson | null; session: string; language?: string }): Promise<OracleToday>;
}

/** The service could not answer: down, busy, or no model reachable on its side. `message` is for the person. */
export class OracleUnavailable extends Error {
  constructor(readonly code: string, message: string) { super(message); this.name = "OracleUnavailable"; }
}

const PATH = "/v1/answer";
const TODAY = "/v1/today";
const TODAY_TIMEOUT_MS = 30_000;
const TIMEOUT_MS = 150_000;
const DOWN = "Chamen couldn't be reached just now. Nothing was lost; try again in a moment.";

type FetchFn = typeof fetch;

/** The worker, or null when ORACLE_WORKER_URL and ORACLE_WORKER_SECRET are not both set. */
export function oracleWorker(o: { fetchFn?: FetchFn; url?: string; secret?: string; now?: () => number } = {}): OracleWorker | null {
  const c = getConfig();
  const url = (o.url ?? c.ORACLE_WORKER_URL ?? "").replace(/\/+$/, "");
  const secret = o.secret ?? c.ORACLE_WORKER_SECRET ?? "";
  if (!url || !secret) return null;
  const fetchFn = o.fetchFn ?? fetch;
  const now = o.now ?? Date.now;

  const birthOf = (sky: Sky, person?: OraclePerson | null) => ({
    year: sky.year, month: sky.month, day: sky.day, hour: sky.hour, minute: sky.minute, lat: sky.lat, lng: sky.lng, place: sky.place.slice(0, 120),
    ...(person?.name ? { name: person.name.slice(0, 80) } : {}), ...(person?.gender ? { gender: person.gender } : {}),
  });
  const headersFor = (path: string, body: Buffer) => {
    const timestamp = Math.floor(now() / 1000);
    const nonce = randomBytes(16).toString("hex");
    const signature = workerSignature(secret, { timestamp, nonce, method: "POST", pathWithQuery: path, body });
    return { "content-type": "application/json", "x-tailzu-timestamp": String(timestamp), "x-tailzu-nonce": nonce, "x-tailzu-signature": signature };
  };

  return {
    async today(o) {
      const body = Buffer.from(JSON.stringify({ birth: birthOf(o.sky, o.person), session: o.session, language: (o.language ?? "en").slice(0, 16) }), "utf8");
      let res: Response;
      try {
        res = await fetchFn(`${url}${TODAY}`, { method: "POST", body, headers: headersFor(TODAY, body), signal: AbortSignal.timeout(TODAY_TIMEOUT_MS) });
      } catch {
        throw new OracleUnavailable("down", DOWN);
      }
      const r = (await res.json().catch(() => null)) as Record<string, unknown> | null;
      if (!res.ok || !r || typeof r.line !== "string") throw new OracleUnavailable(String((r as { code?: unknown } | null)?.code ?? "down"), DOWN);
      const dead = r.dead as { start?: unknown; end?: unknown; start_hour?: unknown; end_hour?: unknown; why?: unknown } | null;
      const sun = (r.sun ?? {}) as { rise?: unknown; set?: unknown };
      const hhmm = (v: unknown) => (typeof v === "string" && /^\d{1,2}:\d{2}$/.test(v) ? v : null);
      return {
        date: String(r.date ?? ""), line: r.line.slice(0, 400), written: r.written === true,
        dead: dead && hhmm(dead.start) && hhmm(dead.end) && typeof dead.start_hour === "number" && typeof dead.end_hour === "number"
          ? { start: hhmm(dead.start)!, end: hhmm(dead.end)!, startHour: dead.start_hour, endHour: dead.end_hour, why: String(dead.why ?? "").slice(0, 120) }
          : null,
        sun: { rise: hhmm(sun.rise), set: hhmm(sun.set) },
        receipt: Array.isArray(r.receipt) ? r.receipt.filter((x): x is string => typeof x === "string").map((x) => x.slice(0, 200)).slice(0, 8) : [],
      };
    },

    async answer(ask, on, signal) {
      const body = Buffer.from(JSON.stringify({
        message: ask.message, history: ask.history,
        birth: ask.sky ? birthOf(ask.sky, ask.person) : null,
        last_route: ask.route ?? null, session: ask.session, language: (ask.language ?? "en").slice(0, 16), stream: true,
        ...(ask.system ? { system: ask.system } : {}),
      }), "utf8");
      const timeout = AbortSignal.timeout(TIMEOUT_MS);
      let res: Response;
      try {
        res = await fetchFn(`${url}${PATH}`, {
          method: "POST", body,
          headers: headersFor(PATH, body),
          signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        });
      } catch (err) {
        if ((err as { name?: unknown } | null)?.name === "AbortError" && signal?.aborted) throw err;
        throw new OracleUnavailable("down", DOWN);
      }
      if (!res.ok || !res.body) {
        const e = (await res.json().catch(() => null)) as { code?: string; message?: string } | null;
        throw new OracleUnavailable(e?.code ?? "down", e?.message && res.status >= 500 ? e.message : DOWN);
      }

      let result: OracleAnswer | null = null;
      const decoder = new TextDecoder();
      let buf = "";
      const line = (raw: string): void => {
        if (!raw.trim()) return;
        let e: { t?: string; stage?: string; text?: string; code?: string; message?: string; result?: Record<string, unknown> };
        try { e = JSON.parse(raw); } catch { return; }
        if (e.t === "status" && typeof e.stage === "string") on({ t: "status", stage: e.stage });
        else if (e.t === "text" && typeof e.text === "string") on({ t: "text", text: e.text });
        else if (e.t === "error") throw new OracleUnavailable(String(e.code ?? "failed"), String(e.message ?? DOWN));
        else if (e.t === "result" && e.result) {
          const r = e.result;
          result = {
            text: String(r.text ?? ""), route: r.route_state ?? null, cast: (r.cast as OracleCast | null) ?? null, chart: r.chart === true,
            shells: Array.isArray(r.shells) && r.shells.length === 16 ? r.shells.map((x) => x === true) : null,
            moment: r.moment && typeof (r.moment as { at_ms?: unknown }).at_ms === "number"
              ? { atMs: (r.moment as { at_ms: number }).at_ms, verdict: String((r.moment as { verdict?: unknown }).verdict ?? "").slice(0, 200) }
              : null,
            model: typeof r.model === "string" ? r.model : null, usd: typeof r.usd === "number" && Number.isFinite(r.usd) ? r.usd : 0,
          };
        }
      };
      const reader = res.body.getReader();
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          buf += decoder.decode(value, { stream: true });
          let i: number;
          while ((i = buf.indexOf("\n")) >= 0) { line(buf.slice(0, i)); buf = buf.slice(i + 1); }
        }
        line(buf + decoder.decode());
      } catch (err) {
        if (err instanceof OracleUnavailable) throw err;
        if ((err as { name?: unknown } | null)?.name === "AbortError" && signal?.aborted) throw err;
        throw new OracleUnavailable("down", DOWN);
      } finally {
        reader.releaseLock();
      }
      if (!result) throw new OracleUnavailable("down", DOWN);
      return result;
    },
  };
}
