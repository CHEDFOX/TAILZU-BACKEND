/**
 * THE PIECES A BOT RUNS ON, AS SMALL SEAMS: THE CONNECTED APPS, THE FILES, THE ARTIFACT CORE, THE CODE BOT'S ANSWERS AND THE WEB.
 *
 * A bot reuses what Tailzu already has and builds none of it again. Each seam is the least a bot needs of the thing behind it, so the server
 * hands in the real one (connectorsPort over connectors/, mediaPort over media/, ...) and the tests hand in a fake.
 *
 *   BotConnectors  the person's connected apps: what is on offer, whether each is connected, an app's tools, and one tool call. The call goes through
 *                  connectors/tasks.ts use(): the SAME permission tiers as the assistant's (read runs; a change asks the owner the first time, and runs
 *                  by itself only after they said yes to that kind of change, or set it to Allow on an app they added), the same audit, the same card.
 */
import type { SitePage } from "../sites/open.js";
import type { PlanTalk } from "../botsBots/planTalk.js";
import type { TripPort } from "../botsBots/tripTool.js";
import type { MakeAsk, MakeTarget } from "../botsBots/makeAsk.js";
import type { MadePort } from "./blueprint/tools.js";
import type { Artifacts } from "../artifacts/index.js";
import type { ConnectorDef } from "../connectors/catalog.js";
import type { Connectors } from "../connectors/index.js";
import type { UseOutcome } from "../connectors/tasks.js";
import type { Background } from "../connectors/background.js";
import type { LingoWords } from "../lingo/tool.js";
import type { WebToolDeps, WebTools } from "../code/webTools.js";
import type { KnowledgeMedia } from "./knowledge.js";
import type { Everyday } from "../everyday/index.js";
import type { Discover } from "../discover/index.js";
import type { Book } from "../book/index.js";
import type { OfficePort } from "../office/tool.js";
import type { LinkMedia } from "../media/fromLink.js";

export interface ConnectorToolInfo {
  name: string;
  description?: string;
  inputSchema: Record<string, unknown>;
}

export type ConnectorStatus = "connected" | "not_connected" | "unavailable";

export interface BotConnectors {
  /** The apps on offer to this person, for the maker to choose from. */
  catalog(userId: string): Promise<Array<{ id: string; name: string; oneLine: string; connected: boolean }>>;
  /** Each id with its name and whether this person has it connected. An id Tailzu does not have is "unavailable". */
  status(userId: string, ids: readonly string[]): Promise<Array<{ id: string; name: string; status: ConnectorStatus }>>;
  /** The tools the person's app offers a bot (the app's own tool list, cleaned; for an app added by link, only the ones switched on). */
  tools(userId: string, id: string): Promise<ConnectorToolInfo[]>;
  /** One tool call, through the permission tiers. */
  /** `widget`: the bot's own short words for a change it asks a yes for (x0_widget, tools.ts), checked where the approval is made. */
  use(userId: string, runId: string, said: string, line: { connector: string; tool: string; args: Record<string, unknown> }, opts: { allowWrite: boolean; asked?: string; widget?: unknown; background?: Background }): Promise<UseOutcome>;
  /** The request ended: the task it made, if any, is closed (a change still waiting for a yes stays waiting). */
  settle(userId: string, runId: string, ending: "done" | "error"): Promise<void>;
}

/** What Xode can say about a person's project: a question, answered from the project's index. */
export type CodeAsk = (a: { userId: string; projectId: string; question: string; maxPaise: number; signal?: AbortSignal }) => Promise<{ text: string; paise: number }>;

