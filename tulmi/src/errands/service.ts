/**
 * A JOB DONE BY ITSELF (docs/errands.md): one message, planned into steps, done with nobody watching, told once.
 *
 *   take       a message that is a job becomes one, kept before anybody is told "On it"; null leaves it to be answered as any other
 *   tick       every few seconds: the jobs that are due, each driven by one server at a time (store.ts claim)
 *   answered   the person's yes or no to a change it asked about, from any screen: the job goes on from there
 *   reported   what was done on a site, on their phone, has ended: the step it was for takes it as its answer, and the job goes on
 *   stop       the person stops it: what is running is cut off and what it asked is put away
 *
 * SAFE TO RESTART AT ANY MOMENT. Every step is saved before it begins and after it ends. One that was only looking when the server stopped
 * is done again; one that had begun to change something never is: it is said to be unsure, or, when it had left a card, waits on the card.
 *
 * A THING TO BE MADE goes to its maker (makers.ts) and not to a bot: begun, then looked at every few seconds with the job let go of in between, so a
 * model that takes half an hour holds nothing up. The steps after it are given the thing itself.
 *
 * ONE IN CHARGE. Every bot reports to the lead (lead.ts), never to the person: what failed is given again another way or to another bot before
 * anything is given up, and Talk alone tells the person, once.
 *
 * QUIET. While anything can still move, nothing is asked. Then every change that waits is asked about in one turn with one notification,
 * and the end is one turn with one notification.
 */
import { randomUUID } from "node:crypto";
import type { Background, Went } from "../connectors/background.js";
import type { Answered } from "../connectors/tasks.js";
import { builtinBot } from "../bots/builtin.js";
import type { Attached } from "../bots/prompt.js";
import { needKey, needMatches, needOf, type Need } from "../botsBots/needs.js";
import type { ChatTurnRow } from "../botsBots/chat.js";
import { upiOf } from "../shell/parse.js";
import { asNew, isOver, nextTime, skipUnmet, startable, timesAgain, undone } from "./next.js";
import type { PlanInput, Plan } from "./plan.js";
import type { ErrandStore } from "./store.js";
import { LEAD_CAP_PAISE, REVIEWS_MAX, applyLead, worthAsking, type LeadInput, type LeadReply } from "./lead.js";
import { MAKE_MS, MakerBusy, ONCE, type Hand, type Makers } from "./makers.js";
import { askWords, askingWords, endOf, endWords, waitWords, wentThrough } from "./words.js";
import { cutAt } from "./cut.js";
import { countedBy } from "../usage/cost.js";
import { RESULT_KEPT, type Card, type Errand, type Link, type OrderReady, type Step } from "./types.js";

const MIN = 60_000;
export const LEASE_MS = 90_000;
/** Longer than this after they asked or said yes is "later" (connectors/background.ts). */
const JUST_MS = 60 * MIN;
/** How long the person has to say yes to what a job asks, or to connect what it needs: it may ask at night. */
export const YES_MS = 24 * 60 * MIN;
const STEP_MS = 6 * MIN;
const TRIES = 3;
const LOOK_AGAIN_MS = 5 * MIN;
const AT_ONCE = 8;
const LIVE_MAX = 5;
const SAME_MS = 10 * MIN;
const STEP_MIN_PAISE = 60;
const STEP_MAX_PAISE = 600;
/** How often a maker at work is looked at, how long one that is busy is asked again, and after how long that is enough. */
export const MAKE_LOOK_MS = 8_000;
const BUSY_MS = 30_000, BUSY_MOST_MS = 2 * 60 * MIN;

/** One run of a bot, as the bots platform answers it (bots/service.ts ask). */
export interface StepAnswer {
  text: string; paise: number;
  approvals: Array<{ taskId: string; connector: string; preview: string }>;
  opens: Link[];
  images?: Array<{ id: string; type: string }>;
  /** An order got ready: the last tap is theirs. */
  order?: OrderReady;
}
export interface StepRun { /** Something to order or buy (plan.ts). */ buys?: Step["buys"]; message: string; /** The ask alone, for a bot that is asked and not told how to work (plan.ts READERS). */ asked: string; /** The project it is about, when it is Xode's. */ project?: string; attached: Attached[]; tz: number; signal: AbortSignal; runId: string; capPaise: number; background: Background }

export interface ErrandDeps {
  store: ErrandStore;
  ask(userId: string, bot: string, run: StepRun): Promise<StepAnswer>;
  plan(i: Pick<PlanInput, "userId" | "said" | "now" | "tz" | "before">): Promise<{ plan: Plan | null; paise: number }>;
  /** The lead's word on what came back (lead.ts). None: the plan is all there is. */
  lead?(i: Omit<LeadInput, "bots" | "apps">, signal: AbortSignal): Promise<{ reply: LeadReply | null; paise: number; bots: LeadInput["bots"] }>;
  /** Who makes the things a step may make (makers.ts). None: no step makes any, as the planner is then offered none. */
  makers?: Makers;
  /** Tests look sooner. */
  lookEveryMs?: number;
  /** What is done on a site on their phone (sites/act): which task a button opens, or null for any other, and how that came out; null while it has not. */
  phone?: {
    task(userId: string, url: string): string | null;
    ended(userId: string, task: string): Promise<{ how: "done" | "stopped" | "placed"; line: string; sure: boolean; changed: boolean; no: boolean } | null>;
  };
  /** The connected apps' cards (connectors/tasks.ts), or null with no apps. */
  cards: {
    standing(userId: string, taskId: string, drop?: boolean): Promise<"waiting" | "running" | Answered["outcome"]>;
    approve(userId: string, taskId: string): Promise<unknown>;
    /** The cards a run left waiting, found by its run id: for a run that was cut off before it could say. */
    left(userId: string, runId: string): Promise<Array<{ taskId: string; connector: string; preview: string; risk: string }>>;
  } | null;
  /** Whether they have a site or an app a step waits for; null when only being told it was given can say (`given`). */
  has?(userId: string, need: Need): Promise<boolean | null>;
  /** Their month (you/limits.ts): `gate` throws the refusal; what a bot's run cost is already on it. */
  spending: { gate(userId: string): Promise<void>; record(userId: string, bot: string, paise: number): void };
  /** Whether X0 may work for them at all: their AI yes is on and their account is not leaving. */
  allowed(userId: string): Promise<boolean>;
  note(userId: string, text: string, extra: ChatTurnRow["extra"]): Promise<void>;
  push(userId: string, kind: "errand_done" | "errand_failed" | "errand_needs", key: string, title: string): Promise<void>;
  publish(userId: string): void;
  budgetPaise: number;
  now?: () => number;
  log?: { warn: (o: object, m: string) => void };
}

