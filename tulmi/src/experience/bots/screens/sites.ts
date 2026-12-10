/**
 * CONNECTING A SITE, ON A SCREEN (src/sites, docs/sites.md, CLOUD_BROWSER — off).
 *
 *   sitesScreens   bots.sites: a search, and nothing else. A site found by its name or address (src/sites/find.ts) and
 *                  signed in to at that site's own page. What is connected is listed with the connected apps
 *                  (screens/you.ts bots.apps, connectedSite below), not here.
 *                  bots.site.signin: the sign-in itself, on the phone (SiteView) or in their browser here (LiveView).
 *
 * NOTHING HERE ACTS. There is no button that presses anything on a site, and nothing on this page checks one.
 *
 * One screen id serves the phone and the window, as everything else here does.
 */
import type { ActionRef, Node, ScreenResponse } from "../../../../../shared/types/sdui.js";
import {
  type BotsCtx, C, RADIUS, back, box, button, call, canLive, canSiteView, col, divider, emptyState, icon, liveView, meta,
  listCard, page, row, SCREENS, sectionLabel, seq, siteView, text, title,
} from "../kit.js";
import { screen, type BotsScreen } from "../registry.js";
import {
  NONE_ALLOWED, PANEL_NO_DRAW, PANEL_NO_OPEN, SIGN_IN_AGAIN, SITES_API,
  loadPanel, panelOrigin, signOutPath, sitesOn,
  type PanelOpened, type SiteLoginView,
} from "../sites.js";
import { SIGN_IN_HANDOFFS, catalogFor, catalogSite } from "../../../sites/catalog.js";
import { hostOf, serverBrowserOn, siteAllowed, siteOf } from "../../../sites/gate.js";
import { FIND_LOGIN, PAGE_SHAPE, READ_PAGE } from "../../../sites/phone.js";
import { panelPage as panelHtml } from "../../../sites/panelHost.js";
import { oops } from "./keybotParts.js";
import { field, inputBox, refresh, toast } from "./bots/parts.js";
import type { DossierGroup } from "./sites/dossier.js";
import type { DossierView } from "../../../sites/dossier/types.js";
import type { SiteCategory } from "../../../sites/known.js";

/**
 * "Sign in": opens the panel screen at the site's OWN sign-in page where the catalog knows it (src/sites/catalog.ts),
 * and at the site itself where it does not. A shop's front page is not a sign-in: it is a page with a sign-in
 * somewhere on it, and leaving somebody to find it in a 412-wide window is leaving them to do our job.
 */
function signInButton(site: string): Node {
  const url = (catalogSite(site) ?? catalogFor(site))?.signIn ?? `https://${site}/`;
  return button("Sign in", { kind: "navigate", screenId: SCREENS.sitePanel, params: { url } }, { kind: "secondary", size: "md" });
}

/** What each kind of site is, in the words a row says it by. */
const WHAT_IT_IS: Readonly<Record<SiteCategory, string | undefined>> = {
  food: "Food delivery", grocery: "Groceries", shopping: "Shopping", fashion: "Fashion", pharmacy: "Pharmacy", travel: "Travel booking",
  stays: "Stays", tickets: "Tickets", parcels: "Parcels", bills: "Bills and recharges", finance: "Money", learning: "Learning", other: undefined,
};

/**
 * THEIR SITES, LISTED BY WHAT THEY ARE: each group's title and the sites of theirs in it, in the order the server grouped them
 * (src/sites/dossier). A site the groups do not name is kept, under "Other". Without groups (dossiers unavailable) it is
 * today's one flat list, and no title.
 */
export function groupedSites(logins: readonly SiteLoginView[], groups?: readonly DossierGroup[]): Array<{ title?: string; rows: Array<{ login: SiteLoginView; view?: DossierView }> }> {
  if (!groups?.length) return logins.length ? [{ rows: logins.map((login) => ({ login })) }] : [];
  const out: Array<{ title?: string; rows: Array<{ login: SiteLoginView; view?: DossierView }> }> = [];
  const used = new Set<string>();
  for (const g of groups) {
    const rows = g.sites.flatMap((view) => {
      const login = logins.find((l) => l.site === view.site);
      if (!login || used.has(login.site)) return [];
      used.add(login.site);
      return [{ login, view }];
    });
    if (rows.length) out.push({ title: g.title, rows });
  }
  const rest = logins.filter((l) => !used.has(l.site)).map((login) => ({ login }));
  if (rest.length) {
    const other = out.find((g) => g.title === "Other");
    if (other) other.rows.push(...rest);
    else out.push({ title: "Other", rows: rest });
  }
  return out;
}

