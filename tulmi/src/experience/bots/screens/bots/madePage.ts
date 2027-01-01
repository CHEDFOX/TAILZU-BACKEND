/**
 * A MADE BOT'S PAGE, DRAWN FROM ITS BLUEPRINT (src/bots/blueprint): whatever kind of bot it is, its page fits it.
 *
 *   its numbers     the metrics, worked out from its rows now
 *   its tables      each with an Add form built from its fields (a choice is chips, yes/no is two chips) and its newest rows
 *   its jobs        what it does by itself, when, how its last run went, and a switch to pause it; each opens its own page (jobPage.ts)
 *   found lately    what its checks came upon, the newest first
 *   where it works  its apps, sites and pages, and what it may do there; an app not connected yet has its Connect; one more is a line typed in
 *   just made       a line of what it said about itself, and Undo
 *
 * Every write goes through the bot's routes (routes/bots/bots.ts), which hold to the same checks as its tools.
 */
import type { ActionRef, Node, ScreenResponse } from "../../../../../../shared/types/sdui.js";
import { type BotsCtx, C, back, botAvatar, botBuddy, botMoment, canBuddy, button, call, card, chip, col, grid, labelled, listCard, listRow, meta, open, page, row, SCREENS, sectionLabel, seq, switchMark, text, when } from "../../kit.js";
import { field, inputBox, lookOf, refresh, setState, toast } from "./parts.js";
import type { MadeView } from "../../../../bots/service.js";
import { sourceOf, sourceWords, type Connection, type Field, type Table } from "../../../../bots/blueprint/types.js";
import { wholeSite } from "../../../../bots/blueprint/pages.js";
import { pagesWords } from "../../../../bots/blueprint/words.js";

export interface MadePageBot { slug: string; name: string; colour: string; purpose: string }

const enc = encodeURIComponent;
const money = (n: number): string => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const statePath = (t: Table, f: Field): string => `n_${t.key}_${f.key}`;

function valueWords(f: Field, v: unknown): string {
  if (v === null || v === undefined || v === "") return "";
  if (f.type === "money") return money(Number(v));
  if (f.type === "yesno") return v ? `${f.label}: yes` : "";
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
      sub: t.fields.filter((f) => f.key !== t.title).map((f) => (f.type === "yesno" ? valueWords(f, r.data[f.key]) : valueWords(f, r.data[f.key]) ? `${f.label} ${valueWords(f, r.data[f.key])}` : "")).filter(Boolean).slice(0, 3).join(" · "),
      right: text("Remove", { size: 13, color: C.meta }),
      chevron: false,
      onPress: call("DELETE", `/v1/bots/${enc(bot.slug)}/rows/${enc(r.id)}`, undefined, { ok: seq(toast("Removed"), refresh), fail: toast("Couldn't remove that.", true) }),
    })))
    : meta(`Nothing in ${t.name} yet. Add one here, or tell ${bot.name} in its chat.`, { size: 13, color: C.idle });
  return col([sectionLabel(`${t.name} · ${rows.length}`), addForm(bot, t, desk), list], { gap: 8 });
}

