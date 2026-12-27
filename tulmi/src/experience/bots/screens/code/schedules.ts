/**
 * A PROJECT'S SCHEDULED TASKS (src/code/schedule, docs/code-schedule.md): what Xode does on this project by the clock, without being asked
 * each time. The list (Run now, Pause / Turn on, Delete asked twice, the last job's page) and the form that adds one: the task, when in
 * words, and how much one run may use. Params: project.
 */
import type { ActionRef, Node, ScreenResponse } from "../../../../../../shared/types/sdui.js";
import type { ScheduleView } from "../../../../code/schedule/index.js";
import { getConfig } from "../../../../config.js";
import { nextWords } from "../../../../routines/index.js";
import {
  C, call, chips, col, emptyState, grow, icon, meta, open, page, primaryButton, quietButton, RADIUS, row, SCREENS, secondaryButton, sectionLabel, seq,
  text, when, type BotsCtx,
} from "../../kit.js";
import type { BotsDeps } from "../../live.js";
import { screen, type BotsScreen } from "../../registry.js";
import { field, inputBox } from "../bots/parts.js";
import { head, REFRESH, str, subLine, toast, toProject, unreachable, type Project } from "./parts.js";

const PATH = "/v1/code/schedules";

/** Whether scheduled tasks are on: the switch the routes ask. */
export function schedulesOn(): boolean {
  try { return getConfig().CODE_SCHEDULES === true; } catch { return false; }
}

/** How much one run may use, in three levels (ours, kept as its budget). No amounts on the screen. */
const SIZES = [{ label: "A little", value: "1000" }, { label: "Some", value: "3000" }, { label: "A lot", value: "10000" }];

export interface SchedulesData { project: Project; schedules: ScheduleView[] }

async function loadSchedules(ctx: BotsCtx, deps: BotsDeps): Promise<SchedulesData | undefined> {
  const id = str(ctx.params.project);
  if (!id) return undefined;
  const [mine, all] = await Promise.all([
    deps.api<{ projects: Project[] }>("GET", "/v1/code/projects").catch(() => undefined),
    deps.api<{ schedules: ScheduleView[] }>("GET", PATH).catch(() => undefined),
  ]);
  const project = mine?.projects.find((p) => p.id === id);
  return project && all ? { project, schedules: all.schedules.filter((s) => s.projectId === id) } : undefined;
}

function scheduleCard(ctx: BotsCtx, s: ScheduleView, i: number): Node {
  const paused = s.status === "paused";
  const del = `del${i}`;
  const at = `${PATH}/${s.id}`;
  const desk = ctx.client === "desktop";
  // Its last job: a button in the window, the task itself on a phone.
  const lastJob = s.lastJobId ? open(SCREENS.codeJob, { id: s.lastJobId }) : undefined;
  const again = (words: string): ActionRef => seq(toast(words), REFRESH);
  const stands = paused ? s.pausedWhy || "Paused. It won't run until you turn it on."
    : s.nextAt ? `Next: ${nextWords(s.nextAt, ctx.tzOffsetMinutes, ctx.live.now)}` : "";
  return col([
    row([
      col([text(s.task, { size: 15, weight: 600, lineHeight: 20, lines: 3 }), meta(s.when, { size: 13 })], { gap: 2, flexGrow: 1, flexShrink: 1, minWidth: 0 }),
      ...(lastJob && !desk ? [icon("chevron", { size: 16, color: C.meta })] : []),
    ], { gap: 10, alignItems: "center" }, desk ? undefined : lastJob),
    ...(stands ? [meta(stands, { size: 13, ...(paused && s.pausedWhy ? { color: C.ink } : {}) })] : []),
    ...(s.lastStatus && s.lastStatus !== "started" && s.lastText && s.lastText !== s.pausedWhy ? [meta(`Last time: ${s.lastText}`, { size: 13 })] : []),
    when({ falsy: del }, row([
      quietButton("Run now", call("POST", `${at}/run`, {}, { ok: again("Started."), fail: again("It didn't start. The reason is on its card.") })),
      quietButton(paused ? "Turn on" : "Pause", call("POST", `${at}/status`, { status: paused ? "on" : "paused" }, {
        ok: again(paused ? "Turned on." : "Paused."), fail: toast("Couldn't change it. Try again."),
      })),
      ...(lastJob && desk ? [quietButton("Last job", lastJob)] : []),
      grow(),
      quietButton("Delete", { kind: "setState", path: del, value: true }),
    ], { gap: 4, flexWrap: "wrap" })),
    when({ truthy: del }, row([
      meta("Delete this task?", { size: 13 }), grow(),
      quietButton("Keep", { kind: "setState", path: del, value: false }),
      secondaryButton("Delete", call("DELETE", at, undefined, { ok: again("Deleted."), fail: toast("Couldn't delete it. Try again.") })),
    ], { gap: 6, alignItems: "center" })),
  ], { gap: 10, padding: 16, borderRadius: RADIUS.card, borderWidth: 1, borderColor: C.line, backgroundColor: C.paper });
}

function schedulesPage(ctx: BotsCtx, d: SchedulesData | undefined): ScreenResponse {
  if (!d) return unreachable(ctx, "that project's scheduled tasks");
  const { project, schedules } = d;
  const add = call("POST", PATH, { projectId: project.id, task: "$state.task", when: "$state.when", tz: ctx.tzOffsetMinutes, budget: "$state.size" }, {
    ok: seq(toast("Saved."), { kind: "navigate", screenId: SCREENS.codeSchedules, params: { project: project.id }, replace: true }),
    fail: toast("Couldn't save that. Say when like “every Monday at 9”."),
  });
  const box2 = (label: string, f: Node): Node => col([sectionLabel(label), inputBox([f], { radius: 16 })], { gap: 8 });
  return page(ctx, {
    nav: "code", title: "Scheduled tasks", gap: 18, maxWidth: 760,
    state: { task: "", when: "", size: "3000", ...Object.fromEntries(schedules.map((_, i) => [`del${i}`, false])) },
    body: [
      head(ctx, { title: "Scheduled tasks", sub: subLine([{ code: project.fullName }]), to: toProject(project.id) }),
      ...(schedules.length ? schedules.map((s, i) => scheduleCard(ctx, s, i))
        : [emptyState({ pose: "listen", title: "Nothing on a schedule yet", body: "Say what Xode should do on this project, and when. It does it by itself and opens a pull request." })]),
      col([
        box2("What it does", field("schedule-task", "task", "Update the packages and fix what breaks", { multiline: true })),
        box2("When", field("schedule-when", "when", "Every Monday at 9")),
        col([sectionLabel("How much one run may use"), chips(SIZES, "size")], { gap: 8 }),
        meta("Each run uses your plan, like any job. It doesn't start when your plan is used up.", { size: 12 }),
        primaryButton("Save", {
          kind: "condition", if: { falsy: "task" }, then: toast("Say what it does first."),
          else: { kind: "condition", if: { falsy: "when" }, then: toast("Say when, like “every Monday at 9”."), else: add },
        }, { wide: true }),
      ], { gap: 14 }),
    ],
  });
}

export const scheduleScreens: BotsScreen[] = [
  screen<SchedulesData | undefined>({ id: SCREENS.codeSchedules, load: loadSchedules, build: schedulesPage }),
];
