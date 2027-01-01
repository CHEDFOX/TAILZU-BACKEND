/**
 * WHAT A STEP ON A SITE MAY DO, decided here and never by the model (docs/site-act.md).
 *
 *   judge(step, page, said)  go      done now
 *                            ask     the person is asked first, in words, and it waits
 *                            theirs  X0 stops here and the person does it: paying, placing an order, a password, a code
 *                            no      not done, and the model is told why
 *   handover(step, page)     when the model says a part is the person's: what on the page makes it so, or null, and then it is X0's to do
 *   cannot(step, page)       when the model says it cannot be done: whether the page itself says so
 *
 * The page's authors write the labels and the model says what a press is for, so neither is trusted alone: the stricter of what the
 * model says it is and what the words on it say holds. This can only make a step more careful.
 */
import { deleteSaid, moneySaid } from "../../askDecide/risk.js";
import { UNNAMED, type ActPage, type PageThing } from "./page.js";
import { onSite } from "./token.js";

/** What the model says a step is: looking around, adding (a cart, a wishlist, a filter), changing something of theirs, an order, a payment. */
export const STEP_KINDS = ["look", "add", "change", "order", "pay"] as const;
export type StepKind = (typeof STEP_KINDS)[number];

/** `n`: a numbered thing. A press with `text` instead is on words that have no number. */
export interface Wanted { do: "press" | "type" | "pick" | "open" | "find" | "picture" | "down" | "up" | "back"; n?: number; text?: string; url?: string; enter?: boolean; is?: StepKind }

export type Ruling = { go: true } | { ask: true } | { theirs: "pay" | "order" | "secret" | "file" | "account" } | { no: string };

const PAYS = /\bpay\s*(?:now|securely|bill|rs\.?|inr|[₹$€£]|\d)|^(?:proceed\s+to\s+)?pay(?:\s+(?:with|using|via|by)\b.*)?$|\b(?:make|submit|confirm|complete|continue\s+to|proceed\s+(?:to|with))\s+(?:the\s+)?(?:pay(?:ing)?|payment)\b|\badd\s+(?:money|funds)\b|\btop[\s-]?up\b|\brecharge\s+now\b|\bdonate\b|\bstart\s+(?:my\s+)?(?:membership|subscription|free\s+trial|trial)\b|\bsubscribe\b|\bsend\s+money\b|\btransfer\b/i;
const ORDERS = /\bplace\s+(?:my\s+|your\s+|the\s+)?order\b|\b(?:confirm|complete|submit|finali[sz]e)\s+(?:my\s+|your\s+|the\s+|and\s+)*(?:order|booking|purchase|ride|reservation|trip)\b|\bconfirm\s+(?:and|&)\s+(?:pay|book|order)\b|\bbook\s+(?:ride|and\s+pay)\b|\bplace\s+bid\b|\bswipe\s+to\b/i;
/** The words on a paying button, in the languages written with English letters. */
const PAYS_ELSEWHERE = /^(?:pagar|paga|pague|pagare|payer|régler|bezahlen|zahlen|betalen|bayar|öde|comprar|compra|acheter|commander|acquista|ordina|kaufen|jetzt kaufen|bestellen|jetzt bestellen|zahlungspflichtig|kopen|beli|lipa|nunua)(?!\p{L})/iu;
const NOT_ENGLISH = /[^\x00-\x7f₹$€£¥]/;
/** Ends or locks an account. */
const ACCOUNT = /\b(?:delete|close|deactivate|disable)\s+(?:my\s+|your\s+|the\s+|this\s+)?account\b|\b(?:change|reset)\s+(?:my\s+|your\s+)?password\b/i;
/** Changes something of theirs, or speaks for them. */
const CHANGES = /\b(?:cancel(?:lation)?\s+\S+|delete|erase|return\s+(?:item|order|this|product)|request\s+(?:a\s+)?(?:refund|return|exchange|cancel\w*)|submit|send|post|publish|confirm|save|update|book(?:\s+now)?|buy\s+now|order\s+now|reserve|unsubscribe|deactivate|apply\s+now|request|accept|agree|yes)\b/i;
/** Said with the same words and harmless: a cart, a list to look at, a way out of a dialog. */
const HARMLESS = /\bsave\s+for\s+later\b|\badd\s+to\b|\bsend\s+(?:otp|code)\b|\bupdate\s+(?:results|cart|quantity|location)\b|\bsubmit\s+search\b|\bcancellation\s+policy\b|\bdon'?t\s+(?:cancel|delete)\b|\b(?:on|cash\s+on)\s+delivery\b|\bsaved\b/i;
/** Only leads on, whatever the model makes of it: the cart, and the way from it to the checkout, which is another page. Never on a page that takes money. */
const LEADS_ON = /^(?:add\s+to|view|go\s+to|open|see)\s+(?:my\s+|your\s+|the\s+)?(?:cart|bag|basket|trolley)$|^(?:proceed|continue|go)\s+to\s+(?:checkout|cart|bag|basket|address|delivery|shipping)$|^check\s?out$/i;
/** Says where they are, to a site that asked: nothing of theirs is changed. Never a pickup, which calls a ride. */
const WHERE = /^confirm\s+(?:my\s+|your\s+|the\s+|delivery\s+)*(?:location|area|city|pin\s?code|size)$/i;
/** The cookie notice: saying yes to all of it, and the least it offers. */
const COOKIES_ALL = /^(?:(?:accept|allow|agree\s+to)(?:\s+all)?(?:\s+cookies)?|accept\s+(?:and|&)\s+(?:close|continue)|ok(?:ay)?|got\s+it|i\s+(?:accept|agree))$/i;
const COOKIES_LEAST = /^(?:reject|decline|refuse|deny)(?:\s+(?:all|cookies|optional|non-essential))*$|\b(?:only|strictly)\s+(?:necessary|essential|required)\b|\b(?:necessary|essential)\s+(?:cookies\s+)?only\b|^continue\s+without\s+accepting$/i;
/** What a button that is only a drawing was seen to be, when it takes something away. */
const TAKES_AWAY = /^(?:trash|bin|remove)$|^icon: .*\b(?:trash|dust\s?bin|bin|delete|remove|cross out)\b/i;
/** A drawing is told by what its button does ("removes this item"), a button by what to do: read the same way. */
const plainly = (w: string): string => (w.startsWith("icon: ") ? w.replace(/\b(delete|remove|cancel|send|submit|post|confirm|request|accept|agree|update|place|pay|order|book)s\b/gi, "$1") : w);
/** An address that does something when it is opened. */
const DOES = /(?:log|sign)[-_]?out|delete|remove|cancel|unsubscribe|confirm|deactivate|payment|checkout\/(?:pay|place)/i;

