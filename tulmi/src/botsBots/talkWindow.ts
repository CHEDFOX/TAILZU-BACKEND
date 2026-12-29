/**
 * HOW FAR BACK TALK'S CHAT IS SHOWN, FOR EACH PERSON (docs/talk-door.md "Scroll back").
 *
 * Nothing said is ever deleted (chat.ts): a conversation is as long as it is. What one page can carry to a phone is not, so the chat
 * opens on its newest turns and grows backwards as the person scrolls up: each time they near the top, the page asks for EARLIER
 * (POST /v1/botsapp/talk/earlier) and is drawn again with that many more, their place kept (the app's Screen `onStartReached`).
 *
 *   count(user, chat)     how many of the newest turns the page shows now
 *   earlier(user, chat)   STEP more, back to the very first; the new count
 *
 * Kept in memory, a little while: left alone for WINDOW_IDLE_MS, or moved to another chat, it is back to the newest FIRST.
 */
export const WINDOW_FIRST = 40;
export const WINDOW_STEP = 30;
/** The most one page is asked for. Older turns are drawn light (talkDoor.ts), so this many still fits a phone's page. */
export const WINDOW_MOST = 2000;
export const WINDOW_IDLE_MS = 20 * 60_000;
const PEOPLE_MOST = 20_000;

interface Window { chat: string; count: number; at: number }

export class TalkWindows {
  private readonly windows = new Map<string, Window>();
  constructor(private readonly now: () => number = Date.now) {}

  count(user: string, chat: string): number {
    const w = this.windows.get(user);
    if (!w || w.chat !== chat || this.now() - w.at > WINDOW_IDLE_MS) return WINDOW_FIRST;
    return w.count;
  }

  earlier(user: string, chat: string): number {
    const count = Math.min(WINDOW_MOST, this.count(user, chat) + WINDOW_STEP);
    this.windows.delete(user);
    this.windows.set(user, { chat, count, at: this.now() });
    if (this.windows.size > PEOPLE_MOST) this.windows.delete(this.windows.keys().next().value as string);
    return count;
  }
}

let shared: TalkWindows | null = null;
/** The server's one set of windows. */
export const talkWindows = (): TalkWindows => (shared ??= new TalkWindows());
export function setTalkWindowsForTests(w: TalkWindows | null): void { shared = w; }
