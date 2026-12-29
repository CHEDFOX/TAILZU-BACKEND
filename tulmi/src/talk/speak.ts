/**
 * THE ANSWER AS IT IS SAID: ITS MOOD, ITS WORDS IN WHOLE PIECES, AND NOTHING THAT LOOKS LIKE A SECRET.
 *
 *   readMood(text)          the mood tag the answer starts with ("[laugh] Ha, …"), and the words after it
 *   new Speaker(out, o)     write(piece) as the model writes; flush() at the end; reset() when a model's words are void
 *   sorryWords(lang)        the short apology for an answer cut off after it had begun
 *
 * THE MOOD. The answering model (role talk_reply) starts with one tag in square brackets, one of MOODS. The Speaker holds the first
 * characters until the tag is read (at most MOOD_HEAD), says the mood, and drops the tag from the words. No tag, or one it does not know:
 * talk (a few near words are read as theirs: happy is laugh, think is ponder, sad is sorry, no is nope).
 *
 * THE WORDS go out whole, as the live channel's do (live/askStream.ts sendable): a piece ends at a space, never inside a word, so a
 * Devanagari conjunct or an emoji is never cut in two. Before each piece the words so far are checked by the guard (bots/run.ts scrub):
 * once they look like they hold a secret nothing more is said, and `blocked` says so.
 */
import { sendable } from "../live/askStream.js";

export const MOODS = ["talk", "laugh", "ponder", "done", "sorry", "surprised", "shy", "nope"] as const;
export type Mood = (typeof MOODS)[number];

/** How far into an answer its bracketed head (the mood tag, and any note a model put before it) may end. */
export const MOOD_HEAD = 160;

const NEAR: Readonly<Record<string, Mood>> = {
  happy: "laugh", joy: "laugh", funny: "laugh", haha: "laugh", smile: "laugh",
  think: "ponder", thinking: "ponder", hmm: "ponder",
  sad: "sorry", apologetic: "sorry", oops: "sorry",
  wow: "surprised", surprise: "surprised", shocked: "surprised",
  blush: "shy", embarrassed: "shy",
  no: "nope", refuse: "nope",
  ok: "done", yes: "done", finished: "done",
  neutral: "talk", calm: "talk",
};

/** A tag's word, as a mood: one of MOODS, a near word, else talk. */
export function moodOf(tag: string): Mood {
  const t = tag.trim().toLowerCase();
  return (MOODS as readonly string[]).includes(t) ? (t as Mood) : NEAR[t] ?? "talk";
}

/**
 * THE MOOD IN THE VOICE: how a sentence of that mood is said, as a style steer for the voice model (pipeline/tts.ts `instructions`).
 * The same moods Blip acts out on the desktop's Ask; here the voice carries them too. talk is the ordinary voice: no steer.
 */
export const MOOD_VOICE: Readonly<Record<Mood, string>> = {
  talk: "",
  laugh: "Amused and warm, with a soft laugh in the voice; a light chuckle where it fits.",
  ponder: "Thoughtful and a little slower, as if thinking it through, with a small pause before the point.",
  done: "Pleased and satisfied, bright and relaxed, like a job well done.",
  sorry: "Softer, lower and a little slower; sincerely apologetic and gentle.",
  surprised: "Surprised and lifted: brighter, a touch quicker, a real 'oh!' in it.",
  shy: "A little bashful and flattered, with a shy small laugh.",
  nope: "Calm, kind and firm; settled, not cold.",
};

/** A mood's voice steer joined to a caller's own (`instructions`), or the caller's alone. Unknown moods add nothing. */
export function moodVoice(mood: unknown, instructions?: string): string | undefined {
  const steer = typeof mood === "string" && (MOODS as readonly string[]).includes(mood) ? MOOD_VOICE[mood as Mood] : "";
  const parts = [instructions?.trim() ?? "", steer].filter(Boolean);
  return parts.length ? parts.join(" ") : undefined;
}

/**
 * The mood of words a voice has just said (a live call's own reply, which carries no tag): read from how they open and what they say.
 * A laugh, an apology, a surprise, thinking out loud, a refusal, a thing done, a thank-you taken shyly; anything else is talk.
 */
