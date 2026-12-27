/**
 * THE FILES THAT SET THINGS UP (the classes `ci.workflow`, `infra.config`, `db.rules`, `dep.loose` and what is switched off in a setting; docs/code-safety.md):
 * builds, containers, clusters, clouds, web servers, the rules of hosted databases, app manifests and package lists.
 *
 * A setting mostly says by itself what it does, so more here is `sure` than in a program. What depends on where the machine stands (a database's port in a
 * compose file may be for one's own computer) is a lead for a reader.
 */
import { baseName, extOf, languageOf } from "../../project/lang.js";
import { type Rule } from "./rule.js";

type On = NonNullable<Rule["on"]>;
const yaml = (p: string): boolean => /\.ya?ml$/i.test(p);
const GITHUB: On = (p) => /(?:^|\/)(?:\.github\/workflows\/[^/]+|action)\.ya?ml$/i.test(p);
const BUILD: On = (_p, kind) => kind === "ci";
const OTHER_BUILD: On = (p, kind) => kind === "ci" && !GITHUB(p, kind);
const DOCKER: On = (p) => languageOf(p) === "Dockerfile" || /(?:^|\/)containerfile[^/]*$/i.test(p);
const COMPOSE: On = (p) => /(?:^|\/)(?:docker-)?compose[^/]*\.ya?ml$/i.test(p);
const CLUSTER: On = (p, kind) => yaml(p) && (kind === "infra" || kind === "config") && !COMPOSE(p, kind);
const SERVICES: On = (p, kind) => COMPOSE(p, kind) || CLUSTER(p, kind) || DOCKER(p, kind) || extOf(p) === "service";
const CLOUD: On = (p, kind) => (kind === "infra" || kind === "config") && /\.(?:tf|hcl|bicep|ya?ml|json|tpl|toml)$/i.test(p) && !COMPOSE(p, kind);
const TERRAFORM: On = (p) => /\.(?:tf|hcl)$/i.test(p);
const NGINX: On = (p, kind) => (/(?:^|\/)nginx[^/]*$|\.conf(?:\.\w+)?$/i.test(p) || /(?:^|\/)nginx\//i.test(p)) && (kind === "infra" || kind === "config" || kind === "source");
const APACHE: On = (p, kind) => /(?:^|\/)(?:\.htaccess|httpd[^/]*|apache[^/]*)$|\.conf$/i.test(p) && kind === "infra";
const SETTINGS: On = (p, kind) => kind === "config" || kind === "infra" || kind === "env_example" || /\.(?:properties|plist)$/i.test(p);
const FIREBASE: On = (p) => extOf(p) === "rules";
const FIREBASE_JSON: On = (p) => baseName(p) === "database.rules.json";
const NODE: On = (p) => baseName(p) === "package.json";
const PIP: On = (p) => /(?:^|\/)(?:requirements|constraints)[^/]*\.(?:txt|in)$/i.test(p);
const PACKAGES: On = (_p, kind) => kind === "manifest";

const DATA_PORTS = String.raw`(?:5432|3306|1433|1521|27017|6379|9200|9300|11211|5672|15672|5984|7474|8086|9042|2375|2181|9092|8529|28015)`;
const starts = (code: string): number[] => { const out = [0]; for (let i = code.indexOf("\n"); i >= 0; i = code.indexOf("\n", i + 1)) out.push(i + 1); return out; };

/** The stretches of a workflow that a shell or a script reads: from `run:` or `script:` to the first line that stands no deeper. */
function* scripts(code: string, keys: RegExp): Iterable<[number, string]> {
  let open = -1, from = 0;
  for (const at of starts(code)) {
    const eol = code.indexOf("\n", at);
    const line = code.slice(at, eol < 0 ? code.length : eol);
    const depth = line.length - line.trimStart().length;
    if (open >= 0 && line.trim() && depth <= open) { yield [from, code.slice(from, at)]; open = -1; }
    if (open >= 0) continue;
    const m = keys.exec(line);
    if (m) { open = depth + (line.trimStart().startsWith("- ") ? 2 : 0); from = at + m.index + m[0].length; }
  }
  if (open >= 0) yield [from, code.slice(from)];
}
const RUN = /(?:^|[\s-])(?:run|script)\s{0,40}:/;
const inScripts = (re: RegExp, keys = RUN) => function* (code: string): Iterable<number> { for (const [from, text] of scripts(code, keys)) for (const m of text.matchAll(re)) yield from + m.index; };

/** A Dockerfile's last stage never leaves root. */
function* staysRoot(code: string): Iterable<number> {
  let from = -1;
  let user = "";
  for (const m of code.matchAll(/^[ \t]{0,20}(FROM|USER)[ \t]{1,9}([^\s#]{1,200})/gim)) {
    if (m[1]!.toUpperCase() === "FROM") { from = m.index + (m[0].length - m[0].trimStart().length); user = /nonroot|distroless[^\s]{0,80}:nonroot/i.test(m[2]!) ? "nonroot" : ""; } else user = m[2]!;
  }
  if (from >= 0 && (user === "" || /^(?:root|0)(?::|$)/.test(user))) yield from;
}

/** `location /files { alias /data/files/; }`: `/files../secret` leads out of the folder. */
function* aliasGap(code: string): Iterable<number> {
  for (const m of code.matchAll(/\blocation\s{1,9}(?:\^~\s{1,9})?(\/[\w./-]{0,200})\s{0,9}\{([^{}]{0,2000})/g)) {
    if (!m[1]!.endsWith("/") && /\balias\s{1,9}[^;\n]{1,300}\/\s{0,3};/.test(m[2]!)) yield m.index;
  }
}

/** Tables a file makes in the open schema and never switches the rules on for. Only where the database itself answers people: Supabase, PostgREST. */
function* tablesNoRules(code: string, path: string): Iterable<number> {
  if (!/(?:^|\/)supabase\//.test(path) && !/\bauth\.uid\s?\(|\bto\s{1,9}(?:anon|authenticated)\b/i.test(code)) return;
  const bare = (t: string): string => t.replace(/"/g, "").replace(/^public\./i, "").toLowerCase();
  const on = new Set([...code.matchAll(/\balter\s{1,9}table\s{1,9}(?:if\s{1,9}exists\s{1,9})?(?:only\s{1,9})?([\w."]{1,140})\s{1,9}(?:enable|force)\s{1,9}row\s{1,9}level/gi)].map((m) => bare(m[1]!)));
  // Rules switched on by a loop over names.
  if (/\bexecute\b[^;]{0,200}enable\s{1,9}row\s{1,9}level/i.test(code)) return;
  for (const m of code.matchAll(/\bcreate\s{1,9}(?:unlogged\s{1,9})?table\s{1,9}(?:if\s{1,9}not\s{1,9}exists\s{1,9})?([\w."]{1,140})/gi)) {
    const name = bare(m[1]!);
    if (!name.includes(".") && !on.has(name)) yield m.index;
  }
}

/** The versions a package.json asks for, by what is wrong with them. */
const versions = (bad: RegExp) => function* (code: string): Iterable<number> {
  let within = false;
  for (const at of starts(code)) {
    let line = code.slice(at, Math.min(at + 600, code.indexOf("\n", at) < 0 ? code.length : code.indexOf("\n", at)));
    const opens = /"(?:dependencies|devDependencies|optionalDependencies|peerDependencies|resolutions|overrides)"\s{0,40}:\s{0,40}\{/.exec(line);
    if (opens) {
      // What stands in front of the list on its line is no package: `{"name":"x","dependencies":{`.
      line = " ".repeat(opens.index + opens[0].length) + line.slice(opens.index + opens[0].length);
      within = !/\}/.test(line) || bad.test(line);
    }
    else if (within && /^\s{0,20}\}/.test(line)) within = false;
    if (within) { const m = bad.exec(line); if (m) yield at + m.index; }
  }
};

const FOREIGN = String.raw`github\.(?:event\.(?:issue\.(?:title|body)|pull_request\.(?:title|body|head\.(?:ref|label|repo\.\w{1,30}))|comment\.body|review\.body|review_comment\.body|discussion\.(?:title|body)|head_commit\.(?:message|author\.\w{1,20})|commits\b|pages\b|workflow_run\.(?:head_branch|head_commit\.message|display_title))|head_ref)`;

export const CONFIG: readonly Rule[] = [
  // ---------------------------------------------------------- ci.workflow
  { id: "ci.foreign-code", cls: "ci.workflow", langs: null, on: GITHUB, sure: true, doubt: /\blabeled\b|\bauthor_association\b|^\s{0,20}environment\s{0,40}:/m, reach: "anyone", gain: "everything", where: /\b(?:pull_request_target|workflow_run)\b/, re: /\bref\s{0,40}:\s{0,40}["']?\$\{\{\s{0,3}(?:github\.event\.pull_request\.(?:head|merge_commit_sha)|github\.event\.workflow_run\.head|github\.head_ref|steps\.\w{1,40}\.outputs\.\w{0,20}(?:sha|ref))[^\n]{0,80}|\bref\s{0,40}:\s{0,40}["']?refs\/pull\/[^\n]{0,80}|\bgh\s{1,3}pr\s{1,3}checkout\b/g, what: "A build that holds the project's own rights fetches a stranger's code and works with it", fix: "Build a stranger's code only under `pull_request`, with no secrets. Keep what needs rights in a second build that never checks that code out." },
  { id: "ci.target", cls: "ci.workflow", langs: null, on: GITHUB, sure: false, re: /\bpull_request_target\b|\bworkflow_run\s{0,40}:/g, what: "A build a stranger can start runs with the project's own rights" },
  { id: "ci.inject", cls: "ci.workflow", langs: null, on: GITHUB, sure: true, doubt: /\bauthor_association\b/, reach: "anyone", gain: "everything", re: inScripts(new RegExp(String.raw`\$\{\{[^}\n]{0,120}\b${FOREIGN}`, "g")), what: "Words a stranger writes (a title, a comment, a branch's name) are put into a script before it runs", fix: "Give the value to the step as `env:` and use the variable in quotes inside the script." },
  { id: "ci.inject-input", cls: "ci.workflow", langs: null, on: GITHUB, sure: false, re: inScripts(/\$\{\{\s{0,3}(?:github\.event\.)?inputs\.[\w-]{1,60}/g), what: "What was typed into a form is put into a script before it runs" },
  { id: "ci.write-all", cls: "ci.workflow", langs: null, on: GITHUB, sure: true, reach: "insider", gain: "limited", re: /\bpermissions\s{0,40}:\s{0,40}["']?write-all\b/g, what: "Every step of the build may change everything in the repo", fix: "Say `permissions: contents: read` at the top, and give a job more only where it needs it." },
  { id: "ci.no-permissions", cls: "ci.workflow", langs: null, on: (p) => /(?:^|\/)\.github\/workflows\/[^/]+$/.test(p), sure: false, whereNot: /^\s{0,12}permissions\s{0,40}:/m, re: /^(?:on|"on"|'on')\s{0,40}:/gm, what: "What the build may do is not said, so it may do whatever the repo's settings allow" },
  { id: "ci.action-tag", cls: "ci.workflow", langs: null, on: GITHUB, sure: true, reach: "insider", gain: "limited", re: /\buses\s{0,40}:\s{0,40}["']?(?!\.\/|docker:|actions\/|github\/)[\w.-]{1,60}\/[\w./-]{1,120}@(?![0-9a-f]{40}\b)[\w./-]{1,80}/g, what: "An action of somebody else's is taken by a name that can be moved to other code", fix: "Write the full commit id after the `@`, with the version in a comment beside it." },
  { id: "ci.secret-shown", cls: "ci.workflow", langs: null, on: GITHUB, sure: true, reach: "insider", gain: "others_data", re: inScripts(/\b(?:echo|printf|print|console\.log)\b[^\n|>]{0,200}\$\{\{\s{0,3}secrets\.\w{1,80}\s{0,3}\}\}(?![^\n]{0,200}(?:[|>]|::add-mask))/g), unless: /::add-mask::/, what: "A secret is written into the build's log" },
  { id: "ci.all-secrets", cls: "ci.workflow", langs: null, on: GITHUB, sure: false, re: /\btoJSON\(\s{0,3}secrets\s{0,3}\)|\bsecrets\s{0,40}:\s{0,40}inherit\b/gi, what: "Every secret is handed on at once" },
  { id: "ci.self-hosted", cls: "ci.workflow", langs: null, on: GITHUB, sure: false, re: /\bruns-on\s{0,40}:[^\n]{0,60}\bself-hosted\b/g, what: "The build runs on a machine of your own, which a stranger's build could leave something on" },
  { id: "ci.artifact", cls: "ci.workflow", langs: null, on: GITHUB, sure: false, where: /\bworkflow_run\b/, re: /\buses\s{0,40}:\s{0,40}["']?[\w./-]{0,60}download-artifact@|\bgh\s{1,3}run\s{1,3}download\b/g, what: "What another build made, perhaps of a stranger's code, is used with the project's own rights" },
  { id: "ci.env-write", cls: "ci.workflow", langs: null, on: GITHUB, sure: false, where: /\b(?:pull_request_target|workflow_run|issue_comment|issues)\b/, re: /\$\{?GITHUB_(?:ENV|PATH)\b/g, what: "What a step writes here changes every step after it" },
  { id: "ci.pipe", cls: "ci.workflow", langs: null, on: BUILD, sure: false, gain: "limited", re: /\b(?:curl|wget)\b[^\n|;&]{0,240}\|[ \t]{0,9}(?:sudo[ \t]{1,9})?(?:ba|z)?sh\b|\b(?:ba|z)?sh[ \t]{1,9}<\([ \t]{0,9}curl\b/g, what: "The build fetches a script and runs it at once" },
  { id: "ci.other-inject", cls: "ci.workflow", langs: null, on: OTHER_BUILD, sure: false, re: /(?<!["'])\$\{?CI_(?:COMMIT_(?:TITLE|MESSAGE|DESCRIPTION|REF_NAME|BRANCH)|MERGE_REQUEST_(?:TITLE|DESCRIPTION|SOURCE_BRANCH_NAME))\b|<<\s{0,3}pipeline\.(?:git\.branch|parameters\.\w{1,40})|\bsh\s{0,3}\(?\s{0,3}"[^"\n]{0,200}\$\{(?:params|env\.(?:CHANGE_\w{1,30}|BRANCH_NAME|GIT_BRANCH))/g, what: "Words somebody else writes (a branch's name, a title) are put into a script before it runs" },
  { id: "ci.other-secret", cls: "ci.workflow", langs: null, on: OTHER_BUILD, sure: false, re: /\b(?:echo|printf)\b[^\n|>]{0,120}\$\{?\w{0,40}(?:TOKEN|SECRET|PASSWORD|API_KEY|PRIVATE_KEY)\b(?![^\n]{0,120}\|)/g, what: "A secret is written into the build's log" },

  // --------------------------------------------------------- infra.config
  { id: "docker.root", cls: "infra.config", langs: null, on: DOCKER, sure: true, reach: "none", gain: "limited", re: staysRoot, what: "The container runs as the machine's root account", fix: "Make an account without rights in the image and switch to it with `USER` before the last command." },
  { id: "docker.secret-layer", cls: "infra.config", langs: null, on: DOCKER, sure: true, reach: "insider", gain: "others_data", re: /^[ \t]{0,20}(?:ENV|ARG)[ \t]{1,9}\w{0,60}(?:SECRET|TOKEN|PASSWORD|PASSWD|API_?KEY|PRIVATE_?KEY|DATABASE_URL)(?!_(?:FILE|PATH|URL|NAME|TTL|EXPIR\w{1,9}|LENGTH|HEADER))\w{0,20}(?:[ \t]{0,3}=|[ \t]{1,9}|[ \t]{0,9}$)/gim, what: "A secret given to the build stays in the image, where whoever has the image can read it", fix: "Hand it over when the container starts, or for the build only with `RUN --mount=type=secret`." },
  { id: "docker.copy-env", cls: "infra.config", langs: null, on: DOCKER, sure: true, reach: "insider", gain: "others_data", re: /^[ \t]{0,20}(?:COPY|ADD)[ \t]{1,9}(?:[^\n]{0,120}[ \t/])?(?:\.env(?!\.(?:example|sample|template))|id_rsa|\.npmrc|\.aws|\.ssh)\b/gim, what: "A file of secrets is copied into the image" },
  { id: "docker.fetch", cls: "infra.config", langs: null, on: DOCKER, sure: false, gain: "limited", re: /^[ \t]{0,20}ADD[ \t]{1,9}[^\n]{0,60}https?:\/\/|\b(?:curl|wget)\b[^\n|;&]{0,240}\|[ \t]{0,9}(?:ba|z)?sh\b/gim, what: "The build fetches something and uses it without checking what came" },
  { id: "docker.latest", cls: "infra.config", langs: null, on: DOCKER, sure: true, reach: "none", gain: "hardening", re: /^[ \t]{0,20}FROM[ \t]{1,9}(?:--platform=\S{1,40}[ \t]{1,9})?(?!scratch\b|\$)[\w./-]{1,160}(?::latest\b|(?=[ \t]{0,9}$))/gim, unless: /^FROM[ \t]{1,9}[a-z][\w-]{0,30}[ \t]{0,9}$/, what: "The image under this one is whatever is newest on the day it is built" },
  { id: "infra.docker-socket", cls: "infra.config", langs: null, on: SERVICES, sure: true, reach: "insider", gain: "everything", re: /\/var\/run\/docker\.sock|\/run\/containerd\/containerd\.sock|\bdockerd?\b[^\n]{0,80}tcp:\/\/0\.0\.0\.0/g, what: "The container can give orders to the machine's own container service, and so owns the machine" },
  { id: "infra.privileged", cls: "infra.config", langs: null, on: SERVICES, sure: true, reach: "insider", gain: "everything", re: /\bprivileged\s{0,40}:\s{0,40}["']?true|\b(?:SYS_ADMIN|CAP_SYS_ADMIN|SYS_PTRACE|SYS_MODULE)\b|\bcap_add\s{0,40}:\s{0,9}\[?\s{0,9}-?\s{0,9}["']?ALL\b|\bhostPID\s{0,40}:\s{0,40}true|\bhostIPC\s{0,40}:\s{0,40}true/g, what: "The container has the machine's own powers" },
  { id: "infra.host-share", cls: "infra.config", langs: null, on: SERVICES, sure: false, re: /\bhostNetwork\s{0,40}:\s{0,40}true|\bnetwork_mode\s{0,40}:\s{0,40}["']?host\b|\bhostPath\s{0,40}:|^[ \t]{0,30}-[ \t]{1,9}["']?\/(?:etc|root|proc|sys|var|home)?:\//gm, what: "The container shares the machine's network or its files" },
  { id: "infra.pod-root", cls: "infra.config", langs: null, on: CLUSTER, sure: true, reach: "none", gain: "limited", re: /\brunAsUser\s{0,40}:\s{0,40}0\b|\brunAsNonRoot\s{0,40}:\s{0,40}false|\ballowPrivilegeEscalation\s{0,40}:\s{0,40}true/g, what: "The container runs as root, or may become it" },
  { id: "infra.db-port", cls: "infra.config", langs: null, on: COMPOSE, sure: false, re: new RegExp(String.raw`^[ \t]{0,30}-[ \t]{1,9}["']?(?:0\.0\.0\.0:)?\d{2,5}:${DATA_PORTS}\b`, "gm"), what: "A database's port is open on every address of the machine" },
  { id: "infra.no-password", cls: "infra.config", langs: null, on: (p, k) => SERVICES(p, k) || CLOUD(p, k), sure: true, reach: "insider", gain: "others_data", re: /\bALLOW_EMPTY_PASSWORD["']?\s{0,40}[:=]\s{0,40}["']?(?:yes|true|1)|\bMYSQL_ALLOW_EMPTY_PASSWORD\b|\bPOSTGRES_HOST_AUTH_METHOD["']?\s{0,40}[:=]\s{0,40}["']?trust|\bxpack\.security\.enabled["']?\s{0,40}[:=]\s{0,40}["']?false|\bALLOW_ANONYMOUS_LOGIN["']?\s{0,40}[:=]\s{0,40}["']?(?:yes|true)|--protected-mode\s{1,3}no\b|\bGF_AUTH_ANONYMOUS_ENABLED["']?\s{0,40}[:=]\s{0,40}["']?true|--anonymous-auth=true|--enable-skip-login|--insecure-port=[1-9]/g, what: "A service lets people in with no password" },
  { id: "infra.default-password", cls: "infra.config", langs: null, on: SERVICES, sure: false, re: /\b\w{0,40}(?:PASSWORD|PASS|SECRET)["']?\s{0,40}[:=]\s{0,40}["']?(?:postgres|password|admin|root|secret|changeme|example|guest|minioadmin|mysql|test)["']?[ \t]{0,3}$/gim, what: "A service has the password that everyone tries first" },
  { id: "infra.open-world", cls: "infra.config", langs: null, on: CLOUD, sure: false, re: /\b(?:cidr_blocks|ipv6_cidr_blocks|source_ranges|CidrIp|CidrIpv6|source_address_prefix(?:es)?|cidr_ipv4|sourceAddressPrefix)["']?\s{0,40}[:=]\s{0,40}\[?\s{0,9}["']?(?:0\.0\.0\.0\/0|::\/0|\*|Internet)/g, what: "The whole internet may connect" },
  { id: "infra.open-admin", cls: "infra.config", langs: null, on: CLOUD, sure: true, reach: "anyone", gain: "limited", re: new RegExp(String.raw`\b(?:from_port|FromPort|to_port|destination_port_range|ports)["']?\s{0,40}[:=]\s{0,40}\[?\s{0,3}["']?(?:22|3389|23|445|${DATA_PORTS.slice(3)}\b[^{}]{0,300}(?:0\.0\.0\.0\/0|::\/0)`, "g"), what: "A port for running the machine, or its database, is open to the whole internet", fix: "Let in only the addresses that need it, or reach it through a private network." },
  { id: "infra.public-bucket", cls: "infra.config", langs: null, on: CLOUD, sure: false, reach: "anyone", gain: "others_data", re: /\bacl["']?\s{0,40}=\s{0,40}["']public-read(?:-write)?["']|\bAccessControl["']?\s{0,40}:\s{0,40}["']?PublicRead(?:Write)?\b|\b(?:block_public_acls|block_public_policy|ignore_public_acls|restrict_public_buckets)\s{0,40}=\s{0,40}false|\b(?:BlockPublicAcls|BlockPublicPolicy|RestrictPublicBuckets)["']?\s{0,40}:\s{0,40}["']?false|["'](?:allUsers|allAuthenticatedUsers)["']|\ballow_(?:nested_items_to_be_public|blob_public_access)\s{0,40}=\s{0,40}true/g, what: "Files in this store are open to everyone" },
  { id: "infra.public-db", cls: "infra.config", langs: null, on: CLOUD, sure: true, reach: "anyone", gain: "limited", re: /\bpublicly_accessible\s{0,40}=\s{0,40}true|\bPubliclyAccessible["']?\s{0,40}:\s{0,40}["']?true|\bpublic_network_access_enabled\s{0,40}=\s{0,40}true/g, what: "The database can be reached from the whole internet" },
  { id: "infra.every-right", cls: "infra.config", langs: null, on: CLOUD, sure: true, doubt: /["']?\bEffect["']?\s{0,40}[:=]\s{0,40}["']?Deny\b/i, reach: "insider", gain: "everything", re: /["']?\bActions?["']?\s{0,40}[:=]\s{0,40}\[?\s{0,9}-?\s{0,9}["'](?:\*|\w{2,20}:\*)["']|\bactions\s{0,40}=\s{0,40}\[\s{0,9}["']\*["']|\bverbs\s{0,40}:\s{0,40}\[?\s{0,9}-?\s{0,9}["']\*["']|\bname\s{0,40}:\s{0,40}cluster-admin\b|["']roles\/(?:owner|editor)["']|["']arn:aws:iam::aws:policy\/AdministratorAccess["']/g, what: "An account is given every right there is", fix: "Name the few actions it needs, on the few things it needs them for." },
  { id: "infra.any-principal", cls: "infra.config", langs: null, on: CLOUD, sure: true, doubt: /["']?\bEffect["']?\s{0,40}[:=]\s{0,40}["']?Deny\b|\bs3:GetObject\b/i, reach: "anyone", gain: "others_data", re: /["']?\bPrincipals?["']?\s{0,40}[:=]\s{0,40}(?:["']\*["']|\{\s{0,9}["']?AWS["']?\s{0,40}[:=]\s{0,40}\[?\s{0,9}["']\*["'])/g, unless: /Condition/, what: "Anyone at all may use what this allows" },
  { id: "infra.metadata", cls: "infra.config", langs: null, on: TERRAFORM, sure: false, gain: "limited", re: /\bhttp_tokens\s{0,40}=\s{0,40}["']optional["']/g, what: "The machine's own keys can be asked for with a plain request from inside" },
  { id: "infra.not-locked", cls: "infra.config", langs: null, on: CLOUD, sure: true, reach: "none", gain: "hardening", re: /\b(?:storage_encrypted|encrypted|encryption_at_rest_enabled|enable_https_traffic_only|transit_encryption_enabled)\s{0,40}=\s{0,40}false/g, what: "What is kept or sent here is not locked" },
  { id: "infra.jwt-off", cls: "infra.config", langs: null, on: (p) => /(?:^|\/)supabase\/config\.toml$/.test(p), sure: false, re: /\bverify_jwt\s{0,40}=\s{0,40}false|\benable_confirmations\s{0,40}=\s{0,40}false|\benable_anonymous_sign_ins\s{0,40}=\s{0,40}true/g, what: "A function answers without a sign-in, or an account is made without the address being checked" },
  { id: "ngx.alias", cls: "infra.config", langs: null, on: NGINX, sure: true, reach: "anyone", gain: "others_data", re: aliasGap, what: "A missing slash lets `..` after this address lead out of the folder", fix: "End the `location` with a slash, as the `alias` does." },
  { id: "ngx.listing", cls: "infra.config", langs: null, on: (p, k) => NGINX(p, k) || APACHE(p, k), sure: false, reach: "anyone", gain: "limited", re: /\bautoindex\s{1,9}on\b|^\s{0,20}Options\b[^\n]{0,80}[+\s]Indexes\b/gm, what: "The server shows anyone the list of files in the folder" },
  { id: "ngx.proxy-any", cls: "infra.config", langs: null, on: NGINX, sure: false, re: /\bproxy_pass\s{1,9}(?:https?:\/\/)?\$(?:arg_|http_|uri|request_uri|1|host)\w{0,40}/g, what: "Where a request is passed on to comes from the request itself" },
  { id: "ngx.header-uri", cls: "infra.config", langs: null, on: NGINX, sure: true, reach: "anyone", gain: "limited", re: /\breturn\s{1,9}30\d\s{1,9}[^;\n]{0,160}\$(?:uri|document_uri)\b|\brewrite\s[^;\n]{0,160}\$(?:uri|document_uri)\b[^;\n]{0,40}\b(?:redirect|permanent)/g, what: "An address with a new line in it can write headers of its own into the answer", fix: "Use `$request_uri`, which keeps what was sent as it was." },
  { id: "ngx.trust-all", cls: "infra.config", langs: null, on: NGINX, sure: true, reach: "anyone", gain: "limited", re: /\bset_real_ip_from\s{1,9}(?:0\.0\.0\.0\/0|::\/0)/g, what: "Whoever connects may say which address they come from" },
  { id: "ngx.old-lock", cls: "infra.config", langs: null, on: NGINX, sure: true, reach: "none", gain: "limited", re: /\bssl_protocols\s[^;\n]{0,80}\b(?:SSLv[23]|TLSv1(?:\.1)?(?=[\s;]))|\bproxy_ssl_verify\s{1,9}off\b/g, what: "Connections with locks that are broken are still taken, or the server behind is not checked" },
  { id: "ngx.status", cls: "infra.config", langs: null, on: NGINX, sure: false, re: /\bstub_status\b|\blocation\s{1,9}[=~^* ]{0,5}\/(?:admin|phpmyadmin|_debug|metrics|actuator|server-status)\b/g, whereNot: /\b(?:allow\s{1,9}[\d.]|deny\s{1,9}all|auth_basic|auth_request|internal;)/, what: "A page for running the server can be reached, and nothing here asks who comes" },
  { id: "ngx.cors-echo", cls: "web.headers", langs: null, on: NGINX, sure: false, gain: "others_data", re: /\badd_header\s{1,9}["']?Access-Control-Allow-Origin["']?\s{1,9}["']?\$(?:http_origin|cors)/gi, what: "Any site that asks is told it may read the answer" },
  { id: "cfg.cors-star", cls: "web.headers", langs: null, on: CLOUD, sure: false, gain: "limited", re: /["']?Access-Control-Allow-Origin["']?[^\n]{0,60}["']\*["']|\ballowed_origins\s{0,40}=\s{0,40}\[\s{0,3}["']\*["']|\ballowOrigins?["']?\s{0,40}:\s{0,40}\[?\s{0,9}-?\s{0,3}["']\*["']/gi, what: "Every site may read what this answers" },

  // ------------------------------------------- settings of a running program
  { id: "cfg.debug", cls: "data.transport", langs: null, on: SETTINGS, sure: false, gain: "limited", re: /\b(?:APP_DEBUG|FLASK_DEBUG|DJANGO_DEBUG|WP_DEBUG)["']?\s{0,40}[=:]\s{0,40}["']?(?:true|1)\b|\bspring\.h2\.console\.enabled\s{0,40}=\s{0,40}true|\bmanagement\.endpoints\.web\.exposure\.include\s{0,40}=\s{0,40}\*|\bserver\.error\.include-stacktrace\s{0,40}=\s{0,40}always|<customErrors\s{1,9}mode=["']Off["']|<compilation\b[^>\n]{0,120}\bdebug=["']true["']/gi, what: "What is meant for developers is switched on" },
  { id: "cfg.app-plain", cls: "data.transport", langs: null, on: (p) => /\.(?:xml|plist)$/i.test(p) || /(?:^|\/)app\.json$/.test(p), sure: true, reach: "insider", gain: "limited", re: /\busesCleartextTraffic["']?\s{0,40}[=:]\s{0,40}["']?true|\bcleartextTrafficPermitted=["']true["']|<key>\s{0,3}NSAllowsArbitraryLoads\s{0,3}<\/key>\s{0,30}<true\s{0,3}\/>/g, what: "The app may talk over connections that are not locked" },
  { id: "cfg.app-debug", cls: "data.transport", langs: null, on: (p) => extOf(p) === "xml", sure: true, reach: "insider", gain: "limited", re: /\bandroid:debuggable=["']true["']/g, what: "Anyone with the phone in hand can look inside the running app" },
  { id: "cfg.app-backup", cls: "data.client", langs: null, on: (p) => extOf(p) === "xml", sure: false, gain: "limited", re: /\bandroid:allowBackup=["']true["']/g, what: "What the app keeps can be copied off the phone" },
  { id: "cfg.app-powers", cls: "data.client", langs: null, on: (p) => /(?:^|\/)tauri\.conf\.json$|(?:^|\/)manifest\.json$/.test(p), sure: false, gain: "everything", re: /["']all["']\s{0,40}:\s{0,40}true|["']dangerous\w{1,60}["']\s{0,40}:\s{0,40}(?:true|\[)|["']<all_urls>["']/g, what: "A page inside the app, or the add-on, is given more powers than it says it needs" },

  // ------------------------------------------------- db.rules (not a policy)
  { id: "db.no-rules", cls: "db.rules", langs: ["SQL"], sure: false, re: tablesNoRules, what: "A table is made and its rules are not switched on in this file, so whoever has the public key may read and change it" },
  { id: "fb.write-open", cls: "db.rules", langs: null, on: FIREBASE, sure: true, reach: "anyone", gain: "others_data", re: /\ballow\s{1,9}(?=[\w,\s]{0,60}\b(?:write|update|delete)\b)\w{3,8}(?:\s{0,3},\s{0,3}\w{3,8}){0,6}\s{0,40}(?::\s{0,40}if\s{1,9}true\b|;)/g, what: "Anyone may write this, signed in or not" },
  { id: "fb.open", cls: "db.rules", langs: null, on: FIREBASE, sure: false, reach: "anyone", gain: "others_data", re: /\ballow\s{1,9}(?:read|get|list|create)(?:\s{0,3},\s{0,3}(?:read|get|list|create)){0,3}\s{0,40}(?::\s{0,40}if\s{1,9}true\b|;)/g, what: "Anyone may read this, or put something in, signed in or not" },
  { id: "fb.any-user", cls: "db.rules", langs: null, on: FIREBASE, sure: false, re: /\ballow\s{1,9}[\w,\s]{3,80}:\s{0,40}if\s{1,9}(?:request\.auth\s{0,3}!=\s{0,3}null|request\.auth\.uid\s{0,3}!=\s{0,3}null|isSignedIn\(\)|signedIn\(\))\s{0,3};/g, what: "Whoever has an account may do this to everyone's records" },
  { id: "fb.until", cls: "db.rules", langs: null, on: FIREBASE, sure: true, reach: "anyone", gain: "others_data", re: /\bif\s{1,9}request\.time\s{0,3}<\s{0,3}timestamp\.date\(/g, what: "Everything is open until a date" },
  { id: "fb.json-write-open", cls: "db.rules", langs: null, on: FIREBASE_JSON, sure: true, reach: "anyone", gain: "others_data", re: /["']\.write["']\s{0,40}:\s{0,40}["']?true\b/g, what: "Anyone may write this, signed in or not" },
  { id: "fb.json-open", cls: "db.rules", langs: null, on: FIREBASE_JSON, sure: false, reach: "anyone", gain: "others_data", re: /["']\.read["']\s{0,40}:\s{0,40}["']?true\b/g, what: "Anyone may read this, signed in or not" },
  { id: "fb.json-any-user", cls: "db.rules", langs: null, on: FIREBASE_JSON, sure: false, re: /["']\.(?:read|write)["']\s{0,40}:\s{0,40}["']\s{0,3}auth\s{0,3}!==?\s{0,3}null\s{0,3}["']/g, what: "Whoever has an account may do this to everyone's records" },

  // ------------------------------------------------------------ dep.loose
  { id: "dep.script", cls: "dep.loose", langs: null, on: NODE, sure: true, reach: "insider", gain: "everything", re: /"(?:pre|post)?(?:install|prepare|prepublish)"\s{0,40}:\s{0,40}"[^"\n]{0,300}(?:\bcurl\b|\bwget\b|https?:\/\/|\bnode\s{1,3}-e\b|\beval\b|\bbase64\b)[^"\n]{0,300}"/g, what: "Installing the packages also downloads something or runs a hidden line" },
  { id: "dep.git", cls: "dep.loose", langs: null, on: NODE, sure: true, reach: "insider", gain: "limited", re: versions(/"[^"\n]{1,200}"\s{0,40}:\s{0,40}"(?:git(?:\+\w{2,5})?:|git@|github:|gitlab:|bitbucket:|https?:\/\/|[\w-]{1,60}\/[\w.-]{1,100}(?:#|"))(?![^"\n]{0,300}#[0-9a-f]{40}")/), what: "A package is taken straight from an address, so its owner can change what you get" },
  { id: "dep.any-version", cls: "dep.loose", langs: null, on: NODE, sure: true, reach: "insider", gain: "limited", re: versions(/"[^"\n]{1,200}"\s{0,40}:\s{0,40}"(?:latest|next|\*|x|>=?\s{0,3}[\d.]{1,20}|)"/), what: "Whichever version of a package is newest is taken" },
  { id: "dep.pip-loose", cls: "dep.loose", langs: null, on: PIP, sure: true, reach: "insider", gain: "limited", re: /^[ \t]{0,20}(?:-e[ \t]{1,9})?(?:[\w.\[\]-]{1,100}[ \t]{0,3}@[ \t]{0,3})?(?:git|hg|svn)\+\w{2,6}:\/\/(?![^\n]{0,300}@[0-9a-f]{40}\b)|^[ \t]{0,20}(?:--(?:extra-)?index-url|-i|--find-links|-f|--trusted-host)[ \t=]{1,9}(?:http:\/\/)?(?=http:\/\/|\w)(?!https:\/\/pypi\.org)[^\n]{1,200}/gm, unless: /^(?:-i|--index-url)[ \t=]{1,9}https:/, what: "Packages are taken from an address, or from a second place where a stranger's package of the same name can win" },
  { id: "dep.pip-free", cls: "dep.loose", langs: null, on: PIP, sure: true, reach: "none", gain: "limited", re: /^[ \t]{0,20}[A-Za-z][\w.-]{0,100}(?:\[[\w,.-]{1,100}\])?[ \t]{0,9}(?:#[^\n]{0,200})?$/gm, what: "Whichever version of a package is newest is taken" },
  { id: "dep.http", cls: "dep.loose", langs: null, on: PACKAGES, sure: true, reach: "insider", gain: "everything", re: /\b(?:registry|index-url|source|url|repository|repositories|uri|setUrl|maven)\b[^\n]{0,60}\bhttp:\/\/(?!localhost|127\.|(?:www\.)?w3\.org|maven\.apache\.org\/(?:POM|xsd))[\w.-]{3,120}|\ballowInsecureProtocol\s{0,40}=?\s{0,3}(?:true|\(true\))/g, unless: /^repository["']?\s{0,40}:\s{0,40}(?:\{|["'](?!http:\/\/[\w.-]{3,80}\/(?:maven|npm|simple)))/, what: "Packages come over an open connection, where they can be swapped on the way" },
  { id: "dep.moving", cls: "dep.loose", langs: null, on: PACKAGES, sure: true, reach: "insider", gain: "limited", re: /^[ \t]{0,20}gem[ \t(]{1,5}["'][\w-]{1,80}["'][^\n]{0,120}(?:git|github)\s{0,40}(?:=>|:)(?![^\n]{0,200}ref)|\b(?:implementation|api|compile|classpath)[ \t(]{1,5}["'][\w.-]{1,100}:[\w.-]{1,100}:(?:\+|latest\.\w{1,12}|\d{1,4}\.\+)["']|^[ \t]{0,20}[\w-]{1,80}[ \t]{0,40}=[ \t]{0,40}(?:"\*"|\{[^}\n]{0,120}\bgit[ \t]{0,3}=(?![^}\n]{0,200}\brev\b))|<version>\s{0,3}(?:LATEST|RELEASE)\s{0,3}<\/version>|\bbranch\s{0,40}:\s{0,40}"(?:main|master)"/gm, what: "A package can change under you: it has no fixed version" },
];

