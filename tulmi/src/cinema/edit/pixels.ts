/**
 * THE PICTURE TOOLS: what is done to a picture's own pixels, and to every frame of a video, with the same words and the same strength on
 * both (ffmpeg, no model, free, exact). A see-through picture stays see-through.
 *
 *   openPicture     anything a person gives, as a PNG we work on, the right way up, no bigger than MAX_EDGE
 *   pixelEdit       one edit (OPS how "tool" on a picture or a video)
 *   forEye          a small JPEG for the reader of the person's words
 *   padTo           the picture inside a wider or taller shape, its own edges stretched and blurred into the new room
 *   layBack         a picture a model gave back, put into the original ONLY where it was allowed to change it: every pixel outside the
 *                   area is the original's own, whatever the model did there
 *   cutBy           the original's own pixels, with the see-through part a model drew
 *   maskOf          a part of the picture (a box, or what a finger drew round), as a grey picture: white where it is
 *   onlyThere       one picture or video laid over another, only inside a part, softly at its edge
 *   whatChanged     what one edit did to a picture, laid over another version of that picture
 */
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { CutError, inFolder, run } from "../ffmpeg.js";
import { pictureOf } from "../dub/sound.js";
import { extOf } from "../media.js";
import { assClock, assText, isCjk, wrap } from "../subs/cues.js";
import { even, ff, make, t3, x264 } from "./ff.js";
import { partOf, type Box, type EditOp, type Place, type Point } from "./ops.js";
import type { Work } from "./types.js";

export const MAX_EDGE = 6000;
const n2 = (n: number): string => String(Math.round(n * 1000) / 1000);

export const ratioOf = (shape: string): number => { const [a, b] = shape.split(":").map(Number); return a && b ? a / b : 1; };

/** The person's picture as the PNG the desk works on: SVG drawn, a phone photo turned the right way up, a huge one brought down. */
export async function openPicture(bytes: Buffer, type: string): Promise<Work> {
  return make([{ bytes, type }], "image/png", ([p]) => ["-i", p!, "-frames:v", "1", "-vf", `scale='min(${MAX_EDGE},iw)':'min(${MAX_EDGE},ih)':force_original_aspect_ratio=decrease:flags=lanczos`], "That picture could not be opened.");
}

export async function seeThrough(png: Buffer): Promise<boolean> {
  return inFolder(async (dir) => {
    const p = join(dir, "in.png");
    await writeFile(p, png);
    return /rgba|ya|pal8|argb|bgra/.test((await pictureOf(p)).pixFmt);
  });
}

export async function forEye(png: Buffer, edge = 1024): Promise<Buffer> {
  return jpeg(png, `scale='min(${edge},iw)':'min(${edge},ih)':force_original_aspect_ratio=decrease`, 4);
}

async function jpeg(png: Buffer, vf: string, q = 2): Promise<Buffer> {
  return inFolder(async (dir) => {
    const a = join(dir, "in.png"), b = join(dir, "out.jpg");
    await writeFile(a, png);
    // A see-through picture is shown on grey, as JPEG has nothing behind it.
    await ff(["-i", a, "-filter_complex", `[0:v]format=rgba,split[s][k];[k]drawbox=c=0x808080@1:t=fill:replace=1[g];[g][s]overlay=format=auto,${vf},format=yuvj420p[o]`, "-map", "[o]", "-frames:v", "1", "-q:v", String(q), "-y", b], "That picture could not be read.");
    return readFile(b);
  });
}

/** The picture as it is sent to an image model: JPEG at high quality, at most 2048 on its longer edge (PNG when it is see-through). */
export async function forModel(png: Buffer): Promise<{ bytes: Buffer; type: string }> {
  return { bytes: await jpeg(png, "scale='min(2048,iw)':'min(2048,ih)':force_original_aspect_ratio=decrease:flags=lanczos"), type: "image/jpeg" };
}

// ----------------------------------------------------------------------------------------------------------------------- the filters

