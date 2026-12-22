/**
 * A MADE BOT'S PAGE, DRAWN FROM ITS BLUEPRINT (src/bots/blueprint): WHAT IT IS, AND ONE WAY IN.
 *
 * The page is the bot, its numbers and Ask. Everything else is one tap away, folded, because a page that lists every row, job,
 * workflow and app reads as a control panel, and a bot is somebody you ask:
 *
 *   on top          its Blip, its name and what it is for; just made, one line and Undo
 *   needs you       an app it cannot work without and that is not connected yet: one row, Connect. Nothing when all is well
 *   its numbers     the metrics, worked out from its rows now
 *   folded          a row for each table (its count) and one for what it does by itself; a tap opens it in place: the rows
 *                   with an Add form, the jobs with a switch each
 *   Ask             the footer, always in reach
 *
 * Not on the page at all: how it works (its workflows are how it does the job, not something to read: the chat says the stage
 * it is on while it works), the apps already connected, and what it said about itself when it was made.
 *
 * Every write goes through the bot's routes (routes/bots/bots.ts), which hold to the same checks as its tools.
 */
import type { ActionRef, Node, ScreenResponse } from "../../../../../../shared/types/sdui.js";
import { type BotsCtx, C, back, botAvatar, botBuddy, botMoment, canBuddy, button, call, card, chip, col, grid, listCard, listRow, meta, open, page, row, SCREENS, sectionLabel, seq, switchMark, text, when } from "../../kit.js";
import { field, inputBox, lookOf, refresh, setState, toast } from "./parts.js";
import type { MadeView } from "../../../../bots/service.js";
import type { Field, Table } from "../../../../bots/blueprint/types.js";

export interface MadePageBot { slug: string; name: string; colour: string; purpose: string }

const enc = encodeURIComponent;
const money = (n: number): string => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const statePath = (t: Table, f: Field): string => `n_${t.key}_${f.key}`;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2026-12-18" as "18 Dec": a date is read, not parsed by the person. Anything else is left as it is. */
function dayWords(v: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v);
  const mon = m ? MONTHS[Number(m[2]) - 1] : undefined;
  return m && mon ? `${Number(m[3])} ${mon}` : v;
}

/** A row's value as it is read: the amount, the day, the word. No label in front; a yes/no says its label when it is yes. */
function valueWords(f: Field, v: unknown): string {
  if (v === null || v === undefined || v === "") return "";
  if (f.type === "money") return money(Number(v));
  if (f.type === "yesno") return v ? f.label : "";
  if (f.type === "date") return dayWords(String(v));
  return String(v);
}

function addForm(bot: MadePageBot, t: Table, desk: boolean): Node {
  const inputs = t.fields.map((f): Node => {
    const path = statePath(t, f);
    // The one picked is drawn picked: the same chip twice, one for each, by what is in state.
    if (f.type === "choice") return col([meta(f.label, { size: 12 }), row((f.options ?? []).flatMap((o) => [
      when({ eq: [path, o] }, chip(o, { selected: true, onPress: setState(path, "") })),
      when({ neq: [path, o] }, chip(o, { onPress: setState(path, o) })),
    ]), { gap: 6, flexWrap: "wrap" })], { gap: 6 });
    if (f.type === "yesno") return row([text(f.label, { size: 14, style: { flexGrow: 1 } }), box2(path)], { gap: 10, alignItems: "center" });
    return inputBox([field(`made-${t.key}-${f.key}`, path, `${f.label}${f.type === "date" ? " (YYYY-MM-DD)" : f.type === "money" ? " (₹)" : ""}${f.required ? "" : " · optional"}`)]);
  });
  const rowBody: Record<string, unknown> = {};
  for (const f of t.fields) rowBody[f.key] = `$state.${statePath(t, f)}`;
  const clear = t.fields.map((f) => setState(statePath(t, f), f.type === "yesno" ? false : ""));
  const add: ActionRef = call("POST", `/v1/bots/${enc(bot.slug)}/rows`, { table: t.key, row: rowBody }, {
    ok: seq(...clear, toast(`Added to ${t.name}`), refresh), fail: toast(`Couldn't add that. Check ${t.fields.filter((f) => f.required).map((f) => f.label).join(", ") || "the fields"}.`, true),
  });
  // Folded until asked for: the rows are what the page is for, the form is for now and then. Columns in the window.
  const open_ = `adding_${t.key}`;
  return col([
    when({ falsy: open_ }, row([button(`Add to ${t.name}`, setState(open_, true), { kind: "secondary", size: "md", icon: "plus" })])),
    when({ truthy: open_ }, card([
      desk ? grid(inputs, Math.min(3, inputs.length), 10) : col(inputs, { gap: 8 }),
      row([button("Add", seq(add, setState(open_, false)), { kind: "primary", size: "md" }), button("Cancel", setState(open_, false), { kind: "quiet", size: "md" })], { gap: 8 }),
    ], { gap: 10 })),
  ], { gap: 8 });
}