export function moodOfSaid(said: string): Mood {
  const t = ` ${said.toLowerCase().replace(/\s+/g, " ").trim()} `;
  if (t.trim().length === 0) return "talk";
  const head = t.slice(0, 90);
  if (/\b(ha(ha)+|heh+|hehe+|lol|haha|that's (so )?funny|hilarious)\b|😂|🤣|हा ?हा/.test(t)) return "laugh";
  if (/\b(sorry|apologi[sz]e|my bad|my mistake|i messed up|oops)\b|माफ़|माफ|सॉरी/.test(head)) return "sorry";
  if (/^ ?(oh!|oh wow|wow|whoa|woah|no way|really\?|seriously\?)|अरे वाह|अरे!/.test(head)) return "surprised";
  if (/\b(you're too kind|aw+|oh stop|flatter(ed|ing)|you made me blush)\b/.test(head)) return "shy";
  if (/^ ?(hmm+|let me think|let's see|okay, so|well,? let me)|सोचने दो/.test(head)) return "ponder";
  if (/^ ?(no,|nope|i can't|i cannot|i won't|not going to)\b|नहीं,/.test(head)) return "nope";
  if (/\b(done|all set|there you go|sorted|finished|it's in|saved it|added it|booked)\b|हो गया/.test(head)) return "done";
  return "talk";
}

/** One bracketed piece at the head of an answer: the mood tag, or a note a model wrote before it ("[answer nahi — पहले mood tag]"). */
const LEAD = /^\s*\[([^\]\n]{1,60})\]\s*/u;
/** A tag's word, when it names a mood (one of MOODS or a near word). */
const moodWord = (w: string): Mood | null => {
  const t = w.trim().toLowerCase();
  return (MOODS as readonly string[]).includes(t) ? (t as Mood) : NEAR[t] ?? null;
};

/**
 * The mood an answer starts with and its words after its head; `tagged` false when it has none. Every bracketed piece at the head goes
 * (at most three): a model sometimes writes a note before its tag, and that note is never said. The mood is the first piece that
 * names one, else talk.
 */
export function readMood(text: string): { mood: Mood; text: string; tagged: boolean } {
  let rest = text, mood: Mood | null = null, tagged = false;
  for (let i = 0; i < 3; i++) {
    const m = LEAD.exec(rest);
    if (!m) break;
    tagged = true;
    mood ??= moodWord(m[1]!);
    rest = rest.slice(m[0].length);
  }
  return { mood: mood ?? "talk", text: tagged ? rest : text, tagged };
}

/** The bracketed head is whole: a word follows its last piece, or it ran past MOOD_HEAD. */
function headDone(lead: string): boolean {
  if (lead.length >= MOOD_HEAD) return true;
  let s = lead;
  for (let i = 0; i < 3; i++) {
    if (!s.startsWith("[")) return s.length > 0;
    const close = s.indexOf("]");
    if (close < 0) return false;
    s = s.slice(close + 1).trimStart();
    if (!s) return false;
  }
  return true;
}

export interface SpeakerOut {
  mood(m: Mood): void;
  text(piece: string): void;
}

export class Speaker {
  private head = "";
  private reading = true;
  private pending = "";
  private sent = "";
  private stop = false;

  constructor(private readonly out: SpeakerOut, private readonly o: { guard?: (text: string) => boolean; onBlock?: () => void } = {}) {}

  /** What was said, out to the device. */
  get spoken(): string { return this.sent; }
  /** Something was said: a model failing now cannot be replaced without two voices in one answer. */
  get begun(): boolean { return this.sent.length > 0; }
  /** The guard stopped it. */
  get blocked(): boolean { return this.stop; }

  write(piece: string): void {
    if (this.stop || typeof piece !== "string" || !piece) return;
    if (this.reading) {
      this.head += piece;
      const lead = this.head.trimStart();
      if (!lead) return;
      if (lead.startsWith("[")) {
        if (!headDone(lead)) return;
        const r = readMood(this.head);
        this.reading = false;
        this.out.mood(r.mood);
        this.pending += r.tagged ? r.text : this.head.trimStart();
      } else {
        this.reading = false;
        this.out.mood("talk");
        this.pending += lead;
      }
      this.head = "";
    } else {
      this.pending += piece;
    }
    this.send(false);
  }

  /** The words written so far are void (that model failed before anything was said). */
  reset(): void {
    if (this.sent) return;
    this.head = "";
    this.pending = "";
    this.reading = true;
  }

  /** The answer is over: what is held goes. */
  flush(): void {
    if (this.reading && this.head.trim()) {
      const r = readMood(this.head);
      this.out.mood(r.mood);
      this.pending += r.text;
      this.head = "";
      this.reading = false;
    }
    this.send(true);
  }

  /** Words of our own (an apology), said whole after what was said. */
  say(words: string): void {
    if (!words) return;
    this.pending = "";
    const piece = this.sent && !/\s$/.test(this.sent) ? ` ${words}` : words;
    this.sent += piece;
    this.out.text(piece);
  }

  private send(final: boolean): void {
    if (this.stop || !this.pending) return;
    const k = sendable(this.pending, final);
    if (k <= 0) return;
    if (this.o.guard?.(this.sent + this.pending)) {
      this.stop = true;
      this.pending = "";
      this.o.onBlock?.();
      return;
    }
    const piece = this.pending.slice(0, k);
    this.pending = this.pending.slice(k);
    if (!this.sent && !piece.trim()) return;
    this.sent += piece;
    this.out.text(piece);
  }
}

const SORRY: Readonly<Record<string, string>> = {
  en: "Sorry, I lost my train of thought. Ask me again?",
  hi: "माफ़ कीजिए, बात पूरी नहीं हो पाई। फिर से पूछेंगे?",
  "hi-Latn": "Sorry, baat poori nahi ho paayi. Phir se poochhenge?",
  es: "Perdona, perdí el hilo. ¿Me lo preguntas otra vez?",
  fr: "Pardon, j'ai perdu le fil. Tu peux redemander ?",
  de: "Entschuldige, ich habe den Faden verloren. Fragst du noch einmal?",
  pt: "Desculpa, perdi o fio. Pode perguntar de novo?",
  it: "Scusa, ho perso il filo. Me lo richiedi?",
};

/** The short apology for an answer cut off after it had begun, in the turn's language when there are words for it. */
export const sorryWords = (lang: string): string => SORRY[lang] ?? SORRY.en!;
