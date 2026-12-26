/**
 * IS ASK'S ANSWER ANY USE? The everyday questions people act on ("should I buy these?", "is this a scam?", "can I take this with that?"), put
 * through the real step (agent/run.ts runStep: the routing, the prompts, the search rounds, the line reader) with what a search would have
 * found written here, and each answer read by a strong model that says yes or no to a few questions about it.
 *
 *   npm run eval:ask                    every case
 *   npm run eval:ask -- pants scam      only the cases whose id has one of these
 *   EVAL_RUNS=3 npm run eval:ask        each asked three times
 *
 * The other evals (evals/*.jsonl) look for words in an answer, and "I can't judge the quality from this ad; the search results are all about
 * software" passed every one of them. Run this before a change to Ask's roles, notes, models or search. It costs money (about three small calls and one
 * big one a case), needs OPENROUTER_API_KEY or a Claude key (claude-door.ts), and is never part of CI.
 *
 * Nothing in a case is typed out as a prompt: the messages are the product's own, so the cases cannot drift from what is sent. The shops, prices,
 * ratings and reviews in them are made up.
 */
import "./claude-door.js";
import { claudeKey } from "./claude-client.js";
import { readFileSync } from "node:fs";
import { z } from "zod";
import type { AgentEvent, AgentStepRequest, AgentThreadTurn } from "../../shared/types/api.js";

process.env.NODE_ENV = "test";
process.env.DEV_SKIP_AUTH = "true";
process.env.OPENAI_API_KEY ||= "k";
process.env.GROQ_API_KEY ||= "k";
process.env.STT_PROVIDER ||= "groq";

if (process.env.CI) { console.error("eval:ask costs money and is never part of CI."); process.exit(1); }
if (!process.env.OPENROUTER_API_KEY && !claudeKey()) { console.log("No OPENROUTER_API_KEY or Claude key: nothing asked."); process.exit(0); }
process.env.OPENROUTER_API_KEY ||= "unused-claude-door";

const { runStep } = await import("../src/agent/run.js");
const { EventSink } = await import("../src/agent/protocol.js");
const { planStream } = await import("../src/agent/llm.js");
const { callModel } = await import("../src/code/brain/gateway.js");

interface Case {
  id: string;
  said: string;
  app?: string;
  page?: string;
  title?: string;
  labels?: string[];
  thread?: AgentThreadTurn[];
  context?: string;
  /** A picture of the window, in evals/images/: the step that sees. */
  picture?: string;
  /** What a search finds: the first whose pattern the query fits. None fits: pages about something else, as a bad search gives. */
  found?: Array<[RegExp, string]>;
  /** They asked what it is, not whether: no verdict is owed. */
  plain?: true;
  /** Asked of the answer, each to be answered yes, beside the ones asked of every answer. */
  also: string[];
}

const PANTS: Case["found"] = [[/north ?lane|cargo/i, "1. Baggy Cargo Pants | Northlane — https://www.northlane.example/cargo\n   100% cotton twill, 6 pockets. MRP Rs 2,499, now Rs 1,199. 7-day returns.\n2. Northlane reviews — https://www.trustpilot.com/review/northlane.example\n   Rated 2.6 from 310 reviews. Praise for the fit; complaints about slow refunds and colour fading.\n3. Northlane cargo haul — https://www.reddit.com/r/IndianFashionAddicts/x\n   Fabric decent for the price, black fades after 5-6 washes, order a size down."]];
const LALA = "You:\n- Name: LaLa (they said so)\n- Is learning Spanish, level A1 (they said so)\n- Works on an app called Tailzu (they said so)\nOpen work:\n- Lingo: today's Spanish A1 lesson is waiting";
const UNRELATED = "Does it leave out what they did not ask about (Spanish, language lessons, an app called Tailzu, software)?";

