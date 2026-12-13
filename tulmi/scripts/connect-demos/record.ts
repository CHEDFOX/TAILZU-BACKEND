/**
 * RECORD A REVIEW VIDEO: the X0 Bot desktop app's own window (TAILZU-DESKTOP src/app/app.html and its renderer), drawn by
 * Chromium against a backend, driven the way a person would, recorded, then composed into an MP4 with the address bar and
 * captions (compose.ts). The board (storyboards.ts) says which apps and what is typed.
 *
 * For each app: Settings → Connected apps → Connect → the vendor's own sign-in page (with our client ID in the address bar) →
 * back in X0 Bot, the app shows as connected → in the chat, each shot is typed, answered, and a write is approved on camera.
 *
 * REAL (for the review):
 *   npx tsx scripts/connect-demos/record.ts --board google --base https://api.x0bot.com
 * A browser window opens. Sign in to X0 Bot with the demo account the first time it asks (that part is cut from the video),
 * then, on each vendor page, sign in and press Allow / Continue yourself: the recorder waits for you, and carries on once the
 * vendor sends you back. The server must have the vendor's client keys and the app in CONNECTORS_ENABLED_IDS (DEPLOY.md).
 *
 * REHEARSAL (anywhere, no keys):
 *   npx tsx scripts/connect-demos/record.ts --board google --rehearsal
 * Starts a local backend with the vendor and the model stood in for (rehearsal/standin.mjs), and records only the apps whose
 * every shot has rehearsal data. Every frame says REHEARSAL. Never send one to a vendor.
 *
 * Options: --only gmail,google-drive   --out <dir>   --desk <TAILZU-DESKTOP>   --headless (real mode is headed by default)
 * Env: X0_TOKEN (a session for --base, to skip signing in), PW_ROOT (where playwright is, default: the global install).
 */
import fs from "node:fs";
import path from "node:path";
import { spawn, execSync, type ChildProcess } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";
import { board as boardOf, type Board, type Shot } from "./storyboards.js";
import { CATALOG } from "../../src/connectors/catalog.js";
import { compose, type Mark } from "./compose.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const tulmi = path.resolve(here, "..", "..");

// ------------------------------------------------------------------ options
const argv = process.argv.slice(2);
const opt = (name: string): string | undefined => { const i = argv.indexOf(`--${name}`); return i >= 0 ? argv[i + 1] : undefined; };
const flag = (name: string): boolean => argv.includes(`--${name}`);
const rehearsal = flag("rehearsal");
const B = boardOf(opt("board") ?? "");
if (!B) { console.error(`--board is one of the storyboards' ids (storyboards.ts), e.g. --board google`); process.exit(2); }
const board: Board = B;
const base = (opt("base") ?? (rehearsal ? "http://127.0.0.1:8787" : "")).replace(/\/$/, "");
if (!base) { console.error("--base is the X0 Bot server to record against, e.g. --base https://api.x0bot.com"); process.exit(2); }
const desk = path.resolve(opt("desk") ?? path.join(tulmi, "..", "..", "TAILZU-DESKTOP"));
const appHtml = path.join(desk, "src", "app", "app.html");
if (!fs.existsSync(appHtml)) { console.error(`No desktop app at ${desk} (pass --desk <TAILZU-DESKTOP checkout>)`); process.exit(2); }
const only = opt("only")?.split(",").map((s) => s.trim()).filter(Boolean);
const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
const out = path.resolve(opt("out") ?? path.join(here, "out", `${board.id}-${rehearsal ? "rehearsal" : "real"}-${stamp}`));
fs.mkdirSync(out, { recursive: true });

const parts = board.apps
  .filter((a) => !only || only.includes(a.app))
  .filter((a) => !rehearsal || a.shots.every((s) => s.rehearsal));
if (!parts.length) { console.error(rehearsal ? "No app on this board has rehearsal data for every shot." : "No app matches --only."); process.exit(2); }
const defOf = (id: string) => CATALOG.find((c) => c.id === id);
for (const p of parts) if (!defOf(p.app)) { console.error(`${p.app} is not in the catalog`); process.exit(2); }

