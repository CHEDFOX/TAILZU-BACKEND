/**
 * "OPEN SPOTIFY ON MY LAPTOP", "LAPTOP PE REPORT BHEJ DO", "WHEN MY PC IS ON, CLEAN UP MY DOWNLOADS":
 * a task the phone is to hand to the person's computer (service.ts). Read off the words alone, with no model: the phone
 * answers at once, and nothing is spent on deciding.
 *
 * What is NOT one: a question about how to do something on a computer ("how do I install Python on my laptop") is asked to
 * be answered, not done; and a sentence about the computer itself ("my laptop is slow") names no task.
 */
const DEVICE = "(?:computer|pc|laptop|desktop|mac|macbook|system|machine)";
const NOT_A_TASK = /^(?:how|what|why|which|where|when (?:did|does|was)|can i|could i|should i|do i|is (?:it|my|there)|are there|does|did|my (?:computer|pc|laptop|desktop|mac|macbook|system|machine) (?:is|was|keeps|won'?t|isn'?t|has|got))\b/i;

/** The goal to hand over, in their own words with the device taken out; or null when this is not a task for the computer. */
export function computerTask(said: string): string | null {
  const s = String(said || "").replace(/\s+/g, " ").trim();
  if (!s || s.length > 500) return null;
  // A call in front ("hey xobe, …") and pleasantries are not the task.
  const plain = s.replace(/^(?:(?:hey|hi|ok|okay|yo)\s+[\w']+[,!.]?\s+)/i, "");
  const forms: RegExp[] = [
    // "when my PC is on, …" / "whenever my laptop turns on …": the task waits for it (it always does when the computer is off).
    new RegExp(`^(?:when|whenever|once|as soon as)\\s+(?:my\\s+)?${DEVICE}\\s+(?:is on|turns on|comes on|starts(?: up)?|wakes(?: up)?|is back|gets on|boots(?: up)?)[,:]?\\s+(.+)$`, "i"),
    // "tell / ask / get / have my laptop to …"
    new RegExp(`^(?:please\\s+)?(?:tell|ask|get|have|make)\\s+my\\s+${DEVICE}\\s+(?:to\\s+)?(.+)$`, "i"),
    // "on my computer, …" first, or "…, on my computer" / "… on my laptop" last.
    new RegExp(`^(?:on|in|from)\\s+my\\s+${DEVICE}[,:]?\\s+(.+)$`, "i"),
    new RegExp(`^(.+?)[,]?\\s+(?:on|in|from|using)\\s+my\\s+${DEVICE}(?:\\s+(?:please|for me|now|right now))*[.!?]*$`, "i"),
    // Hinglish: "laptop pe report bhej do", "mere computer par spotify chalao", "pc mein downloads saaf karo".
    new RegExp(`^(?:mere|meri|mera|apne)?\\s*${DEVICE}\\s+(?:pe|par|mein|me|mai|se)\\s+(.+)$`, "i"),
    new RegExp(`^(.+?)\\s+(?:mere|meri|mera|apne)?\\s*${DEVICE}\\s+(?:pe|par|mein|me|mai|se)(?:\\s+(?:karo|kar do|do|please))?[.!?]*$`, "i"),
  ];
  for (const re of forms) {
    const m = re.exec(plain);
    if (!m) continue;
    const goal = m[1]!.replace(/^(?:please|pls|kindly|can you|could you|would you)\s+/i, "").replace(/[\s,]+$/, "").replace(/[.!?]+$/, "").trim();
    if (goal.length < 3 || NOT_A_TASK.test(goal) || NOT_A_TASK.test(plain)) return null;
    return goal.charAt(0).toUpperCase() + goal.slice(1);
  }
  return null;
}
