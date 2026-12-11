/**
 * YOUR BOOK (You › Your book; routes/bots/botsYouBook.ts, src/book, docs/book.md): what you told X0 to keep, by kind, read back exactly.
 *
 *   bots.you.book         what you are owed and owe, what is coming up, and a tile for each kind with how many are kept
 *   bots.you.book.kind    one kind (params: kind): money is one row for each person with their balance; the rest are the entries,
 *                         each with Done / Back (things and promises) and Forget on a tap
 *   bots.you.book.person  one person (params: who): their balance, then everything kept about them, newest first
 *
 * Every figure here is the server's (worked out by code from the entries); nothing on this screen adds anything up but the
 * rows' own words. Money is drawn with the same function the bots use, so a total reads alike everywhere.
 */
import type { ActionRef, ActionSpec, Node, ScreenResponse } from "../../../../../../shared/types/sdui.js";
import { type BotsCtx, C, button, call, col, grid, grow, icon, listCard, listRow, meta, open, page, row, sectionLabel, seq, text, when } from "../../kit.js";
import { screen, type BotsScreen } from "../../registry.js";
import { SCREENS } from "../../ids.js";
import type { IconName } from "../../glyphs.js";
import { BOOK_KINDS, money, type Balance, type BookEntry, type BookKind, type BookOverview } from "../../../../book/index.js";
import { oops, plural, refresh, toast } from "./parts.js";

export const BOOK_API = "/v1/bots/you/book";

export interface KindView { kind: BookKind; entries: BookEntry[]; balances?: Balance[] }
export interface PersonView { person: string; who: string; entries: BookEntry[]; balances: Balance[] }

const NAMES: Record<BookKind, string> = {
  money: "Money", thing: "Things lent", date: "Dates", promise: "Promises", where: "Where things are", person: "People", note: "Notes",
};
const ICON: Record<BookKind, IconName> = {
  money: "rupee", thing: "swap", date: "calendar", promise: "check", where: "pin", person: "person", note: "notes",
};
const EMPTY_KIND: Record<BookKind, string> = {
  money: "No money kept yet. Tell X0 \"Rahul owes me 500\".",
  thing: "Nothing lent or borrowed yet. Tell X0 \"Amit has my Kindle\".",
  date: "No dates yet. Tell X0 \"Riya's birthday is 14 March\".",
  promise: "No promises yet. Tell X0 \"I promised Dad I'd call on Sunday\".",
  where: "Nothing kept yet. Tell X0 \"the passport is in the blue drawer\".",
  person: "Nothing about anyone yet. Tell X0 \"Riya is allergic to peanuts\".",
  note: "No notes yet. Tell X0 what to keep.",
};
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const isKind = (k: unknown): k is BookKind => typeof k === "string" && (BOOK_KINDS as readonly string[]).includes(k);
const kindParam = (v: unknown): BookKind => (isKind(v) ? v : "note");
const tz = (ctx: BotsCtx) => `tz=${Math.round(ctx.tzOffsetMinutes)}`;

/** "14 Mar" for a yearly one ("--03-14"), "14 Mar 2027" for one with a year; "" when it is no day. */
export function dayText(day: string | null): string {
  const m = day ? /^(?:(\d{4})|-)-(\d{2})-(\d{2})$/.exec(day) : null;
  if (!m) return "";
  const month = MONTHS[Number(m[2]) - 1];
  return month ? `${Number(m[3])} ${month}${m[1] ? ` ${m[1]}` : ""}` : "";
}

/** "Rahul owes you ₹1,200", "you owe Amit ₹500", "square with Riya": the one line a balance says. */
export function balanceLine(b: Balance, withName = true): string {
  if (b.owed > 0) return withName ? `${b.person} owes you ${money(b.owed, b.currency)}` : `Owes you ${money(b.owed, b.currency)}`;
  if (b.owed < 0) return withName ? `You owe ${b.person} ${money(-b.owed, b.currency)}` : `You owe ${money(-b.owed, b.currency)}`;
  return withName ? `Square with ${b.person}` : "All square";
}

/** "in 3 days", "today", "tomorrow". */
const inDays = (n: number) => (n <= 0 ? "today" : n === 1 ? "tomorrow" : `in ${n} days`);

/** The top of the hub: what you are owed and what you owe, per currency. Tap: the money list. */
function moneyCard(d: BookOverview): Node | null {
  if (!d.money.length) return null;
  const lines = d.money.map((m) => [m.toYou ? `Owed to you ${money(m.toYou, m.currency)}` : "", m.youOwe ? `You owe ${money(m.youOwe, m.currency)}` : ""].filter(Boolean).join(" · ") || `Square in ${m.currency}`);
  return col([
    row([icon("rupee", { size: 18 }), text("Money", { size: 13, weight: 600, color: C.meta }), grow(), icon("chevron", { size: 16, color: C.meta })], { gap: 8, alignItems: "center" }),
    ...lines.map((l) => text(l, { size: 18, weight: 700, lineHeight: 24 })),
  ], { gap: 6, padding: 16, borderRadius: 18, borderWidth: 1, borderColor: C.line, backgroundColor: C.paper }, open(SCREENS.youBookKind, { kind: "money" }));
}

