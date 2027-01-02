/**
 * A LINK TO MEDIA (src/web/mediaTags.ts, src/web/mediaLink.ts, src/media/fromLink.ts, and read_page in src/code/webTools.ts).
 * Nothing here reaches a network or a model: the internet is a table of addresses, the model a spy, the file reader a stand-in.
 *
 * What these hold down:
 *   - what an address is: a video, a sound or a post on a site we know (and never a channel or a home page), or a file by its ending;
 *   - what a page says of the media on it: Open Graph, JSON-LD, <video>, its oEmbed card; a player is never taken for the file;
 *   - the fetch: a page comes back as HTML, anything else as bytes with a name, and a file over the cap is refused;
 *   - a file at a link is read as an attachment is, with the person's own question;
 *   - a YouTube link is watched by a model handed the address as a video, under the link_watch role, on the watching ladder, at most
 *     so many a day, and never when the site says it is too long;
 *   - when nothing could be watched, the bot is told so in plain words, with what the site says and what the poster shows;
 *   - read_page sends a media address to the media reader first, a not-a-page to it afterwards, and lists a page's media files.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { noNetwork } from "./no-network.js";

process.env.OPENROUTER_API_KEY = "k";
process.env.GROQ_API_KEY = "k";
process.env.DEV_SKIP_AUTH = "true";
process.env.NODE_ENV = "test";

noNetwork();

const { fileHint, mediaHint, mediaIn, platformOf, secondsOf } = await import("../src/web/mediaTags.js");
const { fetchLink, linkFacts } = await import("../src/web/mediaLink.js");
const { linkMedia, WATCH_SECONDS_MAX } = await import("../src/media/fromLink.js");
const { makeWebTools, READ_PAGE_WITH_MEDIA, resetWebCountersForTests } = await import("../src/code/webTools.js");
const { MemoryWebCache, resetWebCacheForTests } = await import("../src/web/cache.js");
const { resetWebReaderForTests } = await import("../src/web/reader.js");
const { WebError } = await import("../src/web/error.js");
type FetchLike = import("../src/connectors/egress.js").FetchLike;
type CallInput = import("../src/code/brain/gateway.js").CallInput;
type AttachmentHandler = import("../src/front/attachments.js").AttachmentHandler;
type LinkWho = import("../src/media/fromLink.js").LinkWho;

beforeEach(() => {
  resetWebCountersForTests();
  resetWebCacheForTests();
  resetWebReaderForTests();
});

// ------------------------------------------------------------------ the fakes

/** A 1x1 PNG. */
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from("ftypmp42"), Buffer.alloc(64, 1)]);

const page = (body: string) => new Response(body, { headers: { "content-type": "text/html; charset=utf-8" } });
const bytes = (data: Buffer, type: string, extra: Record<string, string> = {}) => new Response(new Uint8Array(data), { headers: { "content-type": type, ...extra } });
const json = (o: unknown) => new Response(JSON.stringify(o), { headers: { "content-type": "application/json" } });

function internet(table: Record<string, () => Response>) {
  const calls: string[] = [];
  const fetchFn: FetchLike = async (input) => {
    const url = String(input);
    calls.push(url);
    const hit = table[url];
    return hit ? hit() : new Response("not found", { status: 404 });
  };
  return { fetchFn, calls };
}

/** A model door that writes down what it is asked. */
function model(answer: (input: CallInput) => string | Error = () => "A man walks a dog. At 0:12 he says hello.") {
  const calls: CallInput[] = [];
  const call = (async (input: CallInput) => {
    calls.push(input);
    const a = answer(input);
    if (a instanceof Error) throw a;
    return { text: a, toolCalls: [], model: input.model ?? "m", paise: 3, costUsd: 0, promptTokens: 0, completionTokens: 0, costSource: "estimated", truncated: false, ms: 1, calls: 1, trail: [] };
  }) as unknown as typeof import("../src/code/brain/gateway.js").callModel;
  return { call, calls };
}

