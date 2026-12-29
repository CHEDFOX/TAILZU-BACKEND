/**
 * WHERE A BOT LOOKS FOR EACH KIND OF THING, IN A FEW LINES (docs/bots.md section 3).
 *
 *   lookLines({ tools, has, apps }) -> string[]
 *
 * A bot is handed its tools and its fences and left to work out which of them holds the answer. Mostly it does. When
 * it does not, it answers from what it remembers of the world instead of from what it was given, which is the mistake
 * that reads as confidence: a price from last year, an order nobody placed, a meeting that was never in the calendar.
 * So each turn it is told, in one short line for each source it REALLY has on this turn, which kind of question that
 * source answers, nearest first: what is already in front of it, then the person's own things, then the world.
 * The last lines are the rules the rest serve: what is in none of them is said to be missing, never filled in; and what a tool can do
 * is done, never handed back as words for the person to say (Talk's bot once told them to type "order ..." to see a card it could open).
 *
 * Lines, never examples (principles/library.ts says why), built from the tool names and the fences of this one turn, so
 * a source the bot does not have is never named. It rides in <bot>, after the stable block, and costs a few dozen tokens.
 *
 * Pure.
 */

export interface LookInput {
  /** The names of the tools offered this turn (tools.ts). */
  tools: readonly string[];
  has: { memory?: boolean; history?: boolean; earlier?: boolean; attached?: boolean; pictures?: boolean; files?: boolean; digest?: boolean; reach?: boolean };
  /** The connected apps whose tools are offered, by name. */
  apps?: readonly string[];
}

/** What the prompt shows of these lines, the last one included (prompt.ts cuts the list at 10 and a line at 160 characters). */
const LINES_MAX = 10;

export function lookLines(i: LookInput): string[] {
  const t = new Set(i.tools);
  const any = (...names: string[]) => names.filter((n) => t.has(n));
  const out: string[] = [];
  if (i.has.attached) out.push("what they just sent: the attachment block");
  if (i.has.pictures) out.push("the pictures with this message: look at them again for each question, and say so when one does not show it");
  if (i.has.history) out.push("what this talk is about: the history block");
  if (i.has.earlier) out.push("what was said before that: the earlier block, numbered, oldest first");
  if (i.has.memory) out.push("who they are and what they like: the memory block");
  if (i.has.files) out.push(`their documents: the knowledge block${t.has("search_knowledge") ? ", then search_knowledge" : ""}`);
  if (i.has.digest) out.push("their own mail, meetings, course or films: the lines in the knowledge block");
  const apps = (i.apps ?? []).slice(0, 6);
  if (apps.length) out.push(`their own things in ${apps.join(", ")}: that app's tools, read before any change`);
  const sites = any("site_orders", "site_places", "site_about", "site_watch");
  if (sites.length) out.push(`orders, parcels, bills and where each page is on sites they are signed in to: ${sites.join(", ")}${i.has.reach ? ", and the knowledge block" : ""}`);
  const made = i.tools.filter((n) => /^(?:rows?|table|record|made)_/.test(n));
  if (made.length) out.push("what you keep for them: your own tables' tools");
  const live = any("weather", "currency_convert", "flights_search", "hotels_search");
  if (live.length) out.push(`weather, money, flights and stays: ${live.join(", ")}, never from memory`);
  if (t.has("book_find")) out.push("money between them and others, things lent, dates, promises, what they said of someone: their book (book_find), exact, never from memory");
  if (t.has("order_options")) out.push("food or a thing to buy, what they could get, what is open now: order_options, right away with what you know, and again with `avoid` for something else");
  if (t.has("site_connect")) out.push("anything to get done on a site they are not signed in to: site_connect at once, never asking which one they use");
  if (t.has("make_file")) out.push("a document, a spreadsheet or slides to open, print or send: make_file");
  if (t.has("draw_3d")) out.push("a thing to see from all sides, or how one works inside: draw_3d");
  if (t.has("make_picture")) out.push("a picture they ask for: make_picture");
  if (t.has("make_media")) out.push("a video, a song, or a change to the picture, video or song in this talk: make_media");
  if (t.has("make_recipe")) out.push("something they made before and kept as a recipe, made again: make_recipe");
  if (t.has("code_ask")) out.push("their project's code: code_ask");
  const web = any("web_search", "read_page", "research");
  if (web.length) {
    out.push(`anything that changes or that you are not sure of: ${web.join(", then ")}`);
    out.push("a result that misses what they asked: search again in other words, and open the best page before you judge");
  }
  if (!out.length) return [];
  const rules = [
    ...(i.tools.length ? ["anything a tool of yours can do: do it now and show it, and never tell them words to say or type to get it"] : []),
    "in none of these: a thing of theirs, say you cannot see it and never fill it in; anything else, answer from what you know and say it is that",
  ];
  // The world's lines are kept whatever else there is: the ones that go first are those the fences themselves already say.
  return [...out.slice(-(LINES_MAX - rules.length)), ...rules];
}
