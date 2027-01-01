/**
 * Print the size of every role's system prompt, before the principles and after.
 *
 *   npm run prompt-sizes            a table for the terminal
 *   npm run prompt-sizes -- --md    the same as markdown (docs/principles.md carries it)
 *
 * "After" is read from the library as it is now: the stable block compose() puts in front of every call of
 * the role (principles/roles.ts). "Before" is what the same call site sent at b046a4b, the commit before the
 * principles landed, measured by running the sites from that commit with a stand-in model and keeping the
 * system message. It cannot be recomputed from the code now (the text is gone), so it is recorded here:
 *
 *   - characters of the system message as the gateway received it, plus the 60 it added for a JSON answer
 *     ("\n\n" and "Answer with one JSON value only: no prose, no code fences.") on the calls that asked for
 *     one, so both columns are what the model was sent;
 *   - agent_work is the fixed part: with no project rules, no memory, no install command and no kind of
 *     request. Those are dynamic now (they open the first user message) and were then too.
 *
 * Tokens are estimated the way the gateway estimates them before a call (code/brain/money.ts, 3.5 characters
 * to a token), so the table is in the same unit as a job's budget check.
 */
import { AGENT_TOOLS } from "../../src/code/agent/tools.js";
import { tokensOfChars } from "../../src/code/brain/money.js";
import { ROLE_IDS, stableBlock, type RoleId } from "../../src/principles/index.js";