const LOOK: Record<string, (edge: number) => string> = {
  "black-white": () => "hue=s=0",
  vintage: () => "curves=preset=vintage,eq=saturation=0.85",
  warm: () => "colorbalance=rm=0.10:gm=0.02:bm=-0.10:rh=0.05:bh=-0.05",
  cool: () => "colorbalance=rm=-0.08:bm=0.10:rh=-0.04:bh=0.05",
  cinematic: () => "eq=contrast=1.08:saturation=0.95,colorbalance=rs=-0.07:bs=0.08:rh=0.07:bh=-0.06",
  vivid: () => "eq=contrast=1.06:saturation=1.35",
  fade: () => "curves=all='0/0.09 0.5/0.52 1/0.94',eq=saturation=0.85",
  noir: () => `hue=s=0,${bend(0.6)},vignette=PI/5`,
  dreamy: (e) => `split[lk1][lk2];[lk2]gblur=sigma=${n2(e / 45)}[lk3];[lk1][lk3]blend=all_mode=screen:all_opacity=0.4`,
  grain: () => "noise=alls=16:allf=t+u",
};

/** More or less contrast with black and white left where they are, so a dark picture keeps what is in its shadows. */
function bend(k: number): string { return `curves=all='0/0 0.25/${n2(0.25 - k * 0.11)} 0.75/${n2(0.75 + k * 0.11)} 1/1'`; }

function adjust(op: EditOp, edge: number): string {
  const f: string[] = [];
  if (op.brightness) f.push(`curves=all='${op.brightness > 0 ? `0/0 0.5/${n2(0.5 + op.brightness * 0.35)} 1/1` : `0/0 1/${n2(1 + op.brightness * 0.75)}`}'`);
  if (op.contrast) f.push(bend(op.contrast));
  if (op.saturation) f.push(`eq=saturation=${n2(1 + op.saturation)}`);
  if (op.warmth) { const w = op.warmth; f.push(`colorbalance=rm=${n2(w * 0.22)}:gm=${n2(w * 0.03)}:bm=${n2(-w * 0.22)}:rh=${n2(w * 0.1)}:bh=${n2(-w * 0.1)}`); }
  if (op.sharpness) f.push(op.sharpness > 0 ? `unsharp=5:5:${n2(op.sharpness * 1.4)}:5:5:0` : `gblur=sigma=${n2(-op.sharpness * edge / 400)}`);
  if (op.blur) f.push(`gblur=sigma=${n2(op.blur * edge / 40)}`);
  return f.join(",");
}

/** The biggest rectangle of a shape inside a picture, on the side asked for. */
export function cropBox(w: number, h: number, shape: string, at: Place | undefined): { x: number; y: number; w: number; h: number } {
  const r = ratioOf(shape);
  const cw = Math.min(w, Math.round(h * r)), ch = Math.min(h, Math.round(w / r));
  const x = at?.includes("left") ? 0 : at?.includes("right") ? w - cw : Math.floor((w - cw) / 2);
  const y = at?.startsWith("top") ? 0 : at?.startsWith("bottom") ? h - ch : Math.floor((h - ch) / 2);
  return { x, y, w: cw, h: ch };
}

function turn(deg: number, w: number, h: number): string {
  const f: string[] = [];
  const quarter = Math.round(deg / 90);
  const q = ((quarter % 4) + 4) % 4;
  if (q === 1) f.push("transpose=clock");
  if (q === 2) f.push("hflip,vflip");
  if (q === 3) f.push("transpose=cclock");
  const rest = deg - quarter * 90;
  if (Math.abs(rest) >= 0.05) {
    // Straightened: turned, then cropped to the biggest rectangle of the same shape that has no empty corner in it.
    const [W, H] = q % 2 ? [h, w] : [w, h];
    const a = Math.abs((rest * Math.PI) / 180);
    const k = 1 / (Math.cos(a) + Math.max(W / H, H / W) * Math.sin(a));
    f.push(`rotate=${n2((rest * Math.PI) / 180)}:bilinear=1`, `crop=${even(W * k - 2)}:${even(H * k - 2)}`);
  }
  return f.join(",");
}

