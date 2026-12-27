/** An edit as its screens read it from its door (routes/bots/cinemaEdit.ts), and the two addresses they share. */
export const EDITS = "/v1/cinema/edits";
export const abs = (path: string): string => (/^(https?:\/\/|data:)/.test(path) ? path : `${process.env.PUBLIC_ORIGIN || "https://api.x0bot.com"}${path}`);
/** Their own words, never read as a reference by the app. */
export const plain = (s: string): string => (/^[$@]/.test(s) ? `\\${s}` : s);

export interface EditVersionView { n: number; parent: number; what: string; words: string; seconds: number; length: string; width: number; height: number; type: string; url: string; at: number; /** Two with the same one were made from one ask, to choose from. */ take?: number }
export interface EditView {
  id: string; kind: "image" | "video" | "sound"; name: string; from: string; state: "working" | "ready"; doing: string; asked: string; reply: string; error: string;
  head: number; versions: EditVersionView[]; createdMs: number; updatedMs: number;
  /** The edits the version on show is made of, and which are on. */
  layers?: { n: number; on: boolean; what: string }[];
  /** From the project's own door only: its wave, shots and parts, and the writing in a picture once it was read. */
  see?: { peaks: string; parts: { name: string; from: number; to: number }[]; cuts: number[]; strip: { url: string; n: number; cols: number } | null } | null;
  found?: { text: string; area: { x: number; y: number; w: number; h: number } }[] | null;
}
export interface EditsData { studio: boolean; edits: EditView[] }
