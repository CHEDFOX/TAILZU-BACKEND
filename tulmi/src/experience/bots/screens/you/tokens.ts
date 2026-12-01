/**
 * TOKENS, ON THE USAGE PAGE (usage/tokens.ts, docs/tokens.md): how many tokens the person's use took, and where they went.
 *
 *   tokensCard(ctx, t)          on Usage: today and this month, the three biggest tasks, "See every task"
 *   bots.usage.tokens           this month's tasks, the biggest first: each a Xode job (by what was asked) or a part of X0 Bot
 *   bots.usage.task (k)         one task: its totals and its requests, the newest first
 *   bots.usage.request (r)      one request: each model call in order, its model, tokens read and written (and of those, cached and thinking)
 *
 * Tokens are counts, not money: the Usage page still shows no amount. Numbers are short (12.4k, 1.2M) in lists and exact on a request.
 */
import type { Node, ScreenResponse } from "../../../../../../shared/types/sdui.js";
import { type BotsCtx, page, row, col, box, text, card, button, meta, notice, sectionLabel, listCard, listRow, divider, open, SCREENS, C } from "../../kit.js";
import { screen, type BotsScreen } from "../../registry.js";

export interface Totals { tokens: number; tokensIn: number; tokensOut: number; calls: number }
export interface TaskSum extends Totals { key: string; label: string; requests: number; lastMs: number }
export interface TokenSummary { today: Totals; month: Totals; tasks: TaskSum[]; capped?: boolean }
interface RequestSum extends Totals { id: string; firstMs: number; lastMs: number; what: string; models: string[] }
interface TaskView { key: string; label: string; total: Totals; requests: RequestSum[] }
interface CallLine { atMs: number; what: string; model: string; tokensIn: number; tokensOut: number; cached: number; reasoning: number }
interface RequestView { id: string; taskKey: string; taskLabel: string; total: Totals; calls: CallLine[] }

type Api = { api<T>(method: "GET" | "POST" | "PUT" | "DELETE", path: string, body?: unknown): Promise<T> };
const tz = (ctx: BotsCtx) => `tz=${Math.round(ctx.tzOffsetMinutes)}`;

export async function loadTokens(ctx: BotsCtx, deps: Api): Promise<TokenSummary | undefined> {
  return deps.api<TokenSummary>("GET", `/v1/you/tokens?${tz(ctx)}`).catch(() => undefined);
}

/** 980, 12.4k, 1.2M: short, for lists. */
export function short(n: number): string {
  if (n < 1000) return String(Math.round(n));
  if (n < 999_500) return `${(n / 1000).toFixed(n < 9_950 ? 1 : 0).replace(/\.0$/, "")}k`;
  return `${(n / 1_000_000).toFixed(n < 10_000_000 ? 1 : 0).replace(/\.0$/, "")}M`;
}
/** 12,408: exact, for one request. */
export const exact = (n: number): string => Math.round(n).toLocaleString("en-US");