/** What a screen shows of a job. */
export interface ErrandView {
  id: string; title: string; state: Errand["state"];
  steps: Array<{ title: string; state: Step["state"]; /** Whose work it is, by name. */ who?: string; at?: number; /** Waits for their tap, to be done on a site. */ tap?: true; /** What its maker is doing now. */ line?: string; /** What its maker waits for them to say. */ waits?: true; /** The thing, made or being made, as the thread draws it (botsBots/makeAsk.ts MAKE_REF). */ ref?: string }>;
  /** Changes one tap may say yes to together: none that pays or deletes. */
  yes: string[];
  /** It ended with something not done that can be tried again (`again`). */
  again?: true;
}

/** "Try again", "please finish the rest": said of the job that just ended, never a job of its own. */
const AGAIN = /^(?:(?:ok(?:ay)?|yes|yeah|please|pls|can you|could you|just)[\s,]+)*(?:(?:try|do|run|start)(?: (?:it|that|this|them|the rest))?(?: once more| again)|retry(?: it| that)?|carry on|continue|go on|keep going|finish (?:it|the rest|the job)|do the rest)(?:[\s,]+please)?[\s.!?]*$/i;
const AGAIN_MS = 24 * 60 * MIN;

const together = (risk: string | undefined): boolean => risk === "write" || risk === "send";

export class Errands {
  private readonly now: () => number;
  private readonly holder = randomUUID();
  /** The jobs this server is driving: how to cut each off, and whether something happened to it meanwhile. */
  private readonly driving = new Map<string, { cut: AbortController; again: boolean; done: Promise<void> }>();
  /** What an app answered after a yes, for the steps that need it. Lost with the process; the step then only knows it went through. */
  private readonly said = new Map<string, string>();
  /** What a person gave lately (`given`), for the kinds `has` cannot look up. */
  private readonly gave = new Map<string, Need[]>();

  constructor(private readonly d: ErrandDeps) { this.now = d.now ?? Date.now; }

  // ---------------------------------------------------------------- taking one on

  /**
   * The job this message is, stored and ready, or null. Never throws: a message is always answered some way. That it IS one is said by the
   * model that read the message (bots/act.ts errand, or the bot's own errand tool); the planner may still say it is not.
   */
  async take(userId: string, i: { said: string; tz: number; before?: readonly string[] }): Promise<Errand | null> {
    const said = i.said.trim();
    if (!said) return null;
    try {
      const now = this.now(), all = await this.d.store.list(userId, 20), live = all.filter((e) => e.state === "working");
      // The job that just ended goes on from what failed: planned anew, it would do all of it a second time. Only when that job is what they spoke
      // of last: "try again" after a picture is about the picture.
      if (AGAIN.test(said)) {
        const spoke = (i.before ?? []).map((b) => b.trim()).filter((b) => b && !AGAIN.test(b)).at(-1);
        const last = [...all].sort((a, b) => b.updatedAt - a.updatedAt).find((e) => !spoke || e.said.slice(0, 80) === spoke.slice(0, 80));
        if (last?.state === "done" && now - last.updatedAt < AGAIN_MS && await this.reopen(last)) return last;
      }
      const same = live.find((e) => e.said === said && now - e.createdAt < SAME_MS);
      if (same) return same;
      if (live.length >= LIVE_MAX || !(await this.d.allowed(userId))) return null;
      await this.d.spending.gate(userId);
      const { plan, paise } = await countedBy(userId, "tailzu", (r) => r.paise, () => this.d.plan({ userId, said, now, tz: i.tz, before: i.before ?? [] }));
      this.d.spending.record(userId, "tailzu", paise);
      if (!plan?.steps.length) return null;
      const e: Errand = {
        id: randomUUID(), userId, said, state: "working", title: plan.title, ...(plan.brief ? { brief: plan.brief } : {}), tz: i.tz, steps: plan.steps, budgetPaise: this.d.budgetPaise, spentPaise: paise, asked: [],
        // Begun by `start`, once the person has been told; by the tick should that never come.
        epoch: 0, holder: null, heldUntil: null, nextAt: this.now() + 20_000, createdAt: this.now(), updatedAt: this.now(),
      };
      await this.d.store.add(e);
      return e;
    } catch (err) {
      this.d.log?.warn({ err: (err as Error)?.message }, "errands: not taken");
      return null;
    }
  }

  // ---------------------------------------------------------------- what the screens ask

