/**
 * THE KIT'S RULES, AS A CHECK: what keeps a Bots app screen drawing the same on the phone and in the window.
 *
 *   expect(lintTree(screen.root!)).toEqual([]);   // in every screen's test
 *
 * It finds: a node type outside the kit's set (the core types both clients draw), text not set in one of the kit's faces (Geist,
 * or Bricolage for a space's messages) or with a weight of its own or no line height, a border width with no colour, an image without a { url } source,
 * and a pressable inside a pressable (the window would run both; a BotStage's own press is on the bot, so its thought may hold buttons).
 *
 * It also holds the line between the two vocabularies. A screen that says no `needs` never reaches the publish gate
 * (sdui2/gate.ts serves it untouched, which is what makes vocabulary 2 cost today's screens nothing), so this is
 * the one check that sees vocabulary-2 syntax in a screen that forgot to declare it: a block's node type, an
 * expression in props, style, args or bind, an `{ expr }` visibleIf, gestures, scrollInto, node rules, and the new
 * motion. `opts.needs` is the screen's own list, so a screen that declares a block may use it freely.
 */
import { BLOCK_NODES, type Node } from "../../../shared/types/sdui.js";
import { BRICOLAGE, FACE } from "../../src/experience/bots/kit.js";

/** Every node of a tree, depth first. */
export function walk(n: Node, out: Node[] = []): Node[] {
  out.push(n);
  for (const c of n.children ?? []) walk(c, out);
  return out;
}

/** The node types the kit uses: core types both clients draw (desktop src/app/sdui/core.js COMPONENTS, the phone's REGISTRY), and the
 *  living tiles' two (BotTiles, BotCard), which the kit sends only to a build that declares BotsMotion, and BotBuddy and Home's live header (WriteOn, LiveMark, HeadBar) with it,
 *  and Home's welcome (Rise: Home coming in; BlipWalkOut: Blip walking off, or MorphOut sliding him off where a build lacks it), with it too,
 *  and the new Spaces' and Home's Ask blocks (BotStage, BotCrowd, Vanish, MentionField, LiveWords: sdui 3i), sent only to a build that
 *  declares them (kit canSpaces2, canHomeThought, canVoice), and a person's own tiny bot (PersonBot: sdui 3j, kit canPersonBot),
 *  and the peeker who rises from behind an edge of the screen (BotPeek, kit canPeek), and the bot's face you can turn (TurnFace:
 *  modeHead.ts turnable, sent only to a build that declares it, with the Image as its fallback), and the sheet the finger moves
 *  (DragSheet: kit canDragSheet). */
const KIT_TYPES: ReadonlySet<string> = new Set([
  "Stack", "Text", "SVG", "Image", "Grid", "Screen", "SafeArea", "TextField", "Scroll", "BotTiles", "BotCard", "BotBuddy", "WriteOn", "LiveMark",
  "HeadBar", "LiveView", "Rise", "MorphOut", "BlipWalkOut", "BotStage", "BotCrowd", "Vanish", "MentionField", "LiveWords", "PersonBot",
  "BotPeek", "SiteView", "TurnFace", "TurnHead", "DragSheet",
]);

/**
 * The vocabulary-2 nodes, and the block each one needs (shared/types/sdui.ts BLOCK_NODES, which mirrors the phone's
 * v3Spec). They are NOT in KIT_TYPES: one is drawn only by a screen that states it needs that block, and only for a
 * client that declared it (pure/SPEC.md 2.0 principle 2). A screen that sends one without saying so is refused here,
 * because the clients that have no blocks — every one of them today — would draw nothing in its place.
 */
const BLOCK_OF_TYPE: Readonly<Record<string, string>> = Object.freeze(
  Object.fromEntries(Object.entries(BLOCK_NODES).flatMap(([block, types]) => types.map((t) => [t, block]))),
);

/** A BotStage's press is on the bot (his hit area), and a BotPeek's on his veil, never on the panel either one holds:
 *  a button in the box is not inside a pressable. */
const PRESS_ON_ITSELF: ReadonlySet<string> = new Set(["BotStage", "BotPeek"]);

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** A `{ "$": … }` or a `{ "$t": … }`, anywhere inside a value. The kernel's two evaluable shapes, and no others. */
function holdsExpr(v: unknown, depth = 0): boolean {
  if (depth > 24 || !v || typeof v !== "object") return false;
  if (Array.isArray(v)) return v.some((x) => holdsExpr(x, depth + 1));
  const o = v as Record<string, unknown>;
  if (typeof o.$ === "string" || typeof o.$t === "string") return true;
  return Object.values(o).some((x) => holdsExpr(x, depth + 1));
}

/**
 * Vocabulary 2's `motion`, not vocabulary 1's. The two share the key: `MotionSpec` is a preset and some
 * milliseconds (`appear: "fade"`), while `NodeMotion` is the animation spec's value model — `enter`, `drive`,
 * `layout`, `shared`, and a `loop` / `exit` that is a map of style keys rather than a boolean or a preset name.
 */
