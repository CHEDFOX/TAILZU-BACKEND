/**
 * Flow — API contract (source of truth).
 *
 * This file defines the shape of every request/response between the clients
 * (Android keyboard, later iOS) and the backend. Keep it framework-free so it
 * can be imported by the backend directly and mirrored by the Android app.
 */

// ---------------------------------------------------------------------------
// Shared value types
// ---------------------------------------------------------------------------

/** Audio container the client is sending. */
export type AudioFormat = "wav" | "m4a" | "webm" | "mp3" | "ogg" | "flac";

/**
 * Language hint for transcription + cleanup. Tulmi targets most world
 * languages, so this is open-ended: any ISO-639-1 code (e.g. "es", "fr", "ar",
 * "ja") is accepted. The named values are conveniences:
 * - "auto"     : let the model detect (default; best for spontaneous speech)
 * - "hi"       : primarily Hindi
 * - "en"       : primarily English
 * - "hinglish" : explicit Hindi/English code-switching (the flagship case)
 *
 * For any code-switching (Spanglish, Arabic/English, etc.), prefer "auto".
 */
export type LanguageHint = "auto" | "hi" | "en" | "hinglish" | (string & {});

/**
 * What the user is typing into, used to adapt tone/format.
 * Free-form on the wire (any app name), but these are the ones we tune for.
 */
export type TargetAppHint =
  | "WhatsApp"
  | "Slack"
  | "Gmail"
  | "Email"
  | "Messages"
  | "Notes"
  | "Search"
  | "Code"
  | "Generic"
  | (string & {});

/** Usage we record per request for metering / free-tier enforcement. */
export interface UsageRecord {
  /** Length of audio processed, in seconds (the primary meter). */
  audioSeconds: number;
  /** Word count of the cleaned output (secondary meter). */
  words: number;
  /** Cleanup model that produced the output (CLEANUP_MODEL). */
  model: string;
}

/** Aggregated usage for the stats screen (this month + all-time). */
export interface UsageSummary {
  month: { words: number; audioSeconds: number; requests: number };
  total: { words: number; audioSeconds: number; requests: number };
  /** The caller's own calendar day, when their clock was given. */
  today?: { words: number; audioSeconds: number; requests: number };
}

/**
 * The usage meter (GET /v1/you/usage, tulmi/src/you/usage.ts): how much of this stretch and this month is used, as fractions (0.64 is
 * 64%; past 1 is over), and when each resets (epoch ms). A paid month is used in five stretches (days 1–4, 5–9, 10–15, 16–22, 23 to
 * the end); a plan without them is one stretch, the month. Never an amount: what the use cost is the server's own.
 */
export interface UsageMeter {
  plan: { id: string; name: string; paid: boolean; windows: boolean; carryOver: boolean; upgrade: boolean };
  stretch: { used: number; startsAt: number; resetsAt: number; n: number; of: number; days: number };
  month: { used: number; startsAt: number; resetsAt: number; days: number };
  state: "ok" | "near" | "out";
}

/** GET /v1/you/usage: the meter, and the lines a screen shows with it (near the limit, at it, how the stretches work). */
export interface UsageResponse { usage: UsageMeter; near: string | null; out: string | null; how: string }

/** Out of allowance: 429 with this body. `code` is the one every app already opens `quota.screenId` on. */
export interface UsageRefusalBody { code: "quota_exceeded"; reason: "usage_limit"; message: string; resetsAt: number; upgrade: boolean }

/**
 * A person's tiny bot, as Spaces draws them (src/botsBots/personLook.ts): the catalog's avatar id and one of the group colours,
 * both picked from their account id, so someone looks the same on a plan-sharing row as in the space they share.
 */
export interface PersonLookView { seed: string; avatar: string; color: string }

/**
 * GET /v1/botsapp/bots/plan/share — everything the sharing screens draw, from one read (src/billing/planShare.ts,
 * docs/plan-share.md). Nothing here is money and nothing here is somebody else's money: `hasPlan` is the only thing ever said
 * about another person's billing, and it is said only so the right row can be drawn. Whose plan a person is on is never told to
 * anyone but them.
 */
export interface PlanShareView {
  /** I have a live plan of my own, so I have something to share. */
  canShare: boolean;
  /** People on my plan, with how much of this month each of them has used (0–1 as a percentage, 0–100, rounded). */
  members: Array<{ userId: string; name: string; usedPct: number; look?: PersonLookView }>;
  /** Set when I am on someone else's plan: whose, since when, how much of the month everyone on it has used, and how much is mine. */
  on?: {
    ownerId: string; name: string; planName: string; since: number;
    monthUsedPct: number; myUsedPct: number; look?: PersonLookView;
  };
  /** Everyone I share a space with: the only people a plan may ever be shared with or asked from. */
  people: Array<{ userId: string; name: string; hasPlan: boolean; onMyPlan: boolean; look?: PersonLookView }>;
  /** Asks waiting for my answer. */
  asks: Array<{ id: string; askerId: string; name: string; about?: string; at: number; look?: PersonLookView }>;
  /** My own ask, still waiting on them (`waiting`, or `promised` once they said yes and have yet to buy). */
  asked?: { id: string; ownerId: string; name: string; at: number; look?: PersonLookView };
}

/**
 * Three continuous style dials (0–100). Continuous instead of enum so the
 * keyboard can offer a slider that Actually Feels Like a slider, and so we can
 * A/B different midpoints without a shape change.
 *
 *   formality: 0 = "yo" / 100 = "Dear Sir/Madam"
 *   length:    0 = terse / 100 = generous, spelled-out
 *   warmth:    0 = matter-of-fact / 100 = warm, personable
 */
export interface ToneDial {
  formality?: number;
  length?: number;
  warmth?: number;
}

/**
 * Per-target-app style override — the tone dial + emoji policy that should
 * apply when the user writes into this app specifically. Everything is optional;
 * unset fields inherit the top-level Personality. Sparse by design so an app
 * like "Slack" can override only formality without changing warmth.
 */
export interface AppStyle {
  dial?: ToneDial;
  formality?: "casual" | "neutral" | "formal";
  emoji?: "none" | "minimal" | "expressive";
  /** Free-form addendum for this app, e.g. "always thread-friendly". */
  note?: string;
  /** English letters here, whatever Personality.letters says. */
  letters?: "latin";
}

/**
 * Per-recipient hint — a plain-language note the user writes about a specific
 * contact ("my mom", "boss@work"). Non-normative — the LLM uses it as advice,
 * not a rule. Kept as a small list so the prompt stays finite.
 */
export interface RecipientHint {
  /** Free-form identifier (name, handle, or address). Compared verbatim. */
  recipient: string;
  /** e.g. "very close friend, keep it low-effort and funny". */
  hint: string;
}

/**
 * The user's personality / style profile. Set once in the app, stored in the
 * backend, and applied to every output so the text sounds like *them*. The app
 * may also pass an inline override per request.
 *
 * Legacy fields (tone/formality/emoji) still work — new fields (dial/appStyles/
 * recipientHints/watermark/learnFromSent) are additive and layer on top.
 */
export interface Personality {
  /** Free-text description of voice, e.g. "warm, concise, a little witty". */
  tone?: string;
  /** How formal the output should lean. */
  formality?: "casual" | "neutral" | "formal";
  /** How much emoji to use (only when it fits the app/context). */
  emoji?: "none" | "minimal" | "expressive";
  /** Preferred languages/scripts, in priority order (e.g. ["hinglish", "en"]). */
  languages?: LanguageHint[];
  /**
   * The letters dictation is written in: "latin" (the default) spells every language in English letters ("kal milte hain"),
   * "own" writes each language in its own ("कल मिलते हैं"). An app's style may keep English letters (AppStyle.letters).
   */
  letters?: "latin" | "own";
  /** Optional sign-off the user likes (only used where a sign-off fits). */
  signature?: string;
  /** Free-form extra instructions ("avoid exclamation marks", "use British spelling"). */
  customInstructions?: string;
  /** Word → replacement pairs from the Dictionary editor. Applied by the
   *  keyboard on device and stated to the writer, so a name the user always
   *  spells one way comes out that way. */
  dictionary?: Array<{ word: string; replacement: string }>;
  /** Personal dictionary: names, brands, jargon to spell exactly (one per line
   * or comma-separated). Biases speech-to-text and cleanup so the right
   * spellings come out. */
  vocabulary?: string;
  /** Text-expansion shortcuts, one per line as "trigger = expansion". The
   * cleanup step expands each trigger into its full text. */
  snippets?: string;
  /**
   * The read-aloud (TTS) voice the user picked — an OpenAI gpt-4o-mini-tts
   * voice id from the curated set (experience/ttsVoices.ts), e.g. "nova". Used
   * by /v1/speak when the client sends no voice of its own, and returned by
   * /v1/ask so the client knows which voice to request. Only an id that passes
   * `isValidTtsVoice` is ever stored; anything else is ignored, so an unknown
   * value can never reach OpenAI. Unset → the default voice ("nova").
   */
  ttsVoice?: string;

  /**
   * The evolving style portrait — a compact, LLM-maintained description of how
   * this user likes their refined text, learned from the Training tab's
   * variant picks (and bounded so it can never blow up the refine prompt).
   * `core` is tone-independent; `tones` carries per-tone notes keyed by tone
   * id; `examples` counts absorbed picks.
   */
  /**
   * When they first reached the tab shell — i.e. finished onboarding and
   * arrived in the app proper.
   *
   * Kept here rather than on the profile because personality is a JSON
   * document and the profile is columns: one is a field, the other a
   * migration. It is the only thing that separates "first visit" from "every
   * later visit", which is what decides the tab they open on.
   */
  shellSeenAt?: string;

  /**
   * When the Bots app's first-arrival card (the microphone, then the keyboard, over Home) was answered or put off
   * (routes/bots/botsFirstRun.ts, PUT /v1/bots/first-run/arrival). Unset: it is still due.
   */
  botsArrivalAt?: string;

  /**
   * Home's welcome back (routes/bots/botsFirstRun.ts, GET /v1/bots/first-run/arrival): when Home was last opened (written once
   * per visit, at most every half hour), the Home version they last saw, and whether a welcome back is waiting (set on a
   * visit after a long time away or on a newer Home; cleared by the PUT once it has played).
   */
  botsHomeSeenAt?: string;
  botsHomeVersion?: number;
  botsBackDue?: boolean;

  /**
   * The About you card (name and gender, on Home after a few visits; routes/bots/botsFirstRun.ts, GET/PUT
   * /v1/bots/first-run/about): how many visits so far (counted with botsHomeSeenAt, at most one a half hour), and whether
   * the card is done with. The card asks for nothing (App Review 5.1.1(v), (x)): "Not now" on either of its steps, and
   * finishing it however much was filled in, set `botsAboutSkipped`, and it is never due again.
   */
  botsVisits?: number;
  botsAboutSkipped?: boolean;
  /**
   * The username step of the About you card is answered (PUT /v1/bots/first-run/about { done: true }), so the card is never due
   * again. Its own flag, not botsAboutSkipped: that one was set by everyone who tapped "Not now" on the old name-and-gender card,
   * and keying the username card on it would mean those people never saw their username at all (docs/username.md).
   */
  botsUsernameDone?: boolean;

