/**
 * EVERY SENTENCE A PERSON READS IN /safety (docs/code-safety.md): the page, a finding, what was read and what was not, and what each refusal says.
 *
 * Kept in one place because the sentences are the promise. Three rules hold in all of them:
 *   WHAT WAS NOT LOOKED AT IS SAID   every result has its coverage line, every reason a file was left out has a sentence, and a file of the
 *                                    program that could not be read is named and never folded into a number
 *   HOW SURE WE ARE IS SAID          "Confirmed" says what confirmed it, "Likely" says what it rests on
 *   NEVER A CLAIM ABOUT THE PROJECT  a check finds things or finds nothing in what it read. It never says a project is all right
 * Minutes and shares of the month, never an amount of money.
 *
 * Pure: values in, words out.
 */
import type { Confidence, FindingStatus, Gap, GapCode, NaCode, SafetyFinding, UnreadCode } from "./types.js";

/** "1 file", "1,204 files". */
export const many = (n: number, one: string, more = `${one}s`): string => `${n.toLocaleString("en-US")} ${n === 1 ? one : more}`;
const num = (n: number): string => n.toLocaleString("en-US");
const upper = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
/** A sentence with one full stop at its end. */
const stop = (s: string): string => (/[.!?…]$/.test(s.trim()) ? s.trim() : `${s.trim()}.`);
/** "a", "a and b", "a, b and c". */
export const listed = (l: readonly string[]): string => (l.length < 2 ? l.join("") : `${l.slice(0, -1).join(", ")} and ${l[l.length - 1]}`);

// ---------------------------------------------------- what its jobs are called

/** The task of a check, in the person's list of jobs. */
export const AUDIT_TASK = "Check this project for weak spots";
/** The task of a fix. The only words a branch, a commit or a pull request is made from: they say nothing about what was found. */
export const FIX_TASK = "Project upkeep";

// ---------------------------------------------------------------- before

export const TITLE = "Safety check";
export const PROMISE = "I only read the code. I never touch your live site.";
export const CANT_SEE = "What I can't see: your live site, your host's and GitHub's settings, other branches.";
/** What the check looks for, in five lines. */
export const LOOK_AT: readonly string[] = [
  "Who can get at what: pages, data and actions that never ask who is there",
  "What happens to what people send you: commands, files and addresses made from it",
  "Keys and passwords left in the code, or in older versions of it",
  "Packages with known holes, and how your builds and servers are set up",
  "Money and limits: races, trusted prices, and things with no limit on them",
];

export function beforeWords(name: string, o: { files: number; minutes: string; share: string }): string {
  return `I'll read all of ${name}: ${[many(o.files, "file"), o.minutes, o.share].filter(Boolean).join(", ")}. ${PROMISE}`;
}
export const coversWords = (percent: number): string => `This will cover about ${percent}% of the project. The most exposed files go first.`;
export const NO_CODE = "There is no code to read yet.";
export const PUBLIC_WARNING = "This repository is public. The change can be read as soon as I push it, so plan to merge it today.";
/** An older check, beside the way to start one. */
export const olderWords = (when: string, open: number): string => `Checked ${when}, ${open ? `${num(open)} still open` : "nothing left open"}`;

// ---------------------------------------------------- outside the code

/** What only the person can do, the same for every project. Nothing here was looked at, and the page says that first. */
export const OUTSIDE = "Outside the code";
export const OUTSIDE_NOTE = "I can't see these, so I don't know if they are done. They stop what no check of the code can.";
export const OUTSIDE_LIST: ReadonlyArray<{ what: string; how: string }> = [
  { what: "Turn on two-step sign-in", how: "For GitHub, your host, your database and your email. A stolen password is then not enough." },
  { what: "Take away what nobody uses", how: "People who left, old keys, old servers. Give each key only what it needs." },
  { what: "Keep a backup somewhere else", how: "And bring it back once, to see that it works." },
  { what: "Turn on GitHub's alerts for packages", how: "A package that is fine today can have a known hole tomorrow." },
  { what: "Check again after big changes", how: "This check is of one version of the code." },
  { what: "Ask a person who tests security", how: "Before it holds other people's money or private data." },
];

// ------------------------------------------------------------- at work

