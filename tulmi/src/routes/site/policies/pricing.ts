/**
 * Pricing — served as HTML at /pricing (x0bot.com/pricing).
 *
 * Its own page under a link, not a section of the landing page: the landing
 * page sells the product, this one states the terms of buying it. It is also
 * one of the pages a payment provider's reviewers read before approving checkout.
 *
 * Built from the paywall's own plan list and the allowance the server
 * enforces, so the site, the app and the meter cannot quote three different
 * numbers. A price change is a change to PAYWALL_CONFIG, and it lands here.
 * What each plan is for is said in seo/facts.ts (PLAN_USES), and how much
 * bigger it is than Free comes from the meter's own limits. No plan is
 * unlimited, and nothing here may say one is.
 * Dressed in the site's own room (shell.ts): the plans sit on the landing
 * page's sun field, as its price section does.
 */
import type { PaywallConfig } from "../../../../../shared/types/api.js";
import { siteShell } from "./shell.js";
import { PLAN_USES, TEAM_EMAIL, appLd, crumbsLd, pageLd, planTimes } from "../../../seo/facts.js";

/** HTML-escape for text and attribute values. Shared with the pay page. */
export const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const n = (v: number) => Math.max(0, Math.round(v)).toLocaleString("en-US");
/** A plan's price as a number, for ordering plans. Shared with the pay page. */
const amount = (price: string | undefined) => Number(String(price ?? "").replace(/[^0-9.]/g, "")) || 0;

export const SELLER = "XOOTEQ LAB PRIVATE LIMITED";

