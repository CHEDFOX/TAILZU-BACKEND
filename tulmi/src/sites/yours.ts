/**
 * WHOSE SEARCH IT IS (docs/sites.md "Finding a site"): what is theirs is put before what is everybody's.
 *
 *   yoursFirst(q, rows, whose)   the search's rows with, above them: the sites they have already that answer it, their work's own site
 *                                ("acme" for somebody at acme.com), and their team's own corner of a service ("acme slack", "jira acme")
 *
 * Their work is the part after the @ of the address their account is confirmed at, and never one that belongs to a mail company. It is looked at only
 * against what they typed, on this server, and goes nowhere.
 */
import { catalogFor } from "./catalog.js";
import { carriesName, fromCatalog, nameOfHost, rowLine, type FoundSite } from "./find.js";
import { publicHost, siteOf } from "./gate.js";

export interface Whose {
  sites: ReadonlyArray<{ site: string; who?: string }>;
  /** Confirmed, or left out. */
  email?: string;
}

/** Addresses anybody can have: they say nothing of where somebody works. */
const MAIL = /^(?:gmail|googlemail|yahoo|ymail|rocketmail|outlook|hotmail|live|msn|icloud|me|mac|aol|proton|protonmail|pm|zoho|zohomail|rediffmail|gmx|web|mail|yandex|qq|163|126|naver|hey|fastmail|tutanota|duck|privaterelay)\./i;

/** Services where every team has an address of its own. */
const TEAMS: Readonly<Record<string, [name: string, host: string]>> = {
  slack: ["Slack", "slack.com"], jira: ["Jira", "atlassian.net"], confluence: ["Confluence", "atlassian.net"], atlassian: ["Atlassian", "atlassian.net"], zendesk: ["Zendesk", "zendesk.com"],
  freshdesk: ["Freshdesk", "freshdesk.com"], okta: ["Okta", "okta.com"], sharepoint: ["SharePoint", "sharepoint.com"], bamboohr: ["BambooHR", "bamboohr.com"], greythr: ["greytHR", "greythr.com"], keka: ["Keka", "keka.com"],
};
const FILLER = new Set(["login", "log", "in", "sign", "signin", "my", "our", "the", "at", "for", "work", "team", "account", "app", "web", "portal", "workspace", "company", "help", "download", "vs", "and", "or"]);

const row = (site: string, name: string, category: string): FoundSite => {
  const e = catalogFor(site);
  return e && e.host === site ? { ...fromCatalog(e), line: rowLine(category, site) } : { id: `site:${site}`, name, host: site, signIn: `https://${site}/`, category, checked: false, line: rowLine(category, site) };
};

/** "acme slack", "slack for acme" → acme.slack.com. Only with the team's name in it: nobody's is guessed. */
export function teamSite(q: string): FoundSite | null {
  const words = q.toLowerCase().split(/[^a-z0-9-]+/).filter(Boolean), which = words.filter((w) => TEAMS[w]);
  const team = words.filter((w) => !TEAMS[w] && !FILLER.has(w));
  if (which.length !== 1 || team.length !== 1 || !/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/.test(team[0]!)) return null;
  const [name, host] = TEAMS[which[0]!]!;
  return row(`${team[0]}.${host}`, `${team[0]![0]!.toUpperCase()}${team[0]!.slice(1)} on ${name}`, "Your team's");
}

function workSite(q: string, email?: string): FoundSite | null {
  const typed = /^[^\s@:/]+@([a-z0-9.-]+\.[a-z]{2,})$/i.exec(q.trim())?.[1];
  const at = (typed ?? email?.split("@")[1] ?? "").toLowerCase();
  if (!at || MAIL.test(at) || !publicHost(at) || (!typed && !carriesName(at, q))) return null;
  return row(siteOf(at), nameOfHost(at), "Your work");
}

export function yoursFirst(q: string, rows: readonly FoundSite[], whose: Whose): FoundSite[] {
  const said = q.replace(/\s+/g, " ").trim();
  if (said.length < 2) return [...rows];
  const have = new Map(whose.sites.map((s) => [s.site, s]));
  const theirs = whose.sites.filter((s) => !rows.some((r) => r.host === s.site) && !said.includes(".") && carriesName(s.site, said))
    .map((s) => row(s.site, catalogFor(s.site)?.name ?? nameOfHost(s.site), s.who ?? "Added"));
  const extra = [workSite(said, whose.email), teamSite(said)].filter((r): r is FoundSite => !!r);
  const out: FoundSite[] = [];
  for (const r of [...rows.filter((x) => have.has(x.host)), ...theirs, ...extra, ...rows]) if (!out.some((x) => x.host === r.host)) out.push(r);
  return out;
}