export interface BotPorts {
  connectors?: BotConnectors | null;
  media?: KnowledgeMedia | null;
  artifacts?: Pick<Artifacts, "service"> | null;
  code?: CodeAsk | null;
  /** makeWebTools, or a stand-in. */
  web?: (d: WebToolDeps) => WebTools;
  /** A link to a video, a sound, a picture or a file, read for the bot through read_page (media/fromLink.ts). Absent, or null: pages only. */
  links?: LinkMedia | null;
  /** The everyday tools (src/everyday): flights, hotels, currency, weather, with no sign-in of the person's. */
  everyday?: Everyday | null;
  /** Places worth keeping (src/discover): our own written catalogue, behind Nomaz's ideas. */
  discover?: Discover | null;
  /** Babbl's course (src/lingo): the one thing its chat can do besides talk — write down a word they reached for. */
  lingo?: LingoWords | null;
  /**
   * The sites the person signed in to (src/sites, docs/sites.md), asked for at each run because the server builds them after
   * the bots. READ ONLY, as the sites are: what they are signed in to, what is being watched and its latest card, and
   * watching one more page. Nothing here presses, types or pays. Absent, or null: no sites.
   */
  sites?: () => BotSites | null;
  /** The person's book (src/book): what they told their own built-in bots to keep, found and kept by the book tools. Null when BOOK is off. */
  book?: Book | null;
  /**
   * The picture engine (cinema/service.ts picture), asked for at each run because the server builds it after the bots. The
   * make_picture tool is the cinema bot's and Talk's. Absent, or null: no picture tool.
   */
  pictures?: () => PicturePort | null;
  /** Kutt: what they want made, read from the talk (cinema/propose.ts), for the card that starts it. Null: a picture, nothing yet, or films off. */
  idea?: (userId: string, turns: ReadonlyArray<{ role: "me" | "bot"; text: string }>) => Promise<{ kind: "film" | "scene"; concept: string; seconds: number; aspect: string } | null>;
  /** Keylessbord: how this person writes (personality/voice.ts), or "". */
  voice?: (userId: string) => Promise<string>;
  /** Nudj: its page's one box (botsBots/planTalk.ts), as its plan_box tool in Talk. */
  plan?: PlanTalk | null;
  /** Nomaz: the trip kept on its page (botsBots/tripTool.ts). */
  trips?: TripPort | null;
  /** Videos, songs and changes to what is in the talk (src/cinema/make.ts), for the make_media tool in Talk's runs. Absent, or null: no such tool. */
  makes?: () => MakePort | null;
  /** Their recipes, for the make_recipe tool: Talk's and the cinema bot's. Absent, or null: no such tool. */
  recipes?: () => RecipePort | null;
  /** Word, Excel and PowerPoint files (src/office), for the make_file tool. Null where files cannot be kept: no such tool. */
  office?: OfficePort | null;
  /** The thing in the person's talk that "it" means now, or null (botsBots/makeAsk.ts makeTarget over their thread). */
  makeTarget?: (userId: string, sent: readonly { id: string; name: string; mime: string }[]) => Promise<MakeTarget | null>;
  /** A made bot's blueprint at work (src/bots/blueprint): its rows, changing itself, steps on a site. Absent: no blueprint tools. */
  made?: MadePort | null;
}

/** What was started, as a mark for the turn that draws it, and a line to say. */
export interface Making { ref: string; say: string }

/** Making and changing things from the talk. Its refusals carry a `status` and a message written for a person. */
export interface MakePort {
  /** Whether this kind of thing can be made here now. */
  can(what: "film" | "edit"): boolean;
  make(userId: string, ask: MakeAsk, target: MakeTarget | null, files: readonly string[]): Promise<Making>;
}

/** Their recipes: something made once, made again with a few things different (src/cinema/recipes). */
export interface RecipePort {
  /** Their names, last used first. Empty while there are none, and then no bot is told of them. */
  names(userId: string): Promise<string[]>;
  /** `files`: sent with the message. `target`: the thing in the talk it is about. A picture is handed back made; anything else is started. */
  make(userId: string, o: { name: string; change: string; files: readonly string[]; target: MakeTarget | null }): Promise<Making & { image?: { id: string; type: string; note: string | null } }>;
}

/** One picture from the words, with the person's photos as references. Its refusals carry a `status` and a message written for a person. */
export interface PicturePort {
  make(userId: string, o: { words: string; photoIds: string[] }): Promise<{ id: string; type: string; note: string | null }>;
}

