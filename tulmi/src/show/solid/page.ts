/**
 * THE LIVE PAGE: A THING IN 3D THAT TURNS UNDER THE FINGER AND WORKS (the apps' LiveView, docs/show.md section 13).
 *
 *   solidPage()          the page: one file, the same for everyone, with the engine (engine.ts) in it
 *   solidUrl(spec, w, h) where one thing is: the page's address with the thing itself after the #
 *   registerSolidPage    serves it
 *
 * WHY A PAGE. A phone in somebody's hands draws a screen from boxes and pictures, and none of those is a thing turned in the hand. But every
 * build has LiveView, a page in a sandbox of its own: a canvas there draws sixty times a second, so the whole of this reaches people
 * the day the server has it.
 *
 * WHAT IS AFTER THE # NEVER LEAVES THE PHONE. The thing is in the address's fragment, which no browser sends: the server keeps nothing for
 * it, there is no key to guess, an answer from last month still opens, and nothing about it is in any log. The page reads it as numbers
 * and draws them; a name is drawn on the canvas as letters and never becomes part of the page.
 *
 * THE HAND. A finger moving sideways turns it (up and down is the chat's own scroll until then), a flick keeps it turning, two fingers bring it
 * nearer, a tap springs its dots, as every drawing's do, and two taps put it back. Left alone it sways a little, so it is seen to be
 * round, and its parts go on working; after a minute and a half with no one touching it, it rests, and draws nothing until it is
 * touched. With Reduce Motion on nothing moves by itself: it turns with the finger, and a tap sets its parts going.
 */
import { createHash } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { solidEngine } from "./engine.js";
import { pack, type SolidSpec } from "./types.js";

