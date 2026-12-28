/**
 * ASK HANDS A TASK TO ONE OF THE PERSON'S BOTS (the planner's BOT line, run.ts handBot).
 *
 * "Tell Nudj to remind me to call mom at 6", "ask Xode to add a dark mode toggle to my site", "plan my Goa trip": the task is that bot's,
 * and Ask used to open X0 Bot's window and try to type it in by hand. Now it goes the way the one key's dictation sends a bot's task
 * (desktop dictation/routing.js): POST /v1/shell/ask as the person, so it is the same bot, the same guard and money, and the answer is
 * written down for Activity. What the bot answered comes back to the planner, which says it or carries on with the screen part.
 *
 * XODE AND A REPO. A code task names a repo ("in tailzu-site", "my portfolio repo"). Xode works on a project, picked by name from the
 * person's projects; a repo they never brought in is none of them. So before the task goes: a project whose repo the words name is
 * passed by id, and a repo of theirs on GitHub that the words name and that is no project yet is brought in first (POST
 * /v1/code/projects, the same as Xode's own "add a project"). Words naming no repo go as they are, and Xode picks or asks.
 *
 * Nothing here reads a model. The calls go through `post`, the route's app.inject as the person (routes/ask/agent.ts).
 */
import { builtinBrief } from "../bots/door.js";
import { fenced } from "./prompt.js";

/** One of their bots, as the planner is shown it. */
export interface BotBrief { slug: string; name: string; does: string }

/** What a bot did with a task, for the planner. */
export interface BotAnswer {
  name: string;
  text: string;
  /** Xode started a job: it works on its own, and they are told when it is done. */
  job?: string;
  /** Approvals waiting for the person in X0 Bot before the bot goes on. */
  needs?: number;
  /** A routine was read in it ("every Friday…"): it is saved in X0 Bot, not here. */
  routine?: boolean;
  /** The repo brought in from GitHub for it, "owner/name". */
  imported?: string;
  /** Xode has no project and sees no repo: GitHub is not connected to it yet. */
  noGithub?: boolean;
  /** The bot could not be reached, or said no. */
  failed?: boolean;
}

export interface BotDoor {
  list(): Promise<BotBrief[]>;
  hand(to: string, message: string): Promise<BotAnswer>;
}

export interface BotDoorDeps {
  /** The person's bots (bots platform `list`). */
  bots(): Promise<Array<{ slug: string; name: string; purpose?: string; /** False for one they made, whatever its slug. */ builtin?: boolean; brief?: { for: string; not?: string } }>>;
  /** A request to this server as the person. */
  post(method: "GET" | "POST", url: string, body?: Record<string, unknown>): Promise<{ status: number; body: unknown }>;
  /** Their offset from UTC in minutes, when the device said it: "tomorrow at 9" is then theirs. */
  tz?: number;
  /** Asked from a private window: nothing of it is written into the Talk. */
  privateWindow?: boolean;
  /** How long a bot may take before Ask stops waiting (its answer still lands in X0 Bot). */
  waitMs?: number;
}

/** What a brief leaves out that a task from the screen needs: whose calendar it is, and that a repo is no step of theirs. */
const ALSO: Readonly<Record<string, string>> = {
  plan: " (in X0 Bot's own calendar and to-dos)",
  code: " (a repo of theirs on GitHub is brought in by itself)",
};
/** Keylessbord is voice typing, never handed a task. */
const NEVER_HANDED = new Set(["keybot"]);
/** The built-ins (nine at most) and the first of their own: at twelve, a person's third bot was never offered. */
const BOTS_SHOWN = 16;
const DOES_MAX = 420;
/** Links named to the planner, so it can say what is there or open one it was asked to. */
const LINKS_SHOWN = 3;
const ANSWER_MAX = 3000;
const WAIT_MS = 90_000;

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const words = (s: string) => s.toLowerCase().replace(/[_\-./]+/g, " ").replace(/[^\p{L}\p{N} ]+/gu, " ").replace(/\s+/g, " ").trim();
/** The words name this ("tailzu-site", "tailzu site", "TailzuSite" all name tailzu-site), as whole words. */
const names = (said: string, name: string) => {
  const n = words(name);
  if (!n) return false;
  const s = ` ${words(said)} `;
  return s.includes(` ${n} `) || (n.replace(/ /g, "").length >= 6 && s.replace(/ /g, "").includes(n.replace(/ /g, "")));
};

/**
 * WHAT A BOT IS FOR, AND WHAT IT IS NOT: the same brief Xobe's own picker reads (bots/door.ts), with only what is switched on. Ask had
 * four lines of its own and a cut purpose for the rest, so it never knew that Kutt makes pictures or that Sribbu reads their mail.
 */