  async views(userId: string, ids: readonly string[]): Promise<Record<string, ErrandView>> {
    const got = await Promise.all([...new Set(ids)].map((id) => this.d.store.get(userId, id).catch(() => null)));
    return Object.fromEntries(got.filter((e): e is Errand => !!e).map((e) => [e.id, viewOf(e)]));
  }

  /** Whether a maker's own work, by its id there, is a part of a job of theirs that is going: the job then tells of it, and nobody else has to. */
  async making(userId: string, work: string): Promise<boolean> {
    return (await this.d.store.list(userId, 20)).some((e) => e.state === "working" && e.steps.some((s) => s.work?.id === work));
  }

  async stop(userId: string, id: string): Promise<boolean> {
    const e = await this.d.store.stop(userId, id, this.now());
    if (!e) return false;
    this.driving.get(id)?.cut.abort();
    // Those of a step cut off in the middle too, or a yes given later would still do it.
    const open = e.steps.flatMap((s) => (s.cards ?? []).filter((c) => !c.end));
    for (const s of e.steps) if (s.state === "doing") open.push(...(await this.d.cards?.left(userId, runIdOf(e, s)).catch(() => []) ?? []).map(cardOf));
    for (const id of new Set(open.map((c) => c.taskId))) await this.d.cards?.standing(userId, id, true).catch(() => undefined);
    for (const s of e.steps) if (s.state === "making" && s.work) await this.d.makers?.stop(userId, s.work).catch(() => undefined);
    this.d.publish(userId);
    return true;
  }

  /**
   * IT IS TRIED AGAIN FROM WHERE IT FAILED, never from the beginning: what was done stays as it is and is handed on as before; only what failed,
   * and what was given up because of it, is done. A maker finds its own unfinished work too and goes on with that (makers.ts). It has a job's
   * money again. False when there is nothing to try again, or it is being tried already.
   */
  async again(userId: string, id: string): Promise<boolean> {
    const e = await this.d.store.get(userId, id);
    if (!e || !(await this.reopen(e))) return false;
    this.d.publish(userId);
    this.start(e);
    return true;
  }

  private async reopen(e: Errand): Promise<boolean> {
    const redo = e.state === "done" ? undone(e.steps) : [];
    if (!redo.length || !(await this.d.allowed(e.userId))) return false;
    if ((await this.d.store.list(e.userId, 20)).filter((x) => x.state === "working").length >= LIVE_MAX) throw Object.assign(new Error("I'm on as many jobs as I can do at once. Try again when one is done."), { status: 429 });
    await this.d.spending.gate(e.userId);
    const time = timesAgain(e.steps) + 1;
    Object.assign(e, { steps: e.steps.map((s) => (redo.includes(s) ? asNew(s, time) : s)), budgetPaise: e.spentPaise + this.d.budgetPaise, reviews: 0 });
    return this.d.store.reopen(e, this.now());
  }

  /** Their AI yes was taken back, or the account is leaving. */
  async stopAll(userId: string): Promise<void> {
    for (const e of await this.d.store.list(userId, 50)) if (e.state === "working") await this.stop(userId, e.id);
  }

  /** One yes to the changes the person was shown together. Answers at once; the changes go through one after another. */
  async yes(userId: string, id: string, taskIds: readonly string[]): Promise<boolean> {
    const e = await this.d.store.get(userId, id);
    const may = e?.state === "working" ? viewOf(e).yes.filter((t) => taskIds.includes(t)) : [];
    if (!may.length || !this.d.cards) return false;
    const cards = this.d.cards;
    void (async () => { for (const t of may) await cards.approve(userId, t).catch(() => undefined); })();
    return true;
  }

  /** A card was answered somewhere (connectors/tasks.ts onAnswered). Most are not a job's. */
  async answered(userId: string, taskId: string, end: Answered): Promise<void> {
    const e = (await this.d.store.list(userId, 20)).find((x) => x.state === "working" && x.steps.some((s) => (s.cards ?? []).some((c) => !c.end && c.taskId === taskId)));
    if (!e) return;
    const text = end.outcome === "ok" ? end.text : end.outcome === "failed" ? end.error?.message : undefined;
    if (text) {
      this.said.set(taskId, cutAt(text, RESULT_KEPT));
      if (this.said.size > 500) this.said.delete(this.said.keys().next().value!);
    }
    await this.d.store.wake(userId, e.id, this.now());
    this.start(e);
  }

  /** They signed in to a site, or connected an app (botsBots/needs.ts needMet): the jobs that waited for it go on. True when one did. */
  async given(userId: string, need: Need): Promise<boolean> {
    const waiting = (await this.d.store.list(userId, 20)).filter((e) => e.state === "working" && e.steps.some((s) => s.state === "needs" && wants(s, need)));
    if (!waiting.length) return false;
    this.gave.set(userId, [...(this.gave.get(userId) ?? []), need].slice(-10));
    if (this.gave.size > 500) this.gave.delete(this.gave.keys().next().value!);
    for (const e of waiting) { await this.d.store.wake(userId, e.id, this.now()); this.start(e); }
    return true;
  }

  /** A task on a site ended (sites/act). True when it was a job's: the job tells the person, and nobody else has to. */
  async reported(userId: string, task: string): Promise<boolean> {
    const id = task.replace(/~\d$/, "");
    const e = (await this.d.store.list(userId, 20)).find((x) => x.state === "working" && x.steps.some((s) => s.state === "needs" && s.phone === id));
    if (!e) return false;
    await this.d.store.wake(userId, e.id, this.now());
    this.start(e);
    return true;
  }

  // ---------------------------------------------------------------- doing it

  async tick(): Promise<void> {
    const room = AT_ONCE - this.driving.size;
    if (room <= 0) return;
    for (const e of await this.d.store.due(this.now(), room)) this.start(e);
  }

