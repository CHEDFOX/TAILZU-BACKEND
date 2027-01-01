/**
 * Server-side UI localization.
 *
 * The backend owns every visible string (SDUI), so we localize the *whole UI*
 * here: take a built bootstrap/screen response and return it with all
 * user-facing text rendered in the user's chosen language. Translations are
 * produced on demand by the LLM and cached per language (memory + best-effort
 * disk), so each phrase is translated exactly once.
 *
 * Pattern adapted from Plutto's onboarding_translator:
 *   - English is the source of truth; "en"/"auto" pass through untouched.
 *   - Non-English languages are produced by the model and cached.
 *   - Any phrase that can't be translated falls back to English, so a screen
 *     never breaks on a translation miss.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import OpenAI from "openai";
import { getConfig } from "../config.js";
import { CATALOG, GMAIL_DEF } from "../connectors/catalog.js";
import { hinglishSeeds } from "../connectors/words.js";
import { layOut } from "../principles/rule.js";
import { onboardHinglishSeeds } from "./onboard/copy.js";
import { contentIn, phrasesOf } from "./say.js";
import { isVerbatim, stripVerbatim } from "./verbatim.js";
import { homeLineSeeds, settingsHinglishSeeds } from "./settingsWords.js";
import type {
  ActionRef,
  ActionSpec,
  BootstrapResponse,
  Node,
  ScreenResponse,
} from "../../../shared/types/sdui.js";

type AnyResponse = BootstrapResponse | ScreenResponse;

/** Tulmi language code → human name used in the translation prompt. */
const LANGUAGE_NAMES: Record<string, string> = {
  hi: "Hindi", es: "Spanish", fr: "French", ar: "Arabic", pt: "Portuguese",
  de: "German", it: "Italian", ru: "Russian", ja: "Japanese", ko: "Korean",
  zh: "Chinese (Simplified)", bn: "Bengali", ta: "Tamil", te: "Telugu",
  mr: "Marathi", gu: "Gujarati", pa: "Punjabi", ur: "Urdu", tr: "Turkish",
  id: "Indonesian", vi: "Vietnamese", th: "Thai", nl: "Dutch",
  hinglish:
    "Hinglish (Hindi written in Latin/Roman script — casual, modern Indian texting style)",
};

/** Right-to-left languages (the app reads the hint below to flip layout). */
const RTL = new Set(["ar", "he", "fa", "ur"]);

/** Exact strings we never translate (brand, etc.). */
const KEEP = new Set(["X0 Bot", "X0"]);

const BRAND_NOTE = "Never translate the brand name 'X0 Bot', its short form 'X0', or the bots' names 'Xode', 'Keylessbord' and 'Nudj' — keep them exactly.";

/**
 * The language to translate into, or null for English.
 *
 * THE CODE IS A USER'S OWN STRING — the profile stores whatever the app sent,
 * up to 35 characters — and it names the cache FILE and is spoken into the
 * translation prompt. "../../x" wrote a .json wherever the process could
 * write; a sentence in its place was an instruction to the translator; and
 * every distinct string was a fresh paid translation of the whole UI. So only
 * a language code a runtime can name gets through; anything else is English.
 * English in any region ("en-US") is English too, not a translation job.
 */
function langInfo(language: string | undefined): { code: string; name: string } | null {
  const code = (language || "").trim().toLowerCase();
  if (!code || code === "auto" || code.split("-")[0] === "en") return null;
  if (Object.hasOwn(LANGUAGE_NAMES, code)) return { code, name: LANGUAGE_NAMES[code]! };
  if (!/^[a-z]{2,3}(?:-[a-z0-9]{2,8}){0,2}$/.test(code)) return null;
  try {
    const name = new Intl.DisplayNames(["en"], { type: "language" }).of(code);
    return name && name.toLowerCase() !== code ? { code, name } : null;
  } catch {
    return null;
  }
}

