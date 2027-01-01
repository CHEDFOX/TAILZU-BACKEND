// A stand-in mail server for the tests: Stalwart's JMAP as the worker uses it (admin objects, one mailbox by impersonation, uploads), with
// messages, threads, drafts and sending kept in memory. It records every method asked, to check what the worker did.
import http from "node:http";

type Obj = Record<string, unknown> & { id: string };
export type FakeEmail = Obj & { threadId: string; mailboxIds: Record<string, boolean>; keywords: Record<string, boolean>; receivedAt: string };

export function fakeStalwart() {
  const store = { Domain: [{ id: "d0", name: "xooteq.online" }] as Obj[], Account: [] as Obj[], WebHook: [] as Obj[], Action: [] as Obj[] };
  const emails: FakeEmail[] = [];
  const calls: { method: string; args: Record<string, unknown> }[] = [];
  const submitted: string[] = [];
  /** What the next sends answer: "refused" (nothing goes), or "lost" (it goes, and the answer never comes back). */
  const next: { send: ("refused" | "lost")[] } = { send: [] };
  let seq = 1;
  const MAILBOXES: { id: string; name: string; role: string | null; parentId: string | null }[] = [
    { id: "in", name: "Inbox", role: "inbox", parentId: null }, { id: "dr", name: "Drafts", role: "drafts", parentId: null },
    { id: "se", name: "Sent", role: "sent", parentId: null }, { id: "jk", name: "Junk", role: "junk", parentId: null },
    { id: "tr", name: "Trash", role: "trash", parentId: null },
  ];
  /** A JMAP filter over one stored email: inMailbox, and AND / OR / NOT of filters. */
  const matches = (e: FakeEmail, f: Record<string, unknown> | undefined): boolean => {
    if (!f) return true;
    if (f.operator) {
      const cs = (f.conditions ?? []) as Record<string, unknown>[];
      return f.operator === "AND" ? cs.every((c) => matches(e, c)) : f.operator === "OR" ? cs.some((c) => matches(e, c)) : !cs.some((c) => matches(e, c));
    }
    if (typeof f.inMailbox === "string") return !!e.mailboxIds[f.inMailbox];
    // JMAP's text filter: the words anywhere in who it is from, the subject or the body (as Stalwart's full-text search finds them).
    if (typeof f.text === "string") {
      const hay = JSON.stringify([e.from, (e as { subject?: unknown }).subject, (e as { preview?: unknown }).preview, (e as { bodyValues?: unknown }).bodyValues]).toLowerCase();
      return hay.includes(f.text.toLowerCase());
    }
    return true;
  };
  const counts = (id: string) => {
    const inIt = emails.filter((e) => e.mailboxIds[id]);
    const threads = new Set(inIt.map((e) => e.threadId));
    const unread = new Set(inIt.filter((e) => !e.keywords.$seen).map((e) => e.threadId));
    return { totalThreads: threads.size, unreadThreads: unread.size };
  };
  const pick = (e: FakeEmail, props?: string[]) => (props ? Object.fromEntries(Object.entries(e).filter(([k]) => k === "id" || props.includes(k))) : e);

  const server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const send = (code: number, body: unknown) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
      const user = Buffer.from(String(req.headers.authorization ?? "").replace(/^Basic /, ""), "base64").toString().split(":")[0] ?? "";
      if (req.method === "GET" && req.url === "/.well-known/jmap") {
        return send(200, { username: user, capabilities: {}, accounts: { a1: {} }, primaryAccounts: { "urn:stalwart:jmap": "admin1", "urn:ietf:params:jmap:mail": "mail1" } });
      }
      if (req.method === "POST" && req.url?.startsWith("/jmap/upload/")) return send(200, { blobId: `b${seq++}`, size: raw.length, type: "application/sieve" });
      // A blob's bytes (an attachment): "file <blobId>", as its type was asked for.
      if (req.method === "GET" && req.url?.startsWith("/jmap/download/")) {
        const [, , , , blob] = req.url.split("?")[0]!.split("/");
        const type = new URL(req.url, "http://x").searchParams.get("accept") ?? "application/octet-stream";
        res.writeHead(200, { "content-type": type }); return res.end(`file ${decodeURIComponent(blob ?? "")}`);
      }
      if (req.method !== "POST" || req.url !== "/jmap/") return send(404, {});
      const { methodCalls } = JSON.parse(raw) as { methodCalls: [string, Record<string, unknown>, string][] };
      const done = new Map<string, Record<string, unknown>>();
      const out = methodCalls.map(([m, a, id]) => {
        calls.push({ method: m, args: a });
        // back-references: "#ids": { resultOf, path }
        const ref = a["#ids"] as { resultOf: string; path: string } | undefined;
        let ids = a.ids as string[] | undefined;
        if (ref) {
          const prev = done.get(ref.resultOf) ?? {};
          const list = (prev.list ?? []) as Record<string, unknown>[];
          ids = ref.path === "/ids" ? (prev.ids as string[])
            : ref.path === "/list/*/threadId" ? [...new Set(list.map((x) => String(x.threadId)))]
            : list.flatMap((t) => (t.emailIds as string[]) ?? []);
        }
        const answer = ((): [string, Record<string, unknown>] => {
          const x = /^x:(\w+)\/(get|set)$/.exec(m);
          if (x) {
            const list = store[x[1] as keyof typeof store];
            if (x[2] === "get") return [m, { list: a.ids ? list.filter((o) => (a.ids as string[]).includes(o.id)) : list }];
            const created: Record<string, { id: string }> = {}, notCreated: Record<string, unknown> = {};
            for (const [k, v] of Object.entries((a.create ?? {}) as Record<string, Record<string, unknown>>)) {
              // One mailbox a name on a domain.
              if (x[1] === "Account" && list.some((o) => o.name === v.name && o.domainId === v.domainId)) { notCreated[k] = { type: "primaryKeyViolation", description: "already exists" }; continue; }
              const o = { ...v, id: `${x[1]![0]}${seq++}` }; list.push(o); created[k] = { id: o.id }; }
            for (const d of (a.destroy ?? []) as string[]) { const i = list.findIndex((o) => o.id === d); if (i >= 0) list.splice(i, 1); }
            return [m, { created, notCreated }];
          }
          switch (m) {
            case "Mailbox/get": return [m, { list: MAILBOXES.map((b) => ({ ...b, ...counts(b.id) })) }];
            case "Mailbox/set": {
              const created: Record<string, { id: string }> = {};
              for (const [k, v] of Object.entries((a.create ?? {}) as Record<string, { name: string; role?: string; parentId?: string }>)) {
                const id = `mb${seq++}`; MAILBOXES.push({ id, name: v.name, role: v.role ?? null, parentId: v.parentId ?? null }); created[k] = { id };
              }
              return [m, { created }];
            }
            case "SieveScript/validate": return [m, { error: null }];
            case "SieveScript/get": return [m, { list: [] }];
            case "SieveScript/set": return [m, { created: { s: { id: "s1" } } }];
            case "Identity/get": return [m, { list: [{ id: "i1", email: "hello@shop.test" }, { id: "i2", email: "support@shop.test" }, { id: "i0", email: user.split("%")[0] }] }];
            case "Email/query": {
              let found = [...emails].filter((e) => matches(e, a.filter as Record<string, unknown> | undefined)).sort((p, q) => (p.receivedAt < q.receivedAt ? 1 : -1));
              if (a.collapseThreads) { const seen = new Set<string>(); found = found.filter((e) => (seen.has(e.threadId) ? false : (seen.add(e.threadId), true))); }
              const position = Number(a.position ?? 0), limit = Number(a.limit ?? 100);
              return [m, { ids: found.slice(position, position + limit).map((e) => e.id), total: found.length, position }];
            }
            case "Email/get": return [m, { list: (ids ?? []).map((i) => emails.find((e) => e.id === i)).filter(Boolean).map((e) => pick(e!, a.properties as string[] | undefined)) }];
            case "Thread/get": return [m, { list: (ids ?? []).map((t) => ({ id: t, emailIds: emails.filter((e) => e.threadId === t).sort((p, q) => (p.receivedAt < q.receivedAt ? -1 : 1)).map((e) => e.id) })).filter((t) => t.emailIds.length) }];
            case "Email/set": {
              const created: Record<string, { id: string }> = {};
              for (const [k, v] of Object.entries((a.create ?? {}) as Record<string, Record<string, unknown>>)) {
                // A reply is in the conversation of what it answers, as a mail server threads it.
                const answers = emails.find((x) => (x.messageId as string[] | undefined)?.some((i) => ((v.inReplyTo ?? []) as string[]).includes(i)));
                const e = { threadId: answers?.threadId ?? "t-draft", receivedAt: new Date().toISOString(), ...v, id: `e${seq++}` } as unknown as FakeEmail;
                // what a mail server would hand back: the body parts as values
                const values = (v.bodyValues ?? {}) as Record<string, { value: string }>;
                e.bodyValues = values;
                emails.push(e);
                created[k] = { id: e.id };
              }
              for (const [eid, patch] of Object.entries((a.update ?? {}) as Record<string, Record<string, unknown>>)) {
                const e = emails.find((x) => x.id === eid);
                if (!e) continue;
                for (const [k, v] of Object.entries(patch)) {
                  if (k.startsWith("keywords/")) { const kw = k.slice(9); if (v === null) delete e.keywords[kw]; else e.keywords[kw] = true; }
                  if (k === "mailboxIds") e.mailboxIds = { ...(v as Record<string, boolean>) };
                }
              }
              for (const d of (a.destroy ?? []) as string[]) { const i = emails.findIndex((e) => e.id === d); if (i >= 0) emails.splice(i, 1); }
              return [m, { created }];
            }
            case "EmailSubmission/set": {
              const s = (a.create as Record<string, { emailId: string }>).s;
              const how = next.send.shift();
              if (how === "refused") return ["error", { type: "forbiddenToSend", description: "over the sending limit" }];
              submitted.push(s.emailId);
              const e = emails.find((x) => x.id === s.emailId);
              if (e) { delete e.keywords.$draft; delete e.keywords.$ai_scheduled; e.mailboxIds = { se: true }; }
              if (how === "lost") return ["error", { type: "serverFail", description: "the connection was lost" }];
              return [m, { created: { s: { id: `sub${seq++}` } } }];
            }
            default: return ["error", { type: "unknownMethod" }];
          }
        })();
        done.set(id, answer[1]);
        return [answer[0], answer[1], id];
      });
      send(200, { methodResponses: out });
    });
  });

  /** A folder of its own (an alias's, as the business's Sieve script would make it). */
  function folder(id: string, name: string): void { MAILBOXES.push({ id, name, role: null, parentId: null }); }

  /** A message arriving in the mailbox, as Stalwart would hold it (in the Inbox, and in `also` folders as a Sieve script would file it). */
  function deliver(o: { id: string; messageId: string; from: string; name?: string; to: string; subject: string; text: string; headers?: Record<string, string>; thread?: string; also?: string[] }): FakeEmail {
    const e = {
      id: o.id, threadId: o.thread ?? `t-${o.id}`, mailboxIds: { in: true, ...Object.fromEntries((o.also ?? []).map((x) => [x, true])) }, keywords: {},
      receivedAt: new Date(Date.now() + seq++).toISOString(), preview: o.text.slice(0, 120),
      from: [{ name: o.name ?? null, email: o.from }], to: [{ email: o.to }], subject: o.subject, messageId: [o.messageId.replace(/^<|>$/g, "")],
      textBody: [{ partId: "1", type: "text/plain" }], bodyValues: { "1": { value: o.text } }, ...(o.headers ?? {}),
    } as unknown as FakeEmail;
    emails.push(e);
    return e;
  }

  return {
    store, emails, calls, submitted, next, deliver, folder,
    listen: () => new Promise<number>((r) => server.listen(0, "127.0.0.1", () => r((server.address() as { port: number }).port))),
    close: () => new Promise<void>((r) => server.close(() => r())),
  };
}