const ALIGN: Record<Place, number> = { "bottom-left": 1, bottom: 2, "bottom-right": 3, left: 4, middle: 5, right: 6, "top-left": 7, top: 8, "top-right": 9 };

/** Words drawn on the picture, in any script the machine has a font for (libass shapes them), readable on any background. */
export function wordsAss(op: EditOp, w: number, h: number): string {
  const text = op.text ?? "";
  const size = Math.max(10, Math.round(Math.min(w, h) * (op.amount ?? 0.07)));
  const margin = Math.round(Math.min(w, h) * 0.05);
  const line = Math.max(4, Math.floor((w - margin * 2) / (size * (isCjk(text) ? 1 : 0.55))));
  const c = op.color ?? "#ffffff";
  const [r, g, b] = [1, 3, 5].map((i) => c.slice(i, i + 2));
  const light = 0.299 * parseInt(r!, 16) + 0.587 * parseInt(g!, 16) + 0.114 * parseInt(b!, 16) > 110;
  const body = text.split("\n").map((l) => wrap(l, line, 6)).join("\n");
  return ["[Script Info]", "ScriptType: v4.00+", `PlayResX: ${w}`, `PlayResY: ${h}`, "WrapStyle: 0", "ScaledBorderAndShadow: yes", "YCbCr Matrix: None", "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    `Style: T,Noto Sans,${size},&H00${b}${g}${r},&H00FFFFFF,${light ? "&H00101010" : "&H00F4F4F4"},&H80000000,1,0,0,0,100,100,0,0,1,${n2(Math.max(1, size * 0.05))},0,${ALIGN[op.at ?? "bottom"]},${margin},${margin},${margin},1`,
    "", "[Events]", "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
    `Dialogue: 0,${assClock(op.from ?? 0)},${assClock(op.to ?? 35_000)},T,,0,0,0,,${op.spot ? `{\\an5\\pos(${Math.round(op.spot.x * w)},${Math.round(op.spot.y * h)})}` : ""}${assText(body)}`, ""].join("\n");
}

function spot(at: Place | undefined, w: number, h: number, by?: EditOp["spot"]): string {
  // Put there by hand: its middle on that point, and never off the picture.
  if (by) return `'max(0,min(W-w,${Math.round(by.x * w)}-w/2))':'max(0,min(H-h,${Math.round(by.y * h)}-h/2))'`;
  const m = Math.round(Math.min(w, h) * 0.04);
  const p = at ?? "bottom-right";
  const x = p.includes("left") ? `${m}` : p.includes("right") ? `W-w-${m}` : "(W-w)/2";
  const y = p.startsWith("top") ? `${m}` : p.startsWith("bottom") ? `H-h-${m}` : "(H-h)/2";
  return `${x}:${y}`;
}

const COLOURS = new Set(["adjust", "look"]);

// ------------------------------------------------------------------------------------------------------------------ a part of it

export interface Part { area: Box; shape?: readonly Point[] }
const MASK_EDGE = 720;