function isTranslatable(s: string): boolean {
  const t = s.trim();
  if (!t) return false;
  if (KEEP.has(t)) return false;
  if (t.startsWith("@") || t.startsWith("$")) return false; // label / state refs
  if (/^https?:\/\//i.test(t)) return false;
  return /\p{L}/u.test(t); // must contain a letter (skip pure emoji/symbols/numbers)
}

// ---------------------------------------------------------------------------
// Tree transforms — visit only the fields that hold user-facing copy.
// `fn` is applied in two passes: once to COLLECT strings, once to REPLACE them.
// ---------------------------------------------------------------------------

type StrFn = (s: string) => string;

function transformActionRef(ref: ActionRef, fn: StrFn): ActionRef {
  return typeof ref === "string" ? ref : transformActionSpec(ref, fn);
}

function transformActionSpec(a: ActionSpec, fn: StrFn): ActionSpec {
  switch (a.kind) {
    case "toast":
      return { ...a, message: fn(a.message) };
    case "snackbar":
      // Its own copy (message + actionLabel) plus an optional inline action
      // (onAction) whose nested toast/speak copy must be translated too.
      return {
        ...a,
        message: fn(a.message),
        actionLabel: a.actionLabel ? fn(a.actionLabel) : a.actionLabel,
        onAction: a.onAction ? transformActionRef(a.onAction, fn) : a.onAction,
      };
    case "speak":
      return { ...a, text: fn(a.text) };
    case "setState":
      // Only translate state values that clearly hold display text.
      return typeof a.value === "string" &&
        /(?:^|\.)(status|message|label|title|text|hint|caption|toast)$/i.test(a.path)
        ? { ...a, value: fn(a.value) }
        : a;
    case "sequence":
    case "parallel":
      return { ...a, actions: a.actions.map((r) => transformActionRef(r, fn)) };
    case "requestPermission":
    case "requestPushPermission":
      return {
        ...a,
        onGranted: a.onGranted ? transformActionRef(a.onGranted, fn) : a.onGranted,
        onDenied: a.onDenied ? transformActionRef(a.onDenied, fn) : a.onDenied,
        // "Turn it on in Settings" is said here, so it is translated too.
        ...("onBlocked" in a && a.onBlocked ? { onBlocked: transformActionRef(a.onBlocked, fn) } : {}),
      };
    case "armFlowSession":
    case "completeKeyboardHandoff":
    case "cancelKeyboardHandoff":
      // Carry only an onSuccess callback ref.
      return { ...a, onSuccess: a.onSuccess ? transformActionRef(a.onSuccess, fn) : a.onSuccess };
    case "biometricPrompt":
      // Its reason is what the system dialog says; the three branches carry theirs.
      return {
        ...a,
        reason: a.reason ? fn(a.reason) : a.reason,
        onSuccess: a.onSuccess ? transformActionRef(a.onSuccess, fn) : a.onSuccess,
        onError: a.onError ? transformActionRef(a.onError, fn) : a.onError,
        onUnavailable: a.onUnavailable ? transformActionRef(a.onUnavailable, fn) : a.onUnavailable,
      };
    case "condition":
      return {
        ...a,
        then: transformActionRef(a.then, fn),
        else: a.else ? transformActionRef(a.else, fn) : a.else,
      };
    case "callEndpoint":
    case "connector.connect":
    case "download":
    case "pickImage":
    case "pickDocument":
    case "scanQR":
    case "iap.showPaywall":
    case "iap.subscribe":
    case "iap.restore":
      // Each carries optional onSuccess/onError refs that may be inline specs
      // with nested copy (a toast on failure, a speak on success).
      return {
        ...a,
        onSuccess: a.onSuccess ? transformActionRef(a.onSuccess, fn) : a.onSuccess,
        onError: a.onError ? transformActionRef(a.onError, fn) : a.onError,
      };
    default:
      return a;
  }
}

// Prop keys on a Node whose value is user-facing display text — the whole set
// the SDUI catalog uses today. Add here whenever a new copy-bearing prop lands
// in shared/types/sdui.ts; the transformer walks the same set both passes so a
// new prop is silently untranslated until it's on this list.
const NODE_TEXT_PROPS = [
  "content",
  "label",
  "placeholder",
  "title",
  "subtitle",
  "heading",
  "text",
  "message",
  "hint",
  "caption",
  // NOTE: "value" is deliberately NOT translated. Selection controls (tone /
  // language chips, radio rows) carry their IDENTIFIER in `value` ("formal",
  // "casual", "en") and their display copy in `label`/`content` — translating
  // `value` would rewrite the identifier ("formal"→"formell") and break the
  // selection for every non-English user. The rare display-only `value` (e.g. a
  // settings KeyValue "You") simply stays untranslated, which is acceptable.
  "emptyLabel",
  "helper",
  "helperText",
  "footer",
  "header",
] as const;

// Some props hold an array of strings (chips, quick replies) — treat every
// element the same as a scalar copy prop.
const NODE_TEXT_ARRAY_PROPS = ["chips", "options", "choices", "items"] as const;

// A node type whose copy is in props of its own, named here for that type only: a generic
// prop name elsewhere may be an identifier.
const NODE_TYPE_TEXT_PROPS: Record<string, { props: readonly string[]; rows?: { key: string; fields: readonly string[] } }> = {
  // The new onboarding (experience/onboard/): what Blip says, and the sign-in
  // controls' own lines. Their {len}, {to} are filled by the app afterwards.
  BlipSpot: { props: ["say"] },
  CodeEntry: { props: ["sentTo", "waitLabel", "okLabel", "failLabel", "resendLabel", "wrongLabel", "wrongEmailLabel", "changeLabel"] },
  SwipePill: { props: ["submitLabel"] },
  // The mic button's words while it listens and while it writes (its idle one is a `label`).
  VoiceButton: { props: ["stopLabel", "transcribingLabel"] },
  // The Mac's own Accessibility row on Keylessbord's first-run steps (firstRun/keyStep.ts, keybotCard.ts, arrivalCard.ts).
  // Its rows' `key` is an identifier and stays as it is.
  DeskAskSetup: {
    props: ["eyebrow", "titleEm", "lede", "on", "allow", "allowAgain", "turnOff", "restart", "restartButton"],
    rows: { key: "rows", fields: ["title", "sub"] },
  },
};

function transformNode(node: Node, fn: StrFn): Node {
  // Somebody's own words (a chat bubble, a bot's answer): not collected, not rewritten, nor anything under it.
  if (isVerbatim(node)) return node;
  const out: Node = { ...node };
  if (node.props) {
    const p: Record<string, unknown> = { ...node.props };
    // A line of phrases with names and times in them (say.ts): the phrases are translated, and its words are put together from them.
    // What is already in `content` is that same line in English, with the names in it: never sent.
    const said = phrasesOf(node);
    for (const key of NODE_TEXT_PROPS) {
      if (said && key === "content") p[key] = contentIn(said, fn);
      else if (typeof p[key] === "string") p[key] = fn(p[key] as string);
    }
    for (const key of NODE_TEXT_ARRAY_PROPS) {
      const v = p[key];
      if (Array.isArray(v)) {
        p[key] = v.map((item) =>
          typeof item === "string"
            ? fn(item)
            : item && typeof item === "object"
              ? {
                  ...(item as Record<string, unknown>),
                  ...(typeof (item as { label?: unknown }).label === "string"
                    ? { label: fn((item as { label: string }).label) }
                    : {}),
                  ...(typeof (item as { title?: unknown }).title === "string"
                    ? { title: fn((item as { title: string }).title) }
                    : {}),
                }
              : item,
        );
      }
    }
    const own = typeof node.type === "string" && Object.hasOwn(NODE_TYPE_TEXT_PROPS, node.type) ? NODE_TYPE_TEXT_PROPS[node.type] : undefined;
    if (own) {
      for (const key of own.props) {
        if (typeof p[key] === "string") p[key] = fn(p[key] as string);
      }
      const rows = own.rows ? p[own.rows.key] : undefined;
      if (own.rows && Array.isArray(rows)) {
        const fields = own.rows.fields;
        p[own.rows.key] = rows.map((row) => {
          if (!row || typeof row !== "object") return row;
          const r: Record<string, unknown> = { ...(row as Record<string, unknown>) };
          for (const f of fields) if (typeof r[f] === "string") r[f] = fn(r[f] as string);
          return r;
        });
      }
    }
    out.props = p;
  }
  if (node.children) out.children = node.children.map((c) => transformNode(c, fn));
  if (node.on) {
    const on: Record<string, ActionRef> = {};
    for (const [event, ref] of Object.entries(node.on)) {
      on[event] = transformActionRef(ref as ActionRef, fn);
    }
    out.on = on as Node["on"];
  }
  return out;
}

/**
 * FLAGS THAT CARRY WORDS. Flags are values, not copy, so the walk above never
 * looked at them — and these few hold what a person reads: the desktop's tray,
 * rail, gate and notifications (`desktop.shell`), the tray's tone names, and
 * the names of Android's kinds of push. Only the named leaves move; everything beside them
 * (an id, a layout number, a CSS gradient) is an identifier and stays.
 * Country names are not here: the runtime names a region in any language
 * itself (localizeCountries), with no translation to pay for.
 */
const SHELL_WORD_SECTIONS = ["gate", "rail", "tray", "notify"] as const;
const LIST_WORD_FLAGS: Record<string, readonly string[]> = {
  "desktop.tones": ["label"],
  // The names Android's settings show for each kind of push (the phone makes these channels).
  "push.android.channels": ["name", "description"],
};

function transformWordFlags(flags: Record<string, unknown>, fn: StrFn): Record<string, unknown> {
  const out = { ...flags };
  const shell = flags["desktop.shell"];
  if (shell && typeof shell === "object" && !Array.isArray(shell)) {
    const s: Record<string, unknown> = { ...(shell as Record<string, unknown>) };
    for (const section of SHELL_WORD_SECTIONS) {
      const words = s[section];
      if (!words || typeof words !== "object" || Array.isArray(words)) continue;
      s[section] = Object.fromEntries(Object.entries(words as Record<string, unknown>)
        .map(([k, v]) => [k, typeof v === "string" ? fn(v) : v]));
    }
    out["desktop.shell"] = s;
  }
  for (const [key, fields] of Object.entries(LIST_WORD_FLAGS)) {
    const list = flags[key];
    if (!Array.isArray(list)) continue;
    out[key] = list.map((item) => {
      if (!item || typeof item !== "object") return item;
      const r: Record<string, unknown> = { ...(item as Record<string, unknown>) };
      for (const f of fields) if (typeof r[f] === "string") r[f] = fn(r[f] as string);
      return r;
    });
  }
  return out;
}

/** `auth.countries`' names in the person's language, from the runtime's own region names
 *  (Intl.DisplayNames), so no translation is paid for. A language it cannot name (Hinglish)
 *  keeps the English names, which is what those readers use. */
function localizeCountries(flags: Record<string, unknown> | undefined, code: string): Record<string, unknown> | undefined {
  const list = flags?.["auth.countries"];
  if (!flags || !Array.isArray(list)) return flags;
  let names: Intl.DisplayNames;
  try { names = new Intl.DisplayNames([code], { type: "region" }); } catch { return flags; }
  return {
    ...flags,
    "auth.countries": list.map((c) => {
      if (!c || typeof c !== "object") return c;
      const iso = (c as { iso?: unknown }).iso;
      if (typeof iso !== "string" || !/^[A-Z]{2}$/.test(iso)) return c;
      let name: string | undefined;
      try { name = names.of(iso); } catch { name = undefined; }
      return name && name !== iso ? { ...(c as Record<string, unknown>), name } : c;
    }),
  };
}

function transformResponse<T extends AnyResponse>(resp: T, fn: StrFn): T {
  // We rebuild a shallow copy and only touch copy-bearing fields. Cast to a
  // loose shape because bootstrap and screen responses share no base type.
  const out = { ...(resp as unknown as Record<string, unknown>) };

  if (out.flags && typeof out.flags === "object" && !Array.isArray(out.flags)) {
    out.flags = transformWordFlags(out.flags as Record<string, unknown>, fn);
  }

  if (typeof out.title === "string") out.title = fn(out.title);

  const nav = out.navigation as { kind?: string; tabs?: Array<{ title: string }> } | undefined;
  if (nav?.kind === "tabs" && Array.isArray(nav.tabs)) {
    out.navigation = {
      ...nav,
      tabs: nav.tabs.map((t) => ({ ...t, title: fn(t.title) })),
    };
  }

  if (out.labels && typeof out.labels === "object") {
    const labels: Record<string, string> = {};
    for (const [k, v] of Object.entries(out.labels as Record<string, string>)) {
      labels[k] = typeof v === "string" ? fn(v) : v;
    }
    out.labels = labels;
  }

  if (out.update && typeof out.update === "object") {
    const u = { ...(out.update as Record<string, unknown>) };
    for (const k of ["title", "message", "cta"]) {
      if (typeof u[k] === "string") u[k] = fn(u[k] as string);
    }
    out.update = u;
  }

  if (out.root) out.root = transformNode(out.root as Node, fn);
  if (Array.isArray(out.blocks)) {
    out.blocks = (out.blocks as Node[]).map((n) => transformNode(n, fn));
  }
  if (out.actions && typeof out.actions === "object") {
    const actions: Record<string, ActionSpec> = {};
    for (const [k, v] of Object.entries(out.actions as Record<string, ActionSpec>)) {
      actions[k] = transformActionSpec(v, fn);
    }
    out.actions = actions;
  }

  return out as unknown as T;
}

// ---------------------------------------------------------------------------
// Translation memory: per-language { english → translated }, memory + disk.
// ---------------------------------------------------------------------------

const memory = new Map<string, Map<string, string>>();
const locks = new Map<string, Promise<unknown>>();

function cacheDir(): string {
  return join(process.cwd(), "data", "i18n");
}

async function loadDisk(code: string): Promise<Map<string, string>> {
  try {
    const buf = await readFile(join(cacheDir(), `${code}.json`), "utf8");
    return new Map(Object.entries(JSON.parse(buf) as Record<string, string>));
  } catch {
    return new Map();
  }
}

async function saveDisk(code: string, cache: Map<string, string>): Promise<void> {
  try {
    await mkdir(cacheDir(), { recursive: true });
    await writeFile(
      join(cacheDir(), `${code}.json`),
      JSON.stringify(Object.fromEntries(cache), null, 2),
      "utf8",
    );
  } catch {
    /* best-effort: cache is an optimization, not a requirement */
  }
}

/** Serialize work per language so concurrent requests don't double-translate. */
async function withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = locks.get(key) ?? Promise.resolve();
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  locks.set(key, prev.then(() => gate));
  await prev.catch(() => {});
  try {
    return await fn();
  } finally {
    release();
  }
}

