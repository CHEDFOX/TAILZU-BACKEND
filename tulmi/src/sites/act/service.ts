/**
 * X0 DOING A THING ON A SITE, WITH THE PERSON WATCHING (docs/site-act.md).
 *
 *   step(userId, token, page)      the phone has looked at the page: what to do on it now, and what the screen says
 *   answer(userId, token, a)       a yes, a no, words they typed, "carry on", or "again"
 *
 * THE LOOP. The phone looks (page.ts LOOK) and sends what it saw. The server waits until the page has settled, asks a model for the ONE
 * next step (decide.ts), holds that step to the rules (guard.ts), and answers with the script that does it. The phone runs it and looks
 * again. So a button called something else, a drawer that opened, or a thing out of stock is seen and dealt with, and a step that did
 * nothing is known to have done nothing.
 *
 * WHEN IT STOPS. Done, with words copied off the page that show it (checked here: a claim the page does not back is looked at again, and
 * then said as unsure). A yes needed: it waits. Theirs to do (a payment, the order itself, a password, a code): it stays on the page and
 * watches, goes on by itself after a sign-in, and says so when the site says the order was placed. Going nowhere: it says what it tried.
 *
 * A run lives in this process's memory, by the task's own id. A restart forgets how far it got and starts again from the page as it
 * is, which the next look shows; a yes given before it is asked for again.
 */
import { doStep, pageOf, sameness, type ActPage, type DoStep } from "./page.js";
import { judge, type Wanted } from "./guard.js";
import { nextStep, type NextStep, type StepAsk } from "./decide.js";
import { onSite, openTask, type SiteTask } from "./token.js";
import { SiteError } from "../service.js";

/** The most steps one run takes, and the most it may cost, in paise. */
export const STEPS_MAX = 45, RUN_PAISE = 1500;
/** Looks at a page that is still changing before it is read as it stands. */
const SETTLE_LOOKS = 4;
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
}

export interface ActReply {
  view: ActView;
  /** Milliseconds before the phone looks again (after `run`). */
  wait: number;
  run?: string;
  over?: boolean;
  /** The site said the order went through. */
  complete?: boolean;
}

export interface ActKnown { name: string; facts: string[]; places: string[] }
export interface ActDeps {
  next?: (userId: string, q: StepAsk) => Promise<{ step: NextStep; paise: number } | null>;
  /** What X0 knows of them on this site, and the site's own pages. */
  known?: (userId: string, site: string) => Promise<ActKnown>;
  /** Told once, when it is over: the chat it was asked in hears it. */
  finished?: (t: SiteTask, how: Exclude<ActView["over"], "">, line: string) => Promise<void>;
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
  private readonly now: () => number;

  constructor(private readonly d: ActDeps = {}) { this.now = d.now ?? Date.now; }

  /** Where the phone starts. */
  static startOf(t: SiteTask, home: string): string { return t.url && onSite(t.url, t.site) ? t.url : home; }

  private taskOf(userId: string, token: unknown): SiteTask {
    const t = openTask(token, userId, this.now());
    if (!t) throw new SiteError("not_found", "This has run out. Ask again and I'll get it ready afresh.", 404);
    return t;
  }

  private runOf(t: SiteTask): Run {
    const now = this.now();
    let r = this.runs.get(t.id);
    if (!r) {
      for (const [id, x] of this.runs) if (now - x.at > RUN_KEEP_MS || this.runs.size >= RUNS_MAX) this.runs.delete(id);
      r = { task: t, at: now, busy: false, steps: 0, paise: 0, done: [], told: [], answers: [], settle: { same: "", looks: 0 }, tried: new Map(), idle: 0, blank: 0, used: new Set(), agreedUntil: 0, unproven: 0, down: 0, line: "Opening the site", over: "" };
      this.runs.set(t.id, r);
    }
    r.at = now;
    return r;
  }

  private view(r: Run): ActView {
    return { line: r.line, did: r.told.slice(-5).map((x) => `✓ ${x}`).join("\n"), wants: r.over ? "" : r.waiting?.wants ?? "", question: r.over ? "" : r.waiting?.question ?? "", over: r.over };
  }
  private go(r: Run, wait: number, run?: string): ActReply { return { view: this.view(r), wait, ...(run ? { run } : {}) }; }

  private async end(r: Run, how: Exclude<ActView["over"], "">, line: string): Promise<ActReply> {
    r.over = how; r.line = line; delete r.waiting;
    await this.d.finished?.(r.task, how, line).catch(() => undefined);
    return { view: this.view(r), wait: 0, over: true, ...(how === "placed" ? { complete: true } : {}) };
  }

