/**
 * WHAT THE PHONE RUNS ON A SITE (docs/sites.md "Signed in on the phone").
 *
 * A person signs in to a site on their own phone, in a real WebView inside the app, and stays signed in there the
 * way any browser does. Nothing of that session ever comes here. What comes here is what a page SAID — its words —
 * read on the phone and sent as text, which this server turns into a card exactly as it always has.
 *
 * These are the scripts the phone runs in that WebView. They live on the server, not in the app, for the reason
 * the old panel page did: they change the afternoon this server deploys, with no store build and no OTA.
 *
 *   PAGE_SHAPE   what kind of page this is: a sign-in, a page with a way to sign in on it, or neither
 *   FIND_LOGIN   from any page of the site, get to its sign-in: press the site's own "Sign in" or "Log in"
 *   READ_PAGE    the words and elements of the page, by the same walk the server's own reader does
 *   pageShape(s) PAGE_SHAPE for one site; signInNote(url) what its last look said of the way in
 *
 * Each is an EXPRESSION that evaluates to a plain object. How it reaches the app (the WebView's postMessage) is the
 * component's business, so the same text can be evaluated here in a test, in a real Chromium, word for word.
 *
 * WHY A RICHER RULE THAN THE SERVER'S. The server says "signed out" when the address or title says sign-in, or a
 * password box is on the page. That misses how the sites people here use most actually sign in: Swiggy and Zomato
 * open a phone-number drawer on the same page, with no new address and no password — a number, then a code. So a
 * sign-in here is also a box for a phone, an email or a code next to a button that sends it. The words are in signInWords.ts.
 *
 * HELD TO A SIZE. The phone draws nothing at all for a script over 20 000 characters, so what goes there is code only (lean).
 */
import { READ_PAGE as SERVER_READ_PAGE } from "../web/browser/engine.js";
import { lean, SIGN_IN_JS } from "./signInWords.js";

/** The same visibility test the server's reader uses, so "on the page" means the same thing on both sides. */
const VISIBLE = `function visible(el) {
    try { if (el.checkVisibility && !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false; } catch (e) {}
    var s = getComputedStyle(el); if (!s) return false;
    if (s.display === "none" || s.visibility === "hidden" || Number(s.opacity) === 0) return false;
    var r = el.getBoundingClientRect();
    return r.width > 1 && r.height > 1;
  }
  // A BOX DRAWN SEE-THROUGH UNDER ITS OWN LABEL until it is touched (Airbnb's "Phone number or email"): it is there, whatever its opacity says.
  function faded(el) {
    var r = el.getBoundingClientRect(), s = getComputedStyle(el);
    if (r.width < 40 || r.height < 10 || !s || s.visibility === "hidden") return false;
    var hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2), p = el;
    for (var i = 0; hit && p && p !== document.body && i < 6; i++, p = p.parentElement) if (p.contains(hit)) { var t = String(p.innerText || "").trim(); if (t) return t.length < 200; }
    return false;
  }
  function all(q) { return Array.prototype.slice.call(document.querySelectorAll(q)); }`;

/** A site's page while it is still on its way from the press on "Sign in" (FIND_LOGIN), in the window, whose next look would go to the site's home. */
const PRESS_MS = 6_000;
/** How long a page that looks half empty is given after a sign-in, before it is taken for the site with them in. */
const SPARSE_MS = 15_000;

/**
 * THE KIND OF PAGE THIS IS.
 *
 *   signIn     a sign-in is being asked for right now: a password box, a box for a phone, an email or a one-time code beside a button that
 *              sends it, a row of boxes for a code, buttons to go on with another company's account, or an address or title that says so
 *              with somewhere to type; and always on another company's page (Google's account chooser has no box, and is not the site with them in)
 *   loginLink  the page offers a way to sign in ("Login / Register", a link to /login), which a signed-in page does not
 *   wall       a check for people stands before the site ("Just a moment…", "Verify you are human"), which only they can pass
 *   inside     there is a way out on it and no way in: they are signed in here already
 *
 * IN THE MIDDLE OF A SIGN-IN NOTHING IS OVER TILL IT IS. The app calls them signed in when a sign-in was on screen and is not any more, and
 * a code page with boxes nobody named, or "approve it on your other phone", used to read as "not any more": the page was closed on them before
 * they had the code in. So once a sign-in has been seen on a site, the script remembers it (the page's own sessionStorage), and says signIn on
 * through a page that asks for a code or an approval, one whose address is a step of it, and for a while one with next to nothing on it.
 *
 * Through, the address it answers carries two things for the server after a "#x0=" (signInNote): where on the site the sign-in was, so the next
 * person starts there, and the name the page greets them by, so two accounts can be told apart. Never anything that was typed, and never the rest
 * of the address they landed on.
 */