  /**
   * When the Bots app's "turn on notifications" card (on a phone's Home, once a bot is working or needs them) was answered:
   * notifications allowed, or "Not now" (routes/bots/botsPushAsk.ts, PUT /v1/bots/push-ask). Unset: it may still come up.
   */
  botsPushAskAt?: string;
  botsPushAnswer?: "granted" | "dismissed";

  /**
   * A second name of their own for the keyboard, beside Tailzu, which always
   * works too ("Zara, make it formal"). Set in Settings; letters, spaces,
   * apostrophes and hyphens, at most 24 characters (experience/assistantName).
   * "" or absent: Tailzu only.
   */
  assistantName?: string;

  /**
   * Which of this account's milestones have been reported to Meta (src/ads/
   * meta.ts), each with when: so each is reported once, ever. Server-owned:
   * a client's save never writes it (PUT /v1/personality drops it).
   */
  adsReported?: {
    registration?: string;
    keyboard?: string;
    firstDictation?: string;
  };

  stylePortrait?: {
    /** The prose summary. Still the thing every refine reads first. */
    core?: string;
    /**
     * Their own words, with what each one MEANS to them.
     *
     * A list rather than a sentence, because these are the part that must
     * accumulate: someone's slang is learned one word at a time over months,
     * and a prose paragraph rewritten each session forgets the ones that
     * happened not to come up. The meaning is what makes them usable — knowing
     * that this person says "jugaad" is preservation, knowing what they mean by
     * it is the difference between keeping the word and using it.
     */
    words?: Array<{ term: string; means: string }>;
    /** The handful of modes they actually write in, and when each shows up. */
    styles?: Array<{ name: string; when: string }>;
    /**
     * How they differ by time of day. Only ever written when the user's UTC
     * offset is known — a day-part computed against the wrong clock is worse
     * than no day-part at all.
     */
    rhythms?: Array<{ when: string; vibe: string }>;
    /** Per-voice notes, keyed by voice or tone id. */
    tones?: Record<string, string>;
    /** Last known offset from UTC, in minutes, sent by the app with its stats
     *  call. Without it, `rhythms` stays empty. */
    tzOffsetMinutes?: number;
    /** Deliberate training rounds: variants picked, spoken sessions finished. */
    examples?: number;
    /** Ordinary refines observed since the portrait was last rewritten from
     *  them. Most people train a handful of times and then just use the
     *  keyboard for months, so this is where nearly all the evidence is. */
    observed?: number;
    /** How many distinct sittings have fed this portrait. Sent to the writer
     *  so it knows whether what is already there is a first impression or a
     *  settled observation — one odd session should not overturn a habit seen
     *  across fifty. */
    sessions?: number;
    /** When this person first wrote anything we learned from. With sessions,
     *  it gives the portrait its own age. */
    firstSeenAt?: string;
    /** Last refine of any kind. A gap larger than PORTRAIT_SESSION_GAP_MINUTES
     *  is what ends a session and triggers the roll-up. */
    lastSeenAt?: string;
    updatedAt?: string;
  };

  // --- Style dials + per-context overrides (v2 additions) --------------------

  /** Continuous style dials — see ToneDial. Overrides `formality` when set. */
  dial?: ToneDial;
  /** Per-target-app overrides (e.g. { WhatsApp: { dial: { formality: 10 } } }). */
  appStyles?: Record<string, AppStyle>;
  /** Small list of per-contact hints applied when `recipient` matches. */
  recipientHints?: RecipientHint[];

  // --- Consent + trust flags -------------------------------------------------

  /**
   * If true, appends " · Tailzu" (or the localised equivalent) after outputs.
   * Opt-in growth mechanism — users get "sent with Tailzu" attribution.
   */
  watermark?: boolean;

  /**
   * Explicit consent for the backend to use recent outputs to improve the
   * user's saved style. If false, cleanup runs are single-shot and forgotten.
   * Default: unset → treat as false. Never inferred from anything else.
   */
  learnFromSent?: boolean;

  /**
   * Explicit consent for the backend to keep raw audio beyond the STT call.
   * Default: unset → treat as false. Today the backend deletes audio right
   * after the STT call regardless; this flag exists so a future feature (e.g.
   * "review my last dictation") can be opted into.
   */
  retainAudio?: boolean;

  /**
   * Explicit consent for the backend to keep a per-request history log
   * (input transcript/text + cleaned output) so the user can browse and
   * re-use their past cleanups. Default: unset → treat as false. Distinct
   * from `learnFromSent`: learning uses runs to improve the personality;
   * `retainHistory` just keeps the receipts. Either flag being true is
   * enough to enable history storage.
   */
  retainHistory?: boolean;

  /**
   * When the person agreed to have what they give X0 Bot (words, voice, the
   * pictures, files and screens they choose to share) sent to the AI services
   * that answer them (App Review 5.1.2(i); tulmi/src/privacy/aiConsent.ts).
   * Unset or null: not agreed, and nothing of theirs is sent. Never inferred.
   */
  aiConsentAt?: string | null;
  /** Which wording they agreed to (AI_CONSENT_VERSION); an older one is asked again. */
  aiConsentVersion?: number;
  /** When they last withdrew it, if they did. */
  aiConsentWithdrawnAt?: string | null;

  /**
   * Usage statistics from the phone app (PostHog: which screens and buttons are
   * used), only when the person turned them on in You › Privacy (App Review
   * 5.1.1(ii): consent first, even for anonymous usage data). Unset: off.
   */
  usageStats?: boolean;

  // --- Keyboard haptics ------------------------------------------------------
  /**
   * Every key buzzes. The master switch on the Haptics card.
   *
   * Independent of `hapticKeys`, not a superset of it: turning this off must
   * not silently discard the individual keys someone chose.
   */
  hapticsAll?: boolean;
  /**
   * The individual keys the user picked, by what they type (" ", ".", "a") or
   * by role ("shift", "backspace", "return", "space", "mic", "refine").
   * Lowercased, so a shifted key and the picker agree.
   *
   * A key listed here buzzes even when `hapticsAll` is off. Both default to
   * off: a keyboard that buzzes on every letter out of the box is a setting
   * people go hunting for how to turn OFF.
   */
  hapticKeys?: string[];

  // --- Preset selection + keyboard-pinning (v3 additions) --------------------
  // The main app now surfaces 12 hand-tuned starter voices ("presets"). The
  // user picks one, tunes its tone with a segmented toggle, and can pin up
  // to 6 to the keyboard for quick-swap without opening the app.

  /**
   * Currently selected preset id (see experience/personalityPresets.ts).
   * When set, the LLM system prompt gets the preset's promptStyle appended
   * on top of the user's other fields. Unset → treated as "signature".
   */
  activePresetId?: string;

  /**
   * Tone override for the active preset — one of "formal" / "casual" /
   * "very-casual" / "excited". Overrides the preset's defaultTone; layered
   * on top of `formality` and `dial.formality` when set.
   */
  activeTone?: string;

  /**
   * Ordered list of preset ids the user has pinned to the keyboard for
   * quick-swap. Max 6. Order matters: index 0 shows leftmost on the
   * keyboard's personality chip row.
   */
  pinnedPresetIds?: string[];

  /**
   * Per-user overrides for the built-in personality presets. Keyed by
   * preset id (e.g. "signature", "wispr", "kai") → partial preset shape.
   * Only the fields the user changes are stored; the built-in preset
   * supplies the rest via a merge on read. Lets a user rename a preset,
   * adjust its tagline / description / promptStyle
   * without changing the shipped preset list.
   *
   * Undefined / missing key → the built-in preset shows through as-is.
   */
  presetOverrides?: Record<string, {
    name?: string;
    tagline?: string;
    description?: string;
    defaultTone?: string;
    promptStyle?: string;
  }>;

}

/**
 * The kind of field they are writing in, as the client reads it: Android's
 * input type and IME action, iOS's keyboard traits, the desktop's
 * accessibility role. Never sent for a password field.
 */
export type FieldKind =
  | "search" | "url" | "email" | "number" | "phone" | "name" | "address"
  | "message" | "text" | "longtext";

/** Options that shape a request (shared by voice, typing, and screen modes). */
export interface CleanupOptions {
  /** App the user is typing into; drives tone + formatting. Default "Generic". */
  targetApp?: TargetAppHint;
  /** What kind of field it is, when the client can read it (see FieldKind). */
  fieldKind?: FieldKind;
  /** The field's own label or placeholder as they see it: "Search mail",
   *  "Subject", "Message #design". Text off their screen, so the server
   *  cleans and caps it (field.cleanLabel) before the writer sees it. */
  fieldLabel?: string;
  /**
   * What is on the screen AROUND the field, when the client can read it: the
   * conversation being replied to, the recipient, the subject, the page.
   * Other people's words. Reference only — the writer uses it to understand
   * this message (who "he" is, how a name is spelled, what is being replied
   * to) and never copies it or replies to it. The server fences and caps it.
   */
  surroundings?: string;
  /**
   * The screen is off limits: an app the client treats as sensitive (or a
   * private window, where the client has private windows off). The server
   * then writes from what they said alone — no surroundings, no prior text kept.
   */
  privateField?: boolean;
  /**
   * Said in a private (incognito) browser window. Read and written like any
   * other, and nothing of it is kept: no History entry, nothing learned.
   */
  privateWindow?: boolean;
  /**
   * The device's current UTC offset in minutes (e.g. 330 for IST, -480 for
   * PST), when the client sends it. Used for the "this morning / 2 min ago"
   * timing of the recent-dictations context, so a keyboard-only user whose
   * stored offset is stale still gets the right time of day. Overrides the
   * stored one for this request.
   */
  tzOffsetMinutes?: number;
  /** Language hint. Default "auto". */
  language?: LanguageHint;
  /**
   * Script the input was actually captured in, OBSERVED by the STT layer (not
   * declared by the user). Stated to the model as fact so romanized speech
   * can't be silently converted to a native script and vice-versa.
   */
  script?: string;
  /**
   * A second speech recognizer's reading of the same audio, present only when
   * it disagreed with the primary transcript. The writing step reconciles the
   * two before writing — two engines fail in different places, so each usually
   * holds part of the truth.
   */
  alternative?: string;
  /**
   * The recognizer's own confidence that it heard real, intelligible speech.
   * Observed like `script`, and stated to the writing step for the same
   * reason: it is what separates "they said this" from "this is my best guess
   * at what they said", and the writing step is the only place a mishearing
   * can still be repaired.
   *
   * Never sent by clients — the STT layer fills it in.
   */
  speechConfidence?: "high" | "low" | "unknown";
  /**
   * Personality override for this request. If omitted, the backend uses the
   * user's saved personality (resolved from their account).
   */
  personality?: Personality;
  /**
   * Values the snippet expander can interpolate into user snippets — e.g.
   * `sig = — {name}` becomes `— Alex` when variables.name === "Alex". Every
   * field is optional; unset variables resolve to an empty string.
   */
  variables?: {
    name?: string;
    email?: string;
    /** E.164 phone, for accounts that signed in with SMS and have no email. */
    phone?: string;
  };
  /**
   * What's already in the text field when this request fires — the existing
   * draft or the conversation so far. The assist step treats it as CONTEXT to
   * continue / revise / reply to, not as text to rewrite. Optional; omitted
   * when the field is empty.
   */
  context?: string;
  /**
   * The active tone id for this request ("none" | "formal" | "casual" |
   * "very-casual" | "excited" | a preset's tone). Drives the assist prompt's
   * voice. When omitted the backend falls back to the saved active tone.
   */
  tone?: string;
  /**
   * The active tone's own instruction text, sent INLINE by the client. When
   * present it defines the voice directly and overrides the built-in guidance
   * for `tone` — so a tone the user created seconds ago works with no
   * server-side registry (the backend never has to KNOW the tone, only receive
   * its prompt). Built-in tones can omit this and let the server fill the
   * default guidance. Capped server-side (see MAX_TONE_PROMPT).
   */
  tonePrompt?: string;
}

