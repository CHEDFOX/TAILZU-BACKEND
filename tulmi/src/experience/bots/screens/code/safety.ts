/**
 * THE SAFETY CHECK'S PAGES (docs/code-safety.md): the check of a project (bots.code.safety), one thing it found (bots.code.safety.one) and what was
 * read (bots.code.safety.cover). Everything they say comes from routes/bots/botsCodeSafety.ts already in words (code/safety/words.ts); here it is laid out.
 *
 * NOTHING IS TICKED FOR THE PERSON, and what was not looked at is always open on the page, never behind a tap.
 * NO COLOUR FOR HOW BAD IT IS. The order and the words say it: a page of red would be read as a verdict on the project.
 * WHAT WAS FOUND IS MARKED VERBATIM. It is about their own code and it is a way in: it is never sent to the translator, which also keeps what it is sent.
 * HUNDREDS OF FINDINGS are drawn a page at a time, worst first, so that a phone can hold them.
 */
import type { ActionRef, ActionSpec, Condition, Node, ScreenResponse } from "../../../../../../shared/types/sdui.js";
import type { CoveragePage, FindingPage, FindingRow, SafetyPage } from "../../../../code/safety/view.js";
import { FIX_MAX, worst } from "../../../../code/safety/view.js";
import * as W from "../../../../code/safety/words.js";
import { jobTopic, TOPIC } from "../../../../live/topics.js";
import {
  atText, type BotsCtx, box, button, C, call, col, divider, emptyState, grow, icon, labelled, meta, meter, open, page, row, SCREENS, sectionLabel, seq, statusMark, text, when,
} from "../../kit.js";
import type { BotsDeps } from "../../live.js";
import { type BotsScreen, screen } from "../../registry.js";
import { verbatim } from "../../../verbatim.js";
import { ago, boxedField, head, MOSS, REFRESH, str, subLine, tickBox, toast, toProject } from "./parts.js";

/** Findings drawn on one page. */
const ROWS = 100;
/** Code that could not be read, named on the page. A project with more has the rest under "What was read". */
const NAMES = 300;

type Read<T> = { ok: T; team?: boolean } | { status: number };
const read = <T>(deps: BotsDeps, path: string): Promise<Read<T>> =>
  deps.api<T>("GET", path).then((ok) => ({ ok }), (e: { status?: number }) => ({ status: e?.status ?? 500 }));

/** Said by the server in the person's own words where it did, else ours. */
const refused = (otherwise: string): ActionSpec =>
  ({ kind: "condition", if: { truthy: "lastError.message" }, then: toast("$state.lastError.message"), else: toast(otherwise) }) as ActionSpec;
const own = (s: string, o: Parameters<typeof text>[1]): Node => verbatim(text(atText(s), o));
const small = (s: string): Node => text(atText(s), { size: 13, color: C.grey70, lineHeight: 18 });
const cardOf = (kids: Node[]): Node => col(kids.flatMap((k, i) => (i ? [divider(), k] : [k])), { borderWidth: 1, borderColor: C.line, borderRadius: 18, overflow: "hidden" });

/** What stands there when the page cannot: no access, not on, or no answer from GitHub. None of it says what a check found. */
function shut(ctx: BotsCtx, status: number, to?: ActionRef): ScreenResponse {
  const [title, body] = status === 403 ? ["I can't show this", W.SAYS.no_access]
    : status === 404 ? ["There is nothing here", "This check may have been removed, or it isn't switched on for you yet."]
      : ["I couldn't open the safety check", W.SAYS.no_github];
  return page(ctx, { nav: "code", title: W.TITLE, back: to ?? true, body: [emptyState({ pose: "think", title, body, action: { label: "Try again", onPress: REFRESH } })] });
}

// ===================================================================== bots.code.safety

const safetyPath = (projectId: string, tail = ""): string => `/v1/bots/code/projects/${projectId}/safety${tail}`;
const runPath = (id: string, tail = ""): string => `/v1/bots/code/safety/${id}${tail}`;