/** The plan cards' look. */
const PLAN_CSS = `
  .field.tiers { padding: 14px; }
  .plans { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; }
  @media (max-width: 1000px) { .plans { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
  @media (max-width: 600px) { .plans { grid-template-columns: 1fr; } }
  .plans.one { grid-template-columns: minmax(0, 420px); }
  .plan { --on: #FFFFFF; --off: rgba(255,255,255,0); display: flex; flex-direction: column; border: 1px solid var(--line); border-radius: 18px; background: var(--on); }
  .plan.lead { --on: #0A0A0A; --off: rgba(10,10,10,0); color: var(--sun); border-color: var(--on); }
  .plan > * { flex: none; }
  /* the price stands still; the lines go by between it and the button */
  .head, .foot { position: relative; z-index: 1; background: var(--on); margin: 0 22px; }
  .head { padding: 24px 0 18px; border-bottom: 1px solid var(--line); }
  .plan.lead .head { border-bottom-color: rgba(245,245,245,.18); }
  .foot { margin-top: auto; padding-bottom: 22px; }
  .plan .top { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .plan h2 { font-family: var(--sans); font-weight: 600; font-size: 17px; letter-spacing: -.01em; margin: 0; }
  .badge { font-family: var(--mono); font-size: 11px; letter-spacing: .14em; text-transform: uppercase; border: 1px solid currentColor; border-radius: 999px; padding: 3px 10px; opacity: .8; }
  .who { margin: 4px 0 0; min-height: 42px; color: var(--ink2-soft); font-size: 14px; line-height: 21px; text-wrap: balance; }
  .price { font-family: var(--serif); font-weight: 700; font-size: 46px; line-height: 50px; letter-spacing: -.035em; margin: 18px 0 2px; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .price.said { font-size: 32px; }
  .per { margin: 0; color: var(--ink2-soft); font-size: 14px; }
  .plan.lead .who, .plan.lead .per { color: rgba(245,245,245,.7); }
  /* how much a month holds: one dot is a month of Free */
  .room { margin: 22px 0 0; }
  .room svg { display: block; width: 180px; max-width: 100%; height: auto; fill: currentColor; }
  .room div { display: flex; align-items: flex-end; height: 120px; }
  .room p { margin: 14px 0 0; color: var(--ink2-soft); font-size: 15px; letter-spacing: -.01em; }
  .room b { color: var(--ink2); font-weight: 600; }
  .plan.lead .room p { color: rgba(245,245,245,.7); }
  .plan.lead .room b { color: var(--sun); }
  .plan ul { list-style: none; padding: 6px 22px 28px; margin: 0; }
  .plan li { padding: 11px 0; border-top: 1px solid var(--line); font-size: 17px; font-weight: 600; line-height: 22px; letter-spacing: -.02em; overflow-wrap: anywhere; }
  .plan li:first-child { border-top: 0; }
  .plan li span { display: inline-block; text-wrap: balance; }
  /* who it is for, in the two tones of the line under the dots */
  .plan ul:has(+ .people) { padding-bottom: 4px; }
  .plan .people { padding-top: 0; }
  .plan .people li, .plan .people li:first-child { border-top: 1px solid var(--line); color: var(--ink2-soft); font-size: 15px; font-weight: 400; letter-spacing: -.01em; }
  .plan .people b { color: var(--ink2); font-weight: 600; }
  .plan.lead li { border-top-color: rgba(245,245,245,.18); }
  .plan .btn { width: 100%; min-height: 44px; padding: 0 16px; font-size: 14px; background: var(--ink2); color: var(--sun); }
  .plan.lead .btn { background: var(--sun); color: var(--ink2); }
  .plan .btn.quiet { background: transparent; color: var(--ink2); border: 1px solid var(--outline); }
  .under { margin: 16px 0 0; color: var(--dim); font-size: 14px; }
  @media (max-width: 1000px) { .who { min-height: 0; } }
  /* with a pointer, a card is one height and its lines scroll inside it, wherever on the card the pointer is; past the last line the page goes on */
  @media (hover: hover) and (pointer: fine) and (min-width: 601px) {
    .plans:not(.one) .plan { height: clamp(620px, 100vh - 100px, 720px); overflow-y: auto; scrollbar-width: none; }
    .plans:not(.one) .plan::-webkit-scrollbar { display: none; }
    .plans:not(.one) .head { position: sticky; top: 0; }
    .plans:not(.one) .foot { position: sticky; bottom: 0; }
    .plans:not(.one) .foot::before { content: ""; position: absolute; inset: auto 0 100%; height: 64px; background: linear-gradient(var(--off), var(--on) 64%); pointer-events: none; }
    /* a card that has nothing to scroll has nothing to veil */
    @supports (animation-timeline: scroll()) {
      .plans:not(.one) .foot::before { opacity: 0; animation: veil linear both; animation-timeline: scroll(nearest); }
      @keyframes veil { from, to { opacity: 1; } }
    }
    .plans:not(.one) .head::after { content: ""; position: absolute; inset: calc(100% + 1px) 0 auto; height: 26px; background: linear-gradient(var(--on), var(--off)); opacity: 0; pointer-events: none; animation: under linear both; animation-timeline: scroll(nearest); animation-range: 0 26px; }
    @keyframes under { from { opacity: 0; } to { opacity: 1; } }
    /* a small arrow while there is more to see: only a card that scrolls has a scroll for it to follow */
    .plans:not(.one) .foot::after { content: ""; position: absolute; left: 50%; bottom: calc(100% + 11px); width: 8px; height: 8px; margin-left: -4px; border: solid currentColor; border-width: 0 1.6px 1.6px 0; rotate: 45deg; opacity: 0; pointer-events: none; animation: more linear both; animation-timeline: scroll(nearest); }
    @keyframes more { from, 80% { opacity: 1; } to { opacity: 0; } }
  }
  @media (max-width: 600px) { .room div { height: auto; } }
`;

