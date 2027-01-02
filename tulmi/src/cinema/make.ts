/**
 * MAKING AND CHANGING THINGS FROM THE TALK (docs/talk-door.md section 3c): what Xobe's thread asks of the cinema bot's services. Each
 * answers at once with a mark for the turn ("edit:<kind>:<id>:<version>", "film:<id>") and a line to say; the thing itself is made in the
 * background and drawn on that turn as it goes (screens/bots/makeCard.ts).
 *
 * No settings are asked. What was not said is chosen: a video is ten seconds, a song two minutes; both are easy to change once they are
 * there. Only what cannot be guessed and would mean making it again is asked, as one card (botsBots/makeAsk.ts missing): a video's shape,
 * or what it is about. Up to 15 seconds is filmed straight through; anything longer shows its storyboard first, once, because that is
 * where the money is.
 *
 * A THING IN 3D is two steps on one turn: its picture first ("idea:<picture id>", drawn in the background), then, on one yes, the thing built
 * from it ("scene:<id>", cinema/scene). Both are begun from their card (routes/bots/botsTalk.ts POST talk/make), and only looked at here.
 */
import type { MakeAsk, MakeTarget, MediaKind } from "../botsBots/makeAsk.js";
import { missing, readRef, secondsIn } from "../botsBots/makeAsk.js";
import type { MakePort, Making } from "../bots/ports.js";
import type { EditService } from "./edit/service.js";
import type { EditRow } from "./edit/types.js";
import type { SceneRecord } from "./scene/store.js";
import type { PictureView } from "./public.js";
import type { CinemaService, FilmMade } from "./service.js";

const VIDEO_SECONDS = 10;
const SONG_SECONDS = 120;
/** The most of a talk's things drawn at once. */
const VIEWS_MOST = 24;
const FILMS_MOST = 8;

/** The picture of something to be built in 3D: being drawn, there, or stopped (`error`: why, where it is known). */
export interface IdeaView { state: "drawing" | "there" | "stopped"; picture?: PictureView; error?: string }
export type MakeView<E, S = SceneRecord> = { kind: "edit"; edit: E } | { kind: "film"; film: FilmMade } | { kind: "idea"; idea: IdeaView } | { kind: "scene"; scene: S };

export interface TalkMakes extends MakePort {
  views(userId: string, refs: readonly string[]): Promise<Record<string, MakeView<EditRow>>>;
}

/** The version this change will be: the next number, or the second of a file being opened for it. */
const coming = (r: EditRow): number => (r.versions.length ? Math.max(...r.versions.map((v) => v.n)) + 1 : r.job?.next ? 2 : 1);
const refOf = (r: EditRow, n: number): string => `edit:${r.kind}:${r.id}:${n}`;
const THING: Record<MediaKind, string> = { image: "picture", video: "video", sound: "sound" };