/** The part as a grey picture of the same shape as the original, drawn here so nothing but ffmpeg's own reader is needed for it. */
export function maskOf(p: Part, w: number, h: number): Buffer {
  const k = Math.min(1, MASK_EDGE / Math.max(w, h));
  const W = Math.max(2, Math.round(w * k)), H = Math.max(2, Math.round(h * k));
  const a = p.area;
  const at = (p.shape ?? [[a.x, a.y], [a.x + a.w, a.y], [a.x + a.w, a.y + a.h], [a.x, a.y + a.h]]).map(([x, y]) => [x * W, y * H] as const);
  const px = Buffer.alloc(W * H);
  for (let y = 0; y < H; y++) {
    const cross: number[] = [];
    at.forEach(([x0, y0], i) => {
      const [x1, y1] = at[(i + 1) % at.length]!;
      if ((y0 <= y + 0.5) !== (y1 <= y + 0.5)) cross.push(x0 + ((y + 0.5 - y0) / (y1 - y0)) * (x1 - x0));
    });
    cross.sort((m, n) => m - n);
    for (let i = 0; i + 1 < cross.length; i += 2) px.fill(255, y * W + Math.max(0, Math.round(cross[i]!)), y * W + Math.min(W, Math.round(cross[i + 1]!)));
  }
  return Buffer.concat([Buffer.from(`P5\n${W} ${H}\n255\n`), px]);
}
const MASK_FILE = "part.pgm";
/** The filter that makes input `from` the size of the original and soft at its edge: a finger is not a pair of scissors. */
const soften = (from: string, w: number, h: number): string => `[${from}]scale=${w}:${h}:flags=bilinear,format=gray,gblur=sigma=${n2(Math.max(1.5, Math.min(w, h) * 0.008))}[mk]`;
/** `top` shown over `under` only where the mask is white, see-through where `top` itself is. */
const through = (top: string, under: string, out: string, when = ""): string =>
  `[${top}]format=rgba,split[tc][ta];[ta]alphaextract[tx];[tx][mk]blend=all_mode=multiply[tm];[tc][tm]alphamerge[tp];[${under}][tp]overlay=format=auto${when}[${out}]`;

/** `made` over `w`, only inside the part; both the same size, and for a video the same length. */
export async function onlyThere(w: Work, made: Work, p: Part): Promise<Work> {
  const video = w.type.startsWith("video/");
  const solid = !video && !(await seeThrough(w.bytes));
  return make([w, made], video ? "video/mp4" : "image/png", async ([a, b], dir) => {
    const mask = join(dir, MASK_FILE);
    await writeFile(mask, maskOf(p, w.width, w.height));
    return ["-i", a!, "-i", b!, "-i", mask, "-filter_complex", `${soften("2:v", w.width, w.height)};[1:v]scale=${w.width}:${w.height}[nw];${through("nw", "0:v", "v")}`, "-map", "[v]",
      ...(video ? ["-map", "0:a?", ...x264(w.seconds), "-c:a", "copy"] : ["-frames:v", "1", ...(solid ? ["-pix_fmt", "rgb24"] : [])])];
  }, "The changed part could not be put back.");
}

/**
 * What one edit did (`made` from `was`), laid over `under`, another version of the same picture: only where the two differ, so an
 * earlier edit can be switched off and a later one a model made stays as it was made, never asked for again.
 */
export async function whatChanged(was: Work, made: Work, under: Work): Promise<Work> {
  const [clear, before, W, H] = [await seeThrough(made.bytes), await seeThrough(was.bytes), under.width, under.height];
  if (clear && !before) {
    // A cut-out: what it took away is taken away here too.
    return make([under, made], "image/png", ([a, b]) => ["-i", a!, "-i", b!, "-filter_complex", `[1:v]format=rgba,alphaextract[m];[0:v]format=rgb24[c];[c][m]alphamerge[v]`, "-map", "[v]", "-frames:v", "1"], "The edits could not be put together.");
  }
  const s = n2(Math.max(1, Math.min(W, H) * 0.004));
  return make([under, was, made], "image/png", async ([a, b, c]) => ["-i", a!, "-i", b!, "-i", c!, "-filter_complex",
    // Different by more than a model's own unevenness, grown a little so the edge of the change comes with it.
    `[1:v]format=gbrp[w];[2:v]split[m2][m1];[m2]format=gbrp[m0];[w][m0]blend=all_mode=difference,format=gbrp,geq=r='255*gt(max(r(X,Y),max(g(X,Y),b(X,Y))),14)':g='255*gt(max(r(X,Y),max(g(X,Y),b(X,Y))),14)':b='255*gt(max(r(X,Y),max(g(X,Y),b(X,Y))),14)',format=gray,median=radius=1,dilation,dilation,gblur=sigma=${s}[mk];${through("m1", "0:v", "v")}`,
    "-map", "[v]", "-frames:v", "1", ...(await seeThrough(under.bytes) ? [] : ["-pix_fmt", "rgb24"])], "The edits could not be put together.");
}

