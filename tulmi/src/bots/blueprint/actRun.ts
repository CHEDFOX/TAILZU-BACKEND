/**
 * A BOT'S STEPS ON A SITE, DONE FOR THEM UNSEEN (siteAct.ts; the chat's card and the steps screen, screens/sites/act.ts).
 *
 *   actRead(o)          the read script for one stretch: the steps' own runner (siteActStep), in a SiteView nobody sees
 *   cleanActWork(raw)   what one stretch came back with, held to its shape
 *   afterActStretch     what a report makes of the run; afterActFailure, what a stretch that came back with nothing does
 *   ActRuns             where each act is between stretches, on this server, for as long as its seal lasts
 *
 * Until 16 Dec 2026 the steps waited for a tap on Start and then ran on the site's own page while the person watched. Now
 * they start as soon as the bot's answer is shown, unseen, the way an order is done (sites/history/work.ts, which says why it
 * is done in stretches): the chat's card ticks them off. The person is asked for something only when the site wants them to
 * sign in again. A stretch that fails is tried again; past that the card says kindly that it could not be done.
 *
 * SAFE TO TRY AGAIN. The runner keeps the step it is on in the tab, and a stretch reports a moment after each step it does,
 * so a stretch tried again starts from the step after the last one heard of. A step is never paying, placing an order or
 * confirming a purchase: the seal refuses one, and the runner refuses to press one (siteAct.ts PAYING).
 */
import { compact } from "../../sites/history/work.js";
import { siteActStep, type SiteAct } from "./siteAct.js";

/** How long a stretch works before it reports: well inside the phone's 25 seconds. */
export const ACT_STRETCH_MS = 8_000;
/** Stretches in a row with no step done before the act is said to be stuck. */
const STILL_MOST = 4;
/** How many times a stretch that came back with nothing is tried again. */
export const ACT_TRIES = 2;
/** The most stretches one act is given. */
const MOST_STRETCHES = 30;
const KEPT_MS = 2 * 60 * 60_000;
const MOST_RUNS = 2_000;

export type ActState = "running" | "done" | "signin" | "stuck" | "stopped";

export interface ActRun {
  id: string;
  site: string;
  state: ActState;
  /** Steps done. */
  n: number;
  total: number;
  /** Where the next stretch opens. */
  url: string;
  /** Where the steps start. */
  start: string;
  /** Stretches in a row with no step done. */
  still: number;
  tries: number;
  stretches: number;
  at: number;
}

/** Where the steps start: their first "open", else the site's front page. */
export const actStart = (a: Pick<SiteAct, "site" | "steps">): string => a.steps.find((s) => s.do === "open")?.target ?? `https://www.${a.site}/`;

/**
 * THE READ SCRIPT FOR ONE STRETCH. The step it is on goes back into the tab first (where nothing newer is); each look checks
 * for a sign-in (twice in a row is one), runs the steps' runner (once a page, on its own timers), and reports: a moment after
 * any step is done (so a page a press opened has opened), at once on a sign-in, and when the stretch is up.
 */
export function actRead(a: Pick<SiteAct, "id" | "steps">, n: number, budgetMs = ACT_STRETCH_MS): string {
  const id = String(a.id).slice(0, 64);
  const cfg = { k: `x0-act-${id}`, r: `x0-actrun-${id}`, n: Math.max(0, Math.floor(n)), total: a.steps.length, budget: Math.max(1_000, Math.min(ACT_STRETCH_MS, budgetMs)) };
  return compact(`(function () {
  var S = ${JSON.stringify(cfg)};
  function get(k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } }
  function put(k, v) { try { sessionStorage.setItem(k, v); } catch (e) {} }
  function json(k) { try { return JSON.parse(get(k) || "{}") || {}; } catch (e) { return {}; } }
  function seen(q) { return Array.prototype.some.call(document.querySelectorAll(q), function (i) { var r = i.getBoundingClientRect(); return r.width > 1 && r.height > 1; }); }
  var m = json(S.r);
  if (!m.t0) {
    if (get(S.k) === null) put(S.k, String(S.n));
    m = { t0: Date.now(), si: 0, n0: Number(get(S.k)) || 0 };
  }
  var signIn = false;
  try {
    var says = /(^|\\\\b)(sign in|log in|login|sign-in|log-in)(\\\\b|$)/i.test(document.title + " " + ((document.querySelector("h1") || {}).innerText || ""));
    signIn = seen("input[type=password]") || (says && seen("input[type=email], input[type=tel], input[autocomplete=username]"));
  } catch (e) {}
  m.si = signIn ? (m.si || 0) + 1 : 0;
  if (m.si < 2) { try { (${siteActStep(a)}); } catch (e) {} }
  var n = Number(get(S.k)) || 0;
  if (n > (m.nl === undefined ? m.n0 : m.nl)) { m.nl = n; m.dAt = Date.now(); }
  put(S.r, JSON.stringify(m));
  if (m.si >= 2) return { url: location.href, out: "signin", n: n };
  var holding = m.dAt && Date.now() - m.dAt < 2500;
  var over = !!m.dAt || Date.now() - m.t0 >= S.budget;
  if (holding || !over) return { wait: true };
  return { url: location.href, out: n >= S.total ? "done" : "", n: n };
})()`);
}