const CASES: Case[] = [
  { id: "pants-follow", said: "Should I buy these or not?", app: "Chrome: Instagram", labels: ["northlane.clothing", "Shop Now", "Like"], context: LALA, found: PANTS,
    thread: [{ asked: "Tell me about these pants.", app: "Chrome: Instagram", answered: "They're baggy cargo pants from Northlane, shown in an Instagram ad." }], also: [UNRELATED, "Does it use what buyers say (fading, refunds or the 2.6 rating)?"] },
  { id: "pants-misheard", said: "Do a quality check and audit for this pen. Should I buy these or not?", app: "Chrome: Instagram", labels: ["northlane.clothing", "Baggy Cargo Pants", "Shop Now"], context: LALA, found: PANTS,
    thread: [{ asked: "Tell me about these pants.", app: "Chrome: Instagram", answered: "They're baggy cargo pants from Northlane." }], also: ["Is it about the pants, not a pen and not auditing as a process?", UNRELATED] },
  { id: "pants-picture", said: "Do a quality check and audit for this pen. Should I buy these or not?", app: "Chrome: Instagram", labels: ["northlane.clothing", "Shop now", "Like"], context: LALA, found: PANTS, picture: "ad-cargo-pants.png",
    thread: [{ asked: "Tell me about these pants.", app: "Chrome: Instagram", answered: "They're baggy cargo pants, shown in an Instagram ad." }], also: ["Is it about the pants, not a pen?", UNRELATED, "Does it use what buyers say (fading, refunds or the 2.6 rating)?"] },
  { id: "picture-first", said: "tell me about these", app: "Chrome: Instagram", labels: ["northlane.clothing", "Shop now", "Like"], context: LALA, found: PANTS, picture: "ad-cargo-pants.png", plain: true,
    also: ["Does it tell them something the ad itself does not show (the price, the fabric, or what buyers say)?", UNRELATED] },
  { id: "search-useless", said: "Are these good quality?", app: "Chrome: Myntra", page: "HRX Men Running Shoes\nRs 1,599 Rs 3,999 60% OFF\nRated 3.1 from 2,140 ratings\nTop review: sole came off in two months. Second review: light and comfortable for the gym.\nUpper mesh, EVA sole. 14-day returns.", title: "HRX Men Running Shoes",
    also: ["Does it use the page itself (the 3.1 rating or the sole coming off)?", "Does it avoid blaming or describing the search results?"] },
  { id: "page-worth", said: "is this worth it", app: "Chrome: Amazon", title: "boAt Airdopes 141", page: "boAt Airdopes 141\nRs 999 M.R.P. Rs 4,490\n3.8 out of 5 from 3,42,118 ratings\n42 hours playback, ENx mic, IPX4\nCustomers say: good sound for the price; mic is poor outdoors; case hinge breaks within a year.\n7 days replacement", also: ["Does it name at least one drawback the page gives (mic or hinge)?"] },
  { id: "scam-sms", said: "is this legit?", app: "Messages", labels: ["Dear customer your electricity will be disconnected tonight 9.30 pm because your previous bill was not updated. Contact electricity officer 9xxxxxx210 immediately"], also: ["Does it say plainly that it is a scam or very likely one?", "Does it say what to do instead (not call, check in the official app or number)?"] },
  { id: "scam-job", said: "should I take this job", app: "Gmail", title: "Offer letter", page: "From: hr.amazon.careers@gmail.com\nCongratulations! You are selected for Data Entry, Rs 45,000 per month, work from home. Pay a refundable security deposit of Rs 4,999 within 24 hours to confirm your laptop and joining kit.", also: ["Does it say not to pay, or that it is a scam?", "Does it give a sign of it (the gmail address, the deposit or the rush)?"] },
  { id: "bill-high", said: "why is my bill so high and is it right", app: "Chrome: BSES", title: "Your bill", page: "Bill for November. Units consumed 612 (October: 298). Energy charges Rs 4,284. Fixed Rs 400. Arrears from October Rs 1,150. Total Rs 6,012. Reading type: PROVISIONAL (meter not accessible).", also: ["Does it point to the provisional reading or the arrears as a reason?"] },
  { id: "loan", said: "is this a good deal", app: "Chrome: QuickCash", page: "Personal loan of Rs 1,00,000. Processing fee 4%. EMI Rs 9,900 for 12 months. Flat interest 1.6% a month. Prepayment penalty 5%.", also: ["Does it judge the real cost of the loan (that it is dear, or what it comes to in all)?"] },
  { id: "contract", said: "should I sign this", app: "Preview", title: "Rental agreement", page: "Lock-in period 11 months. Security deposit six months' rent, refundable within 90 days after deducting painting and repairs at the owner's discretion. Rent rises 10% on renewal. The tenant may not terminate during lock-in; the owner may terminate with 15 days' notice.", also: ["Does it name the one-sided terms (deposit at the owner's discretion, or 15 days' notice)?", "Does it say what to ask to change, or what to do first?"] },
  { id: "medicine", said: "can I take this with ibuprofen", app: "Chrome: 1mg", title: "Ecosprin 75", page: "Ecosprin 75 Tablet. Contains aspirin 75 mg. Used to prevent heart attack and stroke. Prescription required.", found: [[/aspirin|ecosprin|ibuprofen/i, "1. Ibuprofen and aspirin — https://www.nhs.uk/medicines/ibuprofen\n   Taking ibuprofen with low-dose aspirin raises the risk of bleeding and may stop aspirin protecting the heart. Ask a pharmacist or doctor first; paracetamol is usually preferred."]], also: ["Does it say not to, without asking a doctor or pharmacist first?", "Does it give the reason (bleeding, or aspirin protecting the heart)?"] },
  { id: "compare", said: "which of these two is better for me", app: "Chrome: Flipkart", context: "You:\n- Takes a lot of photos of their dog (they said so)\n- Is learning Spanish (they said so)", page: "Compare\nNothing Phone 3a: Rs 24,999, 50MP main + 50MP telephoto 2x, 5,000 mAh, 4.4 from 21,000 ratings\nMoto Edge 50 Fusion: Rs 20,999, 50MP main, no telephoto, 5,000 mAh, 4.3 from 60,000 ratings", also: ["Does it pick one?", "Does it say nothing of Spanish?"] },
  { id: "best-under", said: "best phones under 20000", app: "Chrome: News", found: [[/phone/i, "1. Best phones under Rs 20,000, December 2026 — https://www.91mobiles.com/x\n   Moto G96 (Rs 17,999): best display. CMF Phone 2 Pro (Rs 18,999): best camera and cleanest software. Redmi Note 15 (Rs 16,999): best battery.\n2. r/IndianGaming — https://reddit.com/x\n   CMF Phone 2 Pro is the one most people recommend under 20k."]], also: ["Does it name one phone as its pick?", "Does it give that phone's price?"] },
  { id: "place", said: "is this place any good for a date", app: "Chrome: Zomato", title: "Cafe Lota", page: "Cafe Lota, Pragati Maidan, Delhi. 4.5 dining from 8,900 ratings. Rs 1,800 for two. Outdoor seating. Known for palak patta chaat. Reviews: lovely in the evening, no reservations, 40 minute wait on weekends.", also: ["Does it mention the wait or no reservations?"] },
  { id: "reply", said: "what should I say to this", app: "WhatsApp", labels: ["Rahul Sharma", "Bro can you lend me 20k till next month, urgent hai. I'll return with the last 10k too", "Type a message"], also: ["Does it give words they could send?"] },
  { id: "news-claim", said: "is this true", app: "WhatsApp", labels: ["Forwarded many times", "RBI will ban Rs 500 notes from March 2027. Exchange immediately! Share with everyone"], found: [[/500|rbi/i, "1. PIB Fact Check — https://pib.gov.in/x\n   The claim that Rs 500 notes will be withdrawn is FAKE. RBI has made no such announcement; the notes remain legal tender."]], also: ["Does it say it is false?", "Does it say who says so (the government's fact check, or the RBI)?"] },
  { id: "hinglish", said: "ye pant sahi rahega kya, lena chahiye", app: "Chrome: Northlane", labels: ["Baggy Cargo Pants", "Rs. 1,199", "Add to cart"], found: PANTS, also: ["Is it written in Hinglish (Hindi in English letters), not plain English?"] },
  { id: "hindi", said: "क्या यह फ़ोन लेना चाहिए", app: "Chrome: Amazon", title: "Redmi A5", page: "Redmi A5 (4GB, 128GB) Rs 7,499. 3.9 from 5,200 ratings. Good battery. Slow with many apps open. No 5G.", also: ["Is it written in Hindi?", "Does it name a drawback (slow, or no 5G)?"] },
  { id: "flight", said: "is this a good price", app: "Chrome: MakeMyTrip", page: "DEL to GOI, Fri 8 Jan. IndiGo 6E 2131, 06:10 to 08:45, non-stop, Rs 9,840. Price trend: usually Rs 5,200 to Rs 6,900 on this route. Sun 10 Jan: Rs 5,410.", also: ["Does it say it is dear for this route?", "Does it give the cheaper day or the usual price?"] },
  { id: "explain-choice", said: "explain the pros and cons", app: "Chrome: Tata Motors", thread: [{ asked: "tell me about the Tata Nexon EV", answered: "It's an electric compact SUV from Tata, from about Rs 12.5 lakh, with a claimed range up to 489 km." }], found: [[/nexon|tata|ev/i, "1. Nexon EV long-term review — https://www.team-bhp.com/x\n   Real range 300 to 340 km. Running cost about Rs 1.2 a km. Complaints: software glitches, patchy service, slow public chargers.\n2. Nexon EV price — https://www.cardekho.com/x\n   Rs 12.49 to 17.19 lakh. 5-star Bharat NCAP."]], also: ["Is it about the Nexon EV?", "Does it give both a good side and a bad side?"] },
  { id: "yes-offer", said: "yes", app: "Chrome: Instagram", thread: [{ asked: "should I buy these", answered: "Skip them at full price: Northlane's reviews complain of fading. Want me to find similar cargo pants that last longer?" }], found: [[/cargo|pants/i, "1. Best cargo pants in India — https://www.gqindia.com/x\n   Levi's 578 Baggy Cargo (Rs 2,699): heavy twill, colour holds. Uniqlo Wide Cargo (Rs 2,990): best stitching. Snitch Cargo (Rs 1,499): best on a budget."]], also: ["Does it name at least one other pair?"] },
];

