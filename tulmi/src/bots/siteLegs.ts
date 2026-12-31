/**
 * WHICH SITES A THING IS TO BE DONE ON, off a bot's site_do call (tools.ts; docs/site-act.md "Across sites").
 *
 *   siteLegs(args, logins, is)   the first and up to three after it, each a site they are signed in to and, where they named one of several
 *                                accounts there, that account; or what to say when one of them is not to be had
 *
 * All of them are looked at before anything is put under the answer: a thing that would stop half way for want of a sign-in is said now.
 */
import { neutral } from "./prompt.js";
import { NEXT_MAX } from "../sites/act/token.js";

interface Login { site: string; accounts?: ReadonlyArray<{ id: string; who: string; using: boolean }> }
export interface Leg { site: string; task: string; account?: string }

const short = (s: string, n: number): string => neutral(s).replace(/\s+/g, " ").trim().slice(0, n);

export function siteLegs(args: Record<string, unknown>, logins: readonly Login[], is: (want: string, site: string) => boolean): { legs: Leg[] } | { say: string } {
  const legs: Leg[] = [];
  for (const raw of [args, ...(Array.isArray(args.then) ? args.then.slice(0, NEXT_MAX) : [])] as unknown[]) {
    const x = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    const want = typeof x.site === "string" ? x.site.slice(0, 120).trim() : "", as = typeof x.account === "string" ? x.account.trim().toLowerCase() : "";
    const login = want ? logins.find((l) => is(want, l.site)) : undefined;
    if (!login) return { say: `They are not signed in to ${short(want, 60) || "that site"} in X0. Offer it with site_connect.` };
    const named = as && login.accounts ? login.accounts.filter((c) => c.who.toLowerCase().includes(as)) : [];
    if (as && login.accounts && named.length !== 1) return { say: `Ask which account on ${login.site}: ${login.accounts.map((c) => short(c.who, 40)).join(", ")}.` };
    legs.push({ site: login.site, task: typeof x.task === "string" ? x.task : "", ...(named[0] && !named[0].using ? { account: named[0].id } : {}) });
  }
  return { legs };
}
