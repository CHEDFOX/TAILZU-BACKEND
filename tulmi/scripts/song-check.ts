/**
 * Can this server CHANGE a song it made, or only make one? Run it and see.
 *
 *   npx tsx scripts/song-check.ts
 *
 * In the production container (tsx is not installed there; the script is compiled with the server):
 *
 *   docker compose exec backend node dist/tulmi/scripts/song-check.js
 *
 * Two paid requests, about $0.20 in all, and a few minutes. It makes a short song with singing through the product's own door
 * (src/cinema/edit/songs.ts), says whether the model's memory of it came back, asks for one part of it to change, and then listens
 * whether the rest stayed the same. Both are saved in /tmp so they can be heard. With GEMINI_API_KEY set it goes to Google; without,
 * through OpenRouter, whose documentation does not say whether the memory comes through: that is what this is for. No memory: it stops
 * there, after the first request.
 */
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { getConfig } from "../src/config.js";
import { sameWave } from "../src/cinema/edit/made.js";
import { googleSongs, openrouterSongs, SongRefused, type SongOut } from "../src/cinema/edit/songs.js";
import { changeWords } from "../src/cinema/edit/songWords.js";
import { keep, openSound } from "../src/cinema/edit/sounds.js";

const CUT = { from: 20, to: 30 };

async function main(): Promise<number> {
  const c = getConfig();
  const google = !!c.GEMINI_API_KEY;
  if (!google && !c.OPENROUTER_API_KEY) { console.log("There is no OPENROUTER_API_KEY or GEMINI_API_KEY here."); return 1; }
  const songs = google ? googleSongs({ key: c.GEMINI_API_KEY!, model: c.SONG_MODEL }) : openrouterSongs({ model: c.SONG_MODEL, changes: true });
  console.log(`Asking ${c.SONG_MODEL} through ${google ? "Google" : "OpenRouter"}.`);
  const dir = join("/tmp", "song-check");
  await mkdir(dir, { recursive: true });
  const timed = async (what: string, ask: () => Promise<SongOut>): Promise<SongOut> => {
    const at = Date.now();
    const r = await ask();
    console.log(`${what}: ${Math.round((Date.now() - at) / 1000)} s, ${(r.bytes.length / 1e6).toFixed(1)} MB, $${r.usd.toFixed(2)}`);
    return r;
  };

  const one = await timed("1. A song", () => songs.make({ style: "A gentle acoustic birthday song for a friend, one warm voice and a guitar", seconds: 45 }));
  await writeFile(join(dir, "1-song.mp3"), one.bytes);
  console.log(one.plan ? "   Its sections and lyrics came with it." : "   No sections or lyrics came with it.");
  if (!one.memory) {
    console.log("   Its memory did NOT come back, so songs can be made here but not changed.");
    console.log(google ? "\nResult: NO. Google sent no signature; try again later." : "\nResult: NO, not through OpenRouter. A Google key would do it: set GEMINI_API_KEY in tulmi/.env, restart, and run this again.");
    return 2;
  }
  console.log(`   Its memory came back (${(one.memory.length / 1e6).toFixed(1)} MB).`);

  const first = await openSound(one);
  const two = await timed("2. The same song with one part changed", () => songs.change({ memory: one.memory!, ask: changeWords({ do: "section", ...CUT, text: "a bright flute plays the tune instead of the singing" }, first.seconds) }));
  await writeFile(join(dir, "2-changed.mp3"), two.bytes);
  const second = await openSound(two);
  const before = await sameWave(await keep(first, [[1, CUT.from - 2]]), await keep(second, [[1, CUT.from - 2]]));
  const inside = await sameWave(await keep(first, [[CUT.from + 1, CUT.to - 1]]), await keep(second, [[CUT.from + 1, CUT.to - 1]]));
  console.log(`   Alike before the change: ${Math.round(before * 100)}%. Alike inside it: ${Math.round(inside * 100)}%.`);
  const ok = before > 0.5 && inside < before - 0.2;
  console.log("\nListen to both:\n  docker compose cp backend:/tmp/song-check ./song-check");
  console.log(ok
    ? `\nResult: YES. The part changed and the rest stayed.${google ? "" : " Set SONG_EDIT_OPENROUTER=true in tulmi/.env and restart."}`
    : `\nResult: NOT CLEAR from the sound alone. Listen: if it is the same song with a flute around 0:20 to 0:30, it works${google ? "" : " and SONG_EDIT_OPENROUTER=true can be set"}; if it is a different song, it doesn't.`);
  return ok ? 0 : 3;
}

main().then((code) => process.exit(code), (err: unknown) => {
  console.log(err instanceof SongRefused ? "\nThe model refused the request." : `\nIt failed: ${(err as Error)?.message ?? "error"}`);
  process.exit(1);
});
