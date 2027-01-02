/**
 * X0 DOING A THING ON A SITE, WITH THE PERSON WATCHING (docs/site-act.md).
 *
 *   step(userId, token, page)      the phone has looked at the page: what to do on it now, and what the screen says
 *   answer(userId, token, a)       a yes, a no, words they typed, "carry on", or "again"
 *
 * THE LOOP. The phone looks (page.ts LOOK) and sends what it saw. The server waits until the page has settled, asks a model what to do on
 * this page (decide.ts), holds each step of it to the rules (guard.ts), and answers with the script that does it. The phone runs it and looks
 * again. Usually that is one step; a form's boxes and its button are one answer, and one look. So a button called something else, a drawer that opened, or a thing out of stock is seen and dealt with, and a step that did
 * nothing is known to have done nothing.
 *
 * WHEN IT STOPS. Done, with words copied off the page that show it (checked here: a claim the page does not back is looked at again, and
 * then said as unsure). A yes needed: it waits. Theirs to do (a payment, the order itself, a password, a code): it stays on the page and
 * watches, goes on by itself after a sign-in, and says so when the site says the order was placed. Going nowhere: it says what it tried.
 *
 * IT DOES NOT HAND THE SITE BACK. "This part is theirs" counts only where the page shows something X0 never does (guard.ts handover), and "it cannot be
 * done" only where the page says so (guard.ts cannot). Said without that, it is sent on to try: thought about harder, then by a stronger model, then
 * once more from the site's front page. Only after all of it does it stop.
 *
 * WHAT IT REMEMBERS. The way it means to go, and what it noted on the pages it has left (notes.ts): with neither, the third of three prices is
 * the only one it knows. A picture it asks about is read (picture.ts) and noted. What got a thing done is learned for the next time (ways.ts).
 *
 * WHAT COMES AFTER. A task can name others to do on other sites (token.ts next). When this one is done, and the page showed it, the view
 * carries the next one, sealed with what this one came to, and the screen opens it by itself.
 *
 * A run lives in this process's memory, by the task's own id, and is kept after each step (keep.ts): after a restart it goes on from where it
 * was, on the page as it is, and a yes that was given and not used yet is asked for again.
 */
import { UNNAMED, pageOf, sameness, type ActPage, type PageThing } from "./page.js";
import { BETWEEN_MS, SCRIPT_MAX, doStep, type DoStep } from "./hands.js";
import { inNotes, keepNote, noteOf } from "./notes.js";
import { placeOf, wayOf, type Trod, type Way } from "./ways.js";
import type { PictureReader } from "./picture.js";
import { RunKeep } from "./keep.js";
import { askingHuman, cannot, handover, judge, kindByWords, type Handover, type Wanted } from "./guard.js";
import { nextStep, type NextStep, type StepAsk } from "./decide.js";
import { NEXT_MAX, onSite, openTask, sealNext, type SiteTask } from "./token.js";
import { hostOf } from "../gate.js";
import { SiteError } from "../service.js";

/** The most steps one run takes, and the most it may cost, in paise. */
export const STEPS_MAX = 45, RUN_PAISE = 1500;
/** Looks at a page that is still changing before it is read as it stands. */
const SETTLE_LOOKS = 5;
/** Stood still this long, a page that is not the one before the step is read at the first look. */
const STILL_MS = 450;
/** From a step to the look at what it did, and between looks at a page that has not settled; longer where nothing has moved yet. */
const AFTER_MS = 900, SETTLE_MS = 500, UNMOVED_MS = 1100;
/** Pictures one run may read, how many looks one is waited for, and how often a stronger model is asked when nothing works. */
const PICTURES_MAX = 12, PICTURE_LOOKS = 5, AGAIN_MAX = 3, AGAIN_AFTER = 3;
/** Looks that came to nothing: thought about harder from here, and no further from here this way. */
const HARD_AFTER = 2, STALL = 5;
/** Times in a row it may say a part is theirs with nothing on the page to show for it, before it is believed. */
const PUSHES = 2;
/** No model answered, this often running: it stops. Each wait is longer than the last. */
const DOWN_MAX = 5;
/** A yes covers the site's own "are you sure" and its forms, for this many steps. */
const YES_STEPS = 8;
const RUN_KEEP_MS = 3 * 60 * 60_000, RUNS_MAX = 2000;
/** How long X0 watches the page after leaving the last press to them. */
const THEIRS_MS = 15 * 60_000;
const PLACED = /\b(?:order\s+(?:has\s+been\s+|is\s+|was\s+|successfully\s+)?(?:placed|confirmed|received|successful)|(?:thank\s+you|thanks)\s+for\s+(?:your\s+)?(?:order|booking|purchase)|(?:booking|payment)\s+(?:is\s+|was\s+)?(?:confirmed|successful))\b/i;

