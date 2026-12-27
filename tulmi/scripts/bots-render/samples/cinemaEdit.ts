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
  e("e2", "video", "Rain on the shop window", [v(1, 0, "The original", "", { ...V, seconds: 24, length: "0:24" }), v(2, 1, "Added music: soft piano", "add soft piano", { ...V, seconds: 24, length: "0:24" })], { from: "upload", reply: "Soft piano is under it now, quieter where people talk." }),
  e("e3", "sound", "A birthday song for Riya", [v(1, 0, "The song", "a birthday song, acoustic", { ...S, seconds: 121, length: "2:01" }), v(2, 1, "Made a part again 0:30 to 0:45: brass", "", { ...S, seconds: 121, length: "2:01" })], { from: "song", error: "The music studio couldn't make that. Try saying it another way." }),
  e("e4", "video", "Walk through the market", [v(1, 0, "The original", "", { ...V, width: 1080, height: 1920, seconds: 12, length: "0:12" })], { from: "upload", state: "working", doing: "Making the change (2 of 3)", asked: "cut the start, make it snow and add wind" }),
] };

/** The same three as a build that runs a page (LiveView) is given them, from each one's own door: to touch (screens/bots/editByHand.ts). */
const at = (n: number, aspect: string): string => `https://api.local/v1/cinema/media/still-${n}-${encodeURIComponent(aspect)}.svg`;
const wave = Array.from({ length: 240 }, (_, i) => Math.round(Math.min(35, 6 + 26 * Math.abs(Math.sin(i * 0.9)) * (i % 80 > 40 ? 1 : 0.5))).toString(36)).join("");
const one = (id: string, url: string, o: Partial<EditView>): EditView => { const e = CINEMA_EDITS.edits.find((x) => x.id === id)!; return { ...e, ...o, versions: e.versions.map((x) => ({ ...x, url })) }; };
export const EDITS_BY_HAND: Record<string, EditView> = {
  e1: one("e1", at(1, "16:9"), { reply: "", layers: [{ n: 2, on: true, what: "Changed: a warm sunset sky" }], found: null }),
  e2: one("e2", at(2, "16:9"), { layers: [{ n: 2, on: true, what: "Added music: soft piano" }], see: { peaks: wave, parts: [], cuts: [7.5, 16], strip: { url: at(2, "16:9"), n: 24, cols: 6 } } }),
  e3: one("e3", at(1, "1:1"), { error: "", layers: [{ n: 2, on: true, what: "Made a part again 0:30 to 0:45: brass" }], see: { peaks: wave, cuts: [], strip: null, parts: [["Intro", 0, 12], ["Verse", 12, 45], ["Chorus", 45, 75], ["Verse", 75, 95], ["Chorus", 95, 121]].map(([name, from, to]) => ({ name: name as string, from: from as number, to: to as number })) } }),
};

export const EDIT_ID = { picture: "e1", video: "e2", song: "e3", working: "e4" } as const;

/** THE TALK, making and changing things (screens/bots/makeCard.ts): the one question, a video being filmed, a storyboard to say yes to, a picture changed twice, a song. */
const me = (id: string, text: string) => ({ id, role: "me", text, at: AT, opens: [], approvals: [], paise: 0 });
const it = (id: string, text: string, make: string) => ({ id, role: "bot", text, at: AT + 1, opens: [], approvals: [], paise: 0, by: { slug: "cinema", name: "Kutt", color: "#6b3a5e" }, did: { make } });
const film = (o: object) => ({ kind: "film", film: { id: "f1", title: "A chai stall in the rain", status: "rendering", hold: null, shots: 3, done: 1, aspect: "9:16", poster: null, film: null, animatic: null, ...o } });
const talk = (turns: unknown[], makes: Record<string, unknown> = {}) => ({ "GET /v1/botsapp/talk?limit=40&window=1": { session: "s-talk-1", people: [], commands: [], turns, makes } });
const edit = (id: string, o: object = {}) => ({ kind: "edit", edit: { ...CINEMA_EDITS.edits.find((x) => x.id === id)!, ...o } });
const ASKED = [me("t1", "make a video of a chai stall in the rain"), it("t2", "Which shape should it be: vertical, wide or square?", "ask:shape:make a video of a chai stall in the rain")];
export const TALK_MAKES = {
  "make-ask": talk(ASKED),
  "make-video": talk([...ASKED, me("t3", "Vertical"), it("t4", "On it. Your video shows here as it's made.", "film:f1")], { "film:f1": film({}) }),
  "make-board": talk([me("t1", "make a 40 second vertical video of a chai stall in the rain"), it("t2", "On it.", "film:f1")], { "film:f1": film({ status: "board" }) }),
  "make-change": talk([me("t1", "make the sky a warm sunset"), it("t2", "On it.", "edit:image:e1:2"), me("t3", "crop it for instagram and write open till late at the bottom"), it("t4", "On it.", "edit:image:e1:3")],
    { "edit:image:e1:2": edit("e1", { head: 3 }), "edit:image:e1:3": edit("e1", { head: 3 }) }),
  "make-song": talk([me("t1", "make a birthday song for Riya, acoustic"), it("t2", "On it.", "edit:sound:e3:1")], { "edit:sound:e3:1": edit("e3", { error: "", reply: "Here it is. Tell me what to change." }) }),
} as const;
