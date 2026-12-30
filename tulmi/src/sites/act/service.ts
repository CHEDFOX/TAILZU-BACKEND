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
 * WHAT COMES AFTER. A task can name others to do on other sites (token.ts next). When this one is done, and the page showed it, the view
 * carries the next one, sealed with what this one came to, and the screen opens it by itself.
 *
 * A run lives in this process's memory, by the task's own id, and is kept after each step (keep.ts): after a restart it goes on from where it
 * was, on the page as it is, and a yes that was given and not used yet is asked for again.
 */
import { BETWEEN_MS, doStep, pageOf, sameness, type ActPage, type DoStep, type PageThing } from "./page.js";
import { RunKeep } from "./keep.js";
import { judge, type Wanted } from "./guard.js";
import { nextStep, type NextStep, type StepAsk } from "./decide.js";
import { onSite, openTask, sealNext, type SiteTask } from "./token.js";
import { SiteError } from "../service.js";

/** The most steps one run takes, and the most it may cost, in paise. */
export const STEPS_MAX = 45, RUN_PAISE = 1500;
/** Looks at a page that is still changing before it is read as it stands. */
const SETTLE_LOOKS = 5;
/** Stood still this long, a page that is not the one before the step is read at the first look. */
const STILL_MS = 450;
/** From a step to the look at what it did, and between looks at a page that has not settled; longer where nothing has moved yet. */
const AFTER_MS = 900, SETTLE_MS = 500, UNMOVED_MS = 1100;
/** A yes covers the site's own "are you sure" and its forms, for this many steps. */
const YES_STEPS = 8;
const RUN_KEEP_MS = 3 * 60 * 60_000, RUNS_MAX = 2000;
/** How long X0 watches the page after leaving the last press to them. */
const THEIRS_MS = 15 * 60_000;
const PLACED = /\b(?:order\s+(?:has\s+been\s+|is\s+|was\s+|successfully\s+)?(?:placed|confirmed|received|successful)|(?:thank\s+you|thanks)\s+for\s+(?:your\s+)?(?:order|booking|purchase)|(?:booking|payment)\s+(?:is\s+|was\s+)?(?:confirmed|successful))\b/i;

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

export interface ActKnown { name: string; facts: string[]; places: string[] }
export interface ActDeps {
  next?: (userId: string, q: StepAsk) => Promise<{ step: NextStep; paise: number } | null>;
  /** What X0 knows of them on this site, and the site's own pages. */
  known?: (userId: string, site: string) => Promise<ActKnown>;
  /** They signed in on the way: the site believes them again (service.ts believedAgain). */
  signedIn?: (userId: string, site: string) => Promise<void>;
  /** Told once, when it is over: the chat it was asked in hears it. */
  finished?: (t: SiteTask, how: Exclude<ActView["over"], "">, line: string) => Promise<void>;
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
  before?: { same: string; what: string };
  settle: { same: string; looks: number };
  /** The same step on the same page, counted. */
  tried: Map<string, number>;
  idle: number;
  blank: number;
  /** What was already pressed under the last yes: the same button again is another thing, and is asked about again. */
  used: Set<string>;
  agreedUntil: number;
  waiting?: { wants: "yes" | "words" | "theirs"; question: string; why?: "pay" | "order" | "secret" | "account" | "other"; since: number; clear: number; page: string; url: string };
  unproven: number;
  down: number;
  line: string;
  over: ActView["over"];
  next: string;
}