/** The page's own half, in the browser's language: the canvas, the hand, the clock. `E` is the engine. */
const HAND = `
var c=document.getElementById("c"),g=c.getContext("2d",{alpha:false}),D=null,W=0,H=0,R=1,img=null,px=null,e=null,want=1500,slow=0;
function read(){try{var s=location.hash.slice(1).replace(/-/g,"+").replace(/_/g,"/"),b=atob(s),u=new Uint8Array(b.length);for(var i=0;i<b.length;i++)u[i]=b.charCodeAt(i);return JSON.parse(new TextDecoder().decode(u))}catch(x){return null}}
var still=window.matchMedia&&matchMedia("(prefers-reduced-motion: reduce)").matches,RAD=Math.PI/180;
var yaw=0,pitch=0,zoom=1,vy=0,vp=0,at=0,from=0,home=[0,0],born=0,tap=null,touched=0,last=0,busy=false,works=!still,held=0,sway=0;
function build(){W=innerWidth;H=innerHeight;if(!W||!H||!D)return;R=Math.min(3,window.devicePixelRatio||1);c.width=Math.round(W*R);c.height=Math.round(H*R);img=g.createImageData(c.width,c.height);px=new Uint32Array(img.data.buffer);g.setTransform(R,0,0,R,0,0);e=E(D,W,H,want)}
function wake(){touched=performance.now();if(!busy){busy=true;last=0;requestAnimationFrame(tick)}}
function tick(t){
  if(!last)last=t;var dt=Math.min(.05,(t-last)/1000);last=t;
  if(!e){busy=false;return}
  if(works)at+=dt/D.s;
  if(!held){yaw+=vy*dt;pitch+=vp*dt;var k=Math.exp(-2.6*dt);vy*=k;vp*=k;if(Math.abs(vy)<.02)vy=0;if(Math.abs(vp)<.02)vp=0;
    // Left alone for a while: a slow sway about where it was left.
    if(!still&&!vy&&t-touched>1200)sway+=dt}
  pitch=Math.max(-1.35,Math.min(1.35,pitch));
  var idle=t-touched>90000,b=(t-born)/1000,a=performance.now();
  draw({yaw:yaw+Math.sin(sway*.55)*.3,pitch:pitch,at:at,zoom:zoom,born:still||b>2?undefined:b,tap:tap&&t-tap.t<1400?{x:tap.x,y:tap.y,ago:(t-tap.t)/1000}:undefined});
  // A phone that cannot keep up is given fewer dots, once or twice, rather than a slow picture.
  slow=slow*.9+(performance.now()-a)*.1;if(slow>11&&want>500&&b>3){want*=.6;slow=0;build()}
  if(idle||(still&&!works&&!held&&!vy&&!vp&&!(tap&&t-tap.t<1400))){busy=false;return}
  requestAnimationFrame(tick)}
var side={},spot={};
// The dots are put down straight into the picture's own points: a thousand circles as one path is slow on a phone, and this is not.
function draw(o){
  var n=e.frame(o),d=e.out,w=c.width,h=c.height,i,x,y;px.fill(0xffffffff);
  for(i=0;i<n;i++){var X=d[i*5]*R-.5,Y=d[i*5+1]*R-.5,r=d[i*5+2]*R,a=d[i*5+3],x0=Math.max(0,Math.ceil(X-r-.5)),x1=Math.min(w-1,Math.floor(X+r+.5)),y0=Math.max(0,Math.ceil(Y-r-.5)),y1=Math.min(h-1,Math.floor(Y+r+.5)),far=(r+.5)*(r+.5),near=r>.5?(r-.5)*(r-.5):0;
    for(y=y0;y<=y1;y++){var dy=(y-Y)*(y-Y),k=y*w+x0;for(x=x0;x<=x1;x++,k++){var q=dy+(x-X)*(x-X);if(q>=far)continue;var f=q<=near?a:a*(r+.5-Math.sqrt(q)),v=px[k]&255;v=(v+(10-v)*f)|0;px[k]=(0xff000000|v<<16|v<<8|v)>>>0}}}
  g.putImageData(img,0,0);
  names(e.tags(),o)}
function names(l,o){
  if(!l.length||(o.born!==undefined&&o.born<.7))return;
  g.font="500 12px G,-apple-system,system-ui,sans-serif";g.textBaseline="middle";g.lineJoin="round";
  // A name keeps its side until its part is well past the middle, and glides to its place, so nothing flickers as the thing turns.
  var sides=[[],[]];l.forEach(function(t){var s=side[t.text];if(s===undefined||Math.abs(t.x-W/2)>W*.09)s=side[t.text]=t.x<W/2?0:1;sides[s].push(t)});
  sides.forEach(function(s,right){s.sort(function(a,b){var p=spot[a.text],q=spot[b.text];return a.y+(p?p.y:a.y)-b.y-(q?q.y:b.y)});var y=12;s.forEach(function(t,i){
    var w=g.measureText(t.text).width,lx=right?Math.min(W-w-4,Math.max(t.x+20,W*.74)):Math.max(4,Math.min(t.x-20-w,W*.26-w)),ly=Math.max(y,Math.min(H-12-(s.length-1-i)*18,t.y-10));y=ly+18;
    var q=spot[t.text];if(!q||still)q=spot[t.text]={x:lx,y:ly};q.x+=(lx-q.x)*.16;q.y+=(ly-q.y)*.16;lx=q.x;ly=q.y;
    var ex=right?lx-4:lx+w+4,tiny=t.r<9;
    // A small thing is pointed at from beside it, not covered.
    if(tiny){var dx=ex-t.x,dy=ly-t.y,dl=Math.hypot(dx,dy)||1,off=Math.min(dl,t.r+3);t.x+=dx/dl*off;t.y+=dy/dl*off}
g.globalAlpha=t.back?.45:1;
    g.strokeStyle="#fff";g.lineWidth=3.5;g.beginPath();g.moveTo(t.x,t.y);g.lineTo(ex,ly);g.stroke();g.strokeStyle="#0a0a0a";g.lineWidth=1;g.beginPath();g.moveTo(t.x,t.y);g.lineTo(ex,ly);g.stroke();
    if(!tiny){g.beginPath();g.arc(t.x,t.y,3.2,0,6.2832);g.fillStyle="#fff";g.fill();g.stroke()}
    g.lineWidth=4;g.strokeStyle="#fff";g.strokeText(t.text,lx,ly);g.fillStyle="#0a0a0a";g.fillText(t.text,lx,ly);g.globalAlpha=1})})}
var P={},down=null,lastTap=0;
function gap(){var k=Object.keys(P);return k.length>1?Math.hypot(P[k[0]].x-P[k[1]].x,P[k[0]].y-P[k[1]].y):0}
c.addEventListener("pointerdown",function(v){P[v.pointerId]={x:v.clientX,y:v.clientY};try{c.setPointerCapture(v.pointerId)}catch(x){}held=Object.keys(P).length;down={x:v.clientX,y:v.clientY,t:v.timeStamp,moved:held>1,gap:gap(),zoom:zoom};yaw+=Math.sin(sway*.55)*.3;sway=0;vy=vp=0;c.style.cursor="grabbing";wake()});
c.addEventListener("pointermove",function(v){var p=P[v.pointerId];if(!p||!down)return;var dx=v.clientX-p.x,dy=v.clientY-p.y;p.x=v.clientX;p.y=v.clientY;touched=performance.now();
  if(held>1){var s=gap();if(down.gap&&s)zoom=Math.max(.6,Math.min(2.6,down.zoom*s/down.gap));return}
  if(!down.moved&&Math.hypot(v.clientX-down.x,v.clientY-down.y)<7)return;down.moved=true;
  yaw+=dx*.0105;pitch+=dy*.0085;var dt=Math.max(8,v.timeStamp-(p.t||v.timeStamp-16))/1000;p.t=v.timeStamp;vy=vy*.5+dx*.0105/dt*.5;vp=vp*.5+dy*.0085/dt*.5;vy=Math.max(-9,Math.min(9,vy));vp=Math.max(-5,Math.min(5,vp));wake()});
function up(v){if(!P[v.pointerId])return;var p=P[v.pointerId];delete P[v.pointerId];held=Object.keys(P).length;c.style.cursor="grab";if(held)return;
  if(v.type==="pointerup"&&down&&!down.moved&&v.timeStamp-down.t<500){var n=performance.now();if(n-lastTap<320){yaw=home[0];pitch=home[1];zoom=1;sway=0;lastTap=0}else{lastTap=n;if(still)works=!works;else tap={x:v.clientX,y:v.clientY,t:n}}}
  else if(p.t&&v.timeStamp-p.t>90)vy=vp=0;
  if(still)vy=vp=0;wake()}
c.addEventListener("pointerup",up);c.addEventListener("pointercancel",up);
c.addEventListener("wheel",function(v){if(!v.ctrlKey)return;v.preventDefault();zoom=Math.max(.6,Math.min(2.6,zoom*Math.exp(-v.deltaY*.01)));wake()},{passive:false});
addEventListener("keydown",function(v){var k={ArrowLeft:[-.2,0],ArrowRight:[.2,0],ArrowUp:[0,-.15],ArrowDown:[0,.15]}[v.key];if(!k)return;v.preventDefault();yaw+=k[0];pitch+=k[1];wake()});
addEventListener("resize",function(){build();wake()});document.addEventListener("visibilitychange",function(){if(!document.hidden)wake()});
function start(){D=read();if(!D||!D.p||!D.p.length)return;home=[D.v[0]*RAD,D.v[1]*RAD];yaw=home[0];pitch=home[1];want=1500;side={};spot={};try{build()}catch(x){e=null}if(!e)return;born=performance.now();wake()}
addEventListener("hashchange",start);
if(document.fonts&&document.fonts.load)document.fonts.load("500 12px G").then(wake,function(){});
start();
`;