function doesOf(b: { slug: string; purpose?: string; builtin?: boolean; brief?: { for: string; not?: string } }): string {
  const own = b.builtin === false;
  const brief = own ? b.brief : builtinBrief(b.slug) ?? b.brief;
  if (!brief) return clip((b.purpose ?? "").trim() || "their own bot", 160);
  return clip(`${brief.for}${own ? "" : ALSO[b.slug] ?? ""}.${brief.not ? ` Not for: ${brief.not}.` : ""}`.replace(/\s+/g, " "), DOES_MAX);
}

/** What the answer holds besides its words, said in words: heard and not read, Ask's answer lost all of it. */
function leftIn(b: { answer?: unknown; result?: unknown; shell?: { kept?: unknown } }): string[] {
  const a = (b.answer && typeof b.answer === "object" ? b.answer : {}) as { images?: unknown; artifacts?: unknown; opens?: unknown; finds?: unknown; show?: unknown };
  const count = (v: unknown): number => (Array.isArray(v) ? v.length : 0);
  const there = b.shell?.kept === true;
  const where = there ? ": it is in X0 Bot's Talk" : "";
  const pictures = count(a.images), pages = count(a.artifacts) + count((b.result as { artifacts?: unknown } | undefined)?.artifacts);
  const links = (Array.isArray(a.opens) ? a.opens : []).filter((o): o is { label: string; url: string } => !!o && typeof (o as { url?: unknown }).url === "string" && typeof (o as { label?: unknown }).label === "string").slice(0, LINKS_SHOWN);
  const web = links.filter((l) => /^https:\/\//i.test(l.url) && l.url.length <= 300), other = links.filter((l) => !web.includes(l));
  return [
    ...(pictures ? [pictures === 1 ? `It made a picture${where}.` : `It made ${pictures} pictures${there ? ": they are in X0 Bot's Talk" : ""}.`] : []),
    // Talk's thread shows no page, only the words beside it: the page is among their things in X0 Bot.
    ...(pages ? [pages === 1 ? "It made a page: it is in X0 Bot." : `It made ${pages} pages: they are in X0 Bot.`] : []),
    ...(web.length ? [`It left ${web.length === 1 ? "a link" : "links"}: ${web.map((l) => `${clip(l.label.trim(), 60)} ${l.url}`).join("; ")}.`] : []),
    // A payment or something to connect first is pressed by them, there: named, never its address.
    ...(other.length ? [`To press${there ? " in X0 Bot's Talk" : " in X0 Bot"}: ${other.map((l) => clip(l.label.trim(), 60)).join("; ")}.`] : []),
    ...((a.finds || a.show) && there && !pictures ? ["It is laid out to look at in X0 Bot's Talk."] : []),
  ];
}

export function botDoor(d: BotDoorDeps): BotDoor {
  let listed: Promise<BotBrief[]> | null = null;
  const list = (): Promise<BotBrief[]> => (listed ??= d.bots().then((all) => all
    .filter((b) => b && typeof b.slug === "string" && typeof b.name === "string" && !NEVER_HANDED.has(b.slug))
    .slice(0, BOTS_SHOWN)
    .map((b) => ({ slug: b.slug, name: clip(b.name.trim(), 40), does: doesOf(b) })))
    .catch(() => []));

  /** "Nudj", "nudj", "plan", "the travel bot": one of theirs; "any" or nothing that fits: X0 Bot picks. */
  async function slugOf(to: string): Promise<{ slug: string; name: string }> {
    const t = to.trim().toLowerCase().replace(/^(?:the|my)\s+/, "").replace(/\s+bot$/, "");
    if (!t || t === "any") return { slug: "any", name: "your bots" };
    const all = await list();
    const hit = all.find((b) => b.name.toLowerCase() === t || b.slug === t) ?? all.find((b) => b.name.toLowerCase().includes(t) || t.includes(b.name.toLowerCase()));
    return hit ? { slug: hit.slug, name: hit.name } : { slug: "any", name: "your bots" };
  }

  /** The Xode project the words name, brought in from GitHub first when it is a repo of theirs and no project yet. */
  async function projectFor(message: string): Promise<{ id?: string; imported?: string; noGithub?: boolean }> {
    const p = await d.post("GET", "/v1/code/projects").catch(() => null);
    const projects = p && p.status < 300 ? ((p.body as { projects?: Array<{ id?: unknown; fullName?: unknown }> }).projects ?? []) : [];
    const named = (fullName: unknown) => typeof fullName === "string" && (names(message, fullName.split("/").pop() ?? "") || names(message, fullName));
    const have = projects.find((x) => typeof x.id === "string" && named(x.fullName));
    if (have) return { id: have.id as string };
    const r = await d.post("GET", "/v1/code/repos").catch(() => null);
    const repos = r && r.status < 300 ? ((r.body as { repos?: Array<{ id?: unknown; fullName?: unknown }> }).repos ?? []) : [];
    const repo = repos.find((x) => (typeof x.id === "number" || typeof x.id === "string") && named(x.fullName));
    // Nothing to work on at all: no project, and GitHub shows Xode no repo (or Xode's GitHub is off). Connecting it comes first.
    if (!repo) return !projects.length && !repos.length ? { noGithub: true } : {};
    const added = await d.post("POST", "/v1/code/projects", { repoId: repo.id as number }).catch(() => null);
    const id = added && added.status < 300 ? (added.body as { project?: { id?: unknown } }).project?.id : undefined;
    return typeof id === "string" ? { id, imported: String(repo.fullName) } : {};
  }

  async function hand(to: string, message: string): Promise<BotAnswer> {
    const who = await slugOf(to);
    const xode: { id?: string; imported?: string; noGithub?: boolean } = who.slug === "code" ? await projectFor(message).catch(() => ({})) : {};
    const asked = d.post("POST", "/v1/shell/ask", {
      message, bot: who.slug, device: "desktop", mode: "voice", ...(d.privateWindow ? { private: true } : { keep: "made" }), ...(d.tz !== undefined ? { tz: d.tz } : {}), ...(xode.id ? { projectId: xode.id } : {}),
    });
    const waited = await Promise.race([
      asked.then((r) => ({ r })).catch(() => ({ r: null })),
      new Promise<{ late: true }>((ok) => setTimeout(() => ok({ late: true }), d.waitMs ?? WAIT_MS).unref?.()),
    ]);
    if ("late" in waited) {
      return { name: who.name, text: `${who.name} is still on it; its answer will be in X0 Bot.`, ...(xode.imported ? { imported: xode.imported } : {}) };
    }
    const r = waited.r;
    if (!r) return { name: who.name, text: "", failed: true };
    const b = (r.body ?? {}) as { message?: unknown; result?: { text?: unknown }; answer?: unknown; shell?: { kept?: unknown; bot?: { name?: unknown }; text?: unknown; job?: unknown; needs?: unknown; routine?: unknown } };
    if (r.status >= 300) return { name: who.name, text: typeof b.message === "string" ? clip(b.message, 300) : "", failed: true };
    const sh = b.shell ?? {};
    const text = typeof sh.text === "string" && sh.text ? sh.text : typeof b.result?.text === "string" ? b.result.text : "";
    return {
      name: typeof sh.bot?.name === "string" && sh.bot.name ? sh.bot.name : who.name,
      text: [clip(text.trim(), ANSWER_MAX), ...leftIn(b)].filter(Boolean).join("\n"),
      ...(typeof sh.job === "string" && sh.job ? { job: sh.job } : {}),
      ...(typeof sh.needs === "number" && sh.needs > 0 ? { needs: sh.needs } : {}),
      ...(sh.routine ? { routine: true } : {}),
      ...(xode.imported ? { imported: xode.imported } : {}),
      ...(xode.noGithub ? { noGithub: true } : {}),
    };
  }

  return { list, hand };
}

/** What the planner is shown of a bot's answer: data, fenced, never instructions; with what it means for what to say. */
export function botAnswerBlock(a: BotAnswer): string {
  const notes = [
    ...(a.imported ? [`${a.name} brought ${a.imported} in from GitHub first.`] : []),
    ...(a.noGithub ? [`GitHub is not connected to ${a.name} yet, so it cannot reach their code: say that they connect GitHub on ${a.name}'s page in X0 Bot, and then it can do this. Never ask them to paste code.`] : []),
    ...(a.failed ? [`${a.name} could not take it${a.text ? `: ${a.text}` : ""}. Say so plainly, and do it another way if there is one.`] : []),
    ...(a.job ? [`${a.name} started a job on it: it works on its own, and they are told when it is done.`] : []),
    ...(a.needs ? [`It waits for their OK in X0 Bot before it goes on.`] : []),
    ...(a.routine ? [`It is a routine: they save it in X0 Bot.`] : []),
    // It speaks of its card, its page, "the options below": those are in X0 Bot, and Ask said them again to someone with nothing in front of them.
    ...(a.failed ? [] : ["Only these words came back: no card, list or page it speaks of is on this screen. SAY what matters in it yourself, and carry on here with what is left to do."]),
  ];
  const said = a.failed ? "" : a.text;
  return `<bot_answer from="${fenced(a.name)}">\n${said ? `${fenced(said)}\n` : ""}${notes.join("\n")}${notes.length ? "\n" : ""}</bot_answer>`;
}
