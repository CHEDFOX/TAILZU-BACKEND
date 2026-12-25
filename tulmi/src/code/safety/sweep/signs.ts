/**
 * WHAT A FILE SHOWS ABOUT ITS PROJECT (docs/code-safety.md): whether there are pages, a database, a model, money; whether the file holds code that guards
 * something; whether a tool wrote it. One sighting is enough to say yes. That something is absent is never said here: kinds.ts says so, and only on proof. The
 * words below name what each language brings along by itself too, for no list of packages speaks of that.
 *
 * Pure, and in proportion to the text.
 */
import { extOf, languageOf } from "../../project/lang.js";
import { CLASSES } from "../classes.js";
import { FACTS, type ClassId, type Fact, type FileKind, type ProjectFacts } from "../types.js";
import { knownLang } from "./entries.js";

const SIGNS: Record<Fact, RegExp> = {
  web: /\b(?:express|fastify|koa|hono|next\/server|@nestjs\/common|@remix-run|@sveltejs\/kit|flask|django|fastapi|starlette|aiohttp\.web|gin-gonic|labstack\/echo|gofiber|net\/http|Illuminate\\Http|springframework\.web|Microsoft\.AspNetCore|actix_web|axum|rocket|sinatra|ActionController|socket\.io|apollo-server|@trpc\/server|http\.server|socketserver|wsgiref|createServer|(?:Bun|Deno)\.(?:serve|listen)|HttpServer|HttpListener|ServerSocket|TcpListener|javax?\.servlet|jakarta\.servlet|net\.Listen|socat)\b|\bnc\s{1,4}-\w{0,4}l/,
  html: /<\/?(?:!doctype\s{1,9}html|html|head|title|body|div|span|form|input|button|select|textarea|label|script|style|iframe|img|svg|table|t[rdh]|ul|ol|li|h[1-6]|p|a|br|hr|b|i|em|strong|pre|code|section|header|footer|main|nav)(?=[\s>\/])|\bhtml\/template\b|\bmarkupsafe\b|\bhtml_safe\b|\bRazor|\b(?:insertAdjacentHTML|outerHTML|document\.write|HTMLResponse|mark_safe|render_to_string|res\.render)\b|\binnerHTML\b|\bdangerouslySetInnerHTML\b|\breact-dom\b|\brender_template\b|\bfrom\s{1,3}["'](?:react|vue|svelte|preact|solid-js)["']|\bWKWebView\b|\bWebView\b|\btext\/html\b/i,
  db: /\b(?:prisma|supabase|mongoose|mongodb|sequelize|typeorm|drizzle|knex|kysely|redis|ioredis|firestore|firebase-admin|dynamodb|sqlalchemy|psycopg2?|asyncpg|pymongo|peewee|django\.db|ActiveRecord|ApplicationRecord|gorm|sqlx|pgx|database\/sql|Eloquent|\bPDO\b|mysqli|EntityManager|JpaRepository|JdbcTemplate|DbContext|Dapper|diesel|CoreData|SQLiteDatabase|sqlite3|MySQLdb|cx_Oracle|java\.sql|javax\.persistence|SqlConnection|SqlCommand|NpgsqlConnection|System\.Data|psql|sqlcmd|mongosh?|redis-cli|IndexedDB|cassandra|elasticsearch|convex)\b/i,
  sql: /\b(?:select\s{1,9}[\w*.,\s"]{1,120}\sfrom\s|insert\s{1,9}into\s|update\s{1,9}\w{1,60}\s{1,9}set\s|delete\s{1,9}from\s|create\s{1,9}table\s)|\b(?:postgres|mysql|sqlite|better-sqlite3|psycopg2?|asyncpg|database\/sql|pgx|JdbcTemplate|mysqli|PDO|mssql|sqlite3|java\.sql|SqlConnection|SqlCommand|psql|sqlcmd|MySQLdb|cx_Oracle)\b/i,
  llm: /\b(?:openai|anthropic|@ai-sdk|generativeai|google-genai|langchain|llamaindex|openrouter|groq-sdk|mistralai|cohere|ollama|bedrock-runtime|huggingface|replicate|chat\/completions|generateText|streamText|modelcontextprotocol|claude|gemini|gpt-\w{1,9}|deepseek|perplexity|api\.x\.ai|together\.ai|vertexai|llama\w{0,6})\b/i,
  xml: /\b(?:xml2js|fast-xml-parser|libxmljs|xmldom|DOMParser|etree|lxml|minidom|xml\.sax|encoding\/xml|DocumentBuilderFactory|SAXParserFactory|XMLInputFactory|simplexml_load\w{0,10}|DOMDocument|XMLReader|XmlDocument|XmlReader|Nokogiri|REXML|XMLParser|passport-saml|samlify|python3-saml|onelogin|xmlrpc|expat|XPath\w{0,16}|TransformerFactory|SchemaFactory|SAXReader|SAXBuilder|XDocument|XmlTextReader|SoapClient|xml_parser_create|xmllint|xsltproc|xmlparse|NSXMLParser|libxml\w{0,6})\b/i,
  money: /\b(?:stripe|razorpay|paypal|braintree|adyen|squareup|lemonsqueezy|paddle|chargebee|revenuecat|cashfree|phonepe|paytm|mollie|plaid|StoreKit|BillingClient|checkout\.sessions|payment_?intents?|refunds?|payouts?|invoices?|wallet|balance)\b/i,
  client: /^\s{0,40}["']use client["']|\bfrom\s{1,3}["'](?:react|react-native|react-dom|vue|svelte|preact|solid-js|expo[\w-]{0,30}|@angular\/core)["']|\bdocument\.[a-z]\w{2,40}|\bwindow\.[a-z]\w{2,40}|\b(?:localStorage|sessionStorage|jQuery|chrome\.runtime|browser\.runtime)\b|<script\b|\bimport\s{1,3}(?:SwiftUI|UIKit)\b|\bandroid\.(?:app|content|os)\b|\bandroidx\.|\bpackage:flutter\//m,
  crypto: /\b(?:createHash|createHmac|createCipher\w{0,3}|randomBytes|randomUUID|jsonwebtoken|jose|jwt|bcrypt\w{0,3}|argon2|scrypt|pbkdf2|hashlib|hmac|secrets\.token|cryptography|Fernet|crypto\/\w{2,10}|MessageDigest|SecretKeySpec|Cipher|SecureRandom|password_hash|openssl_\w{3,12}|OpenSSL|CryptoKit|CommonCrypto|libsodium|tweetnacl|WebCrypto|crypto\.subtle|Math\.random|itsdangerous|passport|next-auth|createSign|createVerify|getRandomValues|import\s{1,3}(?:random|secrets|ssl|uuid)|random\.\w{3,20}|math\/rand|java\.util\.Random|new\s{1,3}(?:Secure)?Random|RandomNumberGenerator|System\.Security\.Cryptography|MD5|SHA1|SHA256|openssl|gpg|\w{0,6}(?:md5|sha1|sha256|sha512)\w{0,4}|gen_salt|pgcrypto|arc4random\w{0,8}|JWT|JsonWebToken|javax\.crypto|java\.security|ssl|tls)\b/,
};
/** A page or a component has HTML, whatever words are in it. */
const PAGE_EXT = /^(?:html?|xhtml|vue|svelte|astro|jsx|tsx|ejs|hbs|erb|haml|pug|jinja2?|j2|twig|liquid|cshtml|razor|mdx|tmpl|gohtml|ftl|njk|mustache|handlebars|jade|tpl|jsp|jspx|slim)$/;

/** What this one file shows the project to have. */
export function factsIn(path: string, kind: FileKind, code: string): Fact[] {
  const out = new Set<Fact>(FACTS.filter((f) => SIGNS[f].test(code)));
  if (kind === "sql") { out.add("db"); if (extOf(path) === "sql") out.add("sql"); }
  if (kind === "markup" && PAGE_EXT.test(extOf(path))) out.add("html");
  if (/^(?:jsx|tsx|vue|svelte)$/.test(extOf(path))) { out.add("html"); out.add("client"); }
  if (/\.blade\.php$/i.test(path)) out.add("html");
  if (extOf(path) === "xaml") out.add("client");
  return [...out];
}

const ALL_NO = Object.fromEntries(FACTS.map((f) => [f, "no"])) as ProjectFacts;
/** For each class that can be taken away, the facts that have to be absent for it. Asked of the class itself, so that the two never part. */
const RESTS_ON: ReadonlyMap<string, readonly Fact[]> = new Map(Object.entries(CLASSES).map(([id, c]) =>
  [id, c.na("source", ALL_NO, "") === null ? [] : FACTS.filter((f) => c.na("source", { ...ALL_NO, [f]: "yes" }, "") === null)]));

/** What a place shows the project to have, by its class: where a rule about pages fired there are pages, whatever words the file has or lacks. */
export const factsOfClass = (cls: ClassId): readonly Fact[] => RESTS_ON.get(cls) ?? [];

const GUARDS = /\bjwt\.(?:sign|verify)\b|\bjwtVerify\b|\bcreateHmac\b|\bcreateCipheriv\b|\btimingSafeEqual\b|\bbcrypt\w{0,3}\b|\bargon2\b|\bscrypt\b|\bpassport\.(?:use|authenticate)\b|\bgetServerSession\b|\bverifyIdToken\b|\bsignInWith\w{0,20}\b|\bconstructEvent\w{0,6}\b|\bset_?password\b|\bcheck_?password\b|\bverify_?password\b|\bhash_?password\b|\breset_?password\b|\bservice_?role\b|\bis_?(?:admin|superuser|staff)\b|\brow\s{1,9}level\s{1,9}security\b|\bsecurity\s{1,9}definer\b|\b(?:multer|formidable|busboy)\(|\bcheckout\.sessions\b|\bpayment_?intents?\b|\bSecurityFilterChain\b|\bUserDetailsService\b|\bdevise\b|\bhas_secure_password\b|\bAuthGuard\b|\bcanActivate\b|\bset_?custom_?user_?claims\b/i;
const GUARD_PATH = /(?:^|[/_.-])(?:auth\w{0,12}|login|sign-?in|sign-?up|session|password|oauth|sso|saml|jwt|token|crypto|permission|policy|policies|rbac|acl|admin|billing|payment|checkout|webhook|upload|middleware|guard|security)s?(?:[/_.-]|$)/i;

/** Whether the file holds sign-in, session, money, lock, upload or admin code: then each question about it is asked on its own. */
export const guardsSomething = (path: string, code: string): boolean => GUARDS.test(code) || (GUARD_PATH.test(path) && languageOf(path) !== "" && code.trim().length > 0);

const NETWORK = /\b(?:socket|listen|bind|accept|http|https|tcp|udp|server|request|response|websocket|grpc|route|endpoint)\w{0,8}\s{0,3}[(:{.<]|\b(?:cowboy|phoenix|plug|ring\.adapter|compojure|warp|scotty|servant|cohttp|dream|ranch|vapor|httpbeast|jester|civetweb|libmicrohttpd|boost\/asio|beast|mojolicious|dancer)\b/i;
/** Whether a program in a language with no patterns here talks to a network. */
export const usesNetwork = (path: string, code: string): boolean => !knownLang(path) && NETWORK.test(code);

/** Written for a machine to read: lines no person would write. */
export function isMinified(text: string, starts: readonly number[]): boolean {
  if (text.length < 2_000) return false;
  if (text.length / starts.length > 300) return true;
  // One long string or picture inside a program does not make it so: most of it has to stand on long lines.
  let long = 0;
  for (let i = 0; i < starts.length; i++) { const n = (starts[i + 1] ?? text.length) - starts[i]!; if (n > 1_000) long += n; }
  return long > text.length * 0.8;
}

/** Whether its first lines say a tool wrote it. */
export const isWrittenByTool = (text: string): boolean =>
  /@generated\b|\bcode generated\b|\bdo not (?:edit|modify)\b|\b(?:this file (?:is|was)|automatically|auto)[ -]?generated\b|\bgenerated (?:by|from|with)\b/i.test(text.slice(0, 1_500));