/** A tool that reads TypeScript straight names functions with a helper of its own; the page has one that does nothing. */
const SCRIPT = `(function(){"use strict";var __name=function(f){return f};var E=${solidEngine.toString()};${HAND}})();`;
const HASH = createHash("sha256").update(SCRIPT).digest("base64");
const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no"><title>3D</title><style>
@font-face{font-family:G;font-weight:500;src:url("/fonts/ui-medium.ttf?v=1")}
html,body{margin:0;height:100%;overflow:hidden;background:#fff;overscroll-behavior:none;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none;-webkit-tap-highlight-color:transparent}
@media (hover:hover) and (pointer:fine){html,body{overscroll-behavior:auto}}
canvas{position:fixed;inset:0;width:100%;height:100%;display:block;touch-action:pan-y;cursor:grab;outline:none}
</style></head><body><canvas id="c" tabindex="0" role="img" aria-label="A 3D drawing. Drag to turn it."></canvas><script>${SCRIPT}</script></body></html>`;
/** Different for every page there ever was, so an address always runs the page it was made for or a newer one. */
export const SOLID_V = createHash("sha256").update(PAGE).digest("hex").slice(0, 10);

export const solidPage = (): string => PAGE;

const base = (): string => process.env.PUBLIC_ORIGIN || "https://api.x0bot.com";

/** The address one thing is live at. */
export const solidUrl = (spec: SolidSpec): string => `${base()}/solid/${SOLID_V}#${Buffer.from(JSON.stringify(pack(spec)), "utf8").toString("base64url")}`;

/** GET /solid/<version>: the page, for the apps' LiveView. No one's data is in it, so it is kept for good by the version in its address. */
export function registerSolidPage(app: FastifyInstance): void {
  app.get("/solid/:v", async (_req, reply) => reply
    .header("content-type", "text/html; charset=utf-8")
    .header("cache-control", "public, max-age=31536000, immutable")
    .header("content-security-policy", `default-src 'none'; script-src 'sha256-${HASH}'; style-src 'unsafe-inline'; font-src 'self'; base-uri 'none'; form-action 'none'`)
    .header("x-content-type-options", "nosniff")
    .header("referrer-policy", "no-referrer")
    .send(PAGE));
}
