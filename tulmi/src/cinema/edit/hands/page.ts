/**
 * THE EDITOR'S PAGE (docs/edit.md "By hand"): the picture, the video or the song itself, to touch. It runs in the app's LiveView (the
 * phone's WebView, the window's webview), which keeps it while its HTML is the same, so it is the same for everyone and holds nothing:
 * what it shows arrives through `window.tzLive(Told)`, and what is done on it goes up as one small message (Said), which the screen
 * (experience/bots/screens/bots/cinemaEdit.ts) turns into a call as the person. No token, no address of ours to call, no storage.
 *
 *   handsPage(origin)   the page: base.ts (tools, panels, messages), picture.ts (what is seen), time.ts (what runs in time)
 *   LIVE_MAX            what a message may weigh, either way: the apps refuse a bigger one
 */
import { createHash } from "node:crypto";
import type { EditKind } from "../types.js";
import { BASE } from "./base.js";
import { SEEN } from "./picture.js";
import { TIMED } from "./time.js";

export const LIVE_MAX = 8 * 1024;

/** What the page is told, whole, each time something changes. */
export interface Told {
  /** Different each time it is said, so the same news twice is still news (a change that was refused). */
  at: number;
  id: string; kind: EditKind; name: string;
  /** The version on show, its file, and the one it all started from. */
  v: number; url: string; first: string; w: number; h: number; s: number;
  busy: boolean; doing: string; reply: string; error: string;
  /** The versions Undo and Redo go to; 0 when there is none. */
  undo: number; redo: number;
  layers: { n: number; on: boolean; what: string }[];
  /** Two made from one ask, to choose from. */
  takes: number[];
  /** Whether a song's part can be made again here. */
  studio: boolean;
  /** Whether a video plays inside the page (an iPhone build that says so, any other device). */
  inline: boolean;
  /** Room for more beside each other: the window. */
  wide: boolean;
  see: { peaks: string; parts: [name: string, from: number, to: number][]; cuts: number[]; strip: { url: string; n: number; cols: number } | null } | null;
  /** The writing in a picture, once it was read. */
  found: { text: string; area: { x: number; y: number; w: number; h: number } }[] | null;
}
/** What the page says: edits, words for what is marked, another version, the list of edits, what is marked now. */
export type Said =
  | { t: "do"; ops: unknown[]; takes?: 2 }
  /** With the file they added at the app's own box. */
  | { t: "put"; ops: unknown[] }
  | { t: "say"; words: string; pick: unknown; takes?: 2 }
  | { t: "use"; n: number }
  | { t: "layers"; on: number[] }
  | { t: "words" } | { t: "drop" }
  | { t: "pick"; pick: unknown };