export const STEPS = ["Read the project", "Work out who can reach what", "Look for ways in", "Try to prove myself wrong", "Write it up"] as const;
export const WORKING = "I'm reading the project now. You can leave this page, it goes on.";
export const FIXING = "I'm fixing what you picked.";
export const progressWords = (read: number, of: number): string => `${num(read)} of ${many(of, "file")} read`;

// ------------------------------------------------------------ the result

export const NOTHING_FOUND = "I found nothing that needs fixing in what I read.";
export const foundWords = (n: number): string => (n ? `${many(n, "thing")} to look at.` : NOTHING_FOUND);
export const setAsideWords = (n: number): string => `${num(n)} more I set aside, worth a look.`;
export const CAPPED = "There were more than I can list; these are the worst.";
/** After a fix: what came of it. `looks`: closed by a reader's word and not by code alone (isProven). `changed`: see isChanged. `left`: found and never picked. */
export function checkedWords(o: { closed: number; looks: number; changed: number; open: number; left: number }): string {
  const parts = [...(o.closed ? [`${num(o.closed)} closed`] : []), ...(o.looks ? [`${num(o.looks)} ${o.looks === 1 ? "looks" : "look"} closed`] : []), ...(o.changed ? [`${num(o.changed)} changed and waiting for your look`] : []), ...(o.open ? [`${num(o.open)} still open`] : []), ...(o.left ? [`${num(o.left)} not picked yet`] : [])];
  return parts.length ? `${listed(parts)}.` : NOTHING_FOUND;
}
export const SO_FAR = "Here is what I found so far.";

/** Files, by what became of them. `closely` and `once` are known only while the check's rows are kept. */
export interface Read { files: number; read: number; rulesOnly: number; unread: number; notReached: number; closely?: number; once?: number }

/** What was read, on every result. */
export function coverageWords(c: Read | null): string {
  if (!c) return "I stopped before I could list the files, so nothing was read.";
  if (!c.files) return NO_CODE;
  const depth = c.closely !== undefined && c.once !== undefined && c.read
    ? `: ${c.once ? `${num(c.closely)} closely, ${num(c.once)} once` : "all of them closely"}` : "";
  const out = [`I read ${num(c.read)} of ${many(c.files, "file")}${depth}.`];
  if (c.rulesOnly) out.push(`${num(c.rulesOnly)} more ${c.rulesOnly === 1 ? "was" : "were"} checked by rules, not read: tests, docs, styles and the like.`);
  if (c.unread) out.push(`${num(c.unread)} could not be read.`);
  if (c.notReached) out.push(`I did not get to ${num(c.notReached)}.`);
  if (!c.unread && !c.notReached) out.push("I read every file I could reach.");
  out.push("No check finds everything.");
  return out.join(" ");
}

export const moneyOut = (read: number, of: number): string => `I read ${num(read)} of ${many(of, "file")} before this check's share of your month ran out. ${SO_FAR}`;
export const modelsDown = (n: number): string => `The models I use stopped answering, so ${many(n, "file")} ${n === 1 ? "was" : "were"} not read.`;
export const changedFirst = (n: number): string => `${num(n)} of these changed since I looked. I looked at ${n === 1 ? "it" : "them"} again first.`;
/** GitHub would not make the pull request of a fix a draft again. It is on the page as long as that is so, whatever else is going on. */
export const DONT_MERGE = "Don't merge the pull request yet: GitHub wouldn't make it a draft again, and this fix isn't finished.";
/** Said with every fix: what a reader found to hold is still for the person to read. */
export const READ_FIRST = "Read the change before you merge it.";
/** Why one that was closed is not any more: somebody pushed to its branch since. */
export const MOVED_ON = "The branch changed after it was closed.";
/** On the page, for those. The button for it ticks the same ones. */
export const waitsWords = (n: number): string =>
  `${num(n)} ${n === 1 ? "waits" : "wait"} for a new look, because the branch changed after ${n === 1 ? "it was" : "they were"} closed. Pick ${n === 1 ? "it" : "them"} again: I look first, and what still holds I leave as it is.`;
export const LOOK_AGAIN = "Look at it again";
/** The last fix went away without going in: its pull request was closed, or its branch was deleted. */
export const SHUT: Readonly<Record<"closed" | "gone", string>> = {
  closed: "The pull request of the last fix was closed without going in, so what it fixed is open again.",
  gone: "The branch of the last fix is gone and did not go in, so what it fixed is open again.",
};
export const ONLY_THERE = "It came with a fix that did not go in.";
/** Taken back on the list, on the branch of a fix. */
export const BACK_ON = "You put it back on the list, and nothing on the branch closes it yet.";
/** The end of a job whose repo has no draft pull requests (a private one on GitHub's free plan). */
export const noDrafts = (branch: string): string =>
  `The work is on the branch ${branch}. GitHub allows no draft pull requests for this repo, so I opened none. Read the change, then open the pull request yourself.`;
