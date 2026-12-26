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
 *   the bot's  what the rules are not sure of, which a bot reads and opens the same card for (orderTool.ts): anything turned down
 *              ("don't order anything", "something other than idli"), and a vague ask with words left over ("kuch meetha mangwao")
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
 *
 * AND THE OTHER WAY ROUND. A bot answering in Talk opens the same card itself (orderTool.ts): what it understood is written as
 * words by orderWords, which readOrderAsk reads back, so there is one planner and one way in, whoever worked out the ask.
 *
 *   readOrderAsk(words)      the ask the words make, or null
 *   orderWords(wish)         the words for an ask somebody already understood
 *   onto(base, said)         a short reply ("anything veg") read onto the order it answers
 *   carriesOn(base, said)    whether a short reply is about that order at all, as far as rules can be sure of it
 *   noPlaceIn(said)          whether a reply to "which area?" names no area ("anything veg", "leave it")
 *   thingWords / dietOf      of the words that narrow it, which name a thing and which only say veg or not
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
  /\b(?:where(?:'s|\s+is)|track|tracking|status|cancel|refund|complain|complaint|delayed|missing|wrong|deliver(?:ed|y\s+boy))\b[^.?!]{0,40}\border\b|\blate\s+order\b/i,
  // "Order is late" is about one that exists; "order late night snacks", "order a late dinner" are the hour they want it for.
  /\border\b[^.?!]{0,30}\b(?:status|tracking|cancel(?:led)?|refund|delayed|late(?![\s-]+(?:night|evening|breakfast|lunch|dinner|snacks?|bite|meal))|missing|arrive|arrived|reached|kab\s+aayega)\b/i,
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
];

const STOP = new Set(("order reorder re get send deliver bring book me us my our the a an some something to eat for from on at with and please pls "
  + "plz can you could would will i we want like need tonight today now usual regular same as last time always before repeat "
  + "food khana khaana khane mangwa mangwao mangao manga mangwado do de lo karo kardo kar kr kuch ko se pe par hai hain wala wahi vahi "
  + "hungry starving what should shall eat one two again also just quick quickly fast order. it this that dinner lunch breakfast brunch "
  + "snack snacks meal late night evening morning afternoon swiggy zomato instamart blinkit hamesha mujhe hume humein "
  + "khilao khila khilado khilana pila pilao pilado bhook bhookh bhuk bhukh lagi lag lagri rahi bahut bohot bhaut kaafi thoda jaldi phir fir bhai bhaiya bro "
  + "buy rebuy restock more another refill refills new out low all khatam khtm khatm gaya gayi gaye gya gyi raha amazon flipkart "
  + "pack packs bottle bottles box purchase dena dijiye yaar best top rated highest sabse accha achha acha badhiya naya nayi naye").split(" "));

const SLOT_WORDS: Array<[RegExp, Slot]> = [
  // First: "late night snacks" are for late at night, whatever "snacks" says on its own.
  [/\blate[\s-]night|midnight\b/i, "late"],
  [/\bbreakfast|nashta|morning\b/i, "breakfast"],
  [/\blunch|afternoon\b/i, "lunch"],
  [/\bsnacks?|evening|chai\s+time\b/i, "evening"],
  [/\bdinner|tonight|raat\s+ka\b/i, "dinner"],
];

/** Something is turned down in these words, and which thing it is takes understanding them: read by rules, "don't order anything" was an order. */
const TURNED_DOWN = /\b(?:do(?:n'?t|nt|\s+not)|not|never|no\s+more|without|except|nahi+n?|nai|(?:other|rather)\s+than|anything\s+but|apart\s+from|instead\s+of|(?:bored|tired|sick)\s+(?:of|with)|fed\s+up|(?:order|mang\w*)\s+mat|mat\s+(?:order|mang\w*|kar\w*))\b/i;
/** Nothing is named by these, so a word left over is said about it, not its name: "kuch khilao yaar" looked for the best "khilao". */
const VAGUE = /\b(?:something|anything|kuch|hungry|starving|bh(?:oo|u)kh?|what\s+(?:should|shall|can)\s+(?:i|we))\b/i;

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

/** The part of the day these words name, or nothing. */
export const slotIn = (words: string): Slot | undefined => SLOT_WORDS.find(([r]) => r.test(words))?.[1];

/** Words that ask for the best of something: research compares what the site has with what buyers say (sites/research). */
export const ASKS_FOR_BEST = /\b(?:best|top[\s-]?rated|highest[\s-]rated|compare|which\s+is\s+(?:the\s+)?best|recommend|sabse\s+(?:accha|achha|acha|badhiya|best))\b/i;

export function asksForBest(words: string): boolean {
  return ASKS_FOR_BEST.test(String(words ?? ""));
}

/** Words that want only what is open at this hour: said of the time, never part of the thing ("open shelf" is a thing). */
const OPEN_NOW = /\b(?:(?:that(?:'s|\s+is|\s+are)|still|who(?:'s|\s+is))\s+)?(?:open\s+(?:right\s+)?(?:now|late|tonight|at\s+this\s+(?:hour|time))|(?:taking|accepting)\s+orders(?:\s+(?:right\s+)?now)?|(?:still\s+)?delivering\s+(?:right\s+)?now)\b/gi;
export function asksWhatsOpen(words: string): boolean {
  return new RegExp(OPEN_NOW.source, "i").test(String(words ?? ""));
}

/** Meat, fish and egg, as a dish's name says them. */
export const MEAT = /\b(?:chicken|mutton|lamb|goat|egg|eggs|fish|prawns?|shrimp|crab|beef|pork|keema|gosht|murg|seafood)\b/i;

/** Of what narrows an order for food: words that say veg or not, and words that leave the choice to X0. Neither names a dish. */
const DIET = new Set(["veg", "vegetarian", "vegan", "jain", "nonveg", "non", "healthy", "light", "spicy"]);
const LEFT_TO_US = new Set(["choose", "anything", "whatever", "decide", "pick", "suggest"]);
/** Words that narrow an order or ask for another, and name neither a thing nor a place. */
const NARROWS = new Set(("cheap cheaper cheapest pricey else other others another different more less near nearby here location current faster quicker sooner any one ones pure only sirf make chahiye "
  + "koi bhi kuch chalega sasta sasti saste halka jaldi paas dusra doosra कुछ कोई भी चलेगा सस्ता वेज नॉनवेज").split(" "));
/** Where food comes from, and praise: part of a name beside one ("paradise restaurant"), and no dish on their own ("a good place"). */
const PLACES = new Set("restaurant restaurants place places cafe cafes dhaba outlet outlets good nice decent tasty".split(" "));

/** The words of an ask that name a thing: "biryani", never "veg", "near", "restaurant" or "anything". For a shop every word may ("light bulb"). */
export function thingWords(ask: Pick<OrderAsk, "want" | "kind">): string[] {
  return ask.kind === "shopping" ? ask.want : ask.want.filter((w) => !DIET.has(w) && !LEFT_TO_US.has(w) && !NARROWS.has(w) && !PLACES.has(w));
}

/** What to look for on a site: a thing they named with what narrows it ("veg biryani"), or nothing when they named none. */
export function searchFor(ask: Pick<OrderAsk, "want" | "kind">): string {
  return thingWords(ask).length ? ask.want.filter((w) => ask.kind === "shopping" || (!LEFT_TO_US.has(w) && !NARROWS.has(w))).join(" ") : "";
}

/** Veg, not veg, or neither said. */
export function dietOf(ask: Pick<OrderAsk, "want" | "kind">): "veg" | "nonveg" | undefined {
  if (ask.kind === "shopping") return undefined;
  const has = (...ws: string[]) => ws.some((w) => ask.want.includes(w));
  return has("nonveg", "non") ? "nonveg" : has("veg", "vegetarian", "vegan", "jain") ? "veg" : undefined;
}

const wordsIn = (said: string): string[] => said.toLowerCase().replace(/[^\p{L}\p{M}\p{N} ]+/gu, " ").split(" ").filter(Boolean);
/** A word that narrows what was asked, or says nothing of it. */
const narrows = (w: string): boolean => w.length < 3 || NARROWS.has(w) || DIET.has(w) || LEFT_TO_US.has(w) || STOP.has(w);

/** Words that turn an order down, or say it is over. */
const DOWN = new Set(("no nope nah nahi nahin mat not don dont cancel stop leave skip forget never nevermind mind bother later already ordered done anymore changed rehne rehno chhodo chodo "
  + "नहीं मत रहने दो छोड़ो बस").split(" "));
/** Words that only nod at what was shown. */
const NODS = new Set(("ok okay okey kk yes yeah yep yup sure haan han haa theek thik sahi cool great perfect awesome wow hmm lol haha fine right thanks thank you shukriya "
  + "हाँ हां ठीक अच्छा धन्यवाद").split(" "));
const AMOUNT = /^\d+k?$|^(?:under|below|within|less|than|max|budget|rupees|rupee|inr)$/, PRICE = /^(?:cheap(?:er|est)?|sast[aei]|budget|\d+k?)$/;
const DISH = new RegExp(String.raw`^${FOOD}$`, "i");

/**
 * Whether a reply to "which area should it come to?" names no area: it narrows the order, names a dish, or turns it down. The area is
 * kept for every later order, so "leave it" kept as one sends them all to a place called that. "House no 12, HSR" is still an area.
 */
export function noPlaceIn(said: string): boolean {
  const ws = wordsIn(said);
  return ws.every((w) => narrows(w) || DOWN.has(w) || NODS.has(w) || DISH.test(w));
}

const DIET_SAID = /\b(?:pure\s+)?(?:non[\s-]?)?veg(?:etarian)?\b|\bvegan\b|\bjain\b/i;
/** Veg or not, said in Hindi, as the one word everything after this reads (the search, the budget, the ranking). */
const dietInEnglish = (said: string): string => said.replace(/नॉन[\s-]*वेज|मांसाहारी|\bmansahari\b/giu, "non veg").replace(/वेज|शाकाहारी|\bshakahari\b/giu, "veg");

/**
 * WHETHER A SHORT REPLY AFTER AN ORDER IS ABOUT THAT ORDER, said only when the rules are sure: it says veg or not, leaves the choice to
 * X0, or names a part of the day or a dish they know. "Cheaper", "under 200" and "spicy" only when a thing was named and the card came
 * from comparing it on the site (`compared`), which compares again; their own orders would come back the same. Everything else is the
 * bot's to read, which can open another card: read onto the order as a dish, "no thanks", "cancel" and "near me" each came back as a
 * card for the best "thanks", "cancel" and "near". For a product any other word may be part of it ("in black"), so there only a no and
 * a nod are left to the bot.
 */
export function carriesOn(base: string, reply: string, compared = false): boolean {
  const said = dietInEnglish(reply), all = wordsIn(said);
  if (all.some((w) => DOWN.has(w))) return false;
  const ws = all.filter((w) => !NODS.has(w));
  if (!ws.length) return false;
  const ask = readOrderAsk(base);
  if (ask?.kind === "shopping") return true;
  if (ws.some((w) => DISH.test(w))) return true;
  if (!ws.every((w) => narrows(w) || PLACES.has(w) || AMOUNT.test(w))) return false;
  return DIET_SAID.test(said) || ws.some((w) => LEFT_TO_US.has(w)) || SLOT_WORDS.some(([r]) => r.test(said)) || new RegExp(String.raw`\b${USUAL}\b`, "i").test(said)
    || (compared && !!ask && thingWords(ask).length > 0 && ws.some((w) => DIET.has(w) || PRICE.test(w)));
}
/**
 * A SHORT REPLY, READ ONTO THE ORDER IT ANSWERS ("order biryani" then "veg"). The newest word on veg or not is the one that
 * counts: "veg" after "order chicken biryani" is a veg biryani, not a search for both.
 */
export function onto(base: string, reply: string): string {
  let kept = base;
  const said = dietInEnglish(reply);
  if (DIET_SAID.test(said)) {
    kept = kept.replace(new RegExp(DIET_SAID.source, "gi"), " ");
    if (!/\bnon[\s-]?veg/i.test(said)) kept = kept.replace(new RegExp(MEAT.source, "gi"), " ");
    kept = kept.replace(/\s+/g, " ").replace(/\s+([,.])/g, "$1").trim();
  }
  return `${kept.slice(0, 300)}. ${said}`;
}

/** An order somebody has already understood, in parts (orderTool.ts). */
export interface OrderWish {
  /** The dish or the product, in a few words. Nothing: they named none. */
  what?: string;
  kind: "food" | "shopping";
  /** A site they are signed in to, by its host. */
  site?: string;
  veg?: boolean;
  slot?: Slot;
  /** Compared on the site before it is shown (sites/research). */
  best?: boolean;
  /** Only what is open now. */
  open?: boolean;
}

const SLOT_SAID: Readonly<Record<Slot, string>> = { breakfast: "breakfast", lunch: "lunch", evening: "the evening", dinner: "dinner", late: "late night" };

/** The words for that order, which readOrderAsk reads back to the same one. "" when it names nothing a shop could look for. */
export function orderWords(o: OrderWish): string {
  const what = (o.what ?? "").normalize("NFKC").replace(/[^\p{L}\p{M}\p{N}₹&'.\- ]+|\.(?!\d)/gu, " ").replace(/\s+/g, " ").trim()
    .replace(/^(?:(?:please|order|buy|get|me|us|some|a|an|the|any)\s+)+/i, "").slice(0, 80).trim();
  const name = o.site ? namesOf(o.site)[0] : undefined;
  const from = name ? ` from ${name}` : "", best = o.best ? "the best " : "";
  if (o.kind === "shopping") return what ? `buy ${best}${what}${from}` : "";
  const thing = [o.veg && !DIET_SAID.test(what) ? "veg" : "", what].filter(Boolean).join(" ");
  return `order ${best}${thing}${thing && new RegExp(String.raw`\b${FOOD}\b`, "i").test(thing) ? "" : `${thing ? " " : ""}food`}`
    + `${from}${o.slot ? ` for ${SLOT_SAID[o.slot]}` : ""}${o.open ? ", open now" : ""}`;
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
  if (TURNED_DOWN.test(w) || NOT.some((r) => r.test(w))) return null;
  const food = ASK.some((r) => r.test(w));
  const shop = SHOP_ASK.some((r) => r.test(w));
  const thing = THING_ASK.some((r) => r.test(w));
  if (!food && !shop && !thing) return null;
  const said = w.toLowerCase().replace(new RegExp(OPEN_NOW.source, "gi"), " ");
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
  if (VAGUE.test(w) && thingWords({ want }).some((t) => !DISH.test(t))) return null;
  // A thing named with nothing that says food is a thing to buy; "any restaurant", "kuch veg" name no thing, and are food.
  const eat = !thingWords({ want }).length && want.some((t) => /^(?:veg|vegetarian|nonveg|restaurants?|dhaba|cafes?)$/.test(t));
  const heard: OrderAsk["kind"] = siteKind === "food" || siteKind === "shopping" ? siteKind
    : kind ?? (thing && want.length && !usual && !last ? (eat ? "food" : "shopping") : undefined);
  return { usual, last, want, ...(slot && heard !== "shopping" ? { slot } : {}), ...(site ? { site } : {}), ...(heard ? { kind: heard } : {}) };
}
