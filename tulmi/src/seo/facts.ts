/**
 * WHAT X0 BOT IS, SAID ONCE, FOR EVERY MACHINE THAT ASKS.
 *
 * Search engines rank pages; answer engines (ChatGPT, Claude, Perplexity,
 * Google's AI answers) quote them. Both reward the same thing: one entity,
 * described the same way everywhere, with facts specific enough to quote.
 * So every page here, the sitemap and llms.txt are built from this file, and
 * this file is built from what the product already says elsewhere (the home
 * page and /day are TAILZU-WEB's, and say the same in their own files):
 *
 *   the examples       SITE_UI.cases and SITE_UI.apps — sentences the site
 *                      already shows, each one a case the quality harness tests
 *   the languages      the 22 the Indic engine is built for (pipeline/stt.ts),
 *                      and every other one the site shows written clean
 *   the prices         PAYWALL_CONFIG and the allowance the server enforces
 *   the privacy lines  the privacy policy, not a paraphrase of a hope
 *
 * Nothing here is a claim the product does not make somewhere else first.
 * No ratings, no user counts, no competitor facts: a number an engine quotes
 * has to be one we can stand behind.
 */
import { SITE_UI } from "../experience/site/copy.js";
import { PAYWALL_CONFIG } from "../experience/phone/paywall.js";
import { getConfig } from "../config.js";
import { offlineAnswer } from "../experience/offlineWords.js";
import { timesFree } from "../you/usage.js";
import { ID, ORIGIN, OG_IMAGE, abs } from "./head.js";

export { ID, crumbsLd, pageLd } from "./head.js";

export const STORES = SITE_UI.stores;

/** Every store listing that exists: iPhone, Android, and Windows once set. */
const STORE_LINKS: string[] = [STORES.ios, STORES.android, STORES.windows].filter(Boolean);

/** The sentence every engine should be able to lift whole. */
export const DEFINITION =
  "X0 Bot is an AI assistant for iPhone, Android, Windows, Mac and Linux that does what you ask. " +
  "Say it out loud or type it, in Hindi, Hinglish, English or 70+ more languages, " +
  "and X0 does the work: plans, letters, code, files and meeting notes. Anything that matters waits for your yes. " +
  "It types for you too: talk in any app, and clean text lands there with your names and numbers kept exactly.";

/**
 * THE OTHER WAYS PEOPLE WRITE THE NAME. The zero is heard and typed as the letter O, so "xobot" and "xo bot" are the same search as "x0 bot":
 * told to search engines as alternateName, and to people once, in the FAQ and on /ai-assistant. The home page (TAILZU-WEB index.html) lists the
 * same ones. Only spellings of OUR name: ExO Bot, XBot and XO are other companies' products, and a page that claimed those would mislead whoever
 * was looking for them.
 */
export const NAME_SPELLINGS = ["X0Bot", "XO Bot", "XOBot", "Xobot", "X Zero Bot", "x0bot.com"];

// ---------------------------------------------------------------- languages

export interface Example { said: string; wrote: string; app?: string }
// The list itself lives in experience/languages.ts, so the app's Languages
// screen and these pages read the same one and can never disagree.
export { LANGS, type Lang } from "../experience/languages.js";
import { LANGS, type Lang } from "../experience/languages.js";

export const INDIA = LANGS.filter((l) => l.india && l.slug !== "hinglish");
export const WORLD = LANGS.filter((l) => !l.india);
export const PAGED = LANGS.filter((l) => l.page);
export const langBySlug = (slug: string) => PAGED.find((l) => l.slug === slug);

/**
 * Every sentence the site shows for a language, said and then written.
 *
 * From SITE_UI.cases by its label, and from the keyboard scenes: those carry
 * Hindi said in Devanagari and in English letters, so a Devanagari `say` is
 * Hindi's, and a romanised one is Hinglish's.
 */
export function examplesFor(l: Lang): Example[] {
  const out: Example[] = SITE_UI.cases
    .filter((c) => c.lang === l.name)
    .map((c) => ({ said: c.said, wrote: c.wrote }));
  if (l.slug === "hindi" || l.slug === "hinglish") {
    for (const f of SITE_UI.apps.fields) {
      const say = (f as { say?: string }).say;
      if (!say) continue;
      const devanagari = /[ऀ-ॿ]/.test(say);
      if ((l.slug === "hindi") === devanagari) out.push({ said: say, wrote: f.text, app: f.app });
    }
  }
  return out;
}