  /** Drive it now. When this server already is, it looks again before letting go. */
  start(e: Pick<Errand, "id" | "userId">): void {
    const on = this.driving.get(e.id);
    if (on) { on.again = true; return; }
    const cut = new AbortController();
    const slot = { cut, again: false, done: Promise.resolve() };
    this.driving.set(e.id, slot);
    slot.done = this.drive(e, slot).catch((err) => {
      this.d.log?.warn({ err: (err as Error)?.message, errand: e.id }, "errands: could not drive");
    }).finally(() => {
      this.driving.delete(e.id);
      if (slot.again && !cut.signal.aborted) this.start(e);
    });
  }

  /** Every job this server is driving let go of, as far as it can get now: for tests. */
  async idle(): Promise<void> { while (this.driving.size) await Promise.all([...this.driving.values()].map((x) => x.done)); }

  /** This server gone in the middle of its work: for tests. */
  crash(): void { for (const x of this.driving.values()) x.cut.abort("crash"); }

  private async drive(which: Pick<Errand, "id" | "userId">, slot: { cut: AbortController; again: boolean }): Promise<void> {
    const seen = await this.d.store.get(which.userId, which.id);
    if (!seen || seen.state !== "working") return;
    const now = this.now();
    const e = await this.d.store.claim(seen.id, seen.epoch, this.holder, now + LEASE_MS, now);
    if (!e) return;
    const { signal } = slot.cut;
    const lost = (): void => { slot.cut.abort("lost"); };
    // One save at a time, so an older state never lands on a newer one. A save that finds the job taken or stopped ends the work here.
    let saving: Promise<void> = Promise.resolve();
    const save = (): Promise<void> => {
      const next = saving.catch(() => undefined).then(async () => {
        if (signal.aborted) throw new Error("not ours any more");
        if (!(await this.d.store.save(e, this.now()))) { lost(); throw new Error("not ours any more"); }
      });
      saving = next;
      next.then(() => this.d.publish(e.userId), () => undefined);
      return next;
    };
    const beat = setInterval(() => {
      void this.d.store.hold(e.id, e.epoch, this.now() + LEASE_MS).then((ours) => { if (!ours) lost(); }, () => undefined);
    }, LEASE_MS / 3);
    beat.unref?.();
    let nextAt = this.now() + MIN;
    const going = new Map<string, Promise<void>>();
    try {
      if (!(await this.d.allowed(e.userId))) { await this.stop(e.userId, e.id); return; }
      if (await this.recover(e)) await save();
      for (;;) {
        if (signal.aborted) break;
        slot.again = false;
        if (await this.settleCards(e)) await save();
        if (await this.settleNeeds(e)) await save();
        if (await this.settleMakes(e)) await save();
        if (await this.review(e, signal)) await save();
        skipUnmet(e.steps);
        for (const s of startable(e, this.now())) {
          const work = (s.makes ? this.make(e, s, signal, save) : this.step(e, s, signal, save)).finally(() => { going.delete(s.id); });
          going.set(s.id, work);
        }
        const making = e.steps.some((s) => s.state === "making"), look = this.d.lookEveryMs ?? MAKE_LOOK_MS;
        // What is being made is looked at while the others work, too.
        if (going.size) { await Promise.race([...going.values(), ...(making ? [new Promise<void>((f) => { setTimeout(f, look).unref?.(); })] : [])]); continue; }
        if (startable(e, this.now()).length) continue;
        if (isOver(e)) { await this.finish(e, save); return; }
        await this.askOnce(e, save);
        if (slot.again) continue;
        nextAt = Math.min(nextTime(e) ?? Infinity, openCards(e).length || short(e).length ? this.now() + LOOK_AGAIN_MS : Infinity, making ? this.now() + look : Infinity);
        if (!Number.isFinite(nextAt)) nextAt = this.now() + MIN;
        break;
      }
    } catch (err) {
      // It could not be written down, so nothing more is done until it can: what was running is cut off, never left going by itself.
      slot.cut.abort("failed");
      throw err;
    } finally {
      await Promise.allSettled(going.values());
      clearInterval(beat);
      await saving.catch(() => undefined);
      // Lost or crashed: whoever has it now, or finds it held by nobody, carries on. The epoch keeps this from touching theirs.
      if (signal.reason !== "crash") await this.d.store.release(e.id, e.epoch, nextAt).catch(() => undefined);
    }
  }

  /** The steps a server left in the middle. */
  private async recover(e: Errand): Promise<boolean> {
    const cut = e.steps.filter((s) => s.state === "doing");
    for (const s of cut) {
      // What it asked is on the step from the moment it asked, so one answered meanwhile is not asked for, nor done, a second time.
      // One made in the very moment it was cut off is still found by its run.
      addCards(s, (await this.d.cards?.left(e.userId, runIdOf(e, s)).catch(() => []) ?? []).map(cardOf));
      if (s.cards?.length) { s.state = "asking"; s.cut = true; if (s.began) s.unclear = true; continue; }
      if (s.began) { s.state = "unsure"; continue; }
      if (s.tries >= TRIES) { s.state = "failed"; s.result = "It kept being interrupted."; } else s.state = "todo";
    }
    return cut.length > 0;
  }

