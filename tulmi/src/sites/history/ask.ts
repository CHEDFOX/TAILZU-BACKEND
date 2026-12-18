/**
 * IS THIS AN ASK TO ORDER OR BUY SOMETHING, AND FROM WHAT KIND OF SITE? Read off the words alone, with no model, so it costs
 * nothing and says the same every time (routes/bots/botsTalk.ts), the way botsBots/pictureAsk.ts reads an ask for a picture.
 *
 * NARROW ON PURPOSE, but for the other reason. Nothing here spends money: a yes draws a card, and the person still taps it,
 * checks the cart and pays on the site. What a wrong yes costs is the answer they wanted instead, so it takes a verb of
 * getting and a thing (food, a product, "the usual"), and never a question about an order that already exists:
 *
 *   food       "order dinner", "order my usual", "get me a biryani", "khana mangwa do", "biryani order karo", "I'm hungry"
 *   shopping   "reorder my detergent", "buy more shampoo", "I'm out of coffee pods", "running low on rice",
 *              "surf excel khatam ho gaya", "order a phone charger from amazon", "buy new earphones"
 *   a thing    "order a phone charger", "buy running shoes under 2000", "get me a yoga mat", "ek charger mangwa do"
 *   no         "where is my order", "cancel my order", "track my parcel", "how do I order on zomato?", "book a cab",
 *              "order these names alphabetically", "what did I order yesterday?", "in order to", "the buy-in is 500"
 *
 * The kind it hears decides which of their sites answers (plan.ts): a dish goes to a food site, a product to a shop. "My
 * usual" alone names no kind, and the planner takes it to the site they order from most. A thing named with no site and no
 * food in it is shopping, and the site is left for the planner (or research) to choose among the ones they are signed in to.
 *
 * THE SITES THEY ARE SIGNED IN TO ARE NAMES TOO. Given them (`sites`), "a kurta from myntra" and "myntra se kurta mangwa do"
 * name myntra.com: by the first label of its host, or by the catalog's name for it. A site they are not signed in to is
 * never heard this way, so a shop's name in an ordinary sentence names nothing.
 */
import { catalogFor } from "../catalog.js";
import { kindOf } from "./kinds.js";
import type { Slot } from "./types.js";

export interface OrderAsk {
  /** "the usual", "my regular": the order they come back to most. */
  usual: boolean;
  /** "same as last time", "repeat my last order": the newest one. */
  last: boolean;
  /** The words that might name a dish or a place ("biryani", "behrouz"), lower case. */
  want: string[];
  /** A part of the day they named ("for lunch"). */
  slot?: Slot;
  /** A site they named ("on swiggy", "from amazon"). */
  site?: string;
  /** The kind of site the words are for, when they say: food or shopping (history/kinds.ts). */
  kind?: "food" | "shopping";
}

const FOOD = String.raw`(?:food|khana|khaana|dinner|lunch|breakfast|brunch|snacks?|meal|something\s+to\s+eat|biryani|biriyani|pulao|haleem|nihari|kebabs?|kababs?|tikka|tandoori|shawarma|rolls?|frankie|momos?|noodles|chowmein|hakka|manchurian|fried\s+rice|chinese|thali|meals|dosa|idli|vada|uttapam|appam|parotta|paratha|naan|kulcha|roti|curry|dal|chole|rajma|paneer|chicken|mutton|fish|prawns?|egg|keema|butter\s+chicken|korma|pav\s*bhaji|vada\s*pav|chaat|pani\s*puri|samosas?|kachori|pizza|pasta|lasagna|burgers?|fries|wings|sandwich(?:es)?|subs?|wraps?|tacos?|burritos?|nachos|sushi|ramen|pho|bao|dim\s*sum|dumplings?|bibimbap|thai|curry\s+rice|salad|bowls?|poke|soup|waffles?|pancakes?|cake|pastry|brownies?|ice\s*cream|desserts?|sweets?|mithai|kulfi|falooda|kheer|halwa|jalebi|gulab\s*jamun|rasmalai|coffee|chai|tea|juice|shakes?|smoothie|lassi|falafel|hummus|mandi|steak|grill)`;
const SITE = String.raw`(?:swiggy|zomato|instamart|blinkit)`;
const SHOP = String.raw`(?:amazon|flipkart)`;
const USUAL = String.raw`(?:usual|regular|same\s+as\s+(?:last\s+time|always|before)|last\s+order|repeat|reorder|wahi|vahi|hamesha\s+wala)`;
const GET = String.raw`(?:order|re-?order|get|send|deliver|bring|book)`;
const HINGLISH = String.raw`(?:mang(?:wa|a)(?:o|do|de|na|iye|dijiye|ana|wao|wado)?|manga\s+(?:do|de|lo)|order\s+kar(?:o|do|de|na|iye|dijiye)?|order\s+kr(?:o|do)?|mangwao|mangao)`;