/** One edit of the pixels, on a picture or on every frame of a video. `file` is the picture that is placed. */
export async function pixelEdit(op: EditOp, w: Work, file?: { bytes: Buffer; type: string } | null): Promise<Work> {
  const video = w.type.startsWith("video/");
  const alpha = !video && await seeThrough(w.bytes);
  const edge = Math.min(w.width, w.height);
  const size = video ? even : Math.round;
  const inputs: { bytes: Buffer; type: string }[] = [w];
  if (op.do === "place") {
    if (!file) throw new CutError("Attach the picture to place first.");
    inputs.push(file);
  }
  const part = video && (COLOURS.has(op.do) || op.do === "flip") && partOf(op, w.seconds);
  return make(inputs, video ? "video/mp4" : "image/png", async (paths, dir) => {
    let graph: string;
    if (COLOURS.has(op.do)) {
      const f = op.do === "adjust" ? adjust(op, edge) : LOOK[op.pick!]!(edge);
      graph = alpha ? `[0:v]format=rgba,split[c0][a0];[a0]alphaextract[am];[c0]${f}[c1];[c1][am]alphamerge[v]` : `[0:v]${f}[v]`;
    } else if (op.do === "crop") {
      const b = op.area ? { x: op.area.x * w.width, y: op.area.y * w.height, w: op.area.w * w.width, h: op.area.h * w.height } : cropBox(w.width, w.height, op.pick!, op.at);
      const cw = Math.min(size(b.w), w.width), ch = Math.min(size(b.h), w.height);
      graph = `[0:v]crop=${cw}:${ch}:${Math.min(Math.round(b.x), w.width - cw)}:${Math.min(Math.round(b.y), w.height - ch)}[v]`;
    } else if (op.do === "rotate") {
      graph = `[0:v]${turn(op.amount!, w.width, w.height)}[v]`;
    } else if (op.do === "flip") {
      graph = `[0:v]${op.pick === "over" ? "vflip" : "hflip"}[v]`;
    } else if (op.do === "enlarge") {
      const k = Math.min(op.amount ?? 2, MAX_EDGE * 1.4 / Math.max(w.width, w.height));
      if (k < 1.1) throw new CutError("It is already as big as I can make it.");
      graph = `[0:v]scale=${size(w.width * k)}:${size(w.height * k)}:flags=lanczos,unsharp=5:5:0.5:5:5:0[v]`;
    } else if (op.do === "text") {
      const ass = join(dir, "words.ass");
      await writeFile(ass, wordsAss(op, w.width, w.height));
      graph = `[0:v]${alpha ? "format=rgba," : ""}ass=${ass}${alpha ? ":alpha=1" : ""}[v]`;
    } else {
      const when = op.from !== undefined || op.to !== undefined ? `:enable='between(t,${t3(op.from ?? 0)},${t3(op.to ?? 1e6)})'` : "";
      graph = `[1:v]format=rgba,scale=${Math.max(2, Math.round(w.width * (op.amount ?? 0.25)))}:-1:flags=lanczos[ov];[0:v]${alpha ? "format=rgba" : "null"}[bg];[bg][ov]overlay=${spot(op.at, w.width, w.height, op.spot)}:format=auto${when}[v]`;
    }
    if (op.area && COLOURS.has(op.do)) {
      // Only a part of what is seen, for as long as it is asked for.
      const mask = join(dir, MASK_FILE);
      await writeFile(mask, maskOf({ area: op.area, ...(op.shape ? { shape: op.shape } : {}) }, w.width, w.height));
      const when = part ? `:enable='between(t,${t3(part.from)},${t3(part.to - 0.001)})'` : "";
      graph = `${soften("1:v", w.width, w.height)};[0:v]split[was][in];[in]${graph.slice("[0:v]".length, -"[v]".length)}[new];${through("new", "was", "v", when)}`;
      paths[1] = mask;
    } else if (part) graph = `[0:v]split[was][in];[in]${graph.slice("[0:v]".length, -"[v]".length)}[new];[was][new]overlay=enable='between(t,${t3(part.from)},${t3(part.to - 0.001)})'[v]`;
    return ["-i", paths[0]!, ...(paths[1] ? ["-i", paths[1]] : []), "-filter_complex", graph, "-map", "[v]",
      // Laid over with a mask, a solid picture would come out as one that can be seen through.
      ...(video ? ["-map", "0:a?", ...x264(w.seconds), "-c:a", "copy"] : ["-frames:v", "1", ...(alpha ? [] : ["-pix_fmt", "rgb24"])])];
  }, "That edit could not be made.");
}