async function loadSafety(ctx: BotsCtx, deps: BotsDeps): Promise<Read<SafetyPage>> {
  const id = str(ctx.params.project);
  if (!id) return { status: 404 };
  const got = await read<SafetyPage>(deps, safetyPath(id, str(ctx.params.again) ? "?again=1" : ""));
  if (!("ok" in got) || got.ok.state !== "fixing" || !got.ok.run?.fixJobId) return got;
  // A big fix is shared out: its page is then the team's.
  const team = await deps.api("GET", `/v1/code/jobs/${got.ok.run.fixJobId}/team`).then(() => true, () => false);
  return { ...got, team };
}

function newBody(ctx: BotsCtx, p: SafetyPage): Node[] {
  return [
    col([
      text(p.headline, { size: 16, lineHeight: 24 }),
      ...p.notes.map((n) => text(n, { size: 14, weight: 500, lineHeight: 20 })),
    ], { gap: 10 }),
    ...(p.can.start ? [col([
      sectionLabel("What I look at"),
      cardOf(W.LOOK_AT.map((w) => row([icon("search", { size: 16, color: C.meta }), text(w, { size: 14, lineHeight: 20, style: { flexShrink: 1 } })], { gap: 12, paddingVertical: 12, paddingHorizontal: 16, alignItems: "flex-start" }))),
    ], { gap: 8 }), small(p.coverage)] : []),
    ...(p.older ? [cardOf([row([
      icon("shield", { size: 16, color: C.meta }),
      text(W.olderWords(ago(p.older.when, ctx.live.now, ctx.tzOffsetMinutes), p.older.open), { size: 14, color: C.grey70, lineHeight: 19, style: { flexGrow: 1, flexShrink: 1 } }),
      icon("chevron", { size: 16, color: C.meta }),
    ], { gap: 12, paddingVertical: 14, paddingHorizontal: 16 }, open(SCREENS.codeSafety, { project: p.project.id }))])] : []),
  ];
}

function workingBody(p: SafetyPage): Node[] {
  const mark = (s: "done" | "now" | "next"): Node => (s === "now" ? statusMark("working", { size: 10, color: MOSS }) : s === "done" ? icon("check", { size: 16, weight: 2.2 })
    : box([], { width: 8, height: 8, borderRadius: 4, borderWidth: 1.5, borderColor: C.outline }));
  return [
    text(p.headline, { size: 16, lineHeight: 24 }),
    col([
      ...(p.steps ?? []).map((s) => row([
        box([mark(s.state)], { width: 18, alignItems: "center" }),
        text(s.words, { size: 15, weight: s.state === "now" ? 600 : 400, color: s.state === "next" ? C.meta : C.ink, lineHeight: 20, style: { flexShrink: 1 } }),
      ], { gap: 12, minHeight: 28 })),
      ...(p.progress ? [col([meter(p.progress.read, p.progress.of, { color: MOSS }), meta(W.progressWords(p.progress.read, p.progress.of), { size: 12 })], { gap: 6, marginTop: 6 })] : []),
    ], { gap: 8, backgroundColor: C.surface, borderRadius: 20, padding: 16 }),
    small(p.coverage),
  ];
}

const pickable = (r: FindingRow): boolean => r.who === "xode" && (r.status === "open" || r.status === "still_open");

/** One thing that was found: its tick, when it can be fixed, and its words, which open it. */
function findingRow(p: SafetyPage, r: FindingRow, tick: boolean): Node {
  const said = r.statusWords;
  return row([
    ...(tick ? [labelled(box([tickBox(`picks.${r.no}`)], { width: 46, alignSelf: "stretch", minHeight: 48, paddingLeft: 14, paddingTop: 15, flexShrink: 0 }, { kind: "toggleState", path: `picks.${r.no}` }), `Pick number ${r.no}`)] : []),
    row([
      col([
        own(r.title, { size: 15, weight: 500, lineHeight: 20 }),
        ...(r.at ? [own(r.at, { size: 12, mono: true, color: C.meta, lineHeight: 17 })] : []),
        ...(r.status === "refuted" ? [] : [text(r.confidence, { size: 12, color: C.grey70, lineHeight: 16 })]),
        ...(said ? [own(said, { size: 13, color: C.grey70, lineHeight: 18 })] : []),
      ], { gap: 2, flexGrow: 1, flexShrink: 1, minWidth: 0 }),
      text(String(r.no), { size: 12, color: C.meta, lineHeight: 16, style: { flexShrink: 0 } }),
      icon("chevron", { size: 16, color: C.meta }),
    ], { gap: 10, flexGrow: 1, flexShrink: 1, minWidth: 0, paddingVertical: 14, paddingRight: 16, paddingLeft: tick ? 4 : 16 }, open(SCREENS.codeSafetyOne, { run: p.run!.id, no: r.no })),
  ], { alignItems: "stretch" });
}