const shapeScript = (site: string, fresh = false): string => lean(`(function () {
  ${VISIBLE}
  ${SIGN_IN_JS}
  var SITE = ${JSON.stringify(site)}, phone = typeof window !== "undefined" && !!window.ReactNativeWebView, host = String(location.hostname || ""), path = String(location.pathname || "/");
  var mem = {}; try { mem = JSON.parse(sessionStorage.getItem("__x0in") || "{}") || {}; } catch (e) { mem = (typeof window !== "undefined" && window.__x0in) || {}; }
  function keep() { try { sessionStorage.setItem("__x0in", JSON.stringify(mem)); } catch (e) { if (typeof window !== "undefined") window.__x0in = mem; } }
  var FRESH = ${fresh ? "true" : "false"};
  // Come from another address of the site, or from another company's: a sign-in was going on there, and this page's storage may be the new one's.
  var from = ""; try { from = document.referrer ? new URL(document.referrer).hostname : ""; } catch (e) {}
  if (from && from !== host) { mem.fresh = 1; if (!mem.saw) { mem.saw = 1; keep(); } }
  // ANOTHER ACCOUNT ON THE SAME SITE: what the first one left in the page's own storage goes, once, before anything is looked at.
  if (FRESH && !mem.fresh) {
    mem = { fresh: 1 }; keep();
    var left = 0; try { left = localStorage.length; localStorage.clear(); } catch (e) {}
    try { indexedDB.databases().then(function (ds) { ds.forEach(function (d) { indexedDB.deleteDatabase(d.name); }); }); } catch (e) {}
    if (left) { window.__x0going = Date.now(); location.reload(); return null; }
  }
  if (!phone && typeof window !== "undefined" && window.__x0going && Date.now() - window.__x0going < ${PRESS_MS} && !all("input[type=password],input[type=tel],input[type=email]").some(visible)) return null;
  var where = (location.href + " " + document.title).toLowerCase();
  var byWords = !about(path) && (/\\b(sign[\\s-]?in|signin|log[\\s-]?in|login|auth|account\\/access)\\b/.test(where) || saysIn(tidy(document.title)));
  function kind(b) { return (b.getAttribute("type") || "text").toLowerCase(); }
  function said(b) {
    var l = ""; try { l = b.labels && b.labels[0] ? b.labels[0].innerText : ""; } catch (e) {}
    return [b.getAttribute("placeholder"), b.getAttribute("aria-label"), b.getAttribute("name"), b.getAttribute("id"), b.getAttribute("autocomplete"), l].join(" ").toLowerCase();
  }
  var boxes = all("input").filter(function (b) { return !/^(hidden|submit|button|checkbox|radio|image|file|reset|range|color)$/.test(kind(b)) && kind(b) !== "search" && !/\\bsearch\\b/.test(said(b)) && (visible(b) || faded(b)); });
  var password = boxes.some(function (b) { return kind(b) === "password"; });
  // A CODE: a box that says so, one made for a few digits, or a row of boxes for one digit each. Not a coupon's, and not a postal code's.
  var few = boxes.filter(function (b) { return b.maxLength === 1 || (b.maxLength === 2 && b.getBoundingClientRect().width < 70); });
  var code = few.length >= 4 || boxes.some(function (b) {
    var w = said(b); if (/promo|coupon|voucher|gift|discount|referral|invite|pin.?code|postal|zip|country|area|cvv|cvc|search|quantity|qty/.test(w)) return false;
    return /one-time-code|\\botp\\b|one.?time|passcode|verification|verify|\\b(2fa|mfa|totp)\\b|(security|auth\\w*|login|sms|digit) ?code|\\d.?digit/.test(w)
      || (b.maxLength >= 4 && b.maxLength <= 8 && (/numeric|tel/.test(b.getAttribute("inputmode") || "") || /^(tel|number)$/.test(kind(b))));
  });
  var pressable = all("button, a, [role=button], input[type=submit]").filter(visible);
  var out = pressable.some(function (c) { return saysOut(label(c)) || (c.tagName === "A" && outAddress(there(c.href))); });
  var ask = boxes.filter(function (b) { return /^(tel|email)$/.test(kind(b)) || /phone|mobile|e-?mail|user.?(name|id)|log.?in|member.?id|customer.?id|\\bcode\\b/.test(said(b)); });
  function sender(l) { return /^(continue|next|(send|get|request|generate) (me )?((an?|the|my) )?(otp|code|one ?time|verification)|verify|proceed|submit)\\b/i.test(l) && !/recharge|\\bpay|checkout|cart|shopping|search/i.test(l) || saysIn(l); }
  // Some sites draw their buttons as plain boxes that take a tap (Ola's "Next", Groww's "Continue with Google"): looked through only where there is something to find.
  function drawn(test) { return all("div,span").filter(function (d) { var t = d.textContent || ""; return t.length > 1 && t.length < 40 && test(label(d)) && visible(d) && getComputedStyle(d).cursor === "pointer"; }); }
  var sends = pressable.filter(function (c) { return sender(label(c)); });
  if (ask.length) sends = sends.concat(drawn(sender));
  // Beside a button that sends it: in the same form or part of the page, and not the newsletter at its foot. Further apart than that (a page built of
  // boxes in boxes: Urban Company, ixigo), the part that holds them both has to say it is a sign-in.
  var asked = ask.some(function (b) {
    if (b.closest && b.closest("footer,[role=contentinfo]")) return false;
    var p = b; for (var i = 0; p && i < 24; i++, p = p.parentElement) {
      if (p === document.body && pressable.length > 12) return false;
      if (!sends.some(function (c) { return p.contains(c); })) continue;
      var t = String(p.innerText || "");
      if (/newsletter|subscribe|notify me/i.test(t.slice(0, 600)) && !/\\blog.?in\\b|\\bsign.?(in|up)\\b|\\botp\\b/i.test(t)) return false;
      if (i < 7) return true;
      if (t.length > 1500 || /recharge|pay (your )?bill|download|get the app/i.test(t)) return false;
      if (/\\botp\\b|one.?time|verification code|\\blog.?in\\b|\\bsign.?in\\b|by (continuing|proceeding)/i.test(t)) return true;
    }
    return false;
  });
  // One that draws its own number pad has no box at all (magicpin's): it asks for the number, over a button that sends the code.
  var pad = !ask.length && all("button, a, [role=button], div, span").some(function (c) { return (c.textContent || "").length < 24 && /^(send|get|request) (an? |the )?(otp|code)$/i.test(label(c)) && visible(c); })
    && /enter (your |the )?(\\d+.digit )?(mobile|phone)( number)?/i.test(String((document.body && document.body.innerText) || ""));
  // A sign-in in a page of its own inside this one (Apple's, a newspaper's).
  var framed = all("iframe").some(function (f) {
    var at = String(f.src || ""), r = f.getBoundingClientRect();
    return r.width > 240 && r.height > 220 && visible(f) && !/^https:\\/\\/[^\\/]*(google|gstatic|recaptcha|cloudflare|facebook|hcaptcha|doubleclick)\\./i.test(at) && /^https:\\/\\/(idmsa|id|login|auth|accounts?|signin|sso)\\.|\\/(log-?in|sign-?in|auth)([\\/?#]|$)/i.test(at);
  });
  var others = pressable.some(function (c) { return byOther(label(c)); }) || (byWords && !out && drawn(byOther).length > 0);
  var loginLink = !out && pressable.some(function (c) { return saysIn(label(c)) || (c.tagName === "A" && label(c) && inAddress(there(c.href))); });
  // THE WORDS ARE NEVER ENOUGH ON THEIR OWN. An error page at /login says "login" in its address too: Amazon's /ap/signin without its query
  // string is a 404, and a proxy's "upstream request failed" at zomato.com/login passed as a sign-in the first time this ran. A sign-in always
  // has somewhere to type, or another company's button, so it has to have that.
  var away = SITE ? !(host === SITE || host.slice(-SITE.length - 1) === "." + SITE) && !(SITE.slice(-host.length - 1) === "." + host)
    : /(^|\\.)(accounts\\.google|appleid\\.apple|facebook|login\\.microsoftonline|login\\.live|okta|auth0|onelogin)\\.com$/.test(host);
  var step = /(^|[\\/_.-])(otp|mfa|2fa|totp|verify|verification|challenge|checkpoint|two[-_]?(step|factor)\\w*|recover|sso|saml2?|oauth2?|authorize|callback|consent|approve)([\\/_.-]|$)/i.test(path);
  // A code is asked for beside "Not you? Log out" too; the rest never is.
  var signIn = away || code || (!out && (password || asked || pad || others || framed || (byWords && boxes.length > 0))) || (out && password && byWords);
  if (SITE === "facebook.com" && /^\\/(login|checkpoint|two_step_verification|two_factor|recover)/.test(path)) signIn = true;
  if (signIn) { if (!away) { mem.saw = 1; if (!location.search) mem.at = path; } else mem.saw = 1; mem.gone = 0; mem.clear = 0; keep(); }
  else if (mem.saw && (!out || pressable.length < 8)) {
    var text = String((document.body && document.body.innerText) || ""), now = Date.now();
    if (!mem.gone || mem.on !== path) { mem.gone = now; mem.on = path; }
    var waits = text.length < 2500 && /\\b(approve|authenticator|verification code|one.?time (code|password)|enter (the|your) (\\d.?digit )?(code|otp)|we (just )?(sent|texted|emailed)|check your (phone|email|inbox|messages|device|other device)|(open|tap) .{0,40}\\b(app|notification)|verify (it.?s you|your identity)|two.?(step|factor)|magic link|scan (the|this) (qr|code))\\b/i.test(text);
    if (!loginLink && (waits || step || (!out && pressable.length < 8 && text.length < 600 && now - mem.gone < ${SPARSE_MS}))) signIn = true;
    keep();
  }
  // THE ADDRESS, WITHOUT WHAT FOLLOWS ITS PATH: a page just signed in to often has a key of theirs there, and it goes to our server.
  var url = location.origin ? location.origin + path : location.href;
  if (mem.saw && !signIn && !loginLink) {
    // The window takes one look for an answer; the phone takes two of its own.
    if (!phone && typeof window !== "undefined") { mem.clear = (mem.clear || 0) + 1; keep(); if (mem.clear < 2) return null; }
    var who = ""; pressable.concat(all("h1,h2,h3,header span,header p")).slice(0, 400).some(function (e) {
      var m = /^(?:hello|hi|hey|welcome(?: back)?|namaste|hola|olá|bonjour|hallo)[ ,]+([\\p{L}][\\p{L}\\p{M} .'-]{1,30})/iu.exec(String(e.innerText || "").trim().split("\\n")[0].replace(/\\s+/g, " ").trim());
      if (m && !/^(there|guest|user|again|friend|to|back|and|you|welcome|everyone|customer)\\b/i.test(m[1]) && !saysIn(tidy(m[1]))) who = m[1].trim(); return !!who;
    });
    url = (location.origin || "https://" + host) + "/#x0=" + encodeURIComponent(JSON.stringify({ i: mem.at || "", w: who }));
  }
  // The walk to the sign-in (FIND_LOGIN) is over once one is here.
  if (typeof window !== "undefined") window.__x0asks = signIn;
  // A CHECK FOR PEOPLE stands before the site: theirs to pass, so the app shows it. INSIDE: a way out and no way in, so they are signed in already.
  var words = String((document.body && document.body.innerText) || ""), wall = !signIn && words.length < 1000
    && /just a moment|(verify|confirm|prove)(ing)? (that )?you('| a)re (a |not a )?(human|robot)|are you (a )?(human|robot)|not a robot|press (and|&) hold|security (check|verification)|(solve|complete|enter|type) (the |this |a )?captcha/i.test(document.title + " " + words);
  return { url: url, title: document.title, signIn: signIn, loginLink: loginLink, wall: wall, inside: !FRESH && out && !signIn && !loginLink };
})()`);

