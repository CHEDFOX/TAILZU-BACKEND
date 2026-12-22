// A business's website read widely enough to know the business (server/ai/brief.ts): the pages worth reading found from the home
// page, from the pages read and from the sitemap, the best first and never past what is set; a site that answers only on www;
// what is never read; and the details a site states about itself in its markup.
import { test } from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";

Object.assign(process.env, {
  DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), "x0-mail-brief-")), STALWART_URL: "http://127.0.0.1:1", STALWART_ADMIN_USER: "admin",
  STALWART_ADMIN_SECRET: "admin-secret", MAIL_WORKER_SECRET: "test-secret-0123456789abcdef0123456789", MAIL_WEBHOOK_SECRET: "hook-secret",
  MAIL_DOMAIN: "mail.example.online", VPS_IP: "203.0.113.7", OPENROUTER_API_KEY: "test-key",
});
const { readSite, siteSignals, worth, SITE } = await import("../server/ai/brief.ts");

const words = (n: number, about: string) => `<p>${Array.from({ length: n }, (_, i) => `${about} sentence ${i}.`).join(" ")}</p>`;
const site = (pages: Record<string, string>) => {
  const fetched: string[] = [];
  const fetcher = async (url: string) => { fetched.push(url); return pages[url] !== undefined ? { url, html: pages[url]! } : null; };
  return { fetcher, fetched };
};

test("it reads past the home page's links: the pages those link, and the ones only the sitemap names", async () => {
  const s = site({
    "https://shop.test": `<h1>Leaf & Co</h1>${words(6, "Home")}<a href="/about">About</a><a href="/products">Products</a><a href="https://elsewhere.test/x">x</a>`,
    "https://shop.test/about": `${words(6, "About")}<a href="/team">Team</a>`,
    "https://shop.test/products": `${words(6, "Products")}<a href="/products/weekender">Weekender</a>`,
    "https://shop.test/team": words(6, "Team"),
    "https://shop.test/products/weekender": words(6, "Weekender"),
    "https://shop.test/returns": words(6, "Returns"),
    "https://shop.test/sitemap.xml": `<urlset><url><loc>https://shop.test/returns</loc></url><url><loc>https://shop.test/about</loc></url><url><loc>https://other.test/a</loc></url></urlset>`,
  });
  const read = (await readSite("https://shop.test", s.fetcher)).map((p) => p.url);
  assert.deepEqual(read.sort(), ["https://shop.test", "https://shop.test/about", "https://shop.test/products", "https://shop.test/products/weekender", "https://shop.test/returns", "https://shop.test/team"]);
  // Nothing off the site is ever asked for, and a page is asked for once.
  assert.equal(s.fetched.some((u) => /elsewhere|other\.test/.test(u)), false);
  assert.equal(new Set(s.fetched).size, s.fetched.length);
});

test("the most worth reading come first, and it stops at what is set: so a big site is its best pages, not its first", async () => {
  const pages: Record<string, string> = { "https://big.test": `${words(6, "Home")}${Array.from({ length: 40 }, (_, i) => `<a href="/blog/post-${i}">p${i}</a>`).join("")}<a href="/pricing">Pricing</a><a href="/faq">FAQ</a><a href="/shipping">Shipping</a><a href="/contact">Contact</a>` };
  for (let i = 0; i < 40; i++) pages[`https://big.test/blog/post-${i}`] = words(6, `Post ${i}`);
  for (const k of ["pricing", "faq", "shipping", "contact"]) pages[`https://big.test/${k}`] = words(6, k);
  const read = (await readSite("https://big.test", site(pages).fetcher)).map((p) => p.url);
  assert.equal(read.length, SITE.pages);
  // The four that say how the business works are read before any post, whatever order the home page links them in.
  assert.deepEqual(read.slice(1, 5).sort(), ["https://big.test/contact", "https://big.test/faq", "https://big.test/pricing", "https://big.test/shipping"]);
});

test("it stops when its time is up, with what it has", async () => {
  const pages: Record<string, string> = { "https://slow.test": `${words(6, "Home")}${Array.from({ length: 12 }, (_, i) => `<a href="/p${i}">p</a>`).join("")}` };
  for (let i = 0; i < 12; i++) pages[`https://slow.test/p${i}`] = words(6, `P${i}`);
  let now = 0;
  const s = site(pages);
  const slow = async (url: string) => { now += 3000; return s.fetcher(url); };
  const read = await readSite("https://slow.test", slow, () => now);
  assert.ok(read.length >= 2 && read.length < 12, String(read.length));
});

