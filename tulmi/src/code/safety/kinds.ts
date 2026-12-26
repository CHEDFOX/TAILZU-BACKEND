/**
 * WHAT KIND OF FILE EACH ONE IS, for /safety's ledger, and what is known of the project (docs/code-safety.md).
 *
 * The brain's own table (project/lang.ts) decides what is worth reading, and calls any folder named `vendor`, `build`, `out` or `target` somebody
 * else's. That is right for understanding a project and wrong for checking one: a shop has a `vendor/` folder of its merchants, and a flaw can
 * sit in `src/build/deploy.ts`. So here a file is somebody else's, or made by a tool, only on proof, and in doubt it is a program and is read.
 *
 * The same goes for a test: a path that looks like one is a program until its text proves otherwise (kindIn), and one that holds a door, that the program imports, or in which a
 * rule saw something a reader has to answer for, is a program whatever its text says (settleKind).
 *
 * By path alone first (kindOf), then by path and text (kindIn, when the rules run), then by what the whole project says of it (settleKind). ledger.ts hands them on: everyone
 * imports them there.
 */
import { baseName, extOf, isBinaryPath, isCodeLanguage, isEnvExample, isLockfile, isSecretPath, isTestPath, languageOf, I18N_DIR } from "../project/lang.js";
import { CLASSES } from "./classes.js";
import { isTestText, settingsIn, SMALL_DATA } from "./kindText.js";
import { langOf } from "./sweep/lines.js";
import type { Fact, FileKind, Known, ProjectFacts, SafetyFile } from "./types.js";
import { FACTS } from "./types.js";

// -------------------------------------------------------------- by the path

/** Folders nobody writes in by hand: an installer fills them. `vendor` alone is not one of them. */
const INSTALLED = /(?:^|\/)(?:node_modules|site-packages|bower_components|Pods|\.venv|\.yarn|vendor\/bundle)\//;
/** The files an installer leaves beside what it put in a `vendor/` folder. */
const VENDOR_PROOF = /^(.*\/)?vendor\/(?:modules\.txt|autoload\.php)$/;

/** A build's steps. A program that lies in the same folder is one: `.circleci/server.ts` is read as what it is. */
const CI = /(?:^|\/)(?:\.github\/workflows\/[^/]+\.ya?ml|\.gitlab-ci[^/]*\.ya?ml|\.gitlab\/.+\.ya?ml|(?:\.circleci|\.buildkite|\.woodpecker)\/.+\.(?:ya?ml|json|jsonnet|star)|\.woodpecker\.ya?ml|Jenkinsfile(?:[.-][^/]*)?|azure-pipelines[^/]*\.ya?ml|bitbucket-pipelines\.ya?ml|\.travis\.ya?ml|\.drone\.ya?ml|appveyor\.ya?ml|cloudbuild[^/]*\.ya?ml|codemagic\.ya?ml|buildspec[^/]*\.ya?ml)$/i;
/** An action of the project's own is part of its build. */
const ACTION = /(?:^|\/)action\.ya?ml$/;
const INFRA_NAME = /(?:^|\/)(?:dockerfile[^/]*|[^/]+\.dockerfile|containerfile[^/]*|(?:docker-)?compose[^/]*\.ya?ml|nginx[^/]*|caddyfile[^/]*|vagrantfile|serverless[^/]*\.(?:ya?ml|json)|samconfig\.toml|template\.ya?ml|fly\.toml|render\.ya?ml|app\.ya?ml|chart\.ya?ml|values[^/]*\.ya?ml|kustomization\.ya?ml|wrangler[^/]*\.(?:toml|jsonc?)|\.htaccess|haproxy[^/]*)$/i;
const INFRA_DIR = /(?:^|\/)(?:k8s|kubernetes|helm|charts|terraform|ansible|manifests|cloudformation|pulumi)\/(?:.+\/)?[^/]+\.(?:ya?ml|json|tpl|toml|conf|j2)$/i;
const INFRA_EXT = new Set(["tf", "hcl", "conf", "nomad", "bicep", "service"]);
const MANIFEST = /(?:^|\/)(?:package\.json|deno\.jsonc?|bower\.json|composer\.json|requirements[^/]*\.(?:txt|in)|constraints[^/]*\.txt|pyproject\.toml|pipfile|setup\.(?:py|cfg)|environment\.ya?ml|go\.(?:mod|work)|cargo\.toml|gemfile|[^/]+\.gemspec|pubspec\.ya?ml|pom\.xml|build\.gradle(?:\.kts)?|settings\.gradle(?:\.kts)?|libs\.versions\.toml|[^/]+\.(?:cs|fs|vb)proj|packages\.config|directory\.packages\.props|package\.swift|podfile|[^/]+\.podspec|cartfile|mix\.exs|rebar\.config|pnpm-workspace\.ya?ml|conanfile\.(?:txt|py)|vcpkg\.json)$/i;
/** The rules files of hosted databases are who-may-do-what, as a `.sql` policy is. */
const DB_RULES = /(?:^|\/)(?:[^/]*\.rules|database\.rules\.json)$/i;
/**
 * `next.config.js`, `vite.config.ts`: settings of a tool, written as a program. Of a tool we know: `auth.config.ts` and `server.config.js` are the project's own. One that holds a
 * door, that the program imports, or that does something risky, is read as a program (settleKind).
 */
