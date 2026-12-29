/**
 * A PERSON'S SESSION IN THE APP, AS THE SERVER SEES IT: the phone sends no launch of its own, so a session is a run of screens
 * with no gap longer than SESSION_GAP_MS between them (the usual measure). Every screen asked for is seen here (appScreens.ts);
 * `once(user, what)` is true the first time in a session only. The Wall's make-your-bot card comes up by itself that once
 * (screens/bots/wall.ts), and after that only when they ask for it.
 *
 * In memory: a restart is a new session for everyone, which only means a card may come up once more.
 */
export const SESSION_GAP_MS = 30 * 60_000;
const PEOPLE_MOST = 50_000;

export class AppSessions {
  private readonly seen = new Map<string, { at: number; n: number }>();
  private readonly done = new Map<string, number>();
  constructor(private readonly now: () => number = Date.now) {}

  /** A screen was asked for: the session it belongs to (a new one after a long enough gap). */
  touch(user: string): number {
    const at = this.now();
    const s = this.seen.get(user);
    const n = !s ? 1 : at - s.at > SESSION_GAP_MS ? s.n + 1 : s.n;
    this.seen.delete(user);
    this.seen.set(user, { at, n });
    if (this.seen.size > PEOPLE_MOST) this.seen.delete(this.seen.keys().next().value as string);
    return n;
  }

  /** True the first time `what` is asked about in this person's current session, false after that until the next session. */
  once(user: string, what: string): boolean {
    const n = this.seen.get(user)?.n ?? this.touch(user);
    const key = `${user}\u0000${what}`;
    if (this.done.get(key) === n) return false;
    this.done.set(key, n);
    if (this.done.size > PEOPLE_MOST * 4) this.done.delete(this.done.keys().next().value as string);
    return true;
  }
}

let shared: AppSessions | null = null;
export const appSessions = (): AppSessions => (shared ??= new AppSessions());
export function setAppSessionsForTests(s: AppSessions | null): void { shared = s; }
