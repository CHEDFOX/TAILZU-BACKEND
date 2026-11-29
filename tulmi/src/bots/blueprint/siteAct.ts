/**
 * STEPS ON A SITE, FOR A BOT THAT MAY ACT THERE — SEALED BY THE SERVER, DONE BY THE PHONE WHILE THE PERSON WATCHES.
 *
 *   sealSiteAct(o)   the steps checked (a few, on the site's own pages, none of them paying) and sealed with the server's key
 *   openSiteAct(t)   a sealed token read back, only for its owner and only within the hour
 *   siteActStep(a)   what the phone runs on each page it lands on: the next step, then the next, kept in the tab's own storage
 *
 * HOW IT REACHES THE PHONE. The way an order does (sites/history/phone.ts): a SiteView in "signin" mode whose shape says
 * "never a sign-in" and whose findLogin is the step runner. No new app build: it ships when the server does. Nothing runs
 * until the person taps the bot's card, the site stays the site (the SiteView holds it to its own hosts), they watch every
 * step happen on the site's own page, and Back stops it at once.
 *
 * WHAT IT WILL NEVER DO. Pay, place an order, or confirm a purchase: a step whose target says so is refused when it is sealed,
 * and the phone's runner refuses to press such a thing whatever it was told. The last of those is always the person's.
 */
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { getConfig } from "../../config.js";

export interface SiteStep {
  /** open an address on the site; click the thing that says `target`; type `value` into the field called `target`; pick `value` in the list called `target`. */
  do: "open" | "click" | "type" | "select";
  target: string;
  value?: string;
}

export interface SiteAct { id: string; userId: string; botId: string; bot: string; site: string; steps: SiteStep[]; why: string; exp: number }

export const SITE_STEPS_MAX = 12;
const TTL_MS = 60 * 60_000;
/** What paying, ordering or confirming a purchase is called: never a step. */
export const PAYING = /\b(?:pay(?:ment)?|place\s+order|confirm\s+(?:order|purchase|payment)|buy\s+now|checkout|check\s+out|proceed\s+to\s+(?:pay|checkout)|complete\s+(?:purchase|order)|submit\s+payment|upi|card\s+number|cvv|otp)\b/i;

function key(): string | null {
  try { return getConfig().CONNECTOR_TOKEN_KEY || null; } catch { return null; }
}
const sig = (body: string, k: string): string => createHmac("sha256", k).update(`x0-site-act-v1\n${body}`).digest("base64url").slice(0, 43);

const clean = (s: unknown, n: number): string => (typeof s === "string" ? s.replace(/\s+/g, " ").trim().slice(0, n) : "");

/** The steps said back in a line: "open the listings page, click Edit, type 12 into Stock". */
export function stepWords(steps: readonly SiteStep[]): string {
  return steps.map((s) => (s.do === "open" ? `open ${s.target}` : s.do === "click" ? `press "${s.target}"` : s.do === "type" ? `type "${s.value ?? ""}" into ${s.target}` : `pick "${s.value ?? ""}" in ${s.target}`)).join(", ");
}

export function sealSiteAct(o: { userId: string; botId: string; bot: string; site: string; steps: unknown; why: string; now: number }):
  { ok: true; token: string; preview: string } | { ok: false; errors: string[] } {
  const k = key();
  if (!k) return { ok: false, errors: ["Steps on a site aren't set up on this server."] };
  const raw = Array.isArray(o.steps) ? o.steps : [];
  if (!raw.length) return { ok: false, errors: ["Give the steps to do."] };
  if (raw.length > SITE_STEPS_MAX) return { ok: false, errors: [`At most ${SITE_STEPS_MAX} steps at a time.`] };
  const steps: SiteStep[] = [];
  for (const s of raw as Array<Record<string, unknown>>) {
    const d = s?.do;
    if (d !== "open" && d !== "click" && d !== "type" && d !== "select") return { ok: false, errors: ["A step is open, click, type or select."] };
    const target = clean(s.target, 160), value = clean(s.value, 300);
    if (!target) return { ok: false, errors: ["Each step names what it is on."] };
    if ((d === "type" || d === "select") && !value) return { ok: false, errors: [`"${target}": say what to ${d === "type" ? "type" : "pick"}.`] };
    if (d === "open") {
      let host = "";
      try { const u = new URL(target); host = u.protocol === "https:" ? u.hostname.toLowerCase().replace(/^www\./, "") : ""; } catch { host = ""; }
      if (!host || !(host === o.site || host.endsWith(`.${o.site}`))) return { ok: false, errors: [`"open" takes an https address on ${o.site}.`] };
    }
    if (PAYING.test(target) || PAYING.test(value)) return { ok: false, errors: ["Paying, placing an order or confirming a purchase is always the person's own step. Stop before it."] };
    steps.push({ do: d, target, ...(value ? { value } : {}) });
  }
  const act: SiteAct = { id: randomUUID(), userId: o.userId, botId: o.botId, bot: clean(o.bot, 60), site: o.site, steps, why: clean(o.why, 200), exp: o.now + TTL_MS };
  const body = Buffer.from(JSON.stringify(act), "utf8").toString("base64url");
  return { ok: true, token: `${body}.${sig(body, k)}`, preview: stepWords(steps) };
}