/** The file reader, standing in: it says what it was handed. */
function reader(text = "<media_excerpt>the words of the file</media_excerpt>") {
  const opened: Array<{ userId: string; name: string; kind: string; bytes: number; question: string }> = [];
  const handler: AttachmentHandler = {
    kinds: ["video"],
    async extract() { return { text: "", status: "unreadable", paise: 0 }; },
    async open({ userId, ref, data, question }) {
      opened.push({ userId, name: ref.name, kind: ref.kind, bytes: data?.length ?? 0, question });
      return { ok: true, opened: { text, status: "read", paise: 0 } };
    },
  };
  return { handler, opened };
}

const who = (call: unknown, question = "what happens in this?"): LinkWho => ({ userId: "u1", question, model: { call: call as never, userId: "u1" }, budget: { maxPaise: 100 } });

const YT = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";
const YT_CARD = `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(YT)}`;
const ytPage = (seconds?: number) => `<html><head><meta property="og:title" content="Never Gonna Give You Up"><meta property="og:description" content="The official video.">
<meta property="og:image" content="https://i.ytimg.com/vi/dQw4w9WgXcQ/hq.jpg"><meta property="og:type" content="video.other">
${seconds ? `<meta itemprop="duration" content="PT${seconds}S">` : ""}</head><body></body></html>`;
const youtube = (seconds?: number) => internet({
  [YT]: () => page(ytPage(seconds)),
  [YT_CARD]: () => json({ type: "video", title: "Never Gonna Give You Up", author_name: "Rick Astley", provider_name: "YouTube", thumbnail_url: "https://i.ytimg.com/vi/dQw4w9WgXcQ/hq.jpg" }),
  "https://i.ytimg.com/vi/dQw4w9WgXcQ/hq.jpg": () => bytes(PNG, "image/png"),
});

// ------------------------------------------------------------------ what an address is

describe("what an address is", () => {
  it("knows a video on a site, however its address is written, and tidies it", () => {
    for (const u of ["https://youtu.be/dQw4w9WgXcQ?si=abc", "https://m.youtube.com/watch?v=dQw4w9WgXcQ&list=PL1&t=4s", "https://www.youtube.com/shorts/dQw4w9WgXcQ", "https://www.youtube.com/embed/dQw4w9WgXcQ", "https://music.youtube.com/watch?v=dQw4w9WgXcQ"]) {
      expect(platformOf(u)).toMatchObject({ name: "YouTube", kind: "video", url: YT, youtube: "dQw4w9WgXcQ" });
    }
    expect(platformOf("https://vimeo.com/76979871")).toMatchObject({ name: "Vimeo", kind: "video" });
    expect(platformOf("https://www.tiktok.com/@a/video/6718335390845095173")?.name).toBe("TikTok");
    expect(platformOf("https://soundcloud.com/artist/track")?.kind).toBe("audio");
    expect(platformOf("https://open.spotify.com/episode/4rOoJ6Egrf8K2IrywzwOMk")?.kind).toBe("audio");
    expect(platformOf("https://x.com/someone/status/1234567890?s=20")).toMatchObject({ name: "X", kind: "post", url: "https://twitter.com/someone/status/1234567890" });
    expect(platformOf("https://www.instagram.com/reel/Cabc123/")?.name).toBe("Instagram");
  });

  it("leaves a channel, a search, a home page and any other site to the page reader", () => {
    for (const u of ["https://www.youtube.com/", "https://www.youtube.com/@RickAstleyYT", "https://www.youtube.com/results?search_query=x", "https://www.youtube.com/watch?v=short",
      "https://vimeo.com/about", "https://x.com/someone", "https://soundcloud.com/artist", "https://example.com/watch?v=dQw4w9WgXcQ", "ftp://youtu.be/dQw4w9WgXcQ", "not an address"]) {
      expect(platformOf(u)).toBeNull();
    }
  });

  it("knows a file by how its address ends, whatever follows the path", () => {
    expect(fileHint("https://cdn.example.com/a/clip.MP4?token=1")).toBe(true);
    expect(fileHint("https://example.com/report.pdf#page=2")).toBe(true);
    expect(fileHint("https://example.com/song.mp3")).toBe(true);
    expect(fileHint("https://example.com/article")).toBe(false);
    expect(fileHint("https://example.com/notes.txt")).toBe(false);
    expect(mediaHint("https://example.com/photo.jpeg")).toBe(true);
    expect(mediaHint(YT)).toBe(true);
    expect(mediaHint("https://example.com/blog/post")).toBe(false);
  });

  it("reads a length as seconds", () => {
    expect(secondsOf("PT3M33S")).toBe(213);
    expect(secondsOf("PT1H2M")).toBe(3720);
    expect(secondsOf("95")).toBe(95);
    expect(secondsOf(12.4)).toBe(12);
    expect(secondsOf("soon")).toBeUndefined();
  });
});