/** Asks leave to do what was asked. What needs a yes is asked for by itself (guard.ts). */
const LEAVE = /^(?:(?:shall|should|may|can)\s+i|(?:do|would)\s+you\s+(?:want|like)\s+me\s+to)\s+(?:go\s+ahead|proceed|continue|carry\s+on|start|go\s+on)\b/i;
/** An address where somebody signs in, before there is a box on it to say so. */
const SIGNING_IN = /log.?in|sign.?in|auth|sso|saml|account|identity|passport/i;

/** What the screen draws (screens/sites/act.ts), as state: every field always there, so nothing old is left showing. */
export interface ActView {
  /** What it is doing, or what came of it. */
  line: string;
  /** The last few things done, a line each. */
  did: string;
  /** What it is waiting for: a yes, words, or the person to do a thing on the page. "" when it is working. */
  wants: "" | "yes" | "words" | "theirs";
  question: string;
  /** How it ended. "" while it goes on. */
  over: "" | "done" | "stopped" | "placed";
  /** The task that comes after this one, sealed and ready to open. "" when there is none, or this one did not get done. */
  next: string;
}

export interface ActReply {
  view: ActView;
  /** Milliseconds before the phone looks again (after `run`). */
  wait: number;
  run?: string;
  over?: boolean;
  /** The site said the order went through, or this is done and there is another to go on to. */
  complete?: boolean;
}

/** How a run came out, for the job that gave it (src/errands). `sure`: the site showed it. `no`: the person stopped it or said no. */
export interface ActEnd { how: Exclude<ActView["over"], "">; line: string; sure: boolean; changed: boolean; no: boolean }

export interface ActKnown { name: string; facts: string[]; places: string[]; /** What worked there before, for them. */ ways?: string[] }
export interface ActDeps {
  next?: (userId: string, q: StepAsk) => Promise<{ step: NextStep; paise: number } | null>;
  /** What X0 knows of them on this site, and the site's own pages. */
  known?: (userId: string, site: string) => Promise<ActKnown>;
  /** They signed in on the way: the site believes them again (service.ts believedAgain). */
  signedIn?: (userId: string, site: string) => Promise<void>;
  /** Told once, when it is over: the chat it was asked in hears it. */
  finished?: (t: SiteTask, how: Exclude<ActView["over"], "">, line: string) => Promise<void>;
  /** What a picture on the page says. None: a picture is said to be one it cannot read. */
  pictures?: Pick<PictureReader, "read" | "known">;
  /** A thing was done, and the page showed it: the way there, for the next time. */
  learn?: (userId: string, site: string, way: Way) => Promise<void>;
  /** Where a run's place is kept (keep.ts). */
  keep?: Pick<RunKeep, "load" | "save" | "drop">;
  now?: () => number;
}

interface Run {
  task: SiteTask;
  at: number;
  busy: boolean;
  known?: ActKnown;
  steps: number;
  paise: number;
  /** For the model: each step and what came of it. */
  done: string[];
  /** For the person: what was done, in its own words. */
  told: string[];
  answers: string[];
  /** The page as it was before the last step, and the step, to know whether it did anything. */
  before?: { same: string; what: string; at?: string; trod?: string };
  /** The way it means to go, what it kept from the pages it left, and where it has been. */
  plan: string;
  notes: string[];
  trail: Trod[];
  /** The picture it is waiting for; those read; the drawings that could not be. */
  pic?: { sig: string; label: string; button: boolean; looks: number };
  pics: number;
  unread: Set<string>;
  /** Something was changed or added: only the page itself can say that it went through. */
  changed: boolean;
  again: number;
  settle: { same: string; looks: number };
  /** The same step on the same page, counted. */
  tried: Map<string, number>;
  idle: number;
  blank: number;
  /** What was already pressed under the last yes: the same button again is another thing, and is asked about again. */
  used: Set<string>;
  agreedUntil: number;
  waiting?: { wants: "yes" | "words" | "theirs"; question: string; why?: Handover | "account" | "away" | "other"; since: number; clear: number; page: string; url: string };
  unproven: number;
  down: number;
  /** Times it said it cannot be done, and that a part is theirs, with nothing on the page to show for it. */
  gaveUp: number;
  pushed: number;
  /** The next look goes to the stronger model. It started over once from another page. Times the site led somewhere else. */
  lift?: boolean;
  fresh?: boolean;
  strays: number;
  /** How it ended, beside `over`: the site showed it; the person stopped it. */
  sure?: boolean;
  no?: boolean;
  line: string;
  over: ActView["over"];
  next: string;
}

