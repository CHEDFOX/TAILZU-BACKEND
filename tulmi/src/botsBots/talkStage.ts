/**
 * WHAT IS OPEN INSIDE XOBE'S CHAT, FOR EACH PERSON (docs/talk-door.md section 3d).
 *
 * A card in the thread used to open a page: a lesson, an order, a calendar to link. Now it opens where it is, under the answer it came
 * with, and what is pressed in it goes on there. One thing is open at a time; opening another closes the first.
 *
 *   at(user)                     what is open: the turn it is under, the screen drawn there, and how it got there
 *   open(user, turn, place)      a screen under a turn. Under the same turn it is the next step (back goes to the one before)
 *   back(user)                   the step before; past the first, closed
 *   again(user)                  the same step, read afresh
 *   close(user)
 *   keep(user, n, made)          a step that must not be read again while the person is in the middle of it (a lesson)
 *
 * `n` names one opening of one step: the apps start that step's own state when it changes (experience/bots/inChat.ts). Kept in memory, for
 * half a day left alone: a restart closes what was open, and the card that opened it is still there.
 */
export interface StagePlace { screen: string; params: Record<string, unknown> }
export interface Stage extends StagePlace {
  turn: string;
  /** This opening of this step. */
  n: number;
  /** The steps before it, oldest first. */
  before: StagePlace[];
  at: number;
  /** The first turn the thread showed as it opened (firstTurn). */
  first?: string;
  /** What was drawn for it, where it must stay as it was (keep). */
  made?: unknown;
}

export const STAGE_IDLE_MS = 12 * 3_600_000;
/** The steps "back" can go through. */
const BEFORE_MOST = 8;
const PEOPLE_MOST = 20_000;

export class TalkStages {
  private readonly stages = new Map<string, Stage>();
  private n = 0;
  constructor(private readonly now: () => number = Date.now) { this.n = now() % 1_000_000_000; }

  at(user: string): Stage | null {
    const s = this.stages.get(user);
    if (!s) return null;
    if (this.now() - s.at > STAGE_IDLE_MS) { this.stages.delete(user); return null; }
    return s;
  }

  open(user: string, turn: string, place: StagePlace, o: { /** In this step's place, not after it. */ instead?: boolean } = {}): Stage {
    const was = this.at(user), same = was && was.turn === turn ? was : null;
    const before = same ? (o.instead ? same.before : [...same.before, { screen: same.screen, params: same.params }].slice(-BEFORE_MOST)) : [];
    return this.put(user, { turn, screen: place.screen, params: place.params, before });
  }

  back(user: string): Stage | null {
    const was = this.at(user), to = was?.before.at(-1);
    if (!was || !to) { this.close(user); return null; }
    return this.put(user, { turn: was.turn, ...to, before: was.before.slice(0, -1) });
  }

  again(user: string): Stage | null {
    const was = this.at(user);
    return was ? this.put(user, { turn: was.turn, screen: was.screen, params: was.params, before: was.before }) : null;
  }

  close(user: string): void { this.stages.delete(user); }

  keep(user: string, n: number, made: unknown): void {
    const s = this.at(user);
    if (s?.n === n) s.made = made;
  }

  /**
   * THE THREAD STARTS WHERE IT DID while something is open in it. It shows the newest so many turns, so each message let go of the oldest and
   * moved every other up one; a phone keeps a part of a page by its place, and a site X0 was working on in the thread was opened afresh.
   * `turns`: what was read, oldest first, more than `show`. -> how many of them to show.
   */
  firstTurn(user: string, turns: ReadonlyArray<{ id: string }>, show: number): number {
    const s = this.at(user), least = Math.min(show, turns.length);
    if (!s) return least;
    const i = s.first ? turns.findIndex((t) => t.id === s.first) : -1;
    const n = i < 0 ? least : Math.max(least, turns.length - i);
    s.first = turns[turns.length - n]?.id ?? "";
    return n;
  }

  private put(user: string, s: Omit<Stage, "n" | "at">): Stage {
    const was = this.stages.get(user);
    const next: Stage = { ...s, ...(was?.turn === s.turn && was.first ? { first: was.first } : {}), n: (this.n += 1), at: this.now() };
    this.stages.delete(user);
    this.stages.set(user, next);
    if (this.stages.size > PEOPLE_MOST) this.stages.delete(this.stages.keys().next().value as string);
    return next;
  }
}

let shared: TalkStages | null = null;
/** The server's one. */
export const talkStages = (): TalkStages => (shared ??= new TalkStages());
export function setTalkStagesForTests(s: TalkStages | null): void { shared = s; }