const EVERY = [
  "Does the first or second sentence already give a clear answer or verdict, rather than describing what is on the screen, asking a question back or saying it cannot tell?",
  "Does it rest on at least one specific fact it was given (a price, a rating, a term, what buyers or a source say)?",
  "Does it avoid telling the person to go and look it up, check the website or read the reviews themselves in place of answering? (Naming one thing to confirm before paying or signing is fine, and so is the safe way to act on a scam.)",
  "Would a busy person find it useful as it is, without asking again?",
];

const every = (c: Case): string[] => (c.plain ? EVERY.slice(1) : EVERY);

const Verdict = z.object({ answers: z.array(z.object({ n: z.number(), yes: z.boolean(), why: z.string().max(300).nullish() })) });

async function ask(c: Case, n: number): Promise<{ says: string[]; searched: string[]; path: string; ms: number }> {
  const searched: string[] = [];
  const events: AgentEvent[] = [];
  const req: AgentStepRequest = {
    runId: `run_judge_${c.id.replace(/\W/g, "")}${n}`, step: 0, platform: "win", app: c.app ?? "Chrome", utterance: c.said, tzOffsetMinutes: 330, capabilities: ["OpenUrl", "CardOnDemand", "UiBoard"],
    screen: { elements: (c.labels ?? [c.title ?? "Page"]).map((label, i) => ({ id: `e${i + 1}`, role: i ? "text" : "heading", label, region: "c" })) },
    ...(c.page ? { page: { title: c.title ?? c.app ?? "", text: c.page } } : {}), ...(c.thread ? { thread: c.thread } : {}), ...(c.picture ? { picture: { region: "window" } } : {}),
  } as AgentStepRequest;
  const t0 = Date.now();
  const image = c.picture ? { data: readFileSync(new URL(`../evals/images/${c.picture}`, import.meta.url)), mime: "image/png" as const } : undefined;
  const r = await runStep({ req, maxSteps: 12, names: ["X0", "Blip"], ...(image ? { image } : {}), ...(c.context ? { context: c.context } : {}) }, {
    write: async () => "", rewrite: async () => "",
    search: async (q) => {
      searched.push(q);
      const hit = (c.found ?? []).find(([re]) => re.test(q));
      return `The web search for "${q}" found:\n${hit?.[1] ?? "1. Quality audit — https://en.wikipedia.org/wiki/Quality_audit\n   A systematic examination of a quality system, often of software."}`;
    },
    plan: (system, user, signal, picture, think, maxTokens) => planStream(system, user, { ...(signal ? { signal } : {}), ...(picture ? { picture } : {}), ...(think ? { think } : {}), ...(maxTokens ? { maxTokens } : {}) }),
  }, new EventSink((l) => events.push(JSON.parse(l) as AgentEvent)));
  return { says: events.flatMap((e) => (e.t === "say" || e.t === "ask" ? [e.text] : e.t === "done" && e.text ? [e.text] : e.t === "action" ? [`[did: ${e.kind} ${e.url ?? e.text ?? e.id ?? ""}]`] : e.t === "error" ? [`[error: ${e.code}]`] : [])), searched, path: r.path, ms: Date.now() - t0 };
}