interface Section { words: string; note?: string; rows: FindingRow[] }
const sectionsOf = (p: SafetyPage): Section[] => [
  ...p.groups.map((g) => ({ words: g.words, rows: g.rows })),
  ...(p.yours.length ? [{ words: "Yours to do", note: "I can't do these for you. The steps are on each one.", rows: p.yours }] : []),
];

/** The part of the sections that is on this page. */
function onPage(sections: Section[], from: number): Section[] {
  let at = 0;
  return sections.map((s) => {
    const start = at;
    at += s.rows.length;
    return { ...s, rows: s.rows.filter((_, i) => start + i >= from && start + i < from + ROWS) };
  }).filter((s) => s.rows.length);
}

function notCovered(p: SafetyPage): Node[] {
  const by = new Map<string, string[]>();
  for (const u of p.unread.slice(0, NAMES)) by.set(u.why, [...(by.get(u.why) ?? []), u.path]);
  const over = p.unread.length - NAMES;
  return [col([
    sectionLabel("What I didn't cover"),
    col([
      ...(by.size ? [col([
        text("Code I could not read", { size: 14, weight: 600, lineHeight: 19 }),
        ...[...by].map(([why, paths]) => col([small(`${why.charAt(0).toUpperCase()}${why.slice(1)}:`), own(paths.join("\n"), { size: 12, mono: true, lineHeight: 18 })], { gap: 2 })),
        ...(over > 0 ? [small(W.andMore(over))] : []),
      ], { gap: 8 })] : []),
      ...(p.gaps.length ? [col(p.gaps.map((g) => own(g, { size: 13, color: C.grey70, lineHeight: 18 })), { gap: 6 })] : []),
    ], { gap: 14, backgroundColor: C.surface, borderRadius: 18, padding: 16 }),
  ], { gap: 8 })];
}

/** What no check of the code can see to. Nothing to tick: nobody here knows whether it was done. */
const outside = (): Node => col([
  sectionLabel(W.OUTSIDE), small(W.OUTSIDE_NOTE),
  col(W.OUTSIDE_LIST.map((x) => col([
    text(x.what, { size: 14, weight: 600, lineHeight: 19 }), text(x.how, { size: 13, color: C.grey70, lineHeight: 18 }),
  ], { gap: 2 })), { gap: 14, backgroundColor: C.surface, borderRadius: 18, padding: 16 }),
], { gap: 8 });

/** What a yes on this page is for: anything ticked. */
const anyOf = (nos: number[]): Condition => ({ any: nos.map((n) => ({ truthy: `picks.${n}` })) }) as Condition;
const noneOf = (nos: number[]): Condition => ({ all: nos.map((n) => ({ falsy: `picks.${n}` })) }) as Condition;
const picksOf = (nos: number[]): Record<string, boolean> => Object.fromEntries(nos.map((n) => [String(n), true]));

