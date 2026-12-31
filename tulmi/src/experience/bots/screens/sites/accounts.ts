/**
 * THEIR ACCOUNTS ON A SITE (src/sites/accounts.ts, docs/sites.md "More than one account"), on that site's own page (forYou.ts).
 *
 *   accountsBlock(ctx, login)   the ones they have, the one in use marked, the others with Use and Remove, and a way to add another
 *   accountsSub(login)          the same in a few words, for its row in Your sites: "Rahul · 2 accounts"
 *
 * Everything X0 does on the site is done as the one in use. Only a build that is given each account's own session can add another (kit.ts
 * canSiteSession): on any other the first would be signed out by it.
 */
import type { ActionRef, Node } from "../../../../../../shared/types/sdui.js";
import { type BotsCtx, C, button, call, canLive, canSiteSession, canSiteView, col, listCard, meta, row, SCREENS, sectionLabel, seq, text } from "../../kit.js";
import { SIGN_IN_AGAIN, SITES_API, accountPath, type SiteAccountView, type SiteLoginView } from "../../sites.js";
import { catalogFor } from "../../../../sites/catalog.js";
import { serverBrowserOn } from "../../../../sites/gate.js";
import { signInOf } from "../../../../sites/known.js";
import { oops } from "../keybotParts.js";
import { refresh, toast } from "../bots/parts.js";

export const accountsSub = (l: SiteLoginView): string => [l.who, l.accounts ? `${l.accounts.length} accounts` : ""].filter(Boolean).join(" · ");

/** A second sign-in can be held beside the first here: on the device, with a session of its own. */
const canAdd = (ctx: BotsCtx, l: SiteLoginView): boolean => l.onPhone === true && canSiteView(ctx) && canSiteSession(ctx) && !(serverBrowserOn() && canLive(ctx));

function accountRow(site: string, a: SiteAccountView): Node {
  const use = call("POST", `${SITES_API}/account/use`, { site, id: a.id }, { ok: seq(toast(`Using ${a.who}`), refresh), fail: oops("Couldn't switch just now. Try again.") });
  const drop = call("DELETE", accountPath(a.id), undefined, { ok: seq(toast(`${a.who} removed`), refresh), fail: oops("Couldn't remove that just now. Try again.") });
  return row([
    col([text(a.who, { size: 15, weight: a.using ? 600 : 400, lineHeight: 20, lines: 1 }), meta(a.needsSignIn ? SIGN_IN_AGAIN : a.using ? "In use" : "Signed in", { size: 12 })], { flexGrow: 1, flexShrink: 1, minWidth: 0, gap: 2 }),
    ...(a.using ? [] : [button("Remove", drop, { kind: "quiet", size: "md" }), button("Use", use, { kind: "secondary", size: "md" })]),
  ], { gap: 8, paddingVertical: 10, paddingHorizontal: 16, minHeight: 60 });
}

export function accountsBlock(ctx: BotsCtx, l: SiteLoginView): Node[] {
  const name = catalogFor(l.site)?.name ?? l.site, add = canAdd(ctx, l);
  if (!l.accounts && !add) return [];
  const list = l.accounts ?? [{ id: "first", who: l.who ?? "Signed in", using: true, ...(l.needsSignIn ? { needsSignIn: true as const } : {}) }];
  return [col([
    sectionLabel("Accounts"),
    listCard(list.map((a) => accountRow(l.site, a))),
    ...(add ? [row([button("Add another account", { kind: "navigate", screenId: SCREENS.sitePanel, params: { url: signInOf(l.site), account: "new" } } as ActionRef, { kind: "secondary", size: "md" })])] : []),
    ...(l.accounts ? [meta(`X0 does everything on ${name} as the one in use.`, { size: 12, color: C.idle, lines: 2 })] : []),
  ], { gap: 8 })];
}