// ---------------------------------------------------------------------------
// REST: one-shot transcribe + clean  (POST /v1/transcribe-clean)
// ---------------------------------------------------------------------------
//
// Sent as multipart/form-data:
//   - field "audio": the audio file
//   - field "targetApp" (optional)
//   - field "language"  (optional)
//
// This is the simplest path: upload a whole clip, get polished text back. It is
// what the test script and early Android builds use before live streaming.

export interface TranscribeCleanResponse {
  /** The polished, insert-ready text. */
  cleanedText: string;
  /** The raw STT output, before cleanup (useful for debugging/QA). Empty when
   *  the clip held no speech: never paste it in place of an empty cleanedText
   *  when `noSpeech` is set. */
  transcript: string;
  usage: UsageRecord;
  /**
   * Put ONE space before `cleanedText` when appending it after the `context`
   * you sent. Computed from the two strings: false when there is no context,
   * when context already ends in whitespace, when cleanedText opens with
   * punctuation (",", ".", "?"…), or for Chinese/Japanese/Thai on both sides.
   * Older servers omit it; then join with a space unless one of those holds.
   */
  joinWithSpace?: boolean;
  /** The clip held no speech (silence, a breath, noise, or only words a
   *  recogniser invents on quiet). Paste nothing; a pause stretch shows nothing. */
  noSpeech?: boolean;
  /** Diagnostic: seconds of voice measured in the clip (null when it could not
   *  be measured) and, when text was withheld, why. */
  speech?: { voicedSeconds: number | null; dropped?: string };
  /** The request carried a `selection` (the text selected in the field when
   *  they started talking), and `cleanedText` is that selection rewritten as
   *  they asked, or the new words they said in its place. Paste it over the
   *  selection, with no space before it. */
  replacedSelection?: boolean;
}

// ---------------------------------------------------------------------------
// REST: typing-refine  (POST /v1/refine)
// ---------------------------------------------------------------------------
//
// The "smart autocorrect" mode: the user TYPED some rough text and wants it
// rewritten in the best way, in their personality + the target app's tone.
// No audio, no STT — just text in, polished text out.

export interface RefineRequest extends CleanupOptions {
  /** The raw text the user typed. */
  text: string;
  /** The text selected in the field when they started, if any. `text` is then
   *  what they said about it ("make this bullet points"), and the answer is
   *  the selection rewritten (see RefineResponse.replacedSelection). */
  selection?: string;
}

export interface RefineResponse {
  refinedText: string;
  usage: UsageRecord; // audioSeconds is 0 here
  /** Put ONE space before `refinedText` when appending it after `context`
   *  (see TranscribeCleanResponse.joinWithSpace). */
  joinWithSpace?: boolean;
  /** `refinedText` replaces the selection the request carried: paste it over
   *  the selection, with no space before it. */
  replacedSelection?: boolean;
}

// ---------------------------------------------------------------------------
// REST: screen-reply  (POST /v1/draft)
// ---------------------------------------------------------------------------
//
// The "screen bubble" / Share-sheet mode. The app captured what's on screen
// (e.g. an email/chat) and the user said/typed what they want to do. The
// backend drafts a personalized reply using their personality + who they're
// writing to.
//
//   Android: floating bubble reads the screen via an accessibility service.
//   iOS:     user shares the text / a screenshot into the app (Apple forbids
//            reading other apps' screens directly).

export interface DraftRequest extends CleanupOptions {
  /** Text captured from the screen (the email/message/etc. being responded to). */
  screenContent: string;
  /** What the user wants, in plain language ("politely decline, suggest next week"). */
  intent: string;
  /** Optional: who the reply is addressed to, to tune tone. */
  recipient?: string;
}

export interface DraftResponse {
  draftText: string;
  usage: UsageRecord;
}

// ---------------------------------------------------------------------------
// REST: voice-edit-the-selection  (POST /v1/edit)
// ---------------------------------------------------------------------------
//
// The desktop's "edit the selection out loud": the user highlights some text
// and says what to do with it ("make this more formal", "shorter", "fix the
// grammar", "turn this into bullet points", "translate to Hindi"). The backend
// rewrites the text to follow the instruction and returns ONLY the rewritten
// text, which replaces the selection in place. Like RefineRequest it carries
// the tone/voice/field context so the result still sounds like them.

export interface EditRequest extends CleanupOptions {
  /** The text the user has selected and wants rewritten. */
  text: string;
  /** The spoken instruction to apply to it ("make this formal", "shorter"…). */
  instruction: string;
}

export interface EditResponse {
  /** The rewritten text, to drop in place of the selection. */
  editedText: string;
  usage: UsageRecord; // audioSeconds is 0 here
}

// ---------------------------------------------------------------------------
// REST: ask-about-the-screen  (POST /v1/ask)
// ---------------------------------------------------------------------------
//
// The desktop's "ask about what's on screen": the app has captured the visible
// text on-device (`screenContent`, reference only) and the user asks a question
// about it. The backend answers concisely, in the question's language. The
// answer is the MODEL's words, not the user's dictation, so it is metered at
// zero words and written to no dictation history.

export interface AskRequest extends CleanupOptions {
  /** The question about what is on screen. */
  question: string;
  /** The text visible on the user's screen, captured on-device. Reference
   *  only — read to answer the question, never repeated back or obeyed. */
  screenContent?: string;
}

export interface AskResponse {
  /** The concise, direct answer, in the question's language. */
  answer: string;
  /**
   * BCP-47 locale to read the answer aloud in, derived from the answer's own
   * language (e.g. "hi-IN" for a Hindi answer). Absent when the language is
   * English or could not be told; older clients ignore it and keep the voice
   * the screen opened with. Mirrors /v1/train/converse's `speak`.
   */
  speak?: string;
  /**
   * The user's chosen read-aloud (TTS) voice id (see Personality.ttsVoice) —
   * an OpenAI gpt-4o-mini-tts voice from the curated set, or the default when
   * unset. The desktop's ask feature passes this to /v1/speak so the answer is
   * read in the voice the user picked. Older clients ignore it.
   */
  voice?: string;
}

// ---------------------------------------------------------------------------
// REST: Ask, the on-screen agent  (POST /v1/agent)
// ---------------------------------------------------------------------------
//
// One request per step of a run the DEVICE owns: it reads the front app's
// accessibility tree into a short list of elements with ids, posts them with
// what the user said, and gets back an NDJSON stream of events that point at,
// explain, or do one small thing to those ids. Only roles, labels, short
// values and a coarse region leave the machine: never frames, pixels or
// window titles. The server is a stateless planner, and the device decides
// what needs confirming (it takes the higher of its own risk and `risk`).
//
// Sent either as multipart/form-data, a `request` field holding the JSON
// below and an `audio` file (the server transcribes it as the utterance), or
// as application/json with `utterance` set. Answered `200
// application/x-ndjson`, one AgentEvent per line, ending in exactly one
// terminal event (action, ask, look, approve, done or error). Problems found before
// the stream starts are ordinary JSON errors (400/401/413/429). A step that
// ends the run on the server's side (done, error, ask, approve) sends a
// `receipt` just before its terminal event: how the run ended, why, and what
// it changed. It is not terminal, and a device that does not know it skips
// it, as it skips any event type it does not know.
//
// The picture path: a multipart step may also carry ONE `image` part
// (image/jpeg, image/png or image/webp, at most AGENT_IMAGE_MAX_BYTES: 413
// above it, 400 for another type or a second picture), a crop of what they
// asked about. A JSON body never carries one. With it the step skips the
// free paths and is answered about the picture by a model that can see, in
// show mode: it says and points, and never acts. The picture is the one
// thing from the screen that leaves the machine as pixels, and only when the
// person has allowed it for that app.
//
// The clip path: in place of the picture, a multipart step may carry ONE
// `video` part (video/webm or video/mp4, at most AGENT_VIDEO_MAX_BYTES: 413
// above it, 400 for another type, a second clip, or a clip beside a
// picture): a few seconds of the window in front, recorded while something
// played in it, with the computer's own sound when the device could hear it
// and never the microphone. Answered as the picture is, by a model that can
// watch, in show mode, and counted against the same day's pictures. Marks
// on a clip step may name element ids only: a place in a moving picture is
// no place on the screen now.
//
// Drawing: on either path the answer may mark the screen while it explains
// (a box, a circle, an arrow, numbered places), as `draw` events in the order
// the model wrote them among its sentences. A mark names what it is on by an
// element's id, or, on a step that carried a picture, by a place in that
// picture in picture units (0–1000 across and down it). The device turns
// both into screen positions itself; nothing about where things are goes
// the other way for it.
//
// Flow: a desktop that sends `flow: { v: 1, can }` with its steps is sent the
// server's decisions about how the step and the run go, as one `flow` event
// right after `heard` (AgentFlow): whether the card stays and listens again
// after the answer, how long the microphone waits, whether their words are
// their yes for ordinary steps, whether to look at a clip or a picture before
// answering, whether an ASK's answer opens the microphone at once. A step
// whose request did not ask for them gets no `flow` event, and the device
// decides all of that itself, as before. Safety floors stay on the device.

/** Where an element sits in its window, by thirds. Never a frame. */
export type AgentRegion = "tl" | "t" | "tr" | "l" | "c" | "r" | "bl" | "b" | "br";

/** One element of the front window, as the device's driver read it. */
export interface AgentElement {
  /** "e1".."eN" in walk order, valid until the next snapshot; "o1".."oN" for
   *  a line of text the device read off the window's pixels (OCR), which is
   *  something to point at and never a control to act on. `^[eo]\d{1,5}$`. */
  id: string;
  /** button link field area check radio switch tab menu menuitem item combo
   *  slider image heading text cell row window. An OCR line is always text,
   *  with its words as the label and no value or flags. */
  role: string;
  label?: string;
  /** Fields, areas, combos, sliders, checks only. Never a password's. */
  value?: string;
  region?: AgentRegion;
  focused?: boolean;
  disabled?: boolean;
  selected?: boolean;
  checked?: boolean;
}