let _client: OpenAI | null = null;
function client(): OpenAI {
  if (!_client) {
    const cfg = getConfig();
    _client = new OpenAI({
      apiKey: cfg.OPENROUTER_API_KEY,
      baseURL: "https://openrouter.ai/api/v1",
      // Bounded like every other client here. The call runs under the
      // language's lock, so the SDK default (~10 min, retried twice) held
      // every bootstrap in that language for up to half an hour on one hung
      // upstream.
      timeout: 60_000,
      maxRetries: 1,
      defaultHeaders: {
        "HTTP-Referer": cfg.OPENROUTER_APP_URL,
        "X-Title": cfg.OPENROUTER_APP_NAME,
      },
    });
  }
  return _client;
}

function buildPrompt(languageName: string, items: string[]): string {
  return [
    `Translate each UI string below into ${languageName}.`,
    "Rules:",
    "- Natural, concise, in a clean and friendly product tone.",
    "- Preserve emoji, leading/trailing spaces, and line breaks exactly where they are.",
    "- Keep short labels short; keep ALL-CAPS words emphatic if the script supports caps.",
    "- Keep {placeholders} in braces exactly as they are.",
    `- ${BRAND_NOTE}`,
    "- No quotes, numbering, or commentary.",
    'Return ONLY a JSON object {"items": ["...", ...]} whose array has EXACTLY the same length and order as the input.',
    "",
    "Input JSON:",
    JSON.stringify(items),
  ].join("\n");
}

