/**
 * CHECKS EVERY ADDRESS IN THE SITE DIRECTORY (src/sites/catalog.ts SITE_CATALOG, src/sites/directory.ts; directory/named.ts), by hand:
 *
 *   npx tsx scripts/verify-site-directory.ts            every entry
 *   npx tsx scripts/verify-site-directory.ts myntra ola only these ids
 *   npx tsx scripts/verify-site-directory.ts --named    only the sites found by name alone
 *
 * For each entry it opens the sign-in start (`signIn`) over https with curl, the certificate checked against the
 * system's (or the proxy's) trust, following the site's own redirects, and says:
 *
 *   ok        it answered over a good certificate and stayed on the entry's host (any answer counts, a 403 too: many
 *             shops refuse a data centre, and a refusal from the right host over the right certificate is the right host)
 *   elsewhere the front page sends visitors to another company's address: the entry is wrong or the site moved
 *   quiet     the front page never answered from here, but the address's certificate is valid and names it
 *   refused   the site cut this data centre off before a page (a reset, an empty reply, the proxy let in nowhere: Indian
 *             utilities and food chains often do), and Google's favicon service holds a logo for exactly that address, or
 *             one of the site's own apps on Google Play links it: a live site that refuses the checker, not a wrong one.
 *             Never for a bad certificate, which is always dead
 *   dead      no answer at all (no such name, a bad certificate, nothing listening, too slow)
 *
 * It exits 1 when anything is not ok, so a change to the list can be checked before it is reviewed. Nothing here runs on
 * the server: a curl per site, eight at a time (AT_ONCE=<n> for more).
 */
import { execFile } from "node:child_process";
import { SITE_CATALOG } from "../src/sites/catalog.js";
import { NAMED_SITES } from "../src/sites/directory/named.js";
import { COMPANY_HANDOFFS } from "../src/sites/handoffs.js";

const UA = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36";
const AT_ONCE = Number(process.env.AT_ONCE ?? 8);

interface Seen { id: string; host: string; start: string; code: string; final: string; verdict: "ok" | "quiet" | "refused" | "elsewhere" | "dead"; why?: string }

/**
 * A front page that never answers a data centre (MakeMyTrip and Goibibo hold the connection open): the address is still
 * checked as far as it can be from here, by its certificate. Verified, and naming the host: "quiet", counted as fine and
 * listed. Anything less is dead.
 */
function certificateOf(start: string): Promise<string | null> {
  return new Promise((done) => {
    execFile("curl", ["-sv", "--http1.1", "-o", "/dev/null", "-m", "15", start], (_err, _out, stderr) => {
      const log = String(stderr);
      const subject = /subject: ([^\n]+)/.exec(log)?.[1]?.trim();
      done(/SSL certificate verify ok/.test(log) && subject ? subject : null);
    });
  });
}

const curlOut = (args: string[]): Promise<string> =>
  new Promise((done) => execFile("curl", args, { maxBuffer: 8 << 20 }, (_err, out) => done(String(out))));

/** Whether Google's favicon service holds a logo for the address, with or without "www." (404 for one it never saw). */
async function googleKnows(host: string): Promise<boolean> {
  for (const u of [`https://www.${host}`, `https://${host}`]) {
    const svc = `https://t1.gstatic.com/faviconV2?client=SOCIAL&type=FAVICON&fallback_opts=TYPE,SIZE,URL&url=${encodeURIComponent(u)}&size=64`;
    if ((await curlOut(["-sS", "-o", "/dev/null", "-m", "15", "-w", "%{http_code}", svc])).trim() === "200") return true;
  }
  return false;
}

/** Or whether one of the site's own apps on Google Play links exactly this address (BSNL's links bsnl.co.in). */
async function appLinks(host: string, name: string, cc: string): Promise<boolean> {
  const search = await curlOut(["-sS", "-m", "20", "-A", "Mozilla/5.0", `https://play.google.com/store/search?q=${encodeURIComponent(name)}&c=apps&gl=${cc}&hl=en`]);
  const ids = [...new Set([...search.matchAll(/\/store\/apps\/details\?id=([A-Za-z0-9._]+)/g)].map((m) => m[1]!))].slice(0, 5);
  const own = new RegExp(`"https?://(www\\.)?${host.replace(/\./g, "\\.")}[/"]`);
  for (const id of ids) {
    const page = await curlOut(["-sS", "-m", "20", "-A", "Mozilla/5.0", `https://play.google.com/store/apps/details?id=${id}&hl=en`]);
    if (own.test(page)) return true;
  }
  return false;
}