const CODE_CONFIG = /(?:^|\/)(?:(?:next|nuxt|vite|vitest|webpack[\w.-]*|rollup|rolldown|rspack|rsbuild|esbuild|tsup|tsdown|unbuild|babel|metro|postcss|tailwind|uno|unocss|windi|panda|stylelint|eslint|prettier|commitlint|lint-staged|jest|karma[\w.-]*|playwright|cypress|wdio[\w.-]*|svelte|astro|remix|react-router|gatsby[\w.-]*|vue|quasar|craco|drizzle|knip|turbo|nx|capacitor|ionic|app|expo|tauri|electron\.vite|forge|docusaurus|vuepress|contentlayer|velite|graphql|codegen|orval|openapi-ts|changelog|release|size-limit|syncpack|typedoc|storybook|sentry)\.config\.[cm]?[jt]s|\.[^/]+rc\.[cm]?js|gulpfile\.[^/]+|gruntfile\.[^/]+)$/i;
/** With no ending, and in capitals as these are written: a script called `install` or `version` is a program. */
const DOC_NAME = /^(?:LICEN[CS]E|COPYING|NOTICE|AUTHORS|CONTRIBUTORS|CHANGELOG|CHANGES|HISTORY|README|CODEOWNERS|MAINTAINERS|TODO|VERSION|PATENTS|INSTALL|NEWS|THANKS)(?:-[A-Z0-9-]+)?$/;
const DOC_EXT = new Set(["md", "markdown", "rst", "txt", "adoc", "asciidoc", "org", "tex", "rtf"]);
const STYLE_EXT = new Set(["css", "scss", "sass", "less", "styl", "pcss"]);
/** `.mdx` runs what is in it, so it is a page and not a document. */
const MARKUP_EXT = new Set([
  "html", "htm", "xhtml", "vue", "svelte", "astro", "ejs", "hbs", "handlebars", "mustache", "erb", "haml", "slim", "jinja", "jinja2", "j2", "twig", "liquid",
  "pug", "jade", "njk", "tpl", "tmpl", "gohtml", "ftl", "svg", "xaml", "cshtml", "razor", "mdx",
]);
const DATA_EXT = new Set([
  "json", "jsonl", "ndjson", "geojson", "csv", "tsv", "po", "pot", "xlf", "xliff", "resx", "srt", "vtt", "arb", "strings", "stringsdict", "map", "snap", "log",
  "webmanifest", "lottie", "ics", "vcf", "gltf", "dtd", "xsd", "patch", "diff", "pbxproj", "xcscheme", "storyboard", "xib",
]);
/** JSON that sets something up. Any other JSON is data. */
const CONFIG_JSON = /(?:^|\/)(?:[jt]sconfig[^/]*|firebase|vercel|now|netlify|app|appsettings[^/]*|launchsettings|config|settings|manifest|nx|turbo|lerna|renovate|biome|staticwebapp\.config|capacitor\.config|tauri\.conf|electron-builder|eas|cors|policy|\.[^/]+rc)\.jsonc?$/i;
const CONFIG_EXT = new Set(["yml", "yaml", "toml", "ini", "cfg", "properties", "plist", "env", "editorconfig", "config", "props", "targets", "reg", "entitlements"]);
/** Folders of settings and of what a cloud allows: JSON in one of them sets something up, whatever it is called. */
const CONFIG_DIR = /(?:^|\/)(?:configs?|configuration|conf|settings|env|envs|environments?|infra|infrastructure|iam|polic(?:y|ies)|permissions|deploy|deployments?|deployment|ops|devops|cdk|aws|gcp|azure|ecs|firebase)\//i;
/** The steps of a build, though its name ends like a note's. */
const CMAKE = /(?:^|\/)CMakeLists\.txt$/i;
/** Pictures' and layouts' XML in an Android app, and other XML that only holds words or shapes. */
const DATA_XML = /(?:^|\/)(?:res\/(?!xml\/)[^/]+\/[^/]+|sitemap[^/]*|feed|rss|atom)\.xml$/i;
/** Fixture and seed folders hold data whatever its form. */
const DATA_DIR = /(?:^|\/)(?:fixtures?|__fixtures__|testdata|seeds?|snapshots|__snapshots__)\//i;