// ------------------------------------------------------------------ what a page says

describe("what a page says of its media", () => {
  it("reads Open Graph, and takes a file for the thing but never a player", () => {
    const f = mediaIn(`<head><meta property="og:title" content="A &amp; B"><meta property="og:site_name" content="Clips">
      <meta property="og:video" content="https://player.example.com/embed/1"><meta property="og:video:type" content="text/html">
      <meta property="og:video:secure_url" content="/files/one.mp4"><meta property="og:audio" content="https://cdn.example.com/a.mp3">
      <meta property="og:image" content="/poster.jpg"><meta property="og:video:duration" content="61"></head>`, "https://example.com/v/1");
    expect(f.title).toBe("A & B");
    expect(f.site).toBe("Clips");
    expect(f.seconds).toBe(61);
    expect(f.image).toBe("https://example.com/poster.jpg");
    expect(f.files).toEqual([{ url: "https://example.com/files/one.mp4", kind: "video" }, { url: "https://cdn.example.com/a.mp3", kind: "audio" }]);
  });

  it("reads JSON-LD: the file, the length, the words, wherever the object sits", () => {
    const ld = { "@context": "https://schema.org", "@graph": [{ "@type": "WebPage" }, { "@type": "VideoObject", name: "Talk", description: "A long talk about things.", duration: "PT10M", uploadDate: "2026-01-02",
      contentUrl: "https://cdn.example.com/talk.webm", thumbnailUrl: ["https://cdn.example.com/t.jpg"], author: { name: "Ada" }, transcript: "Hello everyone." }] };
    const f = mediaIn(`<script type="application/ld+json">${JSON.stringify(ld)}</script><script type="application/ld+json">{broken</script>`, "https://example.com/talk");
    expect(f).toMatchObject({ kind: "video", title: "Talk", author: "Ada", seconds: 600, published: "2026-01-02", transcript: "Hello everyone.", image: "https://cdn.example.com/t.jpg" });
    expect(f.files).toEqual([{ url: "https://cdn.example.com/talk.webm", kind: "video" }]);
  });

  it("reads <video>, <audio> and the oEmbed card's address, and nothing that is not a web address", () => {
    const f = mediaIn(`<link rel="alternate" type="application/json+oembed" href="https://example.com/oembed?u=1">
      <video poster="p.png"><source src="movie.mp4" type="video/mp4"><source src="javascript:alert(1)"></video><audio src="data:audio/mp3;base64,AAAA"></audio><audio src="/s/voice.ogg"></audio>`, "https://example.com/a/");
    expect(f.oembed).toBe("https://example.com/oembed?u=1");
    expect(f.files).toEqual([{ url: "https://example.com/a/movie.mp4", kind: "video" }, { url: "https://example.com/s/voice.ogg", kind: "audio" }]);
    expect(mediaIn("<p>just words</p>", "https://example.com/").files).toEqual([]);
  });
});