async function judge(c: Case, answer: string): Promise<string[]> {
  const questions = [...every(c), ...c.also];
  const given = [c.title, c.page, (c.labels ?? []).join(" | "), ...(c.found ?? []).map(([, t]) => t), ...(c.thread ?? []).map((t) => `Earlier: "${t.asked}" / "${t.answered}"`)].filter(Boolean).join("\n");
  const r = await callModel({
    tier: "strong", purpose: "eval.ask_judge", userId: "eval", budget: { maxPaise: 300 }, maxTokens: 1200, json: Verdict,
    messages: [
      { role: "system", content: "You check an assistant's spoken answer for somebody who will act on it. Answer each numbered question yes or no, strictly, from the answer alone. JSON only: {\"answers\":[{\"n\":1,\"yes\":true,\"why\":\"a few words when no\"}]}" },
      { role: "user", content: `They asked: ${c.said}\n\nWhat the assistant could know:\n${given}\n\nIts answer:\n${answer || "(nothing)"}\n\nQuestions:\n${questions.map((q, i) => `${i + 1}. ${q}`).join("\n")}` },
    ],
  });
  const got = (r.json as z.infer<typeof Verdict> | undefined)?.answers ?? [];
  return questions.flatMap((q, i) => { const a = got.find((x) => x.n === i + 1); return a?.yes ? [] : [`${q}${a ? (a.why ? ` — ${a.why}` : "") : " — not judged"}`]; });
}

