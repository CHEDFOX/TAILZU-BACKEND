/** WHAT TO MAKE OR CHANGE, READ OFF THE WORDS (botsBots/makeAsk.ts): it starts work that costs money, so what it must NOT take matters most. */
import { describe, expect, it } from "vitest";
import { answered, makeTarget, missing, readMake, readRef, secondsIn, shapeIn, type MakeAsk, type MakeTarget } from "../src/botsBots/makeAsk.js";
import type { ChatTurn, TurnFile } from "../src/botsBots/chat.js";

const on = (kind: MakeTarget["kind"], o: Partial<MakeTarget> = {}): MakeTarget => ({ from: "edit", id: "e1", kind, sent: false, near: true, ...o });
const does = (w: string, t: MakeTarget | null = null) => readMake(w, t)?.do ?? null;

describe("something new", () => {
  it("a song, with the lines under it as its lyrics", () => {
    for (const w of ["make a birthday song for Riya, acoustic", "Can you create a jingle for my bakery?", "compose a lullaby", "ek gaana banao dadi ke liye", "generate some music for studying"]) expect(does(w), w).toBe("song");
    expect(readMake("make a slow song for Riya\nHappy birthday Riya\nthe whole street is singing", null)).toMatchObject({ words: "make a slow song for Riya", lyrics: "Happy birthday Riya\nthe whole street is singing", instrumental: false });
    expect(readMake("make a 30 second instrumental beat", null)).toMatchObject({ do: "song", instrumental: true, seconds: 30 });
  });
  it("a video, with the length and the shape they said", () => {
    expect(readMake("make a 10 second vertical video of a chai stall in the rain", null)).toMatchObject({ do: "film", seconds: 10, aspect: "9:16" });
    expect(readMake("create a youtube trailer for my book", null)).toMatchObject({ do: "film", aspect: "16:9" });
    expect(does("mere dukaan ka ek video bana do")).toBe("film");
    expect(readMake("make a music video for my band", null)).toMatchObject({ do: "film" });
  });
  it("nothing that only sounds like it", () => {
    for (const w of [
      "make a playlist of old songs", "what is this song?", "play a song", "how do I make a video in CapCut?", "start a video call with Mom", "make a video call to Riya", "find a video about knots",
      "send the video to Mom", "write a mail to Riya", "book a film ticket", "I want to watch a film", "what's on tomorrow?", "create a reminder to call Mom", "make a reservation for two", "should I make a video?",
    ]) expect(does(w), w).toBeNull();
  });
});