/** When, in the person's time: "14:05" today, "3 Dec, 14:05" before. */
function at(ctx: BotsCtx, ms: number): string {
  const d = new Date(ms + ctx.tzOffsetMinutes * 60_000);
  const hm = `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
  const today = new Date(ctx.live.now + ctx.tzOffsetMinutes * 60_000);
  if (d.getUTCFullYear() === today.getUTCFullYear() && d.getUTCMonth() === today.getUTCMonth() && d.getUTCDate() === today.getUTCDate()) return hm;
  return `${d.getUTCDate()} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getUTCMonth()]}, ${hm}`;
}

const openTask = (key: string) => open(SCREENS.usageTask, { k: key });
const openRequest = (id: string) => open(SCREENS.usageRequest, { r: id });

/** Two numbers side by side, big: today and this month. */
function pair(t: TokenSummary): Node {
  const one = (label: string, x: Totals) => col([
    text(short(x.tokens), { size: 28, weight: 600, lineHeight: 32, lines: 1 }),
    meta(label, { size: 12, lines: 1 }),
  ], { gap: 2, flexGrow: 1, flexBasis: 0, minWidth: 0 });
  return row([one("tokens today", t.today), one("tokens this month", t.month)], { gap: 12, alignItems: "flex-start" });
}

const taskRow = (t: TaskSum) => listRow({
  label: t.label, sub: `${t.requests} request${t.requests === 1 ? "" : "s"} · ${t.calls} call${t.calls === 1 ? "" : "s"}`, value: short(t.tokens), chevron: true, onPress: openTask(t.key),
});

// ===================================================================== on the Usage page

export function tokensCard(t: TokenSummary | undefined): Node[] {
  if (!t) return [];
  const top = t.tasks.slice(0, 3);
  return [col([
    sectionLabel("Tokens"),
    card([
      pair(t),
      meta("A token is about four letters of what a model reads or writes for you.", { size: 12, lineHeight: 16, lines: 2 }),
      ...(top.length ? [divider(), ...top.map((x) => box([row([
        text(x.label, { size: 14, lineHeight: 19, lines: 1, style: { flexShrink: 1 } }), row([], { flexGrow: 1 }), meta(short(x.tokens), { size: 13 }),
      ], { gap: 8, minHeight: 26 })], {}, openTask(x.key)))] : []),
      ...(t.tasks.length ? [row([button("See tokens by task", open(SCREENS.usageTokens), { kind: "secondary", size: "md" })])] : []),
    ], { gap: 12, padding: 18 }),
  ], { gap: 8 })];
}

// ===================================================================== the three pages

function shell(ctx: BotsCtx, titleText: string, body: Node[]): ScreenResponse {
  const desk = ctx.client === "desktop";
  return page(ctx, {
    back: true, ...(desk ? { backTitle: "Usage", maxWidth: 760 } : {}), nav: "you", title: titleText, gap: 18,
    body: [text(titleText, { size: desk ? 22 : 24, weight: 600, lineHeight: desk ? 28 : 30 }), ...body],
  });
}

function tasksPage(ctx: BotsCtx, t: TokenSummary | undefined): ScreenResponse {
  if (!t) return shell(ctx, "Tokens", [notice("Your tokens couldn't be read just now. Pull to try again.", { mark: "close" })]);
  return shell(ctx, "Tokens", [
    card([pair(t)], { padding: 18 }),
    t.tasks.length
      ? listCard(t.tasks.map(taskRow), { title: "This month, by task" })
      : notice("No tokens yet this month. Ask a bot something and it shows here."),
    ...(t.capped ? [meta("A very busy month: this counts your most recent use.", { size: 12 })] : []),
  ]);
}

function taskPage(ctx: BotsCtx, v: TaskView | undefined): ScreenResponse {
  if (!v) return shell(ctx, "Task", [notice("No tokens for that this month.", { mark: "close" })]);
  return shell(ctx, v.label, [
    card([
      meta("This month", { size: 12, lines: 1 }),
      // Three of a kind: the same size of number, the label under each on one line, all three starting at the same height.
      row([["total", v.total.tokens], ["read", v.total.tokensIn], ["written", v.total.tokensOut]].map(([label, n]) => col([
        text(short(n as number), { size: 24, weight: 600, lineHeight: 30, lines: 1 }),
        meta(label as string, { size: 12, lines: 1 }),
      ], { gap: 2, flexGrow: 1, flexBasis: 0, minWidth: 0 })), { gap: 12, alignItems: "flex-start" }),
    ], { gap: 8, padding: 18 }),
    listCard(v.requests.slice(0, 60).map((r) => listRow({
      label: r.what, sub: `${at(ctx, r.lastMs)} · ${r.calls} call${r.calls === 1 ? "" : "s"}`, value: short(r.tokens), chevron: true, onPress: openRequest(r.id),
    })), { title: "Requests" }),
    ...(v.requests.length > 60 ? [meta(`And ${v.requests.length - 60} earlier this month.`, { size: 12 })] : []),
  ]);
}

function requestPage(ctx: BotsCtx, v: RequestView | undefined): ScreenResponse {
  if (!v) return shell(ctx, "Request", [notice("That request is not there any more.", { mark: "close" })]);
  return shell(ctx, "Request", [
    card([
      box([meta(v.taskLabel, { size: 12, lines: 1 })], {}, openTask(v.taskKey)),
      text(`${exact(v.total.tokens)} tokens`, { size: 26, weight: 600, lineHeight: 32 }),
      meta(`${exact(v.total.tokensIn)} read · ${exact(v.total.tokensOut)} written · ${v.total.calls} call${v.total.calls === 1 ? "" : "s"}`, { size: 13, lines: 2 }),
    ], { gap: 6, padding: 18 }),
    listCard(v.calls.map((c) => listRow({
      label: c.what,
      sub: [at(ctx, c.atMs), c.model, `${exact(c.tokensIn)} in${c.cached ? ` (${exact(c.cached)} cached)` : ""}`, `${exact(c.tokensOut)} out${c.reasoning ? ` (${exact(c.reasoning)} thinking)` : ""}`].join(" · "),
      value: short(c.tokensIn + c.tokensOut), chevron: false,
    })), { title: "Each model call" }),
    meta("Cached tokens were read again from the model's memory of an earlier call. Thinking tokens are written before the answer.", { size: 12, lineHeight: 16, lines: 3, color: C.meta }),
  ]);
}

export const tokenScreens: BotsScreen[] = [
  screen<{ t?: TokenSummary }>({
    id: SCREENS.usageTokens,
    load: async (ctx, deps) => { const t = await loadTokens(ctx, deps); return t ? { t } : {}; },
    build: (ctx, d) => tasksPage(ctx, d?.t),
  }),
  screen<{ v?: TaskView }>({
    id: SCREENS.usageTask,
    load: async (ctx, deps) => {
      const k = String(ctx.params.k ?? "");
      if (!/^(job|f):[A-Za-z0-9_-]{1,64}$/.test(k)) return {};
      const v = await deps.api<TaskView>("GET", `/v1/you/tokens/task?key=${encodeURIComponent(k)}&${tz(ctx)}`).catch(() => undefined);
      return v ? { v } : {};
    },
    build: (ctx, d) => taskPage(ctx, d?.v),
  }),
  screen<{ v?: RequestView }>({
    id: SCREENS.usageRequest,
    load: async (ctx, deps) => {
      const r = String(ctx.params.r ?? "");
      if (!/^[A-Za-z0-9:_-]{1,120}$/.test(r)) return {};
      const v = await deps.api<RequestView>("GET", `/v1/you/tokens/request?id=${encodeURIComponent(r)}`).catch(() => undefined);
      return v ? { v } : {};
    },
    build: (ctx, d) => requestPage(ctx, d?.v),
  }),
];