function isV2Motion(m: unknown): boolean {
  if (!isObj(m)) return false;
  if (m.enter !== undefined || m.drive !== undefined || m.layout !== undefined || m.shared !== undefined) return true;
  return isObj(m.loop) || isObj(m.exit);
}

/**
 * WHAT THE PHONE WILL NOT PLAY of a vocabulary-2 motion: the app's own reading of one (app src/sdui/motion/motionCore.ts
 * compileMotion), which never throws: a track it cannot read is dropped and named, and a node left with nothing it can read is
 * not wrapped at all, so it draws as if it had no motion. That is quiet on a phone and loud nowhere, so it is said here. The head's
 * turn once sent every drive keyed from the drag's -150, which the phone refuses (a key is at 0 or after): every layer of the head
 * then drew at once and nothing followed the finger.
 */
const MOTION_KEYS = new Set(["opacity", "translateX", "translateY", "scale", "scaleX", "scaleY", "rotate", "skewX", "skewY"]);
const MOTION_EASES = new Set(["lin", "in", "out", "inout", "step"]);
export function motionFaults(m: unknown): string[] {
  const out: string[] = [];
  if (!isObj(m)) return out;
  let tracks = 0, springs = 0;
  for (const section of ["enter", "exit", "loop", "drive"] as const) {
    const sec = m[section];
    if (sec === undefined || sec === null) continue;
    if (!isObj(sec)) { out.push(`${section}: a map of style keys`); continue; }
    const driven = section === "drive";
    for (const [key, raw] of Object.entries(sec)) {
      if (!MOTION_KEYS.has(key)) continue;
      const where = `${section}.${key}`;
      if (++tracks > 16) { out.push(`${section}: at most 16 animated keys in one node`); break; }
      if (typeof raw === "number" && Number.isFinite(raw)) continue;
      if (!isObj(raw)) { out.push(`${where}: a number, keyframes or a spring`); continue; }
      if (raw.spring !== undefined) {
        if (driven) out.push(`${where}: a driven value cannot be a spring`);
        else if (section === "exit") out.push(`${where}: a spring has no end to leave on`);
        else if (++springs > 4) out.push(`${where}: at most 4 springs in one node`);
        continue;
      }
      const k = raw.k;
      if (!Array.isArray(k) || k.length < 1 || k.length > 64) { out.push(`${where}.k: 1 to 64 keys`); continue; }
      let last = -Infinity;
      for (let i = 0; i < k.length; i++) {
        const f = k[i];
        if (!Array.isArray(f) || f.length < 2 || f.length > 3 || typeof f[0] !== "number" || typeof f[1] !== "number"
          || !Number.isFinite(f[0]) || !Number.isFinite(f[1])) { out.push(`${where}.k[${i}]: [time, value] or [time, value, ease]`); break; }
        if (f[0] < last) { out.push(`${where}.k[${i}]: keys go forward`); break; }
        if (f[0] < 0 || f[0] > (driven ? 60e6 : 60)) { out.push(`${where}.k[${i}]: at ${f[0]}, and a key is at 0 or after${driven ? "" : ", up to 60 seconds"} (a drive that reads a value below 0 loops round)`); break; }
        const e = f[2];
        if (e !== undefined && !(typeof e === "string" && MOTION_EASES.has(e)) && !(Array.isArray(e) && e.length === 4 && e.every((q) => typeof q === "number"))) {
          out.push(`${where}.k[${i}]: an ease (${[...MOTION_EASES].join(", ")}) or [x1, y1, x2, y2]`);
        }
        last = f[0];
      }
      if (driven && !(typeof raw.by === "string" && /^(ui\.)?[A-Za-z0-9._]{1,64}$/.test(raw.by))) out.push(`${where}.by: the name of a value (ui.scrollY)`);
    }
  }
  return out;
}

export interface LintOpts {
  /** The screen's `needs` (ScreenResponse.needs). A block named here lets its own node types through. */
  needs?: readonly string[];
}

