/**
 * A SCREEN, PLAYED THE WAY THE PHONE PLAYS IT: for tests of what a press comes to, step by step, in the words a person sees.
 *
 *   const p = play(screen, { answer: (call) => ({ ok: true }) });
 *   await p.tap("Later");  p.says();  await p.wait(10_000);  await p.redraw(next);
 *
 * It keeps the store, weighs the conditions and runs the actions as the phone's own runner does (app src/sdui/actions.ts, fill.ts, state.ts; the window's
 * src/app/sdui/actions.js means the same), over a clock of its own, so ten seconds pass at once. Nothing is drawn: `says()` is every word on show.
 *
 * An action it does not know stops the test: a screen that starts using a new one needs it here first.
 */
import type { ActionRef, ActionSpec, Condition, Node } from "../shared/types/sdui.js";

export interface Call { method: string; path: string; body?: unknown }
/** The server said no, in its own code. */
export class Refused extends Error { constructor(readonly code: string, message = code) { super(message); } }
/** Nothing came back. */
export class NoAnswer extends Error {}

export interface Played { root?: Node; state?: Record<string, unknown>; actions?: Record<string, ActionSpec> }

type Dict = Record<string, unknown>;
const isDict = (v: unknown): v is Dict => !!v && typeof v === "object" && !Array.isArray(v);
const copy = <T>(v: T): T => (v === undefined ? v : JSON.parse(JSON.stringify(v)) as T);
/** Actions that leave the page or the app: written down, not followed. */
const LEAVES = new Set(["navigate", "navigateBack", "switchTab", "openUrl", "copyText", "copyToClipboard", "share", "refresh", "download"]);

