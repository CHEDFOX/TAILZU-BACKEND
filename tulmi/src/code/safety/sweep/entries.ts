/**
 * THE DOORS OF A PROGRAM: every place somebody outside it can get in by (docs/code-safety.md), and whether the file itself asks who comes.
 *
 * The routes are what the brain's own reader finds (project/symbols.ts), read here from the text at the commit that is checked. Around them stand the doors
 * that reader has no need of: what a file is by where it sits, server actions, sockets, messages inside a desktop app, workers, functions in a cloud, jobs
 * and queues, a phone's links.
 *
 * `guarded` is said of the file alone: "yes" when a word that guards stands on the door, in it, or in front of all of the file's doors; "no" when there is
 * none; "unknown" when something stands in front of it whose name says nothing. A guard in another file is for a reader to find (card.ts), so an
 * unguarded door is a lead and never a finding.
 */
import { cutTo, sound } from "../text.js";
import { baseName, dirName } from "../../project/lang.js";
import { lineAt, lineStarts } from "../../project/symbolkit.js";
import type { EntryPoint, FileKind, SafetyFile } from "../types.js";
import { langOf } from "./lines.js";
import { readBy, type Readable } from "./parsers.js";
import { GO, JS, JVM, NET, PHP, PY, RB, RUST, SWIFT } from "./rule.js";

type Entry = Omit<EntryPoint, "path">;
type Kind = Entry["kind"];

const SCRIPT = [...JS];
/** Languages whose doors are known here. A program in any other can have doors nobody saw, so nothing is said to be absent while one is there. */
const KNOWN: ReadonlySet<string> = new Set([...JS, ...PY, ...GO, ...RB, ...PHP, ...JVM, ...NET, ...SWIFT, ...RUST, "Dart", "Shell", "SQL", "CSS", "SCSS", "Sass", "Less", "Stylus", "Handlebars", "Jinja"]);
export const knownLang = (path: string): boolean => KNOWN.has(langOf(path));

/** Doors a row holds of one file, and doors looked at in one. More than either are counted. */
const ENTRIES_MAX = 20;
const SEEN_MAX = 400;

/** `whole`: the file as such is the door, once, and only when nothing else in it is one that is asked for by address. */
interface Door { kind: Kind; langs: readonly string[]; re: RegExp; where?: RegExp; at?: (path: string) => boolean; name?: string; whole?: true }