function jobsPart(ctx: BotsCtx, bot: MadePageBot, v: MadeView): Node {
  const jobs = v.jobs;
  return col([
    sectionLabel("What it does by itself"),
    ...(jobs.length ? [listCard(jobs.map((j) => {
      const path = `job_${j.key}`;
      const last = j.paused || (j.last ? `Last: ${j.last.words}${j.last.status === "failed" ? " · didn't work" : j.last.status === "needs" ? " · needs you" : ""}` : j.next ? `Next: ${j.next}` : "");
      // The switch pauses it; its words are the way to everything else about it. Side by side: one press never sits inside another.
      return row([
        labelled(col([
          text(j.name, { size: 15, weight: 400, lineHeight: 20 }),
          meta([j.when[0]!.toUpperCase() + j.when.slice(1), last].filter(Boolean).join(" · "), { size: 12 }),
        ], { gap: 2, flexGrow: 1, flexShrink: 1, minWidth: 0, paddingVertical: 14 }, open(SCREENS.job, { slug: bot.slug, job: j.key })), `${j.name}, change it`),
        labelled({ ...switchMark(path), on: { onPress: seq({ kind: "toggleState", path }, call("PUT", `/v1/bots/${enc(bot.slug)}/jobs/${enc(j.key)}`, { on: `$state.${path}`, tz: ctx.tzOffsetMinutes }, { ok: refresh, fail: seq({ kind: "toggleState", path }, toast("Couldn't change that.", true)) })) } } as Node, `${j.name}, on or off`),
      ], { gap: 12, minHeight: 48, paddingHorizontal: 16 });
    }))] : []),
    ...(v.thinking ? [meta("X0 is working out the best way to do these. They run as they are meanwhile.", { size: 12 })] : []),
    row([button("Add a job", open(SCREENS.job, { slug: bot.slug, job: "new" }), { kind: "secondary", size: "md", icon: "plus" })]),
  ], { gap: 8 });
}

/** What X0 took them to want and what it took for granted instead of asking: read, never filled in. */
function knownPart(bot: MadePageBot, v: MadeView): Node | null {
  const s = v.blueprint?.study;
  if (!s?.understood) return null;
  return col([
    sectionLabel("What it goes by"),
    card([
      text(s.understood, { size: 14, lineHeight: 20 }),
      ...s.assumed.map((x) => meta(`• ${x}`, { size: 13, lines: 3 })),
      meta(`Not what you meant? Say so to ${bot.name}.`, { size: 12, color: C.idle }),
    ], { gap: 6, padding: 14 }),
  ], { gap: 8 });
}

function foundPart(v: MadeView): Node | null {
  if (!v.finds.length) return null;
  return col([
    sectionLabel("Found lately"),
    listCard(v.finds.slice(0, 6).map((f) => col([
      meta([f.words, f.job].filter(Boolean).join(" · "), { size: 12 }),
      text(f.text, { size: 14, lineHeight: 20, lines: 6 }),
    ], { gap: 4, paddingVertical: 12, paddingHorizontal: 14 }))),
  ], { gap: 8 });
}

/** What it works with, one taken away with a tap, and one more given: a site they are signed in to, an app, or any page typed in. */
function wherePart(ctx: BotsCtx, bot: MadePageBot, v: MadeView, linked: Array<{ id: string; name: string; status?: string; connected?: boolean }>): Node {
  const b = v.blueprint!, path = `/v1/bots/${enc(bot.slug)}/where`;
  const give = (to: unknown): ActionRef => call("POST", path, { to, tz: ctx.tzOffsetMinutes }, { ok: seq(setState("where", ""), toast("Added"), refresh), fail: toast("Couldn't add that. Type a page like mysite.com/prices.", true) });
  const drop = (c: Connection): ActionRef => call("POST", path, { from: sourceOf(c), tz: ctx.tzOffsetMinutes }, { ok: seq(toast("Removed"), refresh), fail: toast("Couldn't remove that.", true) });
  const gone = (c: Connection): Node => labelled(row([text("Remove", { size: 13, color: C.meta })], { paddingVertical: 8 }, drop(c)), `Remove ${sourceWords(sourceOf(c))}`);
  return col([
    sectionLabel("Where it works"),
    ...(b.connections.length ? [listCard(b.connections.map((c) => {
      if (c.kind === "page") return listRow({ label: sourceWords(c.url), sub: !wholeSite(c.url) ? "Looks at this page" : v.pages[c.url] ? `Looks at ${pagesWords(c.url, v.pages[c.url]!)}` : "Finds the pages that matter by itself", right: gone(c), chevron: false });
      if (c.kind === "site") return listRow({ label: c.site, sub: c.may === "act" ? "Reads it as you, and gets steps ready for you to start" : "Reads it as you", right: gone(c), chevron: false });
      const l = linked.find((x) => x.id === c.id);
      const on = l ? (l.connected ?? l.status === "connected") : false;
      return listRow({
        label: l?.name ?? c.id, sub: `${c.may === "change" ? "Reads and changes things, asking you first" : "Reads it"}${on ? "" : " · not connected yet"}`,
        ...(on ? { right: gone(c), chevron: false } : { right: text("Connect", { size: 14, weight: 600 }), onPress: open(SCREENS.appConnect, { id: c.id }) }),
      });
    }))] : []),
    inputBox([field("made-where", "where", "Add a site, like mysite.com"), when({ truthy: "where" }, button("Add", give("$state.where"), { kind: "secondary", size: "md" }))]),
    ...(v.offers.length ? [row(v.offers.slice(0, 6).map((o) => chip(`+ ${o.name}`, { dashed: true, onPress: give(o.source) })), { gap: 8, flexWrap: "wrap" })] : []),
  ], { gap: 8 });
}