/** `alone`: opened from the Home Screen or a notification, so it is the only page there is and "back" does nothing on it. */
export function play(first: Played, o: { answer?: (call: Call) => unknown; alone?: boolean } = {}) {
  let screen = first;
  let state: Dict = copy(first.state ?? {});
  let now = 0;
  let timers: Array<{ at: number; go: () => void }> = [];
  const calls: Call[] = [], toasts: string[] = [], went: ActionSpec[] = [], faults: unknown[] = [];

  // ------------------------------------------------------------- the store (state.ts)
  const get = (path: string): unknown => path.split(".").reduce<unknown>((at, k) => (at == null ? undefined : (at as Dict)[k]), state);
  const set = (path: string, value: unknown): void => {
    const keys = path.split(".");
    let at = state;
    for (const k of keys.slice(0, -1)) { if (!isDict(at[k])) at[k] = {}; at = at[k] as Dict; }
    at[keys.at(-1)!] = value;
  };

  // ------------------------------------------------------------- what a value refers to (fill.ts)
  const fill = (v: unknown): unknown => {
    if (typeof v === "string") return v.startsWith("\\$") ? v.slice(1) : v.startsWith("$state.") ? get(v.slice(7)) : v;
    if (Array.isArray(v)) return v.map(fill);
    return isDict(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fill(x)])) : v;
  };
  const words = (v: unknown): string => String(v ?? "").replace(/\$state\.([A-Za-z0-9_.-]*[A-Za-z0-9_-])/g, (_, p: string) => String(get(p) ?? ""));

  // ------------------------------------------------------------- conditions (actions.ts evalCondition)
  const holds = (c: Condition | undefined): boolean => {
    if (!c) return true;
    const x = c as unknown as Record<string, never>;
    if ("eq" in x) return get(x.eq[0]) === x.eq[1];
    if ("neq" in x) return get(x.neq[0]) !== x.neq[1];
    if ("gt" in x) return Number(get(x.gt[0])) > x.gt[1];
    if ("in" in x) return (x.in[1] as unknown[]).includes(get(x.in[0]));
    if ("truthy" in x) return !!get(x.truthy);
    if ("falsy" in x) return !get(x.falsy);
    if ("not" in x) return !holds(x.not);
    if ("all" in x) return (x.all as Condition[]).every(holds);
    if ("any" in x) return (x.any as Condition[]).some(holds);
    throw new Error(`the player has no condition ${JSON.stringify(c)}`);
  };

  // ------------------------------------------------------------- actions (actions.ts runAction)
  const run = async (ref: ActionRef | undefined): Promise<void> => {
    const a = (typeof ref === "string" ? screen.actions?.[ref] : ref) as (ActionSpec & Dict) | undefined;
    if (typeof ref === "string" && !a) throw new Error(`the page has no action called ${ref}`);
    if (!a) return;
    switch (a.kind as string) {
      case "sequence": for (const x of a.actions as ActionRef[]) await run(x); return;
      case "parallel": await Promise.all((a.actions as ActionRef[]).map(run)); return;
      case "condition": return run(holds(a.if as Condition) ? a.then as ActionRef : a.else as ActionRef | undefined);
      case "setState": set(a.path as string, fill(copy(a.value))); return;
      case "clearState": set(a.path as string, undefined); return;
      case "delay": return new Promise<void>((go) => { timers.push({ at: now + (a.ms as number), go }); });
      case "toast": { const t = words(a.message); if (t) toasts.push(t); return; }
      case "callEndpoint": {
        const call: Call = { method: a.method as string, path: words(a.path), ...(a.body !== undefined ? { body: fill(copy(a.body)) } : {}) };
        calls.push(call);
        try {
          const said = await (o.answer ?? (() => ({ ok: true })))(call);
          if (a.assignTo) set(a.assignTo as string, copy(said));
        } catch (err) {
          if (!(err instanceof Refused) && !(err instanceof NoAnswer)) throw err;
          set("lastError", err instanceof Refused ? { code: err.code, message: err.message } : null);
          return run(a.onError as ActionRef | undefined);
        }
        return run(a.onSuccess as ActionRef | undefined);
      }
      default:
        if (!LEAVES.has(a.kind)) throw new Error(`the player has no action ${a.kind}`);
        went.push(a);
        // The page is gone, and says so to itself; what it still had to do goes on.
        if (a.kind === "navigateBack" && !o.alone) for (const x of having("onDisappear")) await run(x);
    }
  };
  /** What the page does as it comes and as it goes. */
  const having = (when: "onAppear" | "onDisappear", n: Node | undefined = screen.root): ActionRef[] => {
    const on = (n?.on as Record<string, ActionRef> | undefined)?.[when];
    return n ? [...(on ? [on] : []), ...(n.children ?? []).flatMap((c) => having(when, c))] : [];
  };
  /** Everything that needs no time and no answer has happened. */
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 40; i++) await new Promise((ok) => setImmediate(ok));
    if (faults.length) throw faults.shift();
  };

  // ------------------------------------------------------------- what is on show
  const textOf = (n: Node): string => {
    const at = (n.bind as Dict | undefined)?.content;
    const t = String((typeof at === "string" ? get(at) : undefined) ?? n.props?.content ?? "");
    return t.startsWith("\\@") ? t.slice(1) : t;
  };
  const wordsIn = (n: Node): string[] => {
    if (!holds(n.visibleIf as Condition | undefined)) return [];
    const own = n.type === "Text" ? textOf(n) : "";
    return [...(own ? [own] : []), ...(n.children ?? []).flatMap(wordsIn)];
  };
  /** Every press on show, with the nodes it is inside. */
  const presses = (n: Node, over: Node[] = []): Array<{ n: Node; over: Node[] }> =>
    (holds(n.visibleIf as Condition | undefined) ? [...(n.on?.onPress ? [{ n, over }] : []), ...(n.children ?? []).flatMap((c) => presses(c, [...over, n]))] : []);
  const labelOf = (n: Node): string => String(n.props?.accessibilityLabel ?? "");

  const find = (what: string, near?: string): Node => {
    const all = presses(screen.root!).filter(({ n }) => labelOf(n) === what || wordsIn(n).includes(what));
    // Its own words before a press that only holds them.
    const own = all.filter(({ n }) => labelOf(n) === what || wordsIn(n).join(" ") === what);
    const list = own.length ? own : all;
    if (near === undefined) { if (list.length !== 1) throw new Error(`${list.length} presses say "${what}"`); return list[0]!.n; }
    const depth = (over: Node[]): number => over.reduce((d, n, i) => (wordsIn(n).includes(near) ? i : d), -1);
    const [best] = list.map((x) => ({ n: x.n, d: depth(x.over) })).filter((x) => x.d >= 0).sort((a, b) => b.d - a.d);
    if (!best) throw new Error(`nothing says "${what}" beside "${near}"`);
    return best.n;
  };

  for (const x of having("onAppear")) void run(x);
  return {
    calls, toasts, went,
    get state() { return state; },
    says: (): string[] => wordsIn(screen.root!),
    /** Is there such a press on show? */
    has: (what: string): boolean => presses(screen.root!).some(({ n }) => labelOf(n) === what || wordsIn(n).join(" ") === what),
    /** Tap what says this. `near`: the one closest to these words, where there are several. The tap has begun when it comes back, not ended: a held answer is still out. */
    async tap(what: string, near?: string): Promise<void> {
      void run(find(what, near).on!.onPress as ActionRef).catch((err: unknown) => { faults.push(err); });
      await settle();
    },
    /** Time passes, and what waited for it goes on. `wait(0)`: an answer given just now has been taken in. */
    async wait(ms: number): Promise<void> {
      const until = now + ms;
      await settle();
      for (;;) {
        const [next] = timers.filter((t) => t.at <= until).sort((a, b) => a.at - b.at);
        if (!next) break;
        timers = timers.filter((t) => t !== next);
        now = next.at;
        next.go();
        await settle();
      }
      now = until;
    },
    /** The page is drawn again under them, as a live change does it (app src/sdui/live/liveCore.ts mergeLiveState): what they changed on it stays, the rest is new. */
    async redraw(next: Played): Promise<void> {
      const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
      const merge = (base: string, was: Dict, mine: Dict, fresh: Dict): void => {
        for (const [k, v] of Object.entries(copy(fresh))) {
          const path = base ? `${base}.${k}` : k;
          if (isDict(v) && isDict(mine[k]) && (was[k] === undefined || isDict(was[k]))) merge(path, (was[k] as Dict | undefined) ?? {}, mine[k] as Dict, v);
          else if (same(mine[k], was[k]) && !same(mine[k], v)) set(path, v);
        }
      };
      merge("", screen.state ?? {}, copy(state), next.state ?? {});
      screen = next;
      await settle();
    },
  };
}