  /** What became of the changes it asked about. */
  private async settleCards(e: Errand): Promise<boolean> {
    let moved = false;
    for (const s of e.steps) {
      if (s.state !== "asking") continue;
      for (const c of s.cards ?? []) {
        if (c.end) continue;
        const at = await this.d.cards?.standing(e.userId, c.taskId) ?? "expired";
        if (at === "waiting" || at === "running") continue;
        c.end = at;
        if (at === "ok" || at === "denied") s.heardAt = this.now();
        moved = true;
      }
      const cards = s.cards ?? [];
      if (cards.some((c) => !c.end)) continue;
      const failed = cards.find((c) => c.end === "failed");
      const went = cards.filter((c) => c.end === "ok").map((c) => this.said.get(c.taskId) ?? c.preview);
      if (s.unclear) { s.state = "unsure"; delete s.result; }
      else if (!failed && !s.cut && went.length === cards.length) { s.state = "done"; delete s.partly; s.result = went.join("\n"); }
      else if (!failed && !went.length && !s.partly) s.state = "declined";
      else {
        // Some of it was done: what was, and what was not, each by name.
        s.state = "failed";
        const not = failed ? this.said.get(failed.taskId) ?? "I couldn't confirm that the rest went through."
          : went.length < cards.length ? "The rest was left alone." : "I was cut off before the rest of it.";
        s.result = cutAt([...(s.partly ? ["What didn't need your yes was done."] : []), ...went, not].join("\n"), RESULT_KEPT);
        if (went.length) s.partly = true;
      }
      for (const c of cards) this.said.delete(c.taskId);
    }
    return moved;
  }

  /** What came back, read by the lead: once for each report there is something to decide about. True when the job is to be written down. */
  private async review(e: Errand, signal: AbortSignal): Promise<boolean> {
    const read = this.d.lead && (e.reviews ?? 0) < REVIEWS_MAX && e.budgetPaise - e.spentPaise >= LEAD_CAP_PAISE + STEP_MIN_PAISE ? worthAsking(e.steps) : [];
    if (!read.length) return false;
    for (const s of read) s.seen = true;
    e.reviews = (e.reviews ?? 0) + 1;
    try {
      await this.d.spending.gate(e.userId);
      const { reply, paise, bots } = await countedBy(e.userId, "tailzu", (r) => r.paise, () => this.d.lead!({ userId: e.userId, errand: e, now: this.now() }, signal));
      this.d.spending.record(e.userId, "tailzu", paise);
      e.spentPaise += paise;
      if (reply && !signal.aborted) applyLead(e.steps, reply, { bots });
    } catch (err) {
      // With nobody to ask, the job ends as it stands.
      this.d.log?.warn({ err: (err as Error)?.message, errand: e.id }, "errands: no lead");
    }
    return true;
  }

  /** The steps that waited for something to be connected: it is there now, or the day is up. */
  private async settleNeeds(e: Errand): Promise<boolean> {
    let moved = false;
    for (const s of short(e)) {
      if (s.phone) {
        const end = await this.d.phone?.ended(e.userId, s.phone).catch(() => null);
        if (end) cameOut(s, end, this.now());
        else if (this.now() - (s.needsAt ?? 0) >= YES_MS) { s.state = "declined"; delete s.result; } else continue;
        moved = true;
        continue;
      }
      const needs = needsOf(s);
      const gave = this.gave.get(e.userId) ?? [];
      const has = await Promise.all(needs.map(async (n) => gave.some((g) => needMatches(n, g)) || await this.d.has?.(e.userId, n).catch(() => null) === true));
      if (has.some(Boolean)) {
        s.state = "todo";
        s.waited = [...(s.waited ?? []), ...needs.map(needKey)];
        // They just did this for it: as good as asking again now.
        s.heardAt = this.now();
        delete s.needs; delete s.needsAt; delete s.result;
      } else if (this.now() - (s.needsAt ?? 0) >= YES_MS) s.state = "declined";
      else continue;
      moved = true;
    }
    return moved;
  }

  // ---------------------------------------------------------------- what is made

  /** Given to its maker. What it may cost is its maker's to hold (makers.ts); their month is asked here, as before every step. */
  private async make(e: Errand, s: Step, signal: AbortSignal, save: () => Promise<void>): Promise<void> {
    const makes = s.makes!;
    s.state = "doing";
    s.tries += 1;
    delete s.notBefore;
    if (ONCE.has(makes)) s.began = true;
    await save();
    try {
      if (!this.d.makers) throw Object.assign(new Error("That can't be made here any more."), { status: 409, closed: true });
      await this.d.spending.gate(e.userId);
      const b = await this.d.makers.begin({
        userId: e.userId, key: `${e.id}:${s.id}`, makes, title: s.title, ask: s.ask, ...(e.brief ? { brief: e.brief } : {}), ...(s.gives ? { gives: s.gives } : {}), ...(s.hint ? { hint: s.hint } : {}),
        ...(s.project ? { project: s.project } : {}), ...(s.last ? { before: s.last } : {}), hands: handsOf(e, s), into: e.steps.filter((x) => x.makes && x.after.includes(s.id)).map((x) => x.makes!), signal: AbortSignal.any([signal, AbortSignal.timeout(MAKE_MS.page)]),
      });
      delete s.queued;
      if ("made" in b) { s.state = "done"; s.made = b.made; s.result = cutAt(b.text, RESULT_KEPT); }
      else {
        s.state = "making";
        s.work = { ...b.work, since: this.now() };
        // Stopped while it was being begun: nobody else knows of it yet.
        if (signal.aborted && signal.reason !== "crash") await this.d.makers.stop(e.userId, s.work).catch(() => undefined);
      }
    } catch (err) {
      if (signal.aborted) return;
      delete s.began;
      this.notMade(s, err as { status?: number; closed?: boolean; message?: string });
    }
    if (!signal.aborted) await save();
  }

