/**
 * ACTIVITIES: WHICH SIGN A ROW WEARS. What the thing IS (a bill, a call, a picture), never which bot did it.
 *
 *   workGlyph(x) / planGlyph(p)   the line icon on its disc; none for what has no disc (a to-do: a ring, or a tick once it is done)
 *   isTicked(x)                   a to-do that is done
 *   appOf(x)                      the connected app it is about, by its id: its own logo stands there instead
 *   GLYPHS                        every icon there can be, for what draws them ahead of time (scripts/make-mail-signs.ts)
 *
 * Asked by the tab's rows (activityParts.ts) and by the update mail (src/you/updateMail/mail.ts), so a thing looks the same in both. Pure.
 */
import type { PlanItem } from "../../../../botsBots/activityPlan.js";
import type { WorkItem, WorkKind } from "../../../../botsBots/activityWork.js";
import { CATALOG } from "../../../../connectors/catalog.js";
import type { IconName } from "../../glyphs.js";

const PLAN: Readonly<Record<Exclude<PlanItem["kind"], "todo">, IconName>> = { event: "calendar", meeting: "video", mail: "mail", trip: "plane", routine: "swap", code: "code" };

const WORK: Readonly<Record<WorkKind, IconName>> = {
  job: "code", task: "link", pay: "rupee", need: "link", run: "swap", routine: "swap", computer: "computer", site: "search",
  film: "video", picture: "camera", scene: "spark", subs: "video", dub: "video", watch: "video", page: "notes", bot: "spark",
  meeting: "video", note: "mic", room: "people", rcall: "video", vcall: "video", mail: "mail", maild: "mail",
  ask: "people", share: "people", todo: "check", capture: "clip", follow: "people", call: "phone", order: "bag", due: "rupee", late: "check",
  found: "search", did: "computer", errand: "check", talk: "bubble",
};

export const GLYPHS: readonly IconName[] = [...new Set<IconName>([...Object.values(PLAN), ...Object.values(WORK), "rupee", "people", "notes"])].sort();

/** A bill is a bill and what they wait for is somebody's; any other to-do is a ring. */
export const planGlyph = (p: PlanItem): IconName | null => (p.kind !== "todo" ? PLAN[p.kind] : p.task === "due" ? "rupee" : p.task === "wait" ? "people" : null);

export const isTicked = (x: WorkItem): boolean => x.kind === "todo" && x.group === "plan";

/** A call whose notes are written is its notes: what is read there is them. A bill that was ticked is a bill. */
export const workGlyph = (x: WorkItem): IconName | null =>
  (isTicked(x) ? null : x.kind === "meeting" && x.state === "done" ? "notes" : x.kind === "todo" ? "rupee" : WORK[x.kind]);

/** A connected app by the name its own steps call it. */
const APPS = new Map<string, string>(CATALOG.map((c) => [c.name.toLowerCase(), c.id]));
export const appOf = (x: WorkItem): string =>
  (x.kind === "need" ? (x.ref.startsWith("app:") ? x.ref.slice(4) : x.ref === "github" ? "github" : "") : x.kind === "task" && x.app ? APPS.get(x.app.toLowerCase()) ?? "" : "");