async function translateViaLLM(languageName: string, items: string[]): Promise<string[]> {
  const cfg = getConfig();
  if (!cfg.OPENROUTER_API_KEY || items.length === 0) return [];
  try {
    const res = await client().chat.completions.create({
      model: cfg.CLEANUP_MODEL,
      temperature: 0.2,
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content:
            layOut({
              who: "You are a professional UI localizer: you put the words on the X0 Bot app's screens into another language.",
              serves: "The person reads your words on the app's buttons and screens.",
              rules: [], form: "ONLY valid JSON: no prose, no markdown.",
            }),
        },
        { role: "user", content: buildPrompt(languageName, items) },
      ],
    });
    const raw = res.choices[0]?.message?.content ?? "";
    const parsed = JSON.parse(raw) as unknown;
    const arr = Array.isArray(parsed)
      ? parsed
      : (parsed as { items?: unknown }).items;
    if (!Array.isArray(arr)) return [];
    return arr.map((x) => (typeof x === "string" ? x : ""));
  } catch (err) {
    console.error("[i18n] translation failed:", (err as Error).message);
    return [];
  }
}

let hinglishSeedsOnce: Map<string, string> | undefined;
let onboardSeedsOnce: Map<string, string> | undefined;
let homeSeedsOnce: Map<string, string> | undefined;
let settingsSeedsOnce: Map<string, string> | undefined;