export function createTalkMakes(cinema: CinemaService, edits: EditService | null, on: { films(): boolean; edits(): boolean }, scenes: { get(userId: string, id: string): Promise<SceneRecord | null> } | null = null): TalkMakes {
  const refuse = (message: string): never => { throw Object.assign(new Error(message), { status: 409 }); };
  return {
    can: (what) => (what === "film" ? on.films() : !!edits && on.edits()),

    async make(userId, ask: MakeAsk, target: MakeTarget | null, files: readonly string[]): Promise<Making> {
      const q = missing(ask);
      if (q && "words" in ask) {
        // The mark keeps the words alone, so a length only the model read is written into them.
        const long = "seconds" in ask && ask.seconds && !secondsIn(ask.words) ? ` (${ask.seconds} seconds)` : "";
        return { ref: `ask:${q}:${ask.words.slice(0, 1980)}${long}`, say: q === "shape" ? "Which shape should it be: vertical, wide or square?" : ask.do === "song" ? "What should the song be about?" : "What should happen in it?" };
      }
      if (ask.do === "film") {
        const seconds = ask.seconds ?? VIDEO_SECONDS;
        const f = await cinema.create(userId, { idea: ask.words, length: seconds, aspect: ask.aspect!, ...(seconds > 15 ? { lane: "short" } : {}) });
        return { ref: `film:${f.film.id}`, say: seconds > 15 ? "On it. You'll see the storyboard here first, then I film it." : "On it. Your video shows here as it's made." };
      }
      if (!edits) return refuse("I can't change things here just now.");
      if (ask.do === "song") {
        const r = await edits.song(userId, { words: ask.words, ...(ask.lyrics ? { lyrics: ask.lyrics } : {}), instrumental: ask.instrumental, seconds: ask.seconds ?? SONG_SECONDS });
        return { ref: refOf(r, 1), say: "On it. Your song will be here in a minute or two." };
      }
      if (!target) return refuse("Send me the picture, video or sound you want changed.");
      if (ask.do === "move") {
        const r = await edits.animate(userId, target.from === "edit" ? { edit: target.id } : { from: target.from, id: target.id }, { words: ask.words, ...(ask.seconds ? { seconds: ask.seconds } : {}) });
        return { ref: refOf(r, 1), say: "On it. It takes a few minutes to bring a picture to life." };
      }
      if (ask.do === "undo") {
        const row = target.from === "edit" ? await edits.get(userId, target.id) : null;
        const shown = row?.versions.find((v) => v.n === row.head);
        const n = ask.to === "first" ? row?.versions[0]?.n : shown?.parent;
        if (!row || !n || n === row.head) return refuse(`There's nothing to undo: that's the ${THING[target.kind]} as it was.`);
        await edits.use(userId, row.id, n);
        return { ref: refOf(row, n), say: ask.to === "first" ? "Back to the original." : "Undone." };
      }
      const r = target.from === "edit"
        ? await edits.change(userId, target.id, { words: ask.words, files: [...files] })
        : await edits.start(userId, target.from, target.id, { words: ask.words, files: [...files] });
      return { ref: refOf(r, coming(r)), say: "On it." };
    },

    async views(userId, refs) {
      const out: Record<string, MakeView<EditRow>> = {};
      const mine = [...new Set(refs)].slice(-VIEWS_MOST).flatMap((ref) => { const r = readRef(ref); return r ? [{ ref, r }] : []; });
      const rows = edits && mine.some((m) => "edit" in m.r) ? new Map((await edits.list(userId)).map((x) => [x.id, x])) : new Map<string, EditRow>();
      const films = mine.filter((m) => "film" in m.r).slice(-FILMS_MOST);
      await Promise.all(films.map(async (m) => {
        const film = await cinema.madeFilm(userId, (m.r as { film: string }).film).catch(() => null);
        if (film) out[m.ref] = { kind: "film", film };
      }));
      await Promise.all(mine.filter((m) => "idea" in m.r || "scene" in m.r).slice(-FILMS_MOST).map(async (m) => {
        if ("idea" in m.r) {
          const at = await cinema.drawn(userId, m.r.idea).catch(() => undefined);
          // Could not be read: left out, so the next look draws it. Null: a restart lost it on its way.
          if (at !== undefined) out[m.ref] = { kind: "idea", idea: !at ? { state: "stopped" } : at.state === "failed" ? { state: "stopped", error: at.error } : at };
        } else if ("scene" in m.r) {
          const scene = await scenes?.get(userId, m.r.scene).catch(() => null);
          if (scene) out[m.ref] = { kind: "scene", scene };
        }
      }));
      for (const m of mine) {
        const row = "edit" in m.r ? rows.get(m.r.edit) ?? await edits?.get(userId, m.r.edit).catch(() => null) : null;
        if (row) { rows.set(row.id, row); out[m.ref] = { kind: "edit", edit: row }; }
      }
      return out;
    },
  };
}
