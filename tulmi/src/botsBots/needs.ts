/**
 * WHAT A BOT NEEDS FIRST, AND PICKING UP ONCE IT IS THERE (docs/talk-door.md 6g).
 *
 * An ask in Talk can need something the person has not given yet: GitHub for a change to their code, their birth details for
 * Chamen, someone else's for a reading about them, a business and address for mail, an app connected for a bot that reads it.
 * The bot that finds the gap says so in its words and leaves ONE button under them: a link in its answer's `opens` whose url is
 * a need (`x0-need:<kind>[:<ref>]`). Everything already carries `opens` (the envelope, the door, Talk's kept turn), so nothing
 * new rides beside the answer; Talk reads the need off it and marks the turn (`did.need`), and the screens draw the button as
 * the screen that gives it (screens/bots/parts.ts needAction).
 *
 * When the thing is given (the route that saves it calls `needMet`), Talk picks the ask up by itself: the words that asked are
 * asked again of the bot that answered, and its answer goes into Talk's thread (botsBots/talkResume.ts). Nothing is said twice.
 */

/** What can be missing. Adding one: a kind here, its screen (parts.ts needAction), and `needMet` where it is saved. */
export const NEED_KINDS = ["github", "birth", "birth_person", "mail_setup", "app", "site"] as const;
export type NeedKind = (typeof NEED_KINDS)[number];

export interface Need {
  kind: NeedKind;
  /** Which one, where it matters: the connector's id for `app`, the person's ref ("p:<id>") for `birth_person`, the host for `site`. */
  ref?: string;
}

export const NEED_SCHEME = "x0-need:";
/** A page made in an answer, as a link in its `opens`: "x0-page:<artifact id>". Its button opens the page's own screen; it is no need. */
export const PAGE_SCHEME = "x0-page:";
const REF = /^[A-Za-z0-9:_.-]{1,80}$/;

/** A need as a link in a bot's answer (`opens`). */
export function needUrl(n: Need): string {
  return `${NEED_SCHEME}${n.kind}${n.ref && REF.test(n.ref) ? `:${n.ref}` : ""}`;
}

/** The need a link is, or null. Read as data: a kind not on the list, or a ref of anything else, is no need. */
export function needOf(url: unknown): Need | null {
  if (typeof url !== "string" || !url.startsWith(NEED_SCHEME)) return null;
  const rest = url.slice(NEED_SCHEME.length);
  const cut = rest.indexOf(":");
  const kind = (cut < 0 ? rest : rest.slice(0, cut)) as NeedKind;
  if (!(NEED_KINDS as readonly string[]).includes(kind)) return null;
  const ref = cut < 0 ? "" : rest.slice(cut + 1);
  if (ref && !REF.test(ref)) return null;
  return ref ? { kind, ref } : { kind };
}

/** The first need among an answer's links. */
export function needIn(opens: ReadonlyArray<{ url?: unknown }> | undefined): Need | null {
  for (const o of opens ?? []) { const n = needOf(o?.url); if (n) return n; }
  return null;
}

/** A need kept on a turn ("kind" or "kind:ref"), as `did.need`; and read back. */
export const needKey = (n: Need): string => `${n.kind}${n.ref ? `:${n.ref}` : ""}`;
export const needFromKey = (key: unknown): Need | null => (typeof key === "string" ? needOf(`${NEED_SCHEME}${key}`) : null);

/** The button under the words: what it is labelled, and the link. */
export function needButton(n: Need, label: string): { label: string; url: string } {
  return { label: label.slice(0, 40), url: needUrl(n) };
}

/** Does a turn's need answer to the thing just given? The same kind, and the same one where both name one. */
export function needMatches(kept: Need, given: Need): boolean {
  return kept.kind === given.kind && (!kept.ref || !given.ref || kept.ref === given.ref);
}

// ------------------------------------------------------------------ given: the routes that save a thing say so here

type Listener = (userId: string, given: Need) => void;
let listener: Listener | null = null;

/** Set once at boot (server.ts): Talk's pick-up. */
export function onNeedMet(fn: Listener | null): void { listener = fn; }

/**
 * The thing was given (saved by the person, on its own screen or by its own callback). Never throws and never waits: the pick-up
 * runs behind the reply, and a route that saves never fails because of it.
 */
export function needMet(userId: string, given: Need): void {
  try { listener?.(userId, given); } catch { /* the save stands; the ask can be said again */ }
}