function resultPage(ctx: BotsCtx, p: SafetyPage, team: boolean): ScreenResponse {
  const run = p.run!;
  const desk = ctx.client === "desktop";
  const from = Math.max(0, Math.floor(Number(ctx.params.from) || 0));
  const mine = p.groups.flatMap((g) => g.rows);
  const best = worst(mine);
  const all = sectionsOf(p);
  const total = all.reduce((n, s) => n + s.rows.length, 0);
  const shown = onPage(all, from);
  const last = from + ROWS >= total;
  // Only what is on the page or was ticked with one tap can be ticked, so only those are asked about.
  const ticks = p.can.fix ? [...new Set([...best, ...shown.flatMap((s) => s.rows).filter(pickable).map((r) => r.no)])] : [];
  const again = open(SCREENS.codeSafety, { project: p.project.id, again: "1" });

  const fix = (picks: unknown): ActionRef => call("POST", runPath(run.id, "/fix"), { v: run.v, picks }, {
    ok: seq(toast("I'm on it."), { kind: "setState", path: "picks", value: {} } as ActionSpec, REFRESH), fail: seq(refused("Couldn't start that. Try again."), REFRESH),
  });
  const carryOn = call("POST", runPath(run.id, "/carry-on"), {}, { ok: seq(toast("Reading the rest."), REFRESH), fail: seq(refused("Couldn't go on. Try again."), REFRESH) });

  const jobRow = p.state === "fixing" && run.fixJobId ? [cardOf([row([
    statusMark("working", { size: 10, color: MOSS }), text(team ? "See the helpers at work" : "See the work", { size: 15, lineHeight: 20, style: { flexGrow: 1, flexShrink: 1 } }), icon("chevron", { size: 16, color: C.meta }),
  ], { gap: 12, paddingVertical: 14, paddingHorizontal: 16 }, open(team ? SCREENS.team : SCREENS.codeJob, { id: run.fixJobId }))])] : [];

  const tickAll = best.length && p.can.fix && from === 0 ? [row([
    text(best.length === FIX_MAX ? `Tick the worst ${FIX_MAX}` : 'Tick "Fix now" and "Fix soon"', { size: 14, weight: 500, lineHeight: 19 }), grow(), icon("check", { size: 16 }),
  ], { gap: 8, minHeight: 44, paddingHorizontal: 16, borderRadius: 22, borderWidth: 1, borderColor: C.line }, { kind: "setState", path: "picks", value: picksOf(best) } as ActionSpec)] : [];

  const body: Node[] = [
    col([
      text(p.headline, { size: desk ? 24 : 22, weight: 700, lineHeight: desk ? 31 : 28, tracking: -0.4 }),
      ...p.notes.map((n) => text(n, { size: 14, lineHeight: 20 })),
    ], { gap: 8 }),
    cardOf([row([
      text(p.coverage, { size: 13, color: C.grey70, lineHeight: 19, style: { flexGrow: 1, flexShrink: 1 } }), icon("chevron", { size: 16, color: C.meta }),
    ], { gap: 12, paddingVertical: 14, paddingHorizontal: 16 }, open(SCREENS.codeSafetyCover, { run: run.id }))]),
    ...jobRow, ...tickAll,
    ...(from ? [button("Back to the worst", open(SCREENS.codeSafety, { project: p.project.id }), { kind: "secondary", size: "md" })] : []),
    ...shown.map((s) => col([
      sectionLabel(s.words), ...(s.note ? [small(s.note)] : []),
      cardOf(s.rows.map((r) => findingRow(p, r, ticks.includes(r.no)))),
    ], { gap: 8 })),
    ...(last ? [
      ...notCovered(p),
      ...(p.aside.length ? [col([sectionLabel("Looked at and set aside"), cardOf(p.aside.slice(0, ROWS).map((r) => findingRow(p, r, false))),
        ...(p.aside.length > ROWS ? [small(`And ${(p.aside.length - ROWS).toLocaleString("en-US")} more.`)] : [])], { gap: 8 })] : []),
      outside(),
    ] : [button(`Show the next ${Math.min(ROWS, total - from - ROWS)}`, open(SCREENS.codeSafety, { project: p.project.id, from: from + ROWS }), { kind: "secondary", size: "md" })]),
  ];

  const stillOpen = mine.filter((r) => r.status === "still_open" && !r.changed).map((r) => r.no).slice(0, FIX_MAX);
  const merged = mine.length > 0 && mine.every((r) => r.status === "merged" || r.status === "merged_changed");
  const changes = p.state === "checked" && run.fixJobId && run.prUrl && !merged ? open(SCREENS.codeReview, { id: run.fixJobId }) : undefined;
  const wide = !desk;
  const warning = ticks.length && p.project.isPublic ? [when(anyOf(ticks), text(W.PUBLIC_WARNING, { size: 13, weight: 500, lineHeight: 18 }))] : [];
  const fixThese = ticks.length ? [
    when(anyOf(ticks), button("Fix these", fix("$state.picks"), { kind: "primary", wide })),
    ...(changes ? [] : [when(noneOf(ticks), button("Fix these", undefined, { kind: "disabled", wide }))]),
  ] : [];
  /** The way to the changes stands aside while something is ticked: a page has one thing to press first. */
  const aside = (n: Node): Node => (ticks.length ? when(noneOf(ticks), n) : n);
  const main: Node[] = [
    ...fixThese,
    ...(changes ? [aside(button("Open the changes", changes, { kind: "primary", wide }))] : []),
    // Nothing on the branch is really open then: it is looked at once more, and nobody is sent to fix it again.
    ...(p.can.look ? [aside(button(W.LOOK_AGAIN, fix("look"), { kind: "secondary", wide, size: desk ? "lg" : "md" }))] : changes && stillOpen.length ? [aside(button("Try the open ones again", fix(stillOpen), { kind: "secondary", wide, size: desk ? "lg" : "md" }))] : []),
  ];
  const size = desk ? "lg" as const : "md" as const;
  const checkAgain = p.can.again ? [button("Check again", again, { kind: "secondary", size, wide: wide && !main.length && !p.can.carryOn })] : [];
  const others: Node[] = [
    ...(p.can.carryOn ? [button(p.state === "stopped" ? "Carry on" : "Read the rest", carryOn, { kind: "secondary", size })] : []),
    // On a phone it stands at the end of the page when the foot has something to press already.
    ...(desk || p.can.carryOn || !main.length ? checkAgain : []),
    ...(p.can.stop ? [stopButton(run.id, "Stop the fix")] : []),
  ];
  if (!desk && main.length && !p.can.carryOn && checkAgain.length) body.push(row(checkAgain, { justifyContent: "center" }));
  const foot: Node[] = desk
    ? [col([...warning, row([...main, ...others], { gap: 10, flexWrap: "wrap" })], { gap: 10 })]
    : [...warning, ...main, ...(others.length ? [others.length === 1 && p.can.again ? others[0]! : row(others, { gap: 8, justifyContent: "center", flexWrap: "wrap" })] : [])];
  return page(ctx, {
    nav: "code", title: W.TITLE, gap: 20, maxWidth: 860, state: { picks: {} }, live: [TOPIC.code, ...(run.fixJobId ? [jobTopic(run.fixJobId)] : [])],
    body: [top(ctx, p), ...body], ...(desk ? { dock: foot } : { footer: foot }),
  });
}