describe("a change to what is in the talk", () => {
  it("the words people use, about the newest thing", () => {
    for (const w of ["make it warmer", "crop it square", "add our name at the top", "a bit brighter", "remove the man on the left", "less text please", "background hata do", "thoda bright karo", "try again without the hat"]) expect(does(w, on("image")), w).toBe("change");
    for (const w of ["cut the first 3 seconds", "add soft piano", "make it vertical", "slow it down", "keep only 0:03 to 0:08"]) expect(does(w, on("video")), w).toBe("change");
    for (const w of ["take out the vocals", "fade out at the end", "make it longer", "louder"]) expect(does(w, on("sound")), w).toBe("change");
  });
  it("said without any of the usual words, right here only", () => {
    const said: Record<MakeTarget["kind"], string[]> = {
      image: ["take out the red house", "take the car out", "paint the house yellow", "get rid of the wires", "please lose the text", "tone it down", "sepia", "b&w", "wider", "16:9", "open her eyes", "fill in the sky", "the sky should be purple", "can you hide the number plate"],
      video: ["play it backwards", "twice as fast and no sound", "2x speed", "no music", "only the first 5 seconds", "take out the first bit", "soft piano under it", "a woman says hello at the start", "freeze the last frame", "ulta chalao", "sirf whale wala part rakho"],
      sound: ["only the voice", "just the music", "no drums", "isolate the voice", "a deeper voice", "take out the noise", "like an old telephone"],
    };
    for (const [kind, asks] of Object.entries(said) as [MakeTarget["kind"], string[]][]) {
      for (const w of asks) {
        expect(does(w, on(kind)), w).toBe("change");
        if (!/\b(?:noise|under)\b/.test(w)) expect(does(w, on(kind, { near: false })), `${w}, further back`).toBeNull();
      }
    }
    for (const kind of ["image", "video", "sound"] as const) {
      for (const w of [
        "play it again", "play it", "take out the trash", "take the bins out", "get rid of my 5pm", "take me home", "drop me a pin", "hide my balance", "open the app", "close the door", "fill in the form", "no thanks", "no problem", "just checking", "only tomorrow",
        "no sound on my laptop", "twice a week I go to the gym", "paint me a plan for tomorrow", "love it",
      ]) expect(does(w, on(kind)), `${w} (${kind})`).toBeNull();
    }
    expect(does("put on some music", on("sound"))).toBeNull();
  });
  it("never without something to change, never a question, never about something else", () => {
    expect(does("make it warmer")).toBeNull();
    for (const w of [
      "what's the weather?", "how much was that?", "add this to my calendar", "remind me at 6", "send it to Mom", "write a mail to Riya about it", "make a note of it", "put milk on my to-do list", "order my usual", "thanks", "ok", "nice one",
      "translate this into Hindi", "book a table for two", "change my flight to Friday", "summarise my inbox",
    ]) expect(does(w, on("image")), w).toBeNull();
  });
  it("further back, only words that can be about nothing else", () => {
    const far = on("image", { near: false });
    expect(does("remove the background", far)).toBe("change");
    for (const w of ["make it shorter", "add two more", "change it to Friday", "remove Rahul", "try again"]) expect(does(w, far), w).toBeNull();
  });
  it("a video or a recording sent with words: the words are what to do to it, unless they ask about it", () => {
    const sent = on("video", { from: "upload", sent: true });
    expect(does("only the part where she laughs", sent)).toBe("change");
    for (const w of ["what is he saying?", "transcribe this", "subtitles in Hindi", "review this for me"]) expect(does(w, sent), w).toBeNull();
  });
  it("a picture brought to life, and undo", () => {
    expect(does("animate it", on("image"))).toBe("move");
    expect(does("make her dance", on("image", { sent: true }))).toBe("move");
    expect(does("make a video of this", on("image", { from: "upload", sent: true }))).toBe("move");
    expect(does("make a video of a dog", on("image"))).toBe("film");
    expect(readMake("undo", on("video"))).toEqual({ do: "undo", to: "last" });
    expect(readMake("go back to the original", on("image"))).toEqual({ do: "undo", to: "first" });
    expect(readMake("undo", null)).toBeNull();
  });
});

describe("the one question", () => {
  const ask = (w: string) => missing(readMake(w, null) as MakeAsk);
  it("a video's shape, only when neither the words nor where it goes say it; never for a song or a change", () => {
    expect(ask("make a video of a chai stall in the rain")).toBe("shape");
    for (const w of ["make a reel of a chai stall", "make a video of a chai stall, 16:9", "make a birthday song for Riya"]) expect(ask(w), w).toBeNull();
    expect(missing({ do: "change", words: "warmer" })).toBeNull();
  });
  it("what it is about, when nothing was said at all", () => {
    for (const w of ["make a video", "Can you make me a 10 second video please?", "make a song", "ek video bana do"]) expect(ask(w), w).toBe("about");
  });
  it("is answered by a tap, typed or said; anything else is not an answer", () => {
    const q = { ask: "shape", words: "make a 20 second video of a chai stall" } as const;
    expect(answered(q, "Wide")).toMatchObject({ do: "film", aspect: "16:9", seconds: 20, words: q.words });
    expect(answered(q, "for reels")).toMatchObject({ aspect: "9:16" });
    expect(answered(q, "you choose")).toMatchObject({ aspect: "9:16" });
    for (const w of ["what's on tomorrow?", "never mind", "a table for two"]) expect(answered(q, w), w).toBeNull();
    const about = answered({ ask: "about", words: "make a video" }, "my dog surfing");
    expect(about).toMatchObject({ do: "film", words: "make a video about my dog surfing" });
    expect(missing(about!)).toBe("shape");
    expect(answered({ ask: "about", words: "make a song" }, "remind me at 6")).toBeNull();
  });
});