function box2(path: string): Node {
  return { ...switchMark(path), on: { onPress: { kind: "toggleState", path } } } as Node;
}

function tablePart(bot: MadePageBot, t: Table, rows: MadeView["rows"][string], desk: boolean): Node {
  const list = rows.length
    ? listCard(rows.slice(0, 20).map((r) => listRow({
      label: String(r.data[t.title] ?? "—"),
      sub: t.fields.filter((f) => f.key !== t.title).map((f) => valueWords(f, r.data[f.key])).filter(Boolean).slice(0, 3).join(" · "),
      right: text("Remove", { size: 13, color: C.meta }),
      chevron: false,
      onPress: call("DELETE", `/v1/bots/${enc(bot.slug)}/rows/${enc(r.id)}`, undefined, { ok: seq(toast("Removed"), refresh), fail: toast("Couldn't remove that.", true) }),
    })))
    : meta(`Nothing in ${t.name} yet. Add one here, or tell ${bot.name} in its chat.`, { size: 13, color: C.idle });
  return col([addForm(bot, t, desk), list], { gap: 8 });
}

function jobsPart(ctx: BotsCtx, bot: MadePageBot, jobs: MadeView["jobs"]): Node {
  return col([
    listCard(jobs.map((j) => {
      const path = `job_${j.key}`;
      // When it runs, and only what needs saying beyond that: it is paused, its last run failed, or it is waiting on the person.
      const last = j.paused || (j.last?.status === "failed" ? "Last run didn't work" : j.last?.status === "needs" ? "Needs you" : "");
      return listRow({
        label: j.name, sub: [j.when[0]!.toUpperCase() + j.when.slice(1), last].filter(Boolean).join(" · "),
        right: switchMark(path), chevron: false,
        onPress: seq({ kind: "toggleState", path }, call("PUT", `/v1/bots/${enc(bot.slug)}/jobs/${enc(j.key)}`, { on: `$state.${path}`, tz: ctx.tzOffsetMinutes }, { ok: refresh, fail: seq({ kind: "toggleState", path }, toast("Couldn't change that.", true)) })),
      });
    })),
  ], { gap: 8 });
}

/** NEEDS YOU: an app it works in that is not connected yet. One row each, Connect. Nothing when all is well. */
function needsPart(v: MadeView, linked: Array<{ id: string; name: string; status?: string; connected?: boolean }>): Node | null {
  const missing = v.blueprint!.connections.flatMap((c) => {
    if (c.kind !== "app") return [];
    const l = linked.find((x) => x.id === c.id);
    return l && (l.connected ?? l.status === "connected") ? [] : [{ id: c.id, name: l?.name ?? c.id }];
  });
  if (!missing.length) return null;
  return listCard(missing.map((m) => listRow({ label: `Connect ${m.name}`, sub: "It needs this to do its job", onPress: open(SCREENS.appConnect, { id: m.id }) })));
}

