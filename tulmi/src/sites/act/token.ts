/**
 * A TASK FOR X0 TO DO ON A SITE, sealed for the person it is for (docs/site-act.md).
 *
 *   sealTask(o)          { id, task, site… } signed with the server's key, small enough to sit on a button in the chat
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
  /** Whose thread hears how it went ("talk", or a made bot's), and what that bot is called. None: nobody is told in a chat. */
  bot?: { slug: string; name: string };
  exp: number;
}

export const TASK_MAX = 900;
const TTL_MS = 6 * 60 * 60_000;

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

export function sealTask(o: { userId: string; site: string; task: string; url?: string; bot?: { slug: string; name: string }; id?: string; now?: number }):
  { ok: true; token: string; task: SiteTask } | { ok: false; error: string } {
  const k = key();
  if (!k) return { ok: false, error: "Doing things on a site isn't set up on this server." };
  const task = clean(o.task, TASK_MAX);
  if (task.length < 3) return { ok: false, error: "Say what to do there." };
  const site = siteOf(o.site);
  const t: SiteTask = {
    id: o.id ?? randomUUID(), userId: o.userId, site, task,
    ...(o.url && onSite(o.url, site) ? { url: o.url.slice(0, 600) } : {}),
    ...(o.bot ? { bot: { slug: clean(o.bot.slug, 60), name: clean(o.bot.name, 60) } } : {}),
    exp: (o.now ?? Date.now()) + TTL_MS,
  };
  const body = Buffer.from(JSON.stringify(t), "utf8").toString("base64url");
  return { ok: true, token: `${body}.${sig(body, k)}`, task: t };
}

export function openTask(token: unknown, userId: string, now = Date.now()): SiteTask | null {
  const k = key();
  if (!k || typeof token !== "string" || token.length > 8000) return null;
  const [body, s] = token.split(".");
  if (!body || !s) return null;
  const want = Buffer.from(sig(body, k)), got = Buffer.from(s);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  try {
    const t = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as SiteTask;
    return t.userId === userId && t.exp > now && typeof t.task === "string" && typeof t.site === "string" ? t : null;
  } catch { return null; }
}