function tile(kind: BookKind, count: number): Node {
  return col([
    row([icon(ICON[kind], { size: 18 }), grow(), count ? meta(String(count), { size: 12 }) : col([])], { alignItems: "center" }),
    text(NAMES[kind], { size: 15, weight: 600, lineHeight: 20, lines: 1 }),
  ], { gap: 12, padding: 14, borderRadius: 18, borderWidth: 1, borderColor: C.line, backgroundColor: C.paper, minHeight: 92 }, open(SCREENS.youBookKind, { kind }));
}

function hub(ctx: BotsCtx, d: BookOverview | undefined): ScreenResponse {
  const desk = ctx.client === "desktop";
  const empty = !d || d.total === 0;
  const card = d ? moneyCard(d) : null;
  return page(ctx, {
    back: true, nav: "you", title: "Your book", gap: 18, ...(desk ? { maxWidth: 760 } : {}),
    body: [
      col([
        text("Your book", { size: desk ? 28 : 24, weight: 700, tracking: -0.4, lineHeight: desk ? 34 : 30 }),
        meta(empty ? "What you tell X0 to keep, read back exactly. Only you see it." : `${plural(d.total, "thing")} kept, read back exactly. Only you see it.`, { size: 13 }),
      ], { gap: 4 }),
      ...(empty ? [col([
        text("Nothing kept yet", { size: 15, weight: 600, lineHeight: 20 }),
        meta("Tell X0 things to keep — \"Rahul owes me 500\", \"Amit has my Kindle\", \"Riya's birthday is 14 March\" — and ask about them any time.", { size: 13, lineHeight: 18 }),
      ], { gap: 4, padding: 16, borderRadius: 16, backgroundColor: C.surface })] : []),
      ...(card ? [card] : []),
      ...(d && d.soon.length ? [listCard(d.soon.map((s) => listRow({
        label: s.entry.what, sub: [dayText(s.entry.day), s.entry.person ?? ""].filter(Boolean).join(" · "), value: inDays(s.inDays),
        onPress: s.entry.who ? open(SCREENS.youBookPerson, { who: s.entry.who }) : open(SCREENS.youBookKind, { kind: "date" }),
      })), { title: "Coming up" })] : []),
      grid(BOOK_KINDS.map((k) => tile(k, d?.counts[k] ?? 0)), desk ? 4 : 2, 10),
    ],
  });
}

// ===================================================================== one entry

const forgetCall = (e: BookEntry): ActionRef =>
  call("DELETE", `${BOOK_API}/entry/${e.id}`, {}, { ok: seq(toast("Forgotten"), { kind: "setState", path: "pick", value: "" } as ActionSpec, refresh), fail: oops("forget that") });

const doneCall = (e: BookEntry, ctx: BotsCtx): ActionRef =>
  call("PUT", `${BOOK_API}/entry/${e.id}`, { done: !e.done, tz: Math.round(ctx.tzOffsetMinutes) }, { ok: seq(toast(e.done ? "Back in your book" : "Marked done"), refresh), fail: oops("change that") });

/** Title and line of an entry, in their words. */
function entryWords(e: BookEntry): { title: string; sub: string } {
  const title = e.kind === "money" ? e.what || e.person || "Money" : e.what || e.person || e.place || NAMES[e.kind];
  const way = e.kind === "money" && e.amount !== null && e.currency
    ? `${e.amount > 0 ? "Gave" : "Got"} ${money(Math.abs(e.amount), e.currency)}${e.person ? ` · ${e.person}` : ""}`
    : e.kind === "thing" ? [e.way === "borrowed" ? "Borrowed" : "Lent", e.person ?? ""].filter(Boolean).join(" · ")
    : e.kind === "promise" ? [e.way === "theirs" ? "Promised to you" : "You promised", e.person ?? ""].filter(Boolean).join(" · ")
    : e.person ?? "";
  const sub = [way, e.place ? `At ${e.place}` : "", dayText(e.day) ? (e.kind === "date" ? dayText(e.day) + (e.yearly ? ", every year" : "") : `By ${dayText(e.day)}`) : "", e.done ? "Done" : ""].filter(Boolean).join(" · ");
  return { title: e.person && e.kind === "person" && !e.what.toLowerCase().includes(e.person.toLowerCase()) ? `${e.person}: ${e.what}` : title, sub };
}

