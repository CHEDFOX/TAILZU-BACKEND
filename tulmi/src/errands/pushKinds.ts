/**
 * WHAT A JOB SENDS TO THE PHONE (docs/errands.md): one push when it ends, and one when it cannot go on without a yes. Read by push/defaults.ts (screen,
 * expiry, words) and by you/push.ts verdict() (never dropped, only silent in quiet hours). No imports, so the control plane reads it without a cycle.
 */
const KINDS = [
  { kind: "errand_done", ttlMin: 24 * 60, title: "Done", body: "{title}" },
  { kind: "errand_failed", ttlMin: 24 * 60, title: "Couldn't do it", body: "{title}" },
  { kind: "errand_needs", ttlMin: 24 * 60, title: "Needs your yes", body: "{title}" },
] as const;

export type ErrandPushKind = (typeof KINDS)[number]["kind"];
export const ERRAND_KIND_IDS = ["errand_done", "errand_failed", "errand_needs"] as const;
export const errandKind = (kind: string): kind is ErrandPushKind => (ERRAND_KIND_IDS as readonly string[]).includes(kind);

export const errandPushFlags = (): Record<string, unknown> =>
  Object.fromEntries(KINDS.flatMap((k) => [[`push.${k.kind}.enabled`, true], [`push.${k.kind}.screenId`, "bots.talk"], [`push.${k.kind}.ttlMin`, k.ttlMin]]));
export const errandPushLabels = (): Record<string, string> =>
  Object.fromEntries(KINDS.flatMap((k) => [[`push.${k.kind}.title`, k.title], [`push.${k.kind}.body`, k.body]]));