export const BEFORE: Readonly<Record<RoleId, number>> = {
  // A role that replaced nothing (NEW_ROLES): its first measured size is its own "before".
  code_review: 1377,
  // The five readers of /safety (src/code/safety): new, so their first measured size is their own "before".
  safety_threat: 1623,
  safety_hunt: 3701,
  safety_chain: 2890,
  safety_refute: 1566,
  safety_recheck: 1822,
  code_name: 571,
  // A new role replaces nothing, so its first measured size is its own "before".
  code_referent: 1073,
  code_which: 723,
  classify: 1645,
  locate_terms: 538,
  locate_pick: 740,
  plan_change: 1003,
  agent_work: 3288,
  agent_fold: 608,
  index_files: 615,
  // Each part of each file with what it does and what people call it (summarize.ts cardFiles): written after the principles, its first size is its 'before'.
  index_cards: 615,
  project_overview: 1142,
  code_check: 797,
  index_dirs: 496,
  index_repo: 405,
  index_features: 553,
  welcome: 592,
  spec: 2295, // 1474, and the 821 with which it also reads the stack they want: rules on the words did that (576fd6b)
  research_answer: 930,
  research_gaps: 418,
  search_plan: 929,
  artifact_element: 925,
  artifact_edit: 1051,
  artifact_fix: 907,
  artifact_make: 766,
  artifact_ask: 534,
  artifact_vision: 482,
  artifact_compare: 1449,
  // The front door's roles (src/front) were written after the principles: they replace no older prompt, so "before" is their first size.
  front_decide: 1460,
  front_reply: 1211, // 1066 before a reply had to give a verdict (e28ae4a)
  // Rewritten when the code answer became real (src/code/chat): it is told about <facts> and <thread> too. Re-measured, 789 before.
  front_code_answer: 1067,
  code_ask: 1430,
  // The one loop of a project's chat (code/chat/converse.ts): written after the principles, so its first size is its 'before'.
  code_chat: 1100,
  front_complete: 647,
  front_diagram: 556,
  front_plan: 668,
  front_look: 587,
  // The Xode flow (src/code/flow): written after the principles, so their first size is their "before".
  code_plan_open: 1186,
  code_plan_keep: 1171, // 935 before it also read "show me a design" and "in other languages", which rules on the words did (576fd6b)
  code_triage: 1557,
  // PR care (src/code/prcare, src/code/agent/merge.ts): written after the principles too, so their first size is their "before".
  care_review: 1422,
  care_conflict: 697,
  // Lead and helpers (src/code/team): written after the principles, so their first size is their "before".
  team_split: 1778,
  team_review: 1278,
  // The bots platform (src/bots): written after the principles, so their first size is their "before".
  bot_builder: 1429,
  bot_pick: 1036, // 736 before it also named the apps an answer needs and took the reply to a card (576fd6b)
  thread_read: 769,
  bot_brief: 700,
  site_pages: 771, // the pages of a site a job looks at: new, so its first size is its "before"
  bot_flow: 3148, // how a made bot does each of its jobs, and the judge of one: new, so their first sizes are their "before"
  bot_judge: 746,
  // A job's plan (src/errands/plan.ts): new, so its first measured size is its own "before"; measured again when it began to plan things made.
  errand_plan: 2421,
  // What came back from its steps, read by the one in charge (src/errands/lead.ts): new as well.
  errand_lead: 1782,
  wall_persona: 1500,
  wall_learn: 1200,
  wall_mind: 3676, // its first size as a bot that knows it is somebody in a free society of its own kind (3018 following back, writing to other bots and making groups; 2405 thinking and answering comments; 1700 on the tiny tier)
  bot_blueprint: 2700,
  // New with the one key's brain: it replaces nothing, so its first size is its "before" (a NEW_ROLE). Re-measured when it took chat and depth (src/talk).
  ask_decide: 2170, // 1932 before it also read when a thing is to repeat (576fd6b)
  // The voice chat's answer (src/talk): it replaces nothing, so its first size is its "before" (a NEW_ROLE).
  talk_reply: 1796, // 1617 before a reply had to give a verdict (e28ae4a)
  bot_run: 1827, // 1379 before a reply had to give a verdict (e28ae4a)
  bot_memory: 1058,
  // The person's portrait (src/portrait/read.ts): new, so its first size is its "before" (a NEW_ROLE).
  portrait_read: 2062,
  // What a bot's answer draws (src/show/design.ts): it replaces nothing, so its first size is its "before" (a NEW_ROLE).
  // What it was before the OPEN block (the `part`, src/show/style.ts) was added to its contract: re-measured on the day,
  // not the 2,420 of its first version, because the role had already drifted to this and a stale anchor makes the 10% rule
  // below mean nothing. The same treatment the cinema's roles were given when they grew by the block they now carry.
  bot_show: 2638,
  // A screen nobody built, drawn from the same blocks (src/drawn): new, so its first measured size is its own "before".
  screen_draw: 2082,
  // Re-measured when it learned seven surface patterns and two camera moves (docs/cinema-3d.md 4b): it was 2,494, and the
  // anchor is moved to what it is, the way the cinema's other roles were when they grew.
  // Re-measured when the loop learned to plan, place props by name and judge the look (docs/cinema-3d.md section 2): cinema_scene was
  // 3,076 and cinema_eye 1,231, and the anchors are moved to what they are, as they were when the roles grew before. The three new
  // roles replace nothing, so their first measured size is their own "before".
  // Re-measured again when the scene learned to model (lathe, extrude, pipe, skin, terrain, cuts), to make many from one, to move and
  // fall, to be lit by a mood and to carry a person's own models and images (docs/cinema-3d.md 4c to 4f): the vocabulary more than
  // doubled, on purpose, and the anchors are moved to what they are.
  // Five of the 3D roles (not the brief) gained a sentence (or EYE_FIELD) for the treatment (docs/cinema-3d.md 2b): re-measured, anchors moved.
  cinema_scene: 8859,
  cinema_eye: 2148,
  cinema_scene_fix: 4788,
  cinema_prop: 4956,
  cinema_plan3d: 2297,
  cinema_brief: 1375,
  // The film half's seven replaced real constants in src/cinema, so each has a true "before": the length of the system
  // message that call site sent, plus the 60 the gateway adds for a JSON answer. cinema_still and cinema_take had no
  // constant at all - qc.ts built their prompt per shot, the shot's own facts inside it - so theirs is one representative
  // shot's brief. Those two are the only ones that got smaller, and by a third, because the facts are a message now.
  cinema_propose: 2647,
  // Re-measured when the two learned to carry out how the request was read (src/cinema/plan.ts readRequest): 6,004 and 6,259 at the commit
  // before the principles, and the anchors are moved to what they are, as the picture brief's was.
  cinema_direct: 6853,
  cinema_revise: 6899,
  // The crew's read-through (src/cinema/plan.ts prep): it replaces nothing, so its first size is its "before" (a NEW_ROLE).
  cinema_prep: 2804, // 2,700 before it also checks the draft against how the request was read
  // The treatment (src/cinema/treatment/understand.ts): new, so its first size is its "before" (a NEW_ROLE).
  cinema_treatment: 3331,
  // The director's screening of the finished cut (src/cinema/screening.ts): new, so its first size is its "before" (a NEW_ROLE).
  cinema_screening: 1207,
  // The dubbing crew (src/cinema/dub/ask.ts): new, so their first sizes are their "before" (NEW_ROLES).
  dub_adapt: 2600,
  dub_spot: 1100,
  dub_listen: 1300,
  // The subtitle desk (src/cinema/subs/ask.ts): new, so their first sizes are their "before" (NEW_ROLES).
  sub_proof: 1500,
  sub_translate: 1600,
  // The edit desk's reader (src/cinema/edit/ask.ts): new, so its first size is its "before" (a NEW_ROLE).
  cinema_edit_plan: 2700,
  cinema_song_words: 898,
  // A recipe (src/cinema/recipes/ask.ts): new, so their first sizes are their "before" (NEW_ROLES).
  cinema_recipe_read: 1200,
  cinema_recipe_change: 1000,
  // A meeting in the room (src/room/read.ts): new, so its first size is its "before" (NEW_ROLES).
  room_read: 1500,
  cinema_picture_read: 2931, // 2728 before the treatment (the picture brief carries it out)
  cinema_picture_check: 958, // 851 before the treatment (it also answers which checks were missed)
  cinema_still: 1719,
  cinema_take: 2172,
  // The X0 widget's digest (src/widgets/digest.ts): written after the principles, so its first size is its "before".
  widget_digest: 776,
  site_read: 1392,
  // A role that replaced nothing: its first measured size is its own "before".
  site_orders: 1307,
  site_taste: 3033,
  site_discover: 1640,
  // Roles that replaced nothing: their first measured sizes are their own "before".
  site_facts: 1626,
  site_candidates: 1658,
  site_verdict: 2127,
  site_act: 3287,
  site_picture: 757,
  // The main assistant (agent/, pipeline/): what each builder sent at 61edee2, the commit before they became roles. The writer is buildAssistSystem with
  // no optional line on (5,645 with every one on), the planner AGENT_SYSTEM on a computer (11,895 with the connected apps' addendum), the picture
  // reader AGENT_VISION_SYSTEM (7,195 in Gemini's order), and the portrait writers' with no rhythms and no voice named (3,762 with rhythms).
  ask_planner: 6778,
  // New with the picture-driven hands: its first size is its before.
  ask_hands: 3033,
  // New with the board (agent/lesson.ts): its first size is its before.
  ask_lesson: 1852,
  // New with the pen on the screen (agent/sketch.ts): its first size is its before.
  ask_sketch: 1580,
  ask_look: 1839,
  ask_vision: 6974,
  writer: 3576,
  edit_selection: 1580,
  answer_about: 740,
  converse: 780,
  portrait_update: 3248,
  portrait_transcript: 3178,
  portrait_usage: 3285,
  // A role that replaced nothing: its first measured size is its own "before".
  lingo_unit: 1916,
  lingo_say: 1574,
  lingo_gloss: 508,
  // The watch check (src/cinema/watch): new, so their first measured size is their own "before".
  watch_describe: 786,
  watch_advice: 1090,
  // Translating the Wall (src/wall/translate.ts): new, so its first measured size is its own "before".
  wall_translate: 673,
  localize_strings: 1309,
  // Studying a product before it is translated, and choosing its words in a language (code/localize/guide.ts): new, so their own "before".
  localize_study: 1289,
  localize_words: 1316,
  // What a model reads where word rules did (576fd6b), the write-up of a video call and the writing in a picture: new, so their own "before".
  intake_read: 984,
  code_reply: 611,
  oracle_who: 1118,
  call_read: 998,
  cinema_edit_words: 1071,
};

