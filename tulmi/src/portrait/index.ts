/**
 * THE PERSON'S PORTRAIT (docs/portrait.md): what they do, where their energy goes, what they use, what they talk about, how they decide and
 * what they want. One door for everything outside this folder.
 *
 *   portraits()              the service, or null while PERSON_PORTRAIT is off
 *   usePortraitSources(s)    what only the server's own wiring can read (Activities' work, the bots' names), handed in as it is made
 *   forgetPortrait(userId)   what they told their bots was cleared, or their data deleted: whether or not the switch is on here
 */
import { theirTz } from "../clock/clock.js";
import { TOPIC } from "../live/topics.js";
import { livePublish } from "../live/writes.js";
import { aiAllowedFor, asPerson } from "../privacy/aiGate.js";
import { usageRefusal } from "../usage/metering.js";
import { isLeaving } from "../you/deletion.js";
import { readPortrait } from "./read.js";
import { Portraits, type PortraitDeps } from "./service.js";
import { serverSources, type Sources } from "./sources.js";
import { portraitOn } from "./switch.js";

export { isPart, LINE_ID, PortraitError, type Portraits, type PortraitView } from "./service.js";

let one: Portraits | null = null;
let sources: Sources | null = null;
let log: PortraitDeps["log"];

function service(): Portraits {
  sources ??= serverSources();
  return (one ??= new Portraits({
    sources, tz: theirTz, changed: (userId) => livePublish(userId, [TOPIC.you]), here: async (userId) => !(await isLeaving(userId)),
    mayRead: async (userId) => (await aiAllowedFor(userId)) && !(await usageRefusal(userId)),
    // As their own, so the consent gate and their clock hold for it wherever it is started from.
    read: (userId, i) => asPerson(userId, () => readPortrait(userId, i)),
    log: { warn: (o, m) => log?.warn(o, m) },
  }));
}

export const portraits = (): Portraits | null => (portraitOn() ? service() : null);

export function usePortraitSources(s: Partial<Sources>, l?: PortraitDeps["log"]): void {
  sources = Object.assign(sources ?? serverSources(), s);
  if (l) log = l;
}

/**
 * Both work while the server's switch is off too: a row made before it was turned off is still theirs to clear and to download. Off, a
 * failure is nothing (the table may not be there yet); on, it is said, never swallowed.
 */
const whileOff = (err: unknown): undefined => { if (portraitOn()) throw err; return undefined; };
export const forgetPortrait = (userId: string): Promise<void> => service().restart(userId).catch(whileOff);
export const exportPortrait = (userId: string): Promise<Record<string, unknown> | undefined> => service().exported(userId).catch(whileOff);