const CSS = `
*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
html,body{margin:0;height:100%;overflow:hidden;background:#fff;color:#0a0a0a;font:400 15px/1.35 G,-apple-system,system-ui,sans-serif;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none;overscroll-behavior:none}
[hidden]{display:none!important}
button{font:inherit;color:inherit;border:0;background:none;padding:0;margin:0;cursor:pointer;touch-action:manipulation}button:disabled{opacity:.3;cursor:default}
button:focus-visible,input[type=range]:focus-visible{outline:2px solid #0a0a0a;outline-offset:2px}.type:focus{outline:none;border-color:#0a0a0a}
b{font-weight:600}
#app{height:100%;display:flex;flex-direction:column;gap:10px;position:relative}
#bar,.row{display:flex;align-items:center;gap:8px}.row{min-width:0}.grow{flex:1}
.round{width:38px;height:38px;border-radius:19px;display:flex;align-items:center;justify-content:center;flex:none}.round.small{width:30px;height:30px;background:#f4f4f2}
#bar .round{border:1px solid #e8e8e6}
.pill{height:36px;padding:0 14px;border-radius:18px;border:1px solid #e2e2df;background:#fff;font-size:14px;font-weight:500;white-space:nowrap}.pill.lit{background:#0a0a0a;border-color:#0a0a0a;color:#fff}
.takes{display:flex;gap:6px}.takes .pill{width:40px;padding:0}.takes:before{content:"Version";align-self:center;font-size:13px;color:#5c5c5c}
#stage{flex:1;min-height:0;display:flex;align-items:center;justify-content:center;position:relative}
.box{position:relative;touch-action:none;border-radius:14px;overflow:hidden;background:#f4f4f2;cursor:crosshair}
.box .it,.box .first,.box .stand,.box .stand .frame,.box .part,.box .part>*{position:absolute;inset:0;width:100%;height:100%;display:block;object-fit:fill;pointer-events:none}
.box .it{-webkit-user-drag:none}
.over{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
.over path{vector-effect:non-scaling-stroke;fill:none;stroke-linejoin:round}.over .dim{fill:rgba(10,10,10,.42);stroke:none}.over .halo{stroke:rgba(10,10,10,.55);stroke-width:4}.over .ring{stroke:#fff;stroke-width:2;stroke-dasharray:7 5;animation:go 1s linear infinite}
.over .word{fill:none;stroke:#fff;stroke-width:1.5;vector-effect:non-scaling-stroke}.over .word.under{stroke:rgba(10,10,10,.6);stroke-width:4}
@keyframes go{to{stroke-dashoffset:-12}}
.lay{position:absolute;inset:0;pointer-events:none}.lay>*{pointer-events:auto;touch-action:none}
.tag{position:absolute;transform:translate(-50%,-50%);font-weight:700;line-height:1.36;white-space:pre-wrap;text-align:center;width:max-content;max-width:92%;padding:4px 8px;border:1.5px dashed rgba(255,255,255,.9);outline:1px solid rgba(0,0,0,.25);border-radius:8px;cursor:move}
.tag.logo{aspect-ratio:1;background:rgba(255,255,255,.55);color:#0a0a0a;font-size:12px;font-weight:600;display:flex;align-items:center;justify-content:center}
.crop{position:absolute;outline:9999px solid rgba(10,10,10,.5);border:1.5px solid #fff;cursor:move}
.crop i{position:absolute;pointer-events:none;border:0 solid rgba(255,255,255,.5)}.crop .g1{left:33.3%;right:33.3%;top:0;bottom:0;border-width:0 1px}.crop .g2{top:33.3%;bottom:33.3%;left:0;right:0;border-width:1px 0}
.crop .h{position:absolute;width:38px;height:38px;margin:-19px 0 0 -19px;touch-action:none}.crop .h:after{content:"";position:absolute;left:12px;top:12px;width:14px;height:14px;border-radius:7px;background:#fff;box-shadow:0 0 0 1px rgba(0,0,0,.25)}
.veil{display:none;position:absolute;inset:0;pointer-events:none}.busy .box{pointer-events:none}.busy .box:after{content:"";position:absolute;inset:0;background:linear-gradient(100deg,transparent 30%,rgba(255,255,255,.45) 50%,transparent 70%) -100% 0/220% 100%;animation:sheen 1.8s linear infinite}
@keyframes sheen{from{background-position:160% 0}to{background-position:-60% 0}}
.bigplay{position:absolute;left:50%;top:50%;width:58px;height:58px;margin:-29px;border-radius:29px;background:rgba(10,10,10,.55);color:#fff;display:flex;align-items:center;justify-content:center}.playing .bigplay,.marked .bigplay,.open .bigplay,.busy .bigplay{display:none}
#time{display:flex;flex-direction:column;gap:8px;padding:0 9px}
.rail{position:relative;height:58px;border-radius:10px;background:#0a0a0a;touch-action:none;cursor:pointer}
.tiles{position:absolute;inset:0;display:flex;overflow:hidden;border-radius:10px}.tiles .frame{flex:1}.frame{background-color:#e9e9e6}
.cutline{position:absolute;top:0;bottom:0;width:3px;margin-left:-1.5px;background:#fff}
.needle{position:absolute;top:-5px;bottom:-5px;width:2.5px;margin-left:-1px;border-radius:2px;background:#fff;box-shadow:0 0 0 1px rgba(10,10,10,.6);pointer-events:none}
.pickd{position:absolute;top:-3px;bottom:-3px;border:3px solid #0a0a0a;border-radius:10px;box-shadow:0 0 0 2px #fff;cursor:grab;outline:1px solid rgba(10,10,10,.25);outline-offset:2px}
.end{position:absolute;top:0;bottom:0;width:34px;cursor:ew-resize;touch-action:none}.end.l{left:-20px}.end.r{right:-20px}.end:after{content:"";position:absolute;top:50%;width:14px;height:30px;margin-top:-15px;border-radius:7px;background:#0a0a0a;box-shadow:0 0 0 2px #fff,inset 0 0 0 5.500px #0a0a0a,inset 0 0 0 9px #fff}.end.l:after{left:12px}.end.r:after{right:12px}
.ghost{position:absolute;top:-9px;bottom:9px;border-radius:10px;background:rgba(10,10,10,.35);border:2px solid #fff;pointer-events:none}.slot{position:absolute;top:-8px;bottom:-8px;width:5px;margin-left:-2.500px;border-radius:3px;background:#3f7bff;pointer-events:none}
.wait{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:13px;color:#8a8a8a}
.under{min-height:38px}.clock{font-size:13px;color:#5c5c5c;font-variant-numeric:tabular-nums}.play{background:#0a0a0a;color:#fff}
.sound #stage{display:none}.sound #time{flex:1;min-height:0;justify-content:center;gap:16px}.sound .rail{height:min(230px,56%);background:#f4f4f2;border-radius:16px}
.block{position:absolute;top:0;bottom:0;border-right:2px solid #fff;overflow:hidden}.block:first-child{border-radius:16px 0 0 16px}.block span{position:absolute;left:8px;top:6px;font-size:12px;font-weight:600;white-space:nowrap}
.wave{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}.sound .needle{background:#0a0a0a;box-shadow:none}.sound .pickd{border-radius:14px;top:-4px;bottom:-4px}
.sound .under{justify-content:center}.sound .play{width:52px;height:52px;border-radius:26px}
#line{min-height:36px;display:flex;align-items:center;font-size:14px;color:#3d3d3d}#line .row{width:100%}#line b{color:#0a0a0a;white-space:nowrap}.soft{color:#8a8a8a;font-size:13px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}#line .bad{color:#b3261e}
.dot{width:8px;height:8px;border-radius:4px;background:#0a0a0a;animation:beat 1s ease-in-out infinite alternate}@keyframes beat{to{opacity:.25}}
#tools{min-height:70px}
.tools{display:flex;overflow-x:auto;scrollbar-width:none;margin:0 -4px;-webkit-overflow-scrolling:touch}.tools::-webkit-scrollbar{display:none}
.tool{display:flex;flex-direction:column;align-items:center;gap:5px;min-width:64px;padding:4px 2px 6px;font-size:12px;font-weight:500;white-space:nowrap}
.tool .ic{width:42px;height:42px;border-radius:21px;background:#f4f4f2;display:flex;align-items:center;justify-content:center}.tool:active .ic{background:#0a0a0a;color:#fff}
.panel{display:flex;flex-direction:column;gap:12px;max-height:38vh;overflow-y:auto;padding:2px 2px 6px}
.wrap{display:flex;flex-wrap:wrap;gap:8px}.note{margin:0;font-size:13px;color:#5c5c5c}
.slide{display:grid;grid-template-columns:72px 1fr 38px;align-items:center;gap:10px;font-size:13.500px}.slide output{text-align:right;color:#5c5c5c;font-variant-numeric:tabular-nums}
input[type=range]{width:100%;height:30px;accent-color:#0a0a0a;margin:0;touch-action:pan-y}
.looks{display:flex;gap:10px;overflow-x:auto;scrollbar-width:none;padding:3px}.looks::-webkit-scrollbar{display:none}.look{flex:none;width:68px;font-size:12px;font-weight:500;display:flex;flex-direction:column;gap:5px;align-items:center}
.look>span{width:64px;height:64px;border-radius:12px;overflow:hidden;display:block}.look img,.look .frame{width:100%;height:100%;object-fit:cover;display:block}.look.lit>span{box-shadow:0 0 0 2.500px #0a0a0a}
.inks{display:flex;flex-wrap:wrap;gap:12px;padding:3px}.ink{width:36px;height:36px;border-radius:18px;box-shadow:inset 0 0 0 1px rgba(10,10,10,.18)}.sheet .inks{gap:10px}.sheet .ink{width:30px;height:30px}.ink.lit{box-shadow:0 0 0 2px #fff,0 0 0 4px #0a0a0a}
#top{order:-1}.top #bar{display:none}.sheet{background:#fff;border-radius:18px;border:1px solid #e8e8e6;padding:12px;display:flex;flex-direction:column;gap:10px}
.type{width:100%;border:1px solid #d9d9d6;border-radius:12px;padding:11px 13px;font:400 16px/1.35 G,-apple-system,system-ui,sans-serif;background:#fff;color:#0a0a0a;resize:none;-webkit-user-select:text;user-select:text}
.list{display:flex;flex-direction:column}.layer{display:flex;align-items:center;gap:12px;text-align:left;padding:11px 2px;border-bottom:1px solid #efefec}.layer span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.layer.off span{color:#8a8a8a}
.switch{width:42px;height:26px;border-radius:13px;background:#0a0a0a;position:relative;flex:none;transition:background .15s}.switch:after{content:"";position:absolute;top:3px;left:19px;width:20px;height:20px;border-radius:10px;background:#fff;transition:left .15s}.layer.off .switch{background:#d4d4d1}.layer.off .switch:after{left:3px}
.quiet{align-self:flex-start;font-size:14px;color:#5c5c5c;text-decoration:underline;padding:6px 2px}
.wide .tools{justify-content:center}.wide .panel{max-width:560px;width:100%;margin:0 auto}.wide #top{align-self:center;width:460px}
#defs,#looks{position:absolute;width:0;height:0}
@media (prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}
`;