/**
 * The screens that speak settingsWords.ts: Settings (phone and desk), the
 * home pages' greeting, the empty, working and error states (History, Notes,
 * Tasks, Connected apps) and the page that has the renamed tab. A bootstrap
 * carries the tab labels, so it is one of them too.
 */
const SETTINGS_SCREENS: ReadonlySet<string> = new Set([
  "settings", "desk_settings", "history", "desk_history", "desk_notes", "desk_note", "desk_today", "desk_train", "desk_tasks",
  "assistant_apps", "assistant_tasks", "assistant_ask", "assistant_approve", "personality",
]);

/**
 * The new onboarding's Hinglish, which belongs to ITS screen and to nothing
 * else. Seeds are keyed by the English line, and a few of the onboarding's are
 * the same English as a line another screen already has in a different Hinglish
 * ("Try saying" on Ask, "Continue" on Add by link). Merged into the shared
 * seeds, one would win everywhere and silently reword a screen nobody touched;
 * applied on top of the screen it is for, each keeps its own. They also win
 * over the cache here: a short word like "Continue" is likely in it already as
 * the model's guess from some other screen.
 */
function onboardingLines(resp: AnyResponse, code: string): Map<string, string> | undefined {
  if (code !== "hinglish") return undefined;
  const id = (resp as { screenId?: unknown }).screenId;
  if (id === "onboard") return (onboardSeedsOnce ??= onboardHinglishSeeds());
  // Home's time-aware line (the old app's, settingsWords dayLineAfterGreeting), in its own Hinglish.
  if (id === "bots.home") return (homeSeedsOnce ??= homeLineSeeds());
  // The settings words are the design's own lines, used as written, on the
  // screens that draw them (and on the bootstrap, for the tab labels).
  if (typeof id === "string" ? SETTINGS_SCREENS.has(id) : "navigation" in (resp as object)) return (settingsSeedsOnce ??= settingsHinglishSeeds());
  return undefined;
}

