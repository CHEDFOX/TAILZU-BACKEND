/**
 * WHAT A STEP ON A SITE MAY DO, decided here and never by the model (docs/site-act.md).
 *
 *   judge(step, page, said)  go      done now
 *                            ask     the person is asked first, in words, and it waits
 *                            theirs  X0 stops here and the person does it: paying, placing an order, a password, a code
 *                            no      not done, and the model is told why
 *
 * The page's authors write the labels and the model says what a press is for, so neither is trusted alone: the stricter of what the
 * model says it is and what the words on it say holds. This can only make a step more careful.
 */
import { deleteSaid, moneySaid } from "../../askDecide/risk.js";
import type { ActPage, PageThing } from "./page.js";
import { onSite } from "./token.js";

/** What the model says a step is: looking around, adding (a cart, a wishlist, a filter), changing something of theirs, an order, a payment. */
export const STEP_KINDS = ["look", "add", "change", "order", "pay"] as const;
export type StepKind = (typeof STEP_KINDS)[number];

export interface Wanted { do: "press" | "type" | "pick" | "open" | "down" | "up" | "back"; n?: number; text?: string; url?: string; enter?: boolean; is?: StepKind }

export type Ruling = { go: true } | { ask: true } | { theirs: "pay" | "order" | "secret" | "account" } | { no: string };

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
/** An address that does something when it is opened. */
const DOES = /(?:log|sign)[-_]?out|delete|remove|cancel|unsubscribe|confirm|deactivate|payment|checkout\/(?:pay|place)/i;

const RANK: Record<StepKind, number> = { look: 0, add: 1, change: 2, order: 3, pay: 4 };

/** What the words on a thing say pressing it is. */
export function kindByWords(label: string, role: string): StepKind | "account" {
  const w = label.replace(/\s+/g, " ").trim();
  if (ACCOUNT.test(w)) return "account";
  // Choosing how to pay is not paying: a choice in a list, or cash on delivery.
  const choice = /^(?:radio|checkbox|option|tab|menuitemradio)$/.test(role) || /\b(?:cash|pay)\s+on\s+delivery\b|^cod$/i.test(w);
  if (!choice && ORDERS.test(w)) return "order";
  if (!choice && PAYS.test(w)) return "pay";
  if (choice || HARMLESS.test(w)) return "look";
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
export function judge(w: Wanted, page: ActPage, site: string, o: { said: string; agreed: boolean; known?: readonly string[] }): Ruling {
  if (w.do === "down" || w.do === "up" || w.do === "back") return { go: true };
  if (w.do === "open") {
    const url = w.url ?? "";
    if (!onSite(url, site)) return { no: `Only pages on ${site} can be opened.` };
    const shown = page.things.some((t) => t.href === url) || (o.known ?? []).includes(url);
    return DOES.test(url) && !shown ? { no: "That address does something by itself. Get there by pressing what is on the page." } : { go: true };
  }
  const t: PageThing | undefined = page.things.find((x) => x.n === w.n);
  if (!t) return { no: `There is no [${w.n ?? "?"}] on the page now.` };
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
  const words = kindByWords(t.label, t.role);
  if (words === "account") return { theirs: "account" };
  const model = w.is ?? "look";
  let kind: StepKind = RANK[model] > RANK[words] ? model : words;
  // A link that only opens a page is looking, unless the model itself says it changes something ("Cancel order" often opens the form for it).
  if (t.role === "link" && t.href && words === "change" && model === "look" && !DOES.test(t.href)) kind = "look";
  const chosen = /^(?:radio|checkbox|option|tab|menuitemradio)$/.test(t.role);
  if (kind === "pay" || kind === "order") return chosen ? { go: true } : { theirs: kind };
  if (!chosen && paying(page) && t.role === "button" && !/\b(?:back|close|change|edit|cancel|see|view|details|offers?|more)\b/i.test(t.label)) return { theirs: "pay" };
  return kind === "change" && !o.agreed ? { ask: true } : { go: true };
}
