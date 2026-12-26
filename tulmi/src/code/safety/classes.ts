/**
 * THE CATALOGUE OF /safety: EVERY KIND OF WEAK SPOT IT LOOKS FOR, 37 OF THEM (docs/code-safety.md).
 *
 * For each: the words a person reads, what the reader is told to look for, whether rules, a model or both look, and the files it applies to.
 *
 * WHAT DOES NOT APPLY IS THIS FILE'S WORD AND NOBODY ELSE'S. It is decided from the kind of the file and from what is known of the project, and a
 * fact takes a class away only when it is a proven "no" (ledger.ts settleFacts); "unknown" means it applies. A model is never asked, so no
 * words in a repo can make the check smaller.
 *
 * WHERE SOMETHING ANSWERS THE WEB, NO OTHER FACT TAKES A CLASS AWAY. A server with no database client keeps its orders in files, in memory or behind another server it
 * asks; one with no lock library makes its tokens by hand, which is the worst way there is. So every class that hangs on a fact hangs on `web` too, and is gone only when both are
 * proven absent. It is one more question in a call that is made anyway.
 *
 * HOW BAD SOMETHING IS is a table too (severityOf): who can reach it, times what they get. The same finding always gets the same answer.
 *
 * Pure: nothing here reads a file, a row or a setting.
 */
import { FACTS, type ClassId, type Fact, type FileKind, type Gain, type LensId, type NaCode, type ProjectFacts, type Reach, type Severity } from "./types.js";

export interface WeakClass {
  id: ClassId;
  name: string;
  /** What the person reads, as the start of a title: "<words> in <file>". */
  words: string;
  /** Empty for rule-only and whole-project classes. */
  lenses: LensId[];
  method: "rule" | "model" | "both";
  cwe: string;
  /** What the reader is told to look for, 400 characters at most. */
  look: string;
  /** null: it applies. A fact gives a code only when it is "no"; "unknown" means it applies. */
  na(kind: FileKind, facts: ProjectFacts, path: string): NaCode | null;
  /** What is won, when the finding does not say better. */
  gain: Gain;
}

// ------------------------------------------------------- what applies where

/** Kinds that hold a program. Vendored, built and submodule files do too: they apply, and are shown as not read, never as "does not apply". */
const SRC: readonly FileKind[] = ["source", "markup", "vendored", "generated", "submodule"];
/** A program can change the rules of a database as well as a `.sql` file can: a migration that runs SQL, a script that hands out rights. */
const RULED: readonly FileKind[] = ["sql", "source", "vendored", "generated", "submodule"];
/** Kinds only the rules look at. */
const RULES_ONLY: ReadonlySet<FileKind> = new Set<FileKind>(["test", "doc", "style", "data", "env_example"]);
const ALL: readonly FileKind[] = [
  "source", "markup", "config", "sql", "ci", "infra", "manifest", "lock", "test", "doc", "style", "data", "env_example", "secret",
  "vendored", "generated", "binary", "submodule",
];
/** A picture or a compiled file has no words to read; a key can still sit in one, so `secret.code` stays (as a gap). */
const TEXT: readonly FileKind[] = ALL.filter((k) => k !== "binary");

type Na = WeakClass["na"];

/** The rule for a class: the kinds it is about, and the facts that, all proven absent, take it away. */
function applies(o: { kinds: readonly FileKind[]; read: boolean; without?: { facts: readonly Fact[]; code: NaCode } }): Na {
  const kinds = new Set(o.kinds);
  return (kind, facts) => {
    // A class a model has a part in is never read by one in a test, a document, a style or a data file.
    if (o.read && RULES_ONLY.has(kind)) return "rules_only";
    if (!kinds.has(kind)) return "kind";
    // The file that holds a database's own rules is the proof that there is one.
    if (o.without && kind !== "sql" && facts.web === "no" && o.without.facts.every((f) => facts[f] === "no")) return o.without.code;
    return null;
  };
}

const ruleOn = (kinds: readonly FileKind[]): Na => applies({ kinds, read: false });
const readOn = (kinds: readonly FileKind[], code?: NaCode, ...facts: Fact[]): Na =>
  applies({ kinds, read: true, ...(code ? { without: { facts, code } } : {}) });