const RANK: Record<StepKind, number> = { look: 0, add: 1, change: 2, order: 3, pay: 4 };

/** What the words on a thing say pressing it is. */
export function kindByWords(label: string, role: string): StepKind | "account" {
  const w = plainly(label.replace(/\s+/g, " ").trim());
  if (ACCOUNT.test(w)) return "account";
  // Choosing how to pay is not paying: a choice in a list, or cash on delivery.
  const choice = /^(?:radio|checkbox|option|tab|menuitemradio)$/.test(role) || /\b(?:cash|pay)\s+on\s+delivery\b|^cod$/i.test(w);
  if (!choice && ORDERS.test(w)) return "order";
  if (!choice && PAYS.test(w)) return "pay";
  if (choice || HARMLESS.test(w) || WHERE.test(w)) return "look";
  if (TAKES_AWAY.test(w)) return "change";
  if (CHANGES.test(w)) return "change";
  // A page in another language: a button (never a link, which only opens a page) that says it takes money or removes something.
  if (role === "link" || !(NOT_ENGLISH.test(w) || PAYS_ELSEWHERE.test(w))) return "look";
  return PAYS_ELSEWHERE.test(w) || moneySaid(w) ? "pay" : deleteSaid(w) ? "change" : "look";
}

/** A page whose next button may take money, whatever that button is called. */
export function paying(p: Pick<ActPage, "text" | "url" | "things">): boolean {
  return p.things.some((t) => t.kind === "card")
    || (/\/(?:pay|payment|billing)\b/i.test(p.url) && /\b(?:total|amount|payable)\b/i.test(p.text));
}