/**
 * The kind by path alone. In doubt, `source`: a language nobody here knows is still a program someone can get in through, and a notebook is one with its answers beside it.
 * `test` and `generated` are never said here, because a name or a folder is no proof of either (kindIn, settleKind).
 */
export function kindOf(e: { path: string; type: string; size?: number }): FileKind {
  if (e.type === "commit") return "submodule";
  const p = e.path;
  const base = baseName(p);
  const ext = extOf(p);
  const lang = languageOf(p);
  const code = isCodeLanguage(lang) && lang !== "Dockerfile";
  if (isEnvExample(p)) return "env_example";
  if (isSecretPath(p)) return "secret";
  if (INSTALLED.test(p)) return "vendored";
  if (isLockfile(p)) return "lock";
  if (ext !== "svg" && isBinaryPath(p)) return "binary";
  if ((CI.test(p) && (!code || lang === "Groovy")) || ACTION.test(p)) return "ci";
  if (MANIFEST.test(p)) return "manifest";
  if (ext === "sql" || ext === "psql" || ext === "pgsql" || DB_RULES.test(p)) return "sql";
  if (MARKUP_EXT.has(ext)) return "markup";
  if ((INFRA_NAME.test(p) && !code) || INFRA_DIR.test(p) || INFRA_EXT.has(ext)) return "infra";
  if (CODE_CONFIG.test(p) || CMAKE.test(p)) return "config";
  if (STYLE_EXT.has(ext)) return "style";
  if (DOC_EXT.has(ext) || DOC_NAME.test(base)) return "doc";
  if (ext === "xml") return DATA_XML.test(p) ? "data" : "config";
  if (ext === "json" || ext === "jsonc" || ext === "json5") return (CONFIG_JSON.test(p) || CONFIG_DIR.test(p)) && !wordsOnly(p) ? "config" : "data";
  if (DATA_EXT.has(ext)) return "data";
  if (CONFIG_EXT.has(ext)) return wordsOnly(p) ? "data" : "config";
  // `.gitignore`, `.nvmrc`, `.prettierrc`: a name that starts with a dot and has no other, in no language we know.
  if (base.startsWith(".") && ext === "") return "config";
  return "source";
}

