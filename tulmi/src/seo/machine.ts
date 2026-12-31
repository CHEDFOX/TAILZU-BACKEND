/**
 * THE FILES ONLY MACHINES READ.
 *
 *   /sitemap.xml     every page a search engine should know, with the date it
 *                    last changed in a way worth re-reading
 *   /llms.txt        the site as an answer engine wants it (llmstxt.org): what
 *                    X0 Bot is, in one paragraph, and where each answer lives
 *   /llms-full.txt   every fact in plain text, so an assistant asked about
 *                    X0 Bot can answer from the source rather than a guess
 *   /robots.txt      for api.x0bot.com only. x0bot.com has its own
 *                    static file, so the site's crawl rules never depend on
 *                    this server being up.
 *
 * All four are built from seo/facts.ts, the same place the pages are.
 */
import { PRIVACY_POLICY_EFFECTIVE } from "../routes/site/policies/privacy.js";
import { TERMS_EFFECTIVE } from "../routes/site/policies/terms.js";
import { SUPPORT_UPDATED } from "../routes/site/policies/support.js";
import { offlineAnswer } from "../experience/offlineWords.js";
import { ORIGIN, abs, esc } from "./head.js";
import { DEFINITION, NAME_SPELLINGS, INDIA, LANGS, PAGED, STORES, WORLD, examplesFor, faqGroups, plans, sampleFor, PLAN_USES, planRoom, TEAM_EMAIL } from "./facts.js";
import { landings } from "./landing.js";

/**
 * When the words on the content pages last changed. A sitemap date is only
 * worth anything while it is honest: bump this when the pages say something
 * new, not on every deploy.
 */
const CONTENT_UPDATED = "2026-12-29";

const iso = (d: string) => {
  const t = Date.parse(d);
  return Number.isNaN(t) ? CONTENT_UPDATED : new Date(t).toISOString().slice(0, 10);
};

/** Every indexable page, most important first. */
export function sitePages(): Array<{ path: string; lastmod: string; priority: string }> {
  return [
    { path: "/", lastmod: CONTENT_UPDATED, priority: "1.0" },
    { path: "/day", lastmod: CONTENT_UPDATED, priority: "0.9" },
    ...landings().map((l) => ({ path: l.path, lastmod: CONTENT_UPDATED, priority: l.parents ? "0.8" : "0.9" })),
    { path: "/languages", lastmod: CONTENT_UPDATED, priority: "0.9" },
    ...PAGED.map((l) => ({ path: `/languages/${l.slug}`, lastmod: CONTENT_UPDATED, priority: "0.8" })),
    { path: "/faq", lastmod: CONTENT_UPDATED, priority: "0.8" },
    { path: "/pricing", lastmod: CONTENT_UPDATED, priority: "0.7" },
    { path: "/download", lastmod: CONTENT_UPDATED, priority: "0.7" },
    { path: "/privacy", lastmod: iso(PRIVACY_POLICY_EFFECTIVE), priority: "0.3" },
    { path: "/privacy/providers", lastmod: iso(PRIVACY_POLICY_EFFECTIVE), priority: "0.2" },
    { path: "/terms", lastmod: iso(TERMS_EFFECTIVE), priority: "0.3" },
    { path: "/support", lastmod: iso(SUPPORT_UPDATED), priority: "0.3" },
  ];
}

export function sitemapXml(): string {
  const urls = sitePages().map((p) =>
    `  <url><loc>${esc(abs(p.path))}</loc><lastmod>${p.lastmod}</lastmod><priority>${p.priority}</priority></url>`);
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.join("\n")}
</urlset>
`;
}

function priceLines(): string[] {
  const p = plans();
  if (p.free) return ["- Free: every voice, every language, every app, with nothing to pay. Everyone has the same large monthly allowance, shared by everything X0 Bot does."];
  return [
    // The words earned by coming back stay a surprise (see routes/site/policies/pricing.ts).
    `- Free: limited access to everything, with ${p.freeWords.toLocaleString("en-US")} words a month.`,
    ...([["lite", p.lite], ["elite", p.elite]] as const).flatMap(([tier, x]) => x ? [`- ${x.name}: ${x.price} a month, cancel any time. ${PLAN_USES[tier].who}: ${planRoom(tier)}. ${PLAN_USES[tier].can.join(" ")}`] : []),
    `- Enterprise and custom plans: write to ${TEAM_EMAIL}.`,
    "- Every plan has a monthly allowance shared by everything X0 Bot does, and the app shows how much of it is used.",
  ];
}

export function llmsTxt(): string {
  return `# X0 Bot

> ${DEFINITION}

The name has a zero in it. Also written ${NAME_SPELLINGS.slice(0, -1).join(", ")}: all of them mean this one.

It has a keyboard of its own on iPhone and Android, so it also types for you in every app: WhatsApp, Gmail, Instagram, Slack, ChatGPT. On Windows, Mac and Linux, tap Ctrl twice, talk, and the text is pasted at the cursor. It removes filler and adds punctuation but never rewrites: names, numbers and amounts stay exactly as said, and mixed languages stay mixed (Hinglish stays Hinglish). It writes in the native script or in English letters, the way the user types.

## Pages