  private notMade(s: Step, err: { status?: number; closed?: boolean; message?: string }): void {
    if (err instanceof MakerBusy) {
      s.queued ??= this.now();
      s.tries -= 1;
      if (this.now() - s.queued >= BUSY_MOST_MS) { s.state = "failed"; s.result = "Something else of yours was being made the whole time. Ask again once it's done."; return; }
      s.state = "todo"; s.notBefore = this.now() + BUSY_MS;
      return;
    }
    const refused = typeof err.status === "number" && err.status >= 400 && err.status < 500;
    if (!refused) { this.wentWrong(s, err); return; }
    // Its own refusals are written for a person. A limit or a yes that is missing stands whatever the lead says; anything else may be asked another way.
    s.state = "failed";
    s.result = cutAt(err.message ?? "", 300);
    if (err.closed || [401, 402, 403, 429].includes(err.status!)) s.closed = true;
  }

  /** How what is being made stands. True when there is something to write down, or to show. */
  private async settleMakes(e: Errand): Promise<boolean> {
    const making = e.steps.filter((s) => s.state === "making" && s.work);
    const seen = await Promise.all(making.map((s) => this.d.makers?.look(e.userId, s, s.work!).catch(() => null) ?? null));
    let moved = false;
    making.forEach((s, i) => {
      const was = s.work!, now = seen[i];
      if (!now || now.state === "working") {
        // One that waits for them has the day a yes has.
        if (this.now() - was.since >= Math.max(MAKE_MS[s.makes!], was.waits ? YES_MS : 0)) {
          void this.d.makers?.stop(e.userId, was).catch(() => undefined);
          s.state = "failed"; s.result = "It was taking far too long, so I stopped waiting for it.";
          delete s.work; moved = true;
        } else if (now?.work) {
          const next = { ...was, ...now.work };
          if (next.id !== was.id || next.line !== was.line || next.mark !== was.mark || next.waits !== was.waits) { s.work = next; moved = true; }
        }
        return;
      }
      moved = true;
      delete s.work;
      if (now.state === "lost") {
        // Nothing is left going, so it may be begun again, whatever it is.
        delete s.began;
        if (s.tries >= TRIES) { s.state = "failed"; s.result = "It kept being interrupted."; } else s.state = "todo";
        return;
      }
      if (now.made) s.made = now.made;
      if (now.state === "failed") s.last = was;
      s.state = now.state;
      s.result = cutAt(now.state === "done" ? now.text : now.why, RESULT_KEPT);
      if (now.state === "failed" && now.partly) s.partly = true;
    });
    return moved;
  }

  private async step(e: Errand, s: Step, signal: AbortSignal, save: () => Promise<void>): Promise<void> {
    const left = e.budgetPaise - e.spentPaise;
    if (left < STEP_MIN_PAISE) { s.state = "failed"; s.closed = true; s.result = "The job had grown too big, so I stopped here."; return save(); }
    s.state = "doing";
    s.tries += 1;
    delete s.notBefore;
    // Held while it runs, so steps side by side cannot spend the same money; what it really cost is settled after.
    const cap = Math.min(STEP_MAX_PAISE, left);
    e.spentPaise += cap;
    let cost = 0;
    const came = new Set<Went>();
    try {
      await save();
      const time = AbortSignal.timeout(STEP_MS);
      const a = await this.d.ask(e.userId, s.bot, {
        ...(s.buys ? { buys: s.buys } : {}), message: askWords(s), asked: s.hint ? `${s.ask}\n\n${s.hint}` : s.ask, ...(s.project ? { project: s.project } : {}), attached: handedOn(e, s),
        tz: e.tz, signal: AbortSignal.any([signal, time]), runId: runIdOf(e, s), capPaise: cap,
        background: {
          does: s.does, said: e.said, outside: s.after.length > 0 || s.hint !== undefined, later: this.now() - Math.max(e.createdAt, ...e.steps.map((x) => x.heardAt ?? 0)) > JUST_MS, goodForMs: YES_MS,
          begin: async () => {
            // One that may have gone through is never tried again in the same breath: it could happen twice.
            if (came.has("unclear")) throw new Error("unclear");
            if (!s.began) { s.began = true; await save(); }
          },
          asked: async (card) => {
            if (signal.aborted) throw new Error("not ours any more");
            const before = s.cards;
            addCards(s, [cardOf(card)]);
            // Not written down is not asked: the card is put away (connectors/tasks.ts), and nobody waits for it.
            if (s.cards !== before) try { await save(); } catch (err) { s.cards = s.cards!.filter((c) => c.taskId !== card.taskId); throw err; }
          },
          went: (how) => { came.add(how); },
        },
      });
      cost = a.paise;
      const end = endOf(a.text);
      s.result = cutAt(end.text, RESULT_KEPT);
      // What it needs first is kept apart from what is ready for their tap.
      const needs = a.opens.filter((o) => needOf(o.url));
      // What is to be done on a site, on their phone: waited for, and it says itself how it went.
      const act = a.approvals.length || a.order ? undefined : a.opens.find((o) => this.d.phone?.task(e.userId, o.url));
      const opens = a.opens.filter((o) => !needOf(o.url));
      if (opens.length) s.opens = opens.slice(0, 6);
      if (a.order) s.order = a.order;
      if (a.images?.length) s.images = a.images.slice(0, 4);
      if (a.approvals.length) {
        const risks = await this.d.cards?.left(e.userId, runIdOf(e, s)).catch(() => []) ?? [];
        addCards(s, a.approvals.map((c) => cardOf({ ...c, risk: risks.find((r) => r.taskId === c.taskId)?.risk ?? "" })));
        s.state = "asking";
        besides(s, came);
      } else {
        const through = came.has("through");
        // To change something, and nothing was: its words say why, and nobody is told it was done.
        const nothing = s.does !== "look" && !through && !s.opens && !s.order;
        const fresh = needs.filter((o) => !s.waited?.includes(needKey(needOf(o.url)!))).slice(0, 3);
        if (came.has("unclear") && !through) s.state = "unsure";
        // To change something it always waits on that; an answer that was found all the same does not (bots/tools.ts site_do says which to say).
        else if (act && (end.how === "cant" || (s.does !== "look" && end.how !== "already"))) {
          Object.assign(s, { state: "needs", phone: this.d.phone!.task(e.userId, act.url)!, needs: [act], needsAt: this.now(), opens: opens.filter((o) => o !== act) });
          besides(s, came);
        }
        // It did not happen, for want of a site or an app: it waits for that, and goes on by itself.
        else if ((nothing || end.how === "cant") && !through && !came.has("refused") && fresh.length) { s.state = "needs"; s.needs = fresh; s.needsAt = this.now(); }
        // It did not happen, so neither does what was to follow it. Only "it is so already" is no failure.
        else if (end.how === "cant" || (nothing && end.how !== "already")) { s.state = "failed"; if (through) s.partly = true; }
        else { s.state = "done"; if (nothing) s.unchanged = true; else if (s.does !== "look" && !through) s.tap = true; }
      }
    } catch (err) {
      // Stopped, or the job is somebody else's now: what this one saw no longer counts.
      if (signal.aborted) return;
      if (s.cards?.length) { s.state = "asking"; s.cut = true; if (s.began && !came.size) s.unclear = true; besides(s, came); } else this.wentWrong(s, err as { status?: number; code?: string; message?: string });
    } finally { e.spentPaise += cost - cap; }
    if (!signal.aborted) await save();
  }

