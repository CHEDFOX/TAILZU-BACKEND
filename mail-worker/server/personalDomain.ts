// THE DOMAIN PEOPLE'S OWN ADDRESSES ARE ON (personal.ts). The setting (MAIL_PERSONAL_DOMAIN) alone gives nobody an address: the domain is
// opened by `cli.ts personal`, which puts it on the mail server, looks that nobody else's mailboxes are on it (a slip in the setting would
// hand out addresses on the company's own domain), and waits until its records are in place (an address that gets no mail is worse than none).
import { config } from "./config.ts";
import { db } from "./db.ts";
import { check, expected, type DnsRecord, type Lookup } from "./dns.ts";
import { accounts, domains } from "./stalwart.ts";

/** The domain, while it gives out addresses; else "". */
export function openDomain(): string {
  const open = (db.prepare("SELECT value FROM meta WHERE key = 'personal_domain'").get() as { value?: string } | undefined)?.value;
  return config.personalDomain && open === config.personalDomain ? open : "";
}

/** Opens it, or says what is missing: the records to add, each checked. Safe to run again. */
export async function openPersonalDomain(dns?: Lookup): Promise<{ domain: string; records: DnsRecord[]; open: boolean }> {
  const domain = config.personalDomain;
  if (!domain) throw new Error("MAIL_PERSONAL_DOMAIN is not set");
  const id = (await domains.list()).find((d) => d.name.toLowerCase() === domain)?.id;
  if (id) {
    const people = new Set((db.prepare("SELECT account_id FROM companies WHERE domain LIKE '%@' || ?").all(domain) as { account_id: string }[]).map((r) => r.account_id));
    const others = (await accounts.list()).filter((a) => !people.has(a.id) && (a.domainId === id || Object.values(a.aliases ?? {}).some((x) => x.domainId === id)));
    if (others.length) throw new Error(`${domain} already has somebody else's mailboxes on it (${others.length}). People's addresses need a domain of their own.`);
  }
  const zone = (await domains.get(id ?? await domains.ensure(domain)))?.dnsZoneFile ?? "";
  const records = (await check(expected(domain, zone), dns)).filter((r) => r.required);
  // A domain just made may not have its signing key yet: without one its mail is not trusted, so it is not open either.
  const open = records.some((r) => r.kind === "DKIM") && records.every((r) => r.status === "ok");
  if (open) db.prepare("INSERT INTO meta (key, value) VALUES ('personal_domain', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(domain);
  return { domain, records, open };
}