const ASK = [
  // "order dinner", "order me some biryani", "get us pizza", "order my usual", "order from swiggy"
  new RegExp(String.raw`\b${GET}\b(?:\s+\S+){0,4}?\s+(?:${FOOD}|${USUAL}|${SITE})\b`, "i"),
  new RegExp(String.raw`^\s*(?:${FOOD}|${USUAL})\b(?:\s+\S+){0,3}?\s+${GET}\b`, "i"),
  // "khana mangwa do", "biryani order karo", "kuch khane ko mangao", "swiggy se pizza manga do"
  new RegExp(String.raw`\b(?:${FOOD}|khane|${USUAL}|${SITE})\b(?:\s+\S+){0,4}?\s+${HINGLISH}\b`, "i"),
  new RegExp(String.raw`\b${HINGLISH}\b(?:\s+\S+){0,3}?\s+(?:${FOOD}|khane)\b`, "i"),
  // "my usual", "the usual please", "same as last time from swiggy": the habit named on its own is the ask.
  new RegExp(String.raw`^\s*(?:(?:my|the)\s+)?${USUAL}(?:\s+(?:order|one|again))?(?:\s+(?:please|pls|plz))?(?:\s+(?:from|on)\s+${SITE})?(?:\s+(?:please|pls|plz))?\s*[.!]*\s*$`, "i"),
  new RegExp(String.raw`\b${USUAL}\b(?:\s+\S+){0,3}?\s+(?:from|on)\s+${SITE}\b`, "i"),
  // "I'm hungry", "bhook lagi hai", "what should I order for dinner?", "what should I eat tonight?"
  /\b(?:i'?m|i\s+am|feeling|so|very)\s+(?:hungry|starving)\b|\bbh(?:oo|u)k(?:h)?\s+lag(?:i|ri|rahi)\b/i,
  new RegExp(String.raw`\bwhat\s+(?:should|shall|can)\s+(?:i|we)\s+(?:order|eat|get)\b`, "i"),
  // "order something for me", "can you order for me", "kuch order karo": an order with nothing named yet. The site they are
  // signed in to answers it (plan.ts planFromLogins) by opening, and asking what they would like.
  /\b(?:order|get|buy)\s+(?:me\s+|us\s+)?(?:something|anything|some\s+stuff)\b/i,
  /\border\s+(?:for\s+(?:me|us)|something)\b|\b(?:can|could|will|would)\s+you\s+(?:please\s+)?order\b/i,
  new RegExp(String.raw`\bkuch\s+${HINGLISH}`, "i"),
  // "I want pizza", "I feel like biryani", "can I get some momos": wanting a dish is asking for it.
  new RegExp(String.raw`\b(?:i\s+(?:want|need|feel\s+like|would\s+like|'?d\s+(?:like|love|rather\s+have))|i'?d\s+(?:like|love|rather\s+have)|can\s+i\s+(?:get|have)|i'?ll\s+have)\s+(?:to\s+(?:eat|have|order)\s+)?(?:(?:a|an|some|the|one|two)\s+)?(?:\S+\s+){0,2}?${FOOD}\b`, "i"),
];

/** Asks to buy a thing: more of what runs out, or something new. */
const SHOP_ASK = [
  // "buy more shampoo", "reorder my detergent", "order another pack of coffee", "get a refill of the hand wash"
  /\b(?:buy|rebuy|re-?order|order|get|restock)\b(?:\s+\S+){0,3}?\s+(?:more|again|another|refills?|a\s+new|new)\b/i,
  /\bre-?order\s+(?:my|the|our)\s+\S+/i,
  // "I'm out of coffee pods", "we're running low on rice"
  /\b(?:i'?m|we'?re|i\s+am|we\s+are)\s+(?:all\s+)?(?:out\s+of|running\s+(?:low|out)\s+(?:on|of))\s+\S+/i,
  /\b(?:out\s+of|running\s+(?:low|out)\s+(?:on|of))\s+\S+.{0,30}\b(?:order|buy|get|reorder)\b/i,
  // "surf excel khatam ho gaya", "atta khatam hai"
  /\b\S+\s+(?:khatam|khtm|khatm)\s+(?:ho\s+)?(?:gaya|gayi|gaye|gya|gyi|hai|ho\s+raha)\b/i,
  // "order a phone charger from amazon", "buy earphones on flipkart", "amazon se detergent mangwa do"
  new RegExp(String.raw`\b(?:buy|order|get|reorder)\b.{0,60}\b(?:from|on)\s+${SHOP}\b`, "i"),
  new RegExp(String.raw`\b${SHOP}\s+(?:se|pe|par)\b.{0,40}\b${HINGLISH}`, "i"),
  // "buy new earphones", "buy a yoga mat": buying is shopping.
  /^\s*(?:please\s+|can\s+you\s+|could\s+you\s+)?buy\b/i,
];

/** What makes words about an order a question about one that exists, a how-to, or not about food at all. */
const NOT = [
  /\b(?:where(?:'s|\s+is)|track|tracking|status|cancel|refund|complain|complaint|late|delayed|missing|wrong|deliver(?:ed|y\s+boy))\b[^.?!]{0,40}\border\b/i,
  /\border\b[^.?!]{0,30}\b(?:status|tracking|cancel(?:led)?|refund|delayed|late|missing|arrive|arrived|reached|kab\s+aayega)\b/i,
  /\bhow\s+(?:do|can|to|should|would)\b/i,
  /\bwhat\s+did\s+i\s+(?:order|buy|get)\b|\bi\s+(?:ordered|had\s+ordered|bought|have\s+bought)\b/i,
  // "the buy-in is 500", "I don't buy that", "buying time": buying that is not shopping.
  /\bbuy-in\b|\bbuy(?:ing)?\s+(?:(?:me|us|him|her|them)\s+)?(?:into|(?:some\s+|more\s+|a\s+little\s+)?time|the\s+idea|that\s+(?:argument|excuse|story))\b|\bdon'?t\s+buy\b/i,
  // "order a cab", "buy tickets", "buy shares": things no shop's cart holds.
  /\b(?:order|buy|purchase|get\s+(?:me|us))\s+(?:(?:a|an|the|some|me|us|two|three|\d+)\s+)*(?:cab|taxi|ride|uber|ola|auto|rickshaw|tickets?|flights?|stocks?|shares|bitcoin|crypto|insurance|subscription)\b/i,
  // "order the rows by date": ordering a list, not a delivery.
  /\border\s+(?:the|these|this|them|it|all|those)\b[^.?!]{0,40}\bby\s+(?:date|name|price|size|time|rating|number|length|alphabet\w*|value|priority|age|rank)\b/i,
  /\b(?:in\s+order|order\s+of|alphabetical(?:ly)?|numerically|sort|ascending|descending|chronological|purchase\s+order|work\s+order)\b/i,
  /\b(?:where(?:'s|\s+is)|track|tracking)\b[^.?!]{0,30}\b(?:parcel|package|shipment|delivery)\b/i,
  // Rides, tickets and stays are bookings, not orders: no site here can take them.
  /\b(?:cab|taxi|uber|ola|auto|ride|ticket|tickets|flight|flights|train|bus|hotel|table\s+for)\b/i,
  // Making it, or knowing about it, is not ordering it.
  /\b(?:recipes?|how\s+to\s+(?:make|cook)|calories|nutrition|protein\s+in)\b/i,
];

const STOP = new Set(("order reorder re get send deliver bring book me us my our the a an some something to eat for from on at with and please pls "
  + "plz can you could would will i we want like need tonight today now usual regular same as last time always before repeat "
  + "food khana khaana khane mangwa mangwao mangao manga mangwado do de lo karo kardo kar kr kuch ko se pe par hai hain wala wahi vahi "
  + "hungry starving what should shall eat one two again also just quick quickly fast order. it this that dinner lunch breakfast brunch "
  + "snack snacks meal late night evening morning afternoon swiggy zomato instamart blinkit hamesha mujhe hume humein "
  + "buy rebuy restock more another refill refills new out low all khatam khtm khatm gaya gayi gaye gya gyi raha amazon flipkart "
  + "pack packs bottle bottles box purchase dena dijiye yaar best top rated highest sabse accha achha acha badhiya naya nayi naye "
  // The words of talking, not of the thing: "but I want paneer tikka", "no, pizza instead", "actually I'd rather have dosa".
  + "but not instead rather actually also else other hmm nah nope okay yes yeah yep sure fine then maybe prefer have make give "
  + "change try how about feel would get going lets let actual really thing stuff time bhi nahi nahin haan "
  + "choose pick decide surprise whatever any anyone").split(" "));

const SLOT_WORDS: Array<[RegExp, Slot]> = [
  [/\bbreakfast|nashta|morning\b/i, "breakfast"],
  [/\blunch|afternoon\b/i, "lunch"],
  [/\bsnacks?|evening|chai\s+time\b/i, "evening"],
  [/\bdinner|tonight|raat\s+ka\b/i, "dinner"],
  [/\blate[\s-]night|midnight\b/i, "late"],
];

const FOOD_WORD = new RegExp(String.raw`\b${FOOD}\b|\b${SITE}\b|\bkhane\b|\bhungry|bh(?:oo|u)k`, "i");

/** "please", "can you", "I want to": the polite ways an order starts. */
const POLITE = String.raw`(?:please\s+|pls\s+|plz\s+|kindly\s+|(?:hey|hi|ok|okay)\s+|(?:can|could|will|would)\s+you\s+(?:please\s+)?|i\s+(?:want|need|would\s+like)\s+to\s+|i'?d\s+like\s+to\s+|i\s+wanna\s+|help\s+me\s+|let'?s\s+)`;
/** What follows "order" or "buy" when the words are about orders rather than an order: "order history", "order is late". */
const NOT_A_THING = String.raw`(?:something|anything|some\s+stuff|is|was|were|are|matters?|of|in|to|and|or|number|no|id|details?|history|status|summary|form|confirmation|list|page|value|total|it|that|this|them|button|signal|price|now|back|side)\b`;
/** What "get me" fetches when it is not a thing to deliver: words, links and facts. */
const NOT_FETCHED = String.raw`(?:(?:a|an|the|some|all)\s+)?(?:summary|list|links?|directions|weather|news|latest|updates?|details|answer|report|status|info|information|idea|overview|draft|email|reply|response|transcript|translation|quote|definition|meaning|number|address|time|schedule|recap|breakdown|sense|pictures?|photos?|images?|videos?|songs?|out|started|going|through|up|there|home|in)\b`;

/**
 * A THING NAMED TO GET, with no food word and no site: "order a phone charger", "buy running shoes under 2000", "get me a
 * yoga mat", "ek charger mangwa do". The verb has to start the words (after "please", "can you", "I want to"), so "in order
 * to", "what order did I place" and a list "in order of price" never get this far.
 */
const THING_ASK = [
  new RegExp(String.raw`^\s*${POLITE}*(?:order|buy|purchase)\s+(?:me\s+|us\s+)?(?!${NOT_A_THING})[\p{L}\p{N}]`, "iu"),
  new RegExp(String.raw`^\s*${POLITE}*get\s+(?:me|us)\s+(?!${NOT_FETCHED})[\p{L}\p{N}]`, "iu"),
  // "myntra se kurta mangwa do", "ek phone cover manga dena", "charger order karo please": the verb ends the words.
  new RegExp(String.raw`^\s*(?:\S+\s+){1,6}?(?:mang(?:wa|a)\s+(?:do|de|dijiye|dena|lo|doge|denge)|mangwa(?:o|do|de|dijiye|na)|mangao|order\s+(?:kar|kr)(?:o|do|de|na|iye|dijiye|dena)?)(?:\s+(?:please|pls|plz|yaar|na))?\s*[.!]*\s*$`, "iu"),
];

// ===================================================================== what is said after an order card

/** "no", "but", "actually", "not that": how a change of mind starts. */
const CHANGE_START = String.raw`^\s*(?:(?:no+|nah|nope|nahi|nahin|not\s+(?:that|this)(?:\s+one)?|actually|but|hmm+|wait|ok(?:ay)?|instead|rather|oh)\s*[,.!]?\s*)*`;
/** "I want", "make it", "how about": the words that put a different thing in its place. */
const CHANGE_VERB = String.raw`(?:i\s+(?:want|need|prefer|feel\s+like|would\s+(?:like|prefer|rather\s+have)|'?d\s+(?:like|love|prefer|rather\s+have))|i'?d\s+(?:like|love|prefer|rather\s+have)|give\s+me|get\s+me|make\s+it|change\s+(?:it|that)\s+to|let'?s\s+(?:do|have|get)|how\s+about|what\s+about|can\s+i\s+(?:get|have)|i'?ll\s+have|rather|order|mujhe)`;
/** What names nothing: "this", "that one", "something else". */
const VAGUE = /^(?:(?:this|that|it|these|those|the\s+other)(?:\s+one)?|one|something(?:\s+else)?|anything(?:\s+else)?|something\s+different|another(?:\s+one)?|the\s+same|ye|yeh|woh|wo)$/i;
/** What only narrows the thing already asked for: "veg", "under 300", "something spicy", "you choose". */
const NARROWS = /\b(?:non[\s-]?veg|veg(?:etarian)?|vegan|jain|egg(?:less)?|spicy|mild|less\s+spicy|light|healthy|cheap(?:er)?|budget|under|below|less\s+than|within|upto|up\s+to|quick(?:er)?|fast(?:er)?|near(?:by|\s+me)?|bigger|smaller|small|large|half|full|family|for\s+(?:\d+|two|three|four|five|six)|you\s+(?:choose|pick|decide)|surprise\s+me|any(?:thing|one)?|whatever|sweet|sugar[\s-]?free|gluten[\s-]?free|organic|halal|no\s+onion|without\s+\w+|extra\s+\w+|\d+)\b/i;

/** A change of mind, and what it names instead: the thing (empty when it names nothing, "but I want this"). */
export function changeOf(said: string): { thing: string } | null {
  const w = String(said ?? "").replace(/\s+/g, " ").trim().toLowerCase();
  const m = new RegExp(`${CHANGE_START}${CHANGE_VERB}\\s+(.*)$`, "i").exec(w)
    ?? new RegExp(`${CHANGE_START}(?:not\\s+(?:that|this)|no+|nah|nope)\\s*[,.!]\\s*(?:${CHANGE_VERB}\\s+)?(.*)$`, "i").exec(w);
  const tail = m ? m[1] : /\binstead\b/.test(w) ? w : null;
  if (tail == null) return null;
  const thing = tail.replace(/^(?:(?:can|could|will|would)\s+you\s+(?:please\s+)?)?(?:(?:order|get|send|bring)\s+(?:me\s+|us\s+)?)?/, "").replace(/\b(?:instead|please|pls|plz|this\s+time|now|then|na|yaar)\b/g, " ").replace(/^(?:to\s+(?:eat|have|order)\s+)?(?:(?:a|an|some|the)\s+)?/, "")
    .replace(/[^\p{L}\p{N} ]+/gu, " ").replace(/\s+/g, " ").trim();
  return { thing: VAGUE.test(thing) ? "" : thing };
}

const SLOT_SAID: Record<Slot, string> = { breakfast: "breakfast", lunch: "lunch", evening: "snacks", dinner: "dinner", late: "late night" };

/**
 * WHAT TO PLAN FROM, WHEN SOMETHING IS SAID RIGHT AFTER AN ORDER CARD (routes/bots/botsTalk.ts). `prev`: what they said that
 * made the card. A change of mind, or a different dish named, is a new ask that keeps the site and the meal they had said
 * ("order dinner on swiggy", then "but I want paneer tikka", is "order paneer tikka from swiggy for dinner"), never the old
 * words with the new ones run on: that was "the best biryani but paneer tikka". Words that only narrow it ("veg", "under 300",
 * "you choose") are read with the order they narrow. Anything else (a change of mind that names nothing, "but I want this";
 * a question about something else) is not an order: null, and the bot answers it.
 */
export function followUpWords(prev: string, said: string): string | null {
  const s = String(said ?? "").replace(/\s+/g, " ").trim();
  if (!s) return null;
  const change = changeOf(s);
  const thing = change ? change.thing : FOOD_WORD.test(s) && !NARROWS.test(s.replace(new RegExp(String.raw`\b${FOOD}\b`, "gi"), " ")) ? s : "";
  if (change && !thing) return null;
  if (thing) {
    // What they had said of the site and the meal carries over, unless the new words say their own.
    const p = readOrderAsk(prev), own = readOrderAsk(`order ${thing}`);
    const site = p?.site && !own?.site ? ` from ${p.site.split(".")[0]}` : "";
    const slot = p?.slot && !own?.slot ? ` for ${SLOT_SAID[p.slot]}` : "";
    return `order ${thing}${site}${slot}`;
  }
  if (s.split(" ").length <= 6 && NARROWS.test(s)) return `${prev.slice(0, 300)}. ${s}`;
  return null;
}

/** Words that ask for the best of something: research compares what the site has with what buyers say (sites/research). */
export const ASKS_FOR_BEST = /\b(?:best|top[\s-]?rated|highest[\s-]rated|compare|which\s+is\s+(?:the\s+)?best|recommend|sabse\s+(?:accha|achha|acha|badhiya|best))\b/i;

export function asksForBest(words: string): boolean {
  return ASKS_FOR_BEST.test(String(words ?? ""));
}

const esc = (v: string): string => v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The names a signed-in site goes by in words: the first label of its host and the catalog's name, lower case. */
function namesOf(site: string): string[] {
  const label = site.toLowerCase().split(".")[0] ?? "";
  const name = (catalogFor(site)?.name ?? "").toLowerCase().trim();
  return [...new Set([label, name])].filter((n) => n.length >= 3);
}

/** The signed-in site these words get it from ("from myntra", "on myntra", "myntra se"), and the words with that taken out. */
function siteNamed(lower: string, sites: readonly string[]): { site: string; rest: string } | null {
  for (const site of sites) {
    for (const name of namesOf(site)) {
      const n = esc(name).replace(/\s+/g, String.raw`\s+`);
      const re = new RegExp(String.raw`\b(?:from|on|at|via|through)\s+${n}\b|\b${n}\s+(?:se|pe|par|pr)\b`, "i");
      if (re.test(lower)) return { site, rest: lower.replace(re, " ").replace(new RegExp(String.raw`\b${n}\b`, "gi"), " ") };
    }
  }
  return null;
}

/** The ask these words make, or null when they make none. `sites`: the ones they are signed in to, heard by name. */
export function readOrderAsk(words: string, o: { sites?: readonly string[] } = {}): OrderAsk | null {
  const w = String(words ?? "").replace(/\s+/g, " ").trim();
  if (w.length < 4 || w.length > 400) return null;
  if (NOT.some((r) => r.test(w))) return null;
  const food = ASK.some((r) => r.test(w));
  const shop = SHOP_ASK.some((r) => r.test(w));
  const thing = THING_ASK.some((r) => r.test(w));
  if (!food && !shop && !thing) return null;
  const said = w.toLowerCase();
  const named = siteNamed(said, (o.sites ?? []).map((x) => x.trim().toLowerCase()).filter(Boolean));
  const lower = named?.rest.replace(/\s+/g, " ").trim() ?? said;
  // A named shop is shopping; a named food site or a food word is food; a shopping shape with no food in it is shopping.
  // Running out, and buying, are restocking: shopping even when the thing is coffee, unless a food site is named.
  const restock = /\b(?:out\s+of|running\s+(?:low|out)|khatam|khtm|khatm|restock|refills?)\b|^\s*(?:please\s+|can\s+you\s+|could\s+you\s+)?buy\b/i.test(lower);
  const kind: OrderAsk["kind"] = new RegExp(String.raw`\b${SHOP}\b`, "i").test(lower) ? "shopping"
    : new RegExp(String.raw`\b${SITE}\b`, "i").test(lower) ? "food"
    : restock ? "shopping"
    : FOOD_WORD.test(lower) ? "food"
    : shop ? "shopping" : undefined;
  const last = /\b(?:same\s+as\s+last\s+time|last\s+order|repeat|reorder|again|wahi|vahi)\b/.test(lower);
  const usual = !last && new RegExp(String.raw`\b${USUAL}\b`, "i").test(lower);
  const slot = SLOT_WORDS.find(([r]) => r.test(lower))?.[1];
  const site = named?.site ?? (/\bswiggy\b/.test(lower) ? "swiggy.com" : /\bzomato\b/.test(lower) ? "zomato.com"
    : /\bamazon\b/.test(lower) ? "amazon.in" : /\bflipkart\b/.test(lower) ? "flipkart.com" : undefined);
  // A signed-in site they named says what kind of order it is, when it is a kind that takes orders.
  const siteKind = named ? kindOf(named.site).kind : undefined;
  // "running low on rice" runs out of something; "running shoes" are a thing.
  const want = [...new Set(lower.replace(/\brunning\s+(?:low|out)\b/g, " ").replace(/[^a-z0-9ऀ-ॿ ]+/g, " ").split(" ").filter((t) => t.length >= 3 && !STOP.has(t)))].slice(0, 6);
  // A thing named with nothing that says food is a thing to buy.
  const heard: OrderAsk["kind"] = siteKind === "food" || siteKind === "shopping" ? siteKind
    : kind ?? (thing && want.length && !usual && !last ? "shopping" : undefined);
  return { usual, last, want, ...(slot && heard !== "shopping" ? { slot } : {}), ...(site ? { site } : {}), ...(heard ? { kind: heard } : {}) };
}
