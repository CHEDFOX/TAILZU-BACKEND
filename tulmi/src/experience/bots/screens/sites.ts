/**
 * WHAT A SITE SAID, ON A SCREEN (src/sites, docs/sites.md, CLOUD_BROWSER — off).
 *
 *   sitesScreens   bots.sites: the things being watched, the sites they are signed in to, and a search that finds a site by name
 *                  and signs in at THAT SITE'S OWN page (src/sites/catalog.ts)
 *
 * EVERY CARD SAYS WHERE IT CAME FROM AND WHEN. `readLine()` is under each one — "from swiggy.com · checked 4 min ago" —
 * because a card read an hour ago that looks live is worse than no card: somebody stands at a door for a parcel that
 * has not moved. The stages are the SITE's own words, never ours, so a parcel never acquires a biryani's "Cooking".
 *
 * NOTHING HERE ACTS. There is no button that presses anything on a site. What is owed is shown as the page wrote it,
 * and paying is the hand-off every other screen already uses: their own UPI, their own PIN.
 *
 * One screen id serves the phone and the window, as everything else here does.
 */
import type { ActionRef, Node, ScreenResponse } from "../../../../../shared/types/sdui.js";
import {
  type BotsCtx, C, RADIUS, back, box, button, call, canLive, canSiteView, card, col, divider, emptyState, listCard, listRow, liveView, meta,
  page, row, SCREENS, sectionLabel, seq, siteView, text,
} from "../kit.js";
import { screen, type BotsScreen } from "../registry.js";
import {
  NONE_ALLOWED, NOTHING_WATCHED, PANEL_NO_DRAW, PANEL_NO_OPEN, SIGN_IN_AGAIN, SITES_API, STOPS_LINE,
  checkPath, loadPanel, loadSites, panelOrigin, readLine, signOutPath, watchPath,
  type PanelOpened, type SiteCard, type SiteWatchView, type SitesView,
} from "../sites.js";
import { SIGN_IN_HANDOFFS, catalogFor, catalogSite } from "../../../sites/catalog.js";
import { hostOf, serverBrowserOn, siteAllowed, siteOf } from "../../../sites/gate.js";
import { FIND_LOGIN, PAGE_SHAPE, READ_PAGE } from "../../../sites/phone.js";
import { panelPage as panelHtml } from "../../../sites/panelHost.js";
import { oops } from "./keybotParts.js";
import { loadPortraits, type LastRead, type PortraitsView } from "./sites/data.js";
import { historyReaders, siteCard } from "./sites/forYou.js";
import { field, inputBox, refresh, toast } from "./bots/parts.js";

/** The pips: one dot a stage, the last done one filled, the rest of the track grey. Drawn only when the site gave stages. */
function pips(stages: SiteCard["stages"]): Node[] {
  if (stages.length < 2) return [];
  const atIdx = Math.max(0, stages.map((s) => s.done).lastIndexOf(true));
  return [
    row(stages.flatMap((_s, i) => [
      box([], {
        width: 9, height: 9, borderRadius: 5, flexShrink: 0,
        backgroundColor: i <= atIdx ? C.ink : C.track,
      }),
      ...(i < stages.length - 1 ? [box([], { height: 2, flexGrow: 1, backgroundColor: i < atIdx ? C.ink : C.track })] : []),
    ]), { alignItems: "center", gap: 0 }),
    row(stages.map((s, i) => text(s.name, {
      size: 10, color: i === atIdx ? C.ink : C.idle, weight: i === atIdx ? 700 : 400, lines: 1,
    })), { justifyContent: "space-between", gap: 4 }),
  ];
}

/** One thing being watched. Everything in it was written by the site; the last line says which site, and when. */
function watchCard(w: SiteWatchView, now: number): Node {
  const c = w.card;
  const stop: ActionRef = call("DELETE", watchPath(w.id), undefined, {
    ok: seq(toast("I'll stop checking"), refresh),
    fail: oops("Couldn't stop watching that. Try again."),
  });
  const look: ActionRef = call("POST", checkPath(w.id), undefined, { ok: refresh, fail: oops("check that now") });
  return card([
    row([
      col([
        text(c?.title || w.label, { size: 16, weight: 600, lines: 2 }),
        ...(c?.line ? [meta(c.line, { size: 13 })] : []),
      ], { flexGrow: 1, flexShrink: 1, gap: 2 }),
    ], { gap: 12, alignItems: "flex-start" }),
    ...(c?.stages?.length ? [box(pips(c.stages), { gap: 4, marginTop: 11 })] : []),
    ...(c?.detail ? [divider(), text(c.detail, { size: 13, color: C.grey70, lines: 2 })] : []),
    ...(c?.owed ? [divider(), text(c.owed, { size: 14, weight: 600 })] : []),
    meta(readLine(w.site, w.readAt, now), { size: 11.5, color: C.idle }),
    divider(),
    row([
      button("Check now", look, { kind: "secondary", size: "md" }),
      button("Stop watching", stop, { kind: "quiet", size: "md" }),
    ], { gap: 10 }),
  ]);
}