/** The first thing it wrote in this language, for a card's one line. */
export const sampleFor = (l: Lang) => examplesFor(l)[0];

// ---------------------------------------------------------------- the price

const amount = (price: string | undefined) => Number(String(price ?? "").replace(/[^0-9.]/g, "")) || 0;

export function plans() {
  const cfg = getConfig();
  // Free for everyone (FREE_FOR_ALL): no allowance, no paid plans to quote.
  if (cfg.FREE_FOR_ALL) return { free: true as const, freeWords: 0, earnWords: 0, lite: undefined, elite: undefined };
  // Two plans, both monthly: Lite the cheaper, Elite the other.
  const paid = (PAYWALL_CONFIG.plans ?? []).filter((p) => !p.free && p.price).sort((a, b) => amount(a.price) - amount(b.price));
  const one = (p: (typeof paid)[number] | undefined, name: string) => p ? { name: p.label ?? name, price: p.price ?? "", amount: amount(p.price) } : undefined;
  return {
    free: false as const,
    freeWords: Math.max(0, cfg.FREE_MONTHLY_WORDS),
    earnWords: Math.max(0, cfg.EARN_MAX_WORDS),
    lite: one(paid[0], "Lite"),
    elite: one(paid[1], "Elite"),
  };
}

const num = (n: number) => n.toLocaleString("en-US");

export type PlanTier = "free" | "lite" | "elite";

/**
 * WHO A PLAN IS FOR, AND WHAT THEY CAN DO WITH IT: the pricing page, the pay page, the FAQ and llms.txt all say it from here. Every plan
 * gets all of X0; what differs is how much of it a month holds, so these are jobs of that size and never a count: a job costs what it
 * costs. No plan is unlimited (everything draws on one monthly allowance, you/usage.ts), so nothing here may say so.
 * `lines` are the pricing cards' one-liners: short, bold, and each one something X0 really does (agent/x0GuideText.ts). `can` says the
 * same plainly, for the engines that read llms.txt. Elite's card has one line and names its `people` under it, so its `tag` stands where `who` would say them twice.
 */
export const PLAN_USES: Record<PlanTier, { who: string; tag?: string; lines: string[]; people?: [string, string][]; can: string[] }> = {
  free: { who: "To try it out", lines: ["Limited access to everything."], can: ["Limited access to everything."] },
  lite: {
    who: "For your own everyday work",
    lines: [
      "Stop typing. Start commanding.",
      "Say it messy. Send it brilliant.",
      "Your computer takes orders now.",
      "Never take meeting notes again.",
      "Write in 70+ languages. Learn none.",
      "Name a city. Get the trip.",
      "Your messiest folder. One sentence.",
      "Code breaks. You say fix it.",
      "Picture it. Then look at it.",
      "Anything on your screen, explained.",
      "Go ahead, forget. X0 won’t.",
      "It does the work. It asks before it pays.",
    ],
    can: [
      "Talk instead of typing, in every app, every day.",
      "Your meetings written up, with who does what.",
      "Letters, trips and plans, start to finish.",
      "Small fixes and features in your code.",
      "Pictures, and a short film now and then.",
    ],
  },
  elite: {
    who: "For builders, creators, and small and medium businesses",
    tag: "To go all in",
    lines: ["All of X0, at full force."],
    people: [["Builders", "who ship."], ["Creators", "who don’t stop."], ["Businesses", "on the rise."]],
    can: [
      "Pictures and films, week after week.",
      "Code work every day: features, fixes and tests.",
      "Every meeting written up, every letter drafted.",
      "Big jobs that run while you do something else.",
    ],
  },
};

/** How many times the free month a paid plan holds, from the limits the server enforces; 0 when it cannot be said. */
export function planTimes(tier: Exclude<PlanTier, "free">): number {
  const times = timesFree(tier, getConfig());
  return times >= 2 ? times : 0;
}

/** The same in words, exactly: what the pay page and llms.txt say. */
export function planRoom(tier: Exclude<PlanTier, "free">): string {
  const times = planTimes(tier);
  return times ? `${num(times)} times as much as Free` : "More than Free";
}

/** Someone a listed plan does not fit: the pricing page's last card, and the FAQ. An address of X0 Bot's in Xooteq Mail. */
export const TEAM_EMAIL = "customplan@x0bot.com";

// ---------------------------------------------------------------- questions