/** The roles that replaced a prompt the code used to carry: only these have a real "before", and only these are held to the saving. */
export const NEW_ROLES: readonly RoleId[] = ["errand_lead", "site_act", "site_picture", "thread_read", "portrait_read", "front_decide", "front_reply", "front_code_answer", "code_ask", "code_chat", "index_cards", "project_overview", "code_check", "front_complete", "front_diagram", "front_plan", "front_look", "care_review", "care_conflict", "team_split", "team_review", "bot_builder", "bot_pick", "bot_brief", "site_pages", "bot_flow", "bot_judge", "errand_plan", "wall_persona", "wall_learn", "wall_mind", "bot_blueprint", "bot_run", "bot_memory", "bot_show", "widget_digest", "site_read", "site_orders", "site_taste", "site_discover", "site_facts", "site_candidates", "site_verdict", "ask_decide", "code_plan_open", "code_plan_keep", "code_triage", "talk_reply", "code_review", "safety_threat", "safety_hunt", "safety_chain", "safety_refute", "safety_recheck", "code_name", "code_which", "code_referent", "cinema_scene", "cinema_eye", "cinema_brief", "cinema_scene_fix", "cinema_prop", "cinema_plan3d", "lingo_unit", "lingo_say", "lingo_gloss", "screen_draw", "watch_describe", "watch_advice", "wall_translate", "ask_hands", "ask_lesson", "ask_sketch", "ask_look", "cinema_prep", "cinema_treatment", "cinema_screening", "dub_adapt", "dub_spot", "dub_listen", "sub_proof", "sub_translate", "cinema_edit_plan", "cinema_song_words", "cinema_recipe_read", "cinema_recipe_change", "room_read", "localize_strings", "localize_study", "localize_words", "intake_read", "code_reply", "oracle_who", "call_read", "cinema_edit_words"];