/** Folded: one row for each table and one for what it does by itself; a tap opens it in place, under the list. */
function foldedPart(ctx: BotsCtx, bot: MadePageBot, v: MadeView, desk: boolean): Node[] {
  const b = v.blueprint!;
  const count = (n: number): Node => text(String(n), { size: 14, color: C.meta });
  const rows = [
    ...b.tables.map((t) => listRow({ label: t.name, right: count((v.rows[t.key] ?? []).length), onPress: { kind: "toggleState", path: `show_${t.key}` } as ActionRef })),
    ...(v.jobs.length ? [listRow({ label: "Does by itself", right: count(v.jobs.length), onPress: { kind: "toggleState", path: "show_jobs" } as ActionRef })] : []),
  ];
  if (!rows.length) return [];
  return [
    listCard(rows),
    ...b.tables.map((t) => when({ truthy: `show_${t.key}` }, col([sectionLabel(t.name), tablePart(bot, t, v.rows[t.key] ?? [], desk)], { gap: 8 }))),
    ...(v.jobs.length ? [when({ truthy: "show_jobs" }, col([sectionLabel("Does by itself"), jobsPart(ctx, bot, v.jobs)], { gap: 8 }))] : []),
  ];
}

export function madePage(ctx: BotsCtx, bot: MadePageBot, v: MadeView, linked: Array<{ id: string; name: string; status?: string; connected?: boolean }> = []): ScreenResponse {
  const b = v.blueprint!;
  const look = lookOf(bot.slug, bot.colour);
  const desk = ctx.client === "desktop";
  const justMade = ctx.params.made === "1";
  const undo: ActionRef = call("DELETE", `/v1/bots/${enc(bot.slug)}`, undefined, { ok: seq(toast(`${bot.name} is gone`), back()), fail: toast("Couldn't undo that.", true) });
  const numbers = v.numbers.length
    ? grid(v.numbers.map((n) => card([text(n.money ? money(n.value) : n.value.toLocaleString("en-IN"), { size: 24, weight: 700, lineHeight: 28 }), meta(n.label, { size: 12 })], { gap: 2, padding: 14 })), desk ? Math.min(4, v.numbers.length) : 2, 10)
    : null;
  const needs = needsPart(v, linked);
  const state: Record<string, unknown> = {};
  for (const j of v.jobs) state[`job_${j.key}`] = j.on;
  if (v.jobs.length) state.show_jobs = false;
  for (const t of b.tables) { state[`show_${t.key}`] = false; state[`adding_${t.key}`] = false; for (const f of t.fields) state[statePath(t, f)] = f.type === "yesno" ? false : ""; }
  const body: Node[] = [
    // ITS BLIP, standing on a little stage and playing its own moment (its work one while a job is running), where the build
    // draws him; else its avatar in the neutral grey.
    canBuddy(ctx)
      ? row([
        botBuddy({
          kind: "custom", color: look.color, life: `made.${bot.slug}`, width: desk ? 120 : 96, height: desk ? 124 : 108, size: desk ? 72 : 64, state: "idle",
          avatar: b.look?.avatar ?? "blip", ...botMoment(ctx, b.look?.moment ?? "juggle", "loop"),
        }),
        col([text(bot.name, { size: 20, weight: 700, lineHeight: 26 }), meta(bot.purpose, { size: 13, lines: 3 })], { gap: 2, flexShrink: 1, minWidth: 0, flexGrow: 1 }),
      ], { gap: 12, alignItems: "center" })
      : row([botAvatar(look, 44), col([text(bot.name, { size: 20, weight: 700, lineHeight: 26 }), meta(bot.purpose, { size: 13, lines: 2 })], { gap: 2, flexShrink: 1, minWidth: 0, flexGrow: 1 })], { gap: 12, alignItems: "center" }),
    ...(justMade ? [card([row([
      text(`${bot.name} is ready`, { size: 15, weight: 600, style: { flexGrow: 1, flexShrink: 1 } }),
      button("Undo", undo, { kind: "secondary", size: "md" }),
    ], { gap: 10, alignItems: "center" })], { padding: 14 })] : []),
    ...(needs ? [needs] : []),
    ...(numbers ? [numbers] : []),
    ...foldedPart(ctx, bot, v, desk),
    row([button("Rules and settings", open(SCREENS.edit, { slug: bot.slug }), { kind: "quiet", size: "md" })], { justifyContent: "center" }),
  ];
  const ask = button(`Ask ${bot.name}`, open(SCREENS.chat, { slug: bot.slug }), { kind: "primary", size: "lg", wide: true });
  return page(ctx, { back: true, title: bot.name, nav: bot.slug, state, gap: 18, ...(desk ? { maxWidth: 760 } : {}), body, footer: [ask] });
}
