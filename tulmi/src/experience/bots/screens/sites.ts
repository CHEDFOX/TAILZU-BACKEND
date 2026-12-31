/**
 * CONNECTING A SITE, ON A SCREEN (src/sites, docs/sites.md, CLOUD_BROWSER — off).
 *
 *   sitesScreens   bots.sites, "Your sites": a search, the sites they added, and the sites people use under them (the directory's
 *                  suggested list, by country). A site picked, or found by its name or address (src/sites/find.ts), is signed in to
 *                  at that site's own page. What they added is in Connected apps too (screens/you.ts bots.apps, connectedSite below).
 *                  bots.site.signin: the sign-in itself, on the phone (SiteView) or in their browser here (LiveView).
 *
 * NOTHING HERE ACTS. There is no button that presses anything on a site, and nothing on this page checks one.
 *
 * One screen id serves the phone and the window, as everything else here does.
 */
import type { ActionRef, Node, ScreenResponse } from "../../../../../shared/types/sdui.js";
import {
  type BotsCtx, C, EDGE_TO_EDGE, RADIUS, back, box, button, call, canLive, canSiteSession, canSiteSocial, canSiteSso, canSiteView, col, divider, emptyState, icon, liveView, meta,
  listCard, page, row, SCREENS, sectionLabel, seq, siteView, text, title,
} from "../kit.js";
import { screen, type BotsScreen } from "../registry.js";
import {
  ENV_NAME, NONE_ALLOWED, PANEL_NO_DRAW, PANEL_NO_OPEN, SIGN_IN_AGAIN, SITES_API,
  loadPanel, loadSites, panelOrigin, signOutPath, sitesOn,
  type PanelOpened, type SiteLoginView,
} from "../sites.js";
import { catalogFor, suggestedSites, type SiteEntry } from "../../../sites/catalog.js";
import { signInHosts } from "../../../sites/handoffs.js";
import { looksLike, notIt } from "../../../sites/standing.js";
import { accountsSub } from "./sites/accounts.js";
import { rowLine } from "../../../sites/find.js";
import { siteIconNode, warmSiteIcons } from "../../../sites/icon.js";
import { countryOf } from "../../../sites/region.js";
import { countryName } from "../../../sites/whereabouts.js";
import { hostOf, siteAllowed, siteOf } from "../../../sites/gate.js";
import { FIND_LOGIN, PAGE_SHAPE, pageShape, READ_PAGE } from "../../../sites/phone.js";
import { panelPage as panelHtml } from "../../../sites/panelHost.js";
import { oops } from "./keybotParts.js";
import { field, inputBox, refresh, toast } from "./bots/parts.js";
import type { DossierGroup } from "./sites/dossier.js";
import type { DossierView } from "../../../sites/dossier/types.js";
import { isFront, signInOf, type SiteCategory } from "../../../sites/known.js";
import { leadsNowhere, nowhereScreen } from "../../../sites/noWayIn.js";
import { wayIn, wayKnown, type WayIn } from "../../../sites/signInFind.js";

/**
 * "Sign in": opens the panel screen at the site's OWN sign-in page where it is known (the catalog's, or where somebody
 * signed in to it before: src/sites/known.ts signInOf), and at the site itself where it is not. A shop's front page is not a sign-in: it is a page with a sign-in
 * somewhere on it, and leaving somebody to find it in a 412-wide window is leaving them to do our job.
 */
function signInButton(site: string): Node {
  return button("Sign in", { kind: "navigate", screenId: SCREENS.sitePanel, params: { url: signInOf(site) } }, { kind: "secondary", size: "md" });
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
  const sub = [what, l.needsSignIn ? SIGN_IN_AGAIN : accountsSub(l) || (what ? "" : held)].filter(Boolean).join(" · ");
  const disconnect = button("Disconnect", call("DELETE", signOutPath(l.site), undefined, {
    ok: seq(toast(`${name} disconnected`), refresh),
    fail: oops("Couldn't disconnect that site. Try again."),
  }), { kind: "quiet", size: "md" });
  return { name, sub, action: l.needsSignIn && (canLive(ctx) || canSiteView(ctx)) ? signInButton(l.site) : disconnect };
}