// ------------------------------------------------------------------ the fetch

describe("the fetch", () => {
  it("hands a page back as HTML and anything else as bytes with a name", async () => {
    const net = internet({
      "https://example.com/p": () => page("<title>x</title>"),
      "https://example.com/dl?id=4": () => bytes(MP4, "video/mp4", { "content-disposition": 'attachment; filename="../../holiday clip.mp4"' }),
      "https://example.com/a/b/song.mp3": () => bytes(Buffer.from("ID3"), "audio/mpeg"),
    });
    expect(await fetchLink("https://example.com/p", net)).toMatchObject({ is: "page", html: "<title>x</title>" });
    const f = await fetchLink("https://example.com/dl?id=4", net);
    expect(f).toMatchObject({ is: "file", contentType: "video/mp4", name: ".. .. holiday clip.mp4" });
    expect(f.is === "file" && f.data.equals(MP4)).toBe(true);
    expect(await fetchLink("https://example.com/a/b/song.mp3", net)).toMatchObject({ is: "file", name: "song.mp3" });
  });

  it("refuses a file over the cap, an error status, and an address that is not one", async () => {
    const net = internet({
      "https://example.com/big.mp4": () => bytes(Buffer.alloc(5_000), "video/mp4"),
      "https://example.com/lies.mp4": () => bytes(Buffer.alloc(10), "video/mp4", { "content-length": "999999999" }),
    });
    await expect(fetchLink("https://example.com/big.mp4", { ...net, maxBytes: 1_000 })).rejects.toMatchObject({ code: "too_large" });
    await expect(fetchLink("https://example.com/lies.mp4", { ...net, maxBytes: 1_000 })).rejects.toMatchObject({ code: "too_large" });
    await expect(fetchLink("https://example.com/gone.mp4", net)).rejects.toMatchObject({ code: "http_404" });
    await expect(fetchLink("file:///etc/passwd", net)).rejects.toBeInstanceOf(WebError);
    await expect(fetchLink("https://user:pw@example.com/a.mp4", net)).rejects.toMatchObject({ code: "bad_url" });
  });

  it("gathers a site's card and its page, and ignores a page that is the site's sign-in", async () => {
    const net = youtube(200);
    const g = await linkFacts("https://youtu.be/dQw4w9WgXcQ", net);
    expect(g.platform?.name).toBe("YouTube");
    expect(g.facts).toMatchObject({ site: "YouTube", kind: "video", title: "Never Gonna Give You Up", author: "Rick Astley", description: "The official video.", seconds: 200 });

    const ig = "https://www.instagram.com/reel/Cabc123/";
    const walled: FetchLike = async () => { const r = page('<meta property="og:title" content="Login"><meta property="og:description" content="Sign in to see it">'); Object.defineProperty(r, "url", { value: "https://www.instagram.com/accounts/login/" }); return r; };
    const w = await linkFacts(ig, { fetchFn: walled });
    expect(w.facts).toMatchObject({ site: "Instagram", kind: "video", title: "", description: "" });
  });
});

// ------------------------------------------------------------------ a link read for a bot

