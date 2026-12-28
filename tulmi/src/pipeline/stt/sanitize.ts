/**
 * THE REPETITION LOOP, AND NOTHING ELSE. This also used to delete goodbyes ("see you next time", "thanks for watching") by their
 * words, before anything had looked at the sound; whether one was said is the measured voice's to decide (speechGate.ts).
 *
 * Collapse a degenerate repetition loop ("you you you you you") that Whisper
 * emits when it loses signal mid-utterance. We keep at most TWO in a row and
 * drop the rest — two survives natural emphasis ("no no", "very very") while a
 * runaway loop of 3+ identical tokens collapses to "no no". (Not down to a
 * single token: that would flatten legitimate doubled words.)
 */
export function collapseRepetitions(text: string): string {
  const out: string[] = [];
  let last = "";
  let repeat = 0;
  for (const w of text.trim().split(/\s+/)) {
    const norm = w.toLowerCase();
    if (norm === last) {
      repeat += 1;
      if (repeat < 3) out.push(w); // keep the 1st + 2nd, drop the 3rd onward
    } else {
      last = norm;
      repeat = 1;
      out.push(w);
    }
  }
  return out.join(" ");
}