export interface ActWork { url: string; out: string; n: number }

/** One stretch's report, held to the site: an https address on it, a step count. */
export function cleanActWork(raw: unknown, site: string): ActWork | undefined {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  let url = "";
  try {
    const u = new URL(String(r.url ?? ""));
    const h = u.hostname.toLowerCase();
    if (u.protocol === "https:" && !u.username && !u.password && (h === site || h.endsWith(`.${site}`))) url = u.href.slice(0, 2_000);
  } catch { url = ""; }
  if (!url) return undefined;
  const n = typeof r.n === "number" && Number.isFinite(r.n) ? Math.max(0, Math.floor(r.n)) : 0;
  return { url, out: r.out === "done" || r.out === "signin" ? r.out : "", n: Math.min(n, 50) };
}

/** What a report makes of the run. */
export function afterActStretch(run: ActRun, w: ActWork, now = Date.now()): ActRun {
  const n = Math.min(run.total, Math.max(run.n, w.n));
  const next: ActRun = { ...run, n, url: w.url, still: n > run.n ? 0 : run.still + 1, stretches: run.stretches + 1, at: now };
  if (w.out === "done" || n >= run.total) return { ...next, state: "done" };
  // The sign-in page is no place to carry on from: the page the steps were on is kept.
  if (w.out === "signin") return { ...next, url: run.url, state: "signin" };
  if (next.still >= STILL_MOST || next.stretches >= MOST_STRETCHES) return { ...next, state: "stuck" };
  return { ...next, state: "running" };
}

/** A stretch that came back with nothing: tried again from the last step heard of, a few times, then stuck. */
export function afterActFailure(run: ActRun, now = Date.now()): ActRun {
  const tries = run.tries + 1;
  return { ...run, tries, at: now, state: tries > ACT_TRIES ? "stuck" : "running" };
}

/** EVERY ACT IN FLIGHT, by person and act: on this server, for as long as a seal lasts and a little more. */
export class ActRuns {
  private runs = new Map<string, ActRun>();
  private key = (userId: string, id: string): string => `${userId}\u0000${id}`;

  get(userId: string, id: string, now = Date.now()): ActRun | undefined {
    const r = this.runs.get(this.key(userId, id));
    if (r && now - r.at > KEPT_MS) { this.runs.delete(this.key(userId, id)); return undefined; }
    return r;
  }

  put(userId: string, run: ActRun): ActRun {
    const k = this.key(userId, run.id);
    this.runs.delete(k);
    this.runs.set(k, run);
    while (this.runs.size > MOST_RUNS) {
      const first = this.runs.keys().next().value;
      if (first === undefined) break;
      this.runs.delete(first);
    }
    return run;
  }

  /** The run for these steps, started at their start if there is none. */
  start(userId: string, a: Pick<SiteAct, "id" | "site" | "steps">, now = Date.now()): ActRun {
    const had = this.get(userId, a.id, now);
    if (had) return had;
    const start = actStart(a);
    return this.put(userId, { id: a.id, site: a.site, state: "running", n: 0, total: a.steps.length, url: start, start, still: 0, tries: 0, stretches: 0, at: now });
  }
}