/** Doors by how they are written. A capture is the name. */
const DOORS: readonly Door[] = [
  { kind: "http", langs: SCRIPT, re: /\b(?:app|router|server|api|fastify|\w{1,30}Router)\.(?:get|post|put|patch|delete|del|all)\((?!\s{0,9}(?:["'`]))\s{0,9}([A-Za-z_$][\w$.]{0,60}|\/\^?[^,\n]{1,80}|\[[^\]\n]{1,80}\])\s{0,9},/g },
  { kind: "rpc", langs: SCRIPT, re: /\b(\w{1,60})\s{0,3}:\s{0,3}(?:\w{1,40}\.)?(?:\w{0,40}[pP]rocedure)\b/g },
  { kind: "rpc", langs: SCRIPT, re: /\b(Query|Mutation|Subscription)\s{0,3}:\s{0,3}\{/g, where: /resolvers?|graphql|gql/i },
  { kind: "rpc", langs: [...SCRIPT, ...JVM], re: /@(?:Query|Mutation|Subscription|QueryMapping|MutationMapping|MessageMapping)\([^)\n]{0,120}\)\s{0,40}(?:(?:public|async)\s{1,5}){0,2}(?:[\w<>[\]]{1,60}\s{1,5})?(\w{1,60})/g },
  { kind: "rpc", langs: SCRIPT, re: /\b(?:socket|io|client|ws|nsp|namespace)\.on\(\s{0,9}["'`](?!(?:connect|disconnect|disconnecting|error|close|end|data|timeout|open|drain|ready|connect_error|reconnect|lookup)["'`])([\w:.\/-]{1,80})["'`]/g, where: /socket\.io|\bws\b|WebSocket|\bio\(/ },
  { kind: "rpc", langs: SCRIPT, re: /\bnew\s{1,9}(WebSocketServer|WebSocket\.Server)\(|@SubscribeMessage\(\s{0,3}["'`]([^"'`\n]{1,80})/g },
  { kind: "ipc", langs: SCRIPT, re: /\bipcMain\.(?:on|once|handle|handleOnce)\(\s{0,9}["'`]?([\w:.\/-]{1,80})/g },
  { kind: "ipc", langs: SCRIPT, re: /\bchrome\.runtime\.(onMessageExternal|onConnectExternal|onMessage)\b/g },
  { kind: "ipc", langs: RUST, re: /#\[tauri::command[^\]\n]{0,60}\]\s{0,40}(?:pub\s{1,5})?(?:async\s{1,5})?fn\s{1,5}(\w{1,80})/g },
  { kind: "queue", langs: SCRIPT, re: /@(?:MessagePattern|EventPattern|Process|Processor)\(\s{0,9}["'`{]?([^"'`)\n]{0,80})|\bnew\s{1,5}Worker\(\s{0,9}["'`]([\w:.\/-]{1,80})["'`]\s{0,9},\s{0,9}(?:async|\(|\w)|\bchannel\.consume\(\s{0,9}["'`]?([\w:.\/-]{1,80})|\bconsumer\.run\(|\b(?:onDocument\w{4,20}|onMessagePublished|onObjectFinalized|onValue\w{5,10})\(/g, where: /bull|amqp|kafka|nestjs|firebase|queue/i },
  { kind: "http", langs: SCRIPT, re: /\b(?:functions\.)?(?:https\.)?(onRequest|onCall)\(/g, where: /firebase-functions/ },
  { kind: "cron", langs: SCRIPT, re: /\bcron\.schedule\(\s{0,9}["'`]([^"'`\n]{1,60})|\bnew\s{1,5}CronJob\(|@Cron\(\s{0,9}["'`]?([^"'`)\n]{0,60})|\bpubsub\.schedule\(|\bonSchedule\(|\bscheduleJob\(/g },
  // Cloudflare Workers, Deno, and the clouds' own functions.
  { kind: "http", langs: SCRIPT, name: "fetch", re: /\bexport\s{1,9}default\s{0,9}\{[^}]{0,400}?\bfetch\s{0,3}[(:,]|\baddEventListener\(\s{0,3}["']fetch["']|\bDeno\.serve\(|\bBun\.serve\(|\bhttps?\.createServer\(\s{0,9}(?:async\s{0,3})?(?:\(|function|\w)/g },
  { kind: "http", langs: SCRIPT, name: "fetch", re: /(?<![\w.$])serve\(\s{0,9}(?:async\s{0,3})?(?:\(|function|\w)/g, at: (p) => /(?:^|\/)supabase\/functions\//.test(p) },
  { kind: "queue", langs: SCRIPT, name: "queue", re: /^\s{0,9}(?:async\s{1,5})?queue\s{0,3}\(\s{0,3}\w{1,30}\s{0,3}(?::[^,)\n]{1,80})?,/gm, where: /export\s{1,9}default/ },
  { kind: "cron", langs: SCRIPT, name: "scheduled", re: /^\s{0,9}(?:async\s{1,5})?scheduled\s{0,3}\(\s{0,3}\w{1,30}\s{0,3}(?::[^,)\n]{1,80})?,/gm, where: /export\s{1,9}default/ },
  { kind: "http", langs: SCRIPT, name: "handler", re: /\bexport\s{1,5}(?:const|async\s{1,5}function|function)\s{1,5}handler\b|\b(?:module\.)?exports\.handler\s{0,3}=/g },
  { kind: "http", langs: PY, re: /^def\s{1,5}((?:lambda_)?handler)\s{0,3}\(\s{0,3}event\b/gm },
  { kind: "http", langs: PY, re: /^(?:async\s{1,5})?def\s{1,5}(\w{1,80})\(\s{0,3}(?:request|req)\b/gm, where: /django|functions_framework|azure\.functions|starlette/ },
  { kind: "http", langs: PY, re: /^class\s{1,5}(\w{1,80})\([^)\n]{0,160}\b(?:APIView|ViewSet|ModelViewSet|GenericAPIView|\w{0,30}View|RequestHandler|Resource|MethodView)\b/gm },
  { kind: "http", langs: PY, re: /\b(?:add_url_rule|add_get|add_post|add_put|add_delete|add_route|add_api_route)\(\s{0,9}["']([^"'\n]{1,160})|\b(?:Route|web\.(?:get|post|put|delete))\(\s{0,9}["']([^"'\n]{1,160})/g },
  { kind: "rpc", langs: PY, re: /^\s{0,9}(?:async\s{1,5})?def\s{1,5}(\w{1,60})\(\s{0,3}self\s{0,3},\s{0,3}request\s{0,3},\s{0,3}context\b/gm },
  { kind: "queue", langs: PY, re: /^@(?:\w{1,30}\.task|shared_task|\w{1,30}\.on_message|dramatiq\.actor)\b|\bbasic_consume\(/gm },
  { kind: "cron", langs: PY, re: /\bschedule\.every\(|\badd_job\(|@\w{1,30}\.scheduled_job\(/g },
  { kind: "cli", langs: PY, name: "command line", re: /\bargparse\.ArgumentParser\(|^@(?:click|\w{1,30})\.command\(|\bsys\.argv\b/gm },
  { kind: "http", langs: GO, re: /\bfunc\s{1,5}(?:\([^)\n]{1,80}\)\s{1,5})?(\w{1,80})\(\s{0,3}\w{0,20}\s{0,3}http\.ResponseWriter\b/g },
  { kind: "http", langs: GO, re: /\bfunc\s{1,5}(?:\([^)\n]{1,80}\)\s{1,5})?(\w{1,80})\(\s{0,3}\w{1,20}\s{1,3}(?:\*gin\.Context|echo\.Context|\*fiber\.Ctx)\s{0,3}\)/g },
  { kind: "http", langs: GO, name: "handler", re: /\blambda\.Start\(/g },
  { kind: "rpc", langs: GO, re: /\bpb\.Register(\w{1,60})Server\(/g },
  { kind: "queue", langs: GO, re: /\.(?:Consume|Subscribe|QueueSubscribe)\(\s{0,9}["`]([^"`\n]{1,80})/g },
  { kind: "cli", langs: GO, name: "command line", re: /\bflag\.Parse\(\)|\bos\.Args\b|\bcobra\.Command\{/g },
  { kind: "http", langs: RB, re: /^\s{0,12}class\s{1,5}([\w:]{1,80})\s{0,3}<\s{0,3}(?:\w{1,40}::)?(?:ApplicationController|ActionController::\w{3,6}|\w{0,40}BaseController|\w{0,40}ApiController)\b/gm },
  { kind: "queue", langs: RB, re: /^\s{0,12}class\s{1,5}([\w:]{1,80})\s{0,3}<\s{0,3}(?:ApplicationJob|ActiveJob::Base)|\binclude\s{1,5}Sidekiq::(?:Worker|Job)\b/gm },
  { kind: "http", langs: PHP, re: /\bclass\s{1,5}(\w{1,80})\s{1,5}extends\s{1,5}\\?(?:\w{0,40}Controller|AbstractController)\b|\bregister_rest_route\(\s{0,9}["']([^"'\n]{1,120})|#\[Route\(\s{0,9}(?:path:\s{0,3})?["']([^"'\n]{1,120})|\badd_action\(\s{0,9}["'](wp_ajax_\w{1,80})/g },
  // A script a web server runs by its own name: whatever reads what was sent is asked for by the file's address.
  { kind: "http", langs: PHP, whole: true, re: /\$_(?:GET|POST|REQUEST|COOKIE|FILES)\b|\bphp:\/\/input\b|\bfilter_input(?:_array)?\(\s{0,9}INPUT_|\$HTTP_(?:GET|POST|COOKIE|RAW_POST)_\w{4,5}|\$_SERVER\[\s{0,3}["'](?:HTTP_|REQUEST_URI|QUERY_STRING|PATH_INFO|PHP_SELF)|\bgetallheaders\(/g },
  { kind: "http", langs: [...PY, ...RB, "Shell"], whole: true, re: /\bcgi\.FieldStorage\(|\bCGI\.new\b|\bQUERY_STRING\b|^def\s{1,5}\w{1,60}\(\s{0,3}environ\s{0,3},\s{0,3}start_response\b/gm },
  { kind: "http", langs: JVM, re: /@Path\(\s{0,3}["']([^"'\n]{0,120})|\bclass\s{1,5}(\w{1,80})\s{1,5}(?:extends\s{1,5}HttpServlet|implements\s{1,5}RequestHandler)\b|^\s{4,20}(?:get|post|put|patch|delete)\(\s{0,3}"(\/[^"\n]{0,120})"\s{0,3}\)\s{0,3}\{/gm },
  { kind: "queue", langs: JVM, re: /@(?:KafkaListener|RabbitListener|SqsListener|JmsListener|StreamListener)\(\s{0,9}([^)\n]{0,80})/g },
  { kind: "cron", langs: JVM, re: /@Scheduled\(\s{0,9}([^)\n]{0,60})/g },
  { kind: "http", langs: NET, re: /\.Map(?:Get|Post|Put|Patch|Delete)\(\s{0,9}"([^"\n]{0,120})|\[Function(?:Name)?\(\s{0,3}"([^"\n]{1,80})|\bclass\s{1,5}(\w{1,60}Controller)\b/g },
  { kind: "rpc", langs: NET, re: /\bclass\s{1,5}(\w{1,60})\s{0,3}:\s{0,3}Hub\b/g },
  { kind: "ipc", langs: SWIFT, name: "a link opened in the app", re: /\bonOpenURL\b|\bopen\s{1,3}url\s{0,3}:\s{0,3}URL\b|\bopenURLContexts\b|\bopenURL:\s{0,3}\(NSURL/g },
  { kind: "ipc", langs: JVM, name: "a link opened in the app", re: /\b(?:getIntent\(\)|intent)\??\.(?:getData\(\)|data\b)/g },
  { kind: "http", langs: SWIFT, re: /\b(?:app|routes)\.(?:get|post|put|patch|delete)\(\s{0,3}"([^"\n]{0,80})/g },
  { kind: "http", langs: RUST, re: /\.route\(\s{0,9}"([^"\n]{1,120})"/g },
  { kind: "ipc", langs: ["Dart"], name: "a link opened in the app", re: /\b(?:uriLinkStream|getInitialLink|getInitialUri|AppLinks)\b/g },
  { kind: "ipc", langs: ["XML"], re: /<(?:activity|activity-alias|service|receiver|provider)\b[^>]{0,800}\bandroid:exported=["']true["']/g },
  { kind: "ipc", langs: ["XML"], re: /<data\b[^>]{0,200}\bandroid:scheme=["'](\w[\w.+-]{0,60})["']/g },
  { kind: "cli", langs: SCRIPT, name: "command line", re: /\bprocess\.argv\b|\bDeno\.args\b|\bfrom\s{1,3}["'](?:commander|yargs|cac)["']/g },
];

const at = (starts: number[], index: number): number => lineAt(starts, index);

/** Next, SvelteKit, Remix, Astro and the clouds that make a door out of a file's place. */
function byPlace(path: string, code: string, starts: number[], add: (e: Entry) => void): void {
  if (!/\.(?:[cm]?[jt]sx?|svelte|astro|vue)$/.test(path)) return;
  const each = (re: RegExp, kind: Kind, name: (verb: string) => string): void => { for (const m of code.matchAll(re)) add({ line: at(starts, m.index), kind, name: name(m[1] ?? ""), guarded: "unknown" }); };
  const VERBS = /\bexport\s{1,5}(?:async\s{1,5}function|function|const|let)\s{1,5}(GET|POST|PUT|PATCH|DELETE)\b/g;
  const seg = (dir: string): string => `/${dir.split("/").filter((s) => s && !/^\(.*\)$/.test(s) && !s.startsWith("@")).map((s) => s.replace(/^\[+(?:\.\.\.)?(\w+)\]+$/, ":$1")).join("/")}`;
  const leaf = baseName(path);
  let m = /^(?:.*\/)?app(?:\/(.*))?\/route\.[cm]?[jt]sx?$/.exec(path) ?? (/^(?:.*\/)?app\/route\.[jt]s$/.test(path) ? ["", ""] : null);
  if (m) each(VERBS, "http", (v) => `${v} ${seg(m![1] ?? "")}`);
  m = /^(?:.*\/)?(?:pages|server)\/(api\/.+)\.[cm]?[jt]sx?$/.exec(path);
  if (m && !/\.d\.ts$/.test(path)) each(/\bexport\s{1,5}default\b/g, "http", () => seg(m![1]!.replace(/\/index$/, "").replace(/\.(?:get|post|put|patch|delete)$/, "")));
  m = /^(?:.*\/)?routes(?:\/(.*))?\/\+server\.[jt]s$/.exec(path);
  if (m) each(VERBS, "http", (v) => `${v} ${seg(m![1] ?? "")}`);
  if (/^\+(?:page|layout)\.server\.[jt]s$/.test(leaf)) each(/\bexport\s{1,5}(?:const|async\s{1,5}function)\s{1,5}(actions|load)\b/g, "action", (v) => `${v} ${seg(/routes\/(.*)$/.exec(dirName(path))?.[1] ?? "")}`);
  if (/(?:^|\/)app\/routes\//.test(path)) each(/\bexport\s{1,5}(?:const|async\s{1,5}function|function)\s{1,5}(loader|action)\b/g, "http", (v) => `${v} ${leaf.replace(/\.\w+$/, "")}`);
  if (/(?:^|\/)(?:src\/)?pages\/.+\.[jt]s$/.test(path) && !/\/api\//.test(path)) each(VERBS, "http", (v) => `${v} ${seg(/pages\/(.*)\.\w+$/.exec(path)?.[1] ?? "")}`);
  // Server actions: the whole file, or one function that says so.
  if (/^\s{0,40}["']use server["']/.test(code)) each(/\bexport\s{1,5}(?:async\s{1,5}function|const)\s{1,5}(\w{1,80})/g, "action", (v) => v);
  else each(/\basync\s{1,5}(?:function\s{1,5}(\w{1,80})\s{0,3})?\([^)]{0,300}\)\s{0,3}(?::[^{\n]{1,80})?(?:=>\s{0,3})?\{\s{0,40}["']use server["']/g, "action", (v) => v || "a server action");
  if (/(?:^|\/)supabase\/functions\/(?!_shared)[^/]+\/index\.[jt]s$/.test(path) && /\b(?:Deno\.)?serve\(/.test(code) === false) each(/\bexport\s{1,5}default\b/g, "http", () => baseName(dirName(path)));
}

// ------------------------------------------------------------- who is asked

/** Words that ask who somebody is, or refuse them. */
const GUARD = new RegExp([
  String.raw`\b(?:require|requires|required|ensure|check|assert|verify|must|enforce|protect|only)_?(?:auth\w{0,12}|session|user|current_?user|login|logged_?in|signed_?in|sign_?in|token|jwt|access|permissions?|admin\w{0,8}|api_?key|signature|webhook\w{0,12}|owner\w{0,6}|role|identity|account|member\w{0,8})\b`,
  // "getUser" reads somebody's data as often as it asks who is there: only what can mean the second counts.
  String.raw`\b(?:is|with|get|load|fetch|current|validate)_?(?:auth\w{0,12}|session|current_?user|login|logged_?in|signed_?in|admin\w{0,8}|owner\w{0,6}|identity|api_?key|token|jwt)\b`,
  String.raw`\bauthenticat\w{0,8}\b`, String.raw`\bauthoriz\w{0,8}\b`, String.raw`\bgetServerSession\b`, String.raw`\bcurrentUser\b`, String.raw`\bcurrent_user\b`, String.raw`\blogin_required\b`, String.raw`\bpermission_(?:required|classes)\b`,
  String.raw`@UseGuards\b`, String.raw`@(?:PreAuthorize|Secured|RolesAllowed)\b`, String.raw`\[Authorize\b`, String.raw`\b(?:protected|authed|admin|private|auth\w{0,8}|user)Procedure\b`, String.raw`\bauth\(\)`, String.raw`\bauth\.(?:api|uid|getUser|getSession|protect|user)\b`,
  String.raw`\bclerkMiddleware\b`, String.raw`\bjwtVerify\b`, String.raw`\bjwt\.verify\b`, String.raw`\bverifyIdToken\b`, String.raw`\bconstructEvent\w{0,6}\b`, String.raw`\btimingSafeEqual\b`, String.raw`\bcompare_digest\b`, String.raw`\bhash_equals\b`,
  String.raw`\b(?:req|request|ctx|c|socket|locals|event\.locals|context)\.(?:user|session|auth|currentUser|state\.user)\b`, String.raw`\bc\.get\(\s{0,3}["'](?:user|session|jwt)`, String.raw`\b(?:bearer|basic|session|jwt|api_?key)_?auth\b`, String.raw`\bHTTPBearer\b`, String.raw`\bOAuth2\w{4,30}\b`,
  String.raw`\bDepends\(\s{0,3}\w{0,30}(?:user|auth|admin|verify|require|session)`, String.raw`\bCRON_SECRET\b`, String.raw`\bx-api-key\b`, String.raw`\bbefore_action\s{1,3}:(?:auth|require|check|verify|ensure|set_current|logged|sign)`, String.raw`\bhas(?:Role|Permission|Authority|Access)\b`, String.raw`\bcurrent_user_can\b`,
  String.raw`\bmiddleware\(\s{0,3}\[?\s{0,3}["']auth`, String.raw`\bsession\[["'](?:user|uid)`, String.raw`\$_SESSION\b`, String.raw`\bcheck_admin_referer\b`, String.raw`\bsender(?:Frame|\.getURL|\.id)\b`,
].join("|"), "i");
/** Proof that a message came from who it says: what a provider's call needs instead of a sign-in. */
const SIGNED = /\bconstructEvent\w{0,6}\b|signature|\bhmac\b|createHmac|\bsvix\b|timingSafeEqual|compare_digest|hash_equals|verify\w{0,20}\(|\bwebhook_?secret\b|\bvalidateRequest\b/i;
/** In front of every door that comes after it in the file. */
const FRONT = /\.use\(|\baddHook\(\s{0,3}["'](?:onRequest|preHandler|preValidation)|\bbefore_action\b|^@(?:UseGuards|PreAuthorize|Secured|RolesAllowed)\b|^\s{0,8}\[Authorize\b|\bdependencies\s{0,3}=\s{0,3}\[|\bpermission_classes\b|\bmiddleware\(|\.group\(|@\w{1,30}\.before_request\b/;
const OPTIONAL = /\boptional_?(?:auth|user|session|login)/i;
/** Another name handed over between a door's address and what answers it: a guard, or anything. */
const SOMETHING_FIRST = /^[^(]{0,60}\(\s{0,9}["'`][^"'`\n]{0,200}["'`]\s{0,3},\s{0,9}(?:\[[^\]\n]{1,120}\]|[\w$.]{2,60}(?:\([^()\n]{0,80}\))?)\s{0,3},/;

const WINDOW = 60;
const isHook = (name: string): boolean => /webhook|\/hooks?(?:\/|$)|\bipn\b|\/(?:stripe|razorpay|paypal|shopify|twilio|github|slack)[\w-]{0,20}\/?(?:events?|callback|notify)/i.test(name);

function guardOf(e: Entry, lines: readonly string[], next: number, front: { line: number; said: "yes" | "unknown" }[]): Entry["guarded"] {
  const from = e.line - 1;
  let head = from;
  while (head > 0 && from - head < 6 && /^\s*(?:@|\[|#\[)/.test(lines[head - 1] ?? "")) head--;
  const own = lines.slice(head, Math.min(next, from + WINDOW)).join("\n").slice(0, 8_000);
  if (e.kind === "webhook") return SIGNED.test(own) ? "yes" : "no";
  if (OPTIONAL.test(own)) return "unknown";
  if (GUARD.test(own)) return "yes";
  const before = front.filter((f) => f.line <= e.line);
  if (before.some((f) => f.said === "yes")) return "yes";
  return before.length || SOMETHING_FIRST.test(lines.slice(from, from + 4).join("\n").trim().slice(0, 500)) ? "unknown" : "no";
}

const NOISE = /^(?:HEAD|OPTIONS)\b/;
/** The more a door lets somebody do, the sooner it is named: at most ENTRIES_MAX of a file are kept. */
const WEIGHT: Record<Entry["guarded"], number> = { no: 0, unknown: 1, yes: 2 };
const KIND_WEIGHT: Record<Kind, number> = { webhook: 0, http: 0, action: 0, rpc: 0, ipc: 1, queue: 2, cron: 3, page: 4, cli: 5 };

/** Every door of one file, in order, and how many there were no room to look at. `code` is the text with its comments blank; `got`: what readBy said of it, if it was asked. */
export function doorsIn(path: string, kind: FileKind, code: string, got?: Readable): { doors: Entry[]; more: number } {
  const lang = langOf(path);
  if (!KNOWN.has(lang) && lang !== "XML") return { doors: [], more: 0 };
  const starts = lineStarts(code);
  const found = new Map<string, Entry>();
  let more = 0;
  const add = (e: Entry): void => {
    if (found.size >= SEEN_MAX && !found.has(`${e.line}`)) { more++; return; }
    const name = cutTo(sound(e.name.trim()), 160) || e.kind;
    const key = `${e.line}`;
    const had = found.get(key);
    // One door on a line: the name that says most.
    if (!had || (had.name.length < name.length && !had.name.includes("/"))) found.set(key, { ...e, name, kind: e.kind === "http" && isHook(`${name} ${path}`) ? "webhook" : e.kind });
  };
  if (lang !== "XML") {
    const read = got ?? readBy(path, lang, code);
    more += read.full;
    for (const s of read.symbols) {
      const { line } = s;
      if (s.kind === "route" && !NOISE.test(s.method ?? "")) add({ line, kind: "http", name: `${s.method && s.method !== "ANY" ? `${s.method} ` : ""}${s.path ?? s.name}`, guarded: "unknown" });
      else if (s.kind === "entry" && kind !== "test") add({ line, kind: "cli", name: "command line", guarded: "unknown" });
    }
  }
  byPlace(path, code, starts, add);
  let cli = [...found.values()].some((e) => e.kind === "cli");
  for (const d of DOORS) {
    if (!d.langs.includes(lang) || (d.kind === "cli" && (cli || kind === "test")) || (d.at && !d.at(path)) || (d.where && !d.where.test(code))
      || (d.whole && [...found.values()].some((e) => e.kind === "http" || e.kind === "webhook"))) continue;
    for (const m of code.matchAll(d.re)) {
      const lead = m[0].length - m[0].trimStart().length;
      const own = d.name === "fetch" && /(?:^|\/)supabase\/functions\//.test(path) ? baseName(dirName(path)) : undefined;
      add({ line: at(starts, m.index + lead), kind: d.kind, name: d.whole ? `/${baseName(path)}` : own ?? m.slice(1).find((x) => x) ?? d.name ?? m[0].trim().replace(/\s+/g, " ").slice(0, 60), guarded: "unknown" });
      if (d.kind === "cli") cli = true;
      if (d.whole || d.kind === "cli") break;
    }
  }
  if (!found.size) return { doors: [], more };
  const lines = code.split("\n");
  const all = [...found.values()].sort((a, b) => a.line - b.line);
  const front: { line: number; said: "yes" | "unknown" }[] = [];
  lines.forEach((l, i) => { if (l.length < 2_000 && FRONT.test(l)) { const said = GUARD.test(l) ? "yes" as const : /\.use\(\s{0,3}(?:["'`]|express\.|cors|helmet|morgan|json|bodyParser|cookieParser|compression|logger|static)/.test(l) ? null : "unknown" as const; if (said) front.push({ line: i + 1, said }); } });
  all.forEach((e, i) => { e.guarded = e.kind === "cli" || e.kind === "cron" ? "yes" : guardOf(e, lines, (all[i + 1]?.line ?? lines.length + 1) - 1, front); });
  return { doors: all, more };
}

/** The doors a row holds: the most telling ones, in order. */
export const worstOf = (doors: readonly Entry[]): Entry[] => (doors.length <= ENTRIES_MAX ? [...doors]
  : [...doors].sort((a, b) => WEIGHT[a.guarded] - WEIGHT[b.guarded] || KIND_WEIGHT[a.kind] - KIND_WEIGHT[b.kind] || a.line - b.line).slice(0, ENTRIES_MAX).sort((a, b) => a.line - b.line));

/** Doors that are meant to be open, by name: a sign of life, signing in itself, what a search engine asks for. */
const MEANT_OPEN = /\/(?:health\w{0,6}|ready|readyz|live|livez|ping|status|version|robots\.txt|favicon\.ico|sitemap\.xml|login|log-in|signin|sign-in|signup|sign-up|register|logout|\.well-known|docs|public|assets|static)(?:\/|$)|^(?:GET )?\/$/i;

/** The doors a reader has to answer for: nothing in the file asks who comes. */
export function openDoors(entries: SafetyFile["entries"]): Array<{ rule: "door.open" | "door.hook"; line: number }> {
  return entries.filter((e) => e.guarded === "no" && !["page", "cli", "cron"].includes(e.kind) && !(e.kind === "http" && MEANT_OPEN.test(e.name)))
    .map((e) => ({ rule: e.kind === "webhook" ? "door.hook" as const : "door.open" as const, line: e.line }));
}