/** The page, for a fix that is done and has no pull request. */
export const noPull = (branch: string): string => `The fix is on the branch ${branch} and has no pull request. Read the change, then open one yourself.`;
/** For an ordinary job that pushed to the branch of a fix. */
export const ON_A_FIX = "Read the change before you merge it. This branch holds a safety fix, so its pull request is a draft until I looked at that again: open the safety check and pick what waits for a new look.";
export const MERGED_CHANGED_NOTE = "The branch changed after I checked it, and was merged. Check again to be sure.";

/** Why a check has stopped, from the job's own reason, which is written for a log and is never shown as it is. */
export function stoppedWords(reason: string, name: string, o: { some: boolean }): string {
  const lost = /no_access|write access|no longer have access|suspended|not found on github|can't (?:read|reach) .*(?:repo|github)/i.test(reason);
  const own = !reason || /^you stopped|replaced or stopped/i.test(reason);
  const first = lost ? `I can't read ${name} any more.` : own ? "Stopped." : "I couldn't run the check. Try again later.";
  return o.some ? `${first} ${SO_FAR}` : first;
}

// ----------------------------------------------------- what was not read

/** After a path, in brackets: "src/a.php (too big)". */
export const UNREAD_WORDS: Readonly<Record<UnreadCode, string>> = {
  secret_file: "a secrets file, I never open those",
  secret_unmasked: "holds a key I could not cover",
  too_big: "too big",
  vendored: "someone else's code, kept in the repo",
  generated: "made by a tool",
  binary: "not text",
  submodule: "another repository",
  lfs: "kept outside the repo",
  link: "a link to another file",
  missing: "I could not open it",
  lockfile: "a package list, checked against known holes instead",
};

type FileGap = Exclude<GapCode, "tree_cut" | "files_cap" | "findings_cap" | "history_old" | "history_cut" | "history_rate" | "lock_unsupported" | "lock_unread" | "deps_unreachable"
  | "deps_cap" | "chain_skipped" | "chain_cap" | "no_threat_model" | "always_live" | "always_settings" | "always_branches">;
/** Why a file, or a part of one, was not looked at. */
export const FILE_GAP_WORDS: Readonly<Record<FileGap, string>> = {
  ...UNREAD_WORDS,
  not_reached: "I did not get to it",
  model_down: "the models stopped answering",
  weak_answer: "the answers I got about it were not good enough to count",
  leads_cap: "it has more risky lines than I can follow",
  held_lines: "some lines hold a key and were kept back from the reader",
  prompt_withheld: "it still looked like it held a key",
  unsure: "I could not tell",
};
const isFileGap = (c: GapCode): c is FileGap => c in FILE_GAP_WORDS;
export const fileGapWords = (c: GapCode): string => (isFileGap(c) ? FILE_GAP_WORDS[c] : "not looked at");

/** A count of files with no names: what they are. */
const COUNTED: Partial<Record<GapCode, (n: number) => string>> = {
  binary: (n) => `${many(n, "picture or other file", "pictures and other files")} with no text in ${n === 1 ? "it" : "them"}.`,
  vendored: (n) => `${many(n, "file")} of other people's code, kept in the repo.`,
  generated: (n) => `${many(n, "file")} made by a tool.`,
  link: (n) => `${many(n, "link")} to other files.`,
  not_reached: (n) => `${many(n, "file")} I did not get to.`,
  model_down: (n) => `${many(n, "file")} the models stopped answering about.`,
  unsure: (n) => `${many(n, "more place")} where I could not tell.`,
  secret_file: (n) => `${many(n, "secrets file")}: I never open those.`,
  lockfile: (n) => `${many(n, "package list")}, checked against known holes instead.`,
};