/**
 * A site they are signed in to. Signing out here only forgets the slip; it does not sign them out of the site itself.
 * A row whose slip has stopped working offers the panel instead of "Forget": the thing it needs is a sign-in, and
 * making them forget first and find the site again would be a worse version of the same two taps.
 */
/** How the last read of its orders went, in words, for its row (0122). */
export function readWords(r: LastRead | undefined): string {
  if (!r) return "";
  if (r.outcome === "learned" || (r.outcome === "same" && r.orders > 0)) return `Your orders: ${r.orders} read`;
  if (r.outcome === "signed_out") return "Your orders: it asked to sign in again, so I couldn't read them. Trying again soon";
  if (r.outcome === "failed") return "Your orders: couldn't read them yet. Trying again soon";
  return "Your orders: nothing new";
}

function loginRow(ctx: BotsCtx, l: SitesView["logins"][number], watched: boolean, read?: LastRead): Node {
  const { site, who } = l;
  const forget = button("Forget", call("DELETE", signOutPath(site), undefined, {
    ok: seq(toast(`Forgotten ${site}`), refresh),
    fail: oops("Couldn't forget that site. Try again."),
  }), { kind: "quiet", size: "md" });
  // KEEPING AN EYE ON THEIR ORDERS, once they are signed in on the phone: the site's own orders page, read there.
  // Offered only where the catalog knows that page, and only while nothing on the site is being watched already.
  const orders = l.onPhone && !watched && canSiteView(ctx) ? catalogFor(site)?.orders : undefined;
  const watch = orders ? button("Watch orders", call("POST", `${SITES_API}/watch`, { url: orders, label: "Your orders" }, {
    ok: seq(toast("I'll keep an eye on your orders."), refresh),
    fail: oops("Couldn't start watching just now."),
  }), { kind: "secondary", size: "md" }) : undefined;
  // HELD ON THE PHONE, WITH A BROWSER HERE: it is only looked at while the app is open. Signing in once more, here, lets
  // it be looked at with the phone off (the clock, every CLOUD_BROWSER_EVERY_SEC).
  const move = l.onPhone && !l.needsSignIn && serverBrowserOn() && canLive(ctx)
    ? button("Check with phone off", { kind: "navigate", screenId: SCREENS.sitePanel, params: { url: catalogFor(site)?.signIn ?? `https://www.${site}/` } }, { kind: "secondary", size: "md" })
    : undefined;
  return listRow({
    label: catalogFor(site)?.name ?? site,
    sub: [l.needsSignIn ? SIGN_IN_AGAIN : who || (l.onPhone ? "Signed in on this phone" : "Signed in"), readWords(read)].filter(Boolean).join(" · "),
    chevron: false,
    right: l.needsSignIn && (canLive(ctx) || canSiteView(ctx)) ? signInButton(site) : move ?? watch ?? forget,
  });
}

/**
 * "Sign in": opens the panel screen at the site's OWN sign-in page where the catalog knows it (src/sites/catalog.ts),
 * and at the site itself where it does not. A shop's front page is not a sign-in: it is a page with a sign-in
 * somewhere on it, and leaving somebody to find it in a 412-wide window is leaving them to do our job.
 */
function signInButton(site: string): Node {
  const url = (catalogSite(site) ?? catalogFor(site))?.signIn ?? `https://${site}/`;
  return button("Sign in", { kind: "navigate", screenId: SCREENS.sitePanel, params: { url } }, { kind: "secondary", size: "md" });
}