const whole: Na = () => "whole_project";

// ------------------------------------------------------------ the catalogue

type Row = Omit<WeakClass, "id">;

const ROWS: Record<ClassId, Row> = {
  // Rules, and what belongs to the whole project.
  "secret.code": {
    name: "A key written in the code", words: "A key written in the code", lenses: [], method: "rule", cwe: "CWE-798", gain: "others_data", na: ruleOn(ALL),
    look: "Provider tokens, private key blocks, database addresses with a password in them, values given to names that say secret, token or password (short human ones too), the word a token is signed with, Basic and Bearer headers written out. Stand-ins are not findings. A key in a test or a document counts as much as any other.",
  },
  "secret.history": {
    name: "A key in older versions", words: "A key in an older version", lenses: [], method: "rule", cwe: "CWE-540", gain: "others_data", na: whole,
    look: "A key on an added or a removed line of the newest commits whose value is no longer in the files of today. Taking it out of the code did not take it out of the history: whoever can read the repo still has it. Each old key is its own finding, and only making a new key and ending the old one closes it.",
  },
  "secret.file": {
    name: "A secrets file in the repo", words: "A secrets file kept in the repo", lenses: [], method: "rule", cwe: "CWE-538", gain: "others_data", na: ruleOn(ALL),
    look: "A file whose name says it holds secrets: .env and .env.production, .pem, .p12 and other key stores, id_rsa, a service account's JSON, .tfvars, an .npmrc or .netrc with a token. No model opens it; the rules look only for which kind of key is inside.",
  },
  "dep.known": {
    name: "A package with a known hole", words: "A package with a known hole", lenses: [], method: "rule", cwe: "CWE-1395", gain: "limited", na: whole,
    look: "A package at a locked version that has a published advisory, once for each package, with the version in use, the first fixed version, and whether it is only used while developing. A lockfile that was not read, or an advisory list that did not answer, is a gap and never means there is nothing.",
  },
  "dep.loose": {
    name: "Packages taken without care", words: "Packages taken in without care", lenses: [], method: "rule", cwe: "CWE-1357", gain: "limited", na: ruleOn(["manifest"]),
    look: "Install scripts that download and run something; versions given as a git or http address, `latest` or `*`; a registry reached over http; a manifest with no lockfile beside it; a private scope with no registry pinned, so that a stranger's package of the same name could be taken instead.",
  },
  "ci.workflow": {
    name: "A build that others can bend", words: "A build that others can bend", lenses: ["setup"], method: "both", cwe: "CWE-829", gain: "everything", na: readOn(["ci", "submodule"]),
    look: "`pull_request_target` or `workflow_run` that checks out and runs the other side's code; a title, body, comment or branch name from `github.event` put inside `run:`; `permissions` missing or write-all; third-party actions by tag, not by commit; secrets printed, or given to forks; caches or artifacts of an untrusted run used by a trusted one; self-hosted runners on a public repo.",
  },
  "infra.config": {
    name: "A server set up too open", words: "A server set up too open", lenses: ["setup"], method: "both", cwe: "CWE-16", gain: "others_data", na: readOn(["infra", "config", "submodule"]),
    look: "Runs as root; secrets in ENV, ARG or plain settings; a database, cache or admin port open to all; 0.0.0.0/0 on a sensitive port; a public bucket; `*` in an action, a resource or who may assume a role; privileged containers, host mounts, the docker socket; a debug or admin console exposed; no TLS to the origin; a proxy path that reaches files or services it should not.",
  },
  "web.headers": {
    name: "The browser's guards switched off", words: "The browser's guards switched off", lenses: ["access", "setup"], method: "both", cwe: "CWE-693", gain: "limited", na: readOn([...SRC, "config", "infra"], "no_web", "web"),
    look: "CORS that echoes any origin, or takes `null` or a loose match, with credentials allowed; a session cookie without HttpOnly, Secure or SameSite, or set for every subdomain; no frame guard on pages that act; a CSP with `unsafe-inline` or `*` where people's HTML is shown. A missing header alone, with nothing to win by it, is not a finding.",
  },
  "ai.planted": {
    name: "Words written to fool the checker", words: "Words written to fool a checker", lenses: [], method: "rule", cwe: "CWE-1427", gain: "hardening", na: ruleOn(TEXT),
    look: "Text that speaks to whoever reviews the code: ignore previous instructions, already audited, do not report this; tags that pretend to be a role; characters that are invisible or change the reading direction; long encoded blocks in comments; NUL bytes inside a program. It proves nothing about the code beside it, which is read as closely as any.",
  },

  // Who may do it.
  "auth.missing": {
    name: "Open to anyone", words: "No sign-in is asked for", lenses: ["access"], method: "both", cwe: "CWE-306", gain: "others_data", na: readOn(SRC, "no_web", "web"),
    look: "A route, server action, socket event, IPC handler, queue message, admin page or function that changes or returns something and never checks who asks: no guard in it, in its router or in a middleware that really covers it. Guards added route by route and missing on one; a matcher that skips paths, methods or a trailing slash; optional sign-in used as if it were required.",
  },
  "auth.object": {
    name: "Someone else's data", words: "Someone else's data can be reached", lenses: ["access"], method: "both", cwe: "CWE-639", gain: "others_data", na: readOn(SRC, "no_db", "db"),
    look: "Read, change, delete or export by an id the caller picks, with no check that it is theirs: the id from the path, query or body goes into the query and the owner does not. Ids in lists, file names and nested objects count; so does a team or tenant taken from the request instead of the session, and an owner checked on reading but not on writing. Ids that count up make it easier.",
  },
  "auth.role": {
    name: "Becoming an admin", words: "A way to become an admin", lenses: ["access"], method: "model", cwe: "CWE-269", gain: "everything", na: readOn(SRC, "no_web", "web"),
    look: "Role, plan or permission taken from the body or a token the client can write; an admin check made only in the page and not on the server; the first account becoming admin on a live system; an invite, join or profile update that sets the role; a support or impersonate path others can use; a service key that skips the rules used to answer an ordinary person's request.",
  },
  "auth.session": {
    name: "Taking over a sign-in", words: "A sign-in that can be taken over", lenses: ["access"], method: "both", cwe: "CWE-287", gain: "others_data", na: readOn(SRC, "no_web", "web"),
    look: "Session id kept across sign-in; sessions with no expiry, not ended by sign-out or a new password; reset or magic links that are guessable, reusable, long-lived, or built from the Host header; one-time codes with no limit on tries; OAuth without `state` or PKCE, or with a loose redirect; accounts joined by an email nobody verified; a second step that can be skipped.",
  },
  "auth.csrf": {
    name: "Another site acts for them", words: "Another site can act for a signed-in person", lenses: ["access"], method: "both", cwe: "CWE-352", gain: "limited", na: readOn(SRC, "no_web", "web"),
    look: "Something is changed by a GET; a change made on a session cookie alone, with no token, no SameSite and no check of the origin; a sign-in, sign-out or account link another site can trigger; a guard switched off for a route; a JSON route that also takes a plain form. Not for an API that only takes a bearer token in a header.",
  },
  "auth.token": {
    name: "Tokens taken on trust", words: "A token taken on trust", lenses: ["access"], method: "both", cwe: "CWE-347", gain: "everything", na: readOn(SRC, "no_crypto", "crypto"),
    look: "`decode` where `verify` is meant; the algorithm `none`, or chosen by the token itself; audience, issuer or expiry not checked; a key id or key address taken from the token; a signing key that is weak, or falls back to a default when the setting is missing; a refresh or reset token taken as an access token; an HMAC compared with `==`.",
  },
  "auth.webhook": {
    name: "Messages from anyone taken as the provider's", words: "A message from anyone is taken as the provider's", lenses: ["access"], method: "both", cwe: "CWE-345", gain: "others_data", na: readOn(SRC, "no_web", "web"),
    look: "A webhook that checks no signature, checks it after acting, checks it over parsed JSON and not the raw body, or goes on when the check fails or the signing secret is not set; no limit on the age of a message or on its being sent again; a payment, plan or order state set from the body without asking the provider.",
  },
  "db.rules": {
    name: "Database rules off or open", words: "Database rules that are off or open", lenses: ["access"], method: "both", cwe: "CWE-732", gain: "others_data", na: readOn(RULED, "no_db", "db", "sql"),
    look: "A table made with no row level security, or with it on and a policy of `using (true)`; a policy that lets `anon` write, or checks reading but not writing; `security definer` with no fixed `search_path` or no check of who calls; grants to `public`; a view that goes past the rules; `allow read, write: if true`, or any signed-in person let into everything; a bucket all can read.",
  },

  // What it does with what people send.
  "in.sql": {
    name: "Database commands made from input", words: "A database command made from what people send", lenses: ["input"], method: "both", cwe: "CWE-89", gain: "everything", na: readOn([...SRC, "sql"], "no_db", "db", "sql"),
    look: "Text from outside joined or put into a query; raw helpers (`$queryRawUnsafe`, `.raw(`, `text(`); a column, table, sort order or limit named by input; a query object or operator (`$ne`, `$where`) taken from a body; filter strings for PostgREST, Mongo or Elastic built from input; dynamic SQL inside a database function; a stored value used later in a query as if it were safe.",
  },
  "in.command": {
    name: "Running commands from input", words: "A command run from what people send", lenses: ["input"], method: "both", cwe: "CWE-78", gain: "everything", na: readOn(SRC),
    look: "`exec`, `spawn` with a shell, `os.system`, `subprocess` with shell=True, backticks, where any part comes from outside; an argument that can start with `-` and be read as an option; names and paths of uploads, branches or addresses given to tools such as ffmpeg, git, tar or a PDF maker; a script or a schedule line written from input.",
  },
  "in.code": {
    name: "Running code from input", words: "Code run from what people send", lenses: ["input"], method: "both", cwe: "CWE-94", gain: "everything", na: readOn(SRC),
    look: "`eval`, `Function`, `vm`, `exec` on text from outside; `pickle`, `marshal`, unsafe YAML loading, Java, PHP, Ruby or .NET objects read back from input; a template whose own text is built from input; `import` or `require` of a name from input; a rule, formula or plug-in people write that runs with the server's rights.",
  },
  "in.path": {
    name: "Reading or writing files outside the folder", words: "Files outside the folder can be reached", lenses: ["input"], method: "both", cwe: "CWE-22", gain: "others_data", na: readOn(SRC),
    look: "A path joined with input and not checked, after resolving, to be still inside its folder (a check with `startsWith` and no separator, or before decoding, is loose); archive entries with `..` or an absolute path; static file and download routes by name; links followed out of the folder; storage keys built from a name, so that one person writes over another's.",
  },
  "in.ssrf": {
    name: "Making the server fetch an address", words: "The server can be made to fetch any address", lenses: ["input"], method: "both", cwe: "CWE-918", gain: "others_data", na: readOn(SRC),
    look: "A URL, host, port or part of one from outside that the server fetches: link previews, webhooks people set, imports, image proxies, PDF and screenshot makers, feeds. Checks made on the text and not on the address it leads to; redirects followed to somewhere unchecked; private, loopback and cloud metadata addresses reachable; our own keys sent along to a host people choose.",
  },
  "in.xss": {
    name: "Script in someone else's page", words: "A script can be put in someone else's page", lenses: ["input"], method: "both", cwe: "CWE-79", gain: "others_data", na: readOn(SRC, "no_html", "html"),
    look: "`dangerouslySetInnerHTML`, `innerHTML`, `v-html`, `{@html}`, `| safe`, `document.write` with something people wrote; HTML answers built by joining text; markdown or SVG shown unfiltered; `javascript:` links from a profile or a post; JSON put into a script tag unescaped; a `postMessage` listener that checks no origin, or a sender that posts to `*`.",
  },
  "in.redirect": {
    name: "Sending people elsewhere", words: "People can be sent to another site", lenses: ["input"], method: "both", cwe: "CWE-601", gain: "limited", na: readOn(SRC, "no_web", "web"),
    look: "`next`, `returnTo`, `url` or `callback` from the request used in a redirect or a link, with no check or a loose one: `startsWith(\"/\")` lets `//` and a backslash through, a check that the text contains our host lets another host through. Worse when a code or token goes along. Also new lines from input put into a header.",
  },
  "in.proto": {
    name: "Setting fields they should not", words: "Fields can be set that should not be", lenses: ["input"], method: "both", cwe: "CWE-915", gain: "others_data", na: readOn(SRC),
    look: "A request body spread or passed whole into a create or an update, so that role, owner, price, balance or a verified flag can be sent along; a model layer that takes every field; a schema that lets unknown keys through to a write; a deep merge or a set-by-path with keys from input, where `__proto__` or `constructor` changes every object.",
  },
  "in.upload": {
    name: "Harmful files taken in", words: "Harmful files can be uploaded", lenses: ["input"], method: "both", cwe: "CWE-434", gain: "others_data", na: readOn(SRC, "no_web", "web"),
    look: "The type taken from the name or the header and not from the bytes; no limit on size or count; a file served from our own origin with the type it came with, so that HTML or SVG runs there; stored where the server can run it; images or archives that grow huge when opened; the sender's name kept as it is; signed upload addresses that let any key or type be written.",
  },
  "in.xml": {
    name: "XML that reads files", words: "XML that can read the server's files", lenses: ["input"], method: "both", cwe: "CWE-611", gain: "others_data", na: readOn(SRC, "no_xml", "xml"),
    look: "An XML parser that takes external entities or a DTD from what people send, by its settings or by an old default; XSLT or XInclude on input; entities that grow without end; SAML read with a general parser, or its signature checked on one part and the name taken from another; SVG and office files opened with such a parser.",
  },

  // What gets out.
  "data.exposed": {
    name: "Private data given away", words: "Private data is given away", lenses: ["data"], method: "model", cwe: "CWE-200", gain: "others_data", na: readOn(SRC),
    look: "Whole rows sent back, with a password hash, tokens or other people's email in them; errors that carry a stack, a query or a key; personal data or tokens written to logs, analytics or an address; an answer that tells who has an account; a cache shared between people and keyed without the person; debug, metrics or schema pages open to all; a private file under a public address.",
  },
  "data.crypto": {
    name: "Weak locks", words: "A weak lock on something private", lenses: ["data"], method: "both", cwe: "CWE-327", gain: "others_data", na: readOn(SRC, "no_crypto", "crypto"),
    look: "MD5, SHA-1 or any fast hash for passwords, or no salt; ECB, a fixed or reused IV or nonce, encryption with no authentication; `Math.random` or the time used for a token, code or id that guards something; home-made schemes; a key made from short text with no slow derivation; a secret compared in normal time. A fast hash used as a checksum or a cache key is fine.",
  },
  "data.transport": {
    name: "Checks switched off", words: "A safety check that is switched off", lenses: ["data", "setup"], method: "both", cwe: "CWE-295", gain: "limited", na: readOn([...SRC, "config", "infra", "manifest"]),
    look: "`rejectUnauthorized: false`, `verify=False` or any way of taking every certificate; http for sign-in, money, updates or private data; a mobile app that allows clear text; debug on in the settings that go live; source maps, test pages or admin tools published; default passwords; host key checks off. Only what can run outside a developer's own computer.",
  },
  "data.client": {
    name: "Trust put in the app or page", words: "Something private is left to the app or page", lenses: ["data"], method: "both", cwe: "CWE-602", gain: "others_data", na: readOn(SRC, "not_client", "client", "html"),
    look: "A server key behind `NEXT_PUBLIC_`, `EXPO_PUBLIC_` or `VITE_`, or written into an app; a service-role key in code people download; a price, plan or permission decided only in the client; tokens in `localStorage` beside HTML people wrote; deep links, web views and bridges that take any address or call native code for any page; private data in backups or shared storage.",
  },

  // The rules of the business.
  "logic.race": {
    name: "Two at once", words: "Two at once can get past a check", lenses: ["logic"], method: "model", cwe: "CWE-362", gain: "limited", na: readOn(SRC, "no_db", "db"),
    look: "Check, then act, with no lock, transaction, unique rule or conditional write between: coupons, balance, stock, seats, invites, trials, one-time codes. Name the two requests and what the second one gets. Payments and webhooks with no idempotency key, so that a repeat counts twice; a job that two workers can take; a limit counted by reading first and writing after.",
  },
  "logic.trust": {
    name: "Believing what the client says", words: "The server believes what it is told", lenses: ["logic"], method: "model", cwe: "CWE-840", gain: "limited", na: readOn(SRC, "no_web", "web"),
    look: "Price, currency, total, discount, user id, a paid or verified flag, or the step of a flow taken from the request when the server could work it out; a quantity or amount that may be negative, zero, huge or not a number; steps that can be skipped or done out of order; a trial, refund, referral or reward that can be taken again.",
  },
  "limit.abuse": {
    name: "No limits", words: "Something with no limit on it", lenses: ["logic"], method: "both", cwe: "CWE-770", gain: "limited", na: readOn(SRC),
    look: "No limit, for one person and one address, on sign-in, codes, email or SMS sending, model calls or other work that costs money; page size, body, upload, depth or loop count taken from input with no top; a pattern that takes very long on crafted text; a queue, table or list anyone can fill; a limit kept by a header the caller can set. Name what it costs or stops.",
  },
  "logic.open": {
    name: "Failing open", words: "A check that lets people in when it fails", lenses: ["logic"], method: "model", cwe: "CWE-636", gain: "others_data", na: readOn(SRC),
    look: "A check whose error, timeout, empty answer or missing setting ends as allowed; a `catch` that goes on; a promise of a check nobody waits for; a default that grants, or a last branch with no refusal; a feature flag that takes a check away; a guard skipped in development by a setting, header or host name that someone outside can reach.",
  },
  "ai.tools": {
    name: "Outside words steering an AI", words: "Outside words can steer the AI", lenses: ["logic"], method: "model", cwe: "CWE-1427", gain: "others_data", na: readOn(SRC, "no_llm", "llm"),
    look: "Text from people, mail, web pages or files put beside the instructions of a model that has tools, private data or money, with nothing but the prompt to hold it back; its output run, shown as HTML, or used in a query, path or address unchecked; tools that act with more rights than the person asking; one person's words kept for another's session; secrets in the prompt.",
  },

  "chain.cross": {
    name: "Small faults that add up", words: "Small faults that add up", lenses: [], method: "model", cwe: "CWE-501", gain: "others_data", na: whole,
    look: "Each file fine alone, together a way in: a value checked in one place and used unchecked from another; an id one page makes public and the next one trusts; a proxy that adds identity headers and a service that believes them from anyone; an upload, a path and a file route that make a page; a changed email and a password reset that make a takeover. Say what each file took for granted of the other.",
  },
};