/** A row that opens its actions on a tap: Done or Back for things and promises, and Forget (twice, as a line in Your space does). */
function entryRow(ctx: BotsCtx, e: BookEntry): Node {
  const { title, sub } = entryWords(e);
  const tap = { kind: "condition", if: { eq: ["pick", e.id] }, then: { kind: "setState", path: "pick", value: "" }, else: seq({ kind: "setState", path: "pick", value: e.id } as ActionSpec, { kind: "setState", path: "sure", value: "" } as ActionSpec) } as ActionSpec;
  const forget: ActionRef = {
    kind: "condition", if: { eq: ["sure", e.id] }, then: forgetCall(e),
    else: seq({ kind: "setState", path: "sure", value: e.id } as ActionSpec, toast("Tap Forget again to forget it")),
  } as ActionSpec;
  const doneable = e.kind === "thing" || e.kind === "promise";
  return col([
    row([
      col([text(title, { size: 15, lineHeight: 20, ...(e.done ? { color: C.meta } : {}) }), ...(sub ? [meta(sub, { size: 12 })] : [])], { gap: 2, flexGrow: 1, flexShrink: 1, minWidth: 0 }),
      icon("more", { size: 18, color: C.meta }),
    ], { gap: 12, paddingVertical: 14, paddingHorizontal: 16, alignItems: "center" }, tap),
    when({ eq: ["pick", e.id] }, row([
      ...(doneable ? [button(e.done ? "Back" : e.kind === "thing" ? "Got it back" : "Kept it", doneCall(e, ctx), { kind: "secondary", size: "md" })] : []),
      button("Forget", forget, { kind: "secondary", size: "md" }),
    ], { gap: 8, flexWrap: "wrap", paddingHorizontal: 16, paddingBottom: 14 })),
  ], {});
}

// ===================================================================== one kind

function balanceRow(b: Balance): Node {
  return listRow({
    label: b.person, sub: plural(b.count, "entry", "entries"), value: b.owed > 0 ? `owes you ${money(b.owed, b.currency)}` : b.owed < 0 ? `you owe ${money(-b.owed, b.currency)}` : "square",
    onPress: open(SCREENS.youBookPerson, { who: b.who }),
  });
}

function kindPage(ctx: BotsCtx, v: KindView | undefined): ScreenResponse {
  const kind = v?.kind ?? kindParam(ctx.params.kind);
  const desk = ctx.client === "desktop";
  const entries = v?.entries ?? [];
  // Money is read by person: the balances come from the server; a person with only settled movements still shows, as square.
  const owing = (v?.balances ?? []).slice().sort((a, b) => Math.abs(b.owed) - Math.abs(a.owed) || b.last - a.last);
  const list: Node[] = kind === "money"
    ? (owing.length ? [listCard(owing.map(balanceRow))] : [])
    : (entries.length ? [listCard(entries.map((e) => entryRow(ctx, e)))] : []);
  return page(ctx, {
    back: true, nav: "you", title: NAMES[kind], gap: 18, ...(desk ? { maxWidth: 760 } : {}),
    state: { pick: "", sure: "" },
    body: [
      row([
        icon(ICON[kind], { size: 20 }),
        text(NAMES[kind], { size: 22, weight: 700, tracking: -0.4, lineHeight: 28 }),
      ], { gap: 12, alignItems: "center" }),
      ...(list.length ? list : [meta(EMPTY_KIND[kind], { size: 13, lineHeight: 18 })]),
    ],
  });
}

// ===================================================================== one person

function personPage(ctx: BotsCtx, v: PersonView | undefined): ScreenResponse {
  const desk = ctx.client === "desktop";
  const name = v?.person ?? String(ctx.params.who ?? "");
  const entries = v?.entries ?? [];
  return page(ctx, {
    back: true, nav: "you", title: name || "Your book", gap: 18, ...(desk ? { maxWidth: 760 } : {}),
    state: { pick: "", sure: "" },
    body: [
      row([icon("person", { size: 20 }), text(name, { size: 22, weight: 700, tracking: -0.4, lineHeight: 28 })], { gap: 12, alignItems: "center" }),
      ...(v?.balances.length ? [col(v.balances.map((b) => text(balanceLine(b, false), { size: 18, weight: 700, lineHeight: 24 })), { gap: 4 })] : []),
      ...(entries.length ? [col([sectionLabel("Everything kept"), listCard(entries.map((e) => entryRow(ctx, e)))], { gap: 8 })] : [meta("Nothing kept about them any more.", { size: 13 })]),
    ],
  });
}

export const bookScreens: BotsScreen[] = [
  screen<BookOverview>({
    id: SCREENS.youBook,
    load: (ctx, deps) => deps.api<BookOverview>("GET", `${BOOK_API}?${tz(ctx)}`),
    build: hub,
  }),
  screen<KindView>({
    id: SCREENS.youBookKind,
    load: (ctx, deps) => deps.api<KindView>("GET", `${BOOK_API}/kind/${encodeURIComponent(kindParam(ctx.params.kind))}`),
    build: kindPage,
  }),
  screen<PersonView>({
    id: SCREENS.youBookPerson,
    load: (ctx, deps) => deps.api<PersonView>("GET", `${BOOK_API}/person/${encodeURIComponent(String(ctx.params.who ?? ""))}`),
    build: personPage,
  }),
];