/** Any site's page, the site not named: what the act's look asks (act/page.ts). */
export const PAGE_SHAPE = shapeScript("");

/** The same for one site: being anywhere else is still being on the way in. `fresh`: another account is being added to a site they already have one on. */
export const pageShape = (site: string, o: { fresh?: boolean } = {}): string => shapeScript(site, o.fresh === true);

/** What a sign-in's last look said beside the page's address: where on the site it was, and the name it greets them by. Both checked: a page wrote them. */
export function signInNote(url: unknown, site: string): { signIn?: string; who?: string } {
  const m = typeof url === "string" ? /^(https:\/\/[^/?#]+)[^#]*#x0=(.{1,600})$/.exec(url) : null;
  if (!m) return {};
  let v: { i?: unknown; w?: unknown };
  try { v = JSON.parse(decodeURIComponent(m[2]!)) as typeof v; } catch { return {}; }
  if (!v || typeof v !== "object") return {};
  const host = new URL(m[1]!).hostname.toLowerCase();
  // An address that is plainly a sign-in's, and nobody's own: no long number or key in it.
  const at = typeof v.i === "string" && /^(?:\/[a-z0-9_.-]{1,40}){1,5}\/?$/i.test(v.i) && /log-?_?in|sign-?_?in|logon|auth|account|anmelden/i.test(v.i) && !/\d{4,}|[a-f0-9]{12,}|out/i.test(v.i) ? v.i : "";
  const who = typeof v.w === "string" ? v.w.replace(/[^\p{L}\p{M} .'-]/gu, "").trim().slice(0, 30) : "";
  return { ...(at && (host === site || host.endsWith(`.${site}`)) ? { signIn: `${m[1]}${at}` } : {}), ...(who.length >= 2 ? { who } : {}) };
}

/**
 * FROM ANY PAGE OF THE SITE TO ITS SIGN-IN: the site's own way there, never an address we made up, which would be a guess at where the site
 * keeps its sign-in, and a wrong guess is a 404 on a page we said was the login. In this order: a button that says so ("Sign in", "Login /
 * Register", in the site's own language), a link whose address is a sign-in's, one the site keeps in a closed menu (opened by its address, so the
 * menu is never waited on), its "Account" or "Profile", and last its menu, with the sign-in pressed as it opens. Never "Continue with Google": whose
 * account it is, is theirs to choose. A site whose sign-in is a drawer (Swiggy, Zomato) opens it the same way. It answers what it pressed first, or null.
 */
export const FIND_LOGIN = lean(`(function () {
  ${VISIBLE}
  ${SIGN_IN_JS}
  var me = window.__x0walk = (window.__x0walk || 0) + 1, pressed = window.__x0pressed = window.__x0pressed || [], tries = 0, rest = 2500, from = location.href;
  // The moment they touch the page themselves it is theirs, and nothing is pressed under their finger.
  if (!window.__x0hand) { window.__x0hand = 1; ["pointerdown", "keydown"].forEach(function (k) { addEventListener(k, function (e) { if (e.isTrusted) window.__x0touched = 1; }, true); }); }
  function times(c) { return pressed.filter(function (x) { return x === c; }).length; }
  function onTop(c) { var r = c.getBoundingClientRect(), h = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !h || c.contains(h) || h.contains(c); }
  // Once each. The way in itself once more where the first press did nothing, the page not being ready for it yet; never under what it opened.
  function free(c, way) { var n = times(c); return n === 0 || (way && n === 1 && onTop(c)); }
  // The button of a form already open ("Login" under a number box) is theirs to press, once they have typed: it is not the way to it.
  function ofForm(c) {
    if (c.tagName === "A") return false;
    var p = c; for (var i = 0; p && p !== document.body && i < 5; i++, p = p.parentElement) if (Array.prototype.some.call(p.querySelectorAll("input[type=password],input[type=tel],input[type=email]"), visible)) return true;
    return false;
  }
  // "Login / Register", "Sign in to your account", and not somebody else's: "International Patients Login" is a last resort.
  function theirs(l) {
    var w = " " + l.toLowerCase().replace(/\\//g, " ").replace(/\\s+/g, " ") + " "; IN_W.forEach(function (x) { w = w.split(" " + x + " ").join("  "); });
    return w.replace(/ (register|registration|sign|up|signup|join|create|new|account|a|an|the|your|my|member|members|customer|user|or|and|to|for|now|here|please|with|email|mobile|phone|number|otp)(?= )/g, " ").trim().split(/\\s+/).length < 2;
  }
  function best(list, least) {
    var top = null, most = least || 0;
    list.forEach(function (c) {
      var l = label(c), n = 0, to = c.tagName === "A" ? there(c.href) : "";
      if (byOther(l) && !/\\bemail\\b/i.test(l) || saysOut(l) || outAddress(to) || about(to) || otherDoor(l) || otherDoor(to) || !free(c, true) || ofForm(c)) return;
      if (/^(sign ?in|log ?in)$/i.test(l)) n = 100; else if (saysIn(l)) n = (theirs(l) ? 90 : 45) - l.length / 4; else if (l && inAddress(to)) n = 60;
      if (n > most) { most = n; top = c; }
    });
    return top;
  }
  var ACCOUNT = /^((my|your) )?(account|profile)$|^(you|me|mein konto|mi cuenta|minha conta|mon compte|il mio account|hesabım|akun|аккаунт)$/i;
  function press(c, ms) { window.__x0going = Date.now(); rest = ms; from = location.href; pressed.push(c); try { c.click(); } catch (e) { return { clicked: null }; } return { clicked: label(c).slice(0, 60) || "sign in" }; }
  // What an icon with no words says of itself: a little person at the top of a shop is its way in.
  function icon(c) { var i = c.querySelector("img,svg,i,span"); return [c.id, typeof c.className === "string" ? c.className : "", c.getAttribute("data-testid"), i && (i.getAttribute("alt") || i.getAttribute("src")), i && i.getAttribute("class")].join(" ").replace(/([a-z])([A-Z])/g, "$1 $2"); }
  function look() {
    // And a plain box that takes a tap and says "Login" (Apollo's, Ola's): the innermost, since a tap goes up and not down.
    var boxy = all("div,span,li,p").filter(function (d) { return d.childElementCount < 4 && (d.textContent || "").length < 40 && !(d.closest && d.closest("a,button,[role=button]")) && saysIn(label(d)) && visible(d) && getComputedStyle(d).cursor === "pointer"; });
    boxy = boxy.filter(function (d) { return !boxy.some(function (o) { return o !== d && d.contains(o); }); });
    var every = all("button, a, [role=button], [role=link], [role=tab]").concat(boxy), seen = every.filter(visible);
    // "Get our app" over the page, with a way past it.
    var past = every.concat(all("div,span,p").filter(function (d) { return (d.textContent || "").length < 40; })).filter(function (c) { return /^(continue|stay|keep|go) (on|in|to|with|using)( the)?( mobile)? (web|browser|website|site)$/i.test(label(c)) && visible(c) && free(c); })[0]; if (past) return press(past, 700);
    var pick = best(seen, 50); if (pick) return press(pick, 2500);
    var kept = every.filter(function (c) { return c.tagName === "A" && !visible(c) && /^https:/.test(c.href) && new URL(c.href).hostname.split(".").slice(-2).join(".") === location.hostname.split(".").slice(-2).join("."); });
    pick = best(kept); if (pick && inAddress(there(pick.href))) { window.__x0going = Date.now(); rest = 2500; pressed.push(pick); location.href = pick.href; return { clicked: label(pick).slice(0, 60) || "sign in" }; }
    // A way out on the page: they are in already, and there is nothing to look for.
    if (seen.some(function (c) { return saysOut(label(c)) || (c.tagName === "A" && outAddress(there(c.href))); })) { tries = 99; return { clicked: null }; }
    pick = seen.filter(function (c) { return free(c) && (ACCOUNT.test(label(c)) || (c.tagName === "A" && /^\\/(my-?)?(account|profile)\\/?$/i.test(there(c.href)))); })[0]; if (pick) return press(pick, 900);
    pick = seen.filter(function (c) { return free(c) && !label(c) && /(^|[^a-z])(user|profile|account|log-?in|sign-?in)([^a-z]|$)/i.test(icon(c)); })[0]; if (pick) return press(pick, 900);
    pick = best(seen); if (pick) return press(pick, 2500);
    pick = seen.filter(function (c) { return free(c) && /\\b(menu|navigation|hamburger)\\b/i.test([c.getAttribute("aria-label"), c.getAttribute("title"), c.id, typeof c.className === "string" ? c.className : ""].join(" ")); })[0];
    return pick ? press(pick, 600) : { clicked: null };
  }
  // STILL ON ITS WAY. The app asks once a page, and a page is seldom ready at once: its button is drawn a moment later, a menu opens, "Account" leads
  // to a page of its own with "Sign in" on it. So the walk goes on here by itself for a few seconds, till a sign-in shows or they take over.
  function going() { return window.__x0going && Date.now() - window.__x0going < (location.href !== from ? 800 : rest); }
  function again() {
    if (window.__x0walk !== me || window.__x0asks || window.__x0touched || ++tries > 12) return;
    if (!going()) look();
    setTimeout(again, 700);
  }
  setTimeout(again, 700);
  return window.__x0going && Date.now() - window.__x0going < 800 ? { clicked: "going" } : look();
})()`);

/** The page as the server's reader would read it: the same walk, run on the phone instead. */
export const READ_PAGE = `(${SERVER_READ_PAGE})()`;