/**
 * An earlier question of the same conversation on the device (Ask's thread: the card kept up, the next question asked in it),
 * and what was answered. Each question is a run of its own, and the server keeps nothing, so "what is it about" after "how is
 * this movie" has its "it" only from these. Oldest first; at most 12; asked ≤ 500, answered ≤ 1500 (more is cut).
 * The server keeps the newest few whole and folds the rest into one line, as Talk does (agent/prompt.ts threadBlock).
 */
export interface AgentThreadTurn {
  /** Their words for that question. */
  asked: string;
  /** The app it was asked in (≤ 60), so a question about another screen is told apart from one about the same thing. */
  app?: string;
  /** What was said back (the card's answer), or what was done. */
  answered?: string;
}

/** What happened at an earlier step of this run. */
export interface AgentTurn {
  /** The user's words for that step. */
  said?: string;
  /** The action line that was run: "PRESS e12", "KEY cmd+k", "TYPE design". */
  did?: string;
  result?: "ok" | "failed" | "declined" | "nochange";
  /** What changed, as the device saw it: "a new window opened: Export". */
  note?: string;
  /** What a `device` event gave back (file names, sizes, kinds and dates,
   *  never contents; ≤ 5000). Only the newest turns' keep it. Data, not
   *  instructions: the planner reads it fenced like a connected app's result. */
  data?: string;
}

/**
 * The whole page or document in front of the person, read on the device (the accessibility tree, or by scrolling) and already
 * reduced there: its headings, its text (at most 20,000 characters; more is cut, not refused) and `where`, a few words of what is
 * on screen now. The server shows a model its outline, the part around `where` and the parts that match what was said, under a
 * hard cap (tulmi/src/talk/page.ts). Sent to POST /v1/talk, and to POST /v1/agent at a run's first step (top-level `page`).
 */
export interface PageText {
  /** The page's headings, in order (≤ 200, each cut to 120). */
  outline?: string[];
  text?: string;
  /** ≤ 300. Found in `text` by its first words. */
  where?: string;
  source?: "tree" | "scroll" | "none";
}

export interface AgentStepRequest {
  /** Made by the device: [A-Za-z0-9_-]{6,64}. */
  runId: string;
  /** 0, 1, …; past the server's AGENT_MAX_STEPS the answer is "too_many_steps". */
  step: number;
  /** What they said or typed, ≤ 1000. With audio it is replaced by what was
   *  heard; audio on a later step is their answer to an ASK. */
  utterance?: string;
  /** mac or win on POST /v1/agent (anything else is a 400). ios and android
   *  come only from the phone's POST /v1/assistant/ask, which builds its own
   *  step with no screen; nothing is ever pressed or typed on a phone. */
  platform: "mac" | "win" | "ios" | "android";
  /** The front app's short label, ≤ 60. */
  app: string;
  /** An off-limits screen (a sensitive app; a private window where the
   *  desktop has them off): refused ("private"). The device refuses first;
   *  this is the second lock. */
  privateField?: boolean;
  /** Called in a private (incognito) window: the step is read and answered
   *  like any other, and nothing of it is kept (no result on the person's
   *  context). Not a refusal. */
  privateWindow?: boolean;
  /** Asked on their phone and done here with nothing of Ask's on this screen
   *  (tulmi/src/computer): the answer is words for the chat they asked in,
   *  so no board, card, look or voice is offered, and a question back ends
   *  the run. The server's own to say (computer/service.ts quietly): never
   *  read from a device. */
  fromPhone?: boolean;
  language?: string;
  tzOffsetMinutes?: number;
  /** What this computer can do for the planner besides the screen: "DeviceFiles"
   *  is the built-in "This computer" app (find, list, organise, move, copy,
   *  rename, make folders, trash, open and undo, on the person's own files,
   *  done by the desktop). Absent or empty: the planner is not offered it. */
  capabilities?: string[];
  screen: {
    /** ≤ AGENT_MAX_ELEMENTS (250); more is a 413. */
    elements: AgentElement[];
    /** The selected text in the focused element, ≤ 8000. */
    selection?: string;
    /** The focused field, when there is one. */
    field?: { kind: string; label?: string };
    /** Window text from OCR when the tree is thin, ≤ 4000. */
    text?: string;
  };
  /** ≤ 16, oldest first. */
  history?: AgentTurn[];
  /** The conversation's earlier questions and their answers (AgentThreadTurn), oldest first: data, as history is. */
  thread?: AgentThreadTurn[];
  /** The thread is what was asked and answered a little earlier, its card gone, not a conversation still open: "make it bigger" is
   *  then about the app in front, not about Ask's own words. */
  threadKept?: boolean;
  /** A LONG JOB's ledger (docs/long-jobs.md): the goal, the plan the planner wrote (STEPS), which of its steps are finished
   *  (PROGRESS), and the few facts worth keeping (a booking number, a total). The device keeps it and sends it every step, so a
   *  job of many steps never forgets its start when the oldest history turns fall off. Present once a do-run has a plan; with
   *  it the run may go to AGENT_JOB_MAX_STEPS. */
  job?: AgentJob;
  /** Only with an `image` part: what the picture is a crop of. One image on
   *  the screen ("element"), or the whole window. Where it is on the screen
   *  never leaves the device. */
  picture?: AgentPicture;
  /** Only with a `video` part: how long the clip is, and whether the computer's own sound is in it. */
  video?: AgentVideo;
  /** The whole page or document, at a run's first step only (later steps ignore it): the planner is shown it reduced, in
   *  <page>, so it understands more than what is on screen. Beside a picture too, never a clip. */
  page?: PageText;
  /** The FLOW INSTRUCTIONS this device obeys (AgentFlow, the `flow` event): sent on every step by a desktop that reads
   *  them. Absent, the server sends no `flow` event and the device runs the step's flow itself, as every desktop did before. */
  flow?: AgentFlowAsk;
}

/**
 * What a device says about flow instructions on a step (AgentStepRequest.flow).
 *
 * `v` is the highest version of the `flow` event it obeys; the server answers with the highest it can that is not above it
 * (today only 1), and with none at all when that is nothing. `can` is what the device could show the server on THIS step if
 * asked to look: "picture" (one still of the window or a part of it) and "clip" (a few seconds of it). Each is said only when
 * it could really be sent now: the person's pictures setting for the app is not "never", the device took a picture at the
 * question, nothing has been done to the screen since, and for a clip, a recorder is there and the window is not a private
 * one. The server never asks for a kind the device did not offer, so a `look` it sends because of `media` is one the device
 * can answer. An empty or missing `can` is "ask for nothing": the step is answered from the words and the screen's text.
 */
export interface AgentFlowAsk {
  v: number;
  can?: Array<"picture" | "clip">;
}

/**
 * THE FLOW INSTRUCTIONS, version 1: the server's decisions about how this step and this run go, which the desktop used to
 * make on its own (docs/ask-flow.md). Sent once, right after `heard`, on every step whose request asked for them
 * (AgentStepRequest.flow) and that got past the refusals. Every field is optional: one that is absent leaves that decision
 * where it was, the device's own (its knobs, its defaults). A device ignores fields it does not know, and a `flow` event of a
 * version it does not know, and then runs the step exactly as it would with no flow event at all.
 *
 * NONE OF IT IS A SAFETY DECISION. The device keeps its floors whatever this says: a sensitive app or a private window is
 * never pictured or recorded, the words that pay, delete or sign out and the chords that close, quit or delete always ask,
 * a muted conversation's microphone stays shut, and an open microphone is never kept open past the device's own ceiling.
 * The server can make a step more careful and a conversation shorter; it cannot make the device less careful than its floors.
 */
export interface AgentFlow {
  v: 1;
  /**
   * When this run ends with its answer: "listen" keeps the card up and opens the microphone again for the next question
   * (Ask's conversation); "close" lets the card go once the answer has been said, as a single question's card always did.
   * The device's conversation switch (desktop.agent.thread) still decides whether there can be a conversation at all: the
   * server can end one, never open a microphone the device has turned off.
   */
  afterAnswer?: "listen" | "close";
  /** With "listen": how long the reopened microphone waits for someone to speak before the conversation ends, ms. */
  idleMs?: number;
  /**
   * Their words are their yes for this run's ORDINARY steps: they gave a command (mode do) and nothing in what they said pays
   * or deletes, so opening the app, a press on a page, and the Enter that sends what they asked to send are not asked about
   * again. Set on step 0; a later step may only take it back (false). The server's own action risks follow it (risk.ts).
   * The device's own "always" words and destroying chords still ask (desktop run/risk.js floorRisk).
   */
  trusted?: boolean;
  /**
   * What the server wants to see to answer this step, decided from the question's words and the app: "clip" (something
   * moving: a few seconds of the window, clipSeconds long), "picture" (something drawn: one still), "none" (the words and the
   * screen's text will do). With "clip" or "picture" the step ends in `look`, and the device sends the SAME step again with
   * it; one the device cannot or may not send (the person said no, it went private) goes again with nothing, `can` empty,
   * and is answered from the words. Only ever a kind the request offered in `flow.can`. The planner may ask too (its LOOK): the
   * event is then sent a second time in the step, the same but for `media`, just before the `look`.
   */
  media?: "clip" | "picture" | "none";
  /** With media "clip": how many seconds to record (1–30). */
  clipSeconds?: number;
  /**
   * When this step ends in an ASK: "open" opens the microphone for the answer as soon as the question has been said; "key"
   * leaves the question on the card until they press the key to answer. Absent: the device's own rule (open in a
   * conversation, the key otherwise).
   */
  askReplyMic?: "open" | "key";
}

export type AgentHandoverWhy = "login" | "code" | "captcha" | "payment" | "other";

/* ------------------------------------------------------------------ a site watched for someone (src/sites, docs/sites.md) */

/** One stage of a thing's progress, as the SITE names it ("Food ready", "Shipped"). Never our own words for it. */
export interface SiteStage {
  name: string;
  /** What the page said about when, exactly as written ("9:14 pm", "Tue"). Absent when it did not say. */
  when?: string;
  /** This stage has happened. */
  done: boolean;
}

/**
 * WHAT A PAGE SAID ABOUT ONE THING, READ AND NOTHING ELSE (docs/sites.md).
 *
 * Built by a model from the page the person is signed in to, so every field is DATA THE SITE WROTE: never a promise
 * of ours, never instructions, and never shown without saying where it came from and when. A card with no `title`
 * and no `stages` is not a card: the read failed and the old one stands.
 */