export function madePage(ctx: BotsCtx, bot: MadePageBot, v: MadeView, linked: Array<{ id: string; name: string; status?: string; connected?: boolean }> = []): ScreenResponse {
  const b = v.blueprint!;
  const look = lookOf(bot.slug, bot.colour);
  const desk = ctx.client === "desktop";
  const justMade = ctx.params.made === "1";
  // What it said about itself when it was made: a list from the make answer, or lines.
  const saidRaw = ctx.params.said as unknown;
  const said = Array.isArray(saidRaw) ? saidRaw.filter((x) => typeof x === "string").join("\n") : typeof saidRaw === "string" ? saidRaw : "";
  const undo: ActionRef = call("DELETE", `/v1/bots/${enc(bot.slug)}`, undefined, { ok: seq(toast(`${bot.name} is gone`), back()), fail: toast("Couldn't undo that.", true) });
  const numbers = v.numbers.length
    ? grid(v.numbers.map((n) => card([text(n.money ? money(n.value) : n.value.toLocaleString("en-IN"), { size: 24, weight: 700, lineHeight: 28 }), meta(n.label, { size: 12 })], { gap: 2, padding: 14 })), desk ? Math.min(4, v.numbers.length) : 2, 10)
    : null;
  const state: Record<string, unknown> = { where: "" };
  for (const j of v.jobs) state[`job_${j.key}`] = j.on;
  for (const t of b.tables) { state[`adding_${t.key}`] = false; for (const f of t.fields) state[statePath(t, f)] = f.type === "yesno" ? false : ""; }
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
    ...(justMade ? [card([
      text(`${bot.name} is ready`, { size: 15, weight: 600 }),
      // Its own lines, but not "Made it.": the title just said so.
      ...(said ? said.split("\n").filter((l) => l && !/^Made /.test(l)).slice(0, 6).map((l) => meta(l, { size: 13 })) : []),
      row([button("Undo", undo, { kind: "secondary", size: "md" })], { gap: 8 }),
    ], { gap: 8 })] : []),
    ...(numbers ? [numbers] : []),
    ...b.tables.map((t) => tablePart(bot, t, v.rows[t.key] ?? [], desk)),
    jobsPart(ctx, bot, v),
    ...(knownPart(bot, v) ? [knownPart(bot, v)!] : []),
    ...(foundPart(v) ? [foundPart(v)!] : []),
    wherePart(ctx, bot, v, linked),
    // In Xobe's chat it is asked right there, by name.
    ...(ctx.inChat ? [] : [button(`Ask ${bot.name}`, open(SCREENS.chat, { slug: bot.slug }), { kind: "primary", size: "lg", wide: true })]),
    row([button("Rules and settings", open(SCREENS.edit, { slug: bot.slug }), { kind: "quiet", size: "md" })], { justifyContent: "center" }),
  ];
  // Drawn again once its jobs are worked out.
  return page(ctx, { back: true, title: bot.name, nav: bot.slug, state, gap: 18, ...(v.thinking ? { live: ["routines"] } : {}), ...(desk ? { maxWidth: 980 } : {}), body });
}