const pwRoot = process.env.PW_ROOT || execSync("npm root -g").toString().trim();
/* Playwright is not one of this server's dependencies (the recorder runs where it is installed), so its types are not here
 * either: the little this script uses is typed loosely. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Pw = any;
const { chromium } = createRequire(path.join(pwRoot, "/"))("playwright") as { chromium: { launch(o: Record<string, unknown>): Promise<Pw> } };

// ------------------------------------------------------------------ the rehearsal's own backend
let server: ChildProcess | undefined;
async function startRehearsalServer(): Promise<void> {
  const file = path.join(out, "rehearsal.json");
  fs.writeFileSync(file, JSON.stringify({
    ...board.rehearsal,
    asks: parts.flatMap((p) => p.shots.map((s) => ({ say: s.say, app: p.app, ...s.rehearsal }))),
  }, null, 2));
  const oauth: Record<string, unknown> = {}, api: Record<string, unknown> = {};
  for (const p of parts) {
    const d = defOf(p.app)!;
    if ((d.kind ?? "mcp") === "mcp" && d.preRegistered) oauth[d.id] = { client_id: "rehearsal-client.apps.googleusercontent.com", client_secret: "rehearsal", issuer: "https://accounts.google.com" };
    if (d.kind === "native" && d.provider === "api") api[d.id] = { client_id: `rehearsal-${d.id}`, client_secret: "rehearsal" };
  }
  const env = {
    ...process.env,
    NODE_ENV: "development", DEV_SKIP_AUTH: "true", PORT: new URL(base).port || "8787", HOST: "127.0.0.1",
    OPENROUTER_API_KEY: "rehearsal", OPENAI_API_KEY: "rehearsal", STT_PROVIDER: "openai",
    BOTS: "true", FRONT_DOOR: "true", CONNECTORS: "true", CONNECTOR_TOKEN_KEY: randomBytes(32).toString("base64"),
    CONNECTORS_ENABLED_IDS: parts.map((p) => p.app).join(","),
    CONNECTOR_REDIRECT_URL: `${base}/v1/connectors/callback`, CONNECTOR_CLIENT_METADATA_URL: "",
    CONNECTOR_OAUTH_CLIENTS: JSON.stringify(oauth), CONNECTOR_API_CLIENTS: JSON.stringify(api),
    REHEARSAL_FILE: file, STANDIN_LOG: path.join(out, "standin.log"),
  };
  const log = fs.openSync(path.join(out, "server.log"), "w");
  // Its own process group, so stopping it stops npx's children too.
  server = spawn("npx", ["tsx", "--import", path.join(here, "rehearsal", "standin.mjs"), "src/server.ts"], { cwd: tulmi, env, stdio: ["ignore", log, log], detached: true });
  for (let i = 0; i < 90; i++) {
    if (await fetch(`${base}/v1/connectors`, { headers: { authorization: "Bearer dev" } }).then((r) => r.ok).catch(() => false)) return;
    if (server.exitCode !== null) break;
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(`The rehearsal backend did not start: ${path.join(out, "server.log")}`);
}

// ------------------------------------------------------------------ the bridge
const BRIDGE = `(() => {
  const base = __BASE__, token = __TOKEN__, KEY = "connectDemo.session";
  const saved = () => { try { return JSON.parse(localStorage.getItem(KEY) || "null"); } catch { return null; } };
  try { if (token && !saved()) localStorage.setItem(KEY, JSON.stringify({ accessToken: token, access_token: token, expiresAt: Date.now() + 36e5 })); } catch {}
  const env = async () => ({ baseUrl: base, session: saved(), appVersion: "0.3.12", platform: "darwin", hotkey: "⌘ ⇧ Space", launchCount: 9 });
  const local = { pill: true, pauseFlush: true, autoStart: false, live: false, tap: true, tapKeys: ["Ctrl", "Alt"], hotkey: "⌘+Shift+Space", hold: false };
  const noop = () => {};
  const own = {
    env, config: async () => local, session: async () => saved(), renewSession: async () => saved(),
    setSession: async (v) => { if (v) localStorage.setItem(KEY, JSON.stringify(v)); else localStorage.removeItem(KEY); return v; },
    openExternal: (u) => window.__demoOpen(String(u)),
  };
  window.tailzuApp = new Proxy(own, { get: (o, k) => k in o ? o[k] : (typeof k === "string" && k.startsWith("on") ? noop : async () => null) });
  window.tailzu = new Proxy({}, { get: () => noop });
})();`;

// ------------------------------------------------------------------ recording
const marks: Mark[] = [];
let t0 = 0;
const now = () => (Date.now() - t0) / 1000;
const mark = (m: Omit<Mark, "t">) => { marks.push({ t: now(), ...m }); };
const caption = (text: string) => { console.log("  ›", text); mark({ kind: "caption", text }); };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

let browser: Pw | undefined;
async function main(): Promise<void> {
  if (rehearsal) await startRehearsalServer();
  browser = await chromium.launch({
    headless: rehearsal || flag("headless"),
    args: ["--disable-web-security", "--allow-file-access-from-files"],
  });
  const ctx = await browser.newContext({
    viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, colorScheme: "light",
    recordVideo: { dir: out, size: { width: 1280, height: 800 } },
  });
  // The desktop app's bridge (the Electron preload), stood in for: the server's address, the session (kept in this
  // window's storage, so a sign-in survives the trips to the vendor and back), and opening a link (the vendor's sign-in
  // page), which here opens in this same window so it is in the video.
  // Plain text, not a function: tsx would add helpers to a function that the page does not have.
  await ctx.addInitScript(BRIDGE.replace("__BASE__", JSON.stringify(base)).replace("__TOKEN__", JSON.stringify(rehearsal ? "dev" : process.env.X0_TOKEN ?? "")));

  // The app's icons come from the live server; a rehearsal shows this checkout's own (the ones the next deploy serves).
  if (rehearsal) {
    await ctx.route("https://api.x0bot.com/icons/**", async (r: Pw) => r.fulfill({ response: await r.fetch({ url: r.request().url().replace("https://api.x0bot.com", base) }) }));
    // The vendor's sign-in page, from the stand-in.
    for (const host of Object.keys(board.rehearsal?.vendors ?? {})) {
      await ctx.route(`https://${host}/**`, async (r: Pw) => {
        const u = new URL(r.request().url());
        r.fulfill({ response: await r.fetch({ url: `http://127.0.0.1:${process.env.STANDIN_PORT || 8790}/${u.host}${u.pathname}${u.search}` }) });
      });
    }
  }

  let opened: string | null = null;
  await ctx.exposeFunction("__demoOpen", (u: string) => { opened = u; });
  const page = await ctx.newPage();
  t0 = Date.now();
  page.on("pageerror", (e: Error) => console.error("  page:", e.message));
  page.on("framenavigated", (f: Pw) => {
    if (f !== page.mainFrame()) return;
    const u = f.url();
    mark({ kind: "url", text: u.startsWith("file:") ? "X0 Bot · desktop app" : u.startsWith("about:") ? "" : u });
  });

  const view = page.locator("#view");
  const openApp = async () => {
    await page.goto("file://" + appHtml);
    await page.waitForSelector("#view *", { timeout: 30_000 });
    await sleep(1200);
    await signedIn();
    const agree = page.getByText("Agree", { exact: true });
    if (await agree.isVisible().catch(() => false)) { caption("The person agrees to X0 Bot's terms and privacy policy first."); await sleep(1500); await agree.click(); await sleep(1200); }
  };
  // Real mode, first time: X0 Bot's own sign-in. Not part of what the reviewer needs: cut from the video.
  const signedIn = async () => {
    const settings = page.getByText("Settings", { exact: true }).filter({ visible: true });
    if (await settings.count()) return;
    if (rehearsal) throw new Error("The window is not signed in");
    mark({ kind: "cut-start" });
    console.log("  Sign in to X0 Bot in the window (this part is cut from the video)…");
    await settings.first().waitFor({ timeout: 10 * 60_000 });
    mark({ kind: "cut-end" });
    await sleep(1200);
  };
  const toSettings = async () => {
    await page.getByText("Settings", { exact: true }).filter({ visible: true }).last().click();
    await sleep(1500);
  };
  const tileOf = async (name: string) => {
    const find = () => view.locator("*").filter({ has: page.getByText(name, { exact: true }) }).filter({ has: page.getByText(/^(Connect|Connected|Reconnect|Manage|Remove)$/) }).last();
    let tile = find();
    if (!(await tile.count())) {
      // More apps than the card shows: the App-environment page has them all.
      await view.getByText("App-environment", { exact: true }).click();
      await sleep(1500);
      tile = find();
    }
    await tile.scrollIntoViewIfNeeded();
    await sleep(400);
    return tile;
  };
  const typeAndWait = async (shot: Shot) => {
    const box = page.locator("textarea, input[type=text], [contenteditable=true]").filter({ visible: true }).last();
    await box.click();
    await sleep(300);
    await box.pressSequentially(shot.say, { delay: 45 });
    await sleep(500);
    const before = await view.innerText();
    await page.keyboard.press("Enter");
    // The answer: the window changes, then holds still.
    let last = before, still = 0;
    for (let i = 0; i < 240 && still < 6; i++) {
      await sleep(500);
      const t = await view.innerText().catch(() => last);
      still = t !== before && t === last && !/Thinking|Working on it|…$/m.test(t.slice(-200)) ? still + 1 : 0;
      last = t;
    }
    await sleep(1800);
  };
  const approve = async (label: string) => {
    let b = view.getByRole("button", { name: label, exact: true }).filter({ visible: true }).last();
    if (!(await b.count())) b = view.getByText(new RegExp(`^(${label}|Yes, do it|Approve|Allow)$`)).filter({ visible: true }).last();
    if (!(await b.count())) { console.warn(`  ! no "${label}" button on the answer`); return; }
    caption(`The person checks exactly what will happen, then approves it. X0 Bot never writes without this.`);
    await sleep(2200);
    await b.click();
    await sleep(3500);
  };

  // ---------------------------------------------------------------- the video
  await page.setContent(titleCard());
  mark({ kind: "url", text: "" });
  await sleep(6500);

  for (const part of parts) {
    const def = defOf(part.app)!;
    console.log(`${def.name}:`);
    await openApp();
    await toSettings();
    caption(`Connecting ${def.name}. The person opens Settings → Connected apps and presses Connect.`);
    const tile = await tileOf(def.name);
    await sleep(1500);
    opened = null;
    await tile.getByText("Connect", { exact: true }).click();
    for (let i = 0; i < 40 && !opened; i++) await sleep(250);
    if (!opened) throw new Error(`${def.name}: Connect opened no sign-in page`);
    const signIn = new URL(opened);
    const clientId = signIn.searchParams.get("client_id") ?? signIn.searchParams.get("client_key") ?? "";
    await page.goto(signIn.toString());
    caption(`${board.vendor}'s own sign-in page${clientId ? `, for X0 Bot's client ${clientId}` : ""}. It lists exactly what X0 Bot asks for.`);
    const callback = `${base}/v1/connectors/callback`;
    if (rehearsal) {
      await sleep(5000);
      await page.locator("#allow").click();
    } else {
      console.log(`  Sign in on ${signIn.host} and allow. Waiting…`);
    }
    await page.waitForURL((u: URL) => u.toString().startsWith(callback), { timeout: 10 * 60_000 });
    caption(`${board.vendor} sends the person back to X0 Bot: ${def.name} is connected.`);
    await sleep(3000);
    await openApp();
    await toSettings();
    await tileOf(def.name);
    caption(`${def.name} now shows as connected in X0 Bot. The person can remove it here at any time, which deletes the keys X0 Bot holds.`);
    await sleep(3500);

    await page.getByText("Xobe", { exact: true }).filter({ visible: true }).first().click();
    await sleep(1500);
    for (const shot of part.shots) {
      caption(shot.shows);
      await typeAndWait(shot);
      if (shot.approve) await approve(shot.approve);
    }
  }
  await page.setContent(endCard());
  mark({ kind: "url", text: "" });
  mark({ kind: "caption", text: "" });
  await sleep(6000);

  const video = page.video();
  await ctx.close();
  await browser.close();
  const raw = video ? await video.path() : "";
  fs.writeFileSync(path.join(out, "timeline.json"), JSON.stringify({ board: board.id, rehearsal, marks }, null, 2));
  const mp4 = path.join(out, `${board.id}${rehearsal ? "-REHEARSAL" : ""}.mp4`);
  compose({ input: raw, marks, out: mp4, rehearsal, fonts: path.join(tulmi, "fonts") });
  console.log(`\n${mp4}`);
}

// ------------------------------------------------------------------ the cards
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const CARD_CSS = `body{margin:0;height:100vh;display:grid;place-items:center;background:#0e0f12;color:#f4f4f5;font:18px/1.5 -apple-system,system-ui,sans-serif}
.c{width:1040px}h1{font-size:40px;margin:0 0 6px;letter-spacing:-.01em}.s{color:#a1a1aa;margin-bottom:26px}
table{border-collapse:collapse;width:100%;font-size:15px}td{padding:7px 10px;border-top:1px solid #27272a;vertical-align:top}td:first-child{white-space:nowrap;color:#e4e4e7;width:190px}
code{color:#a5b4fc;font-size:13px}.r{margin-top:18px;color:#f87171;font-weight:600}`;
function titleCard(): string {
  const rows = parts.map((p) => {
    const d = defOf(p.app)!;
    const uses = [...new Set(p.shots.flatMap((s) => s.uses))];
    return `<tr><td>${esc(d.name)}</td><td>${uses.map((u) => `<code>${esc(u)}</code>`).join(" · ")}</td></tr>`;
  }).join("");
  return `<!doctype html><meta charset="utf-8"><title>X0 Bot</title><style>${CARD_CSS}</style><div class="c">
<h1>X0 Bot × ${esc(board.vendor)}</h1><div class="s">How X0 Bot signs a person in to ${esc(board.vendor)} and uses each permission it asks for. Recorded ${new Date().toISOString().slice(0, 10)} in the X0 Bot desktop app.</div>
<table>${rows}</table>${rehearsal ? `<div class="r">REHEARSAL: ${esc(board.vendor)}'s pages and the AI model are stand-ins. Not for submission.</div>` : ""}</div>`;
}
function endCard(): string {
  return `<!doctype html><meta charset="utf-8"><title>X0 Bot</title><style>${CARD_CSS}</style><div class="c">
<h1>That is everything X0 Bot does with ${esc(board.vendor)}</h1>
<div class="s">X0 Bot reads only when the person asks, and asks them before anything is written or sent.${board.id === "google"
    // The privacy policy's own words (section 11.5): say no more than it does.
    ? " Google data is used only to do what the person asked: never sold, never used for advertising, and not used to create, train or improve AI models (Google API Services User Data Policy, Limited Use)."
    : ""}<br>
Privacy policy: https://x0bot.com/privacy · Delete your data: https://x0bot.com/delete-account · Support: support@x0bot.com</div></div>`;
}

main().catch((err) => { console.error(err); process.exitCode = 1; }).finally(async () => { await browser?.close().catch(() => {}); if (server?.pid) { try { process.kill(-server.pid, "SIGTERM"); } catch { /* already gone */ } } });