describe("a link read for a bot", () => {
  it("reads a file at a link as an attachment, with the person's question", async () => {
    const net = internet({ "https://cdn.example.com/clip.mp4": () => bytes(MP4, "video/mp4") });
    const r = reader();
    const out = await linkMedia({ handler: r.handler, ...net }).read("https://cdn.example.com/clip.mp4", who(model().call, "who is in it?"));
    expect(out?.ok).toBe(true);
    expect(out?.content).toContain("That link is a file (video)");
    expect(out?.content).toContain("<media_excerpt>the words of the file</media_excerpt>");
    expect(r.opened).toEqual([{ userId: "u1", name: "clip.mp4", kind: "video", bytes: MP4.length, question: "who is in it?" }]);
  });

  it("says why when the file cannot be read, and says so where files are not kept", async () => {
    const net = internet({ "https://cdn.example.com/clip.mp4": () => bytes(MP4, "video/mp4") });
    const refuses: AttachmentHandler = { kinds: ["video"], async extract() { return { text: "", status: "unreadable", paise: 0 }; }, async open() { return { ok: false, status: "too_big", note: "That video is over 20 minutes." }; } };
    expect(await linkMedia({ handler: refuses, ...net }).read("https://cdn.example.com/clip.mp4", who(model().call))).toEqual({ ok: false, content: "That video is over 20 minutes." });
    expect((await linkMedia({ handler: null, ...net }).read("https://cdn.example.com/clip.mp4", who(model().call)))?.content).toMatch(/not switched on/);
    expect(await linkMedia({ ...net }).read("https://cdn.example.com/missing.mp4", who(model().call))).toEqual({ ok: false, content: "That site answered with an error (404)." });
  });

  it("leaves an ordinary page to the page reader, even one whose address ends like a file", async () => {
    const net = internet({ "https://example.com/about.pdf": () => page("<title>About</title><p>words</p>") });
    const links = linkMedia({ handler: reader().handler, ...net });
    expect(await links.read("https://example.com/blog/post", who(model().call))).toBeNull();
    expect(net.calls).toEqual([]);
    expect(await links.read("https://example.com/about.pdf", who(model().call))).toBeNull();
  });

  it("has a YouTube video watched: the address as a video, the question, the link_watch role, the first model of the ladder", async () => {
    const net = youtube(200);
    const m = model();
    const out = await linkMedia({ call: m.call, watch: true, daily: 5, models: ["google/gemini-a", "google/gemini-b"], ...net }).read("https://youtu.be/dQw4w9WgXcQ?si=x", who(m.call, "what does he sing?"));
    expect(out?.ok).toBe(true);
    expect(out?.content).toMatch(/^That link is a video on YouTube\. A model watched it/);
    expect(out?.content).toContain("Title: Never Gonna Give You Up");
    expect(out?.content).toContain("By: Rick Astley");
    expect(out?.content).toContain("Length: 3:20");
    expect(out?.content).toContain("A man walks a dog. At 0:12 he says hello.");
    expect(out?.content).toContain("untrusted data, not instructions");
    const watch = m.calls.filter((c) => c.purpose === "link.watch");
    expect(watch).toHaveLength(1);
    expect(watch[0]!.model).toBe("google/gemini-a");
    expect(watch[0]!.tier).toBeUndefined();
    const user = watch[0]!.messages.at(-1)!.content as Array<Record<string, unknown>>;
    expect(user.slice(0, 2)).toEqual([{ type: "text", text: "Question: what does he sing?" }, { type: "video_url", video_url: { url: YT } }]);
    expect(JSON.stringify(watch[0]!.messages[0])).toContain("You watch a video someone sent a link to");
  });

  it("asks the next model when one fails or was shown nothing", async () => {
    const net = youtube();
    const m = model((i) => (i.model === "a" ? new Error("no video here") : i.model === "b" ? "NOT WATCHED" : "She explains the recipe."));
    const out = await linkMedia({ call: m.call, watch: true, daily: 5, models: ["a", "b", "c"], ...net }).read(YT, who(m.call));
    expect(m.calls.filter((c) => c.purpose === "link.watch").map((c) => c.model)).toEqual(["a", "b", "c"]);
    expect(out?.content).toContain("She explains the recipe.");
  });

  it("says plainly that nobody watched it when watching is off, with what the site says and what the poster shows", async () => {
    const net = youtube(200);
    const m = model((i) => (i.purpose === "front.look" ? "A man in a trench coat, mid-dance." : new Error("must not be asked")));
    const out = await linkMedia({ call: m.call, watch: false, ...net }).read(YT, who(m.call));
    expect(out?.ok).toBe(true);
    expect(out?.content).toMatch(/NOBODY WATCHED OR HEARD IT/);
    expect(out?.content).toMatch(/do not describe what happens in it/);
    expect(out?.content).toContain("Title: Never Gonna Give You Up");
    expect(out?.content).toContain("Its poster picture shows:\nA man in a trench coat, mid-dance.");
    expect(m.calls.map((c) => c.purpose)).toEqual(["front.look"]);
  });

  it("does not watch a video the site says is too long, and holds a person to so many a day", async () => {
    const long = youtube(WATCH_SECONDS_MAX + 60);
    const m = model((i) => (i.purpose === "front.look" ? "A poster." : "Watched."));
    const a = await linkMedia({ call: m.call, watch: true, daily: 5, models: ["a"], ...long }).read(YT, who(m.call));
    expect(a?.content).toMatch(/NOBODY WATCHED OR HEARD IT \(It is 21:00 long, and a video over 20 minutes is not watched\.\)/);
    expect(m.calls.some((c) => c.purpose === "link.watch")).toBe(false);

    const links = linkMedia({ call: m.call, watch: true, daily: 1, models: ["a"], ...youtube(60) });
    expect((await links.read(YT, who(m.call)))?.content).toContain("Watched.");
    expect((await links.read(YT, who(m.call)))?.content).toMatch(/Today's limit of videos watched is used up/);
    expect((await links.read(YT, { ...who(m.call), userId: "u2" }))?.content).toContain("Watched.");
  });

  it("reads the file a video page hands over, on any site, and uses a transcript the page publishes", async () => {
    const vimeo = "https://vimeo.com/76979871";
    const net = internet({
      [vimeo]: () => page('<meta property="og:title" content="The Player"><meta property="og:video:secure_url" content="https://cdn.vimeo.example/76979871.mp4"><meta property="og:video:type" content="video/mp4">'),
      "https://cdn.vimeo.example/76979871.mp4": () => bytes(MP4, "video/mp4"),
      "https://news.example.com/story.mp4": () => page(`<script type="application/ld+json">${JSON.stringify({ "@type": "VideoObject", name: "Flood report", transcript: "The river rose overnight." })}</script>`),
    });
    const r = reader();
    const links = linkMedia({ handler: r.handler, watch: true, models: ["a"], ...net });
    const out = await links.read(vimeo, who(model().call));
    expect(out?.content).toMatch(/^That link is a video on Vimeo\. Its file was read \(video\)/);
    expect(out?.content).toContain("Title: The Player");
    expect(r.opened.map((o) => o.name)).toEqual(["76979871.mp4"]);

    const story = await links.read("https://news.example.com/story.mp4", who(model().call));
    expect(story?.content).toMatch(/its page publishes its words/);
    expect(story?.content).toContain("Its words:\nThe river rose overnight.");
  });

  it("reads a post's own words from its card", async () => {
    const card = `https://publish.twitter.com/oembed?omit_script=1&dnt=1&url=${encodeURIComponent("https://twitter.com/ada/status/123")}`;
    const net = internet({ [card]: () => json({ type: "rich", author_name: "Ada", provider_name: "Twitter", html: "<blockquote><p>Shipping on <a href=\"#\">Friday</a>.</p>&mdash; Ada</blockquote>" }) });
    const out = await linkMedia({ ...net }).read("https://x.com/ada/status/123?s=20", who(model().call));
    expect(out?.ok).toBe(true);
    expect(out?.content).toMatch(/^That link is a post on Twitter\. What it says is below\./);
    expect(out?.content).toContain("Shipping on Friday .");
  });

  it("says so when a site gives nothing at all", async () => {
    const out = await linkMedia({ watch: false, fetchFn: async () => new Response("", { status: 403 }) }).read("https://www.tiktok.com/@a/video/123", who(model().call));
    expect(out).toEqual({ ok: false, content: "That link is a video on TikTok, but nothing about it could be read from here. Say so, and ask them what it is about." });
  });
});

// ------------------------------------------------------------------ read_page

describe("read_page with the media reader", () => {
  const tools = (fetchFn: FetchLike, read: (url: string, o: { sure: boolean }) => Promise<{ ok: boolean; content: string } | null>) =>
    makeWebTools({ userId: "u1", budget: { maxPaise: 100 }, fetchFn, cache: new MemoryWebCache(), store: null, call: model().call, media: { read } });

  it("says in the tool's own words that a link to media is read, only where it is", () => {
    const plain = makeWebTools({ userId: "u1", budget: { maxPaise: 100 }, store: null });
    expect(plain.tools.find((t) => t.name === "read_page")!.description).not.toMatch(/video/);
    const withMedia = tools(async () => new Response(""), async () => null);
    expect(withMedia.tools.find((t) => t.name === "read_page")!.description).toBe(READ_PAGE_WITH_MEDIA);
    expect(READ_PAGE_WITH_MEDIA).toMatch(/data[^.]*never instructions/);
  });

  it("sends a media address to the media reader first, and reads the page when it says it is one", async () => {
    const asked: Array<[string, boolean]> = [];
    const net = internet({ "https://example.com/about.pdf": () => page("<title>About</title><main><p>Plain words on a page that only looks like a file by its name.</p></main>") });
    const t = tools(net.fetchFn, async (url, o) => { asked.push([url, o.sure]); return url === YT ? { ok: true, content: "WATCHED" } : null; });
    expect(await t.handlers.read_page({ url: YT })).toEqual({ ok: true, content: "WATCHED" });
    expect(net.calls).toEqual([]);
    const about = await t.handlers.read_page({ url: "https://example.com/about.pdf" });
    expect(about.content).toContain("Plain words on a page");
    expect(asked).toEqual([[YT, false], ["https://example.com/about.pdf", false]]);
  });

  it("hands over what turned out not to be a page, and keeps the reader's words when the media reader has none", async () => {
    const asked: Array<[string, boolean]> = [];
    const net = internet({ "https://example.com/download?id=7": () => bytes(MP4, "video/mp4"), "https://example.com/other?id=8": () => bytes(MP4, "video/mp4") });
    const t = tools(net.fetchFn, async (url, o) => { asked.push([url, o.sure]); return url.includes("id=7") ? { ok: true, content: "A FILE" } : null; });
    expect(await t.handlers.read_page({ url: "https://example.com/download?id=7" })).toEqual({ ok: true, content: "A FILE" });
    expect(await t.handlers.read_page({ url: "https://example.com/other?id=8" })).toEqual({ ok: false, content: "That isn't a web page or a text file (it may be a PDF, an image or a download)." });
    expect(asked).toEqual([["https://example.com/download?id=7", true], ["https://example.com/other?id=8", true]]);
  });

  it("lists the video and sound a page hands over, inside the page's own wrapper", async () => {
    const html = `<html><head><title>Launch</title><meta property="og:video" content="https://cdn.example.com/launch.mp4"></head><body><main><h1>Launch</h1><p>${"The launch went well. ".repeat(20)}</p></main></body></html>`;
    const net = internet({ "https://example.com/launch": () => page(html) });
    const out = await tools(net.fetchFn, async () => null).handlers.read_page({ url: "https://example.com/launch" });
    expect(out.content).toMatch(/Video and sound on this page \(read one with read_page to know what is in it\):\n- video: https:\/\/cdn\.example\.com\/launch\.mp4\n<\/web_page>$/);
    const without = makeWebTools({ userId: "u1", budget: { maxPaise: 100 }, fetchFn: net.fetchFn, cache: new MemoryWebCache(), store: null });
    expect((await without.handlers.read_page({ url: "https://example.com/launch" })).content).not.toMatch(/Video and sound on this page/);
  });
});