export function openSiteAct(token: unknown, userId: string, now = Date.now()): SiteAct | null {
  const k = key();
  if (!k || typeof token !== "string" || token.length > 12_000) return null;
  const [body, s] = token.split(".");
  if (!body || !s) return null;
  const want = Buffer.from(sig(body, k)), got = Buffer.from(s);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  try {
    const a = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as SiteAct;
    return a.userId === userId && a.exp > now && Array.isArray(a.steps) ? a : null;
  } catch { return null; }
}

/** The address a bot's answer carries for its card (bots/tools.ts opens); turnActions draws it as the step screen's button. */
export const SITE_ACT_SCHEME = "x0-act:";

/**
 * THE RUNNER, on each page the steps land on. It answers at once ({ clicked: null }) and works on timers, as the order's does:
 * a page just loaded has not drawn its buttons yet. The step it is on is kept in sessionStorage under the act's id, so a page
 * that changes after a press carries on from the next step, and nothing is done twice.
 */
export function siteActStep(a: Pick<SiteAct, "id" | "steps">): string {
  return `(function () {
  var KEY = ${JSON.stringify(`x0-act-${a.id}`)};
  var STEPS = ${JSON.stringify(a.steps)};
  var PAYING = ${PAYING.toString()};
  if (window.__x0act === KEY + location.href) return { clicked: null };
  window.__x0act = KEY + location.href;
  function norm(s) { return String(s || "").toLowerCase().replace(/[^a-z0-9\\u0900-\\u097f]+/g, " ").replace(/\\s+/g, " ").trim(); }
  function visible(el) {
    try { if (el.checkVisibility && !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false; } catch (e) {}
    var s = getComputedStyle(el); if (!s || s.display === "none" || s.visibility === "hidden") return false;
    var r = el.getBoundingClientRect(); return r.width > 1 && r.height > 1;
  }
  function said(el) { return String(el.innerText || el.value || el.getAttribute("aria-label") || el.getAttribute("title") || "").replace(/\\s+/g, " ").trim(); }
  var st = 0;
  try { st = Number(sessionStorage.getItem(KEY) || "0") || 0; } catch (e) { st = 0; }
  function save(n) { try { sessionStorage.setItem(KEY, String(n)); } catch (e) {} }
  function innermost(list) { return list.filter(function (a) { return !list.some(function (b) { return b !== a && a.contains(b); }); }); }
  function pressable(t) {
    var w = norm(t);
    var all = Array.prototype.slice.call(document.querySelectorAll("button, a, [role=button], [role=tab], [role=menuitem], input[type=submit], input[type=button], label, summary"));
    var hits = innermost(all.filter(function (b) { if (!visible(b)) return false; var l = norm(said(b)); return l === w || (l.indexOf(w) === 0 && l.length <= w.length + 12); }));
    hits.sort(function (x, y) { return norm(said(x)).length - norm(said(y)).length; });
    return hits[0] || null;
  }
  function field(t) {
    var w = norm(t);
    var fields = Array.prototype.slice.call(document.querySelectorAll("input, textarea, select")).filter(visible);
    for (var i = 0; i < fields.length; i++) {
      var f = fields[i], names = [f.getAttribute("aria-label"), f.getAttribute("placeholder"), f.getAttribute("name"), f.id && (document.querySelector("label[for='" + f.id + "']") || {}).innerText];
      var p = f.closest && f.closest("label"); if (p) names.push(p.innerText);
      for (var j = 0; j < names.length; j++) { var n = norm(names[j]); if (n && (n === w || n.indexOf(w) >= 0)) return f; }
    }
    return null;
  }
  function setValue(f, v) {
    try { f.focus(); } catch (e) {}
    var proto = f.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    var desc = Object.getOwnPropertyDescriptor(proto, "value");
    if (desc && desc.set) desc.set.call(f, v); else f.value = v;
    f.dispatchEvent(new Event("input", { bubbles: true }));
    f.dispatchEvent(new Event("change", { bubbles: true }));
  }
  var tries = 0;
  function tick() {
    if (st >= STEPS.length || tries > 30) return;
    tries++;
    var s = STEPS[st];
    if (PAYING.test(s.target) || PAYING.test(s.value || "")) { st = STEPS.length; save(st); return; }
    if (s.do === "open") { st++; save(st); if (location.href !== s.target) { location.href = s.target; return; } return setTimeout(tick, 600); }
    if (s.do === "click") {
      var b = pressable(s.target);
      if (!b) return setTimeout(tick, 1000);
      if (PAYING.test(said(b))) { st = STEPS.length; save(st); return; }
      st++; save(st); tries = 0;
      try { b.scrollIntoView({ block: "center" }); } catch (e) {}
      try { b.click(); } catch (e) {}
      return setTimeout(tick, 1400);
    }
    var f = field(s.target);
    if (!f) return setTimeout(tick, 1000);
    if (s.do === "select" && f.tagName === "SELECT") {
      var o = Array.prototype.slice.call(f.options).filter(function (x) { return norm(x.text) === norm(s.value); })[0];
      if (!o) return setTimeout(tick, 1000);
      f.value = o.value; f.dispatchEvent(new Event("change", { bubbles: true }));
    } else setValue(f, s.value || "");
    st++; save(st); tries = 0;
    return setTimeout(tick, 900);
  }
  setTimeout(tick, 1200);
  return { clicked: null };
})()`;
}