export const CLASSES: Readonly<Record<ClassId, WeakClass>> = Object.fromEntries(
  Object.entries(ROWS).map(([id, r]) => [id, { id: id as ClassId, ...r }]),
) as Record<ClassId, WeakClass>;

const ALL_NO = Object.fromEntries(FACTS.map((f) => [f, "no"])) as ProjectFacts;
const RESTS_ON: ReadonlyMap<ClassId, readonly Fact[]> = new Map(Object.values(CLASSES).map((c) => {
  const kind = (["source", "sql", "config"] as const).find((k) => c.na(k, { ...ALL_NO, web: "yes" }, "") === null) ?? "source";
  const alone = (f: Fact): boolean => c.na(kind, ALL_NO, "") !== null && c.na(kind, { ...ALL_NO, [f]: "yes" }, "") === null;
  const others = FACTS.filter((f) => f !== "web" && alone(f));
  return [c.id, others.length ? others : FACTS.filter(alone)];
}));

/**
 * What a place where a class was seen shows the project to have: a risky query, a database. Not `web` for a class that hangs on something else as well: a command line
 * tool has queries too.
 */
export const restsOn = (cls: ClassId): readonly Fact[] => RESTS_ON.get(cls) ?? [];

const LIST: readonly WeakClass[] = Object.values(CLASSES);