const stopButton = (runId: string, words: string): Node =>
  button(words, call("POST", runPath(runId, "/stop"), {}, { ok: seq(toast("Stopped."), REFRESH), fail: seq(refused("Couldn't stop it. Try again."), REFRESH) }), { kind: "quiet", size: "md" });

const top = (ctx: BotsCtx, p: SafetyPage): Node =>
  head(ctx, { title: W.TITLE, sub: verbatim(subLine([p.project.name, "·", { code: p.project.branch }], 13)), to: toProject(p.project.id) });

function safetyPage(ctx: BotsCtx, d: Read<SafetyPage> | undefined): ScreenResponse {
  const id = str(ctx.params.project);
  if (!d || !("ok" in d)) return shut(ctx, d?.status ?? 500, id ? toProject(id) : undefined);
  const p = d.ok;
  if (p.state !== "new" && !p.steps) return resultPage(ctx, p, d.team === true);
  const desk = ctx.client === "desktop";
  const start = call("POST", safetyPath(p.project.id), {}, {
    ok: seq(toast("I'm reading it now."), { kind: "navigate", screenId: SCREENS.codeSafety, params: { project: p.project.id }, replace: true } as ActionSpec),
    fail: refused("Couldn't start the check. Try again."),
  });
  const footer = p.steps ? [row([stopButton(p.run!.id, "Stop")], { justifyContent: "center" })] : p.can.start ? [button("Start the check", start, { kind: "primary", wide: !desk })] : [];
  return page(ctx, {
    nav: "code", title: W.TITLE, gap: 20, maxWidth: 720, live: [TOPIC.code, ...(p.run?.jobId ? [jobTopic(p.run.jobId)] : [])],
    body: [top(ctx, p), ...(p.steps ? workingBody(p) : newBody(ctx, p)), ...(desk ? footer : [])], ...(desk || !footer.length ? {} : { footer }),
  });
}

// ===================================================================== bots.code.safety.one