export const isPixelEdit = (op: EditOp): boolean => ["adjust", "look", "crop", "rotate", "flip", "text", "place", "enlarge"].includes(op.do);

// ----------------------------------------------------------------------------------------------------------------- around a model

export interface Pad { width: number; height: number; x: number; y: number }

/** The canvas of a shape that holds the whole picture, and where the picture sits in it. */
export function canvas(w: number, h: number, shape: string): Pad {
  const r = ratioOf(shape);
  const width = Math.max(w, Math.round(h * r)), height = Math.max(h, Math.round(w / r));
  return { width, height, x: Math.floor((width - w) / 2), y: Math.floor((height - h) / 2) };
}

/** The picture on its canvas, the new room filled with the picture itself, stretched and heavily blurred: what a model continues from. */
export async function padTo(png: Buffer, w: number, h: number, p: Pad): Promise<Buffer> {
  if (p.width === w && p.height === h) return png;
  const s = n2(Math.max(p.width, p.height) / 30);
  const out = await make([{ bytes: png, type: "image/png" }], "image/png", ([a]) => ["-i", a!, "-filter_complex",
    `[0:v]format=rgba,split[a][b];[b]scale=${p.width}:${p.height},gblur=sigma=${s}[bg];[bg][a]overlay=${p.x}:${p.y}:format=auto,format=rgb24[v]`, "-map", "[v]", "-frames:v", "1"], "That picture could not be made ready.");
  return out.bytes;
}

/**
 * What a model gave back, put into the original. The model saw the picture on canvas `pad`; its answer is brought back to that size and
 * the canvas taken off (`keepCanvas` leaves it: an extended picture). Then:
 *   `area`        only inside it, softly at its edge, is the model's; outside it every pixel is the original's
 *   `keepCanvas`  only outside the original is the model's: the original is laid back whole, its edge softened into the new scene
 *   neither       the model's picture, at the original's size
 */
export async function layBack(original: Work, made: { bytes: Buffer; type: string }, pad: Pad, o: { area?: Box; shape?: readonly Point[]; keepCanvas?: boolean } = {}): Promise<Work> {
  if (o.area && o.shape) return onlyThere(original, await layBack(original, made, pad), { area: o.area, shape: o.shape });
  const { width: W, height: H } = original;
  const soft = Math.max(4, Math.round(Math.min(W, H) * 0.02));
  return make([original, made], "image/png", ([a, b]) => {
    const fit = `[1:v]scale=${pad.width}:${pad.height}:flags=lanczos,format=rgb24`;
    let g: string;
    if (o.keepCanvas) {
      // Softened only on the sides that have new room beside them.
      const l = pad.x > 0 ? `min(1,X/${soft})` : "1", r = pad.x + W < pad.width ? `min(1,(W-1-X)/${soft})` : "1";
      const t = pad.y > 0 ? `min(1,Y/${soft})` : "1", d = pad.y + H < pad.height ? `min(1,(H-1-Y)/${soft})` : "1";
      g = `${fit}[bg];[0:v]format=rgba,geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='alpha(X,Y)*min(min(${l},${r}),min(${t},${d}))'[fg];[bg][fg]overlay=${pad.x}:${pad.y}:format=auto,format=rgb24[v]`;
    } else {
      const back = `${fit},crop=${W}:${H}:${pad.x}:${pad.y}`;
      if (!o.area) g = `${back}[v]`;
      else {
        const x0 = Math.round(o.area.x * W), y0 = Math.round(o.area.y * H), x1 = Math.round((o.area.x + o.area.w) * W) - 1, y1 = Math.round((o.area.y + o.area.h) * H) - 1;
        // A side on the picture's own edge needs no softening.
        const side = (on: boolean, e: string): string => (on ? `min(1,max(0,${e})/${soft})` : "1");
        const m = `255*between(X,${x0},${x1})*between(Y,${y0},${y1})*min(min(${side(x0 > 0, `X-${x0}`)},${side(x1 < W - 1, `${x1}-X`)}),min(${side(y0 > 0, `Y-${y0}`)},${side(y1 < H - 1, `${y1}-Y`)}))`;
        g = `${back},format=rgba,geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='${m}'[fg];[0:v]format=rgba[bg];[bg][fg]overlay=0:0:format=auto[v]`;
      }
    }
    return ["-i", a!, "-i", b!, "-filter_complex", g, "-map", "[v]", "-frames:v", "1"];
  }, "The edited picture could not be put together.");
}