/** A run as it is kept, and back. What was agreed to is not: a yes is given once, and to somebody who is there. */
const kept = (r: Run): Record<string, unknown> => ({ ...r, task: undefined, busy: undefined, known: undefined, tried: [...r.tried].slice(-60), unread: [...r.unread], trail: r.trail.slice(-40), pic: undefined, used: [], agreedUntil: 0, yes: r.steps < r.agreedUntil });
function restored(raw: unknown, task: SiteTask, now: number): Run | null {
  const x = raw as (Partial<Run> & { tried?: unknown; yes?: boolean }) | null;
  if (!x || typeof x !== "object" || typeof x.steps !== "number" || !Array.isArray(x.done) || !Array.isArray(x.told) || !Array.isArray(x.answers)) return null;
  const { yes, ...rest } = x, list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((s): s is string => typeof s === "string") : []);
  return {
    ...(rest as unknown as Run), task, at: now, busy: false, settle: { same: "", looks: 0 }, used: new Set(), agreedUntil: 0,
    plan: typeof x.plan === "string" ? x.plan : "", notes: list(x.notes), trail: Array.isArray(x.trail) ? x.trail : [], pics: x.pics ?? 0, unread: new Set(list(x.unread)), changed: x.changed === true || yes === true, again: x.again ?? 0, gaveUp: x.gaveUp ?? 0, pushed: 0, strays: x.strays ?? 0,
    tried: new Map(Array.isArray(x.tried) ? (x.tried as Array<[string, number]>) : []),
    ...(yes ? { done: [...x.done, "they had said yes, and it is not known whether it was done: look first, and ask again before changing anything"] } : {}),
  };
}

/** What changes something of theirs or adds to it, by its kind: anything but looking. */
const RANKS: Readonly<Record<string, boolean>> = { look: false, add: true, change: true, order: true, pay: true, account: true };