const block = (words: string, kids: Node[]): Node => col([sectionLabel(words), ...kids], { gap: 8 });
const said = (s: string): Node => own(s, { size: 15, lineHeight: 22 });

function codeLines(f: FindingPage): Node {
  const w = String(f.lines![f.lines!.length - 1]?.n ?? 0).length * 8 + 6;
  return verbatim(col(f.lines!.map((l) => row([
    text(String(l.n), { size: 12, mono: true, color: C.idle, lineHeight: 18, align: "right", style: { width: w, flexShrink: 0 } }),
    text(atText(l.text || " "), { size: 12, mono: true, lineHeight: 18, color: l.hit ? C.ink : C.grey70, weight: l.hit ? 500 : 400, style: { flexShrink: 1 } }),
  ], { gap: 12, alignItems: "flex-start", paddingHorizontal: 12, paddingVertical: 1, ...(l.hit ? { backgroundColor: C.line } : {}) })), { backgroundColor: C.surface, borderRadius: 14, paddingVertical: 10, overflow: "hidden" }));
}

function findingScreen(ctx: BotsCtx, d: Read<FindingPage> | undefined): ScreenResponse {
  if (!d || !("ok" in d)) return shut(ctx, d?.status ?? 500);
  const f = d.ok, r = f.row;
  const desk = ctx.client === "desktop";
  const act = (what: string, words: string, more: Record<string, unknown> = {}): ActionRef =>
    call("POST", runPath(str(ctx.params.run), `/findings/${r.no}`), { act: what, ...more }, { ok: seq(toast(words), REFRESH), fail: seq(refused("Couldn't save that. Try again."), REFRESH) });
  const asking = { truthy: "asking" } as Condition;
  const quiet = { falsy: "asking" } as Condition;
  const footer: Node[] = [
    ...(f.can.done ? [when(quiet, button("I've done this", act("done", "Noted."), { kind: "primary", wide: !desk }))] : []),
    ...(f.can.dismiss ? [
      when(quiet, button("Not a problem here", { kind: "setState", path: "asking", value: true } as ActionSpec, { kind: "secondary", size: "md", wide: !desk })),
      when(asking, col([
        text("Why is it not a problem?", { size: 14, weight: 600, lineHeight: 19 }),
        boxedField("why", "What keeps it from happening (optional)", { size: 15 }),
        row([button("Set it aside", act("dismiss", "Set aside.", { why: "$state.why" }), { kind: "primary", size: "md" }), button("Cancel", { kind: "setState", path: "asking", value: false } as ActionSpec, { kind: "quiet", size: "md" })], { gap: 8 }),
      ], { gap: 10 })),
    ] : []),
    ...(f.can.undo ? [button("Put it back on the list", act("undo", "It is back on the list."), { kind: "secondary", size: "md", wide: !desk })] : []),
  ];
  return page(ctx, {
    nav: "code", title: W.TITLE, gap: 22, maxWidth: 760, state: { asking: false, why: "" }, live: [TOPIC.code],
    body: [
      head(ctx, { title: W.TITLE, size: 17, sub: meta(`Number ${r.no}`, { size: 12 }) }),
      col([
        own(r.title, { size: desk ? 24 : 22, weight: 700, lineHeight: desk ? 31 : 28, tracking: -0.4 }),
        ...(r.status === "refuted" ? [] : [text(`${r.severityWords} · ${r.confidence}`, { size: 14, weight: 500, color: C.grey70, lineHeight: 19 })]),
        ...(r.statusWords ? [own(r.statusWords, { size: 14, lineHeight: 20 })] : []),
        ...(f.closure ? [own(f.closure, { size: 13, color: C.grey70, lineHeight: 18 })] : []),
      ], { gap: 6 }),
      ...(r.at ? [block("Where", [
        own(r.at, { size: 13, mono: true, lineHeight: 18 }), f.lines ? codeLines(f) : small(f.linesWhy || W.LINES_WORDS.gone),
        ...(f.places.length ? [col([small(W.alsoWords(f.places.length)), own(f.places.join("\n"), { size: 12, mono: true, lineHeight: 18 })], { gap: 2 })] : []),
      ])] : []),
      block("How someone gets in", [
        said(f.how || W.NO_WORDS.how),
        ...(f.trail.length ? [verbatim(col(f.trail.map((t) => col([text(atText(t.at), { size: 12, mono: true, color: C.meta, lineHeight: 17 }), text(atText(t.note), { size: 13, lineHeight: 18 })], { gap: 1 })), { gap: 10, borderLeftWidth: 2, borderLeftColor: C.line, paddingLeft: 14 }))] : []),
      ]),
      block("What they would get", [said(f.impact || W.NO_WORDS.impact)]),
      f.steps.length
        ? block("What to do", [col(f.steps.map((s, i) => row([text(`${i + 1}`, { size: 14, weight: 600, color: C.meta, lineHeight: 21, style: { width: 16, flexShrink: 0 } }), own(s, { size: 15, lineHeight: 21, style: { flexShrink: 1 } })], { gap: 8, alignItems: "flex-start" })), { gap: 10 })])
        : block("What I'd change", [said(f.fix || W.NO_WORDS.fix)]),
      block("How sure I am", [said(f.sure)]),
      ...(desk ? footer : []),
    ],
    ...(desk || !footer.length ? {} : { footer }),
  });
}