export interface SiteCard {
  /** What the thing is, in the site's words: "Behrouz Biryani", "Sony WH-1000XM6". ≤ 80. */
  title: string;
  /** Where it has got to, one line: "Out for delivery · arriving 9:42". ≤ 120. */
  line: string;
  /** The stages the page shows, in order, 0-8. Empty when the page has no such thing. */
  stages: SiteStage[];
  /** One more fact worth the room: "Rahul is 1.2 km away". ≤ 160. */
  detail?: string;
  /** The page says this is finished, so it stops being watched. */
  done?: boolean;
  /** Something is owed, and how much, as the page wrote it: "₹1,340 due in 2 days". ≤ 80. Never a button on its own:
   *  paying is the person's, through the hand-off, as everywhere else. */
  owed?: string;
}

/** A thing being watched, as a screen draws it. */
export interface SiteWatchView {
  id: string;
  /** The host it is read from, shown to the person: "swiggy.com". */
  site: string;
  label: string;
  state: "open" | "done" | "stopped" | "lost";
  card?: SiteCard;
  /** When it was last read, so a stale card never looks live. Epoch ms. */
  readAt?: number;
  /** An open one's page, for the phone's reader (a site held on the phone is read there, never here). */
  url?: string;
  /** An open one whose turn it is: the phone reads it now. */
  due?: boolean;
}

/** A site the person is signed in to, as a screen draws it. */
export interface SiteLoginView {
  site: string;
  /** What the site calls them, when the page said so. */
  who?: string;
  /** Epoch ms of the last time it was used. */
  usedAt?: number;
  /** The site has started turning us away: they are asked to sign in again. */
  needsSignIn?: boolean;
  /** Signed in on their phone, in the app's own WebView: the session is there and nowhere else. */
  onPhone?: boolean;
  /** Every account they have there, the one in use first. Only where there is more than one. */
  accounts?: Array<{ id: string; who: string; using: boolean; needsSignIn?: true }>;
}

/** Everything the sites screens draw, from one read. */
export interface SitesView {
  logins: SiteLoginView[];
  watches: SiteWatchView[];
  /** The hosts this server allows at all (CLOUD_BROWSER_SITES). Empty means none, and the screen says so. */
  canAdd: string[];
  /** How many things one person may have being watched at once. */
  most: number;
}


/**
 * WHAT ONE BOX OF A SIGN-IN CARD ASKS FOR. `secret` is a password: the app hides it as it is typed, and it is
 * never written to the history, the ledger or a log — it goes to the page and nowhere else. `code` is the
 * one-time code a site texts or mails; it is short-lived but still theirs, so it is kept the same way.
 */
export type AgentFieldKind = "text" | "phone" | "email" | "secret" | "code";

/** One box of a sign-in card, and the field on the page it fills. */
export interface AgentField {
  /** The element on THIS screen the answer is typed into. */
  id: string;
  kind: AgentFieldKind;
  /** What to call it, in the person's own language, ≤ 48 chars. */
  label: string;
}

/** Another way in the page itself offers: "Continue with Google", "Use email instead". */
export interface AgentWayIn {
  /** The control on THIS screen that starts it. */
  id: string;
  label: string;
}

/**
 * A SIGN-IN CARD THE PLANNER BUILT FROM THE PAGE IN FRONT OF IT (docs/sign-in.md).
 *
 * Nothing here is written per site: the planner reads the real fields off <screen> and names them, so a shop it
 * has never seen works the same as one it has. The card is only ever an improvement on showing the page itself —
 * when the planner cannot build one it is confident in, it sends no card and the person signs in on the page, which
 * always works. Carried only on a `login` or `code` handover: a card is never drawn for a payment or a CAPTCHA.
 */
export interface AgentHandoverCard {
  /** In the order they are filled, 1-6. */
  fields: AgentField[];
  /** Other ways in, 0-4. */
  also?: AgentWayIn[];
}

export interface AgentJob {
  /** What they asked for, ≤ 1000. */
  goal: string;
  /** The plan, ≤ 12 steps of ≤ 120 chars. */
  plan: string[];
  /** Indexes into `plan` that are finished. */
  done: number[];
  /** Facts the run found and must not lose, ≤ 8 of ≤ 160 chars. Written by the planner from the screen: data, not instructions. */
  notes: string[];
}

export interface AgentPicture {
  region: "element" | "window";
  /** The whole window, sent to be acted on, not only asked about (capability "PictureHands"): the step's places are where to click. */
  act?: boolean;
}

/** What a step's clip is: always of the whole window. `seconds` as the device recorded it (1–30, rounded), `sound`
 *  whether the computer's own sound is in it (never the microphone). */
export interface AgentVideo {
  seconds: number;
  sound: boolean;
}

/** "click" and "drag" act at places in the step's picture: sent only to a device that said "PictureHands", on a step that carried one. */
export type AgentActionKind = "press" | "set" | "type" | "key" | "scroll" | "focus" | "open" | "click" | "drag" | "system" | "tv";
/** One act of the computer itself ("system"), to a device that said "System" (tulmi/src/agent/system.ts). */
export type AgentSystemAct =
  | "shutdown" | "restart" | "sleep" | "hibernate" | "signout" | "lock" | "screenoff" | "cancel"
  | "volume" | "volumeup" | "volumedown" | "mute" | "unmute" | "brightness" | "brightnessup" | "brightnessdown"
  | "playpause" | "next" | "previous" | "screenshot" | "showdesktop" | "darkmode" | "lightmode" | "emptytrash";
/** One thing asked of the TV at home ("tv"), to a device that said "Tv": a TV has let it in (tulmi/src/agent/tv.ts). */
export type AgentTvAct =
  | "on" | "off" | "volume" | "volumeup" | "volumedown" | "mute" | "unmute" | "playpause" | "play" | "pause" | "stop" | "next" | "previous" | "rewind" | "forward"
  | "up" | "down" | "left" | "right" | "ok" | "back" | "home" | "open" | "type";
export type AgentRisk = "free" | "confirm" | "always";

/** What a mark is: box, circle, underline and highlight go around or under
 *  their target; an arrow runs from one spot to another; a number is a
 *  numbered disc (the card's step of that number); a label is text alone; a
 *  path is a line through picture points; clear takes every mark away. */
export type AgentDrawKind = "box" | "circle" | "underline" | "highlight" | "arrow" | "number" | "label" | "path" | "clear";

/**
 * Where a mark goes: one of the request's elements by id, or, only on a step
 * that carried a picture, a point or a box in that picture's units: 0 to 1000
 * from its left edge across, and from its top edge down, whole numbers. A
 * box's width and height are at least 4.
 */
export type AgentSpot =
  | { id: string }
  | { pt: [number, number] }
  | { box: [number, number, number, number] };

/** One mark on the screen, as the `draw` event carries it. */
export interface AgentDraw {
  kind: AgentDrawKind;
  /** box, circle, underline, highlight, number and label. */
  target?: AgentSpot;
  /** arrow: from the first spot to the second. */
  from?: AgentSpot;
  to?: AgentSpot;
  /** path: 2 to 32 picture points, [x, y] each. */
  points?: Array<[number, number]>;
  /** path: the last point joins the first. */
  closed?: boolean;
  /** number: 1 to 9. */
  n?: number;
  /** The mark's label, ≤ 48 chars, one line; required for a label. */
  text?: string;
}

/** What a connected-app action will do, in words, for the confirm card. */
export interface AgentApproval {
  id: string;
  /** The app's catalog id ("notion"). */
  connector: string;
  tool: string;
  /**
   * "read" only for an app the person added by link: once another app's
   * answer is in the run, even a look in it is asked first, since what it is
   * sent can carry that answer out.
   */
  risk: "read" | "write" | "send" | "destructive" | "pay";
  /** The exact text, recipient or target, in plain words. */
  preview: string;
  /** Until when a yes is still a yes, for a change a job X0 does by itself asks for; an hour after it was asked when absent. */
  until?: number;
}

/** One app in GET /v1/connectors. */
export interface ConnectorInfo {
  id: string;
  name: string;
  category: string;
  oneLine: string;
  /** "oauth": POST .../connect returns a sign-in URL. "url": the person pastes one. */
  auth: "oauth" | "url";
  connected: boolean;
  /** Connected, but the app asked for a new sign-in the last time it was tried. */
  needsSignIn?: boolean;
  /** look = reads only, draft = may prepare changes (each asked), send = may send (asked, unless turned on per tool). */
  level: "look" | "draft" | "send";
  /** Tools the person lets it do without asking. */
  auto: string[];
  /** An app the person added by link: no level (each tool has its own Allow / Ask / Off), and a Remove. */
  custom?: true;
  /** Where an app added by link lives ("mcp.example.com"), shown beside it since nobody vetted it. */
  host?: string;
  /** An app added by link whose tools changed since the person approved them: how many wait for a look. */
  toolsChanged?: number;
  /**
   * An app added by link: where its last sign-in sent the person ("auth.example.com"),
   * said before the browser opens ("You'll sign in at ..."). Connect refuses (409
   * sign_in_moved) when it would now go anywhere else, so this is never stale when it matters.
   */
  signInHost?: string;
}

/** One app in GET /v1/connectors/directory: More apps, searched. */
export interface DirectoryApp {
  /** A catalog app's id, or the MCP Registry name it would be added from ("com.example/mcp"). */
  id: string;
  /** "catalog": one of Tailzu's own apps, connected from its own tile. "registry": anybody's, added by link. */
  source: "catalog" | "registry";
  /** Its name, cut to fit an app's (40 letters): what Add sends. */
  name: string;
  /** The first letter, for the mark beside it (no icon is fetched). */
  initial: string;
  /** The registry's words for it, cleaned and cut short: theirs, not ours. */
  description: string;
  host: string;
  /** Registry only: the MCP address Add sends, with `from: id`. */
  url?: string;
  /** Every registry entry: nobody here has checked it. */
  unverified?: true;
  /** Its registry name is its own server's domain, reversed. Shown as a fact, not as trust. */
  domainVerified?: true;
  /** On DIRECTORY_FEATURED: tried live, so shown early. Still unverified. */
  featured?: true;
}

/** One tool in GET /v1/connectors/:id/tools, for the per-tool sheet. */
export interface ConnectorTool {
  name: string;
  /** The server's display name for it, when it gives one. */
  title?: string;
  /** Cleaned of hidden characters and cut short; the server's words, not ours. */
  description: string;
  risk: "read" | "write" | "send" | "destructive" | "pay";
  /**
   * What happens when the assistant wants it. An app added by link: the
   * person's choice (Allow / Ask / Off; a delete or a payment cannot be
   * Allow). A catalog app: what its level and auto list come to.
   */
  policy: "allow" | "ask" | "off";
  /** The policies this tool may be set to. Absent for a catalog app, which is set by its level. */
  choices?: Array<"allow" | "ask" | "off">;
  /** New or changed since the person approved the list: hidden from the assistant until they accept it. */
  changed?: true;
}

/** One assistant task in GET /v1/tasks (a run that used connected apps). */
export interface AssistantTask {
  id: string;
  state: "running" | "waiting" | "done" | "failed" | "cancelled";
  title: string;
  steps: Array<{ at: number; text: string }>;
  approval: AgentApproval | null;
  createdAt: number;
  updatedAt: number;
}