/** Folders where settings by their ending are translations or test data. */
const wordsOnly = (p: string): boolean => DATA_DIR.test(p) || I18N_DIR.test(p);

/** Files of data whose text can show that they set something up. */
const MAY_SET = new Set(["json", "jsonc", "json5", "yml", "yaml", "toml", "ini", "cfg", "properties", "config"]);

/** Data by its path that its text may yet show to be settings, and that is small: what the estimate counts, before anyone has a text. */
export const maySet = (path: string, size: number): boolean => size <= SMALL_DATA && MAY_SET.has(extOf(path)) && !wordsOnly(path) && kindOf({ path, type: "blob", size }) === "data";

/**
 * The kind by path and by text, when the rules run over the file. What only a text can prove is said here and kept on the row, because nobody has the text later: that it is a test, that
 * JSON is settings or says who may do what.
 */
export function kindIn(f: Pick<SafetyFile, "path" | "size"> & { kind?: FileKind }, text: string): FileKind {
  if (f.kind === "submodule" || f.kind === "vendored") return f.kind;
  const kind = kindOf({ path: f.path, type: "blob", size: f.size });
  if (kind === "source" && isTestText(f.path, text)) return "test";
  if ((kind === "data" || kind === "config") && MAY_SET.has(extOf(f.path))) {
    const said = settingsIn(text, wordsOnly(f.path));
    return said === "infra" ? "infra" : kind === "data" ? said ?? "data" : kind;
  }
  return kind;
}

/** What a text proved of a row stays proven, while its path still allows it. */
function proven(f: SafetyFile): FileKind {
  const kind = kindOf({ path: f.path, type: "blob", size: f.size });
  if (f.kind === "test" && kind === "source" && isTestPath(f.path)) return "test";
  if ((f.kind === "infra" || f.kind === "config") && (kind === "data" || kind === "config") && MAY_SET.has(extOf(f.path))) return f.kind;
  return kind;
}

/** The `vendor/` folders an installer filled, by the file it left there: "vendor/", "services/api/vendor/". */
export function vendorRoots(paths: Iterable<string>): string[] {
  const out = new Set<string>();
  for (const p of paths) {
    const m = VENDOR_PROOF.exec(p);
    if (m) out.add(`${m[1] ?? ""}vendor/`);
  }
  return [...out];
}

// -------------------------------------------------- by what is in the file

const MADE_NAME = /(?:\.min\.[a-z0-9]+|\.bundle\.js|\.chunk\.js|\.g\.dart|\.freezed\.dart|\.gr\.dart|\.pb\.[a-z]+|_pb2(?:_grpc)?\.pyi?|_pb\.(?:js|ts|d\.ts)|\.generated\.[a-z]+|_generated\.[a-z]+|\.gen\.[a-z]+|\.designer\.cs)$/i;
const MADE_DIR = /(?:^|\/)(?:dist|build|out|target)\//i;

/** Kinds a door or an import turns into a program. A stylesheet, a picture or a table of data that a program imports is still what it is. */
const CAN_BE_SOURCE: ReadonlySet<FileKind> = new Set<FileKind>(["source", "test", "config", "manifest", "generated"]);

const ALL_YES = Object.fromEntries(FACTS.map((f) => [f, "yes"])) as ProjectFacts;
/** Something in it that a reader has to answer for, and that no reader of this kind is asked about. */
const unanswered = (f: SafetyFile, kind: FileKind): boolean => f.leads.some((l) => !l.sure && CLASSES[l.cls].lenses.length > 0 && CLASSES[l.cls].na(kind, ALL_YES, f.path) !== null);

/**
 * The kind once the text and the imports are known. Whatever its path says, a file that holds a door, that a file which is not a test imports, or in which a rule saw a
 * risky line that has to be answered for, is a program. `generated` needs both a name or a folder that says so and text that proves it. What an installer put there (`vendored`) stays so: a
 * web framework is full of doors, and they are the framework's.
 */