export interface QA { q: string; a: string }
export interface QAGroup { title: string; items: QA[] }

/** What X0 Bot does as an assistant, asked and answered: on /faq and on /ai-assistant. */
export const ASSISTANT_QA = {
  name: { q: "Is it X0 Bot, XO Bot or Xobot?", a: "It is X0 Bot, with a zero. People also write it Xobot, XO Bot, X0Bot or X Zero Bot, and they all mean the same one: the AI assistant from Xooteq Lab, at x0bot.com, in the App Store, on Google Play and in the Microsoft Store." },
  agent: { q: "Is X0 Bot an AI agent?", a: "Yes. An AI agent does the task instead of only telling you how. X0 Bot opens the apps, finds the files, writes the letter and tests the fix, on your phone and your computer, and stops for your yes before anything that matters." },
  voice: { q: "Is X0 Bot a voice assistant?", a: "Yes. Say what you need out loud and X0 Bot does it, on your phone or your computer. You can type to it too, in the same chat." },
  what: { q: "What can X0 Bot do?", a: "X0 Bot plans your day and your trips, writes letters and messages, takes meeting notes, works with your files, builds and fixes code, and does small jobs on your computer. You say it once, out loud or typed, in one chat." },
  asks: { q: "Does X0 Bot do things without asking me?", a: "Not the things that matter. X0 Bot asks before it books, pays or messages anyone, and no code goes live until you say yes. You can see everything it did, and what is waiting for you." },
  both: { q: "Does X0 Bot work on my phone and my computer?", a: "Yes. X0 Bot runs on iPhone, Android, Windows, Mac and Linux with one account, so your chats and notes are on both. Sign in on the computer by scanning a code with your phone." },
  apps: { q: "Can X0 Bot work with my other apps?", a: "Yes, with the ones you connect. Each app asks you to sign in on its own page, and X0 Bot can then do only what you allowed there. You can disconnect it at any time." },
} satisfies Record<string, QA>;

/**
 * The long answers, for /faq and llms-full.txt. Each is one self-contained
 * answer: an engine lifts a single paragraph, never the one before it, so
 * none of them may lean on another.
 */