/** A cut-off before any page, not a certificate's fault: reset (35), empty reply (52), the tunnel refused (56). */
const CUT_OFF = /\((35|52|56)\)/;

const onSite = (h: string, site: string): boolean => h === site || h.endsWith(`.${site}`);

/**
 * Where a site sends a visitor from ABROAD (this check runs from a data centre that is not in India), the same company's
 * international address: from India the site stays on its own. Each line is a fact looked at by hand, not a way round a
 * failure: anything else that ends elsewhere fails.
 */
const ABROAD: Readonly<Record<string, string>> = {
  caratlane: "caratlane.us",
};

function check(id: string, host: string, start: string, name: string, cc: string, http1 = false): Promise<Seen> {
  return new Promise((done) => {
    execFile("curl", [
      ...(http1 ? ["--http1.1"] : []), "-sS", "-o", "/dev/null", "-L", "--max-redirs", "8", "-m", "25", "--compressed", "-A", UA,
      "-H", "Accept: text/html,application/xhtml+xml;q=0.9,*/*;q=0.8", "-H", "Accept-Language: en;q=0.9",
      "-w", "%{http_code} %{url_effective}", start,
    ], (err, stdout, stderr) => {
      const [code = "000", final = ""] = String(stdout).trim().split(" ");
      // Some front doors drop an HTTP/2 stream from a data centre (curl 92): asked again over HTTP/1.1.
      if (code === "000" && !http1 && /\(92\)|HTTP\/2/.test(String(stderr))) return void check(id, host, start, name, cc, true).then(done);
      if (code === "000") {
        const why = String(stderr || err?.message || "").trim().slice(0, 120);
        if (CUT_OFF.test(why) && !/SSL certificate problem/.test(why)) {
          return void (async () => {
            const cut = why.split("\n")[0];
            if (await googleKnows(host)) return done({ id, host, start, code, final, verdict: "refused", why: `${cut}; Google holds its logo` });
            if (await appLinks(host, name, cc)) return done({ id, host, start, code, final, verdict: "refused", why: `${cut}; its own app links it` });
            done({ id, host, start, code, final, verdict: "dead", why });
          })();
        }
        return void certificateOf(start).then((subject) => done(subject && /\(28\)/.test(why)
          ? { id, host, start, code, final, verdict: "quiet", why: `no answer from here; certificate verified: ${subject}` }
          : { id, host, start, code, final, verdict: "dead", why }));
      }
      let fh = "";
      try { fh = new URL(final).hostname.toLowerCase(); } catch { /* kept empty */ }
      // Trello's own sign-in is Atlassian's, Microsoft 365's Microsoft's: where the app lets a sign-in go on, so may this.
      if (!onSite(fh, host) && !(ABROAD[id] && onSite(fh, ABROAD[id]!)) && !COMPANY_HANDOFFS.some((h) => onSite(fh, h))) return done({ id, host, start, code, final, verdict: "elsewhere", why: `ends on ${fh || final}` });
      done({ id, host, start, code, final, verdict: "ok" });
    });
  });
}

const only = new Set(process.argv.slice(2).filter((a) => !a.startsWith("--")));
const todo = [...(process.argv.includes("--named") ? [] : SITE_CATALOG), ...NAMED_SITES].filter((e) => !only.size || only.has(e.id));
const out: Seen[] = [];
let next = 0;
await Promise.all(Array.from({ length: AT_ONCE }, async () => {
  while (next < todo.length) {
    const e = todo[next++]!;
    out.push(await check(e.id, e.host, e.signIn, e.name, (e.regions ?? []).find((r) => /^[A-Z]{2}$/.test(r)) ?? "US"));
  }
}));

const ORDER = { dead: 0, elsewhere: 1, refused: 2, quiet: 3, ok: 4 } as const;
out.sort((a, b) => ORDER[a.verdict] - ORDER[b.verdict] || a.id.localeCompare(b.id));
for (const s of out) console.log(`${s.verdict.padEnd(9)} ${s.code} ${s.id.padEnd(20)} ${s.start}  ->  ${s.final}${s.why ? `  (${s.why})` : ""}`);
const bad = out.filter((s) => s.verdict === "dead" || s.verdict === "elsewhere");
const quiet = out.filter((s) => s.verdict === "quiet").length;
const refused = out.filter((s) => s.verdict === "refused").length;
console.log(`\n${out.length - bad.length - quiet - refused} ok, ${quiet} quiet (certificate only), ${refused} refused (cut this checker off; Google knows them), ${bad.length} not, of ${out.length}`);
process.exit(bad.length ? 1 : 0);