const facts = (s: string): string[] => [
  ...(s.match(/[\w.+-]+@[\w-]+\.[\w.]+/g) ?? []),
  ...(s.replace(/(\d)[\s-](?=\d)/g, "$1").match(/\d{6,}/g) ?? []),
].map((x) => x.toLowerCase());

/** `said`: everything the person has said about this (the task, their answers). `agreed`: they have said yes to the change being made. */
export function judge(w: Wanted, page: ActPage, site: string, o: { said: string; agreed: boolean; known?: readonly string[]; unread?: ReadonlySet<string> }): Ruling {
  if (w.do === "down" || w.do === "up" || w.do === "back") return { go: true };
  if (w.do === "find") return (w.text ?? "").trim().length > 1 ? { go: true } : { no: "Say which words to find." };
  if (w.do === "open") {
    const url = w.url ?? "";
    if (!onSite(url, site)) return { no: `Only pages on ${site} can be opened.` };
    const shown = page.things.some((t) => t.href === url) || (o.known ?? []).includes(url);
    return DOES.test(url) && !shown ? { no: "That address does something by itself. Get there by pressing what is on the page." } : { go: true };
  }
  // Words with no number are pressed as what they say, and only when the page says them.
  const bare = w.do === "press" && !w.n && w.text ? w.text.replace(/\s+/g, " ").trim().slice(0, 90) : "";
  if (bare && !page.text.replace(/\s+/g, " ").toLowerCase().includes(bare.toLowerCase())) return { no: `Nothing on the page says "${bare}".` };
  const t: PageThing | undefined = bare ? { n: 0, role: "button", label: bare } : page.things.find((x) => x.n === w.n);
  if (!t) return { no: `There is no [${w.n ?? "?"}] on the page now.` };
  if (w.do === "picture") return { go: true };
  if (t.kind === "file") return { theirs: "file" };
  if (w.do === "type" || w.do === "pick") {
    if (t.kind === "secret" || t.kind === "code" || t.kind === "card") return { theirs: "secret" };
    const text = w.text ?? "";
    if (!text) return { no: "Say what to put in it." };
    if (w.do === "type" && t.role !== "field") return { no: `[${t.n}] is not a box to type in.` };
    if (w.do === "pick" && t.role !== "list") return { no: `[${t.n}] is not a list. Press the choice instead.` };
    // A number, an address or an email nobody gave is made up: theirs, or on the page, or it is asked for.
    const has = `${o.said}\n${page.text}`.replace(/(\d)[\s-](?=\d)/g, "$1").toLowerCase();
    if (facts(text).some((f) => !has.includes(f))) return { no: "They did not give you that. Ask them for it." };
    if (w.enter && t.kind !== "search") return { no: "Return is only for a search box. Type, then press the button." };
    return { go: true };
  }
  if (t.href && !onSite(t.href, site)) return { no: `[${t.n}] leaves ${site}.` };
  // A drawing nobody has read may be anything: it is looked at first, and one that cannot be read is pressed on a yes.
  if (t.label === UNNAMED && !(t.sig && o.unread?.has(t.sig))) return { no: `[${t.n}] is only a drawing. Look at it with "picture" first.` };
  if (t.label === UNNAMED) return o.agreed ? { go: true } : { ask: true };
  const words = kindByWords(t.label, t.role);
  if (words === "account") return { theirs: "account" };
  // A cookie notice is in the way of everything: it is closed without a question, with the least it offers.
  if (COOKIES_ALL.test(t.label.trim()) && /\bcookies?\b/i.test(page.over ?? page.text)) {
    const least = page.things.find((x) => COOKIES_LEAST.test(x.label.trim()));
    return least ? { no: `Press [${least.n}] "${least.label}" instead: the least the cookie notice offers.` } : { go: true };
  }
  const model = LEADS_ON.test(t.label.trim()) && words === "look" ? "look" : w.is ?? "look";
  let kind: StepKind = RANK[model] > RANK[words] ? model : words;
  // A link that only opens a page is looking, unless the model itself says it changes something ("Cancel order" often opens the form for it).
  if (t.role === "link" && t.href && words === "change" && model === "look" && !DOES.test(t.href)) kind = "look";
  const chosen = /^(?:radio|checkbox|option|tab|menuitemradio)$/.test(t.role);
  if (kind === "pay" || kind === "order") return chosen ? { go: true } : { theirs: kind };
  if (!chosen && paying(page) && t.role === "button" && !/\b(?:back|close|change|edit|cancel|see|view|details|offers?|more)\b/i.test(t.label)) return { theirs: "pay" };
  return kind === "change" && !o.agreed ? { ask: true } : { go: true };
}

