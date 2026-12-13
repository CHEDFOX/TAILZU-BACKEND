/**
 * CONNECTING A SITE, ON A SCREEN (src/sites, docs/sites.md, CLOUD_BROWSER — off).
 *
 *   sitesScreens   bots.sites: a search, and the sites people use under it (the directory's suggested list, by country). A
 *                  site picked, or found by its name or address (src/sites/find.ts), is signed in to at that site's own page. What is connected is listed with the connected apps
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
  listCard, listRow, page, row, SCREENS, sectionLabel, seq, siteView, text, title, browserPage, labelled, grow,
} from "../kit.js";
import { screen, type BotsScreen } from "../registry.js";
import {
  ENV_HEAD, ENV_NAME, NONE_ALLOWED, PANEL_NO_DRAW, PANEL_NO_OPEN, SIGN_IN_AGAIN, SITES_API,
  loadPanel, loadSites, panelOrigin, signOutPath, sitesOn,
  type PanelOpened, type SiteLoginView,
} from "../sites.js";
import { DIRECTORY_COUNTRIES, SIGN_IN_HANDOFFS, catalogFor, catalogSite, signInFor, suggestedSites, type SiteEntry } from "../../../sites/catalog.js";
import { appForSite, switchedOnApps } from "../../../sites/apps.js";
import { rowLine } from "../../../sites/find.js";
import { siteIconNode } from "../../../sites/icon.js";
import { countryOf } from "../../../sites/region.js";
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
function siteRow(o: { face: Node; name: Node; line: Node; connect: Node | null; connected: Node | null }): Node {
  return row([
    o.face,
    col([o.name, o.line], { flexGrow: 1, flexShrink: 1, minWidth: 0, gap: 2 }),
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
/** A site with its own app (sites/apps.ts) is added there: Connected apps' own screen, signed in on the company's page. */
const connectApp = (id: string): ActionRef => ({ kind: "navigate", screenId: SCREENS.appConnect, params: { id } }) as ActionRef;

/**
 * THE SITES PEOPLE USE, READY BEFORE ANYBODY TYPES (catalog.ts suggestedSites, docs/sites.md "The directory"): the high-demand
 * sites of the person's country and the ones everybody uses, each with its logo, what it is for, its address, and Connect,
 * which opens that site's own sign-in. Drawn by the server, so a new list reaches every app at once. Hidden while a search is
 * being typed, and back when the box is emptied.
 */
