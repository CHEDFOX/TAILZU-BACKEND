/**
 * A JOB FROM THE PHONE THAT HAD TO ASK WHICH COMPUTER, AS ITS CARD IN TALK (src/computer/service.ts): a row to press for each of theirs. One
 * press and it starts there. From then on the card is one line, where it went and how far it has got; what comes of it is a turn of its own.
 */
import type { Node } from "../../../../../../shared/types/sdui.js";
import type { ComputerTaskCard } from "../../../../computer/service.js";
import { call, icon, listCard, listRow, meta, row, seq, statusMark, type Mark } from "../../kit.js";
import { refresh, toast } from "./parts.js";

/** How each stands, once it is somewhere. Called off, there is nothing left to draw. */
const STANDS: Record<Exclude<ComputerTaskCard["state"], "which" | "cancelled">, readonly [Mark, string]> = {
  waiting: ["waiting", "Waiting for"], starting: ["working", "Starting on"], running: ["working", "Working on"], done: ["done", "Done on"], needs: ["failed", "Not finished on"], failed: ["failed", "Not done on"],
};

export function computerCard(t: ComputerTaskCard): Node[] {
  if (t.state === "cancelled") return [];
  if (t.state === "which") {
    return !t.choices.length ? [] : [listCard(t.choices.map((c) => listRow({
      label: c.name, sub: c.on ? "On now" : "Off now", left: icon("computer", { size: 20 }), chevron: false,
      onPress: call("POST", `/v1/computer/tasks/${t.id}/on`, { computer: c.id }, {
        ok: seq(toast(c.on ? `Starting on ${c.name}` : `Kept for ${c.name}. It asks you there when it's on.`), refresh), fail: seq(toast("Couldn't send it there. Ask me again.", true), refresh),
      }),
    })))];
  }
  const [mark, words] = STANDS[t.state];
  return [row([statusMark(mark), meta(`${words} ${t.where}`, { size: 13 })], { gap: 10, alignItems: "center" })];
}