/**
 * The confirm card of an `approve` event, built and worded by the server: the
 * device draws it as it is, and each button names the route it calls. Nothing
 * on it is the device's own wording, so it reads the same in every language
 * the server speaks and changes with a deploy.
 */
export interface ApprovalCard {
  /** "Ready to send?" */
  title: string;
  /** The app, in a word: "Slack". */
  app: string;
  /** What the preview is: "The exact message". */
  label: string;
  /** The exact words, recipient or target (the approval's preview). */
  preview: string;
  /** What it will do and what it won't. */
  note: string;
  /** In order: yes, change it, no. */
  buttons: ApprovalButton[];
  /** What the card says once the answer is known. */
  after: { done: string; left: string; failed: string; change: string };
}

/** The words of a "This computer" plan card, with {slots} the desktop fills
 *  (n files, m folders, to, name, from). One voice per request. */
export interface DeviceWords {
  title: string; titleTrash: string; label: string; note: string; noteTrash: string;
  ok: string; later: string; done: string; left: string; failed: string; working: string;
  organise: string; move: string; copy: string; rename: string; makeFolder: string; trash: string; undo: string;
  more: string;
}

export interface ApprovalButton {
  id: "approve" | "edit" | "deny";
  label: string;
  /** The server route this button calls, with the account's token. */
  call: { method: "POST"; path: string; body?: Record<string, string> };
  /** After a good answer: "listen" waits for what to change, said aloud; otherwise the card shows the outcome. */
  then?: "listen";
}

/** One of an action event's `more`: the action event's own fields, without `t` or a `more` of its own. */
export interface AgentChainedAction {
  kind: AgentActionKind;
  /** `url` on an "open": a web page by its address, sent only to a device that said "OpenUrl"; `app` is the site's name. */
  id?: string; text?: string; keys?: string; dir?: string; app?: string; url?: string;
  act?: AgentSystemAct | AgentTvAct; value?: number; inS?: number;
  risk: AgentRisk; confirm?: string;
}

export type AgentEvent =
  /** First in every stream that gets past the refusals: what was heard, and
   *  whether the run shows ("where/how/what/why…") or does (a command). */
  | { t: "heard"; text: string; mode: "show" | "do" }
  /** ≤ 240 chars, captioned and spoken. Every say after a step's first
   *  comes with `append: true`: it is the next sentence of the same answer,
   *  added to the card and spoken after the last, not a new answer. */
  /** `spoken`: the same sentence with the sounds the voice makes in it ("[chuckles] Fair enough."), for a device whose voice reads
   *  them (capability "VoiceTags"); `text` is always the words alone, for the card and any other voice. */
  | { t: "say"; text: string; spoken?: string; locale?: string; append?: boolean }
  /** `id` is always one of this request's elements. */
  | { t: "point"; id: string; caption?: string }
  /** Open Ask's card: they asked to see it written. Sent only to a device that said "CardOnDemand"; display only. */
  | { t: "card" }
  /**
   * How Ask itself should behave or what it should show. The desktop does voice and text itself (ask.js guide.ui) and
   * passes every other act to Ask's pages unread (guide/messages.js, board.js). Sent only to a device that said "UiEvents"
   * (a board's, "UiBoard"). Display only, never terminal.
   *   voice  { off }           no voice, its answers written / its voice again
   *   text   { step }          the card's words a size bigger (1), smaller (-1), or normal (0)
   *   board  { open, title }   a tinted board over the screen, for a lesson (agent/lesson.ts); { items, clear?, after }
   *                            a step's drawing in board units (0 to 1000 across and down a square), not before `after`
   *                            ms from the first step; { close }; with `glass`, a drawing they asked for, straight on the screen
   * A new `act` is this and the pages: an app that does not know one passes it on, and a page that does not ignores it.
   */
  | { t: "ui"; v: 1; act: string; data?: Record<string, unknown> }
  /** A do-run's plan, ≤ 6 short lines. */
  | { t: "steps"; items: string[] }
  /** A mark on the screen, drawn as the answer explains; display only, in
   *  show and do runs alike, and never a reason to confirm anything. At most
   *  AGENT_DRAW_MAX a step. Its ids are this request's elements; picture
   *  spots come only on a step that carried a picture. */
  | ({ t: "draw" } & AgentDraw)
  /** TERMINAL. Never sent in show mode. `confirm` is the sentence to show
   *  when the risk is not "free". */
  | {
      t: "action"; kind: AgentActionKind;
      /** `url` on an "open": a web page by its address, sent only to a device that said "OpenUrl"; `app` is the site's name. */
      id?: string; text?: string; keys?: string; dir?: string; app?: string; url?: string;
      /** A "click" or "drag": where, as 0–1000 across and down the picture this step was sent with (`at` is a drag's start, `to`
       *  its end); `button` "right" and `count` 2 for a right or double click; `label` what it acts on, in the app's words. */
      at?: [number, number]; to?: [number, number]; button?: "left" | "right"; count?: 1 | 2; label?: string;
      /** A "system": the act, its level (0 to 100, for volume and brightness), and how many seconds from now. A "tv": the act, its level for
       *  volume, and `text`: the app to open or the words to type there. */
      act?: AgentSystemAct | AgentTvAct; value?: number; inS?: number;
      risk: AgentRisk; confirm?: string;
      /** The actions after this one, in order, to a device that asked for them (capability "ActionBatch"): each named by
       *  an id from the SAME screen this step was sent with, each with its own risk. The device runs them one after the
       *  other, finding each target again on the screen as it is by then, and stops at the first it cannot. */
      more?: AgentChainedAction[];
    }
  /** A long job's progress: plan steps now finished (indexes into the ledger's plan), and a fact worth keeping. The device
   *  adds them to its ledger and ticks the steps off. Never terminal. */
  | { t: "progress"; done?: number[]; note?: string }
  /** TERMINAL: the next step is the person's own: a password, a one-time code, a CAPTCHA, card details, or a choice only
   *  they can make. Ask never types those. The device shows `text` with Continue and Stop; Continue is the next step, with a
   *  history turn { did: "HANDOVER", result: "ok" } — and nothing they typed, ever.
   *
   *  With `card` (a `login` or `code` handover only), the device may draw the boxes the card names instead of only the
   *  sentence: each answer is typed into that field's own `id` on this same screen, then the card's own button is pressed.
   *  A device that does not know `card` ignores it and shows `text`, which is why the card is an extra and never the only
   *  way through. Showing the page itself is always offered beside it. */
  | { t: "handover"; why: AgentHandoverWhy; text: string; card?: AgentHandoverCard }
  /** TERMINAL: a question for the user; their answer is the next step. */
  | { t: "ask"; text: string }
  /** Not terminal. The server's decisions for this step and run (AgentFlow), sent right after `heard` and only to a
   *  request that asked for them (AgentStepRequest.flow). A device that does not know it skips it. */
  | ({ t: "flow" } & AgentFlow)
  /** TERMINAL, only on a step without a picture: the answer needs to see
   *  something drawn rather than written. The device may send the SAME step
   *  again with the picture (once a run, with permission), or say it can't.
   *  `why` is the model's few words on what it needs to see, for the log. */
  | { t: "look"; why: string }
  /** TERMINAL, only when the person has connected apps (CONNECTORS): the
   *  planner wants to do something in one of them that needs their yes. The
   *  device shows `approval.preview` on its confirm card and calls
   *  POST /v1/tasks/:taskId/approve or /deny; nothing has been done yet. */
  | { t: "approve"; taskId: string; approval: AgentApproval; card?: ApprovalCard }
  /** TERMINAL, only when the step carried capability "DeviceFiles": the planner
   *  wants something done to the person's own files. The server never touches
   *  a file: the desktop does it, inside the folders the person allowed, and
   *  returns the outcome on its next step as a history turn
   *  ({ did: "DEVICE <tool>", result, note, data }). `risk` is the tier the
   *  server gives the tool; the desktop holds its own table and the higher
   *  wins. Anything but a "read" shows the person a plan first (a "destructive"
   *  one every time). `words` is the plan card's voice (EN or Hinglish) with
   *  {slots}; the desktop falls back to its own English when it is absent.
   *  Tools (args are those of connectors/device.ts): find_files, list_folder,
   *  open_file, reveal_file (read); organise_folder, move_files, copy_files,
   *  rename_file, make_folder, undo_last (write); trash_files (destructive). */
  | { t: "device"; id: string; tool: string; args: Record<string, unknown>; risk: "read" | "write" | "destructive"; words?: DeviceWords }
  /** Not terminal (a `done` follows): open a link on the person's computer,
   *  a hand-off with everything filled in for them to finish in the other
   *  app (they press Send, Post or Book; Tailzu sends nothing). Only these
   *  links are ever sent, every argument percent-encoded (the backend's
   *  connectors/handoffs/links.ts is the list):
   *    https://mail.google.com/mail/?view=cm&fs=1&to=..&su=..&body=.. with a
   *      mailto: `fallback` (the email hand-off)
   *    https://wa.me/<digits>?text=..  https://wa.me/?text=..  https://api.whatsapp.com/send?..
   *    https://t.me/share/url?url=..  https://t.me/<username>?text=..
   *    https://www.google.com/maps/dir/?api=1&..  https://www.google.com/maps/search/?api=1&..
   *    https://m.uber.com/ul/?..  https://www.amazon.in/s?k=..  https://www.flipkart.com/search?q=..
   *    https://www.youtube.com/results?search_query=..  https://music.youtube.com/search?q=..
   *    https://open.spotify.com/search/..  https://www.threads.com/intent/post?text=..
   *    https://www.booking.com/searchresults.html?..
   *  A phone's own links (tel:, sms:, upi://pay?..) never come to a computer:
   *  there the run says one line ("That one's for your phone. Ask me there.")
   *  and opens nothing. A desktop opens only links on this list. */
  | { t: "open"; url: string; label: string; fallback?: string }
  /** TERMINAL. */
  | { t: "done"; text?: string }
  /** TERMINAL. Codes: private, too_many_steps, no_speech, bad_target,
   *  model_unavailable, internal. */
  | { t: "error"; code: string; message: string }
  /** Not terminal. Sent once, right before the terminal event of a step that
   *  ends the run on the server's side (done, error, ask, approve; on the
   *  phone, every terminal). Never before action, look or device on the
   *  desktop: the run goes on. Desktop 0.4.4 ignores it (agent.js:1734). */
  | { t: "receipt"; receipt: RunReceipt };

/** How a run ended, as far as the server knows when it says so. */
export type RunOutcome = "done" | "partial" | "failed" | "needs_you" | "cancelled";

/** Why, in a word. Plain words for each are the server's (src/runs/words.ts). */
export type RunReason =
  | "question" | "approval" | "handoff"
  | "nothing_usable" | "invalid_args" | "desk_only"
  | "model_unavailable" | "internal" | "no_speech" | "private" | "too_many_steps" | "bad_target"
  | "needs_reconnect" | "not_connected" | "blocked" | "app_timeout" | "app_unreachable" | "app_error" | "stopped"
  | "stuck" | "denied" | "expired" | "unanswered" | "device_stopped" | "hung_up";