/** One thing that was not looked at, as a sentence. `what` is a name, or empty for a count. */
export function gapWords(g: Gap): string {
  const at = g.what ? ` (${g.what})` : "";
  switch (g.code) {
    case "tree_cut": return "The project is so big that GitHub did not list all of its files.";
    case "files_cap": return `The project has more files than one check can hold, so ${many(g.n, "file")} ${g.n === 1 ? "is" : "are"} not in it.`;
    case "findings_cap": return `${many(g.n, "more thing")} I found ${g.n === 1 ? "is" : "are"} not listed: the list was full.`;
    case "history_old": return "Older versions: I looked for keys in the newest commits only.";
    case "history_cut": return `Older versions: ${many(g.n, "commit")} too big for GitHub to show whole.`;
    case "history_rate": return "Older versions: GitHub asked me to slow down, so I did not finish looking for old keys.";
    case "lock_unsupported": return `A package list I can't check yet${at}.`;
    case "lock_unread": return `A package list I could not read${at}.`;
    case "deps_unreachable": return "Packages: the list of known holes did not answer, so I could not check them.";
    case "deps_cap": return "Packages: there were more than I can check in one go.";
    case "chain_skipped": return `${many(g.n, "path")} from a way in to a risky line across files, not read as a whole.`;
    case "chain_cap": return "There are more paths from a way in to a risky line than one check can follow, so I looked for the first ones only.";
    case "no_threat_model": return "I could not work out who can reach what, so I read without it.";
    case "always_live": return "Your live site and what it is running.";
    case "always_settings": return "Settings at your host, your cloud and GitHub.";
    case "always_branches": return "Other branches.";
    default: break;
  }
  if (!g.what) return COUNTED[g.code]?.(g.n) ?? `${many(g.n, "more file")}: ${fileGapWords(g.code)}.`;
  return `${g.what}: ${fileGapWords(g.code)}.`;
}

/** Places a reader could not settle, gathered by file. */
export const unsureWords = (path: string, classes: readonly string[]): string => `${path}: I could not tell about ${classes.map((c) => `"${c}"`).join(", ")}.`;
export const andMore = (n: number): string => `And ${many(n, "more file")}. The whole list is under "What was read".`;

/** Why a kind of weakness does not apply to a file. */
export const NA_WORDS: Readonly<Record<NaCode, string>> = {
  kind: "not that kind of file",
  rules_only: "checked by rules, not read",
  no_web: "nothing here answers the web",
  no_html: "no pages here",
  no_db: "no database here",
  no_sql: "no database here",
  no_llm: "no AI model is called here",
  no_xml: "nothing here reads XML",
  no_money: "no money moves here",
  no_crypto: "nothing here signs or encrypts",
  not_client: "it does not run on people's devices",
  whole_project: "checked for the whole project",
};

export const METHOD_WORDS: Readonly<Record<"rule" | "model" | "both", string>> = { rule: "By rules", model: "By reading", both: "By rules and by reading" };

// ------------------------------------------------------------ a finding

export const CONFIDENCE: Readonly<Record<Confidence, "Confirmed" | "Likely">> = { confirmed: "Confirmed", likely: "Likely" };

export function sureWords(f: Pick<SafetyFinding, "confidence" | "evidence" | "by" | "judge" | "reach" | "status" | "why">): string {
  if (f.status === "refuted") return f.why.trim() ? `I looked again and set it aside: ${stop(f.why)}` : "I looked again and set it aside.";
  const why = f.evidence.trim();
  const out = f.confidence === "confirmed"
    ? [f.by === "rule" ? "Confirmed. A rule proved it." : "Confirmed. A second model tried and could not break it.", ...(why ? [stop(why)] : [])]
    : [why ? `Likely. It depends on something I can't see here: ${stop(why)}` : "Likely. It depends on something I can't see here."];
  if (f.confidence === "likely" && f.by === "model" && !f.judge && !/second model/i.test(why)) out.push("Not checked by a second model.");
  if (f.reach === "none" && !/how it is reached/i.test(why)) out.push("I could not see how it is reached.");
  return out.join(" ");
}

/** A key: whether it was replaced is only known where it was made. */
const isRotation = (f: Pick<SafetyFinding, "cls" | "who">): boolean => f.who === "person" && f.cls.startsWith("secret.") && f.cls !== "secret.file";