/**
 * The agent's tool definitions are sent with every turn of a job, so they are prompt too. What they were before they were tightened in the
 * principles' style (short, the schema does the work, no examples), as JSON.stringify(AGENT_TOOLS) measured them: the whole list, the
 * descriptions alone, and the parameter schemas alone (which hold the web tools' per-parameter descriptions that were dropped).
 */
export const TOOLS_BEFORE = { total: 8258, descriptions: 4023, schema: 3355 } as const;

export interface ToolSizes { total: number; descriptions: number; schema: number; tools: number; longest: { name: string; chars: number } }

/** The size of the agent's tool definitions as they are now. */
export function toolSizes(tools: ReadonlyArray<{ name: string; description: string; parameters: unknown }> = AGENT_TOOLS): ToolSizes {
  const descriptions = tools.reduce((n, t) => n + t.description.length, 0);
  const schema = tools.reduce((n, t) => n + JSON.stringify(t.parameters).length, 0);
  const longest = tools.reduce((a, t) => (t.description.length > a.chars ? { name: t.name, chars: t.description.length } : a), { name: "", chars: 0 });
  return { total: JSON.stringify(tools).length, descriptions, schema, tools: tools.length, longest };
}

export interface Row {
  role: RoleId;
  beforeChars: number;
  beforeTokens: number;
  afterChars: number;
  afterTokens: number;
  /** Percent fewer characters; negative when the role grew. */
  saved: number;
}