/** How many results the field shows: the directory is long, and a long list of sign-ins is not a thing to scroll. */
const FOUND = 8;

/** How many sites the list before anybody types offers (catalog.ts suggestedSites). */
const SUGGESTED = 12;

/** A site's face in a row: its logo (or drawn mark) on a tile with a hairline, the way the connected apps list draws an app. */
const TILE = 44, LOGO = 28;
const faceTile = (children: Node[]): Node =>
  box(children, { width: TILE, height: TILE, borderRadius: 12, borderWidth: 1, borderColor: C.line, backgroundColor: C.paper, alignItems: "center", justifyContent: "center", flexShrink: 0 });

/**
 * ONE ROW, AS THE SUGGESTED LIST AND THE SEARCH BOTH DRAW IT: the face, the name, what it is for and its address under it, and
 * Connect (or "Connected"). The address is always in the line under the name: for a site off the directory it is the thing
 * to look at before signing in.
 */
function siteRow(o: { face: Node; name: Node; line: Node; note?: Node; connect: Node | null; connected: Node | null; onPress?: ActionRef }): Node {
  return row([
    o.face,
    // Its words open it, beside a button that does something else: never a press inside a press.
    col([o.name, o.line, ...(o.note ? [o.note] : [])], { flexGrow: 1, flexShrink: 1, minWidth: 0, gap: 2 }, o.onPress),
    // "Connect", not "Sign in": this is the same act as connecting an app, and the word people meet it by in
    // Connected apps. Signing in is what happens inside it, and the line under the card says so.
    ...(o.connect ? [o.connect] : []), ...(o.connected ? [o.connected] : []),
  ], { gap: 12, paddingVertical: 12, paddingHorizontal: 16, minHeight: 64 });
}

/** The name and the line under it, from words this server wrote or bound to a search's answer. */
const nameText = (content: string, bind?: string): Node => text(content, { size: 16, weight: 600, lineHeight: 20, lines: 1, ...(bind ? { bind } : {}) });
const lineText = (content: string, bind?: string): Node => text(content, { size: 12, color: C.meta, lineHeight: 16, lines: 1, ...(bind ? { bind } : {}) });
const connectButton = (onPress: ActionRef): Node => button("Add", onPress, { kind: "secondary", size: "md" });
const signInAt = (url: string): ActionRef => ({ kind: "navigate", screenId: SCREENS.sitePanel, params: { url } }) as ActionRef;

/**
 * THE SITES PEOPLE USE, READY BEFORE ANYBODY TYPES (catalog.ts suggestedSites, docs/sites.md "The directory"): the high-demand
 * sites of the person's country and the ones everybody uses, each with its logo, what it is for, its address, and Connect,
 * which opens that site's own sign-in. One they have is in their own list above, not here. Drawn by the server, so a new list
 * reaches every app at once. Hidden while a search is being typed, and back when the box is emptied.
 */
function suggestedBlock(sites: readonly SiteEntry[], country?: string): Node | null {
  if (!sites.length) return null;
  const where = country ? countryName(country) : undefined;
  const rows = sites.map((e) => {
    const face = siteIconNode(e.host, LOGO) ?? icon("link", { size: 18 });
    return siteRow({
      face: faceTile([face]),
      name: nameText(e.name),
      line: lineText(rowLine(e.category, e.host)),
      connect: connectButton(signInAt(signInOf(e.host))), connected: null,
    });
  });
  return {
    ...col([
      row([
        sectionLabel("Suggested"),
        ...(where ? [meta(`Popular in ${where}`, { size: 12 })] : []),
      ], { gap: 8, justifyContent: "space-between" }),
      listCard(rows),
    ], { gap: 8 }),
    visibleIf: { falsy: "q" },
  } as Node;
}