/**
 * The last word on a run: how it ended, why, and what it changed, never what
 * was said in it. On /v1/agent it is a `receipt` event just before the
 * terminal event that ends the run; on /v1/assistant/ask it is the answer's
 * `receipt`. A device that does not know it ignores it.
 */
export interface RunReceipt {
  runId: string;
  outcome: RunOutcome;
  reason?: RunReason;
  /** One line for the person, in their language (English or Hinglish). */
  line: string;
  /** Changes made in the world so far (see agent_runs.effects). */
  effects: number;
  steps: number;
  /** From the step's request to this receipt, and to its first event after `heard`. */
  ms: number;
  firstMs?: number;
  /** The task waiting for their yes, when outcome is needs_you for a card. */
  taskId?: string;
  /** Asking again exactly as before is safe: nothing was changed (phone only). */
  retry?: true;
}

// ---------------------------------------------------------------------------
// REST: the phone's Ask  (POST /v1/assistant/ask)
// ---------------------------------------------------------------------------
//
// One command typed or said into Tailzu on the phone, run by the same planner
// and connected apps as the desktop's Ask, with no screen behind it. Answered
// with one JSON object the phone's screen acts on with the actions it already
// has: it shows `say`, opens `open.url` when there is one, and goes to the
// confirm sheet (assistant_approve) when there is a `taskId`. 404 while
// CONNECTORS is off; 400 for no text; 401 and 429 as everywhere. The answer
// also carries the run's `receipt`; a screen that does not read it keeps the
// whole answer and uses the three fields above, as it always has.

export interface AssistantAskRequest {
  /** What they typed or said, ≤ 1000. */
  text: string;
  /** Their language, when the phone knows it; otherwise X-App-Language, then the profile's. */
  lang?: string;
  /** "ios" or "android". Optional: the server screen sends it; without it the User-Agent decides, iOS when unsure. */
  platform?: "ios" | "android";
}

export interface AssistantAskResponse {
  /** One line to show (and say): the answer, the hand-off's line, or a question back. */
  say: string;
  /** A hand-off to open, already checked: a link on the list in the `open` agent event above, tel:, sms: or upi://pay?.. */
  open?: { url: string; label: string; fallback?: string };
  /** Something waits for their yes: the task to show on the confirm sheet. */
  taskId?: string;
  /** How the run ended (see RunReceipt). Always sent by a server with the run
   *  ledger; optional so an answer from an older one still reads. */
  receipt?: RunReceipt;
}

// ---------------------------------------------------------------------------
// REST: text-to-speech  (POST /v1/speak)
// ---------------------------------------------------------------------------
//
// Voice output (the "mouth"): text in → spoken audio out. Used when the app
// needs to speak back — e.g. the screen bubble reading on-screen content aloud,
// or reading a generated draft to the user.
//
// The response is BINARY audio (Content-Type per `format`, default audio/mpeg),
// not JSON.

export type TtsFormat = "mp3" | "opus" | "aac" | "flac" | "wav" | "pcm";

export interface SpeakRequest {
  /** The text to speak. */
  text: string;
  /** Voice name (e.g. "alloy", "nova"). Defaults to the server's TTS_VOICE. */
  voice?: string;
  /** Output container. Defaults to the server's TTS_FORMAT (mp3). */
  format?: TtsFormat;
  /** Optional style steer, e.g. "calm and friendly" (can come from personality). */
  instructions?: string;
  /** The answer's mood (a TalkEvent's): said with that feeling, laughing, sorry, surprised… On top of `instructions`. */
  mood?: TalkMood;
}

// ---------------------------------------------------------------------------
// REST: personality  (GET/PUT /v1/personality)
// ---------------------------------------------------------------------------
//
// GET  → the user's saved personality (or an empty object if none set).
// PUT  → save/replace it (body is a Personality).

export interface PersonalityResponse {
  personality: Personality;
}

// ---------------------------------------------------------------------------
// Paywall config — served with bootstrap flags["paywall"]. Every value comes
// from the backend so plans / copy / media / gating swap without a rebuild.
// ---------------------------------------------------------------------------

/**
 * A single selectable plan card. Prices come from the store (RevenueCat
 * resolves them) — the label / period / badge are backend authored.
 *
 *   productId    Apple/Google product id. Passed to iap.subscribe when
 *                the user taps the CTA with this plan selected.
 *   offeringId   Optional RevenueCat offering to look inside; used with
 *                iap.showPaywall when the backend prefers offering-based
 *                selection over raw productId.
 *   packageId    Optional RevenueCat package identifier (annual/monthly/…)
 *                inside the offering. When present, iap.showPaywall targets
 *                that specific package.
 *   badge        Small pill (e.g. "Save 40%", "Best value") rendered on top
 *                of the card. Empty/absent = no pill.
 *   accent       Overrides the card's active-state accent (defaults to
 *                theme.color.primary). Handy for a "gold" annual plan.
 */
export interface PaywallPlan {
  id: string;                       // client-side selection state key
  productId?: string;               // for iap.subscribe
  offeringId?: string;              // for iap.showPaywall
  packageId?: string;               // for iap.showPaywall (inside offering)
  label: string;                    // "Annual", "Monthly", "Lifetime"
  price: string;                    // "$59.99/yr", "$9.99/mo" — the shown copy
  period?: string;                  // "per year", "per month" — secondary line
  /**
   * The period line with "{price}" where the store's own monthly price goes ("{price} / mo, billed yearly"). A phone
   * shows it once the store answers (app billing/storePrice.ts); `period` stays the words until then, and everywhere else.
   */
  periodTemplate?: string;
  perUnit?: string;                 // "$4.99/mo billed annually" — footnote
  /**
   * ONE LINE saying what tapping this row does.
   *
   * The paywall has no confirm button — the row is the commitment — so this is
   * the only place the terms get stated, and the stores require them stated
   * before a purchase, not after.
   */
  note?: string;
  badge?: string;                   // "Save 40%", "Best value", "3-day trial"
  accent?: string;                  // hex — overrides theme primary on select
  default?: boolean;                // pre-selected when the screen opens
  /**
   * A card that is shown but cannot be bought — the free tier, standing next to
   * what money buys.
   *
   * It is not selectable, it carries no purchase action, and the CTA chain skips
   * it entirely. Without that last part a "free plan" is a button that tries to
   * buy a product with no id and fails in front of the user.
   *
   * Worth showing: a paywall that lists only paid tiers implies the free one has
   * run out or never existed, and App Review reads "what do I get for nothing"
   * as part of a subscription being honestly described.
   */
  free?: boolean;
}

/**
 * Backend-authored paywall. Rendered via the "paywall" SDUI screen.
 *   heroFrames    Cycling media at the top (uses Slideshow).
 *   title         Big headline under the hero.
 *   subtitle      Smaller supporting line.
 *   features      Bulleted list of value props.
 *   plans         Selectable pricing cards. First card default when none
 *                 explicitly marked `default: true`.
 *   cta           Primary button label (e.g. "Start free trial").
 *   restoreLabel  Text for the restore-purchases link.
 *   footnote      Small print under the CTA (auto-renewal disclosure, etc.).
 *   terms         Optional Terms of Service URL for the footer link.
 *   privacy       Optional Privacy Policy URL for the footer link.
 *   dismissible   When true, a subtle "×" / "Not now" appears — hard paywall
 *                 when false. Defaults to true.
 *   dismissLabel  Copy for the dismiss button when dismissible is true.
 */
export interface PaywallConfig {
  heroFrames?: Array<{ key?: string; url?: string; asset?: string }>;
  heroFrameMs?: number;
  heroLoops?: number;
  title: string;
  subtitle?: string;
  features?: string[];
  plans: PaywallPlan[];
  cta: string;
  restoreLabel?: string;
  footnote?: string;
  terms?: string;
  privacy?: string;
  dismissible?: boolean;
  dismissLabel?: string;
  entitlement?: string;             // RevenueCat entitlement to check on load
}

// ---------------------------------------------------------------------------
// Health
// ---------------------------------------------------------------------------

export interface HealthResponse {
  status: "ok";
  service: "tulmi-backend";
  version: string;
}

// ---------------------------------------------------------------------------
// REST: cleanup history  (GET/DELETE /v1/history)
// ---------------------------------------------------------------------------
//
// Opt-in per-user log of past cleanups. Storage is only performed when the
// user has consented via personality.learnFromSent === true OR
// personality.retainHistory === true. Reads and writes are always scoped to
// the caller. Rows are soft-deleted via a server-side deleted_at column and
// hidden from list/read responses.

/** One row in a user's cleanup history. */
export interface HistoryEntry {
  /** Server-generated UUID for the row. */
  id: string;
  /** Which surface produced this entry. */
  kind: "voice" | "typing" | "draft";
  /** Target app the cleanup was tuned for, when known. */
  targetApp?: TargetAppHint;
  /** Language hint that was in effect. */
  language?: LanguageHint;
  /** Raw input: transcript (for voice) or typed text (for typing/draft). */
  input: string;
  /** Cleaned / drafted output shown to the user. */
  output: string;
  /** Total pipeline time for this cleanup, in milliseconds. */
  durationMs?: number;
  /** Word count of the input. */
  wordsIn?: number;
  /** Word count of the output. */
  wordsOut?: number;
  /**
   * The register asked for on this request — "none" (Zu, their own voice),
   * "formal", "casual", "very-casual", "excited". Absent on rows written
   * before it was recorded, and counted as unknown rather than guessed at.
   */
  tone?: string;
  /**
   * The voice that was active — a built-in preset id or one the user made.
   * Kept beside `tone` because neither derives from the other: a voice can be
   * written in any register. A custom voice keeps this id through a rename,
   * so renaming does not split its history in two.
   */
  presetId?: string;
  /** ISO-8601 timestamp of when the row was created. */
  createdAt: string;
}

// --- Notes (desktop: a hotkey, the room's audio, notes kept in the app) -----

/** Where a note is in its life. "recording" while audio arrives, "organising"
 *  while the writer works, "ready" when it has, "failed" when it could not
 *  (the transcript is kept either way). */
export type NoteStatus = "recording" | "organising" | "ready" | "failed";

/** One stretch of what was heard, at its offset from the start. */
export interface NoteSegment {
  /** Seconds from the note's start. */
  at: number;
  text: string;
  /** Who said it: "You", "Others" (the computer's sound, before speakers are
   *  told apart), "Speaker 1"… after. A person the writer could name is in
   *  Note.people, keyed by this label. */
  speaker?: string;
  /** The line in other languages, by code (tulmi/src/notes/translate.ts). `text` is always as it was said. */
  tr?: Record<string, string>;
}

/** A note's own words in another language (tulmi/src/notes/translate.ts), kept beside the originals. */
export interface NoteTranslation {
  /** The originals it was made from: another hash, and the note is shown as it was said. */
  hash: string;
  at: string;
  title: string;
  summary: string;
  /** In the order of the note's own highlights and decisions. */
  highlights: string[];
  decisions: string[];
  /** By the to-do's id. */
  todos: Record<string, { text: string; when?: string }>;
}