export function settleKind(f: SafetyFile, o: { minified: boolean; header: boolean; importedByCode: boolean }): FileKind {
  if (f.kind === "submodule" || f.kind === "vendored") return f.kind;
  if (f.unread === "binary") return "binary";
  const base = proven(f);
  if (!CAN_BE_SOURCE.has(base)) return base;
  if ((f.entries.length > 0 || o.importedByCode || unanswered(f, base)) && (base === "source" || base === "test" || isCodeLanguage(languageOf(f.path)))) return "source";
  if (base === "source" && (MADE_NAME.test(baseName(f.path)) || MADE_DIR.test(f.path)) && (o.minified || o.header)) return "generated";
  return base;
}

// ------------------------------------------------- what the project has

/** The parts a package's name is made of: "@acme/api-server" is acme, api, server; "fastApiRouter" is fast, api, router. */
export function nameParts(name: string): string[] {
  return name.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase().split(/[^a-z]+/).filter(Boolean);
}

/** Words that, as a whole part of a package's name, speak of the thing. One is enough to make "no" unproven. */
const SPEAKS: Record<Fact, readonly string[]> = {
  web: [
    "server", "serverless", "http", "https", "api", "apis", "rest", "web", "www", "router", "routing", "route", "routes", "gateway", "graphql", "grpc", "rpc", "trpc", "socket", "sockets",
    "websocket", "websockets", "ws", "cors", "cookie", "cookies", "session", "sessions", "auth", "oauth", "express", "fastify", "koa", "hapi", "hono", "nest", "nestjs", "next", "nuxt", "remix",
    "svelte", "astro", "flask", "django", "fastapi", "starlette", "tornado", "aiohttp", "sanic", "bottle", "uvicorn", "gunicorn", "rails", "sinatra", "rack", "laravel", "symfony", "spring", "boot",
    "servlet", "gin", "echo", "fiber", "chi", "mux", "actix", "axum", "rocket", "warp", "hyper", "phoenix", "plug", "electron", "tauri", "lambda", "functions", "worker", "workers", "webhook", "webhooks",
    "queue", "kafka", "amqp", "rabbitmq", "nats", "mqtt", "framework", "middleware", "proxy", "listener",
  ],
  html: [
    "html", "dom", "react", "preact", "vue", "angular", "svelte", "solid", "next", "nuxt", "remix", "astro", "gatsby", "template", "templates", "templating", "ejs", "pug", "handlebars", "mustache",
    "nunjucks", "jinja", "twig", "blade", "liquid", "erb", "haml", "markdown", "marked", "md", "mdx", "webview", "browser", "ui", "render", "renderer", "view", "views", "flask", "django", "rails", "laravel",
  ],
  db: [
    "db", "database", "databases", "sql", "mysql", "mysqli", "mariadb", "postgres", "postgresql", "psycopg", "pg", "sqlite", "mssql", "oracle", "orm", "odm", "query", "querybuilder", "store", "storage", "redis",
    "ioredis", "mongo", "mongodb", "mongoose", "motor", "prisma", "drizzle", "knex", "kysely", "sequelize", "typeorm", "mikro", "objection", "sqlalchemy", "peewee", "tortoise", "django", "rails",
    "activerecord", "gorm", "sqlx", "ent", "diesel", "ecto", "eloquent", "doctrine", "hibernate", "jpa", "jdbc", "mybatis", "supabase", "firebase", "firestore", "dynamo", "dynamodb", "cassandra", "elastic",
    "elasticsearch", "opensearch", "neo", "couch", "couchdb", "realm", "room", "hive", "persistence", "repository", "cache", "memcached", "data", "airtable", "convex", "pocketbase", "appwrite",
  ],
  sql: [
    "sql", "mysql", "mysqli", "mariadb", "postgres", "postgresql", "psycopg", "pg", "sqlite", "mssql", "oracle", "db", "database", "databases", "orm", "query", "querybuilder", "prisma", "drizzle", "knex", "kysely",
    "sequelize", "typeorm", "mikro", "objection", "sqlalchemy", "peewee", "tortoise", "django", "rails", "activerecord", "gorm", "sqlx", "ent", "diesel", "ecto", "eloquent", "doctrine", "hibernate",
    "jpa", "jdbc", "mybatis", "supabase", "clickhouse", "duckdb", "snowflake", "bigquery", "redshift", "store", "data",
  ],
  llm: [
    "ai", "llm", "llms", "openai", "anthropic", "claude", "gemini", "genai", "generativeai", "mistral", "mistralai", "cohere", "groq", "ollama", "langchain", "langgraph", "llamaindex", "llama", "huggingface",
    "transformers", "openrouter", "bedrock", "vertex", "vertexai", "replicate", "gpt", "agent", "agents", "mcp", "prompt", "prompts", "embedding", "embeddings", "rag", "chat", "chatbot", "model", "models",
  ],
  xml: [
    "xml", "xmldom", "lxml", "xpath", "xslt", "xsl", "saml", "soap", "wsdl", "svg", "rss", "feed", "feedparser", "nokogiri", "cheerio", "sax", "dom", "jsdom", "plist", "docx", "xlsx", "excel", "office", "odt", "epub", "html",
    "parser", "jaxb", "jackson", "libxmljs",
  ],
  money: [
    "pay", "payment", "payments", "stripe", "paypal", "razorpay", "braintree", "adyen", "square", "paddle", "lemonsqueezy", "chargebee", "revenuecat", "purchases", "iap", "billing", "invoice", "checkout", "wallet", "money",
    "currency", "cashfree", "phonepe", "paytm", "mollie", "klarna", "plaid", "ledger", "commerce", "shop", "shopify", "subscription", "subscriptions", "bank",
  ],
  client: [
    "react", "native", "preact", "vue", "angular", "svelte", "solid", "next", "nuxt", "remix", "astro", "gatsby", "expo", "ionic", "cordova", "capacitor", "electron", "tauri", "flutter", "vite", "webpack", "parcel", "rollup",
    "browser", "web", "ui", "app", "mobile", "android", "androidx", "ios", "kit", "swiftui", "compose", "jquery", "extension", "client",
  ],
  crypto: [
    "crypto", "cryptography", "cryptodome", "bcrypt", "bcryptjs", "argon", "scrypt", "hash", "hashing", "hashlib", "hashids", "jwt", "jws", "jwe", "jose", "jsonwebtoken", "pyjwt", "token", "tokens", "auth", "oauth", "passport", "cipher", "aes",
    "rsa", "sodium", "libsodium", "nacl", "tweetnacl", "tls", "ssl", "openssl", "forge", "pgp", "openpgp", "signature", "sign", "signing", "hmac", "sha", "md", "uuid", "nanoid", "random", "password", "passwords", "devise", "keys", "secret",
    "secrets", "security", "vault", "key", "itsdangerous", "session", "sessions", "cookie",
  ],
};
const SPEAKS_SETS: ReadonlyMap<Fact, ReadonlySet<string>> = new Map(FACTS.map((f) => [f, new Set(SPEAKS[f])]));