/** Their sites as lists, a section to each group with the group's title over it (`row` draws one site: connectedSite is its words). */
export function connectedGroups(logins: readonly SiteLoginView[], groups: readonly DossierGroup[] | undefined, row: (l: SiteLoginView, view?: DossierView) => Node): Node[] {
  return groupedSites(logins, groups).map((g) => {
    const list = listCard(g.rows.map((r) => row(r.login, r.view)));
    return g.title ? col([sectionLabel(g.title), list], { gap: 8 }) : list;
  });
}

/**
 * A SITE THEY CONNECTED, AS CONNECTED APPS LISTS IT (screens/you.ts bots.apps), beside their apps: its name, how it is
 * held, and the one thing to do with it. A slip that stopped working offers the sign-in where this build can draw one;
 * otherwise Disconnect, which forgets the slip here and does not sign them out of the site itself.
 */
export function connectedSite(ctx: BotsCtx, l: SiteLoginView, d?: DossierView): { name: string; sub: string; action: Node } {
  const name = catalogFor(l.site)?.name ?? l.site;
  // The app reads these, and the sign-in is the account's, kept with it (docs/sites.md): so it is not "on this phone".
  const held = l.onPhone ? "Signed in on all your devices" : "Signed in";
  const what = d && d.category !== "unknown" ? WHAT_IT_IS[d.category] : undefined;
  const sub = [what, l.needsSignIn ? SIGN_IN_AGAIN : l.who || (what ? "" : held)].filter(Boolean).join(" · ");
  const disconnect = button("Disconnect", call("DELETE", signOutPath(l.site), undefined, {
    ok: seq(toast(`${name} disconnected`), refresh),
    fail: oops("Couldn't disconnect that site. Try again."),
  }), { kind: "quiet", size: "md" });
  return { name, sub, action: l.needsSignIn && (canLive(ctx) || canSiteView(ctx)) ? signInButton(l.site) : disconnect };
}

/** How many results the field shows. The catalog is short on purpose, and a long list of sign-ins is not a thing to scroll. */
const FOUND = 6;

/**
 * CONNECT ANY SITE: BY ITS NAME, OR BY ITS ADDRESS (src/sites/find.ts).
 *
 * As it is typed: the sites we have checked, found by name and signed in to at their own page (catalog.ts), and what was
 * typed as an address ("myntra.com"), opened as it was typed. Find (or the return key) also looks a name we do not know
 * up on the web. The host is under every name, and a row that is not one we checked says so under it: for those, the
 * address is the thing to look at before signing in, and it is never hidden.
 */
function findBlock(onPhone = false): Node[] {
  const search = call("GET", `${SITES_API}/search?q=$state.q`, undefined, {
    assignTo: "found", fail: toast("Couldn't search just now."),
  });
  // Find: the same, and a name nothing else answers is looked up on the web.
  const find = call("GET", `${SITES_API}/search?q=$state.q&web=1`, undefined, {
    assignTo: "found", fail: toast("Couldn't search just now."),
  });
  // One row a result, drawn like a list row and filled from the answer. A row with no result behind it is not there.
  // A row a result. The line above it travels INSIDE the row's own condition: a divider is a sibling of the row it
  // follows, so one left outside would draw for a slot that has nothing in it — a card of grey stripes.
  const slot = (i: number): Node => {
    const at = `found.results.${i}`;
    const signIn = { kind: "navigate", screenId: SCREENS.sitePanel, params: { url: `$state.${at}.signIn` } } as ActionRef;
    // The site's face, as the answer carries it (sites/icon.ts): its logo, or its own mark drawn by the server (its letter on
    // its colour). The link mark only for an answer that carries neither (an older server). The Image fills a box of its
    // size, as appIconNode's does, on both clients.
    const mark = box([
      { ...icon("link", { size: 18 }), visibleIf: { falsy: `${at}.icon` } } as Node,
      {
        type: "Stack", style: { width: 24, height: 24, flexShrink: 0 }, visibleIf: { truthy: `${at}.icon` },
        children: [{ type: "Image", bind: { source: `${at}.icon` }, props: { contentFit: "contain" }, style: { width: "100%", height: "100%", borderRadius: 4 } }],
      } as Node,
    ], { width: 36, height: 36, borderRadius: 10, borderWidth: 1, borderColor: C.line, alignItems: "center", justifyContent: "center", flexShrink: 0 });
    const line = row([
      mark,
      col([
        text("", { size: 15, weight: 600, lineHeight: 20, bind: `${at}.name` }),
        // The host, so what they are about to sign in to is never a surprise.
        text("", { size: 12, color: C.meta, lineHeight: 16, bind: `${at}.host` }),
      ], { flexGrow: 1, flexShrink: 1, minWidth: 0, gap: 2 }),
      // "Connect", not "Sign in": this is the same act as connecting an app, and the word people meet it by in
      // Connected apps. Signing in is what happens inside it, and the line under the card says so.
      { ...button("Connect", signIn, { kind: "secondary", size: "md" }), visibleIf: { falsy: `${at}.connected` } },
      { ...meta("Connected", { size: 12 }), visibleIf: { truthy: `${at}.connected` } },
    ], { gap: 12, paddingVertical: 14, paddingHorizontal: 16, minHeight: 48 });
    return { ...(i ? col([divider(), line]) : line), visibleIf: { truthy: `${at}.id` } } as Node;
  };
  const results: Node = {
    type: "Stack",
    style: { flexDirection: "column", borderRadius: RADIUS.list, borderWidth: 1, borderColor: C.line, overflow: "hidden", backgroundColor: C.paper },
    children: Array.from({ length: FOUND }, (_, i) => slot(i)),
    // Nothing found is no card at all, rather than an empty box with a border.
    visibleIf: { truthy: "found.results.0.id" },
  };
  return [
    row([
      // AS IT IS TYPED, as Spaces' username search is: a name typed and nothing pressed used to show nothing at all, which
      // reads as "nothing found". The server answers nothing under two letters. Find and the return key look on the web too.
      inputBox([field("q", "q", "A site's name or address", { onSubmit: find, onChange: search })]),
      button("Find", find, { kind: "secondary", size: "md" }),
    ], { gap: 8, alignItems: "center" }),
    results,
    {
      ...meta("Not one we know yet. Tap Find to look for it, or type its address, like myntra.com.", { size: 13, color: C.idle, lines: 2 }),
      visibleIf: { all: [{ truthy: "found.q" }, { falsy: "found.results.0.id" }, { falsy: "found.web" }] },
    } as Node,
    {
      ...meta("Couldn't find that site. Type its address, like myntra.com.", { size: 13, color: C.idle, lines: 2 }),
      visibleIf: { all: [{ truthy: "found.q" }, { falsy: "found.results.0.id" }, { truthy: "found.web" }] },
    } as Node,
    meta(onPhone
      ? "Connecting opens the site's own sign-in, here. Your sign-in is kept safely with your account and works on all your devices; your password never reaches us."
      : "Connecting opens the site's own page in a browser that is yours, and you sign in there. Only the slip that keeps you signed in is kept — never your password.", { size: 12, color: C.idle, lines: 3 }),
  ];
}