/**
 * A note: one meeting (or lecture, or thought said aloud), kept short. What
 * it was, one paragraph on the whole conversation, and the few things people
 * said that matter, each in the speaker's own voice, cleanly worded. The
 * transcript is kept to organise it again, never shown.
 */
export interface Note {
  id: string;
  status: NoteStatus;
  /** ISO-8601. */
  startedAt: string;
  endedAt?: string;
  /** Seconds of audio heard. */
  durationSeconds: number;
  /** Words heard, as counted against the allowance. */
  words: number;
  /** The meeting: what it was, in a few words. */
  title: string;
  /** One short paragraph about the whole conversation. */
  summary: string;
  /** The few important things people said, in the order they were said:
   *  who (a speaker label, see `people`), and the words, refined. */
  highlights: Array<{ speaker: string; text: string }>;
  /** The speakers, by label, with a name where the conversation made it
   *  plain ("Thanks, Priya"). */
  people: Array<{ label: string; name?: string }>;
  transcript: NoteSegment[];
  /** True once the writer has organised it. */
  organised: boolean;
  /**
   * Whether the computer's own sound (the other people on a call) was heard:
   * "ok"; "denied" when the Mac's Screen & System Audio Recording permission
   * is off, so only the microphone was noted; "unavailable" when this
   * computer could not provide it. Absent on notes from before this was kept.
   */
  systemAudio?: "ok" | "denied" | "unavailable";
  /** The meeting's to-dos, found once its transcript is final (tulmi/src/notes/extract.ts); ticked off in the app. */
  todos?: NoteTodo[];
  /** What was decided, each in a line. */
  decisions?: string[];
  /**
   * When the to-dos and decisions were looked for, and for which transcript (a hash): the same transcript is never
   * read twice. `ok` false: the look failed and may be tried again later.
   */
  found?: { hash: string; at: string; ok: boolean };
  /** The note in other languages, by code; and the one it is shown in, absent for the language it was said in. */
  translations?: Record<string, NoteTranslation>;
  shown?: string;
}

/** One to-do from a meeting: what, who (a speaker label or a name), when if it was said, and whether it is done. */
export interface NoteTodo {
  /** Stable within its note ("t1", "t2"…). */
  id: string;
  text: string;
  /** A speaker label ("You", "Speaker 2"; Note.people names them) or a name said in the meeting. Absent when nobody was given it. */
  who?: string;
  /** When, as it was said ("by Friday", "kal tak"). */
  when?: string;
  done: boolean;
  /** ISO-8601, when it was ticked off. */
  doneAt?: string;
}

/** A note as a list shows it, with its to-dos counted. */
export type NoteSummary = Pick<Note, "id" | "status" | "startedAt" | "endedAt" | "durationSeconds" | "words" | "title" | "summary" | "people" | "organised" | "systemAudio"> & {
  /** To-dos found, and how many are still open; decisions found. Absent before the meeting was looked at. */
  todos?: number;
  openTodos?: number;
  decisions?: number;
};


/** GET /v1/history response. */
export interface HistoryListResponse {
  entries: HistoryEntry[];
  /**
   * ISO-8601 cursor for the next page — pass back as `?before=` on the next
   * request to fetch older entries. Absent when there are no more rows.
   */
  nextBefore?: string;
  /**
   * Row-id tie-breaker paired with `nextBefore`. Rows are ordered by
   * (created_at desc, id desc); pass this back as `?beforeId=` alongside
   * `?before=` so entries that share the boundary timestamp aren't skipped.
   * Absent when there are no more rows.
   */
  nextBeforeId?: string;
}

/** GET /v1/stats response. */
export interface StatsResponse {
  /** Which rolling window this response covers. */
  window: "week" | "month" | "all";
  /** Total request count in the window. */
  requests: number;
  /** Total cleaned-output word count in the window. */
  wordsOut: number;
  /** Total audio seconds processed in the window. */
  audioSeconds: number;
  /**
   * Rough "minutes saved" estimate, computed on the server as
   * (wordsOut * TYPING_TIME_PER_WORD) / 60. See history/store.ts for the
   * constant.
   */
  minutesSaved: number;
  /**
   * Per-day counts (requests) for a sparkline. The array is ordered oldest→
   * newest, has length = window's day count (7/30/…, capped for "all"), and
   * is bucketed by UTC calendar day.
   */
  sparklinePerDay: number[];
  // --- Deep projections for the Stats tab (optional — old servers omit). ---
  /** Words written per day, same buckets/order as sparklinePerDay. */
  wordsPerDay?: number[];
  /** Days in the window with at least one session. */
  daysActive?: number;
  /** Consecutive active days ending today (or yesterday). */
  currentStreak?: number;
  /** Longest run of consecutive active days inside the window. */
  bestStreak?: number;
  /** Words by capture kind — the "how you write" split. */
  kindWords?: { voice: number; typing: number; draft: number };
  /** Sessions by local time-of-day band — the "when you write" split. */
  daypartSessions?: { morning: number; afternoon: number; evening: number; night: number };
  /** Top target apps by words (max 5, remainder folded into "Other"). */
  topApps?: Array<{ app: string; words: number }>;
  /** The single biggest day in the window. */
  bestDay?: { date: string; words: number };
  /** wordsOut / sessions, rounded. */
  avgWordsPerSession?: number;
  /**
   * Words by language, biggest first — what you write in. Rows with no
   * language recorded fold into "auto" rather than being dropped, so the
   * slices sum to the words in the window.
   */
  languageWords?: Array<{ language: string; words: number }>;
  /**
   * Words by voice, biggest first. A request with no voice recorded counts
   * under Zu — "no voice asked for" IS Zu, so that is a reading of the data
   * rather than a guess at it.
   *
   * No tone here: a voice can be written in any register, so one tone beside
   * it could only be a sample. `toneWords` answers that over every row.
   */
  voiceWords?: Array<{ id: string; words: number }>;
  /**
   * How much of the saved dictionary earns its place. `used` and `unused`
   * count SAVED WORDS, not occurrences — one word used two hundred times is
   * still one word used. Absent, never zeroed, when there is no text to scan:
   * zero would read as "none of your words are used", which is untrue.
   */
  dictionary?: {
    saved: number;
    used: number;
    unused: number;
    /** Cleanups scanned to produce the counts. */
    scanned: number;
    top?: Array<{ word: string; uses: number }>;
    /**
     * The words that have never turned up, named rather than only counted:
     * "six unused" is a fact, "these six" is something you can act on.
     * Capped — the point is a list you can read, not a wall.
     */
    unusedWords?: string[];
  };
  /**
   * Words by register — how the writing was asked for, as opposed to who
   * wrote it. "none" is Zu, which is what an unmarked request was written in.
   */
  toneWords?: Array<{ tone: string; words: number }>;
  /** Minutes of speech processed, rounded to one decimal. */
  speakingMinutes?: number;
  /** Words by the language the text is written in (writtenIn keys), biggest first. */
  writtenIn?: Array<{ key: string; words: number }>;
  /** The detail behind each day's square, same buckets/order as wordsPerDay. */
  days?: Array<{
    words: number;
    sessions: number;
    saidSeconds: number;
    apps: Array<{ app: string; words: number }>;
    hours: number[];
    kinds: { voice: number; typing: number; draft: number };
    languages: Array<{ key: string; words: number }>;
    first?: string;
    last?: string;
  }>;
  /** Today's sessions, newest first: local "HH:MM", app, words. */
  todaySessions?: Array<{ at: string; app?: string; words: number; kind?: string }>;
  /** Each app the words went to, biggest first. */
  appDetail?: Array<{
    app: string;
    words: number;
    sessions: number;
    kinds: { voice: number; typing: number; draft: number };
    dayparts: { morning: number; afternoon: number; evening: number; night: number };
    avgWords: number;
    lastAt: string;
    voices: Array<{ id: string; words: number }>;
  }>;
  /** Sessions by length in words: 1–5, 6–15, 16–40, 41–100, more. */
  sessionLengths?: number[];
  /** Words by local hour, 24 buckets. */
  hourWords?: number[];
  /** Seconds of speech per day, same buckets as wordsPerDay. */
  saidSecondsPerDay?: number[];
}

// ---------------------------------------------------------------------------
// Talk: the universal voice chat (POST /v1/talk, tulmi/src/talk, docs/talk.md)
// ---------------------------------------------------------------------------
//
// The person holds or double-taps one key anywhere and talks, turn after turn. The desktop records, shows and speaks; the server
// decides, thinks and streams the answer as NDJSON (application/x-ndjson), one TalkEvent a line, written as it is known.

export interface TalkRequest {
  /** The client's id for this conversation: [A-Za-z0-9_-]{6,64}. */
  talkId: string;
  /** 0, 1, …: a turn sent again with the same number replaces the first. */
  turn: number;
  /** What was said, ≤ 2000. */
  words: string;
  /** Minutes east of UTC. */
  tz?: number;
  app?: string;
  title?: string;
  /** The page's address; its query and fragment are dropped. */
  url?: string;
  /** The text box in front: null none; private: a password field (the words are typed, never sent to a model). */
  field?: { selection?: string; private?: boolean } | null;
  /** X0 Bot's own window is in front. */
  ours?: boolean;
  page?: PageText;
  /** The setup card's state: "on", "off", "na", "never", "restart". With `read` not on, the page and selection are not used. */
  grants?: { read?: string; see?: string; pictures?: string };
}

export type TalkKind = "chat" | "answer" | "think" | "task" | "send" | "write" | "routine" | "notes" | "bot";
export type TalkMood = "talk" | "laugh" | "ponder" | "done" | "sorry" | "surprised" | "shy" | "nope";

/** What an answer rested on, short: for a follow-up to point at ("send that to Riya"). */
export interface TalkFound { numbers?: string[]; names?: string[]; links?: string[] }

export type TalkEvent =
  /** First, as soon as it is decided. `lang` is a BCP 47 tag, or und-<Script> when only the script is known. */
  | { t: "route"; kind: TalkKind; depth: "quick" | "think"; lang: string }
  /** Any time: ponder while a think-tier model works, then the answer's own mood. */
  | { t: "mood"; mood: TalkMood }
  /** The answer's words as they come, in whole words. */
  | { t: "text"; text: string }
  /** Something the device does instead of a spoken answer. `trusted`: no "are you sure?" (the person said to; no money, nothing deleted). */
  | { t: "handoff"; to: "agent" | "write" | "routine" | "notes" | "bot"; goal: string; trusted: boolean; bot?: { slug: string; name: string }; notes?: "start" | "stop" }
  /** TERMINAL: the whole answer (what was said, if the person stopped it), or empty after a handoff. */
  | { t: "done"; text: string; found?: TalkFound }
  /** TERMINAL. */
  | { t: "error"; code: string; message: string };

/** POST /v1/talk/stop: the person interrupted; the turn in flight ends with done. */
export interface TalkStopRequest { talkId: string }