/** Doors that no one outside can come through by themselves. Any other door means something is listening. */
const INNER_DOORS: ReadonlySet<string> = new Set(["cli", "cron"]);

/**
 * What a program can have with no word of it in its text, by its language. PHP answers the web and prints a page by lying in a folder; in PHP, Ruby and Groovy
 * a database, a lock or a page can come from a name that is imported nowhere; a table is reached from outside through the server in front of it.
 */
const UNSEEN: Readonly<Record<string, ReadonlySet<Fact>>> = {
  PHP: new Set<Fact>(["web", "html", "db", "sql", "xml", "client", "crypto"]),
  Ruby: new Set<Fact>(["web", "html", "db", "sql", "xml", "crypto"]),
  Groovy: new Set<Fact>(["web", "html", "db", "sql", "xml", "crypto"]),
  SQL: new Set<Fact>(["web", "html"]),
};
/** The language of what runs inside a page. A page in none of these only fills in what a program hands it; `""`: one that nobody here knows. */
const PAGE_LANG: Readonly<Record<string, string>> = {
  erb: "Ruby", haml: "Ruby", slim: "Ruby", cshtml: "C#", razor: "C#", tpl: "PHP", ftl: "",
  html: "JavaScript", htm: "JavaScript", xhtml: "JavaScript", vue: "Vue", svelte: "Svelte", astro: "Astro", ejs: "JavaScript", pug: "JavaScript", jade: "JavaScript", mdx: "JavaScript",
};
/** Kinds that hold a program of the project's when they are written in a language of programs: `next.config.js`, a script among the server's settings. */
const MAY_RUN: ReadonlySet<FileKind> = new Set<FileKind>(["config", "infra", "manifest", "ci"]);