/**
 * The sites they added, each with how it is held and Disconnect (or Sign in). A tap on one opens its page, where their accounts on it are
 * (screens/sites/accounts.ts). Hidden while a search is being typed.
 */
function theirsBlock(ctx: BotsCtx, logins: readonly SiteLoginView[]): Node | null {
  if (!logins.length) return null;
  const rows = logins.map((l) => {
    const s = connectedSite(ctx, l);
    return siteRow({ face: faceTile([siteIconNode(l.site, LOGO) ?? icon("link", { size: 18 })]), name: nameText(s.name), line: lineText(s.sub), connect: s.action, connected: null, onPress: { kind: "navigate", screenId: SCREENS.sitePortrait, params: { site: l.site } } as ActionRef });
  });
  return { ...col([sectionLabel(`Added · ${rows.length}`), listCard(rows)], { gap: 8 }), visibleIf: { falsy: "q" } } as Node;
}

/**
 * CONNECT ANY SITE: BY ITS NAME, OR BY ITS ADDRESS (src/sites/find.ts).
 *
 * As it is typed: the directory's sites, found by name, by a slip of the keyboard, by what they sell or what kind of site they
 * are, the person's country's first, each signed in to at its own page (catalog.ts); and what was typed as an address
 * ("myntra.com"), opened as it was typed. Find (or the return key) also looks a name we do not know up on the web. Every row
 * carries its address under its name, and it is never hidden.
 */
function findBlock(ctx: BotsCtx, under: readonly Node[]): Node[] {
  // The country rides on every search, so "food" in Delhi answers Swiggy and in Leeds Deliveroo (state `cc`, sitesPage).
  const search = call("GET", `${SITES_API}/search?q=$state.q&cc=$state.cc`, undefined, {
    assignTo: "found", fail: toast("Couldn't search just now."),
  });
  // Find: the same, and a name nothing else answers is looked up on the web.
  const find = call("GET", `${SITES_API}/search?q=$state.q&web=1&cc=$state.cc`, undefined, {
    assignTo: "found", fail: toast("Couldn't search just now."),
  });
  // A row a result, filled from the answer. A row with no result behind it is not there. The line above it travels INSIDE
  // the row's own condition: a divider is a sibling of the row it follows, so one left outside would draw for a slot that
  // has nothing in it — a card of grey stripes.
  const slot = (i: number): Node => {
    const at = `found.results.${i}`;
    const signIn = { kind: "navigate", screenId: SCREENS.sitePanel, params: { url: `$state.${at}.signIn` } } as ActionRef;
    // The site's face, as the answer carries it (sites/icon.ts): its logo, or its own mark drawn by the server (its letter on
    // its colour). The link mark only for an answer that carries neither (an older server). The Image fills a box of its
    // size, as appIconNode's does, on both clients.
    const face = faceTile([
      { ...icon("link", { size: 18 }), visibleIf: { falsy: `${at}.icon` } } as Node,
      {
        type: "Stack", style: { width: LOGO, height: LOGO, flexShrink: 0 }, visibleIf: { truthy: `${at}.icon` },
        children: [{ type: "Image", bind: { source: `${at}.icon` }, props: { contentFit: "contain" }, style: { width: "100%", height: "100%", borderRadius: 6 } }],
      } as Node,
    ]);
    const line = siteRow({
      face,
      name: nameText("", `${at}.name`),
      // What it is for and its host, so what they are about to sign in to is never a surprise.
      line: lineText("", `${at}.line`),
      // What to know before signing in there: it only looks like another site, or nothing is there (src/sites/standing.ts).
      note: { ...text("", { size: 12, weight: 500, lineHeight: 16, lines: 2, bind: `${at}.note` }), visibleIf: { truthy: `${at}.note` } } as Node,
      connect: { ...connectButton(signIn), visibleIf: { all: [{ falsy: `${at}.connected` }, { truthy: `${at}.signIn` }] } },
      connected: { ...meta("Added", { size: 12 }), visibleIf: { truthy: `${at}.connected` } },
    });
    return { ...(i ? col([divider(), line]) : line), visibleIf: { truthy: `${at}.id` } } as Node;
  };
  const results: Node = {
    type: "Stack",
    style: { flexDirection: "column", borderRadius: RADIUS.list, borderWidth: 1, borderColor: C.line, overflow: "hidden", backgroundColor: C.paper },
    children: Array.from({ length: FOUND }, (_, i) => slot(i)),
    // Nothing found is no card at all, rather than an empty box with a border.
    visibleIf: { all: [{ truthy: "q" }, { truthy: "found.results.0.id" }] },
  };
  return [
    row([
      // AS IT IS TYPED, as Spaces' username search is: a name typed and nothing pressed used to show nothing at all, which
      // reads as "nothing found". The server answers nothing under two letters. Find and the return key look on the web too.
      // The window's box runs nothing as it is typed in, only on Enter or Find: there it says so.
      inputBox([field("q", "q", ctx.client === "desktop" ? "A name or an address, then Enter" : "Search, or type an address", { onSubmit: find, onChange: search })], { grow: true }),
      button("Find", find, { kind: "secondary", size: "md" }),
    ], { gap: 8, alignItems: "center" }),
    results,
    {
      ...meta("Not one we know yet. Tap Find to look for it, or type its address, like myntra.com.", { size: 13, color: C.idle, lines: 2 }),
      visibleIf: { all: [{ truthy: "q" }, { truthy: "found.q" }, { falsy: "found.results.0.id" }, { falsy: "found.web" }] },
    } as Node,
    {
      ...meta("Couldn't find that site. Type its address, like myntra.com.", { size: 13, color: C.idle, lines: 2 }),
      visibleIf: { all: [{ truthy: "q" }, { truthy: "found.q" }, { falsy: "found.results.0.id" }, { truthy: "found.web" }] },
    } as Node,
    ...under,
  ];
}

