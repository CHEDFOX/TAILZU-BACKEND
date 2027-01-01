/**
 * A TASK FOR X0 TO DO ON A SITE, sealed for the person it is for (docs/site-act.md).
 *
 *   sealTask(o)          { id, task, site… } signed with the server's key, small enough to sit on a button in the chat
 *   sealNext(t, came)    the one after it, once it is done, with what it came to
 *   openTask(t, userId)  read back, only for its owner and only while it is fresh
 *
 * It says WHAT is wanted, never how: the steps are worked out one at a time from the page itself (service.ts). Nothing happens
 * until the person opens it.
 */
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { getConfig } from "../../config.js";
import { hostOf, siteOf } from "../gate.js";

export interface SiteTask {
  id: string;
  userId: string;
  site: string;
  /** The whole of what they want done there, in words. */
  task: string;
  /** Where to start, on the site. Its home when absent. */
  url?: string;
  /** Which of their accounts there (sites/accounts.ts), where they said one. None: the one in use. */
  account?: string;
  /** What is to be done after it, on other sites (or this one again), in order: each starts by itself when the one before is done. */
  next?: NextTask[];
  /** What the ones before it came to, for this one to work from. Words a site wrote among them: data. */
  from?: string;
  /** Whose thread hears how it went ("talk", or a made bot's), and what that bot is called. None: nobody is told in a chat. */
  bot?: { slug: string; name: string };
  exp: number;
}

export interface NextTask { site: string; task: string; account?: string }

export const TASK_MAX = 900;
/** After the first, and the longest each may be. */
export const NEXT_MAX = 3, NEXT_TASK_MAX = 500;
const FROM_MAX = 1200;
/** The longest sealed one there can be: every part at its longest, in a script of three bytes a letter. */
export const TOKEN_MAX = 18_000;
const TTL_MS = 6 * 60 * 60_000;
/** One a job made (src/errands) waits for its tap as long as the job does: a day, and the run itself. */
const WAITS_MS = 30 * 60 * 60_000;

/** The address a bot's answer carries for its button; turnActions (screens/bots/parts.ts) opens the task's screen with it. */
export const SITE_ACT_SCHEME = "x0-act:";

function key(): string | null {
  try { return getConfig().CONNECTOR_TOKEN_KEY || null; } catch { return null; }
}
const sig = (body: string, k: string): string => createHmac("sha256", k).update(`x0-site-task-v1\n${body}`).digest("base64url").slice(0, 43);
const clean = (s: unknown, n: number): string => (typeof s === "string" ? s.replace(/\s+/g, " ").trim().slice(0, n) : "");

/** Is this address an https page of the site? */
export function onSite(url: string, site: string): boolean {
  const h = hostOf(url);
  return /^https:/i.test(url) && !!h && (h === site || h.endsWith(`.${site}`));
}

const accountOf = (v: unknown): { account?: string } => (typeof v === "string" && /^[0-9a-f-]{36}$/.test(v) ? { account: v } : {});

export function sealTask(o: { userId: string; site: string; task: string; url?: string; bot?: { slug: string; name: string }; id?: string; now?: number; account?: string; next?: readonly NextTask[]; from?: string; /** Made by a job, with nobody there to tap it at once. */ waits?: boolean }):
  { ok: true; token: string; task: SiteTask } | { ok: false; error: string } {
  const k = key();
  if (!k) return { ok: false, error: "Doing things on a site isn't set up on this server." };
  const task = clean(o.task, TASK_MAX);
  if (task.length < 3) return { ok: false, error: "Say what to do there." };
  const site = siteOf(o.site);
  const next = (o.next ?? []).slice(0, NEXT_MAX).map((n) => ({ site: siteOf(n.site), task: clean(n.task, NEXT_TASK_MAX), ...accountOf(n.account) }));
  if (next.some((n) => !n.site || n.task.length < 3)) return { ok: false, error: "Say what to do on each site." };
  const t: SiteTask = {
    id: o.id ?? randomUUID(), userId: o.userId, site, task,
    ...(o.url && onSite(o.url, site) ? { url: o.url.slice(0, 600) } : {}),
    ...accountOf(o.account), ...(next.length ? { next } : {}), ...(o.from ? { from: clean(o.from, FROM_MAX) } : {}),
    ...(o.bot ? { bot: { slug: clean(o.bot.slug, 60), name: clean(o.bot.name, 60) } } : {}),
    exp: (o.now ?? Date.now()) + (o.waits ? WAITS_MS : TTL_MS),
  };
  const body = Buffer.from(JSON.stringify(t), "utf8").toString("base64url");
  return { ok: true, token: `${body}.${sig(body, k)}`, task: t };
}

/** The one after this one, sealed with what this one came to. Null when nothing comes after. */
export function sealNext(t: SiteTask, came: string, now?: number): { token: string; site: string } | null {
  const [n, ...rest] = t.next ?? [];
  if (!n) return null;
  const from = [t.from, `On ${t.site}: ${came}`].filter(Boolean).join(" ").slice(-FROM_MAX);
  const s = sealTask({ userId: t.userId, ...n, next: rest, from, ...(t.bot ? { bot: t.bot } : {}), id: `${t.id.replace(/~\d$/, "")}~${NEXT_MAX - rest.length}`, ...(now ? { now } : {}) });
  return s.ok ? { token: s.token, site: s.task.site } : null;
}

export function openTask(token: unknown, userId: string, now = Date.now()): SiteTask | null {
  const k = key();
  if (!k || typeof token !== "string" || token.length > TOKEN_MAX) return null;
  const [body, s] = token.split(".");
  if (!body || !s) return null;
  const want = Buffer.from(sig(body, k)), got = Buffer.from(s);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  try {
    const t = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as SiteTask;
    return t.userId === userId && t.exp > now && typeof t.task === "string" && typeof t.site === "string" ? t : null;
  } catch { return null; }
}