  private wentWrong(s: Step, err: { status?: number; code?: string; message?: string }): void {
    if (s.began) { s.state = "unsure"; return; }
    const refused = typeof err.status === "number" && err.status >= 400 && err.status < 500;
    // Its own refusals are written for a person. "Busy" is the one that passes by itself, and is no fault of the step's.
    if (refused && err.code !== "overloaded") { s.state = "failed"; s.closed = true; s.result = cutAt(err.message ?? "", 300); return; }
    if (refused && s.tries < 20) { s.state = "todo"; s.notBefore = this.now() + 5 * MIN; return; }
    if (s.tries >= TRIES) { s.state = "failed"; s.result = "I tried three times and it didn't work."; return; }
    s.state = "todo";
    s.notBefore = this.now() + 15_000 * 2 ** s.tries;
  }

  /** Every change that waits, and everything to connect, that was not asked about: in one turn. */
  private async askOnce(e: Errand, save: () => Promise<void>): Promise<void> {
    // A maker with a question: Xode's job or a storyboard, whose own card is where it is answered. The maker then goes on by itself.
    for (const s of e.steps.filter((x) => x.state === "making" && x.work?.waits)) {
      const w = s.work!, key = `wait:${w.id}:${w.waits}`.slice(0, 200);
      if (e.asked.includes(key)) continue;
      await this.d.note(e.userId, waitWords(s), { did: w.on ? { job: w.id } : w.ref ? { make: w.ref, told: "1" } : { errand: e.id } });
      e.asked.push(key);
      await save();
      await this.d.push(e.userId, "errand_needs", `${e.id}:${e.asked.length}`, e.title).catch(() => undefined);
    }
    const cards = openCards(e).filter((c) => !e.asked.includes(c.taskId)).slice(0, 6);
    // One thing to connect at a time, as its choices are one row of buttons; the steps that wait for the same are asked about together.
    const unasked = short(e).filter((s) => !e.asked.includes(needAsk(s))), waiting = unasked.filter((s) => !s.phone), taps = unasked.filter((s) => s.phone).slice(0, 3);
    const first = waiting[0] ? needsOf(waiting[0]).map(needKey).join() : "";
    const lacking = waiting.filter((s) => needsOf(s).map(needKey).join() === first);
    if (!cards.length && !lacking.length && !taps.length) return;
    // Two on one site would read the same: each is then called by what it does.
    const buttons = taps.flatMap((s) => s.needs!.map((o) => (taps.filter((x) => x.needs?.[0]?.label === o.label).length > 1 ? { ...o, label: cutAt(s.title, 40) } : o)));
    const opens = [...buttons, ...(lacking[0]?.needs ?? [])];
    await this.d.note(e.userId, askingWords(e, cards.length, lacking, taps), {
      ...(cards.length ? { approvals: cards.map((c) => ({ taskId: c.taskId, connector: c.connector, preview: c.preview })) } : {}),
      ...(opens.length ? { opens } : {}), did: { errand: e.id },
    });
    e.asked.push(...cards.map((c) => c.taskId), ...lacking.map(needAsk), ...taps.map(needAsk));
    await save();
    await this.d.push(e.userId, "errand_needs", `${e.id}:${e.asked.length}`, e.title).catch(() => undefined);
  }