/**
 * THE PAGE: A SEARCH, AND NOTHING ELSE. No cards, no checking, no list of what is signed in: what they connected is in
 * Connected apps with everything else they connected. Only a build that can draw a sign-in gets the search — a
 * Connect that opens a screen the app cannot render is a dead end with a name on it.
 */
function sitesPage(ctx: BotsCtx, on: boolean): ScreenResponse {
  const head = title("Connect a site");
  if (!on) return page(ctx, { title: "Connect a site", body: [head, emptyState({ title: "Not switched on", body: NONE_ALLOWED })], back: back() });
  const body: Node[] = [head];
  if (canLive(ctx) || canSiteView(ctx)) body.push(...findBlock(signsInOnPhone(ctx)));
  // The window has no browser of its own to sign in with yet: it says where to connect one.
  else if (ctx.client === "desktop") body.push(meta("Connect a site from X0 Bot on your phone: Connected apps, then Any site.", { size: 13, color: C.idle, lines: 3 }));
  else body.push(meta(PANEL_NO_DRAW, { size: 13, color: C.idle, lines: 3 }));
  return page(ctx, { title: "Connect a site", body, back: back(), state: { q: "", found: {} } });
}

// ===================================================================== signed in on the phone (SiteView)

/** The scripts the phone runs on a site, from this server, so they change when it deploys (src/sites/phone.ts). */
const SCRIPTS = { shape: PAGE_SHAPE, findLogin: FIND_LOGIN, read: READ_PAGE };

/**
 * THE SITE'S OWN SIGN-IN, ON THEIR PHONE. The page is the site's, full size, with their keyboard and their SMS code
 * filling itself in; the WebView keeps what the site sets, so they stay signed in there. When the phone sees the
 * sign-in give way to a signed-in page it tells us the host — that, and nothing else, is what "connected" is here.
 *
 * Any public site over https (sites/gate.ts siteAllowed): the address comes from the search's Connect or a row's Sign
 * in. Anything else — not https, an IP address, a private name — draws a line, not a browser.
 */