function suggestedBlock(sites: readonly SiteEntry[], connected: ReadonlySet<string>, country?: string): Node | null {
  if (!sites.length) return null;
  const where = country ? countryName(country) : undefined;
  const apps = switchedOnApps();
  const rows = sites.map((e) => {
    const face = siteIconNode(e.host, LOGO) ?? icon("link", { size: 18 });
    const on = connected.has(e.host);
    const own = appForSite(e.host, apps);
    return siteRow({
      face: faceTile([face]),
      name: nameText(e.name),
      line: lineText(rowLine(e.category, e.host)),
      connect: on ? null : connectButton(own ? connectApp(own) : signInAt(signInFor(e, country))),
      connected: on ? meta("Added", { size: 12 }) : null,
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

/** "IN" → "India", in English, for the line over the list; a code the runtime cannot name says nothing. */
function countryName(cc: string): string | undefined {
  try {
    const n = new Intl.DisplayNames(["en"], { type: "region" }).of(cc);
    return n && n !== cc ? n : undefined;
  } catch {
    return undefined;
  }
}

/**
 * CONNECT ANY SITE: BY ITS NAME, OR BY ITS ADDRESS (src/sites/find.ts).
 *
 * As it is typed: the directory's sites, found by name, by a slip of the keyboard, by what they sell or what kind of site they
 * are, the person's country's first, each signed in to at its own page (catalog.ts); and what was typed as an address
 * ("myntra.com"), opened as it was typed. Find (or the return key) also looks a name we do not know up on the web. Every row
 * carries its address under its name, and it is never hidden.
 */
function findBlock(suggested: Node | null): Node[] {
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
      connect: col([
        { ...connectButton(signIn), visibleIf: { all: [{ falsy: `${at}.connected` }, { falsy: `${at}.app` }] } } as Node,
        // Its company's own app, when the answer names one (sites/apps.ts).
        { ...connectButton(connectApp(`$state.${at}.app`)), visibleIf: { all: [{ falsy: `${at}.connected` }, { truthy: `${at}.app` }] } } as Node,
      ]),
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
      inputBox([field("q", "q", "Search, or type an address", { onSubmit: find, onChange: search })]),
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
    ...(suggested ? [suggested] : []),
  ];
}

/** What the page reads before it is drawn: whether sites are on for them, and which sites they have connected already. */
interface SitesLoad { on: boolean; connected: string[]; country?: string }

/** The country this screen offers sites for: the one they chose, the phone number's, then the device's (sites/region.ts). */
const countryFor = (ctx: BotsCtx, chosen?: string): string | undefined =>
  countryOf({ ...(ctx.locale ? { locale: ctx.locale } : {}), tzOffsetMinutes: ctx.tzOffsetMinutes, ...(chosen ? { chosen } : {}), ...(ctx.phoneCountry ? { phoneCountry: ctx.phoneCountry } : {}) });

/** A country's flag, drawn from its code ("IN" → 🇮🇳): the phone draws every one; the window's Windows would draw two letters, so it gets none. */
const flagOf = (ctx: BotsCtx, cc: string): string =>
  ctx.client === "desktop" || !/^[A-Z]{2}$/.test(cc) ? "" : String.fromCodePoint(...[...cc].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));

/** "Sites for India · Change": the country is said, and one tap changes it. */
function countryLine(ctx: BotsCtx, cc: string | undefined): Node {
  const name = cc ? countryName(cc) ?? cc : undefined;
  const flag = cc ? flagOf(ctx, cc) : "";
  return row([
    text(name ? `${flag ? `${flag}  ` : ""}Sites for ${name}` : "Sites everybody uses", { size: 14, weight: 500, lines: 1, style: { flexShrink: 1 } }),
    grow(),
    text(name ? "Change" : "Choose your country", { size: 14, weight: 600, style: { textDecorationLine: "underline" } }),
  ], { gap: 8, alignItems: "center", minHeight: 40 }, { kind: "navigate", screenId: SCREENS.siteCountry, params: cc ? { cc } : {} } as ActionRef);
}

/**
 * THE PAGE: A SEARCH, AND THE SITES PEOPLE USE UNDER IT. No checking and no list of what is signed in: what they connected is
 * in Connected apps with everything else they connected (a suggested site they have says "Connected" here). Only a build that
 * can draw a sign-in gets the page — a Connect that opens a screen the app cannot render is a dead end with a name on it.
 */
function sitesPage(ctx: BotsCtx, d: SitesLoad): ScreenResponse {
  const head = title(ENV_HEAD);
  if (!d.on) return page(ctx, { title: ENV_NAME, body: [head, emptyState({ title: "Not switched on", body: NONE_ALLOWED })], back: back() });
  const body: Node[] = [head];
  const cc = countryFor(ctx, d.country);
  if (canLive(ctx) || canSiteView(ctx)) {
    const suggested = suggestedBlock(suggestedSites(cc, SUGGESTED), new Set(d.connected), cc);
    body.push(countryLine(ctx, cc), ...findBlock(suggested));
  }
  // The window has no browser of its own to sign in with yet: it says where to connect one.
  else if (ctx.client === "desktop") body.push(meta(`Open ${ENV_NAME} on your phone.`, { size: 13, color: C.idle, lines: 2 }));
  else body.push(meta(PANEL_NO_DRAW, { size: 13, color: C.idle, lines: 3 }));
  return page(ctx, { title: ENV_NAME, body, back: back(), state: { q: "", found: {}, cc: cc ?? "" } });
}

// ===================================================================== which country

/**
 * WHICH COUNTRY'S SITES: every country the directory has sites of, by name, the one in use ticked. A tap keeps it on the account
 * (PUT /sites/country), so every device offers the same sites and opens them at the same country's addresses; "Work it out"
 * goes back to the phone number's country, then the device's.
 */
function countryPage(ctx: BotsCtx): ScreenResponse {
  // Switched off, there is no route to keep a country with: the page says so, as the sites page does.
  if (!sitesOn(ctx.user?.id)) {
    return page(ctx, { title: "Your country", body: [title("Your country"), emptyState({ title: "Not switched on", body: NONE_ALLOWED })], back: back() });
  }
  const current = typeof ctx.params.cc === "string" ? ctx.params.cc : "";
  const choose = (cc: string): ActionRef => call("PUT", `${SITES_API}/country`, { cc }, {
    ok: seq({ kind: "navigateBack" }, refresh),
    fail: oops("Couldn't change that just now. Try again."),
  });
  const tick = (on: boolean): Node | undefined => (on ? icon("check", { size: 18 }) : undefined);
  const all = [...DIRECTORY_COUNTRIES].map((cc) => ({ cc, name: countryName(cc) ?? cc })).sort((a, b) => a.name.localeCompare(b.name));
  const rowOf = (c: { cc: string; name: string }): Node => {
    const flag = flagOf(ctx, c.cc);
    const right = tick(c.cc === current);
    return listRow({ label: `${flag ? `${flag}  ` : ""}${c.name}`, onPress: choose(c.cc), chevron: false, ...(right ? { right } : {}) });
  };
  const mine = current ? all.find((c) => c.cc === current) : undefined;
  return page(ctx, {
    title: "Your country",
    back: back(),
    body: [
      title("Your country"),
      meta("The sites you're offered, and the addresses they open at, are this country's.", { size: 13, lines: 2 }),
      ...(mine ? [listCard([rowOf(mine)], { title: "Now" })] : []),
      listCard([listRow({ label: "Work it out for me", sub: "From your phone number, else this device", onPress: choose(""), chevron: false })]),
      listCard(all.map(rowOf), { title: "All countries" }),
    ],
  });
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
    ok: seq(toast(`${name} added`), { kind: "navigate", screenId: SCREENS.sitePortrait, params: { site }, replace: true } as ActionRef),
    fail: oops("Couldn't save that just now. Try again."),
  });
  // The site, the whole screen, as a browser shows it: its own page under a strip that says whose page it is.
  return browserPage(ctx, {
    title: name,
    bar: browserBar(name, site, back()),
    under: trustLine(name),
    view: siteView({
      mode: "signin", url, home: `${new URL(url).origin}/`, site: host,
      hosts: [site, ...SIGN_IN_HANDOFFS], scripts: SCRIPTS,
    }, { ctx, onComplete: connected }),
    nav: "settings",
  });
}

/**
 * THE STRIP OVER A SITE: the way out, the site's own logo, its name, and a padlock with the address it is on, so what they are
 * about to type a password into is never a guess. A browser's address bar, made small.
 */
export function browserBar(name: string, site: string, close: ActionRef): Node {
  const logo = siteIconNode(site, 22) ?? icon("link", { size: 16 });
  return row([
    labelled(box([icon("close", { size: 20 })], { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center", flexShrink: 0 }, close), "Close"),
    box([logo], { width: 34, height: 34, borderRadius: 10, borderWidth: 1, borderColor: C.line, backgroundColor: C.paper, alignItems: "center", justifyContent: "center", flexShrink: 0, overflow: "hidden" }),
    col([
      text(name, { size: 15, weight: 600, lineHeight: 19, lines: 1 }),
      row([icon("lock", { size: 11, color: C.meta }), text(site, { size: 12, color: C.meta, lineHeight: 15, lines: 1 })], { gap: 4, alignItems: "center" }),
    ], { flexGrow: 1, flexShrink: 1, minWidth: 0, gap: 1 }),
  ], { gap: 10, alignItems: "center", paddingHorizontal: 10, paddingVertical: 8, minHeight: 56, borderBottomWidth: 1, borderBottomColor: C.divider, backgroundColor: C.paper });
}

/** One quiet line under the strip: how this works, in the words that matter (the password is theirs and the site's). */
const trustLine = (name: string): Node =>
  row([text(`Sign in the way you always do. Your password goes only to ${name}, never to X0 Bot.`, { size: 12, color: C.meta, lineHeight: 16, lines: 2 })],
    { paddingHorizontal: 16, paddingVertical: 8, backgroundColor: C.surface });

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
  screen<SitesLoad>({
    id: SCREENS.sites,
    // Whether this person has sites at all, and which they connected (so a suggested one says "Connected"). The suggested
    // sites' logos are files in this image (every directory site has one: tests/site-logos.test.ts), so nothing is waited for.
    load: async (ctx, deps) => {
      if (!sitesOn(ctx.user?.id)) return { on: false, connected: [] };
      const sites = await loadSites(deps, ctx.user?.id);
      return { on: true, connected: (sites?.logins ?? []).map((l) => l.site), ...(sites?.country ? { country: sites.country } : {}) };
    },
    build: (ctx, d) => sitesPage(ctx, d ?? { on: false, connected: [] }),
  }),
  screen<undefined>({
    id: SCREENS.siteCountry,
    load: () => Promise.resolve(undefined),
    build: (ctx) => countryPage(ctx),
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
