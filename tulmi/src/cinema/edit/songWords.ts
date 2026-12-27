/**
 * WHAT A SONG MODEL IS TOLD (songs.ts), in the words its own guide says work best: the length said out loud, their lyrics under a
 * `Lyrics:` header, one change at a time, and what must not change said as plainly as what must.
 */
import type { EditOp } from "./ops.js";

export interface SongAsk { style: string; lyrics?: string; instrumental?: boolean; seconds: number }

/** What the model makes in one piece, in seconds. */
export const SONG_MIN = 45;
export const SONG_MAX = 300;

const clock = (s: number): string => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const long = (s: number): string => {
  const m = Math.floor(s / 60), r = Math.round(s % 60);
  return [m ? `${m} minute${m === 1 ? "" : "s"}` : "", r ? `${r} seconds` : ""].filter(Boolean).join(" ");
};
const sentence = (s: string): string => { const t = s.trim(); return !t || /[.!?।]$/.test(t) ? t : `${t}.`; };

export function makeWords(o: SongAsk): string {
  const seconds = Math.min(SONG_MAX, Math.max(SONG_MIN, Math.round(o.seconds)));
  const how = o.instrumental ? "An instrumental piece: no singing and no voices." : o.lyrics ? "A finished song with a singer, who sings exactly the lyrics below." : "A finished song with a singer, sung in the language of this request unless it names another.";
  return `${sentence(o.style)}\n${how} About ${long(seconds)} long, with a clear beginning and a proper ending.${o.lyrics && !o.instrumental ? `\n\nLyrics:\n${o.lyrics}` : ""}`;
}

const newWords = (op: EditOp): string => (op.lyrics ? ` Sing exactly these words there:\n\nLyrics:\n${op.lyrics}` : "");
const SAME = "Keep everything else in the song exactly as it is.";

/** One change to a song as it stands, `seconds` long. */
export function changeWords(op: EditOp, seconds: number): string {
  const text = (op.text ?? "").trim().replace(/[.\s]+$/, "");
  switch (op.do) {
    case "section": {
      const from = Math.floor(op.from ?? 0), to = Math.min(Math.ceil(seconds), Math.ceil(op.to ?? seconds));
      const rest = [from > 0 ? `before ${clock(from)}` : "", to < Math.floor(seconds) ? `after ${clock(to)}` : ""].filter(Boolean).join(" and ");
      return `Between ${clock(from)} and ${clock(to)}, ${text ? `make this change: ${text}` : "replace the words that are sung"}${rest ? `, while keeping everything ${rest} completely unchanged` : ""}.${newWords(op)}`;
    }
    case "extend": return `Extend the end of this song by ${Math.round(op.amount ?? 30)} seconds: ${text || "carry on in the same style to a natural ending"}. Keep the existing song intact before it.`;
    case "cover": return `Make a new version of this song in this style: ${text}. ${(op.amount ?? 0.6) >= 0.4 ? "Keep the same melody and structure" : "Keep only its mood and theme"}${op.lyrics ? "" : ", and the same lyrics if it has any"}.${op.lyrics ? ` Sing these lyrics instead:\n\nLyrics:\n${op.lyrics}` : ""}`;
    case "layer": return `Add ${(op.pick ?? "").replace(/_/g, " ")} along with the song${text ? `: ${text}` : ""}. ${SAME}${newWords(op)}`;
    case "band": return `Keep this recording intact on its exact timeline and build a full arrangement around it: drums, bass and harmony${text ? `, in this style: ${text}` : ""}.`;
    default: return `${text ? sentence(text) : "Change the words that are sung."} ${SAME}${op.lyrics ? ` The words that change are sung exactly like this:\n\nLyrics:\n${op.lyrics}` : ""}`;
  }
}
