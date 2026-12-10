/**
 * HOW A PICTURE WAS READ, as its card or page shows it (cinema/treatment/tell.ts tellPerson): a quiet "How I read it" under the picture, closed
 * until it is tapped, and, when the picture still misses something it was meant to show, one plain line saying so. Words only: never a model,
 * a prompt, a checker's mark or a cost. A picture made without a treatment draws neither.
 */
import type { ActionSpec, Node } from "../../../../../../shared/types/sdui.js";
import type { HowRead } from "../../../../cinema/public.js";
import { box, col, icon, meta, row, text, when, C } from "../../kit.js";
import { plain } from "../../../../cinema/compile.js";

/** The state path that holds one picture's open/closed: ids are letters, digits, "_" and "-", and a path keeps to the first two. */
const openPath = (id: string): string => `hr_${id.replace(/[^A-Za-z0-9_]/g, "_")}`;

export function howIRead(id: string, v: HowRead): Node[] {
  const out: Node[] = [];
  if (v.how) {
    const path = openPath(id);
    out.push(
      row([meta(v.how.title, { size: 12 }), icon("down", { size: 14 })], { gap: 4, alignItems: "center", alignSelf: "flex-start", paddingVertical: 2 }, { kind: "toggleState", path } as ActionSpec),
      when({ truthy: path }, col(
        v.how.lines.map((l) => box([meta(plain(l.label), { size: 10.5 }), text(plain(l.text), { size: 13, color: C.grey70, lineHeight: 18 })], { gap: 1 })),
        { gap: 8, padding: 12, borderRadius: 12, backgroundColor: C.surface },
      )),
    );
  }
  if (v.mayNotShow) out.push(meta(plain(v.mayNotShow), { size: 12 }));
  return out;
}