export const CLOSED = "Closed on the branch. Merge it to be protected.";
/** Another model could not get back in, and code saw the change that stops it. That is a good sign and not a proof, and it is never called one. */
export const LOOKS_CLOSED = "Looks closed on the branch: another model tried and couldn't get back in. Read the change, then merge it.";
/** What a fix says of a change that code does not know for a right one. Most right fixes end here: what counts as proof is a short list (textbook.ts). */
export const UNPROVEN = "I changed it, but I could not prove it is closed. Have a look at this line.";
/** The same where the very line a rule found is as it was, and only what stands around it is new. */
export const STILL_THERE = "The line is still there, and I could not prove that what is in front of it stops everyone.";
/** Open, and something was done about it: there is a change to read, and no reason to fix it again unasked. */
export const isChanged = (f: Pick<SafetyFinding, "status" | "closure">): boolean => f.status === "still_open" && f.closure?.state === "unsure" && [UNPROVEN, STILL_THERE].some((w) => f.closure!.why.startsWith(w));
/** Whether code alone can tell that it is gone: a key, a package, a setting. */
export const isProven = (f: Pick<SafetyFinding, "closure">): boolean => f.closure?.state === "closed" && f.closure.how === "rule";
export const MERGED = "Merged.";
export const MERGED_CHANGED = "Merged, but it changed after I checked.";

export function statusWords(f: Pick<SafetyFinding, "cls" | "who" | "why" | "status" | "closure">, status: FindingStatus | "merged" | "merged_changed" = f.status): string {
  const why = f.why.trim();
  switch (status) {
    case "open": return why ? stop(why) : "";
    case "fixing": return "Being fixed now.";
    case "closed": { const said = isProven(f) ? CLOSED : LOOKS_CLOSED; return why ? `${said} ${stop(upper(why))}` : said; }
    case "merged": return MERGED;
    case "merged_changed": return MERGED_CHANGED;
    case "still_open": if (isChanged({ status, closure: f.closure })) return why ? stop(upper(why)) : UNPROVEN;
      return why ? `Still open. ${stop(upper(why))}` : "Still open.";
    case "refuted": return why ? `Looked at and set aside: ${stop(why)}` : "Looked at and set aside.";
    case "dismissed": return why ? `You set this aside: ${stop(why)}` : "You set this aside.";
    case "yours_done": return isRotation(f) ? "You said this is done. I can't check it from here." : "You said this is done. The next check looks again.";
  }
}

/** Why the lines of a finding are not on its page. */
export const LINES_WORDS = {
  gone: "This file is not there any more.",
  held: "I don't show these lines: they hold a key.",
  away: "I couldn't reach GitHub to show the lines. Try again.",
} as const;

export const NO_WORDS = { how: "I have no more to say about how someone gets in.", impact: "I have no more to say about what they would get.", fix: "The steps are below." } as const;
export const alsoWords = (n: number): string => `The same in ${many(n, "more place")}.`;

/** Why a finding is still open when its job ended early. */
export const fixEnded = (stoppedByPerson: boolean): string => (stoppedByPerson ? "You stopped the fix before it got to this." : "The fix ended before this was done.");
export const NEVER_STARTED = "It never started.";

// ------------------------------------------------------------- refusals

/** What each refusal says. The code is what a screen or the terminal goes by. */
export const SAYS = {
  safety_off: "This isn't switched on yet.",
  open_safety: "Open the safety check from the project's page.",
  opening: "Opening the safety check.",
  safety_running: "A check of this project is already going.",
  fix_running: "Another check or fix of this project is going. Wait for it, or stop it first.",
  safety_changed: "The list changed since you looked. Here it is again.",
  no_picks: "Pick at least one, by its number.",
  nothing_for_xode: "These are yours to do. The steps are on each one.",
  nothing_open: "None of these is open any more.",
  nothing_to_look_at: "There is nothing on the branch that only needs another look.",
  nothing_left: "There is nothing left to read. Check again for a fresh look.",
  nothing_runs: "Nothing is going right now.",
  while_fixing: "A fix is going. Wait for it to end first.",
  not_dismissable: "That one can't be set aside now.",
  not_undoable: "There is nothing to undo on that one.",
  not_yours: "That one is mine to fix, not yours.",
  bad_act: "Say what to do with it: set it aside, take that back, or mark it done.",
  no_access: "You no longer have access to this repo on GitHub.",
  no_github: "I couldn't reach GitHub. Try again in a moment.",
  no_code: NO_CODE,
  no_run: "There is no such check.",
  bad_page: "That page number is not one I know.",
} as const;
export const noFinding = (no: string): string => `There is no number ${no} in this check.`;
export const tooMany = (max: number): string => `That is more than I can fix in one go. Pick ${max} or fewer.`;