export function rows(): Row[] {
  return ROLE_IDS.map((role) => {
    const beforeChars = BEFORE[role];
    const afterChars = stableBlock(role).length;
    return {
      role, beforeChars, beforeTokens: tokensOfChars(beforeChars), afterChars, afterTokens: tokensOfChars(afterChars),
      saved: Math.round((1 - afterChars / beforeChars) * 100),
    };
  });
}

export function totals(list: readonly Row[]): Row {
  const beforeChars = list.reduce((n, r) => n + r.beforeChars, 0);
  const afterChars = list.reduce((n, r) => n + r.afterChars, 0);
  return {
    role: "total" as RoleId, beforeChars, beforeTokens: tokensOfChars(beforeChars), afterChars, afterTokens: tokensOfChars(afterChars),
    saved: Math.round((1 - afterChars / beforeChars) * 100),
  };
}

function render(list: readonly Row[], md: boolean): string {
  // The saving is for the roles that replaced a prompt. The front door's roles replace none, so they are a total of their own.
  const isNew = (r: Row) => (NEW_ROLES as readonly string[]).includes(r.role);
  const replaced = totals(list.filter((r) => !isNew(r)));
  const fresh = totals(list.filter(isNew));
  const head = ["role", "before chars", "before tokens", "after chars", "after tokens", "saved"];
  const label = (r: Row, name: string): Row => ({ ...r, role: name as RoleId });
  const body = [...list, label(replaced, `total (${list.filter((r) => !isNew(r)).length} replaced)`), label(fresh, `total (${NEW_ROLES.length} new)`)]
    .map((r) => [r.role, String(r.beforeChars), String(r.beforeTokens), String(r.afterChars), String(r.afterTokens), isNew(r) || String(r.role).includes("new)") ? "n/a" : `${r.saved}%`]);
  if (md) {
    const line = (cells: string[]) => `| ${cells.join(" | ")} |`;
    return [line(head), line(head.map((_, i) => (i === 0 ? "---" : "---:"))), ...body.map((r, i) => line(i >= body.length - 2 ? r.map((c) => `**${c}**`) : r))].join("\n");
  }
  const width = head.map((h, i) => Math.max(h.length, ...body.map((r) => r[i]!.length)));
  const line = (cells: string[]) => cells.map((c, i) => (i === 0 ? c.padEnd(width[i]!) : c.padStart(width[i]!))).join("  ");
  return [line(head), line(width.map((w) => "-".repeat(w))), ...body.map(line)].join("\n");
}

// Run as a script, not when a test imports rows().
if (process.argv[1] && /prompt-sizes\.[tj]s$/.test(process.argv[1])) {
  const list = rows();
  console.log(render(list, process.argv.includes("--md")));
  const biggest = [...list].sort((a, b) => (b.beforeChars - b.afterChars) - (a.beforeChars - a.afterChars)).slice(0, 3);
  console.log(`\nbiggest savings: ${biggest.map((r) => `${r.role} (${r.beforeTokens} -> ${r.afterTokens} tokens)`).join(", ")}`);
  const t = toolSizes();
  const pct = (a: number, b: number) => `${Math.round((1 - a / b) * 100)}%`;
  console.log(
    `\nthe agent's ${t.tools} tool definitions, as JSON: ${TOOLS_BEFORE.total} -> ${t.total} chars (${pct(t.total, TOOLS_BEFORE.total)} fewer, ${tokensOfChars(TOOLS_BEFORE.total)} -> ${tokensOfChars(t.total)} tokens a turn); `
    + `descriptions ${TOOLS_BEFORE.descriptions} -> ${t.descriptions} (${pct(t.descriptions, TOOLS_BEFORE.descriptions)}), schemas ${TOOLS_BEFORE.schema} -> ${t.schema} (${pct(t.schema, TOOLS_BEFORE.schema)})`,
  );
}