const cut = (s: string, n: number): string => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
const one = (s: string | null | undefined, n: number): string => cut((s ?? "").replace(/\s+/g, " ").trim(), n);
const flat = (s: string): string => s.toLowerCase().replace(/\[\d+ (?:[a-z]+)/g, " ").replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** Are these words on the page? */
export function shows(page: Pick<ActPage, "text" | "title">, proof: string): boolean {
  const p = flat(proof);
  return p.length >= 3 && ` ${flat(`${page.title} ${page.text}`)} `.includes(` ${p} `);
}

export class SiteActs {
  private readonly runs = new Map<string, Run>();
  private readonly opening = new Map<string, Promise<Run>>();
  private readonly now: () => number;

  constructor(private readonly d: ActDeps = {}) { this.now = d.now ?? Date.now; }

  /** As it stands now, kept. Never waited on: a step is not held up by it. */
  private save(r: Run): void { void this.d.keep?.save(r.task.userId, r.task.id, kept(r)).catch(() => undefined); }

  /** Where the phone starts. */
  static startOf(t: SiteTask, home: string): string { return t.url && onSite(t.url, t.site) ? t.url : home; }

  private taskOf(userId: string, token: unknown): SiteTask {
    const t = openTask(token, userId, this.now());
    if (!t) throw new SiteError("not_found", "This has run out. Ask again and I'll get it ready afresh.", 404);
    return t;
  }

  /** The run of this task: the one here, else the one kept, else a new one. Two looks that come together open it once. */
  private async runOf(t: SiteTask): Promise<Run> {
    if (this.runs.has(t.id) || !this.d.keep) return this.here(t);
    const going = this.opening.get(t.id) ?? this.d.keep.load(t.userId, t.id).catch(() => null).then((raw) => {
      const r = restored(raw, t, this.now());
      if (r && !this.runs.has(t.id)) this.runs.set(t.id, r);
      return this.here(t);
    }).finally(() => this.opening.delete(t.id));
    this.opening.set(t.id, going);
    return going;
  }

  private here(t: SiteTask): Run {
    const now = this.now();
    let r = this.runs.get(t.id);
    if (!r) {
      for (const [id, x] of this.runs) if (now - x.at > RUN_KEEP_MS || this.runs.size >= RUNS_MAX) this.runs.delete(id);
      r = { task: t, at: now, busy: false, steps: 0, paise: 0, done: [], told: [], answers: [], settle: { same: "", looks: 0 }, plan: "", notes: [], trail: [], pics: 0, unread: new Set(), changed: false, again: 0, tried: new Map(), idle: 0, blank: 0, used: new Set(), agreedUntil: 0, unproven: 0, down: 0, gaveUp: 0, pushed: 0, strays: 0, line: "Opening the site", over: "", next: "" };
      this.runs.set(t.id, r);
    }
    r.at = now;
    return r;
  }

  private view(r: Run): ActView {
    return { line: r.line, did: r.told.slice(-5).map((x) => `✓ ${x}`).join("\n"), wants: r.over ? "" : r.waiting?.wants ?? "", question: r.over ? "" : r.waiting?.question ?? "", over: r.over, next: r.next };
  }
  private go(r: Run, wait: number, run?: string): ActReply { return { view: this.view(r), wait, ...(run ? { run } : {}) }; }

  private over(r: Run): ActReply { return { view: this.view(r), wait: 0, over: true, ...((r.task.next?.length ? r.next : r.over === "placed") ? { complete: true } : {}) }; }

  /** `carry`: what the task after this one needs from here. Undefined: what was done is not sure, and nothing goes on from it. */
  private async end(r: Run, how: Exclude<ActView["over"], "">, line: string, carry?: string): Promise<ActReply> {
    const sure = carry !== undefined;
    const after = r.task.next?.[0];
    if (after && how !== "stopped" && carry !== undefined) r.next = sealNext(r.task, carry || line, this.now())?.token ?? "";
    r.sure = sure && how !== "stopped";
    r.over = how; r.line = after && !r.next ? `${line} I haven't started on ${after.site}.` : line; delete r.waiting;
    this.save(r);
    if (how === "done" && sure) { const steps = wayOf(r.trail); if (steps.length) void this.d.learn?.(r.task.userId, r.task.site, { task: r.task.task, steps }).catch(() => undefined); }
    await this.d.finished?.(r.task, how, r.line).catch(() => undefined);
    return this.over(r);
  }

  private wait(r: Run, wants: "yes" | "words" | "theirs", question: string, page: ActPage, why: NonNullable<Run["waiting"]>["why"] = "other"): ActReply {
    r.waiting = { wants, question, why, since: this.now(), clear: 0, page: sameness(page), url: page.url.split(/[?#]/)[0]! };
    this.save(r);
    return this.go(r, 1500);
  }

  /** How a task came out, with all that came after it on other sites. Null while it is not over, or nobody has opened it. */
  async ended(userId: string, id: string): Promise<ActEnd | null> {
    const lines: string[] = [];
    let changed = false;
    for (let at = id, i = 0; i <= NEXT_MAX; i++) {
      const mine = this.runs.get(at), r = mine ?? (await this.d.keep?.load(userId, at).catch(() => null)) as Partial<Run> | null | undefined;
      if (!r?.over || (mine && mine.task.userId !== userId)) return null;
      lines.push(r.line ?? ""); changed ||= r.changed === true;
      const on = r.next ? openTask(r.next, userId, 0) : null;
      if (!on) return { how: r.over, line: lines.filter(Boolean).join(" "), sure: r.sure === true, changed, no: r.no === true };
      at = on.id;
    }
    return null;
  }

  /** This way came to nothing: once, from another page of the site, and then it is over. */
  private async stalled(r: Run, page: ActPage, line: string): Promise<ActReply> {
    const at = page.url.split(/[?#]/)[0]!.replace(/\/$/, ""), home = `https://${r.task.site}/`, isHome = onSite(page.url, r.task.site) && /^https:\/\/[^/]+$/.test(at);
    const places = (r.known?.places ?? []).flatMap((p) => p.match(/https:\/\/\S+/g) ?? []).filter((u) => onSite(u, r.task.site) && u.split(/[?#]/)[0]!.replace(/\/$/, "") !== at);
    const url = isHome ? places[0] : home;
    if (r.fresh || !url || r.steps >= STEPS_MAX || r.paise >= RUN_PAISE) return this.end(r, "stopped", line);
    Object.assign(r, { fresh: true, lift: true, idle: 0, pushed: 0, line: "Trying another way", before: { same: sameness(page), what: `none of that worked, so you started again from ${url}: go another way than before`, at: placeOf(page.url) } });
    this.save(r);
    return this.go(r, AFTER_MS, doStep(page.snap, { do: "open", url }));
  }

  /** What it said does not hold: told why, and sent on. */
  private async sendOn(r: Run, page: ActPage, why: string, line: string): Promise<ActReply> {
    r.done.push(why); r.idle += 1;
    return r.idle >= STALL ? this.stalled(r, page, line) : this.go(r, 200);
  }

  /** The site led somewhere else, and it is not a sign-in: back by itself, twice, and then it is the person's to say. */
  private strayed(r: Run, page: ActPage, same: string): ActReply {
    if (page.loading || r.settle.looks < 3) { r.settle = { same, looks: r.settle.looks + 1 }; return this.go(r, UNMOVED_MS); }
    const host = hostOf(page.url) ?? "another site";
    r.settle = { same: "", looks: 0 };
    if ((r.strays += 1) > 2) {
      r.line = `This part is on ${host}`;
      return this.wait(r, "theirs", `The next part is on ${host}, not on ${r.known?.name ?? r.task.site}. Do it on the page below and I'll carry on once you're back.`, page, "away");
    }
    r.done.push(`${r.before?.what ?? "the last step"}: it left ${r.task.site} for ${host}, so you went back. Get there another way`);
    r.idle += 1;
    r.before = { same, what: "went back to the site" };
    return this.go(r, AFTER_MS, doStep(page.snap, r.strays === 1 ? { do: "back" } : { do: "open", url: `https://${r.task.site}/` }));
  }

  async step(userId: string, token: unknown, raw: unknown): Promise<ActReply> {
    const t = this.taskOf(userId, token);
    const r = await this.runOf(t);
    if (r.over) return this.over(r);
    // One look at a time: a second one that comes while a step is being thought about waits for it.
    if (r.busy) return this.go(r, 1200);
    r.busy = true;
    try {
      const page = pageOf(raw);
      if (!page) return this.go(r, 1200);
      return await this.look(r, page);
    } finally { r.busy = false; }
  }

  /** The page with the drawings that were read before called what they are. */
  private named(r: Run, page: ActPage): ActPage {
    let text = page.text;
    const things = page.things.map((t) => {
      const is = t.label === UNNAMED && t.sig ? this.d.pictures?.known(r.task.userId, r.task.site, t.sig) : null;
      if (!is) return t;
      text = text.replace(`[${t.n} ${t.role} ${UNNAMED}`, () => `[${t.n} ${t.role} icon: ${is}`);
      return { ...t, label: `icon: ${is}` };
    });
    return { ...page, text, things };
  }

  /** The picture that was asked for: read once it has come off the page, waited for till then, and given up on in words. */
  private async pictured(r: Run, page: ActPage): Promise<ActReply> {
    const p = r.pic!, came = page.pic?.sig === p.sig ? page.pic : undefined;
    if (!came && (p.looks += 1) < PICTURE_LOOKS) return this.go(r, 700);
    delete r.pic;
    const got = came && this.d.pictures ? await this.d.pictures.read(r.task.userId, came, { site: r.task.site, task: r.task.task, label: p.label, button: p.button }).catch(() => null) : null;
    const name = p.button ? "the button's drawing" : `the picture "${p.label}"`;
    if (!got) { r.unread.add(p.sig); r.idle += 1; r.done.push(`looked at ${name}: it could not be read`); return this.go(r, 200); }
    r.paise += got.paise; r.idle = 0;
    r.done.push(`looked at ${name}: it is told as ${p.button ? `"icon: ${got.says}" now` : `"${one(got.says, 600)}"`}`);
    if (!p.button) r.notes = keepNote(r.notes, `(picture "${p.label}") ${got.says}`);
    return this.go(r, 200);
  }

  private async look(r: Run, seen: ActPage): Promise<ActReply> {
    const page = this.named(r, seen);
    // Nothing opened yet (a blank page, the phone's own "no connection" page): not a sign-in, and not theirs to do.
    if (!/^https?:/i.test(page.url)) {
      r.blank += 1;
      return r.blank >= 10 ? this.end(r, "stopped", "The site didn't open. Check your connection and try again.") : this.go(r, 1500);
    }
    const away = !onSite(page.url, r.task.site);
    const same = sameness(page);

    // WAITING ON THEM. Words and a yes come by answer(); a thing done on the page is seen here.
    if (r.waiting) {
      const w = r.waiting;
      if (w.wants !== "theirs") return this.go(r, 1500);
      if ((w.why === "pay" || w.why === "order") && !page.signIn && PLACED.test(page.text)) return this.end(r, "placed", "Your order went through. The site says so.", "");
      if (this.now() - w.since > THEIRS_MS) return this.end(r, "stopped", w.why === "pay" || w.why === "order" ? "It's ready, up to the last step. That one is yours." : "I stopped there. Ask again whenever you like.");
      // A sign-in or a code: on again by itself once the page has let them through, on two looks running. The same after an order
      // button of theirs that only led on: many a cart's "Place order" is the way to the address and the payment.
      const on = w.why === "away" ? true : w.why === "secret" || w.why === "file" ? same !== w.page : w.why === "human" ? same !== w.page && !askingHuman(page) : (w.why === "order" || w.why === "other") && w.url !== page.url.split(/[?#]/)[0];
      if (on && !page.signIn && !away) { w.clear += 1; if (w.clear < 2) return this.go(r, 1200); if (w.why === "secret") void this.d.signedIn?.(r.task.userId, r.task.site).catch(() => undefined); this.carryOn(r); } else { w.clear = 0; return this.go(r, 1500); }
    }

    if (r.pic) return this.pictured(r, page);

    if (away && !page.signIn && r.steps && !SIGNING_IN.test(page.url.split(/[?#]/)[0]!)) return this.strayed(r, page, same);
    if (page.signIn || away) {
      r.line = "Waiting for you to sign in";
      return this.wait(r, "theirs", `${r.known?.name ?? r.task.site} wants you to sign in. Do it on the page below and I'll carry on.`, page, "secret");
    }

    // LET IT SETTLE: a page draws itself for a while after a press. One that says it has stood still, and is not the page the step was taken on, is
    // read at once; any other once two looks running say the same, or after a few. Nothing moved yet is given longer: the site may be answering.
    const moved = r.before?.same !== same, still = moved && (page.still ?? -1) >= STILL_MS;
    if (page.loading || flat(page.text).length < 30 || (!still && r.settle.same !== same)) {
      if (r.settle.looks < SETTLE_LOOKS) { r.settle = { same, looks: r.settle.looks + 1 }; return this.go(r, moved ? SETTLE_MS : UNMOVED_MS); }
    }
    r.settle = { same: "", looks: 0 };

    // WHAT THE LAST STEP DID, told to the model: a press that changed nothing is known to have changed nothing.
    if (r.before) {
      const now = `the page is now "${one(page.over ?? page.title, 80)}"`;
      r.done.push(`${r.before.what}: ${page.did ? `${page.did}${moved ? `; ${now}` : ""}` : moved ? now : "nothing changed on the page"}`);
      r.idle = moved || page.did?.startsWith("found") ? 0 : r.idle + 1;
      if (moved) r.pushed = 0;
      if (moved && r.before.trod) r.trail.push({ at: r.before.at ?? "", did: r.before.trod });
      delete r.before;
      if (r.idle >= STALL) return this.stalled(r, page, `I tried a few ways, and once more from the start, and the page didn't move. I got as far as ${one(page.title, 60)}.`);
    }
    if (r.steps >= STEPS_MAX || r.paise >= RUN_PAISE) return this.end(r, "stopped", "This is taking more steps than it should, so I stopped. What I've done so far is on the page.");

    r.known ??= await (this.d.known?.(r.task.userId, r.task.site) ?? Promise.reject(new Error("none"))).catch(() => ({ name: r.task.site, facts: [], places: [] }));
    const think = !r.steps && !r.plan ? "plan" as const : (r.lift || r.idle >= AGAIN_AFTER) && r.again < AGAIN_MAX ? "again" as const : r.idle >= HARD_AFTER ? "hard" as const : undefined;
    if (think === "again") r.again += 1;
    delete r.lift;
    const got = await (this.d.next ?? nextStep)(r.task.userId, {
      site: r.task.site, name: r.known.name, task: r.task.task, facts: r.known.facts, places: r.known.places, done: r.done, answers: r.answers, page,
      ...(r.plan ? { plan: r.plan } : {}), ...(r.notes.length ? { notes: r.notes } : {}), ...(r.known.ways?.length ? { ways: r.known.ways } : {}), ...(think ? { think } : {}),
      ...(r.task.from ? { from: r.task.from } : {}), ...(r.task.next?.[0] ? { after: `on ${r.task.next[0].site}: ${r.task.next[0].task}` } : {}),
    }).catch(() => null);
    // Stopped or answered while it thought.
    if (r.over) return this.over(r);
    if (!got) {
      r.down += 1;
      return r.down >= DOWN_MAX ? this.end(r, "stopped", "I couldn't think that through just now. Try again in a minute.") : this.go(r, 2000 * r.down);
    }
    r.down = 0; r.steps += 1; r.paise += got.paise;
    if (got.step.plan?.trim()) r.plan = one(got.step.plan, 400);
    const note = noteOf(got.step.note, page);
    if (note && "note" in note) r.notes = keepNote(r.notes, note.note); else if (note) r.done.push(note.no);
    const out = await this.take(r, page, same, got.step);
    if (!r.over && !r.waiting) this.save(r);
    return out;
  }

  /** What follows on the same look, after a box typed in or a choice made: each held to the same rules, up to the first that is not free to go. */
  private follow(page: ActPage, s: NextStep, first: Wanted, judged: (w: Wanted, t?: PageThing) => boolean): Wanted[] {
    const quiet = (w: Wanted, t?: PageThing): boolean => (w.do === "type" && !w.enter) || w.do === "pick" || (w.do === "press" && /^(?:radio|checkbox|option)$/.test(t?.role ?? ""));
    const out: Wanted[] = [], at = (n?: number) => page.things.find((x) => x.n === n), done = new Set([first.n]);
    if (!quiet(first, at(first.n))) return out;
    for (const x of s.then ?? []) {
      const t = at(x.n), w: Wanted = { do: x.do, n: x.n, ...(x.text ? { text: x.text.slice(0, 500) } : {}), ...(x.is ? { is: x.is } : {}) };
      if (!t || done.has(x.n) || !judged(w, t)) break;
      done.add(x.n); out.push(w);
      if (!quiet(w, t)) break;
    }
    return out;
  }

  /** One step the model chose, held to the rules. */
  private async take(r: Run, page: ActPage, same: string, s: NextStep): Promise<ActReply> {
    const say = one(s.say, 90) || "Looking at the page";
    const about = one(s.about, 220);
    if (s.do === "done") {
      const line = one(s.say, 260) || "Done.";
      // What was found out may be on a page it has left: its notes, held to that page's own figures, show it. A change shows only on the site.
      if (shows(page, s.proof ?? "") || (!r.changed && inNotes(r.notes, s.proof ?? ""))) return this.end(r, "done", line, one(s.carry, 600));
      r.unproven += 1;
      if (r.unproven < 3) { r.done.push("said it was done, but the proof is not on this page: copy exact words that are on it, or go to where it shows"); return this.go(r, 300); }
      return this.end(r, "done", `${line} I couldn't see the site confirm it, so check it below.`);
    }
    if (s.do === "stuck") {
      const line = one(s.say, 260) || "I couldn't get that done here.";
      if (cannot(s, page)) return this.end(r, "stopped", line);
      r.gaveUp += 1;
      if (r.gaveUp === 1) { r.lift = true; return this.sendOn(r, page, "said it cannot be done, but this page does not say so. Not yet: try the site's search, its menu, further down, or one of its own pages", line); }
      return this.stalled(r, page, line);
    }
    if (s.do === "ask") {
      const q = about || one(s.say, 220) || "What should I do here?", asked = flat(one(q, 200));
      if (LEAVE.test(q)) return this.sendOn(r, page, `asked them "${one(q, 120)}". Not asked: they want it done. What needs a yes is asked for by itself when you press it`, "I couldn't get any further with that here.");
      if (asked.length > 5 && r.answers.some((a) => flat(a).includes(asked))) return this.sendOn(r, page, `asked them "${one(q, 120)}" again. Not asked: they have answered it, go by what they said`, "I couldn't get any further with that here.");
      r.line = "I need one thing from you";
      return this.wait(r, "words", q, page);
    }
    if (s.do === "theirs") {
      const why = handover(s, page);
      if (!why && r.pushed < PUSHES) { r.pushed += 1; return this.sendOn(r, page, `said "${about || say}" is theirs to do. It is not: nothing here is a password, a code, a payment, an order, a file or a check for a human. Do it yourself`, "I couldn't get any further with that here."); }
      r.line = say; r.pushed = 0;
      return this.wait(r, "theirs", about || "This part is yours. Do it on the page below, then tell me to carry on.", page, why ?? "other");
    }
    if (s.do === "wait") { r.line = say; r.done.push("waited"); r.idle += 1; return r.idle >= STALL ? this.stalled(r, page, "The page never finished loading.") : this.go(r, 2000); }

    const w: Wanted = { do: s.do, ...(s.n ? { n: s.n } : {}), ...(s.text ? { text: s.text.slice(0, 500) } : {}), ...(s.url ? { url: s.url.slice(0, 600) } : {}), ...(s.enter ? { enter: true } : {}), ...(s.is ? { is: s.is } : {}) };
    if (w.do !== "press") { if (w.do === "find" || w.do === "picture") { delete w.is; delete w.enter; } } else if (w.n) delete w.text;
    const thing = page.things.find((x) => x.n === w.n), labelOf = (x: Wanted): string => page.things.find((y) => y.n === x.n)?.label ?? (x.do === "press" ? x.text ?? "" : "");
    const said = (x: Wanted): string => x.do === "press" ? `pressed "${labelOf(x)}"` : x.do === "find" ? `looked for "${x.text ?? ""}" on the page` : x.do === "picture" ? `looked at the picture "${labelOf(x)}"` : x.do === "type" ? `typed "${x.text ?? ""}" into ${labelOf(x)}` : x.do === "pick" ? `picked "${x.text ?? ""}" in ${labelOf(x)}`
      : x.do === "open" ? `opened ${x.url ?? ""}` : x.do === "back" ? "went back" : `scrolled ${x.do}`;
    const what = said(w);
    // A yes covers the one change it was about: that press, and the site's own form or "are you sure" after it. Never the same button twice.
    const agreed = r.steps <= r.agreedUntil && !r.used.has(labelOf(w));
    const places = r.known?.places.flatMap((p) => p.match(/https:\/\/\S+/g) ?? []) ?? [];
    const told = [r.task.task, r.task.from ?? "", ...r.answers, ...(r.known?.facts ?? [])].join("\n");
    const rule = judge(w, page, r.task.site, { said: told, agreed, known: places, unread: r.unread });
    if ("no" in rule) {
      return this.sendOn(r, page, `tried: ${what}. Not done: ${rule.no}`, "I couldn't find a way to do that here, and I tried more than one.");
    }
    if ("theirs" in rule) {
      r.line = say;
      const q = rule.theirs === "pay" ? `The next step is paying${about ? `: ${about}` : ""}. That one is yours. Press "${one(labelOf(w), 40)}" on the page when you're happy with it.`
        : rule.theirs === "order" ? `It's ready${about ? `: ${about}` : ""}. Check it, then press "${one(labelOf(w), 40)}" on the page. That one is yours.`
        : rule.theirs === "file" ? `Choose the photo or file for "${one(labelOf(w), 40)}" on the page. I'll carry on after.`
        : rule.theirs === "secret" ? `Fill in "${one(labelOf(w), 40)}" on the page yourself. I never type those. I'll carry on after.`
        : `"${one(labelOf(w), 40)}" is yours to press. I never close an account or change a password.`;
      return this.wait(r, "theirs", q, page, rule.theirs);
    }
    if ("ask" in rule) {
      r.line = "Before I do this";
      return this.wait(r, "yes", `${about || r.task.task}\nI'll press "${one(labelOf(w), 60)}".`, page);
    }
    if (w.do === "picture") {
      if (!this.d.pictures || r.pics >= PICTURES_MAX) { return this.sendOn(r, page, `tried: ${what}. Not done: no more pictures can be read here. Go by the words`, "I couldn't get any further with that here."); }
      r.pics += 1; r.line = say;
      r.pic = { sig: thing!.sig ?? `n${thing!.n}`, label: one(thing!.label, 60), button: thing!.label === UNNAMED, looks: 0 };
      return this.go(r, 900, doStep(page.snap, { do: "picture", n: thing!.n, label: thing!.label, sig: r.pic.sig }));
    }
    // The same step on the same page did nothing twice: a third time is not tried.
    const key = `${same.length}|${flat(page.text).slice(0, 400)}|${w.do}|${labelOf(w) || w.url || ""}|${w.n ?? ""}|${w.text ?? ""}`;
    const times = (r.tried.get(key) ?? 0) + 1; r.tried.set(key, times);
    if (times > 2 && w.do !== "down" && w.do !== "up") { return this.sendOn(r, page, `tried: ${what}. Not done: it did nothing here twice already. Find another way`, "I tried a few ways and none of them went through here."); }

    const more = this.follow(page, s, w, (x) => "go" in judge(x, page, r.task.site, { said: told, agreed: r.steps <= r.agreedUntil && !r.used.has(labelOf(x)), known: places, unread: r.unread }));
    for (const x of [w, ...more]) if (r.steps <= r.agreedUntil && x.do === "press" && (page.things.find((t) => t.n === x.n)?.role ?? "button") === "button" && "ask" in judge(x, page, r.task.site, { said: "", agreed: false, unread: r.unread })) r.used.add(labelOf(x));
    r.line = say;
    if (r.told[r.told.length - 1] !== say) r.told.push(say);
    const step = (x: Wanted): DoStep => x.do === "press" ? (x.n ? { do: "press", n: x.n, label: labelOf(x) } : { do: "press", text: x.text!, label: labelOf(x) })
      : x.do === "find" ? { do: "find", text: x.text!.slice(0, 120) }
      : x.do === "type" ? { do: "type", n: x.n!, label: labelOf(x), text: x.text!, ...(x.enter ? { enter: true } : {}) }
      : x.do === "pick" ? { do: "pick", n: x.n!, label: labelOf(x), text: x.text! }
      : x.do === "open" ? { do: "open", url: x.url! } : { do: x.do as "down" | "up" | "back" };
    let run = doStep(page.snap, [w, ...more].map(step));
    while (run.length > SCRIPT_MAX && more.length) { more.pop(); run = doStep(page.snap, [w, ...more].map(step)); }
    // Kept for the next time without a word of what was typed.
    const trod = (x: Wanted): string => (x.do === "type" ? `typed in "${labelOf(x)}"` : x.do === "open" ? `opened ${placeOf(x.url ?? "")}` : said(x));
    const goes = [w, ...more], moves = goes.some((x) => x.do !== "down" && x.do !== "up" && x.do !== "back" && x.do !== "find");
    if (goes.some((x) => x.do === "press" && (RANKS[x.is ?? "look"] || RANKS[kindByWords(labelOf(x), page.things.find((t) => t.n === x.n)?.role ?? "button")]))) r.changed = true;
    r.before = { same, what: goes.map(said).join(", then "), at: placeOf(page.url), ...(moves ? { trod: goes.map(trod).join(", ") } : {}) };
    return this.go(r, w.do === "down" || w.do === "up" ? 700 : AFTER_MS + more.length * BETWEEN_MS, run);
  }

  private carryOn(r: Run): void {
    delete r.waiting; r.idle = 0; r.settle = { same: "", looks: 0 }; r.line = "Carrying on"; this.save(r);
  }

  async answer(userId: string, token: unknown, a: { yes?: boolean; words?: string; go?: boolean; again?: boolean; stop?: boolean }): Promise<{ view: ActView }> {
    const t = this.taskOf(userId, token);
    if (a.again) { this.runs.delete(t.id); await this.d.keep?.drop(t.userId, t.id).catch(() => undefined); return { view: this.view(this.here(t)) }; }
    const r = await this.runOf(t);
    if (r.over) return { view: this.view(r) };
    if (a.stop || (r.waiting?.wants === "yes" && a.yes === false)) r.no = true;
    if (a.stop) return { view: (await this.end(r, "stopped", "Stopped. What was done so far is on the page.")).view };
    const w = r.waiting;
    if (!w) return { view: this.view(r) };
    const words = one(a.words, 400);
    if (w.wants === "yes" && a.yes === false) return { view: (await this.end(r, "stopped", "Left it as it was.")).view };
    if (w.wants === "yes" && a.yes === true) {
      r.done.push(`they said yes to: ${one(w.question, 260)}. Go on and do it; nothing was pressed yet`);
      r.agreedUntil = r.steps + YES_STEPS; r.used = new Set();
      this.carryOn(r);
    } else if (words) {
      // Said instead of a yes ("no, the other one"): it is not a yes, and what comes next is asked about again.
      r.answers.push(`Asked: ${one(w.question, 200)} They said: ${words}`);
      this.carryOn(r);
    } else if (w.wants === "theirs" && a.go) { r.done.push("they did their part on the page"); this.carryOn(r); }
    return { view: this.view(r) };
  }
}
