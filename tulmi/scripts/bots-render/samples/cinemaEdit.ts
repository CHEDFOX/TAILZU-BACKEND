/** THE EDIT DESK for the render check (screens/bots/cinemaEdit.ts): a picture, a video and a song with their versions, and one being changed. */
import type { EditVersionView, EditView } from "../../../src/experience/bots/screens/bots/cinemaEdit.js";
import { still } from "./cinema.js";

const AT = 1_800_000_000_000;
const v = (n: number, parent: number, what: string, words: string, o: Partial<EditVersionView>): EditVersionView =>
  ({ n, parent, what, words, seconds: 0, length: "", width: 0, height: 0, type: "image/png", url: "https://api.local/v1/cinema/media/x?exp=1&sig=x", at: AT + n, ...o });
const e = (id: string, kind: EditView["kind"], name: string, versions: EditVersionView[], o: Partial<EditView> = {}): EditView =>
  ({ id, kind, name, from: "picture", state: "ready", doing: "", asked: "", reply: "", error: "", head: versions.at(-1)!.n, versions, createdMs: AT, updatedMs: AT, ...o });
const P = { width: 1280, height: 960, url: still(1, "16:9") }, V = { type: "video/mp4", width: 1920, height: 1080 }, S = { type: "audio/mpeg" };

export const CINEMA_EDITS = { studio: true, edits: [
  e("e1", "image", "A chai stall at dusk", [
    v(1, 0, "The original", "", P), v(2, 1, "Changed: a warm sunset sky", "make the sky a warm sunset", P), v(3, 2, "Cropped to 4:5, Added words: Open till late", "crop for instagram and write open till late at the bottom", { ...P, width: 768, height: 960 }),
  ], { reply: "Cropped to 4:5, with your words along the bottom.", head: 2 }),
  e("e2", "video", "Rain on the shop window", [v(1, 0, "The original", "", { ...V, seconds: 24, length: "0:24" }), v(2, 1, "Added music: soft piano", "add soft piano", { ...V, seconds: 24, length: "0:24" })], { from: "upload" }),
  e("e3", "sound", "A birthday song for Riya", [v(1, 0, "The song", "a birthday song, acoustic", { ...S, seconds: 121, length: "2:01" }), v(2, 1, "Made a part again 0:30 to 0:45: brass", "", { ...S, seconds: 121, length: "2:01" })], { from: "song", error: "The music studio couldn't make that. Try saying it another way." }),
  e("e4", "video", "Walk through the market", [v(1, 0, "The original", "", { ...V, width: 1080, height: 1920, seconds: 12, length: "0:12" })], { from: "upload", state: "working", doing: "Making the change (2 of 3)", asked: "cut the start, make it snow and add wind" }),
] };
export const EDIT_ID = { picture: "e1", colour: "e1", part: "e1", video: "e2", "video-cut": "e2", song: "e3", "song-remake": "e3", working: "e4" } as const;
export const EDIT_TOOL: Record<keyof typeof EDIT_ID, string> = { picture: "", colour: "colour", part: "part", video: "", "video-cut": "cut", song: "", "song-remake": "song", working: "" };
