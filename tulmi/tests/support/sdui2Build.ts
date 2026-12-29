// The screen builders only the tests write with: the server's own are src/experience/sdui2/build.ts.
import type {
  ActionRef, InputProps, ListProps, Node, RuleSpec, TextTemplate,
} from "../../../shared/types/sdui.js";
import { cond } from "../../src/experience/sdui2/build.js";

type Style = Record<string, unknown>;

/** Text with holes: `t("{{ count(state.done) }} of {{ count(state.items) }} done")`. Server words only. */
export const t = (template: string): TextTemplate => ({ $t: template });

/** Draw a template. A `Use` carries nothing else: a style or a visibleIf on it would be lost when it expands. */
export function use(def: string, args?: Record<string, unknown>, slots?: Record<string, Node | Node[]>): Node {
  return { type: "Use", def, ...(args ? { args } : {}), ...(slots ? { slots } : {}) };
}

/** Where a `Use`'s `slots` content lands inside a template. */
export const slot = (name: string): Node => ({ type: "Slot", name });

/** Rows from an array, one template each, windowed. A List in a Screen's body becomes the screen's scroller. */
export const list = (props: ListProps, style: Style = {}): Node =>
  ({ type: "List", props: props as unknown as Record<string, unknown>, ...(Object.keys(style).length ? { style } : {}) });

export interface FieldOpts {
  /** The state path the value is read from and written back to. */
  value?: string;
  style?: Style;
  onChange?: ActionRef;
  onSubmit?: ActionRef;
  onDismiss?: ActionRef;
}

/** One field node. The value is sanitized, capped and stored — never evaluated. */
export function input(props: InputProps, o: FieldOpts = {}): Node {
  const on: Record<string, ActionRef> = {};
  if (o.onChange) on.onChange = o.onChange;
  if (o.onSubmit) on.onSubmit = o.onSubmit;
  if (o.onDismiss) on.onDismiss = o.onDismiss;
  return {
    type: "Input",
    props: props as unknown as Record<string, unknown>,
    ...(o.value ? { bind: { value: o.value } } : {}),
    ...(o.style ? { style: o.style } : {}),
    ...(Object.keys(on).length ? { on } : {}),
  };
}

/** Fired on the change from false to true. */
export const when = (id: string, expr: string, action: ActionRef, o: Omit<RuleSpec, "id" | "when" | "do"> = {}): RuleSpec =>
  ({ id, when: cond(expr), do: action, ...o });