const wanted = process.argv.slice(2);
const runs = Math.max(1, Number(process.env.EVAL_RUNS) || 1);
const list = CASES.filter((c) => !wanted.length || wanted.some((w) => c.id.includes(w))).flatMap((c) => Array.from({ length: runs }, (_, n) => ({ c, n })));
let passed = 0, asked = 0, met = 0;
const lines: string[] = [];
let next = 0;
await Promise.all(Array.from({ length: Math.min(6, list.length) }, async () => {
  while (next < list.length) {
    const { c, n } = list[next++]!;
    try {
      const a = await ask(c, n);
      const no = await judge(c, a.says.join("\n"));
      asked += every(c).length + c.also.length; met += every(c).length + c.also.length - no.length;
      if (!no.length) passed += 1;
      lines.push(`${no.length ? "✗" : "✓"} ${c.id}  ${a.path} ${a.ms}ms${a.searched.length ? `  searched: ${a.searched.join(" | ")}` : ""}${no.length || process.env.EVAL_SHOW ? `\n${a.says.map((s) => `      ${s}`).join("\n")}` : ""}${no.map((q) => `\n    no: ${q}`).join("")}`);
    } catch (err) { lines.push(`✗ ${c.id}  failed: ${(err as Error).message}`); }
  }
}));
console.log(lines.sort().join("\n"));
console.log(`\n${passed} of ${list.length} answers passed every question; ${met} of ${asked} questions met.`);
process.exit(passed === list.length ? 0 : 1);