/** Dots, one for each month of Free a plan holds, fifteen to a row, on one scale across the cards. */
function dots(count: number, id: string): string {
  const COLS = 15, STEP = 12, full = Math.floor(count / COLS), rest = count % COLS, rows = full + (rest ? 1 : 0);
  return `<svg viewBox="0 0 ${COLS * STEP} ${rows * STEP}" aria-hidden="true"><defs><pattern id="${id}" width="${STEP}" height="${STEP}" patternUnits="userSpaceOnUse"><circle cx="4.5" cy="7" r="4"/></pattern></defs>${
    rest ? `<rect width="${rest * STEP}" height="${STEP}" fill="url(#${id})"/>` : ""}${full ? `<rect y="${rest ? STEP : 0}" width="${COLS * STEP}" height="${full * STEP}" fill="url(#${id})"/>` : ""}</svg>`;
}
/** The same field, open: rings that go on past the edge, for a plan whose size is not set yet. */
const OPEN_DOTS = `<svg viewBox="0 0 180 120" aria-hidden="true"><defs><pattern id="open" width="12" height="12" patternUnits="userSpaceOnUse"><circle cx="4.5" cy="7" r="3.4" fill="none" stroke="currentColor"/></pattern><linearGradient id="fade" x1="0" y1="1" x2="1" y2="0"><stop offset=".15" stop-color="#fff"/><stop offset="1" stop-color="#fff" stop-opacity=".08"/></linearGradient><mask id="on"><rect width="180" height="120" fill="url(#fade)"/></mask></defs><rect width="180" height="120" fill="url(#open)" mask="url(#on)"/></svg>`;
/** The most dots a card draws: past it the field would be a grey block, so the words stand alone. */
const DOTS_MAX = 150;

interface Card { name: string; who?: string; price: string; per: string; room?: string; roomLine?: [string, string]; lines: string[]; people?: [string, string][]; cta: [string, string]; lead?: boolean; badge?: string; said?: boolean; quiet?: boolean }
/** One plan: what it costs, what it is like to have, one button. A line of two sentences breaks between them. */
const card = (o: Card) => `
    <section class="plan${o.lead ? " lead" : ""}">
      <div class="head">
        <div class="top"><h2>${esc(o.name)}</h2>${o.badge ? `<span class="badge">${esc(o.badge)}</span>` : ""}</div>
        ${o.who ? `<p class="who">${esc(o.who)}</p>` : ""}
        <p class="price${o.said ? " said" : ""}">${esc(o.price)}</p>
        <p class="per">${esc(o.per)}</p>
        ${o.roomLine ? `<div class="room"><div>${o.room ?? ""}</div><p><b>${esc(o.roomLine[0])}</b> ${esc(o.roomLine[1])}</p></div>` : ""}
      </div>
      <ul>${o.lines.map((l) => `<li>${l.split(/(?<=[.?]) /).map((x) => `<span>${esc(x)}</span>`).join(" ")}</li>`).join("")}</ul>${o.people ? `
      <ul class="people">${o.people.map(([b, rest]) => `<li><b>${esc(b)}</b> ${esc(rest)}</li>`).join("")}</ul>` : ""}
      <div class="foot"><a class="btn${o.quiet ? " quiet" : ""}" href="${esc(o.cta[1])}">${esc(o.cta[0])}</a></div>
    </section>`;

const CSS = `${PLAN_CSS}
  .facts { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px 56px; margin: 64px 0 0; max-width: 880px; }
  @media (max-width: 720px) { .facts { grid-template-columns: 1fr; } }
  .facts h2 { font-family: var(--mono); font-weight: 400; font-size: 12px; letter-spacing: .2em; text-transform: uppercase; color: var(--dim); margin: 0 0 8px; }
  .facts p { margin: 0 0 28px; color: var(--grey); text-transform: none; }
  .facts a { text-decoration: underline; text-decoration-color: var(--rule); text-underline-offset: 3px; }
  .lede { text-wrap: balance; }
  .made { margin: 24px 0 0; color: var(--dim); font-size: 14px; }
`;