  private wait(r: Run, wants: "yes" | "words" | "theirs", question: string, page: ActPage, why: NonNullable<Run["waiting"]>["why"] = "other"): ActReply {
    r.waiting = { wants, question, why, since: this.now(), clear: 0, page: sameness(page), url: page.url.split(/[?#]/)[0]! };
    return this.go(r, 1500);
  }

  async step(userId: string, token: unknown, raw: unknown): Promise<ActReply> {
    const t = this.taskOf(userId, token);
    const r = this.runOf(t);
    if (r.over) return { view: this.view(r), wait: 0, over: true, ...(r.over === "placed" ? { complete: true } : {}) };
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
      if ((w.why === "pay" || w.why === "order") && !page.signIn && PLACED.test(page.text)) return this.end(r, "placed", "Your order went through. The site says so.");
      if (this.now() - w.since > THEIRS_MS) return this.end(r, "stopped", w.why === "pay" || w.why === "order" ? "It's ready, up to the last step. That one is yours." : "I stopped there. Ask again whenever you like.");
      // A sign-in or a code: on again by itself once the page has let them through, on two looks running. The same after an order
      // button of theirs that only led on: many a cart's "Place order" is the way to the address and the payment.
      const on = w.why === "secret" ? same !== w.page : w.why === "order" && w.url !== page.url.split(/[?#]/)[0];
      if (on && !page.signIn && !away) { w.clear += 1; if (w.clear < 2) return this.go(r, 1200); this.carryOn(r); } else { w.clear = 0; return this.go(r, 1500); }
    }

    if (page.signIn || away) {
      r.line = "Waiting for you to sign in";
      return this.wait(r, "theirs", `${r.known?.name ?? r.task.site} wants you to sign in. Do it on the page below and I'll carry on.`, page, "secret");
    }

    // LET IT SETTLE: a page draws itself for a while after a press. Read once two looks running say the same, or after a few.
    if (page.loading || flat(page.text).length < 30 || r.settle.same !== same) {
      if (r.settle.looks < SETTLE_LOOKS) { r.settle = { same, looks: r.settle.looks + 1 }; return this.go(r, 700); }
    }
    r.settle = { same: "", looks: 0 };

    // WHAT THE LAST STEP DID, told to the model: a press that changed nothing is known to have changed nothing.
    if (r.before) {
      const moved = r.before.same !== same;
      r.done.push(`${r.before.what}: ${moved ? `the page is now "${one(page.over ?? page.title, 80)}"` : "nothing changed on the page"}`);
      r.idle = moved ? 0 : r.idle + 1;
      delete r.before;
      if (r.idle >= 5) return this.end(r, "stopped", `I tried a few ways and the page didn't move. It's below if you want to finish it: ${one(page.title, 60)}.`);
    }
    if (r.steps >= STEPS_MAX || r.paise >= RUN_PAISE) return this.end(r, "stopped", "This is taking more steps than it should, so I stopped. What I've done so far is on the page.");

    r.known ??= await (this.d.known?.(r.task.userId, r.task.site) ?? Promise.reject(new Error("none"))).catch(() => ({ name: r.task.site, facts: [], places: [] }));
    const got = await (this.d.next ?? nextStep)(r.task.userId, {
      site: r.task.site, name: r.known.name, task: r.task.task, facts: r.known.facts, places: r.known.places, done: r.done, answers: r.answers, page,
    }).catch(() => null);
    // Stopped or answered while it thought.
    if (r.over) return { view: this.view(r), wait: 0, over: true };
    if (!got) {
      r.down += 1;
      return r.down >= 3 ? this.end(r, "stopped", "I couldn't think that through just now. Try again in a minute.") : this.go(r, 2500);
    }
    r.down = 0; r.steps += 1; r.paise += got.paise;
    return this.take(r, page, same, got.step);
  }

  /** One step the model chose, held to the rules. */
  private async take(r: Run, page: ActPage, same: string, s: NextStep): Promise<ActReply> {
    const say = one(s.say, 90) || "Looking at the page";
    const about = one(s.about, 220);
    if (s.do === "done") {
      const line = one(s.say, 260) || "Done.";
      if (shows(page, s.proof ?? "")) return this.end(r, "done", line);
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
    const thing = page.things.find((x) => x.n === w.n);
    const what = w.do === "press" ? `pressed "${thing?.label ?? ""}"` : w.do === "type" ? `typed "${w.text ?? ""}" into ${thing?.label ?? ""}` : w.do === "pick" ? `picked "${w.text ?? ""}" in ${thing?.label ?? ""}`
      : w.do === "open" ? `opened ${w.url ?? ""}` : w.do === "back" ? "went back" : `scrolled ${w.do}`;
    // A yes covers the one change it was about: that press, and the site's own form or "are you sure" after it. Never the same button twice.
    const agreed = r.steps <= r.agreedUntil && !r.used.has(thing?.label ?? "");
    const places = r.known?.places.flatMap((p) => p.match(/https:\/\/\S+/g) ?? []) ?? [];
    const rule = judge(w, page, r.task.site, { said: [r.task.task, ...r.answers, ...(r.known?.facts ?? [])].join("\n"), agreed, known: places });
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

    if (agreed && w.do === "press" && thing && thing.role === "button" && "ask" in judge(w, page, r.task.site, { said: "", agreed: false })) r.used.add(thing.label);
    r.line = say;
    if (r.told[r.told.length - 1] !== say) r.told.push(say);
    r.before = { same, what };
    const step: DoStep = w.do === "press" ? { do: "press", n: w.n!, label: thing!.label }
      : w.do === "type" ? { do: "type", n: w.n!, label: thing!.label, text: w.text!, ...(w.enter ? { enter: true } : {}) }
      : w.do === "pick" ? { do: "pick", n: w.n!, label: thing!.label, text: w.text! }
      : w.do === "open" ? { do: "open", url: w.url! } : { do: w.do as "down" | "up" | "back" };
    return this.go(r, w.do === "down" || w.do === "up" ? 700 : 1300, doStep(page.snap, step));
  }

  private carryOn(r: Run): void {
    delete r.waiting; r.idle = 0; r.settle = { same: "", looks: 0 }; r.line = "Carrying on";
  }

  async answer(userId: string, token: unknown, a: { yes?: boolean; words?: string; go?: boolean; again?: boolean; stop?: boolean }): Promise<{ view: ActView }> {
    const t = this.taskOf(userId, token);
    if (a.again) { this.runs.delete(t.id); return { view: this.view(this.runOf(t)) }; }
    const r = this.runOf(t);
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