/** Nothing connected yet: where to start (any site can be connected, so "no sites are set up" is never the words). */
const CONNECT_ONE = "Connect a site below, and what it says shows up here.";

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
    const line = row([
      col([
        text("", { size: 15, weight: 600, lineHeight: 20, bind: `${at}.name` }),
        // The host, so what they are about to sign in to is never a surprise.
        text("", { size: 12, color: C.meta, lineHeight: 16, bind: `${at}.host` }),
        // A site we have not checked says so: then the address above is the thing to look at.
        { ...text("", { size: 11.5, color: C.idle, lineHeight: 15, lines: 2, bind: `${at}.note` }), visibleIf: { truthy: `${at}.note` } } as Node,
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
    sectionLabel("Connect a site"),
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
      ? "Connecting opens the site's own sign-in, here on your phone. You stay signed in on this phone, and your password never reaches us."
      : "Connecting opens the site's own page in a browser that is yours, and you sign in there. Only the slip that keeps you signed in is kept — never your password.", { size: 12, color: C.idle, lines: 3 }),
  ];
}

function sitesPage(ctx: BotsCtx, d: (SitesView & { portraits?: PortraitsView }) | undefined): ScreenResponse {
  if (!d) return page(ctx, { title: "Sites", body: [emptyState({ title: "Not switched on", body: NONE_ALLOWED })], back: back() });
  const now = Date.now();
  const open = d.watches.filter((w) => w.state === "open");
  const done = d.watches.filter((w) => w.state !== "open");
  const body: Node[] = [];

  // FOR YOU, a card per site they order on (screens/sites/forYou.ts): what X0 has ready there and the last thing it did.
  // The first thing here, because it is what a connected site is for.
  const portraits = d.portraits?.portraits ?? [];
  if (portraits.length) {
    body.push(sectionLabel("For you"));
    for (const p of portraits) body.push(siteCard(p));
  }

  if (open.length) {
    body.push(sectionLabel("Happening now"));
    for (const w of open) body.push(watchCard(w, now));
    body.push(meta(STOPS_LINE, { size: 12, color: C.idle, lines: 2 }));
  } else {
    body.push(emptyState({ title: NOTHING_WATCHED, body: d.logins.length ? "" : CONNECT_ONE }));
  }

  if (done.length) {
    body.push(sectionLabel("Done"));
    for (const w of done.slice(0, 10)) {
      body.push(listRow({ label: w.card?.title || w.label, sub: w.card?.line || "Finished", chevron: false }));
    }
  }

  if (d.logins.length) {
    body.push(sectionLabel("Signed in"));
    const watched = new Set(open.map((w) => w.site));
    body.push(listCard(d.logins.map((l) => loginRow(ctx, l, watched.has(l.site), d.portraits?.reads?.find((r) => r.site === l.site)))));
    body.push(meta(d.logins.every((l) => l.onPhone)
      ? "You stay signed in on this phone, as in any browser. Nothing of it leaves the phone — only what a page says, to make the card."
      : "Only the slip that keeps you signed in is kept. Never your password.", { size: 12, color: C.idle, lines: 3 }));
  } else {
    body.push(sectionLabel("Signed in"));
    body.push(meta("Nothing yet.", { size: 13, color: C.idle, lines: 2 }));
  }

  // Finding a site by name, and signing in at its own page. Only offered to a build that can draw a panel: a
  // "Sign in" that opens a screen the app cannot render is a dead end with a name on it.
  if (canLive(ctx) || canSiteView(ctx)) body.push(...findBlock(signsInOnPhone(ctx)));
  // The window has no browser of its own to sign in with yet: it shows what the phone holds, and says where to add one.
  else if (ctx.client === "desktop") body.push(sectionLabel("Connect a site"), meta("Sign in to a site from X0 Bot on your phone: Connected apps, then Sites. What it reads shows here too.", { size: 13, color: C.idle, lines: 3 }));

  // THE PHONE'S READERS: one unseen SiteView for each watch whose turn it is, on a site held on this phone. The
  // server keeps the manners (phoneRead answers an early read from what it has), so this only says who reads.
  if (canSiteView(ctx)) {
    const onPhone = new Set(d.logins.filter((l) => l.onPhone && !l.needsSignIn).map((l) => l.site));
    for (const w of open.filter((x) => x.due && x.url && onPhone.has(x.site)).slice(0, READERS)) body.push(reader(w));
  }

  // The orders pages due a read, read here unseen, so a portrait fills in after a sign-in with nothing else to tap.
  body.push(...historyReaders(ctx, d.portraits?.readers ?? []));

  return page(ctx, { title: "Sites", body, back: back(), state: { q: "", found: {} } });
}

// ===================================================================== signed in on the phone (SiteView)

/** At most this many pages read at once on one screen: each is a real page load on their phone. */
const READERS = 2;

/** The scripts the phone runs on a site, from this server, so they change when it deploys (src/sites/phone.ts). */
const SCRIPTS = { shape: PAGE_SHAPE, findLogin: FIND_LOGIN, read: READ_PAGE };

/**
 * One unseen read of a watched page, on the phone. What it read goes straight to the server as the body ($event is
 * the read, whole), which makes the card; the list is read again once it has. A read that fails is left for the next
 * time the screen opens — nothing retries in a loop on somebody's phone.
 */
function reader(w: SiteWatchView): Node {
  const send: ActionRef = {
    kind: "callEndpoint", method: "POST", path: `${watchPath(w.id)}/read`, body: "$event",
    onSuccess: refresh,
  } as ActionRef;
  return siteView({ mode: "read", url: w.url!, site: w.site, hosts: [w.site], scripts: SCRIPTS }, { onResult: send });
}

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
  const connected = call("POST", `${SITES_API}/connected`, { site }, {
    ok: seq(toast(`Connected to ${name}`), { kind: "navigateBack" }, refresh),
    fail: oops("Couldn't save that just now. Try again."),
  });
  return page(ctx, {
    title: name,
    body: [
      siteView({
        mode: "signin", url, home: `${new URL(url).origin}/`, site: host,
        hosts: [site, ...SIGN_IN_HANDOFFS], scripts: SCRIPTS,
      }, { onComplete: connected, style: { flexGrow: 1, minHeight: 560, borderRadius: RADIUS.list } }),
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
  screen<(SitesView & { portraits?: PortraitsView }) | undefined>({
    id: SCREENS.sites,
    load: async (ctx, deps) => {
      const [sites, portraits] = await Promise.all([loadSites(deps, ctx.user?.id), loadPortraits(deps, ctx.user?.id)]);
      return sites ? { ...sites, ...(portraits ? { portraits } : {}) } : undefined;
    },
    build: (ctx, d) => sitesPage(ctx, d),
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