/** What the page reads before it is drawn: whether sites are on for them, and the sites they added already. */
interface SitesLoad { on: boolean; logins: SiteLoginView[] }

/**
 * THE PAGE: A SEARCH, THEIR SITES, AND THE SITES PEOPLE USE UNDER THEM. Nothing here checks a site. Only a build that can draw a
 * sign-in gets the search — a Connect that opens a screen the app cannot render is a dead end with a name on it.
 */
function sitesPage(ctx: BotsCtx, d: SitesLoad): ScreenResponse {
  const head = title(ENV_NAME);
  if (!d.on) return page(ctx, { title: ENV_NAME, body: [head, emptyState({ title: "Not switched on", body: NONE_ALLOWED })], back: back() });
  const body: Node[] = [head];
  const cc = countryOf({ ...(ctx.locale ? { locale: ctx.locale } : {}), tzOffsetMinutes: ctx.tzOffsetMinutes });
  const theirs = theirsBlock(ctx, d.logins), have = new Set(d.logins.map((l) => l.site));
  if (canLive(ctx) || canSiteView(ctx)) {
    const suggested = suggestedBlock(suggestedSites(cc, SUGGESTED).filter((e) => !have.has(e.host) && !leadsNowhere(wayKnown(e.host))), cc);
    body.push(...findBlock(ctx, [theirs, suggested].filter((n): n is Node => !!n)));
  }
  // The window has no browser of its own to sign in with yet: it says where to connect one.
  else if (ctx.client === "desktop") body.push(meta(`Open ${ENV_NAME} on your phone.`, { size: 13, color: C.idle, lines: 2 }));
  else body.push(meta(PANEL_NO_DRAW, { size: 13, color: C.idle, lines: 3 }));
  if (theirs && !canLive(ctx) && !canSiteView(ctx)) body.push(theirs);
  return page(ctx, { title: ENV_NAME, body, back: back(), state: { q: "", found: {}, cc: cc ?? "" } });
}

// ===================================================================== signed in on the phone (SiteView)