/** What one file leaves open: a fact that is not seen in it and may be in it all the same. Null: any. */
function leavesOpen(f: SafetyFile, knownLang: (path: string) => boolean): ReadonlySet<Fact> | null {
  const none: ReadonlySet<Fact> = new Set();
  // Some of the rules never ran over it (ledger.ts LATE).
  if (f.leads.some((l) => l.rule === "rules.late")) return null;
  const lang = langOf(f.path);
  if (f.kind === "submodule") return null;
  // What a tool wrote is a program of theirs that was looked through for keys alone.
  if (f.kind === "generated") return isCodeLanguage(lang) ? null : none;
  if (f.kind === "source") return f.swept && knownLang(f.path) ? UNSEEN[lang] ?? none : null;
  if (f.kind === "sql") return f.swept ? UNSEEN.SQL! : null;
  if (f.kind === "markup") {
    const own = PAGE_LANG[extOf(f.path)];
    return !f.swept || own === "" ? null : own ? UNSEEN[own] ?? none : none;
  }
  if (MAY_RUN.has(f.kind) && isCodeLanguage(lang) && lang !== "Dockerfile") return f.swept ? UNSEEN[lang] ?? none : null;
  return none;
}

/**
 * What the project has. "yes" on one sighting. "no" only when it is proven, and it takes all of this: the rules have run over every program file; every
 * one is in a language whose doors we know and which cannot have the thing unseen; and no package it uses has a name that speaks of it. Anything else is
 * "unknown", and what hangs on it is looked for. A program kept in another repo (a submodule) is never seen here, so with one there nothing is proven.
 *
 * Whatever answers the web can answer with a page: a word sent back as it came is one, with no tag in sight. So there are no pages only where there is no web.
 */
export function settleFacts(o: { yes: ReadonlySet<Fact>; files: readonly SafetyFile[]; knownLang: (path: string) => boolean; deps: readonly string[] }): ProjectFacts {
  const open = new Set<Fact>();
  for (const f of o.files) {
    for (const x of leavesOpen(f, o.knownLang) ?? FACTS) open.add(x);
    if (open.size === FACTS.length) break;
  }
  const listens = o.files.some((f) => f.kind !== "test" && f.kind !== "vendored" && f.entries.some((e) => !INNER_DOORS.has(e.kind)));
  const parts = new Set(o.deps.flatMap(nameParts));
  const out = {} as Record<Fact, Known>;
  for (const f of FACTS) {
    if (o.yes.has(f) || (f === "web" && listens)) { out[f] = "yes"; continue; }
    const named = [...parts].some((p) => SPEAKS_SETS.get(f)!.has(p));
    out[f] = open.has(f) || named ? "unknown" : "no";
  }
  if (out.html === "no" && out.web !== "no") out.html = "unknown";
  return out;
}