// ===================================================================== bots.code.safety.cover

function coverScreen(ctx: BotsCtx, d: Read<CoveragePage> | undefined): ScreenResponse {
  if (!d || !("ok" in d)) return shut(ctx, d?.status ?? 500);
  const c = d.ok;
  const gaps = str(ctx.params.only) === "gaps";
  const at = (n: number, only: boolean): ActionSpec => ({ kind: "navigate", screenId: SCREENS.codeSafetyCover, params: { run: str(ctx.params.run), page: n, ...(only ? { only: "gaps" } : {}) }, replace: true }) as ActionSpec;
  return page(ctx, {
    nav: "code", title: "What was read", gap: 20, maxWidth: 860,
    body: [
      head(ctx, { title: "What was read" }),
      col(c.summary.map((s) => text(s, { size: 15, lineHeight: 22 })), { gap: 8 }),
      ...(c.page === 1 && !gaps ? [col([sectionLabel("What I looked for"), cardOf(c.classes.map((x) => col([
        text(x.name, { size: 14, weight: 500, lineHeight: 19 }), small(`${x.how}. ${x.outcome}`),
      ], { gap: 1, paddingVertical: 11, paddingHorizontal: 16 })))], { gap: 8 })] : []),
      col([
        row([sectionLabel("Files"), grow(), button(gaps ? "Show all files" : "Only what I missed", at(1, !gaps), { kind: "secondary", size: "md" })], { gap: 8 }),
        ...(c.files.length ? [cardOf(c.files.map((x) => col([own(x.path, { size: 12, mono: true, lineHeight: 18 }), own(x.outcome, { size: 13, color: C.grey70, lineHeight: 18 })], { gap: 1, paddingVertical: 10, paddingHorizontal: 16 })))]
          : [small(gaps ? "Nothing in reach was missed." : "There are no files to show.")]),
        ...(c.pages > 1 ? [row([
          ...(c.page > 1 ? [button("Back", at(c.page - 1, gaps), { kind: "secondary", size: "md" })] : []), grow(),
          meta(`Page ${c.page} of ${c.pages}`, { size: 12 }), grow(),
          ...(c.page < c.pages ? [button("Next", at(c.page + 1, gaps), { kind: "secondary", size: "md" })] : []),
        ], { gap: 8 })] : []),
      ], { gap: 10 }),
    ],
  });
}

export const safetyScreens: BotsScreen[] = [
  screen<Read<SafetyPage>>({ id: SCREENS.codeSafety, load: loadSafety, build: safetyPage }),
  screen<Read<FindingPage>>({
    id: SCREENS.codeSafetyOne, load: (ctx, deps) => read<FindingPage>(deps, runPath(str(ctx.params.run), `/findings/${str(ctx.params.no)}`)), build: findingScreen,
  }),
  screen<Read<CoveragePage>>({
    id: SCREENS.codeSafetyCover, build: coverScreen,
    load: (ctx, deps) => read<CoveragePage>(deps, runPath(str(ctx.params.run), `/coverage?page=${Math.max(1, Math.floor(Number(ctx.params.page) || 1))}${str(ctx.params.only) === "gaps" ? "&only=gaps" : ""}`)),
  }),
];