export function faqGroups(): QAGroup[] {
  const p = plans();
  const { lite, elite } = p;
  const prices = [
    lite ? `${lite.name} is ${lite.price} a month` : "",
    elite ? `${elite.name} is ${elite.price} a month` : "",
  ].filter(Boolean).join(". ");
  const others = WORLD.length - 1;
  return [
    {
      title: "The basics",
      items: [
        { q: "What is X0 Bot?", a: DEFINITION },
        ASSISTANT_QA.name,
        ASSISTANT_QA.what,
        ASSISTANT_QA.agent,
        ASSISTANT_QA.voice,
        ASSISTANT_QA.asks,
        ASSISTANT_QA.both,
        ASSISTANT_QA.apps,
      ],
    },
    {
      title: "Writing and typing",
      items: [
        { q: "Can X0 Bot type for me in other apps?", a: "Yes. X0 Bot has its own keyboard on iPhone and Android, and on a computer you tap Ctrl twice and talk. It takes your voice and types clean, ready-to-send text into whatever app you are in." },
        { q: "Can X0 Bot write a message for me?", a: "Yes. Say what you want and who it is for, like a birthday wish for your sister or a kind reply to your landlord, and it writes it in your voice. While you type in another app it keeps to short pieces, and in ChatGPT or Claude it writes your prompt, never the answer." },
        { q: "How is it different from Gboard voice typing or iPhone dictation?", a: "Built-in dictation types what it hears, ums and all. X0 Bot writes what you meant: filler gone, punctuation in, misheard words repaired, and your names, numbers and amounts kept exactly. It can also set the tone of the message." },
        { q: "Does X0 Bot change what I said?", a: "No. It cleans; it never rewrites. Filler words go and punctuation arrives, but your meaning, names and amounts stay as you said them." },
        { q: "Can I change the tone of my messages?", a: "Yes. Pick one of 16 voices once, from Professional and Friendly to Executive, Shakespeare or Pirate, and every message you speak is written in it." },
      ],
    },
    {
      title: "Languages",
      items: [
        { q: "Which languages does X0 Bot support?", a: `All 22 scheduled languages of India, Hinglish, English and ${others} more, including Spanish, French, Arabic, Japanese, Chinese and Korean.` },
        { q: "Does X0 Bot understand Hinglish?", a: "Natively. Speak Hindi and English in the same sentence and both stay as you said them. Nothing is forced into one language or the other." },
        { q: "Can it write Hindi in English letters?", a: "Yes, and it does by default: Hindi, like every language, comes back in English letters, the way you would type it. Want Devanagari? Say so in the sentence, like \"Hindi mein likho\"." },
        { q: "Can X0 Bot translate while I talk?", a: "Yes, when you ask. Say \"translate to English\" or \"Spanish mein likho\" and the message lands in that language." },
      ],
    },
    {
      title: "Apps and devices",
      items: [
        { q: "Which apps does X0 Bot work in?", a: "All of them. On your phone X0 Bot brings its own keyboard, so it works in WhatsApp, Gmail, Instagram, Slack, ChatGPT and anywhere else you can type." },
        { q: "Does X0 Bot work on Windows and Mac?", a: "Yes. Tap Ctrl twice (or Alt twice), talk, and tap twice again. The text is pasted wherever your cursor is." },
        { q: "Can I use X0 Bot to prompt ChatGPT, Claude or Grok?", a: "Yes. Say it rough and a clean, structured prompt lands in the box, with nothing added that you did not say." },
        { q: "Can developers use it in Cursor or VS Code?", a: "Yes. The desktop app types into any window, so you say the change and it lands where the cursor is." },
        { q: "Why does the iPhone keyboard ask for Full Access?", a: "An iPhone keyboard cannot reach the internet without it, and X0 Bot needs the internet to hear you." },
        { q: "Does X0 Bot work offline?", a: offlineAnswer().full },
      ],
    },
    {
      title: "Privacy",
      items: [
        { q: "Does X0 Bot store my voice?", a: "Not by default. Audio is sent for transcription and deleted right after. It is kept only if you turn on session history." },
        { q: "Is my data used to train AI models?", a: "No. X0 Bot does not use your data to train third-party AI models." },
      ],
    },
    {
      title: "Price",
      items: p.free ? [
        { q: "Is X0 Bot free?", a: "Yes. Every word, in every language, on iPhone, Android, Windows and Mac, with nothing to pay." },
        { q: "How much does X0 Bot cost?", a: "Nothing. X0 Bot is free, and there is no paid plan to pick." },
        { q: "Is there a limit on what X0 Bot does?", a: "Yes. Everyone has the same large monthly allowance, shared by everything X0 Bot does: typing, writing, meetings, code, pictures and films. The app shows how much of the month you have used and when it starts again." },
      ] : [
        { q: "Is X0 Bot free?", a: `Yes, to start. The free plan has limited access to everything, with ${num(p.freeWords)} words a month.` },
        { q: "How much does X0 Bot cost?", a: `${prices}. ${[p.lite && planTimes("lite") ? `${p.lite.name} holds ${num(planTimes("lite"))} times as much as Free every month` : "", p.elite && planTimes("elite") ? `${p.elite.name} ${num(planTimes("elite"))} times` : ""].filter(Boolean).join(", and ") || "Both hold far more than Free every month"}.` },
        { q: "Is there a limit on what X0 Bot does?", a: "Yes. Every plan has a monthly allowance, shared by everything X0 Bot does: typing, writing, meetings, code, pictures and films. The app shows how much of the month you have used and when it starts again, and nothing extra is charged." },
        { q: "Which X0 Bot plan is right for me?", a: "Free is for trying it. Lite is for your own everyday work: talking instead of typing, meeting notes, letters, plans and small code fixes. Elite is for builders, creators, and small and medium businesses that make pictures and films or work on code every day." },
        { q: "Is there an X0 Bot plan for companies?", a: `Yes. For an enterprise, a bigger team or a custom plan, write to ${TEAM_EMAIL} with how many people you are and what you want done.` },
        { q: "Can I cancel any time?", a: "Yes. Cancel an app purchase in the App Store or Google Play, and a web purchase in X0 Bot's Settings. The plan runs to the end of the period you paid for." },
      ],
    },
  ];
}