/** The scripts the phone runs on a site, from this server, so they change when it deploys (src/sites/phone.ts). */
const SCRIPTS = { shape: PAGE_SHAPE, findLogin: FIND_LOGIN, read: READ_PAGE };

/**
 * THE SITE'S OWN SIGN-IN, ON THEIR PHONE. The page is the site's, full size, with their keyboard and their SMS code
 * filling itself in; Google's, Apple's and Facebook's sign-ins open in this same view. The WebView keeps what the site
 * sets, so they stay signed in there. When the phone sees the
 * sign-in give way to a signed-in page it tells us the host — that, and nothing else, is what "connected" is here.
 *
 * Any public site over https (sites/gate.ts siteAllowed): the address comes from the search's Connect or a row's Sign
 * in. Anything else — not https, an IP address, a private name — draws a line, not a browser.
 */
/** The site an address is of. A directory site whose own sign-in is at another of its addresses is still that site. */
function siteAt(asked: string): string {
  const host = hostOf(asked), listed = catalogFor(host);
  return !host ? "" : listed && hostOf(listed.signIn) === host ? listed.host : siteOf(host);
}

function phoneSignIn(ctx: BotsCtx, asked: string): ScreenResponse {
  const site = siteAt(asked);
  // Its front page is only where to start when nothing better is known: straight to its sign-in where it is (sites/known.ts signInOf).
  const url = site && isFront(site, asked) ? signInOf(site) : asked;
  if (!site || !url.startsWith("https://") || !siteAllowed(site)) {
    return page(ctx, { title: "Sign in", body: [emptyState({ title: "Couldn't start", body: PANEL_NO_OPEN })], back: back() });
  }
  const name = catalogFor(site)?.name ?? site, real = looksLike(site);
  // Another account beside the one they have: only on a build that is given each account's own session.
  const another = ctx.params.account === "new" && canSiteSession(ctx);
  // Their first reads of the site start at once, on its own page (screens/sites/forYou.ts).
  const connected = call("POST", `${SITES_API}/connected`, { site, went: "$event", ...(another ? { account: "new" } : {}) }, {
    // Connected from an answer that needed it (bots/parts.ts needAction): back to it, where the ask is already being picked up.
    ok: seq(toast(another ? `Another account on ${name} added` : `${name} added`), another ? seq({ kind: "navigateBack" }, refresh) : ctx.params.back ? { kind: "navigateBack" } : { kind: "navigate", screenId: SCREENS.sitePortrait, params: { site }, replace: true } as ActionRef),
    fail: oops("Couldn't save that just now. Try again."),
  });
  // THE SITE IS THE PAGE: from the back arrow to the foot of the phone and from edge to edge, as a browser would have it. The page itself does
  // not scroll (`fills`): in one that did, the site was a box of the least height it asked for, with white under it.
  const phone = ctx.client !== "desktop", at = new URL(url).hostname;
  // Beside a sign-in at another of its addresses the app takes only the site's bare name for its home.
  const home = at === site || at === `www.${site}` || siteOf(at) !== site || at.startsWith("m.") ? `https://${at}/` : `https://${site}/`;
  return page(ctx, {
    title: name, ...(phone ? { backTitle: name, fills: true, gap: 4 } : {}),
    body: [
      ...(real ? [text(`${site}: ${notIt(real).replace(/^N/, "n")}`, { size: 13, weight: 500, lineHeight: 18 })] : []),
      siteView({
        mode: "signin", url, home, site,
        hosts: signInHosts(site, { social: canSiteSocial(ctx), company: canSiteSso(ctx) }), scripts: { ...SCRIPTS, shape: pageShape(site, { fresh: another }) },
      }, { ctx, onComplete: connected, ...(another ? { account: "new" } : {}), style: phone ? EDGE_TO_EDGE : { flexGrow: 1, minHeight: 560, borderRadius: RADIUS.list } }),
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
/**
 * ON THE PHONE, WHEREVER THE PHONE CAN. From 17 to 31 Dec 2026 a server with a browser of its own took this over (so that a site could be looked
 * at with the phone off), and everybody was shown a picture of a page in place of the page: small, slow, with half its images refused, the way to
 * the sign-in left to them, and a sign-in the phone was then never given. The account's session (sites/open.ts, sites/service.ts) is what lets the
 * server look with the phone off, wherever the site lets a server in. The panel is for a build that has no SiteView.
 */
const signsInOnPhone = (ctx: BotsCtx): boolean => canSiteView(ctx);

/** What the sign-in screen's load found: where to start, what was made of the site, and the panel, where that is what signs them in. */
interface SignInStart { url: string; way?: WayIn; panel?: PanelOpened }

/**
 * NOBODY IS TAKEN TO A SITE THERE IS NO GETTING INTO: no sign-in on it, or no site there at all (sites/signInFind.ts). It is said here, and the
 * site is not opened.
 */
async function signInStart(asked: string): Promise<SignInStart> {
  const site = siteAt(asked);
  if (!site || !isFront(site, asked) || !siteAllowed(site)) return { url: asked };
  const way = await wayIn(site, { waitMs: 2_500 });
  if (way?.is === "moved") return { url: signInOf(way.to), ...(isFront(way.to, signInOf(way.to)) ? { way: await wayIn(way.to, { waitMs: 1_500 }) } : {}) };
  return { url: way?.is === "signin" ? way.url : asked, ...(way ? { way } : {}) };
}

function panelPage(ctx: BotsCtx, start: SignInStart | undefined): ScreenResponse {
  const { url, way, panel: d } = start ?? { url: String(ctx.params.url ?? "") }, site = siteAt(url);
  if (leadsNowhere(way)) return page(ctx, { title: "Sign in", body: [emptyState(nowhereScreen(way, catalogFor(site)?.name ?? site, site))], back: back() });
  if (signsInOnPhone(ctx)) return phoneSignIn(ctx, url);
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
    keep: false, ...(ctx.client !== "desktop" ? { fills: true, gap: 4 } : {}),
    body: [
      liveView({
        html: made.html, origin: made.origin, waitForReady: true,
        title: `Signing in to ${d.site}`,
        loadingText: "Opening…", errorText: PANEL_NO_OPEN, retryText: "Try again",
      }, { onResult: leave, onError: leave, style: ctx.client !== "desktop" ? EDGE_TO_EDGE : { flexGrow: 1, minHeight: 420 } }),
    ],
    back: back(),
  });
}

export const sitesScreens: BotsScreen[] = [
  screen<SitesLoad>({
    id: SCREENS.sites,
    // Whether this person has sites at all, and which they added. The suggested sites' logos are files in this image (every
    // directory site has one); one of theirs from off the directory is looked for when not held yet, and waited on a moment.
    load: async (ctx, deps) => {
      if (!sitesOn(ctx.user?.id)) return { on: false, logins: [] };
      const sites = await loadSites(deps, ctx.user?.id);
      const logins = sites?.logins ?? [];
      if (logins.length) await warmSiteIcons(logins.map((l) => l.site), { waitMs: 1_500 });
      return { on: true, logins };
    },
    build: (ctx, d) => sitesPage(ctx, d ?? { on: false, logins: [] }),
  }),
  screen<SignInStart>({
    id: SCREENS.sitePanel,
    // The load OPENS the browser. Only for a build that can draw it: otherwise the page below says so, and no real
    // Chrome page is held in the cloud for a phone that would show a blank box.
    // A build with SiteView signs in on the phone, so nothing is opened here for it.
    load: async (ctx, deps) => {
      const start = await signInStart(String(ctx.params.url ?? ""));
      return leadsNowhere(start.way) || signsInOnPhone(ctx) || !canLive(ctx) ? start : { ...start, panel: await loadPanel(deps, ctx.user?.id, start.url) };
    },
    build: (ctx, d) => panelPage(ctx, d),
  }),
];