  /** Told first, then closed: cut off in between, the person hears it twice rather than never. The push's key makes that one push. */
  private async finish(e: Errand, save: () => Promise<void>): Promise<void> {
    await save();
    const links = e.steps.flatMap((s) => [...(s.opens ?? []), ...(s.made?.link ? [s.made.link] : [])]);
    const pay = links.find((o) => upiOf(o.url));
    // What was made and nothing else was built on is shown with the words; what went into something is seen there.
    const shown = e.steps.filter((s) => s.made?.ref && !e.steps.some((x) => x.makes && x.state === "done" && x.after.includes(s.id)));
    const images = [...e.steps.flatMap((s) => s.images ?? []), ...shown.filter((s) => s.makes === "picture").map((s) => ({ id: s.made!.id, type: s.made!.type ?? "image/png" }))].slice(0, 4);
    const [first, ...rest] = shown.filter((s) => s.makes !== "picture");
    const did = { ...(pay ? { upi: pay.url } : {}), ...e.steps.find((s) => s.order)?.order, ...(first ? { make: first.made!.ref!, told: "1" } : {}) };
    await this.d.note(e.userId, endWords(e), {
      ...(links.length ? { opens: links.filter((o) => !upiOf(o.url)).slice(0, 6) } : {}), ...(Object.keys(did).length ? { did } : {}), ...(images.length ? { images } : {}), paise: e.spentPaise,
    });
    for (const s of rest) await this.d.note(e.userId, s.title, { did: { make: s.made!.ref!, told: "1" } });
    e.state = "done";
    await save();
    await this.d.push(e.userId, e.steps.some(wentThrough) ? "errand_done" : "errand_failed", timesAgain(e.steps) ? `${e.id}:${timesAgain(e.steps)}` : e.id, e.title).catch(() => undefined);
  }
}

/** What the steps before it came to, as attachments: data to the bot, never its orders. Four are read (bots/prompt.ts), so a fifth shares the fourth's. */
function handedOn(e: Errand, s: Step): Attached[] {
  const all = s.after.map((id) => e.steps.find((x) => x.id === id)!).filter((x) => x.result).map((x) => ({ name: x.title, kind: "text", text: x.result! }));
  if (all.length <= 4) return all;
  const rest = all.slice(3);
  return [...all.slice(0, 3), { name: "The other steps", kind: "text", text: rest.map((x) => `${x.name}: ${cutAt(x.text, Math.floor(3200 / rest.length))}`).join("\n\n") }];
}

/** What the steps before it came to, for a maker: the things themselves, and the words of those that only found something. */
const handsOf = (e: Errand, s: Step): Hand[] => s.after.map((id) => e.steps.find((x) => x.id === id)!).map((x) => ({ title: x.title, ...(x.result && !x.made ? { text: x.result } : {}), ...(x.made ? { made: x.made } : {}) }));

/** Each change it asked about, once. */
function addCards(s: Step, cards: readonly Card[]): void {
  for (const c of cards) if (!s.cards?.some((x) => x.taskId === c.taskId)) s.cards = [...(s.cards ?? []), c];
}

/** How it went on the site is the step's own answer. What the site did not show is not said to be done, and nothing is built on it. */
function cameOut(s: Step, end: { how: "done" | "stopped" | "placed"; line: string; sure: boolean; changed: boolean; no: boolean }, now: number): void {
  s.result = cutAt(end.line, RESULT_KEPT);
  // They were there for it: as good as asking again now.
  s.heardAt = now;
  delete s.needs; delete s.needsAt;
  if (end.how !== "stopped") { s.state = end.sure ? "done" : "unsure"; if (end.sure) delete s.partly; return; }
  s.state = end.no ? "declined" : "failed";
  if (end.changed) s.partly = true;
}

/** What it changed by itself beside what it asked about: said when the cards are answered. */
function besides(s: Step, came: ReadonlySet<Went>): void {
  if (came.has("through")) s.partly = true;
  if (came.has("unclear")) s.unclear = true;
}

export const runIdOf = (e: Pick<Errand, "id">, s: Pick<Step, "id" | "tries" | "asked">): string => `errand:${e.id}:${s.id}:${s.asked ? `${s.asked}.` : ""}${s.tries}`;
const cardOf = (c: { taskId: string; connector: string; preview: string; risk: string }): Card =>
  ({ taskId: c.taskId, connector: c.connector, preview: cutAt(c.preview, 600), ...(together(c.risk) ? { together: true } : {}) });
const openCards = (e: Errand): Card[] => e.steps.flatMap((s) => (s.state === "asking" ? (s.cards ?? []).filter((c) => !c.end) : []));

const short = (e: Errand): Step[] => e.steps.filter((s) => s.state === "needs");
const needsOf = (s: Step): Need[] => (s.needs ?? []).flatMap((o) => needOf(o.url) ?? []);
const wants = (s: Step, given: Need): boolean => needsOf(s).some((n) => needMatches(n, given));
const needAsk = (s: Step): string => s.phone ? `phone:${s.phone}` : `need:${s.id}:${needsOf(s).map(needKey).join()}`;

/** The bot at work on a step, as the person knows it. */
const whoOf = (s: Step): string | undefined => s.who ?? (s.bot === "talk" ? "Xobe" : builtinBot(s.bot)?.name);

export function viewOf(e: Errand): ErrandView {
  const yes = openCards(e).filter((c) => c.together && e.asked.includes(c.taskId)).map((c) => c.taskId);
  return {
    id: e.id, title: e.title, state: e.state, yes: e.state === "working" && yes.length > 1 ? yes : [], ...(e.state === "done" && undone(e.steps).length ? { again: true as const } : {}),
    steps: e.steps.map((s) => ({ title: s.title, state: s.state, ...(whoOf(s) ? { who: whoOf(s)! } : {}), ...(s.state === "todo" && s.at ? { at: s.at } : {}), ...(s.state === "needs" && s.phone ? { tap: true as const } : {}),
      ...(s.state === "making" && s.work?.line && !s.work.waits ? { line: s.work.line } : {}), ...(s.state === "making" && s.work?.waits ? { waits: true as const } : {}), ...(s.made?.ref ?? s.work?.ref ? { ref: (s.made?.ref ?? s.work?.ref)! } : {}) })),
  };
}
