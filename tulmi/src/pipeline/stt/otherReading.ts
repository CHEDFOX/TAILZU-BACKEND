/**
 * THE SECOND READING, KEPT FOR WHOEVER ACTS ON THE WORDS NEXT.
 *
 *   keepReading(userId, heard, other, now?)   the route that heard them (/v1/transcribe-clean)
 *   otherReading(userId, words, now?)         the one key's brain, a moment later: the same words with what the other recogniser heard, or null
 *
 * Two recognisers can disagree about one clip (SttResult.alternative): "this pen" to one, "these pants" to the other. The writer was told
 * both; the brain that decides what was meant, and Ask, got only the first, from a computer that was never sent the second. An installed app sends
 * no id with the words, so it is found by them: they have to be a clip's own, whole. For a minute, in this process's memory, for that person; never of a private window (the
 * caller's part), and never logged.
 */
const KEPT_MS = 60_000;
/** An ask said in stretches is one per pause. */
const PER_PERSON = 6;
const PEOPLE_MAX = 2_000;
const people = new Map<string, Array<{ heard: string; other: string; at: number }>>();
export function resetReadingsForTests(): void { people.clear(); }

const flat = (s: string): string => s.normalize("NFKC").replace(/\s+/g, " ").trim();

/** Every clip is kept, one both agreed on too (`other` empty): what is asked next is then known to be other words than an earlier clip's. */
export function keepReading(userId: string, heard: string, other: string | undefined, now: number = Date.now()): void {
  const h = flat(heard), o = flat(other ?? "");
  if (!userId || !h) return;
  const list = (people.get(userId) ?? []).filter((r) => now - r.at < KEPT_MS);
  list.push({ heard: h, other: o || h, at: now });
  people.delete(userId);
  people.set(userId, list.slice(-PER_PERSON));
  for (const [id, l] of people) {
    if (people.size <= PEOPLE_MAX && now - l[l.length - 1]!.at < KEPT_MS) break;
    people.delete(id);
  }
}

/** Letters only: a full stop between two stretches, or a comma after the name they call it by, is not another word. */
const bare = (s: string): string => s.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();
/** Words cut from the front before they are asked: "Blip, ", "hey X0 bot, ". */
const CALLED = 3;

/** Only for the very clips these words came from: one, or several said one after another, whole (or without the name called first), the newest that fit. A word they share with an older clip says nothing. */
export function otherReading(userId: string, words: string, now: number = Date.now()): string | null {
  const said = bare(words);
  if (!said) return null;
  const list = (people.get(userId) ?? []).filter((r) => now - r.at < KEPT_MS);
  for (let end = list.length; end > 0; end--) for (let n = 1; n <= end; n++) {
    const clips = list.slice(end - n, end);
    const heard = bare(clips.map((c) => c.heard).join(" "));
    const called = heard.endsWith(` ${said}`) ? heard.slice(0, -said.length).trim().split(" ").length : 0;
    if (heard !== said && !(called && called <= CALLED && said.includes(" "))) continue;
    const other = clips.map((c) => c.other).join(" ");
    return bare(other) === heard ? null : other;
  }
  return null;
}