/** A run as it is kept, and back. What was agreed to is not: a yes is given once, and to somebody who is there. */
const kept = (r: Run): Record<string, unknown> => ({ ...r, task: undefined, busy: undefined, known: undefined, tried: [...r.tried].slice(-60), used: [], agreedUntil: 0, yes: r.steps < r.agreedUntil });
function restored(raw: unknown, task: SiteTask, now: number): Run | null {
  const x = raw as (Partial<Run> & { tried?: unknown; yes?: boolean }) | null;
  if (!x || typeof x !== "object" || typeof x.steps !== "number" || !Array.isArray(x.done) || !Array.isArray(x.told) || !Array.isArray(x.answers)) return null;
  const { yes, ...rest } = x;
  return {
    ...(rest as unknown as Run), task, at: now, busy: false, settle: { same: "", looks: 0 }, used: new Set(), agreedUntil: 0,
    tried: new Map(Array.isArray(x.tried) ? (x.tried as Array<[string, number]>) : []),
    ...(yes ? { done: [...x.done, "they had said yes, and it is not known whether it was done: look first, and ask again before changing anything"] } : {}),
  };
}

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
      r = { task: t, at: now, busy: false, steps: 0, paise: 0, done: [], told: [], answers: [], settle: { same: "", looks: 0 }, tried: new Map(), idle: 0, blank: 0, used: new Set(), agreedUntil: 0, unproven: 0, down: 0, line: "Opening the site", over: "", next: "" };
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
    const after = r.task.next?.[0];
    if (after && how !== "stopped" && carry !== undefined) r.next = sealNext(r.task, carry || line, this.now())?.token ?? "";
    r.over = how; r.line = after && !r.next ? `${line} I haven't started on ${after.site}.` : line; delete r.waiting;
    this.save(r);
    await this.d.finished?.(r.task, how, r.line).catch(() => undefined);
    return this.over(r);
  }

  private wait(r: Run, wants: "yes" | "words" | "theirs", question: string, page: ActPage, why: NonNullable<Run["waiting"]>["why"] = "other"): ActReply {
    r.waiting = { wants, question, why, since: this.now(), clear: 0, page: sameness(page), url: page.url.split(/[?#]/)[0]! };
    this.save(r);
    return this.go(r, 1500);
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

  private async look(r: Run, page: ActPage): Promise<ActReply> {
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
      const on = w.why === "secret" ? same !== w.page : w.why === "order" && w.url !== page.url.split(/[?#]/)[0];
      if (on && !page.signIn && !away) { w.clear += 1; if (w.clear < 2) return this.go(r, 1200); if (w.why === "secret") void this.d.signedIn?.(r.task.userId, r.task.site).catch(() => undefined); this.carryOn(r); } else { w.clear = 0; return this.go(r, 1500); }
    }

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
      r.done.push(`${r.before.what}: ${moved ? `the page is now "${one(page.over ?? page.title, 80)}"` : "nothing changed on the page"}`);
      r.idle = moved ? 0 : r.idle + 1;
      delete r.before;
      if (r.idle >= 5) return this.end(r, "stopped", `I tried a few ways and the page didn't move. It's below if you want to finish it: ${one(page.title, 60)}.`);
    }
    if (r.steps >= STEPS_MAX || r.paise >= RUN_PAISE) return this.end(r, "stopped", "This is taking more steps than it should, so I stopped. What I've done so far is on the page.");

    r.known ??= await (this.d.known?.(r.task.userId, r.task.site) ?? Promise.reject(new Error("none"))).catch(() => ({ name: r.task.site, facts: [], places: [] }));
    const got = await (this.d.next ?? nextStep)(r.task.userId, {
      site: r.task.site, name: r.known.name, task: r.task.task, facts: r.known.facts, places: r.known.places, done: r.done, answers: r.answers, page,
      ...(r.task.from ? { from: r.task.from } : {}), ...(r.task.next?.[0] ? { after: `on ${r.task.next[0].site}: ${r.task.next[0].task}` } : {}),
    }).catch(() => null);
    // Stopped or answered while it thought.
    if (r.over) return this.over(r);
    if (!got) {
      r.down += 1;
      return r.down >= 3 ? this.end(r, "stopped", "I couldn't think that through just now. Try again in a minute.") : this.go(r, 2500);
    }
    r.down = 0; r.steps += 1; r.paise += got.paise;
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
      if (shows(page, s.proof ?? "")) return this.end(r, "done", line, one(s.carry, 600));
      r.unproven += 1;
      if (r.unproven < 3) { r.done.push("said it was done, but the proof is not on this page: copy exact words that are on it, or go to where it shows"); return this.go(r, 300); }
      return this.end(r, "done", `${line} I couldn't see the site confirm it, so check it below.`);
    }
    if (s.do === "stuck") return this.end(r, "stopped", one(s.say, 260) || "I couldn't get that done here.");
    if (s.do === "ask") { r.line = "I need one thing from you"; return this.wait(r, "words", about || one(s.say, 220) || "What should I do here?", page); }
    if (s.do === "theirs") {
      r.line = say;
      return this.wait(r, "theirs", about || "This part is yours. Do it on the page below, then tell me to carry on.", page, page.signIn ? "secret" : s.is === "pay" || s.is === "order" ? s.is : "other");
    }
    if (s.do === "wait") { r.line = say; r.done.push("waited"); r.idle += 1; return r.idle >= 6 ? this.end(r, "stopped", "The page never finished loading.") : this.go(r, 2000); }

    const w: Wanted = { do: s.do, ...(s.n ? { n: s.n } : {}), ...(s.text ? { text: s.text.slice(0, 500) } : {}), ...(s.url ? { url: s.url.slice(0, 600) } : {}), ...(s.enter ? { enter: true } : {}), ...(s.is ? { is: s.is } : {}) };
    const thing = page.things.find((x) => x.n === w.n), labelOf = (x: Wanted): string => page.things.find((y) => y.n === x.n)?.label ?? "";
    const said = (x: Wanted): string => x.do === "press" ? `pressed "${labelOf(x)}"` : x.do === "type" ? `typed "${x.text ?? ""}" into ${labelOf(x)}` : x.do === "pick" ? `picked "${x.text ?? ""}" in ${labelOf(x)}`
      : x.do === "open" ? `opened ${x.url ?? ""}` : x.do === "back" ? "went back" : `scrolled ${x.do}`;
    const what = said(w);
    // A yes covers the one change it was about: that press, and the site's own form or "are you sure" after it. Never the same button twice.
    const agreed = r.steps <= r.agreedUntil && !r.used.has(thing?.label ?? "");
    const places = r.known?.places.flatMap((p) => p.match(/https:\/\/\S+/g) ?? []) ?? [];
    const told = [r.task.task, r.task.from ?? "", ...r.answers, ...(r.known?.facts ?? [])].join("\n");
    const rule = judge(w, page, r.task.site, { said: told, agreed, known: places });
    if ("no" in rule) {
      r.done.push(`tried: ${what}. Not done: ${rule.no}`); r.idle += 1;
      return r.idle >= 5 ? this.end(r, "stopped", "I couldn't find a way to do that here. The page is below if you want to finish it.") : this.go(r, 200);
    }
    if ("theirs" in rule) {
      r.line = say;
      const q = rule.theirs === "pay" ? `The next step is paying${about ? `: ${about}` : ""}. That one is yours. Press "${one(thing?.label, 40)}" on the page when you're happy with it.`
        : rule.theirs === "order" ? `It's ready${about ? `: ${about}` : ""}. Check it, then press "${one(thing?.label, 40)}" on the page. That one is yours.`
        : rule.theirs === "secret" ? `Fill in "${one(thing?.label, 40)}" on the page yourself. I never type those. I'll carry on after.`
        : `"${one(thing?.label, 40)}" is yours to press. I never close an account or change a password.`;
      return this.wait(r, "theirs", q, page, rule.theirs);
    }
    if ("ask" in rule) {
      r.line = "Before I do this";
      return this.wait(r, "yes", `${about || r.task.task}\nI'll press "${one(thing?.label, 60)}".`, page);
    }
    // The same step on the same page did nothing twice: a third time is not tried.
    const key = `${same.length}|${flat(page.text).slice(0, 400)}|${w.do}|${thing?.label ?? w.url ?? ""}|${w.n ?? ""}|${w.text ?? ""}`;
    const times = (r.tried.get(key) ?? 0) + 1; r.tried.set(key, times);
    if (times > 2 && w.do !== "down" && w.do !== "up") { r.done.push(`tried: ${what}. Not done: it did nothing here twice already. Find another way`); r.idle += 1; return this.go(r, 200); }

    const more = this.follow(page, s, w, (x, t) => "go" in judge(x, page, r.task.site, { said: told, agreed: r.steps <= r.agreedUntil && !r.used.has(t?.label ?? ""), known: places }));
    for (const x of [w, ...more]) if (r.steps <= r.agreedUntil && x.do === "press" && page.things.find((t) => t.n === x.n)?.role === "button" && "ask" in judge(x, page, r.task.site, { said: "", agreed: false })) r.used.add(labelOf(x));
    r.line = say;
    if (r.told[r.told.length - 1] !== say) r.told.push(say);
    r.before = { same, what: [w, ...more].map(said).join(", then ") };
    const step = (x: Wanted): DoStep => x.do === "press" ? { do: "press", n: x.n!, label: labelOf(x) }
      : x.do === "type" ? { do: "type", n: x.n!, label: labelOf(x), text: x.text!, ...(x.enter ? { enter: true } : {}) }
      : x.do === "pick" ? { do: "pick", n: x.n!, label: labelOf(x), text: x.text! }
      : x.do === "open" ? { do: "open", url: x.url! } : { do: x.do as "down" | "up" | "back" };
    return this.go(r, w.do === "down" || w.do === "up" ? 700 : AFTER_MS + more.length * BETWEEN_MS, doStep(page.snap, [w, ...more].map(step)));
  }

  private carryOn(r: Run): void {
    delete r.waiting; r.idle = 0; r.settle = { same: "", looks: 0 }; r.line = "Carrying on"; this.save(r);
  }

  async answer(userId: string, token: unknown, a: { yes?: boolean; words?: string; go?: boolean; again?: boolean; stop?: boolean }): Promise<{ view: ActView }> {
    const t = this.taskOf(userId, token);
    if (a.again) { this.runs.delete(t.id); await this.d.keep?.drop(t.userId, t.id).catch(() => undefined); return { view: this.view(this.here(t)) }; }
    const r = await this.runOf(t);
    if (r.over) return { view: this.view(r) };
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