/** The picture with the area marked, so a model knows which part is meant. */
export async function marked(png: Buffer, w: number, h: number, a: Box, p: Pad): Promise<Buffer> {
  const line = Math.max(3, Math.round(Math.min(w, h) / 120));
  const out = await make([{ bytes: await padTo(png, w, h, p), type: "image/png" }], "image/png", ([f]) => ["-i", f!, "-vf",
    `drawbox=x=${Math.round(p.x + a.x * w)}:y=${Math.round(p.y + a.y * h)}:w=${Math.round(a.w * w)}:h=${Math.round(a.h * h)}:color=0xff00ff:t=${line}`, "-frames:v", "1"], "That picture could not be made ready.");
  return out.bytes;
}

const SMALL = 192;
async function small(bytes: Buffer, type: string): Promise<Buffer> {
  return inFolder(async (dir) => {
    const p = join(dir, `a.${extOf(type)}`);
    await writeFile(p, bytes);
    const r = await run("ffmpeg", ["-nostdin", "-loglevel", "error", "-protocol_whitelist", "file", "-i", p, "-vf", `scale=${SMALL}:${SMALL},format=rgba`, "-frames:v", "1", "-f", "rawvideo", "-"], 60_000);
    if (r.code !== 0 || r.stdout.length !== SMALL * SMALL * 4) throw new CutError("The cut-out could not be read.");
    return r.stdout;
  });
}

/** How a cut-out compares with the picture it was made from: the share that is see-through, and how far its kept pixels moved (0 to 255). */
export async function readCutout(original: Work, cut: { bytes: Buffer; type: string }): Promise<{ clear: number; off: number }> {
  const [a, b] = await Promise.all([small(original.bytes, original.type), small(cut.bytes, cut.type)]);
  let clear = 0, kept = 0, off = 0;
  for (let i = 0; i < a.length; i += 4) {
    const al = b[i + 3]!;
    if (al < 16) clear += 1;
    else if (al > 240) { kept += 1; off += (Math.abs(a[i]! - b[i]!) + Math.abs(a[i + 1]! - b[i + 1]!) + Math.abs(a[i + 2]! - b[i + 2]!)) / 3; }
  }
  return { clear: clear / (SMALL * SMALL), off: kept ? off / kept : 255 };
}

/** The subject on nothing: the original's own pixels under the shape a model cut (or, when the model moved things, the model's own). */
export async function cutBy(original: Work, cut: { bytes: Buffer; type: string }, own: boolean): Promise<Work> {
  const size = `scale=${original.width}:${original.height}:flags=lanczos`;
  return make([original, cut], "image/png", ([a, b]) => ["-i", a!, "-i", b!, "-filter_complex",
    own ? `[1:v]format=rgba,alphaextract,${size}[m];[0:v]format=rgb24[c];[c][m]alphamerge[v]` : `[1:v]format=rgba,${size}[v]`, "-map", "[v]", "-frames:v", "1"], "The cut-out could not be made.");
}