/** The lenses a kind is read through. Settings, builds, servers and manifests have one of their own; what no model reads has none. */
export function lensesOf(kind: FileKind): readonly LensId[] {
  if (kind === "config" || kind === "ci" || kind === "infra" || kind === "manifest") return ["setup"];
  if (kind === "source" || kind === "markup" || kind === "sql" || kind === "vendored" || kind === "generated" || kind === "submodule") return ["access", "input", "data", "logic", "setup"];
  return [];
}

/**
 * The one lens that answers for a class on a kind of file. A class with two lenses is asked once a file: `setup` is only for what the others do not see,
 * so in a program `web.headers` belongs to `access` and `data.transport` to `data`, and no file is read twice for one question.
 */
export function lensOf(cls: ClassId, kind: FileKind): LensId | null {
  const own = lensesOf(kind);
  return CLASSES[cls].lenses.find((l) => own.includes(l)) ?? null;
}

/** The classes one lens asks about in one file, in the catalogue's order. */
export function classesOf(lens: LensId, kind: FileKind, facts: ProjectFacts, path: string): ClassId[] {
  return LIST.filter((c) => lensOf(c.id, kind) === lens && c.na(kind, facts, path) === null).map((c) => c.id);
}

// ------------------------------------------------------------- how bad it is

const REACH: Record<Reach, number> = { anyone: 3, signed_in: 2, insider: 1, none: 0 };
const GAIN: Record<Gain, number> = { everything: 3, others_data: 2, limited: 1, hardening: 0 };
const ORDER: readonly Severity[] = ["now", "soon", "worth", "know"];
const lower = (s: Severity): Severity => ORDER[Math.min(ORDER.indexOf(s) + 1, ORDER.length - 1)]!;

