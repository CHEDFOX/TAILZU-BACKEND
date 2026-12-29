/** RECIPES for the render check (screens/bots/cinemaRecipe.ts): a poster with its blanks and what was made with it, one being made, a film's, a song's, and edits for a file of theirs. */
import type { MadeView, RecipeSeen } from "../../src/experience/bots/screens/bots/reuse.js";
import { still } from "./cinema.js";
import { CINEMA_EDITS } from "./cinemaEdit.js";

const AT = 1_800_000_000_000;
const pic = (n: number): MadeView => ({ at: AT + n, on: "picture", state: "there", id: `p${n}`, type: "image/png", url: still(((n - 1) % 4) + 1, "1:1") });
const film: MadeView = { at: AT, on: "film", film: { kind: "film", id: "f2", at: AT, title: "Chai at the station", status: "board", hold: null, aspect: "9:16", seconds: 12, shots: 3, done: 0, poster: still(2, "9:16") } };
const edit = (id: string): MadeView => ({ at: AT, on: "edit", edit: CINEMA_EDITS.edits.find((e) => e.id === id)! });
const r = (id: string, kind: RecipeSeen["kind"], name: string, words: string, o: Partial<RecipeSeen> = {}): RecipeSeen =>
  ({ id, kind, name, words, blanks: [], needs: null, did: "", lyrics: false, people: [], cover: "", used: 0, made: [], ...o });

export const RECIPES_SEEN: Record<string, RecipeSeen> = {
  poster: r("r1", "picture", "Festival offer poster", "a Diwali poster for my sweet shop Mithaas, 30% off, till Sunday, warm golden light", {
    cover: still(1, "1:1"), used: 3, made: [pic(3), pic(2), pic(1)],
    blanks: [{ key: "b1", ask: "Occasion", was: "Diwali" }, { key: "b2", ask: "Offer", was: "30% off" }, { key: "b3", ask: "Until when", was: "till Sunday" }],
  }),
  making: r("r2", "picture", "Menu board", "a chalk menu board with today's three snacks", { cover: still(3, "4:3"), used: 1, made: [{ at: AT, on: "picture", state: "making", id: "", type: "", url: "" }] }),
  film: r("r3", "film", "Chai ad", "a 12 second ad for my chai stall in the rain", { cover: still(2, "9:16"), used: 1, people: ["Ravi", "Meera"], blanks: [{ key: "b1", ask: "Place", was: "my chai stall" }], made: [film] }),
  song: r("r4", "song", "Birthday song", "a birthday song for Riya, acoustic", { blanks: [{ key: "b1", ask: "Who for", was: "Riya" }], lyrics: true, used: 1, made: [edit("e3")] }),
  edit: r("r5", "edit", "Shop reel finish", "Vertical, Logo in the corner, Added music: soft piano", { needs: "video", did: "Vertical, Logo in the corner, Added music: soft piano", used: 2, made: [edit("e4"), edit("e2")] }),
};
export const RECIPES_LIST = { recipes: [...Object.values(RECIPES_SEEN).map(({ made: _made, ...x }) => x), r("r6", "move", "Slow zoom", "slowly zoom in while the leaves move", { needs: "image" })] };