export function pricingHtml(opts: {
  /** Tailzu is free for everyone right now: the page says so and sells nothing. */
  free?: boolean;
  plans: PaywallConfig["plans"];
  freeWords: number;
  earnMaxWords: number;
  terms: string;
  privacy: string;
}): string {
  if (opts.free) return freePricingHtml(opts);
  const paid = (opts.plans ?? []).filter((p) => !p.free && p.price)
    .sort((a, b) => amount(a.price) - amount(b.price));
  // Words earned by coming back are a surprise in the app, never a promise
  // on a page: the reward only works if it is not a known price.
  const free = card({
    name: "Free", who: PLAN_USES.free.who, price: "$0", per: "no card needed", room: dots(1, "dfree"), roomLine: ["A first", "taste"],
    lines: PLAN_USES.free.lines, cta: ["Get X0 Bot", "/download"], quiet: true,
  });
  const paidCards = paid.map((p) => {
    const tier = p.id === "elite" ? "elite" as const : "lite" as const;
    const monthly = /month/i.test(p.period ?? "") && !/year/i.test(p.period ?? "");
    const times = planTimes(tier);
    return card({
      name: p.label ?? "", who: PLAN_USES[tier].tag ?? PLAN_USES[tier].who, price: p.price ?? "", per: monthly ? "a month" : "a year",
      room: times && times <= DOTS_MAX ? dots(times, `d${tier}`) : "", roomLine: times ? [`${n(times)} times`, "the power"] : ["More", "power"],
      lines: PLAN_USES[tier].lines, people: PLAN_USES[tier].people, cta: [`Get ${p.label ?? "it"} in the app`, "/download"], lead: p.default === true, badge: p.badge ?? "", quiet: p.default !== true,
    });
  });
  // the dots and "times the power", said exactly
  const sizes = paid.map((p) => ({ name: p.label ?? "", times: planTimes(p.id === "elite" ? "elite" : "lite") })).filter((x) => x.times);
  const measured = sizes.length ? `Each dot above is one month of Free. ${esc(sizes.map((x, i) => i ? `${x.name} ${n(x.times)} times` : `${x.name} holds ${n(x.times)} times as much as Free every month`).join(", and "))}. ` : "";
  const custom = card({
    name: "Custom", who: "For enterprises and bigger teams", price: "Let’s talk", per: "a plan made for you", said: true, room: OPEN_DOTS, roomLine: ["Power", "made to measure"],
    lines: ["Too big for a plan? Good.", "Arm the whole team.", "Bring the work nobody wants.", "Sized for you. Priced for you.", "One email starts it.", TEAM_EMAIL],
    cta: ["Contact the team", `mailto:${TEAM_EMAIL}?subject=${encodeURIComponent("A custom X0 Bot plan")}`], quiet: true,
  });

  // The search title names the numbers, so a result answers "how much" before
  // anyone clicks. Built from the same plans the cards are.
  const priced = paid.map((p) => {
    const monthly = /month/i.test(p.period ?? "") && !/year/i.test(p.period ?? "");
    return `${p.label ?? ""} ${p.price ?? ""}/${monthly ? "mo" : "yr"}`;
  });
  const description = "X0 Bot is free to start. " +
    paid.map((p) => {
      const monthly = /month/i.test(p.period ?? "") && !/year/i.test(p.period ?? "");
      return `${p.label} is ${p.price} a ${monthly ? "month" : "year"}, ${p.id === "elite" ? "for builders, creators and businesses" : "for everyday work"}. `;
    }).join("") + "Custom plans for teams.";
  return siteShell({
    title: "Pricing",
    headTitle: `X0 Bot Pricing — Free, ${priced.join(", ")}`,
    path: "/pricing",
    description,
    ld: [
      pageLd("/pricing", "X0 Bot pricing", description),
      crumbsLd([["X0 Bot", "/"], ["Pricing", "/pricing"]]),
      appLd(),
    ],
    css: CSS,
    main: `
<p class="eye">Pricing</p>
<h1>Start free. Pay when X0 does more.</h1>
<p class="lede">Every plan gets all of X0. A bigger plan lets it do more for you each month.</p>

<div class="field tiers"><div class="plans">${free}${paidCards.join("")}${custom}
</div></div>
<p class="under">You pick a plan inside X0 Bot, on your phone or your computer. Billed monthly. Cancel any time.</p>

<div class="facts">
  <section>
    <h2>What counts</h2>
    <p>${measured}Everything X0 does shares one monthly allowance: typing, writing, meetings, code, pictures and films. A quick question takes a little of it. A film or a big code job takes more. Free also stops at ${n(opts.freeWords)} spoken words; the other plans have no separate word count.</p>
  </section>
  <section>
    <h2>When it runs out</h2>
    <p>X0 Bot shows how much of your month is used. If you use it all, X0 stops and tells you the day it starts again. Nothing extra is charged.</p>
  </section>
  <section>
    <h2>Currency and tax</h2>
    <p>App prices are in US dollars; the App Store or Google Play shows the price in your currency. On the web, <a href="https://x0bot.com/pay">x0bot.com/pay</a> shows the price in the currency you are charged in.</p>
  </section>
  <section>
    <h2>How you pay</h2>
    <p>In the app, through the Apple App Store or Google Play. On the web, at <a href="https://x0bot.com/pay">x0bot.com/pay</a>: payments are processed by <strong>Razorpay</strong> for ${SELLER}, which makes X0 Bot.</p>
  </section>
  <section>
    <h2>Renewal and cancelling</h2>
    <p>Plans renew automatically at the end of each period until you cancel. Cancel an app purchase in your App Store or Google Play subscriptions, and a web purchase in X0 Bot: Settings, then Cancel subscription. You keep access until the end of the period already paid for.</p>
  </section>
  <section>
    <h2>Refunds</h2>
    <p>Purchases are non-refundable, except where the law requires a refund. Web purchases: see the <a href="https://xooteq.com/refunds">Refund Policy</a>. App purchases are refunded, if at all, by Apple or Google under their own policies.</p>
  </section>
</div>

<p class="made"><a href="${esc(opts.terms)}">Terms</a> · <a href="${esc(opts.privacy)}">Privacy</a> · <a href="https://xooteq.com/refunds">Refunds</a> · <a href="mailto:support@x0bot.com">support@x0bot.com</a></p>
<p class="made">X0 Bot is made by ${SELLER}.</p>`,
  });
}