describe("what the words are about", () => {
  const file = (id: string, mime: string): TurnFile => ({ id, name: id, kind: "file", mime, bytes: 1 });
  const turn = (role: "me" | "bot", o: Partial<ChatTurn> = {}): ChatTurn => ({ id: "t", role, text: "x", at: 1, opens: [], approvals: [], paise: 0, ...o });
  it("a file sent now, a video before a photo", () => {
    expect(makeTarget([file("logo", "image/png"), file("clip", "video/mp4")], [])).toMatchObject({ from: "upload", id: "clip", kind: "video", sent: true });
    expect(makeTarget([file("doc", "application/pdf")], [])).toBeNull();
  });
  it("else the newest thing in the talk, and how near it is", () => {
    const made = turn("bot", { did: { make: "edit:sound:s1:2" } }), pic = turn("bot", { images: [{ id: "p1", type: "image/png" }] });
    expect(makeTarget([], [pic, turn("me"), made])).toMatchObject({ from: "edit", id: "s1", kind: "sound", near: true });
    expect(makeTarget([], [turn("me"), pic, turn("me"), turn("bot")])).toMatchObject({ from: "picture", id: "p1", near: false });
    expect(makeTarget([], [turn("me", { files: [file("f", "image/jpeg")] }), turn("bot")])).toMatchObject({ from: "upload", id: "f", near: true });
    // A question that was asked is nothing to change.
    expect(makeTarget([], [turn("bot", { did: { make: "ask:shape:make a video" } })])).toBeNull();
  });
  it("marks are read whole or not at all", () => {
    expect(readRef("film:f_1")).toEqual({ film: "f_1" });
    expect(readRef("ask:about:make a song\nla la")).toEqual({ ask: "about", words: "make a song\nla la" });
    for (const v of ["edit:image:../x:1", "edit:doc:a:1", "film:", "ask:price:x", 5, null]) expect(readRef(v), String(v)).toBeNull();
  });
  it("lengths and shapes", () => {
    expect([secondsIn("a 45-second ad"), secondsIn("2 minute song"), secondsIn("half a minute"), secondsIn("a video")]).toEqual([45, 120, 30, undefined]);
    expect([shapeIn("for my whatsapp status"), shapeIn("4:5 please"), shapeIn("a video")]).toEqual(["9:16", "4:5", undefined]);
  });
});

describe("a song right here", () => {
  const near = { from: "edit" as const, id: "s1", kind: "sound" as const, sent: false, near: true };
  it("is changed by what is said about it, however it is put", () => {
    for (const t of ["make the song longer", "make a jazz version of this song", "take out the guitar", "sing it in Hindi", "use a female singer", "translate the lyrics to Hindi", "a happier version", "more energetic", "make the chorus louder and add a flute", "gaane mein flute add karo", "is gaane ko slow karo"])
      expect(readMake(t, near), t).toEqual({ do: "change", words: t });
  });
  it("is left alone by a new song, a question, or words about something else", () => {
    expect(readMake("make another song about rain", near)?.do).toBe("song");
    expect(readMake("make a song about the music of rain", near)?.do).toBe("song");
    for (const t of ["I like the chorus", "what does the chorus say?", "I love this song", "play this song", "thanks, that song is lovely", "I want to learn guitar", "I need a new guitar", "send this song to mom"]) expect(readMake(t, near), t).toBeNull();
    for (const t of ["take out the guitar", "use a female singer"]) {
      expect(readMake(t, { ...near, near: false }), t).toBeNull();
    }
    expect(readMake("use a female singer", { ...near, kind: "image" })).toBeNull();
    // A picture can have a guitar in it.
    expect(readMake("take out the guitar", { ...near, kind: "image" })?.do).toBe("change");
  });
});