export function lintTree(root: Node, opts: LintOpts = {}): string[] {
  const bad: string[] = [];
  const faces = new Set<string>([...Object.values(FACE), ...Object.values(BRICOLAGE)]);
  const needs = new Set(opts.needs ?? []);
  const visit = (n: Node, pressed: boolean) => {
    const block = BLOCK_OF_TYPE[n.type];
    if (block) { if (!needs.has(block)) bad.push(`type ${n.type} needs the ${block} block in the screen's needs`); }
    else if (!KIT_TYPES.has(n.type)) bad.push(`type ${n.type}`);
    // A CONDITION'S PATH IS BARE, never "$state."-prefixed. Both clients put the prefix on themselves
    // (`resolveValue(`$state.${cond.eq[0]}`)`), so a path that carries one is looked up as `$state.$state.i`,
    // comes back undefined, and the node is hidden — silently, for ever. It blanked the whole of Babbl's set
    // screen, every exercise hidden behind a condition that could never be true, and it had already been hiding
    // that screen's three verdict lines since the day they were written. Nothing about it looks wrong in the
    // code, and nothing says so at runtime, so it is said here.
    for (const [key, v] of Object.entries((n.visibleIf ?? {}) as Record<string, unknown>)) {
      const path = Array.isArray(v) ? v[0] : typeof v === "string" ? v : null;
      if (typeof path === "string" && path.startsWith("$state.")) {
        bad.push(`${n.type} has a ${key} condition on "${path}": a condition's path is bare, the client adds $state. itself`);
      }
    }
    const st = (n.style ?? {}) as Record<string, unknown>;
    if (n.type === "Text") {
      const what = `text "${String(n.props?.content ?? "").slice(0, 30)}"`;
      if (!faces.has(String(st.fontFamily))) bad.push(`${what} has no kit face`);
      if (st.fontWeight !== "normal") bad.push(`${what} sets a weight`);
      if (typeof st.lineHeight !== "number") bad.push(`${what} has no line height`);
    }
    for (const k of Object.keys(st)) {
      const m = /^border(Top|Right|Bottom|Left)?Width$/.exec(k);
      if (m && Number(st[k]) > 0 && !st[`border${m[1] ?? ""}Color`] && !st.borderColor) bad.push(`${n.type} has ${k} without a colour`);
    }
    // An image needs a source neither client has to guess at: a literal `{ url }`, or `bind: { source }` — a path to
    // one in the screen's state, which the renderer writes into the prop before the component ever sees it (the
    // insert card draws the file still on the phone that way, since nothing serves an uploaded one back).
    // A picture the build carries (`{ asset }`, the bot's face in Xobe's header) needs no address either.
    const src = n.props?.source as { url?: string; asset?: string } | undefined;
    if (n.type === "Image" && !src?.url && !src?.asset
      && typeof (n.bind as Record<string, unknown> | undefined)?.source !== "string") bad.push("an image without a { url } source");
    // VOCABULARY-2 SYNTAX, not just vocabulary-2 node types. A screen that says no `needs` skips the publish gate
    // and lint altogether (sdui2/gate.ts isVocab1), which is what keeps today's screens costing nothing — so the
    // only place an expression, a gesture, a node rule or the new motion can be caught before it ships to a client
    // that cannot draw it is here, in the check every screen's test runs. Closing it at runtime instead would end
    // the no-op guarantee.
    const owes = (block: string, what: string) => {
      if (!needs.has(block)) bad.push(`${n.type} ${what} needs the ${block} block in the screen's needs`);
    };
    if (holdsExpr(n.props) || holdsExpr(n.style) || holdsExpr(n.args) || holdsExpr(n.bind)) owes("expr", 'holds { "$" } / { "$t" }');
    if (isObj(n.visibleIf) && typeof (n.visibleIf as { expr?: unknown }).expr === "string") owes("expr", "has an { expr } visibleIf");
    if (Array.isArray(n.gestures) && n.gestures.length) owes("gesture", "has gestures");
    if (typeof n.scrollInto === "string") owes("gesture", "has scrollInto");
    if (Array.isArray(n.rules) && n.rules.length) owes("rules", "has rules");
    if (isV2Motion(n.motion)) {
      owes("motion", "has vocabulary-2 motion");
      for (const f of motionFaults(n.motion)) bad.push(`${n.type} motion ${f}`);
      // The phone turns and scales a moving node about the middle of a wrapper it puts round it, which has no style of its own:
      // round an absolutely placed node that wrapper has no height, so it would turn about the node's top edge.
      const m = n.motion as Record<string, unknown>;
      const turns = ["enter", "loop", "drive", "exit"].some((s) => isObj(m[s]) && ["rotate", "scale", "scaleX", "scaleY", "skewX", "skewY"].some((k) => (m[s] as Record<string, unknown>)[k] !== undefined));
      if (turns && st.position === "absolute") bad.push(`${n.type} turns or scales in its motion but is placed absolutely: it would turn about its top edge, not its middle`);
    }
    const press = !!n.on?.onPress;
    if (press && pressed) bad.push(`a pressable inside a pressable (${n.type})`);
    const inside = pressed || (press && !PRESS_ON_ITSELF.has(n.type));
    for (const c of n.children ?? []) visit(c, inside);
    // A row template and a Use's slots are drawn like any other node, so they are held to the same rules.
    const item = n.props?.item as Node | undefined;
    if (item && typeof item.type === "string") visit(item, inside);
    for (const s of Object.values(n.slots ?? {})) for (const c of Array.isArray(s) ? s : [s]) {
      if (c && typeof c.type === "string") visit(c, inside);
    }
  };
  visit(root, false);
  return bad;
}
