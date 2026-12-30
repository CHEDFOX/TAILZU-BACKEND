/**
 * WHICH PAGES OF A SITE A JOB LOOKS AT, FOUND BY X0 AND NEVER ASKED OF ITS OWNER (docs/made-bots.md "Checks").
 *
 *   pickPages(deps, userId, { job, site, links, most })   the addresses worth looking at each time, for what this job is after
 *
 * A person says a site ("mysite.com"), not its pages. The site's own links say what pages it has, its menus and its footer too, and the
 * role site_pages (tiny tier) picks by NUMBER the ones this job needs, so no address is ever made up. It is asked once, and again when
 * the job is about something else or PICK_KEPT_MS has passed, since sites move (look.ts pagesOf). A model that can't be asked picks
 * nothing yet: the front page alone is looked at, and the next look asks again.
 */
import { z } from "zod";
import type { GatewayDeps } from "../../code/brain/gateway.js";
import { inRequestSpend } from "../../code/brain/spend.js";
import { askJson, oneLine, type CallFn, type ModelCtx } from "../../code/work/model.js";
import { does } from "../../sites/open.js";
import { neutral } from "../prompt.js";

export const PagesReply = z.object({ pages: z.array(z.number().int()).max(40) }).strict();

/** The pages X0 picked on a site for one job: which, when, and a mark of the task they were picked for. */
export interface Picked { urls: string[]; at: number; for: string }
export interface Way { label: string; url: string }
export interface PickAsk { job: { name: string; task: string }; site: string; links: readonly Way[]; most: number }
export type PickPages = (userId: string, o: PickAsk) => Promise<string[] | null>;

/** Besides its front page: on a site anybody can open, and on one opened as them, where every page is one more visit. */
export const PAGES_MOST = { open: 5, signedIn: 2 } as const;
export const PICK_KEPT_MS = 7 * 86_400_000;
/** At least the call's worst case on its tier (tests/call-ceilings.test.ts). */
export const PICK_CAP_PAISE = 36;
export const PICK_MAX_TOKENS = 120;
const WAYS_SHOWN = 60;
const NOT_A_PAGE = /\.(?:pdf|zip|gz|png|jpe?g|gif|svg|webp|ico|mp[34]|mov|dmg|exe|apk|msi|docx?|xlsx?|pptx?|csv|xml|rss|atom|json|css|js|ics)$/i;

const bareHost = (u: URL): string => u.hostname.toLowerCase().replace(/^www\./, "");

/** The site's own pages among its links: each once, none that does something, none that is a file, and not the front page itself. */
export function waysOn(site: string, links: readonly Way[]): Way[] {
  const front = new URL(site), base = bareHost(front), out = new Map<string, Way>();
  for (const l of links) {
    const label = oneLine(l.label, 60);
    let u: URL;
    try { u = new URL(l.url); } catch { continue; }
    if (!label || (u.protocol !== "https:" && u.protocol !== "http:") || u.username || u.password) continue;
    const host = bareHost(u);
    if (host !== base && !host.endsWith(`.${base}`)) continue;
    u.protocol = "https:";
    u.hash = "";
    if ((host === base && u.pathname === "/" && !u.search) || NOT_A_PAGE.test(u.pathname) || u.href.length > 400 || does(u.href)) continue;
    const k = `${host}${u.pathname.replace(/\/$/, "")}${u.search}`;
    if (!out.has(k)) out.set(k, { label, url: u.href });
    if (out.size >= WAYS_SHOWN) break;
  }
  return [...out.values()];
}

/** Whether an address is a site as a whole (its front page), rather than one page of it. */
export function wholeSite(url: string): boolean {
  try { const u = new URL(url); return u.pathname === "/" && !u.search; } catch { return false; }
}

export interface PickDeps { call?: CallFn; gateway?: GatewayDeps; signal?: AbortSignal }

export function pagesUser(o: PickAsk, ways: readonly Way[]): string {
  return [
    `Job:\n<<<\n${neutral(oneLine(`${o.job.name}. ${o.job.task}`, 600))}\n>>>`,
    `Site: ${neutral(new URL(o.site).hostname)}`,
    `Its links:\n<<<\n${ways.map((w, i) => { const u = new URL(w.url); return `${i + 1}. ${neutral(w.label)} (${neutral(oneLine(`${u.hostname === new URL(o.site).hostname ? "" : u.hostname}${u.pathname}${u.search}`, 90))})`; }).join("\n")}\n>>>`,
    `At most: ${o.most}`,
  ].join("\n");
}

/** One request of its own: its call is rounded up to the paise once (code/brain/spend.ts). Null: no model could be asked just now. */
export async function pickPages(d: PickDeps, userId: string, o: PickAsk): Promise<string[] | null> {
  const ways = waysOn(o.site, o.links);
  // As few as may be looked at: all of them, and nothing to choose.
  if (ways.length <= o.most) return ways.map((w) => w.url);
  return inRequestSpend(async () => {
    const model: ModelCtx = { ...(d.call ? { call: d.call } : {}), ...(d.gateway ? { gateway: d.gateway } : {}), userId, budget: { maxPaise: PICK_CAP_PAISE }, ...(d.signal ? { signal: d.signal } : {}) };
    const r = await askJson(model, { tier: "tiny", purpose: "bot.pages", role: "site_pages", user: pagesUser(o, ways), schema: PagesReply, maxTokens: PICK_MAX_TOKENS }).catch(() => null);
    if (!r || !r.ok) return null;
    return [...new Set(r.value.pages)].flatMap((n) => ways[n - 1]?.url ?? []).slice(0, o.most);
  });
}
