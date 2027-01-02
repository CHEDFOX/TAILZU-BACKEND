# A link to media

A person pastes a link to a video, a recording, a picture or a file and asks about it. Before this, the chat saw nothing: `read_page` reads **pages of text**, turns every other type away (`unsupported_type`), and a video site's page is a player with no words in it. Now `read_page` reads what is at the address, whatever it is.

```
web/mediaTags.ts   pure: what an address is (platformOf, fileHint), what a page says of its media (mediaIn)
web/mediaLink.ts   the fetch: fetchLink (a page as HTML, anything else as bytes), oembed, linkFacts
media/fromLink.ts  linkMedia().read(url, who): text for the bot, or null ("this is a page")
code/webTools.ts   read_page: the media reader first for a media address, and after the page reader for a not-a-page
bots/tools.ts      linkRead: bound to the person, their question and the request's model door
bots/wire.ts       ports.links, built with the media service's handler
```

No new tool: the bot already calls `read_page` with a link, so every gate on it (the addresses it may open once mail was read, a job's held tools) holds here too. Its description says it reads media only where that is wired (`READ_PAGE_WITH_MEDIA`).

## 1. Three kinds of link

| The link | How it is read | What the bot is told |
| --- | --- | --- |
| **A file itself**, from anywhere: `.mp4 .mov .webm .mp3 .wav .m4a .jpg .png .webp .gif .pdf .docx .xlsx .pptx .zip` and the rest, or any address the server answers with something that is not a page (a download, a short link) | The bytes are fetched (50 MB at most, the cap of its kind), then read **exactly as an attached file** (`docs/media.md`): a video's key frames and its words, a recording's transcript, a picture looked at, a document's text. Read once: the same bytes again are found by checksum | "That link is a file (video). What is in it:" then the excerpt for the question asked |
| **A page with media on it**, any site | What the page says of it (`mediaIn`: Open Graph, Twitter cards, JSON-LD `VideoObject` / `AudioObject` / `PodcastEpisode`, `<video>`, `<audio>`, its oEmbed card). Where the page **hands the thing over as a file**, that file is read as above. A transcript the page publishes is used as it is. An ordinary page read by `read_page` also **lists** its video and sound files, so the bot can read one | "Its file was read", or "its page publishes its words" |
| **A video site**: YouTube, Vimeo, TikTok, Dailymotion, SoundCloud, Spotify, X, Loom, Streamable, TED, Rumble, Instagram, Facebook, Twitch (`platformOf`; a channel, a search or a home page is still a page) | The site's own card (oEmbed) and its page's tags: title, who made it, its length, its description, its poster. A **YouTube** video is also **watched** (below). Otherwise the file, if the site hands one over; else the poster is looked at | "A model watched it", or **"NOBODY WATCHED OR HEARD IT"** with only what the site says |

## 2. Watching a YouTube video

Gemini takes a YouTube address as a video: OpenRouter's `video_url` content part, served by Google AI Studio. So the video is watched where it lives, by a model, for the question the person asked:

* the ladder is the clip path's: `AGENT_VIDEO_MODEL`, then each of `AGENT_VIDEO_FALLBACK_MODELS` (each must list `video` among its inputs). A model that fails, or answers `NOT WATCHED` (it was handed no video), passes to the next;
* the role is `link_watch` (`principles/roles.ts`): plain prose, 350 words at most, with times for the parts asked about;
* `LINK_WATCH=false` switches it off. `LINK_WATCH_DAILY` (20) is how many one person may have watched in 24 hours (in memory). A video the site says is over 20 minutes is not watched (`WATCH_SECONDS_MAX`, the same limit as an attached video).

**The money.** A video is about 300 tokens a second to a Gemini model, billed as used. It goes on the person's plan like every call, but **outside the bot's per-request cap**: the cap is sized for a message, and a cap spent on watching would leave nothing to write the answer with. The pictures looked at (a poster, a video file's frames) are on the request's own cap, as an attachment's are.

## 3. Never a guess

The line ahead of what comes back says what was really done: watched, read, or only described by its page. When nothing could be played the bot is told **NOBODY WATCHED OR HEARD IT**, to answer from what the site says, to say it could not play it, and not to describe what happens in it.

## 4. Only what a site publishes

oEmbed and a page's own tags are what a site puts out for exactly this. Nothing here pretends to be a site's own app, signs in, solves a challenge or takes a stream apart. So:

* a video that a site does not hand over as a file is **not downloaded**: off YouTube, a TikTok, a reel or a Twitch clip is known by its card and its poster, not by its pictures and sound;
* a page that sends the reader to its sign-in, its consent page or its robot check says nothing (`linkFacts` ignores it), and the card alone is used;
* a private or sign-in-only video is not read.

## 5. Safety

Every request goes through the egress guard (`web/safeFetch.ts`): https only, no private address (checked at connect time), three redirects, each checked, no cookie. A file is held to its kind's cap before and while it is read, three downloads at once in the whole process, and then meets every guard an attachment meets (typed by its bytes, bombs, the worker's own caps). Everything that came from the link, a watched video's words included, is wrapped as untrusted data (`asUntrusted`, `asUntrustedFile`). Nothing logs an address, a title or a word of what was read.

## 6. What needs a live check

* A real YouTube link through OpenRouter with the configured `AGENT_VIDEO_MODEL` (the tests use a stand-in model): that the provider takes the address, what a ten-minute video costs, and how long it takes.
* Whether YouTube's and Instagram's pages answer this server's address at all (a data-centre address is often sent to a robot check; the card still answers).
* A file link to a real video with the media worker and Deepgram switched on.
