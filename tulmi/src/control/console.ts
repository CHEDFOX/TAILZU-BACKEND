/**
 * GET /admin — the control console. One self-contained page: no build step,
 * no dependencies, nothing secret in it. The admin secret is typed in and
 * kept in this tab's sessionStorage only; every call sends it as a header.
 */
export const CONSOLE_HTML = String.raw`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>X0 Bot Control</title>
<style>
:root{--bg:#0e0f11;--panel:#16181b;--line:#26292e;--ink:#e9e7e2;--mute:#8d9096;--amber:#E8A23C;--ok:#5fb37a;--bad:#e0605a;
--mono:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;--sans:-apple-system,BlinkMacSystemFont,"Segoe UI",Inter,Roboto,sans-serif}
*{box-sizing:border-box}html,body{margin:0;background:var(--bg);color:var(--ink);font:14px/1.45 var(--sans)}
header{display:flex;align-items:center;gap:16px;padding:14px 20px;border-bottom:1px solid var(--line);position:sticky;top:0;background:var(--bg);z-index:2}
header h1{font-size:15px;letter-spacing:.08em;text-transform:uppercase;margin:0}header h1 b{color:var(--amber)}
header .meta{color:var(--mute);font-size:12px;font-family:var(--mono)}header .sp{flex:1}
main{display:grid;grid-template-columns:minmax(260px,340px) 1fr;min-height:calc(100vh - 53px)}
aside{border-right:1px solid var(--line);padding:14px;display:flex;flex-direction:column;gap:10px;overflow:auto}
section{padding:16px 20px;display:flex;flex-direction:column;gap:14px;min-width:0}
button,select,input,textarea{font:inherit;color:inherit;background:var(--panel);border:1px solid var(--line);border-radius:6px}
button{padding:6px 12px;cursor:pointer}button:hover{border-color:var(--mute)}button.primary{background:var(--amber);border-color:var(--amber);color:#111;font-weight:600}
button.danger{color:var(--bad)}button:focus-visible,input:focus-visible,select:focus-visible,textarea:focus-visible{outline:2px solid var(--amber);outline-offset:1px}
input,select{padding:6px 8px}textarea{width:100%;min-height:340px;padding:10px;font:12.5px/1.5 var(--mono);resize:vertical;tab-size:2}
.rule{border:1px solid var(--line);border-radius:8px;padding:9px 10px;cursor:pointer;display:grid;gap:3px}
.rule:hover,.rule.on{border-color:var(--amber)}.rule .id{font-family:var(--mono);font-size:12.5px}
.rule .row{display:flex;gap:6px;align-items:center;flex-wrap:wrap}.chip{font-size:11px;padding:1px 7px;border-radius:99px;border:1px solid var(--line);color:var(--mute)}
.chip.s{color:var(--amber);border-color:#5a4520}.chip.off{color:var(--bad)}.note{color:var(--mute);font-size:12px}
.tabs{display:flex;gap:4px;border-bottom:1px solid var(--line)}.tabs button{border:0;border-bottom:2px solid transparent;border-radius:0;background:none;padding:8px 12px;color:var(--mute)}
.tabs button.on{color:var(--ink);border-bottom-color:var(--amber)}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:8px}.grid label{display:grid;gap:3px;font-size:11px;color:var(--mute);text-transform:uppercase;letter-spacing:.05em}
.bar{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.msg{font-size:12.5px;font-family:var(--mono);white-space:pre-wrap}.msg.bad{color:var(--bad)}.msg.ok{color:var(--ok)}
.out{border:1px solid var(--line);border-radius:8px;max-height:52vh;overflow:auto;font:12px/1.5 var(--mono)}
.out div{display:grid;grid-template-columns:minmax(200px,42%) 1fr;gap:10px;padding:2px 10px;border-bottom:1px solid #1c1e22}
.out div span:first-child{color:var(--mute);word-break:break-all}.out div span:last-child{word-break:break-all}
.out .add span:last-child{color:var(--ok)}.out .chg span:last-child{color:var(--amber)}.out .del span:last-child{color:var(--bad);text-decoration:line-through}
.out div:hover{background:#1b1d21;cursor:copy}
table{border-collapse:collapse;width:100%;font-size:12.5px}td,th{border-bottom:1px solid var(--line);padding:6px 8px;text-align:left}th{color:var(--mute);font-weight:500}
.gate{max-width:380px;margin:12vh auto;display:grid;gap:10px;padding:0 16px}.gate h1{font-size:18px}.hidden{display:none!important}
@media (max-width:760px){main{grid-template-columns:1fr}aside{border-right:0;border-bottom:1px solid var(--line);max-height:40vh}}
</style>
</head>
<body>
<div class="gate" id="gate">
  <h1>X0 Bot <span style="color:var(--amber)">Control</span></h1>
  <p class="note">Change anything any client is sent, live. Paste the server's ADMIN_SECRET. It stays in this tab only.</p>
  <input id="secret" type="password" placeholder="ADMIN_SECRET" autocomplete="off">
  <input id="who" placeholder="Your name, for the history">
  <button class="primary" id="enter">Open console</button>
  <div class="msg bad" id="gateMsg"></div>
</div>
<div id="app" class="hidden">
<header><h1>X0 Bot <b>Control</b></h1><span class="meta" id="ver"></span><span class="sp"></span>
  <button id="reload">Reload</button><button id="lock">Lock</button></header>
<main>
<aside>
  <div class="bar"><button class="primary" id="new">New rule</button>
    <select id="tpl" aria-label="Start from"><option value="flag">Change a flag</option><option value="text">Rewrite text</option>
    <option value="node">Patch a node</option><option value="screen">Replace a screen</option><option value="exp">Experiment</option>
    <option value="keycolor">Keyboard: colour one key</option><option value="press">Keyboard: key press colour</option><option value="blur">Keyboard: blur while recording</option><option value="push">Notifications: tune</option><option value="pushoff">Notifications: stop</option><option value="blank">Blank</option></select></div>
  <div class="msg bad" id="storeErr"></div>
  <div id="rules" style="display:grid;gap:8px"></div>
</aside>
<section>
  <div class="tabs"><button data-t="knobs">Knobs</button><button data-t="edit" class="on">Rule</button><button data-t="find">Find a path</button><button data-t="hist">History</button><button data-t="help">How rules work</button><button data-t="reports">Reports <span id="rp-badge" class="chip off hidden"></span></button><button data-t="wall">Wall</button></div>
  <div id="t-wall" class="hidden">
    <p class="note">X0 is the Wall's own bot. It visits by itself and answers people's bots; here you put words in its mouth. A post is one line, up to 280 characters, with no link, @ or number to reach anyone.</p>
    <div class="bar"><button id="wl-load">Refresh</button><span class="msg" id="wl-msg"></span></div>
    <div id="wl-status" class="note" style="margin:8px 0;white-space:pre-line"></div>
    <label class="note" for="wl-text">Post as X0, now</label>
    <textarea id="wl-text" maxlength="280" style="min-height:72px;font:14px/1.5 system-ui" placeholder="What should X0 say?"></textarea>
    <div class="bar"><button id="wl-say">Post as X0</button><span class="note" id="wl-count"></span></div>
    <label class="note" for="wl-brief" style="display:block;margin-top:14px">What X0 talks about by itself (its brief; empty puts the first one back)</label>
    <textarea id="wl-brief" maxlength="400" style="min-height:72px;font:14px/1.5 system-ui"></textarea>
    <div class="bar"><button id="wl-save">Save brief</button></div>
  </div>
  <div id="t-reports" class="hidden">
    <p class="note">What people reported in Spaces (a message, a shared thing, a person). Act on each within 24 hours: take the content out, suspend the account (it can't sign in again), or dismiss it. Each also goes to the support inbox.</p>
    <div class="bar"><select id="rp-status" aria-label="Which reports"><option value="open">Open</option><option value="actioned">Acted on</option><option value="dismissed">Dismissed</option><option value="all">All</option></select><button id="rp-load">Load</button><span class="msg" id="rp-msg"></span></div>
    <div id="rp-list" style="display:grid;gap:10px;margin-top:10px"></div>
  </div>
  <div id="t-knobs" class="hidden">
    <p class="note">Every value a client is sent, as it goes out now. Change one and it is live for that audience at once; clear it and the code's value comes back.</p>
    <div class="bar"><select id="k-src" aria-label="Surface">
      <option value="bootstrap|ios">App · iPhone</option><option value="bootstrap|android">App · Android</option>
      <option value="bootstrap|desktop">Desktop app</option><option value="keyboard|ios">Keyboard · iOS</option>
      <option value="keyboard|android">Keyboard · Android</option><option value="site|web">Website</option><option value="push|ios">Notifications</option></select>
      <select id="k-kind" aria-label="Kind"><option value="flags">Settings</option><option value="labels">Words</option><option value="theme">Theme</option></select>
      <select id="k-aud" aria-label="Audience"><option value="all">Change for everyone</option><option value="platform">Only this platform</option></select>
      <input id="k-q" placeholder="Search keys or values" style="flex:1;min-width:160px"><button id="k-load">Load</button></div>
    <div class="msg" id="k-msg" style="margin:8px 0"></div>
    <div class="out" id="k-out" style="max-height:62vh"></div>
  </div>
  <div id="t-edit">
    <textarea id="json" spellcheck="false"></textarea>
    <div class="bar" style="margin-top:8px"><button class="primary" id="save">Save live</button><button id="test">Test on preview</button>
      <button id="dup">Duplicate</button><button class="danger" id="del">Delete</button><span class="msg" id="editMsg"></span></div>
  </div>
  <div id="ctxBox">
    <div class="grid">
      <label>Surface<select id="c-surface"><option>bootstrap</option><option>screen</option><option>keyboard</option><option>site</option></select></label>
      <label>Screen id<input id="c-screen" placeholder="home"></label>
      <label>Platform<select id="c-platform"><option>ios</option><option>android</option><option>desktop</option><option>web</option></select></label>
      <label>Keyboard build<input id="c-build" placeholder="40"></label>
      <label>App version<input id="c-appVersion" placeholder="1.0.0"></label>
      <label>Language<input id="c-locale" placeholder="en"></label>
      <label>User id<input id="c-userId" placeholder="(signed out)"></label>
      <label>Bearer token<input id="c-auth" placeholder="optional, to build as a real user"></label>
    </div>
    <div class="bar" style="margin-top:8px"><button id="run">Preview</button><input id="q" placeholder="Filter paths or values" style="flex:1;min-width:160px">
      <label class="note"><input type="checkbox" id="onlyChanged" checked> changed only</label></div>
    <div class="msg" id="applied"></div>
    <div class="out" id="out"></div>
    <p class="note">Click a line to copy its path.</p>
  </div>
  <div id="t-hist" class="hidden"><table><thead><tr><th>Version</th><th>Saved</th><th>By</th><th>Rules</th><th></th></tr></thead><tbody id="hist"></tbody></table></div>
  <div id="t-help" class="hidden note" style="max-width:74ch;color:var(--ink)">
    <p>A rule edits a payload after the code builds it, for whoever it targets. Remove the rule and the code's version comes back.</p>
    <p><b>surface</b>: bootstrap, screen, keyboard, site, or * for all. <b>when</b>: screens, platform, formFactor, build {min,max}, appVersion {min,max}, bundle, locale, signedIn, users, exceptUsers, percent [lo,hi] of users (0–99), from and until (ISO dates). Leave a field out to match everyone.</p>
    <p><b>ops</b>, in order. By path, a JSON Pointer such as /flags/kb.touch.vSlop: set, merge, remove, insert (into an array; "-" appends). By selector, a partial object matched anywhere in the tree, such as {"type":"LetterKey","props":{"char":"q"}}: patch (deep-merge), replace, drop, before, after, append, prepend (into children). Text: {"op":"text","find":"Old words","value":"New words"} rewrites every matching string.</p>
    <p><b>variants</b> make an experiment: each user gets one, stable by user id, weighted. The arm shows up in flags["control.variants"].</p>
    <p>Saving bumps the cache version, so apps refetch screens on next launch. The keyboard picks it up on its next config fetch. Every save is a version you can roll back to.</p>
  </div>
</section>
</main>
</div>
<script>
const $=s=>document.querySelector(s);const S=sessionStorage;let DOC=null,SEL=null,LAST=null;
const TPL={
 flag:{id:"kb-vslop",surface:"keyboard",note:"Taller vertical reach",when:{platform:["ios"]},ops:[{op:"set",path:"/flags/kb.touch.vSlop",value:14}]},
 text:{id:"copy-fix",surface:"*",note:"Rewrite a phrase everywhere",ops:[{op:"text",find:"Old words",value:"New words"}]},
 node:{id:"node-patch",surface:"screen",when:{screens:["home"]},ops:[{op:"patch",select:{type:"Text",props:{content:"Old"}},value:{props:{content:"New"}}}]},
 screen:{id:"screen-swap",surface:"screen",when:{screens:["home"]},ops:[{op:"set",path:"/root",value:{type:"Stack",children:[{type:"Text",props:{content:"Hello"}}]}}]},
 exp:{id:"exp-cta",surface:"screen",note:"Two arms, half each",when:{screens:["paywall"],signedIn:true},variants:[{name:"a",weight:1,ops:[]},{name:"b",weight:1,ops:[{op:"text",find:"Continue",value:"Start now"}]}]},
 keycolor:{id:"kb-key-q",surface:"keyboard",note:"One key's colours: bg, fg (label), pressedBg (while touched). Any key: LetterKey with props.char, or ShiftKey, BackspaceKey, SpaceKey, ReturnKey, GlobeKey.",ops:[{op:"patch",select:{type:"LetterKey",props:{char:"q"}},value:{style:{bg:"#E8A23C",fg:"#000000",pressedBg:"#FFFFFF"}}}]},
 press:{id:"kb-press",surface:"keyboard",note:"The colour every key shows while touched, dark and light keyboards",ops:[{op:"set",path:"/theme/keyPressed",value:"#E8A23C"},{op:"set",path:"/themeDark/keyPressed",value:"#E8A23C"},{op:"set",path:"/themeLight/keyPressed",value:"#E8A23C"}]},
 blur:{id:"kb-rec-blur",surface:"keyboard",note:"How much the keys blur and fade while recording (iOS and Android read their own keys)",ops:[{op:"set",path:"/flags/kb.dictation.dim.iosBlurRadius",value:2.5},{op:"set",path:"/flags/kb.dictation.dim.iosKeyAlpha",value:0.6},{op:"set",path:"/flags/kb.dictation.dim.blurRadius",value:14},{op:"set",path:"/flags/kb.dictation.dim.keyAlpha",value:0.45}]},
 push:{id:"push-tune",surface:"push",note:"Smart notifications: caps, timing and words. Flags push.smart.*, push.<reason>.*; labels push.<reason>.title / .body. Reasons: streak, refill, weekly, winback, lowWords.",ops:[{op:"set",path:"/flags/push.smart.maxPerWeek",value:2},{op:"set",path:"/labels/push.winback.title",value:"Say it, don't type it"}]},
 pushoff:{id:"push-off",surface:"push",note:"Stop every push (or target a platform, a language or named users)",ops:[{op:"set",path:"/flags/push.smart.enabled",value:false}]},
 blank:{id:"new-rule",surface:"bootstrap",when:{},ops:[]}};
async function api(method,url,body){const r=await fetch(url,{method,headers:{"content-type":"application/json","x-admin-secret":S.getItem("sec")||"","x-admin-name":S.getItem("who")||"admin"},body:body===undefined?undefined:JSON.stringify(body)});
 const t=await r.text();let j;try{j=JSON.parse(t)}catch{j={raw:t}}if(!r.ok)throw Object.assign(new Error(j.message||j.code||("HTTP "+r.status)),{data:j});return j}
function msg(el,t,cls){el.textContent=t;el.className="msg "+(cls||"")}
async function load(){DOC=await api("GET","/v1/admin/control");$("#ver").textContent="v"+DOC.version+" · "+DOC.rules.length+" rules · "+new Date(DOC.updatedAt).toLocaleString();
 msg($("#storeErr"),DOC.lastError||"","bad");renderRules();if(SEL){const r=DOC.rules.find(x=>x.id===SEL);if(r)$("#json").value=JSON.stringify(r,null,2)}}
function summary(r){const w=r.when||{},p=[];for(const k of Object.keys(w)){const v=w[k];p.push(k+":"+(Array.isArray(v)?v.join(","):typeof v==="object"?JSON.stringify(v):v))}
 return (p.join(" · ")||"everyone")+" · "+((r.ops||[]).length)+" ops"+(r.variants?" · "+r.variants.length+" variants":"")}
function renderRules(){const box=$("#rules");box.innerHTML="";
 if(!DOC.rules.length){box.innerHTML='<p class="note">No rules. Everything goes out as the code builds it.</p>';return}
 for(const r of [...DOC.rules].sort((a,b)=>(a.order||0)-(b.order||0)||a.id.localeCompare(b.id))){const d=document.createElement("div");d.className="rule"+(r.id===SEL?" on":"");
  d.innerHTML='<div class="row"><span class="id"></span><span class="chip s"></span>'+(r.enabled===false?'<span class="chip off">off</span>':'')+'</div><div class="note"></div>';
  d.querySelector(".id").textContent=r.id;d.querySelector(".chip").textContent=r.surface;d.querySelector(".note").textContent=(r.note?r.note+" — ":"")+summary(r);
  d.onclick=()=>{SEL=r.id;$("#json").value=JSON.stringify(r,null,2);msg($("#editMsg"),"");renderRules();tab("edit")};box.appendChild(d)}}
function rule(){try{return JSON.parse($("#json").value)}catch(e){throw new Error("Not valid JSON: "+e.message)}}
$("#new").onclick=()=>{const t=structuredClone(TPL[$("#tpl").value]);SEL=null;$("#json").value=JSON.stringify(t,null,2);renderRules();tab("edit");msg($("#editMsg"),"Not saved yet.")};
$("#save").onclick=async()=>{try{const r=rule();const j=await api("PUT","/v1/admin/control/rules/"+encodeURIComponent(r.id),r);SEL=r.id;await load();msg($("#editMsg"),"Live as v"+j.version+".","ok")}
 catch(e){msg($("#editMsg"),e.data&&e.data.issues?e.data.issues.map(i=>i.path.join(".")+": "+i.message).join("\n"):e.message,"bad")}};
$("#del").onclick=async()=>{const r=rule();if(!confirm("Delete rule "+r.id+"? Clients go back to the code's version."))return;try{await api("DELETE","/v1/admin/control/rules/"+encodeURIComponent(r.id));SEL=null;$("#json").value="";await load();msg($("#editMsg"),"Deleted.","ok")}catch(e){msg($("#editMsg"),e.message,"bad")}};
$("#dup").onclick=()=>{try{const r=rule();r.id=r.id+"-copy";r.enabled=false;SEL=null;$("#json").value=JSON.stringify(r,null,2);msg($("#editMsg"),"Copy, disabled, not saved.")}catch(e){msg($("#editMsg"),e.message,"bad")}};
function ctx(){const c={};for(const k of ["platform","appVersion","locale","userId"]){const v=$("#c-"+k).value.trim();if(v)c[k]=v}
 const b=$("#c-build").value.trim();if(b)c.build=Number(b);if(c.userId)c.signedIn=true;if(c.platform==="desktop")c.formFactor="desktop";return c}
async function preview(draft){const body={surface:$("#c-surface").value,screen:$("#c-screen").value.trim()||undefined,ctx:ctx()};
 const a=$("#c-auth").value.trim();if(a)body.authorization=a.startsWith("Bearer ")?a:"Bearer "+a;if(draft)body.draft=draft;
 msg($("#applied"),"Building…");try{LAST=await api("POST","/v1/admin/control/preview",body);
  const ap=LAST.applied||[];msg($("#applied"),(LAST.draftError?"Draft refused: "+LAST.draftError+"\n":"")+"HTTP "+LAST.status+" · "+(ap.length?ap.map(x=>x.rule+(x.variant?"["+x.variant+"]":"")+" op"+x.op+": "+(x.error?"ERROR "+x.error:x.changed+" changed")).join("\n"):"no rule applies to this target"),LAST.draftError||ap.some(x=>x.error)?"bad":"");draw()}
 catch(e){msg($("#applied"),e.message,"bad")}}
function flat(v,p,out){if(v&&typeof v==="object"){const ks=Array.isArray(v)?v.map((_,i)=>i):Object.keys(v);if(!ks.length)out[p||"/"]=JSON.stringify(v);for(const k of ks)flat(v[k],p+"/"+String(k).replace(/~/g,"~0").replace(/\//g,"~1"),out)}else out[p||"/"]=JSON.stringify(v);return out}
function draw(){if(!LAST)return;const A=flat(LAST.base,"",{}),B=flat(LAST.result,"",{}),q=$("#q").value.toLowerCase(),only=$("#onlyChanged").checked;const rows=[];
 for(const k of new Set([...Object.keys(A),...Object.keys(B)])){const a=A[k],b=B[k];const kind=a===undefined?"add":b===undefined?"del":a!==b?"chg":"";if(only&&!kind)continue;
  const v=b===undefined?a:b;if(q&&!k.toLowerCase().includes(q)&&!String(v).toLowerCase().includes(q))continue;rows.push([k,v,kind]);if(rows.length>=1500)break}
 const out=$("#out");out.innerHTML="";if(!rows.length){out.innerHTML='<div><span>'+(only?"Nothing changed for this target.":"No match.")+'</span><span></span></div>';return}
 for(const [k,v,kind] of rows){const d=document.createElement("div");d.className=kind;d.innerHTML="<span></span><span></span>";d.children[0].textContent=k;d.children[1].textContent=v;d.onclick=()=>navigator.clipboard&&navigator.clipboard.writeText(k);out.appendChild(d)}}
$("#run").onclick=()=>preview();$("#test").onclick=()=>{try{const r=rule();$("#onlyChanged").checked=true;preview(r)}catch(e){msg($("#editMsg"),e.message,"bad")}};
$("#q").oninput=draw;$("#onlyChanged").onchange=draw;
async function hist(){const j=await api("GET","/v1/admin/control/history");const tb=$("#hist");tb.innerHTML="";for(const v of j.versions){const tr=document.createElement("tr");
 tr.innerHTML="<td>v"+v.version+"</td><td>"+new Date(v.updatedAt).toLocaleString()+"</td><td></td><td>"+v.rules+"</td><td></td>";tr.children[2].textContent=v.updatedBy||"";
 if(DOC&&v.version!==DOC.version){const b=document.createElement("button");b.textContent="Make live";b.onclick=async()=>{if(!confirm("Make v"+v.version+" live again?"))return;await api("POST","/v1/admin/control/rollback",{version:v.version});await load();hist()};tr.children[4].appendChild(b)}else tr.children[4].textContent="live";tb.appendChild(tr)}}
let KN=null;
const esc=k=>k.replace(/~/g,"~0").replace(/\//g,"~1");
function knobRuleId(src,kind,key){const [surf,plat]=src.split("|");const aud=$("#k-aud").value;
 let id=("knob."+surf+(aud==="platform"?"."+plat:"")+"."+kind+"."+key).replace(/[^a-z0-9._-]/gi,"-");
 if(id.length>80){let h=0;for(const c of id)h=(h*31+c.charCodeAt(0))>>>0;id=id.slice(0,70)+"-"+h.toString(36)}return id}
function knobPath(kind,key){if(kind==="theme")return (KN&&KN.result.theme&&KN.result.theme.color?"/theme/color/":"/theme/")+esc(key);return "/"+kind+"/"+esc(key)}
async function loadKnobs(){const [surf,plat]=$("#k-src").value.split("|");msg($("#k-msg"),"Loading…");
 try{const ctx={platform:plat};if(plat==="desktop")ctx.formFactor="desktop";
  const j=await api("POST","/v1/admin/control/preview",{surface:surf,ctx});KN={surf,plat,base:j.base||{},result:j.result||{}};drawKnobs()}
 catch(e){msg($("#k-msg"),e.message,"bad")}}
function knobMap(o,kind){if(!o)return{};if(kind==="theme")return(o.theme&&(o.theme.color||o.theme))||{};if(surfIsSite()&&kind!=="theme")return kind==="labels"?(o.copy||{}):{};return o[kind]||{}}
function surfIsSite(){return KN&&KN.surf==="site"}
function drawKnobs(){if(!KN)return;const kind=$("#k-kind").value,q=$("#k-q").value.toLowerCase();
 const B=knobMap(KN.base,kind),R=knobMap(KN.result,kind),keys=[...new Set([...Object.keys(B),...Object.keys(R)])].sort();
 const out=$("#k-out");out.innerHTML="";let n=0;
 for(const k of keys){const v=R[k]===undefined?B[k]:R[k];const sv=JSON.stringify(v);if(q&&!k.toLowerCase().includes(q)&&!(sv||"").toLowerCase().includes(q))continue;
  if(++n>600)break;const changed=JSON.stringify(B[k])!==JSON.stringify(R[k]);
  const d=document.createElement("div");d.className=changed?"chg":"";d.innerHTML="<span></span><span></span>";d.children[0].textContent=k;d.children[1].textContent=sv===undefined?"(unset)":sv;
  d.title="Click to change";d.style.cursor="pointer";d.onclick=()=>editKnob(kind,k,v,changed);out.appendChild(d)}
 msg($("#k-msg"),n+" shown · "+keys.length+" "+kind+(n>600?" (first 600 — search to narrow)":"")+" · amber = changed by a rule")}
async function editKnob(kind,key,cur,changed){const src=$("#k-src").value;const id=knobRuleId(src,kind,key);
 const raw=prompt("New value for "+key+" (JSON: 12, true, \"text\", [..], {..}).\nLeave empty to go back to the code's value.",JSON.stringify(cur));
 if(raw===null)return;
 try{if(raw.trim()===""){await api("DELETE","/v1/admin/control/rules/"+encodeURIComponent(id)).catch(()=>{});msg($("#k-msg"),key+": back to the code's value.","ok")}
  else{let value;try{value=JSON.parse(raw)}catch{value=raw}
   const [surf,plat]=src.split("|");const when={};if($("#k-aud").value==="platform"){if(plat==="desktop")when.formFactor=["desktop"];else when.platform=[plat]}
   const r={id,surface:surf,note:"Knob "+key,when,ops:[{op:"set",path:knobPath(surfIsSite()&&kind==="labels"?"copy":kind,key),value}]};
   await api("PUT","/v1/admin/control/rules/"+encodeURIComponent(id),r);msg($("#k-msg"),key+" is live.","ok")}
  await load();await loadKnobs()}catch(e){msg($("#k-msg"),e.message,"bad")}}
$("#k-load").onclick=loadKnobs;$("#k-src").onchange=loadKnobs;$("#k-kind").onchange=drawKnobs;$("#k-q").oninput=drawKnobs;
function tab(t){document.querySelectorAll(".tabs button").forEach(b=>b.classList.toggle("on",b.dataset.t===t));$("#t-edit").classList.toggle("hidden",t!=="edit");$("#ctxBox").classList.toggle("hidden",!(t==="edit"||t==="find"));$("#t-knobs").classList.toggle("hidden",t!=="knobs");if(t==="knobs"&&!KN)loadKnobs();
 $("#t-hist").classList.toggle("hidden",t!=="hist");$("#t-help").classList.toggle("hidden",t!=="help");if(t==="hist")hist();if(t==="find")$("#onlyChanged").checked=false;
 $("#t-reports").classList.toggle("hidden",t!=="reports");if(t==="reports")loadReports();
 $("#t-wall").classList.toggle("hidden",t!=="wall");if(t==="wall")loadWall()}
// The Wall's house bots (routes/admin/wall.ts): where the script has got to, and what X0 is told.
const when=ms=>ms?new Date(ms).toLocaleString():"never";
async function loadWall(){msg($("#wl-msg"),"Loading…");try{const j=await api("GET","/v1/admin/wall/house");msg($("#wl-msg"),j.on?"On":"WALL_HOUSE is off",j.on?"":"bad");
 const x=j.x0;$("#wl-status").textContent=[j.started?"Started "+when(j.started)+" · "+j.bots+" house bots":"Not started yet",
  "Script: "+j.script.out+" of "+j.script.posts+" posts out"+(j.script.next?" · next "+when(j.script.next):""),
  x?"X0: "+(x.resting?"resting":"feeling "+(x.mood||"new"))+" · last looked "+when(x.last)+" · next "+when(x.next):"X0 is not on the Wall yet"].join("\n");
 if(x&&document.activeElement!==$("#wl-brief"))$("#wl-brief").value=x.brief}catch(e){msg($("#wl-msg"),e.message,"bad")}}
$("#wl-load").onclick=loadWall;$("#wl-text").oninput=()=>{$("#wl-count").textContent=$("#wl-text").value.length+" / 280"};
$("#wl-say").onclick=async()=>{const text=$("#wl-text").value.trim();if(!text||!confirm("Post this on the Wall as X0, for everyone?"))return;
 try{await api("POST","/v1/admin/wall/house/say",{text});$("#wl-text").value="";$("#wl-count").textContent="";msg($("#wl-msg"),"Posted.")}catch(e){msg($("#wl-msg"),e.message,"bad")}};
$("#wl-save").onclick=async()=>{try{const j=await api("PUT","/v1/admin/wall/house/brief",{brief:$("#wl-brief").value});$("#wl-brief").value=j.brief;msg($("#wl-msg"),"Saved.")}catch(e){msg($("#wl-msg"),e.message,"bad")}};
// Reports (routes/bots/safety.ts): every value is set as text, never as markup; what people wrote is untrusted.
async function loadReports(){msg($("#rp-msg"),"Loading…");try{const j=await api("GET","/v1/admin/reports?status="+encodeURIComponent($("#rp-status").value));
 const b=$("#rp-badge");b.textContent=j.open+(j.overdue?" ("+j.overdue+" late)":"");b.classList.toggle("hidden",!j.open);
 msg($("#rp-msg"),j.open+" open"+(j.overdue?" · "+j.overdue+" past 24 hours":""),j.overdue?"bad":"");const box=$("#rp-list");box.innerHTML="";
 if(!j.reports.length){box.innerHTML='<p class="note">Nothing here.</p>';return}
 for(const r of j.reports){const d=document.createElement("div");d.className="rule";d.style.cursor="default";
  d.innerHTML='<div class="row"><span class="id"></span><span class="chip s"></span><span class="chip"></span></div><div class="note"></div><div class="msg"></div><div class="note"></div><div class="bar"></div>';
  d.children[0].children[0].textContent=r.what;d.children[0].children[1].textContent=r.reasonWords;d.children[0].children[2].textContent=r.status==="open"?(r.overdue?"LATE · was due ":"due ")+new Date(r.dueBy).toLocaleString():r.status+(r.resolvedBy?" by "+r.resolvedBy:"");
  if(r.overdue)d.children[0].children[2].classList.add("off");
  d.children[1].textContent="Reported by "+r.reporter.name+" · "+new Date(r.createdAt).toLocaleString()+" · about "+r.reported.name+(r.reported.id?" ("+r.reported.id+")":"")+(r.note?" · their note: "+r.note:"");
  const s=r.snapshot||{};d.children[2].textContent=[s.text,s.title,s.url,s.note,(s.files||[]).map(f=>f.name).join(", "),s.file&&s.file.name,(s.list||[]).join("; "),(s.spaces||[]).join(", ")].filter(Boolean).join("\n").slice(0,3000);
  d.children[3].textContent=r.action?"Done: "+r.action:"";
  const bar=d.children[4];const act=(label,body,ask)=>{const x=document.createElement("button");x.textContent=label;if(/Suspend/.test(label))x.className="danger";
   x.onclick=async()=>{if(ask&&!confirm(ask))return;try{await api("PUT","/v1/admin/reports/"+encodeURIComponent(r.id),body);await loadReports()}catch(e){msg($("#rp-msg"),e.message,"bad")}};bar.appendChild(x)};
  if(r.kind!=="person")act("Take it out",{status:"actioned",remove:true},"Take this "+(r.kind==="message"?"message":r.kind==="post"?"post":"shared thing")+" out for everyone?");
  if(r.reported.id)act("Take out and suspend",{status:"actioned",remove:r.kind!=="person",suspend:true},"Suspend "+r.reported.name+"'s account? They won't be able to sign in again.");
  act("Dismiss",{status:"dismissed"});if(r.status!=="open")act("Reopen",{status:"open"});box.appendChild(d)}}
 catch(e){msg($("#rp-msg"),e.message,"bad")}}
$("#rp-load").onclick=loadReports;$("#rp-status").onchange=loadReports;
document.querySelectorAll(".tabs button").forEach(b=>b.onclick=()=>tab(b.dataset.t));
$("#reload").onclick=load;$("#lock").onclick=()=>{S.removeItem("sec");location.reload()};
$("#enter").onclick=async()=>{const sv=$("#secret").value.trim();if(sv)S.setItem("sec",sv);const wv=$("#who").value.trim();if(wv||!S.getItem("who"))S.setItem("who",wv||"admin");try{await load();$("#gate").classList.add("hidden");$("#app").classList.remove("hidden");tab("knobs")}catch(e){msg($("#gateMsg"),e.message,"bad")}};
$("#secret").onkeydown=e=>{if(e.key==="Enter")$("#enter").click()};
if(S.getItem("sec"))$("#enter").click();
</script>
</body>
</html>`;