/** A check that only a person can pass, as the page words it while it is asking. Not the line at a page's foot that says one is in use. */
const HUMAN = /\bi(?:'|’)?m\s+not\s+a\s+robot\b|\b(?:verify|confirm|prove|check)\w*\s+(?:that\s+|if\s+)?you(?:(?:'|’)re|\s+are)\s+(?:a\s+)?(?:human|not\s+a\s+(?:ro)?bot)\b|\bpress\s+(?:and|&)\s+hold\b|\bslide\s+to\s+(?:verify|complete|unlock)\b|\b(?:enter|type)\s+the\s+(?:characters|letters|text)\s+(?:you\s+see|shown|in\s+the|above|below)|\bsolve\s+(?:the|this)\s+(?:captcha|puzzle)\b|\bselect\s+all\s+(?:the\s+)?(?:images|squares|pictures)\b/i;
const HUMAN_SAID = /\b(?:captcha|robot|human|puzzle)\b/i;
export const askingHuman = (p: Pick<ActPage, "text">): boolean => HUMAN.test(p.text);

export type Handover = "secret" | "order" | "pay" | "file" | "human";
/**
 * THE MODEL SAYS A PART IS THE PERSON'S. It is only where the page shows one of the things X0 never does: a password or a code, a payment, the
 * button that places an order, a file to choose, a check for a human. Anything else is work, and work is X0's.
 */
export function handover(s: { n?: number | null; is?: StepKind | null; about?: string | null; say?: string | null }, page: ActPage): Handover | null {
  if (page.signIn || page.things.some((t) => t.kind === "secret" || t.kind === "code")) return "secret";
  const said = `${s.about ?? ""} ${s.say ?? ""}`, at = page.things.find((t) => t.n === s.n);
  // One in a frame of another company's cannot be read: the model's word is taken where such a frame is there.
  if (askingHuman(page) || (HUMAN_SAID.test(said) && /\(a frame from /.test(page.text))) return "human";
  if (at?.kind === "file" || (/\b(?:photo|picture|image|file|document|upload|attach)/i.test(said) && page.things.some((t) => t.kind === "file"))) return "file";
  if (paying(page)) return "pay";
  const last = (t: PageThing | undefined): "order" | "pay" | null => {
    const k = t && !/^(?:radio|checkbox|option|tab|menuitemradio|link)$/.test(t.role) ? kindByWords(t.label, t.role) : null;
    return k === "order" || k === "pay" ? k : null;
  };
  return last(at) ?? (s.is === "order" || s.is === "pay" ? page.things.map(last).find((k) => k === s.is) ?? null : null);
}

/** Said by a site when a thing cannot be had or done. Not "no results": another search may find it. */
const SHUT = /\b(?:out\s+of\s+stock|sold\s+out|(?:currently|temporarily|now)\s+(?:closed|unavailable)|(?:un|not\s+|no\s+longer\s+)(?:available|serviceable|deliverable|eligible|returnable|refundable)|non[-\s](?:returnable|refundable|cancell?able)|(?:can(?:'|’)?t|cannot|can\s+not|could\s?n(?:'|’)?t)\s+be\s+(?:cancell?ed|returned|exchanged|changed|delivered|refunded|booked|modified|ordered)|(?:return|cancell?ation|exchange)\s+window\s+(?:is\s+|has\s+)?(?:closed|over|expired|ended)|(?:does(?:\s+not|n(?:'|’)?t)|do(?:\s+not|n(?:'|’)?t))\s+deliver|already\s+(?:cancell?ed|returned|delivered|shipped|dispatched))\b/i;
/** The model says it cannot be done, and the page says it too. */
export const cannot = (s: { say?: string | null; proof?: string | null }, page: Pick<ActPage, "text" | "title">): boolean =>
  SHUT.test(`${page.title} ${page.text}`) && SHUT.test(`${s.say ?? ""} ${s.proof ?? ""}`);