const START = String.raw`
document.addEventListener("contextmenu", function (e) { if (!/INPUT|TEXTAREA/.test(e.target.tagName)) e.preventDefault(); });
document.addEventListener("keydown", function (e) { if (S && !/INPUT|TEXTAREA|BUTTON/.test(e.target.tagName) && e.key === " " && play) { e.preventDefault(); toggle(); } });
up({ t: "ready" });
`;
const SCRIPT = `(function(){"use strict";\n${BASE}\n${SEEN}\n${TIMED}\n${START}\n})();`;
const HASH = createHash("sha256").update(SCRIPT, "utf8").digest("base64");

/** `origin`: where our own files are served from; pictures, videos, sounds and the typeface come from there and nowhere else. */
export function handsPage(origin: string): string {
  const at = /^https?:\/\/[A-Za-z0-9.:-]+$/.test(origin) ? origin : "";
  const csp = `default-src 'none'; script-src 'sha256-${HASH}'; style-src 'unsafe-inline'; img-src ${at} data:; media-src ${at}; font-src ${at}; base-uri 'none'; form-action 'none'`;
  const face = (weight: number, file: string): string => `@font-face{font-family:G;font-weight:${weight};src:url("${at}/fonts/${file}.ttf?v=1")}`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}"><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no"><title>Edit</title><style>${[face(400, "geist"), face(500, "geist-medium"), face(600, "geist-semibold"), face(700, "geist-bold")].join("")}${CSS}</style></head>`
    + `<body><svg id="defs" aria-hidden="true"></svg><svg id="looks" aria-hidden="true"></svg><div id="app"><div id="bar"></div><div id="stage"></div><div id="time" hidden></div><div id="line" role="status"></div><div id="tools"></div><div id="top" hidden></div></div><script>${SCRIPT}</script></body></html>`;
}
