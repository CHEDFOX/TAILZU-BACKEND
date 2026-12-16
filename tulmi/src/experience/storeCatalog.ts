/**
 * THE VERSION THE MICROSOFT STORE REALLY HAS FOR X0 BOT, read from Microsoft's public catalog.
 *
 * A Store install was to say itself which version the Store had waiting (desktop storeUpdate.js, asked through
 * Windows PowerShell), and the update card was drawn for that. It never could: the PowerShell it starts has no package
 * identity, so the Store refused every check ("The process has no package identity", 0x80073D54) and every Store
 * install stayed on the build it was installed with, with no card. So the server reads the Store's published version
 * itself, and the card is drawn for a Store install whose build is older (desktopRelease.ts storeUpdateFor): its button
 * asks the Store, and where that cannot be done from inside the app, opens the Store on X0 Bot's page at Update.
 *
 * displaycatalog.mp.microsoft.com is the catalog the Store app itself reads. Each package there is named
 * "<Publisher>.<Name>_<version>_<arch>__<publisherId>"; the highest version of ours is the one published. Read at most
 * every `ttlMs` (30 min), in the background: a request never waits for Microsoft, and a failed read keeps the last good.
 */

export const STORE_PRODUCT_ID = "9N3GX0XHQ7MX";
const CATALOG_URL = `https://displaycatalog.mp.microsoft.com/v7.0/products?bigIds=${STORE_PRODUCT_ID}&market=US&languages=en-US`;
const PACKAGE_RE = /^XOOTEQLAB\.Tailzu_(\d{1,4})\.(\d{1,4})\.(\d{1,6})\.\d+_/;

function cmp(a: string, b: string): number {
  const pa = a.split(".").map(Number), pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) < (pb[i] ?? 0) ? -1 : 1;
  return 0;
}

/** The highest version of our packages in a catalog answer ("0.4.1432"), or "". Pure. */
export function publishedVersionIn(body: unknown): string {
  let best = "";
  const products = (body as { Products?: unknown[] } | null)?.Products;
  for (const p of Array.isArray(products) ? products : []) {
    const skus = (p as { DisplaySkuAvailabilities?: unknown[] })?.DisplaySkuAvailabilities;
    for (const s of Array.isArray(skus) ? skus : []) {
      const pkgs = (s as { Sku?: { Properties?: { Packages?: unknown[] } } })?.Sku?.Properties?.Packages;
      for (const k of Array.isArray(pkgs) ? pkgs : []) {
        const m = PACKAGE_RE.exec(String((k as { PackageFullName?: unknown })?.PackageFullName ?? ""));
        if (!m) continue;
        const v = `${Number(m[1])}.${Number(m[2])}.${Number(m[3])}`;
        if (!best || cmp(v, best) > 0) best = v;
      }
    }
  }
  return best;
}

export interface StoreCatalog {
  /** The Store's published version as last read ("" before the first good read), and a background read when stale. */
  version(): string;
  /** Read now (tests, and the first read at start). */
  refresh(): Promise<string>;
}

export function createStoreCatalog(o: { fetch?: typeof fetch; now?: () => number; ttlMs?: number; timeoutMs?: number; log?: (line: string) => void } = {}): StoreCatalog {
  const f = o.fetch ?? fetch;
  const now = o.now ?? Date.now;
  const ttlMs = o.ttlMs ?? 30 * 60_000;
  const timeoutMs = o.timeoutMs ?? 8000;
  let known = "";
  let readAt = -Infinity;
  let reading: Promise<string> | null = null;

  function refresh(): Promise<string> {
    if (reading) return reading;
    readAt = now();
    reading = (async () => {
      try {
        const res = await f(CATALOG_URL, { signal: AbortSignal.timeout(timeoutMs), headers: { accept: "application/json" } });
        if (!res.ok) throw new Error(`catalog answered ${res.status}`);
        const v = publishedVersionIn(await res.json());
        if (v) known = v;
        else o.log?.("store catalog: no package of ours in the answer");
      } catch (e) {
        o.log?.(`store catalog: not read (${String((e as Error)?.message ?? e).slice(0, 120)}); keeping ${known || "nothing"}`);
      } finally { reading = null; }
      return known;
    })();
    return reading;
  }

  return {
    version() {
      if (now() - readAt >= ttlMs) void refresh();
      return known;
    },
    refresh,
  };
}

let shared: StoreCatalog | null = null;
/** The server's one reader (started on first use). */
export function storeCatalog(): StoreCatalog {
  return (shared ??= createStoreCatalog());
}
