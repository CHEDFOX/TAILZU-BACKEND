/**
 * THE RUNNING APP, LOOKED AT IN EVERY LANGUAGE THE JOB PUT IT INTO (docs/localize.md). Part of the screens round (screens.ts), while the project's dev server is
 * up: each page is opened on a phone and on a computer, every language's words are put where the source's stand (localize/fit.ts), and what no longer fits its
 * component is found by the browser's own measurements. A look at each language is kept as a picture for the report. What does not fit sends the job back to
 * give the components room, and the pages are looked at again (screens.ts theRepair). Never blocks: a page that cannot be looked at is named in the report.
 */
import { cut, oneLine } from "../work/model.js";
import { fitBrief, fitSource, misfits, placesOf, readFit, wordsFor, type Measured, type Misfit, type PageWords } from "../localize/fit.js";
import { isRtl } from "../localize/langs.js";
import { LostClaim, Yield, type Run } from "./run.js";
import type { ScreensState } from "./types.js";

const SIZES = [{ width: 360, height: 780, mobile: true }, { width: 1280, height: 800, mobile: false }] as const;
const PICTURES_MAX = 6;
const BUSY_MS = 11_000;

type Fit = NonNullable<ScreensState["fit"]>;
const fresh = (r: Run, first?: number): Fit => {
  const { tags, pages } = r.state.localized!;
  // Right to left first: it is the one that moves everything, so its picture is worth the most.
  const languages = [...tags].sort((a, b) => Number(isRtl(b)) - Number(isRtl(a)));
  return { pages: [], languages, left: [], unread: [], todo: pages.length ? [...pages] : [r.state.screens!.route ?? "/"], ...(first === undefined ? {} : { first }) };
};

/** The look is not to be had here: why, for the report. */
export function fitUnseen(r: Run, why: string): void {
  if (r.state.localized && !r.state.screens!.fit) r.state.screens!.fit = { ...fresh(r), todo: [], unread: [cut(why, 200)] };
}

export async function theFit(r: Run, origin: string): Promise<void> {
  const sc = r.state.screens!;
  const { inPage, store } = r.deps.screens!;
  if (!r.state.localized) return;
  if (!inPage) return fitUnseen(r, "this server's browser cannot run a script in the page.");
  const f = (sc.fit ??= fresh(r));
  if (!f.todo?.length) return;
  const pairs = await r.tools.words(f.languages);

  const ask = async (page: string, viewport: (typeof SIZES)[number], script: string): Promise<{ got: Measured; png?: Uint8Array }> => {
    for (let again = false; ; again = true) {
      try {
        const x = await inPage(new URL(page, origin).href, { viewport, script });
        const got = readFit(x);
        if (!got) throw new Error("it did not answer the measuring script");
        return { got, ...(x.png ? { png: x.png } : {}) };
      } catch (err) {
        if (again || (err as { code?: string } | null)?.code !== "busy") throw err;
        await r.deps.sleep(BUSY_MS);
      }
    }
  };
  const look = async (page: string): Promise<Misfit[]> => {
    const found: Misfit[] = [];
    let any = false;
    for (const size of SIZES) {
      const texts = (await ask(page, size, fitSource({}))).got.texts ?? [];
      const words = new Map<string, PageWords[]>(f.languages.map((tag) => [tag, wordsFor(texts, pairs, tag)] as const).filter(([, w]) => w.length));
      if (!words.size) continue;
      any = true;
      // The picture is of a language that has none yet.
      const leave = [...words.keys()].find((t) => !sc.shots.some((s) => s.language === t)) ?? [...words.keys()][0]!;
      const { got, png } = await ask(page, size, fitSource({ languages: [...words].map(([tag, w]) => ({ tag, words: w })), leave }));
      found.push(...misfits(page, got, words));
      if (png?.length && sc.shots.filter((s) => s.language).length < PICTURES_MAX && !sc.shots.some((s) => s.language === leave)) {
        const kept = await store.put(r.userId, r.jobId, png).catch(() => null);
        if (kept) sc.shots.push({ id: kept.id, route: page, viewport: size.mobile ? "mobile" : "desktop", language: leave });
      }
      await r.renew();
    }
    if (!any) throw new Error("none of the words on it are in the catalogs");
    return found;
  };

  while (f.todo.length) {
    if (r.signal.aborted) throw new LostClaim();
    const page = f.todo[0]!;
    try {
      f.left.push(...await look(page));
      f.pages.push(page);
    } catch (err) {
      if (err instanceof LostClaim) throw err;
      f.unread.push(`${page} (${oneLine(cut(String((err as Error)?.message || (err as { code?: string })?.code || err), 120), 120)})`);
    }
    f.todo.shift();
    await r.save();
    if (f.todo.length && r.env.turnsPerAdvance !== undefined) throw new Yield();
  }
  const n = placesOf(f.left).length;
  f.first ??= n;
  await r.log.note(f.pages.length ? `Put ${f.languages.length === 1 ? "the language" : `${f.languages.length} languages`} into the running app on ${f.pages.join(", ")}: ${n ? `${n} place${n === 1 ? " does" : "s do"} not fit` : "everything fits"}.` : `The app could not be looked at in its new languages: ${f.unread.join("; ")}.`);
  await r.save();
}

/** What the job is told to mend, with how many places it is; null when everything fits. The next look begins afresh. */
export function fitRepair(r: Run, round: number, rounds: number): { brief: string; places: number } | null {
  const f = r.state.screens!.fit;
  const places = f ? placesOf(f.left).length : 0;
  return places ? { brief: fitBrief(f!.left, round, rounds), places } : null;
}
export function fitAgain(r: Run): void {
  const f = r.state.screens!.fit;
  if (f) r.state.screens!.fit = fresh(r, f.first);
}