/**
 * The pricing page while Tailzu is free: one card, no plans, nothing to buy.
 * Someone who subscribed before is told how to stop paying.
 */
function freePricingHtml(opts: { terms: string; privacy: string }): string {
  const description = "X0 Bot is free: every word, every language, every app, on iPhone, Android, Windows and Mac. There is no plan to pick and nothing to pay.";
  return siteShell({
    title: "Pricing",
    headTitle: "X0 Bot Pricing — Free",
    path: "/pricing",
    description,
    ld: [
      pageLd("/pricing", "X0 Bot pricing", description),
      crumbsLd([["X0 Bot", "/"], ["Pricing", "/pricing"]]),
      appLd(),
    ],
    css: CSS,
    main: `
<p class="eye">Pricing</p>
<h1>Free. Every word.</h1>
<p class="lede">Every voice, every language, every app, on your phone and your computer. There is no plan to pick and nothing to pay.</p>

<div class="field tiers"><div class="plans one">${card({ name: "X0 Bot", price: "$0", per: "Nothing to pay", lead: true, cta: ["Get X0 Bot", "/download"],
  lines: ["Every voice, every language, every app.", "iPhone, Android, Windows and Mac.", "Meeting notes on the computer."] })}
</div></div>

<div class="facts">
  <section>
    <h2>Subscribed before?</h2>
    <p>You no longer need to pay. Cancel an app subscription in your App Store or Google Play subscriptions, and a web one from your Paddle receipt or at <a href="https://paddle.net">paddle.net</a>.</p>
  </section>
</div>

<p class="made"><a href="${esc(opts.terms)}">Terms</a> · <a href="${esc(opts.privacy)}">Privacy</a> · <a href="mailto:support@x0bot.com">support@x0bot.com</a></p>
<p class="made">X0 Bot is made by ${SELLER}.</p>`,
  });
}