/** A person's signed-in sites, as a bot sees them (read only). */
export interface BotSites {
  /** Which sites, and nothing else read: what Ask is told at each run (agent/sites.ts). */
  logins(userId: string): Promise<Array<{ site: string; needsSignIn?: boolean }>>;
  snapshot(userId: string): Promise<{
    logins: Array<{ site: string; who?: string; accounts?: Array<{ id: string; who: string; using: boolean }>; onPhone?: boolean; needsSignIn?: boolean; places?: Array<{ kind: string; label: string; url: string }> }>;
    watches: Array<{ id: string; site: string; label: string; state: string; card?: { title: string; line: string; detail?: string; done?: boolean }; readAt?: number }>;
    /** What their orders on a food site say about them (src/sites/history/portrait.ts portraitLines). Words a site wrote: data. */
    habits?: string[];
  }>;
  watch(userId: string, url: string, label: string): Promise<{ id: string; site: string; label: string }>;
  /**
   * THEIR ORDERS, as X0 read them from each site's own orders page (src/sites/history service ordersFor): newest first, one
   * line an order. `site`: that site only; `search`: orders whose place, area, items or date hold those words. Absent: no
   * history here. Words a site wrote: data.
   */
  orders?(userId: string, o: { site?: string; search?: string; limit?: number }): Promise<SiteOrders[]>;
  /**
   * READ THEIR ORDERS ON A SITE NOW, because they asked (src/sites/service.ts readOrdersNow): `reading` (held on the server,
   * read in a moment), `phone` (held on their phone, read the next time the app is open), `none` (no orders page found on
   * the site), `signed_out`.
   */
  readNow?(userId: string, site: string): Promise<"reading" | "phone" | "none" | "signed_out">;
  /**
   * WHAT X0 KNOWS OF EACH SITE THEY ARE SIGNED IN TO (src/sites/dossier): what the site is for, where it delivers to for
   * them, how they can pay there, what they saved and have in the cart, and what X0 can do there. Words a site wrote: data.
   */
  about?(userId: string): Promise<SiteAbout[]>;
  /**
   * A THING TO DO ON A SITE THEY ARE SIGNED IN TO (src/sites/act), sealed for the button under the bot's answer: X0 does it on their
   * phone, step by step, once they tap. Nothing has been done when this returns. `next`: what to do after it, on other sites, in order.
   */
  act?(userId: string, o: { site: string; task: string; account?: string; next?: Array<{ site: string; task: string; account?: string }>; bot: { slug: string; name: string } }): { url: string; name: string } | { error: string };
  /** One page of a site they are signed in to, read as them now (src/sites/open.ts): for a bot they made, on the sites they gave it. */
  open?(userId: string, site: string, url?: string): Promise<SitePage>;
}

/** One signed-in site, as a bot is told it. */
export interface SiteAbout {
  site: string;
  name: string;
  /** What it is for, in a word ("food", "grocery", "fashion"), or "unknown" until its home page was read. */
  category: string;
  /** "Home · Koramangala, Bengaluru": the area only, never a street line. */
  deliversTo?: string;
  /** The ways to pay the site showed ("cod", "upi", "card"…). Never a number. */
  pays?: string[];
  /** A few things on their wishlist and in their cart, by name. */
  saved?: string[];
  cart?: string[];
  /** X0 can search this site and compare what it offers with what buyers say (src/sites/research). */
  canSearch: boolean;
  /** X0 can fill a cart there and take an order to checkout (history/kinds.ts cart). */
  canOrder: boolean;
  /** When it was last looked at, epoch ms. */
  readAt?: number;
}

/** One site's orders, as a bot is told them. */
export interface SiteOrders {
  site: string;
  name: string;
  /** How many orders are kept for it altogether, whatever `lines` shows. */
  count: number;
  /** One line an order, newest first (src/sites/history/portrait.ts orderLine). */
  lines: string[];
  readAt?: number;
  /** How the last read went: learned, same, signed_out, failed (0122). */
  outcome?: string;
}

/** The connectors the server has, as a bot sees them. */
export function connectorsPort(c: Connectors): BotConnectors {
  const connectedIn = async (userId: string, def: ConnectorDef): Promise<boolean> => {
    // An app that needs no permission (a hand-off) is always there; the others need a sign-in on record.
    if (def.auth === "none") return true;
    return !!(await c.store.getConnection(userId, def.id))?.tokensEnc;
  };
  return {
    async catalog(userId) {
      const own = await c.hub.customApps(userId).catch(() => [] as ConnectorDef[]);
      const out: Array<{ id: string; name: string; oneLine: string; connected: boolean }> = [];
      for (const def of [...c.hub.catalog, ...own]) {
        if (def.hidden || def.kind === "device") continue;
        out.push({ id: def.id, name: def.name, oneLine: def.oneLine, connected: await connectedIn(userId, def) });
      }
      return out;
    },
    async status(userId, ids) {
      const out: Array<{ id: string; name: string; status: ConnectorStatus }> = [];
      for (const id of ids) {
        const def = await c.hub.resolve(userId, id).catch(() => undefined);
        if (!def || def.kind === "device") out.push({ id, name: id, status: "unavailable" });
        else out.push({ id, name: def.name, status: (await connectedIn(userId, def)) ? "connected" : "not_connected" });
      }
      return out;
    },
    async tools(userId, id) {
      const tools = await c.hub.tools(userId, id);
      return tools.map((t) => ({ name: t.name, ...(t.description ? { description: t.description } : {}), inputSchema: t.inputSchema as Record<string, unknown> }));
    },
    use: (userId, runId, said, line, opts) => c.tasks.use(userId, runId, said, line, opts),
    settle: (userId, runId, ending) => c.tasks.settle(userId, runId, ending),
  };
}