test("a site that answers only on www, or only without https, is still read; one that answers nowhere is nothing", async () => {
  const www = site({ "https://www.only.test": words(6, "Home") });
  assert.deepEqual((await readSite("https://only.test", www.fetcher)).map((p) => p.url), ["https://www.only.test"]);
  const plain = site({ "http://plain.test": words(6, "Home") });
  assert.deepEqual((await readSite("https://plain.test", plain.fetcher)).map((p) => p.url), ["http://plain.test"]);
  assert.deepEqual(await readSite("https://gone.test", site({}).fetcher), []);
});

test("what is never read: files, a basket, a sign-in, the same page in another view; a post or a deep page comes after the rest", () => {
  const u = (p: string) => new URL(`https://shop.test${p}`);
  for (const p of ["/catalogue.pdf", "/cart", "/checkout/step", "/login", "/account/orders", "/wp-admin", "/products?sort=price", "/logo.png"]) assert.equal(worth(u(p), 1), -1, p);
  assert.ok(worth(u("/pricing"), 1) > worth(u("/team"), 1));
  assert.ok(worth(u("/team"), 1) > worth(u("/anything"), 1));
  assert.ok(worth(u("/anything"), 1) > worth(u("/blog/a-post"), 1));
  assert.ok(worth(u("/about"), 1) > worth(u("/about"), 2));
  assert.ok(worth(u("/products"), 1) > worth(u("/products/bags/weekender"), 1));
  assert.ok(worth(u("/about"), 1) > worth(u("/fr/about"), 1));
});

test("a page's words leave out what every page repeats, except on the home page", async () => {
  const s = site({
    "https://shop.test": `<nav>Menu Shop About</nav><p>${"Home words. ".repeat(10)}</p><a href="/about">About</a><footer>12 MG Road, Pune. Open 10 to 7.</footer>`,
    "https://shop.test/about": `<nav>Menu Shop About</nav><p>${"About words. ".repeat(10)}</p><footer>12 MG Road, Pune. Open 10 to 7.</footer>`,
  });
  const [home, about] = await readSite("https://shop.test", s.fetcher);
  assert.match(home!.text, /12 MG Road/);
  assert.doesNotMatch(about!.text, /12 MG Road|Menu Shop/);
  assert.match(about!.text, /About words/);
});

test("what a site says of itself in its markup is read without a model", () => {
  const g = siteSignals(`<html lang="en-IN"><head><title>Leaf &amp; Co | Handmade leather bags</title>
    <meta name="description" content="Handmade leather bags from Pune."><meta property="og:site_name" content="Leaf & Co">
    <script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"WebSite","name":"x"},{"@type":["LocalBusiness","Store"],"name":"Leaf & Co","telephone":"+91 20 5550 0101",
      "address":{"streetAddress":"12 MG Road","addressLocality":"Pune","postalCode":"411001","addressCountry":"IN"},"openingHours":["Mo-Sa 10:00-19:00"]}]}</script></head>
    <body><a href="mailto:hello@leafandco.in?subject=Hi">Write</a><a href="mailto:hello@leafandco.in">again</a><a href="tel:+91-20-5550-0101">Call</a>
    <a href="https://www.instagram.com/leafandco?igshid=1">IG</a><a href="https://example.com/x">no</a></body></html>`);
  assert.equal(g.title, "Leaf & Co | Handmade leather bags");
  assert.equal(g.description, "Handmade leather bags from Pune.");
  assert.equal(g.siteName, "Leaf & Co");
  assert.equal(g.language, "en-IN");
  assert.deepEqual(g.emails, ["hello@leafandco.in"]);
  assert.deepEqual(g.phones, ["+91-20-5550-0101"]);
  assert.deepEqual(g.socials, ["https://www.instagram.com/leafandco"]);
  assert.deepEqual(g.org, { name: "Leaf & Co", telephone: "+91 20 5550 0101", address: "12 MG Road, Pune, 411001, IN", hours: "Mo-Sa 10:00-19:00" });
  // A page with none of it, and markup that is not JSON at all.
  assert.deepEqual(siteSignals(`<p>Hi</p><script type="application/ld+json">{not json</script>`), { emails: [], phones: [], socials: [] });
});