async function ensureTranslations(
  code: string,
  name: string,
  strings: string[],
): Promise<Map<string, string>> {
  return withLock(code, async () => {
    let cache = memory.get(code);
    if (!cache) {
      cache = await loadDisk(code);
      memory.set(code, cache);
    }
    // The design's own Hinglish for the assistant's words is used as written,
    // not guessed at by the model (connectors/words.ts).
    if (code === "hinglish") {
      hinglishSeedsOnce ??= hinglishSeeds([...CATALOG, GMAIL_DEF].map((c) => c.name), [...CATALOG, GMAIL_DEF]);
      for (const [from, to] of hinglishSeedsOnce) if (!cache.has(from)) cache.set(from, to);
    }
    const missing = strings.filter((s) => !cache!.has(s));
    if (missing.length > 0) {
      const translated = await translateViaLLM(name, missing);
      let changed = false;
      for (let i = 0; i < missing.length; i++) {
        const t = translated[i];
        if (typeof t === "string" && t.trim()) {
          cache!.set(missing[i], t);
          changed = true;
        }
      }
      if (changed) await saveDisk(code, cache!);
    }
    return cache!;
  });
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Return `resp` with every user-facing string translated into `language`.
 * "en"/"auto"/unknown-empty pass through unchanged. Safe on any bootstrap or
 * screen response; never throws (falls back to English per missing phrase).
 */
export async function localize<T extends AnyResponse>(
  resp: T,
  language: string | undefined,
): Promise<T> {
  return stripMarks(await translateScreen(resp, language));
}

/** Have these lines ready in a language (phraseNow), translated once and kept: for words said rather than drawn (agent/theirLanguage.ts). */
export async function preparePhrases(language: string, lines: readonly string[]): Promise<void> {
  const info = langInfo(language);
  if (info && !lines.every((l) => memory.get(info.code)?.has(l))) await ensureTranslations(info.code, info.name, [...lines]);
}
/** A line in that language if it is ready, now, with no waiting; null when it is not. */
export function phraseNow(language: string, line: string): string | null {
  const info = langInfo(language);
  return (info && memory.get(info.code)?.get(line)?.trim()) || null;
}

/** How long a screen waits for words not yet translated before it goes out with those in English. */
export const LOCALIZE_WAIT_MS = 700;

/** Take the verbatim mark off every node of a screen (same object where there was none). Runs on every path. */
function stripMarks<T extends AnyResponse>(resp: T): T {
  const r = resp as unknown as { root?: Node; blocks?: Node[] };
  const root = r.root ? stripVerbatim(r.root) : undefined;
  const blocks = Array.isArray(r.blocks) ? r.blocks.map(stripVerbatim) : undefined;
  const same = root === r.root && (!blocks || blocks.every((b, i) => b === r.blocks![i]));
  if (same) return resp;
  return { ...(resp as object), ...(root ? { root } : {}), ...(blocks ? { blocks } : {}) } as T;
}

async function translateScreen<T extends AnyResponse>(
  resp: T,
  language: string | undefined,
): Promise<T> {
  const info = langInfo(language);
  if (!info) return resp;

  // The lines a screen owns outright (the new onboarding's Hinglish) are not
  // the translator's to look up at all.
  const own = onboardingLines(resp, info.code);

  // Pass 1 — collect translatable strings.
  const found = new Set<string>();
  transformResponse(resp, (s) => {
    if (isTranslatable(s) && !own?.has(s)) found.add(s);
    return s;
  });
  if (found.size === 0 && !own) return resp;

  // Translate (cached) then Pass 2 — substitute.
  // A screen never waits long on the model: words not ready in LOCALIZE_WAIT_MS go out in English this time, the
  // translation finishes behind the response and fills the cache, and the next fetch has them.
  let map = new Map<string, string>();
  if (found.size > 0) {
    const pending = ensureTranslations(info.code, info.name, [...found]);
    pending.catch(() => {});
    let timer: ReturnType<typeof setTimeout> | undefined;
    map = await Promise.race([
      pending,
      new Promise<Map<string, string>>((resolve) => { timer = setTimeout(() => resolve(memory.get(info.code) ?? new Map()), LOCALIZE_WAIT_MS); }),
    ]).catch(() => new Map<string, string>());
    if (timer) clearTimeout(timer);
  }
  // An empty translation is a missing one, not a blank label. `??` treated ""
  // as an answer, so any string the model returned empty for — short button
  // words were the ones it dropped — rendered as nothing on every screen for
  // every non-English user. The source text is always the better fallback.
  const localized = transformResponse(resp, (s) => {
    const mine = own?.get(s);
    if (mine !== undefined) return mine;
    const t = map.get(s);
    return typeof t === "string" && t.trim() ? t : s;
  });
  const withFlags = localized as unknown as { flags?: Record<string, unknown> };
  if (withFlags.flags && Array.isArray(withFlags.flags["auth.countries"])) {
    withFlags.flags = localizeCountries(withFlags.flags, info.code);
  }

  // RTL languages: tell the app to flip layout (bootstrap only).
  if (RTL.has(info.code.split("-")[0]!) && "navigation" in (localized as unknown as Record<string, unknown>)) {
    const b = localized as BootstrapResponse;
    b.flags = { ...(b.flags ?? {}), textDirection: "rtl" };
  }
  return localized;
}

/**
 * THE KEYBOARD'S WORDS in the person's language: `labels` of
 * GET /v1/keyboard/config ("Out of free words — open Tailzu to get more."),
 * which went out in English to everyone. Only the labels: the rest of a
 * keyboard config is keys, and a key's "q" is not a word to translate.
 *
 * A keyboard is opened mid-sentence and must not wait on a translator, so a
 * language's first request waits at most `waitMs`; whatever is not ready by
 * then goes out in English, the translation finishes behind it, and the next
 * fetch (the config is asked for again within a minute) has it.
 */
export async function localizeKeyboardLabels<T extends { labels?: Record<string, string> }>(
  config: T,
  language: string | undefined,
  waitMs = 1500,
): Promise<T> {
  const info = langInfo(language);
  const labels = config.labels;
  if (!info || !labels || typeof labels !== "object") return config;
  const found = [...new Set(Object.values(labels).filter((v): v is string => typeof v === "string" && isTranslatable(v)))];
  if (!found.length) return config;
  const pending = ensureTranslations(info.code, info.name, found);
  pending.catch(() => {});
  let timer: ReturnType<typeof setTimeout> | undefined;
  const map = await Promise.race([
    pending,
    new Promise<Map<string, string>>((resolve) => { timer = setTimeout(() => resolve(memory.get(info.code) ?? new Map()), waitMs); }),
  ]).catch(() => new Map<string, string>());
  if (timer) clearTimeout(timer);
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(labels)) {
    const t = typeof v === "string" ? map.get(v) : undefined;
    out[k] = typeof t === "string" && t.trim() ? t : v;
  }
  return { ...config, labels: out };
}