/** Three answers a page about one language owes its reader. */
export function langFaq(l: Lang): QA[] {
  const p = plans();
  const script = l.slug === "hinglish"
    ? { q: "Does X0 Bot turn Hinglish into pure Hindi or pure English?", a: "No. Two languages stay two: Hindi words stay Hindi and English words stay English, spelled the way you type." }
    : l.india
      ? { q: `Can it write ${l.name} in English letters?`, a: `Yes, and it does by default: ${l.name} comes back in English letters, the way you would type it. Want ${l.script}? Say so in the sentence.` }
      : l.script === "Latin"
        ? { q: `Does it keep ${l.name} as ${l.name}?`, a: `Yes. Say it in ${l.name} and it is written in ${l.name}. It translates only when you ask.` }
        : { q: `Can it write ${l.name} in ${l.script}?`, a: `Yes, when you say so in the sentence. Otherwise it writes your ${l.name} in English letters, the way it is typed on any keyboard. It translates only when you ask.` };
  return [
    { q: `Can I voice type in ${l.name} on WhatsApp?`, a: `Yes. X0 Bot has its own keyboard, so ${l.name} voice typing works in WhatsApp, Gmail, Instagram, ChatGPT and every other app you type in.` },
    script,
    p.free
      ? { q: `Is ${l.name} voice typing free?`, a: `Yes. ${l.name} voice typing in X0 Bot is free.` }
      : { q: `Is ${l.name} voice typing free?`, a: `Yes, to start: ${num(p.freeWords)} words a month, free. ${[p.lite?.name, p.elite?.name].filter(Boolean).join(" and ")} give you far more.` },
  ];
}

// ---------------------------------------------------------------- entities

/**
 * The product, with its real prices. No aggregateRating: a rating has to
 * come from reviews a person can read, and inventing one is how a site
 * loses its rich results for good.
 */
export function appLd() {
  const p = plans();
  const offers: object[] = [
    { "@type": "Offer", name: "Free", price: "0", priceCurrency: "USD", description: p.free ? "Everything, with one monthly allowance." : `Limited access to everything, with ${num(p.freeWords)} words a month.` },
  ];
  for (const [tier, plan] of [["lite", p.lite], ["elite", p.elite]] as const) if (plan) offers.push({
    "@type": "Offer", name: plan.name, price: plan.amount.toFixed(2), priceCurrency: "USD",
    priceSpecification: { "@type": "UnitPriceSpecification", price: plan.amount.toFixed(2), priceCurrency: "USD", billingDuration: "P1M", unitCode: "MON" },
    description: `${PLAN_USES[tier].who}. ${planRoom(tier)}, billed monthly.`,
  });
  return {
    "@type": "SoftwareApplication",
    "@id": ID.app,
    name: "X0 Bot",
    alternateName: NAME_SPELLINGS,
    description: DEFINITION,
    url: `${ORIGIN}/`,
    applicationCategory: "ProductivityApplication",
    applicationSubCategory: "AI assistant",
    operatingSystem: "iOS, Android, Windows, macOS, Linux",
    // The Microsoft Store listing joins the other two once it is set
    // (catalog.WINDOWS_STORE_ID). downloadUrl is a binary's own address, so
    // for Windows it is the certified build's direct download; /download
    // stays for Mac and Linux.
    downloadUrl: [STORES.ios, STORES.android, STORES.windowsInstaller, abs("/download")].filter(Boolean),
    installUrl: STORE_LINKS,
    sameAs: STORE_LINKS,
    image: OG_IMAGE.url,
    publisher: { "@id": ID.org },
    offers,
    featureList: [
      "One chat for everything you ask, out loud or typed: plans, letters, code, files and meeting notes",
      "Voice typing in all 22 scheduled languages of India, Hinglish and English",
      `Voice typing in ${WORLD.length - 1} more languages, including Spanish, Arabic and Japanese`,
      "Removes filler words and adds punctuation; keeps names, numbers and amounts exactly",
      "Keeps mixed languages mixed: Hinglish stays Hinglish",
      "Writes in English letters by default, or in the language's own script when asked",
      "16 voices that set the tone of every message",
      "Writes a short message, reply, email, wish or caption while you type in any app",
      "Works as a keyboard in every app on iPhone and Android",
      "Desktop app for Windows, Mac and Linux: tap Ctrl twice, talk, and the text is pasted at the cursor",
    ],
    inLanguage: "en",
    availableOnDevice: "iPhone, Android phone, Windows PC, Mac, Linux PC",
  };
}

export function faqLd(items: QA[], path: string) {
  return {
    "@type": "FAQPage",
    "@id": `${abs(path)}#faq`,
    mainEntity: items.map((it) => ({
      "@type": "Question",
      name: it.q,
      acceptedAnswer: { "@type": "Answer", text: it.a },
    })),
  };
}