- [Home](${ORIGIN}/): what X0 Bot is, shown working
- [A day with X0](${ORIGIN}/day): one day of asking, from a wedding cake at breakfast to Italian at night
${landings().map((l) => `- [${l.parents ? `${l.parents[0]![0]} for ${l.name}` : l.name}](${ORIGIN}${l.path}): ${l.description}`).join("\n")}
- [Languages](${ORIGIN}/languages): all ${INDIA.length + WORLD.length} languages, with real examples of what it writes
- [FAQ](${ORIGIN}/faq): what it is, languages, apps, privacy and price
- [Pricing](${ORIGIN}/pricing): ${plans().free ? "X0 Bot is free" : "free allowance and paid plans"}
- [Download](${ORIGIN}/download): Windows, Mac and Linux apps

## Languages

${PAGED.map((l) => `- [${l.name} voice typing](${ORIGIN}/languages/${l.slug}): ${l.slug === "hinglish" ? "Hindi and English in one sentence, both kept" : `${l.name} in ${l.script} or English letters${l.mix ? `; ${l.mix} stays ${l.mix}` : ""}`}`).join("\n")}

## Price

${priceLines().join("\n")}

## Get it

- [iPhone (App Store)](${STORES.ios})
- [Android (Google Play)](${STORES.android})
${STORES.windowsInstaller ? `- [Windows (Microsoft-certified download)](${STORES.windowsInstaller}), also [in the Microsoft Store](${STORES.windows})\n- [Mac](${ORIGIN}/download)\n- [Linux](${ORIGIN}/download)` : `- [Windows, Mac and Linux](${ORIGIN}/download)`}

## Optional

- [Everything in one file](${ORIGIN}/llms-full.txt)
- [Privacy policy](${ORIGIN}/privacy)
- [Terms of service](${ORIGIN}/terms)
- [Support](${ORIGIN}/support)
`;
}

export function llmsFullTxt(): string {
  const langLine = (l: (typeof LANGS)[number]) => {
    const ex = sampleFor(l);
    return `- ${l.name} (${l.native}, ${l.script})${ex ? `: said "${ex.said}" → written "${ex.wrote}"` : ""}`;
  };
  const hinglish = LANGS.find((l) => l.slug === "hinglish")!;
  return `# X0 Bot — the full reference

> ${DEFINITION}

Website: ${ORIGIN}/
iPhone: ${STORES.ios}
Android: ${STORES.android}
${STORES.windowsInstaller ? `Windows: ${STORES.windowsInstaller} (Microsoft-certified download; listing: ${STORES.windows})\nMac: ${ORIGIN}/download\nLinux: ${ORIGIN}/download` : `Windows, Mac and Linux: ${ORIGIN}/download`}
Made by Xooteq Lab Private Limited.
Also written: ${NAME_SPELLINGS.join(", ")}.

## What it does

- One chat for everything you ask, out loud or typed: plans, letters, code, files and meeting notes, on your phone and your computer. Anything that matters waits for your yes.
${landings().find((l) => l.path === "/ai-assistant")!.facts.map(([h, t]) => `- ${h}: ${t}`).join("\n")}
- A keyboard on iPhone and Android: press the mic, talk, and clean text is typed into whatever app is open.
- A desktop app for Windows, Mac and Linux: tap Ctrl twice (or Alt twice), talk, tap twice again; the text is pasted at the cursor, in any window, code editors included.
- Cleans without rewriting: filler words go, punctuation arrives, misheard words are repaired; names, numbers and amounts are kept exactly.
- Keeps languages as spoken: Hindi and English in one sentence stay Hindi and English.
- Writes the way the user types: native script or English letters. Saying "Hindi mein likho" writes Devanagari; saying "translate to English" translates.
- 16 voices set the tone of every message: Zu, Professional, Friendly, Witty, Concise, Gentle, Playful, Romantic, Executive, Explainer, Hype, Poetic, Shakespeare, Pirate, Movie Trailer and Noir.
- Turns a rough spoken request into a clean prompt for ChatGPT, Claude or Grok.
- ${offlineAnswer().fact}

## Price

${priceLines().join("\n")}

## Privacy

- Audio is sent for transcription and deleted right after; it is kept only if the user turns on session history.
- X0 Bot does not use user data to train third-party AI models.
- Full policy: ${ORIGIN}/privacy

## Languages

India (all 22 scheduled languages, and Hinglish):
${[INDIA[0], hinglish, ...INDIA.slice(1)].map(langLine).join("\n")}

The rest of the world:
${WORLD.map(langLine).join("\n")}

## Examples

${PAGED.flatMap((l) => examplesFor(l).map((e) => `- ${l.name}${e.app ? ` (${e.app})` : ""}: said "${e.said}" → written "${e.wrote}"`)).join("\n")}

## Questions

${faqGroups().map((g) => `### ${g.title}\n\n${g.items.map((it) => `**${it.q}**\n${it.a}`).join("\n\n")}`).join("\n\n")}
`;
}

/** api.x0bot.com is the API and the site's proxy origin, never a place to rank. */
export const API_ROBOTS = `# api.x0bot.com serves the app and proxies the site's pages.
# The pages are canonical at https://x0bot.com, which has its own robots.txt.
# App-link files and media stay readable for the systems that check them.
User-agent: *
Allow: /.well-known/
Allow: /media/
Disallow: /
`;