function phoneSignIn(ctx: BotsCtx, url: string): ScreenResponse {
  const host = hostOf(url);
  const site = host ? siteOf(host) : "";
  if (!site || !url.startsWith("https://") || !siteAllowed(site)) {
    return page(ctx, { title: "Sign in", body: [emptyState({ title: "Couldn't start", body: PANEL_NO_OPEN })], back: back() });
  }
  const entry = catalogFor(site);
  const name = entry?.name ?? site;
  // Their first reads of the site start at once, on its own page (screens/sites/forYou.ts).
  const connected = call("POST", `${SITES_API}/connected`, { site }, {
    ok: seq(toast(`Connected to ${name}`), { kind: "navigate", screenId: SCREENS.sitePortrait, params: { site }, replace: true } as ActionRef),
    fail: oops("Couldn't save that just now. Try again."),
  });
  return page(ctx, {
    title: name,
    body: [
      siteView({
        mode: "signin", url, home: `${new URL(url).origin}/`, site: host,
        hosts: [site, ...SIGN_IN_HANDOFFS], scripts: SCRIPTS,
      }, { ctx, onComplete: connected, style: { flexGrow: 1, minHeight: 560, borderRadius: RADIUS.list } }),
    ],
    back: back(),
  });
}

// ===================================================================== the panel: their own browser, drawn

/**
 * THE ONE PLACE A SITE IS SIGNED IN (docs/sites.md "The panel", src/sites/panel.ts, src/sites/panelHost.ts).
 *
 * The panel is a PAGE the server writes, shown in the LiveView node the apps already have — not a component of
 * their own. So the frame clock, the tap arithmetic and the keyboard ship when this server deploys, and a phone
 * that has never heard of sites can draw one today. The page is given a ticket that is this one panel and nothing
 * else, because a LiveView cannot see the app's token and must not be handed one.
 *
 * The browser is made by this screen's own load — POST /panel is what opens it — so arriving here costs a real
 * browser page and leaving must end it. The page's "Not now" does that, and the server closes one that goes quiet.
 *
 * A build with no LiveView is told so in a line. Half a sign-in signs nobody in, and a form of ours that collected
 * the password would throw away the whole reason this happens in the browser that keeps the cookie.
 */
/** Sign in on the phone (its own WebView), or here in the server's browser so the site is looked at with the phone off. */
const signsInOnPhone = (ctx: BotsCtx): boolean => canSiteView(ctx) && !(serverBrowserOn() && canLive(ctx));

function panelPage(ctx: BotsCtx, d: PanelOpened | undefined): ScreenResponse {
  // A build that can hold the sign-in itself does, unless this server has a browser of its own: then it is held here,
  // so the site can be looked at with the phone off (sites/gate.ts serverBrowserOn).
  if (signsInOnPhone(ctx)) return phoneSignIn(ctx, String(ctx.params.url ?? ""));
  if (!canLive(ctx)) return page(ctx, { title: "Sign in", body: [emptyState({ title: "Not on this phone", body: PANEL_NO_DRAW })], back: back() });
  if (!d || !d.ticket) return page(ctx, { title: "Sign in", body: [emptyState({ title: "Couldn't start", body: PANEL_NO_OPEN })], back: back() });
  const made = panelHtml({
    id: d.id, ticket: d.ticket, site: d.site, width: d.width, height: d.height,
    ...(d.frame ? { frame: d.frame } : {}),
    origin: panelOrigin(),
  });
  // Whatever the page says it is over with, the screen does the same thing: go back, and read the list again. The
  // words the person sees came from the server already, through the page.
  const leave: ActionRef = seq({ kind: "navigateBack" }, refresh);
  return page(ctx, {
    title: d.site,
    // NEVER KEPT. A page with a cache time is written to AsyncStorage, and this one carries the panel's ticket: a
    // live credential has no business on disk, however short its life. `keep: false` makes cacheTtlSeconds 0, so
    // the ticket exists in memory, for as long as the screen is on screen, and nowhere else.
    keep: false,
    body: [
      liveView({
        html: made.html, origin: made.origin, waitForReady: true,
        title: `Signing in to ${d.site}`,
        loadingText: "Opening…", errorText: PANEL_NO_OPEN, retryText: "Try again",
      }, { onResult: leave, onError: leave, style: { flexGrow: 1, minHeight: 420 } }),
    ],
    back: back(),
  });
}

export const sitesScreens: BotsScreen[] = [
  screen<boolean>({
    id: SCREENS.sites,
    // Nothing to read: the search asks as it is typed. Only whether this person has sites at all.
    load: async (ctx) => sitesOn(ctx.user?.id),
    build: (ctx, on) => sitesPage(ctx, !!on),
  }),
  screen<PanelOpened | undefined>({
    id: SCREENS.sitePanel,
    // The load OPENS the browser. Only for a build that can draw it: otherwise the page below says so, and no real
    // Chrome page is held in the cloud for a phone that would show a blank box.
    // A build with SiteView signs in on the phone, so nothing is opened here for it.
    load: (ctx, deps) => (!signsInOnPhone(ctx) && canLive(ctx) ? loadPanel(deps, ctx.user?.id, String(ctx.params.url ?? "")) : Promise.resolve(undefined)),
    build: (ctx, d) => panelPage(ctx, d),
  }),
];