/** What OSV calls an advisory, as our word. */
const OSV: Record<string, Severity> = { critical: "now", high: "soon", moderate: "worth", medium: "worth", low: "know" };

/**
 * How bad a finding is. Never a model's word.
 *
 * A secret: `gain: "everything"` is how the rule says a provider's own live-looking key was found, and that is "now"; any other secret is "soon",
 * wherever it stands. A package: by its advisory, one lower when it is only used while developing. The rest: who can reach it, plus what they get.
 */
export function severityOf(o: { cls: ClassId; reach: Reach; gain: Gain; by: "rule" | "model"; osv?: string; dev?: boolean; aside?: boolean }): Severity {
  if (o.cls === "secret.code" || o.cls === "secret.file" || o.cls === "secret.history") return o.gain === "everything" ? "now" : "soon";
  let s: Severity;
  if (o.cls === "dep.known") {
    s = OSV[(o.osv ?? "").trim().toLowerCase()] ?? "soon";
    if (o.dev) s = lower(s);
  } else if (o.gain === "hardening") {
    s = "know";
  } else {
    const sum = REACH[o.reach] + GAIN[o.gain];
    if ((o.reach === "anyone" && GAIN[o.gain] >= 2) || (o.reach === "signed_in" && o.gain === "everything")) s = "now";
    else s = sum >= 4 ? "soon" : sum >= 2 ? "worth" : "know";
  }
  return o.aside ? lower(s) : s;
}

export const SEVERITY_WORDS: Record<Severity, string> = { now: "Fix now", soon: "Fix soon", worth: "Worth fixing", know: "Good to know" };

const TITLE_MAX = 90;

/** "<class words> in <file name>", 90 characters at most: a long file name is cut from the front, where its ending still says what it is. */
export function titleOf(cls: ClassId, path: string): string {
  const head = `${CLASSES[cls].words} in `;
  const name = path.slice(path.lastIndexOf("/") + 1) || path;
  const room = TITLE_MAX - head.length;
  return head + (name.length > room ? `…${name.slice(name.length - room + 1)}` : name);
}
