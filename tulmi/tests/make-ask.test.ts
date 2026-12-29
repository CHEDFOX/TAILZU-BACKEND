/**
 * WHAT TO MAKE (botsBots/makeAsk.ts). The model reads what a person means; the words are read here only when no model can be asked, and
 * then only for something new. It starts work that costs money, so what it must NOT take matters most.
 */
import { describe, expect, it } from "vitest";
import { makeTarget, missing, readMake, readRef, secondsIn, shapeIn, shapeTapped, type MakeAsk } from "../src/botsBots/makeAsk.js";
import type { ChatTurn, TurnFile } from "../src/botsBots/chat.js";

const does = (w: string) => readMake(w)?.do ?? null;

describe("something new", () => {
  it("a song, with the lines under it as its lyrics", () => {
    for (const w of ["make a birthday song for Riya, acoustic", "Can you create a jingle for my bakery?", "compose a lullaby", "ek gaana banao dadi ke liye", "generate some music for studying"]) expect(does(w), w).toBe("song");
    expect(readMake("make a slow song for Riya\nHappy birthday Riya\nthe whole street is singing")).toMatchObject({ words: "make a slow song for Riya", lyrics: "Happy birthday Riya\nthe whole street is singing", instrumental: false });
    expect(readMake("make a 30 second instrumental beat")).toMatchObject({ do: "song", instrumental: true, seconds: 30 });
  });
  it("a video, with the length and the shape they said", () => {
    expect(readMake("make a 10 second vertical video of a chai stall in the rain")).toMatchObject({ do: "film", seconds: 10, aspect: "9:16" });
    expect(readMake("create a youtube trailer for my book")).toMatchObject({ do: "film", aspect: "16:9" });
    expect(does("mere dukaan ka ek video bana do")).toBe("film");
    expect(readMake("make a music video for my band")).toMatchObject({ do: "film" });
  });
  it("nothing that only sounds like it", () => {
    for (const w of [
      "make a playlist of old songs", "what is this song?", "play a song", "how do I make a video in CapCut?", "start a video call with Mom", "make a video call to Riya", "find a video about knots",
      "send the video to Mom", "write a mail to Riya", "book a film ticket", "I want to watch a film", "what's on tomorrow?", "create a reminder to call Mom", "make a reservation for two", "should I make a video?",
    ]) expect(does(w), w).toBeNull();
  });
});

describe("a change is the model's to read", () => {
  it("is never taken off the words: with no model there is none to make it either", () => {
    for (const w of ["make it warmer", "crop it square", "cut the first 3 seconds", "take out the vocals", "animate it", "undo", "go back to the original", "sing it in Hindi", "background hata do"]) expect(does(w), w).toBeNull();
  });
});

describe("the one question", () => {
  const ask = (w: string) => missing(readMake(w) as MakeAsk);
  it("a video's shape, only when neither the words nor where it goes say it; never for a song or a change", () => {
    expect(ask("make a video of a chai stall in the rain")).toBe("shape");
    for (const w of ["make a reel of a chai stall", "make a video of a chai stall, 16:9", "make a birthday song for Riya"]) expect(ask(w), w).toBeNull();
    expect(missing({ do: "change", words: "warmer" })).toBeNull();
  });
  it("what it is about, when nothing was said at all", () => {
    for (const w of ["make a video", "Can you make me a 10 second video please?", "make a song", "ek video bana do"]) expect(ask(w), w).toBe("about");
  });
  it("a shape is answered by its own card, by the label tapped; anything else typed is the model's to read", () => {
    const q = { ask: "shape", words: "make a 20 second video of a chai stall" } as const;
    expect(shapeTapped(q, "Wide")).toEqual({ do: "film", aspect: "16:9", seconds: 20, words: q.words });
    expect(shapeTapped(q, " vertical ")).toMatchObject({ aspect: "9:16" });
    for (const w of ["for reels", "you choose", "what's on tomorrow?", "never mind"]) expect(shapeTapped(q, w), w).toBeNull();
    expect(shapeTapped({ ask: "about", words: "make a video" }, "Wide")).toBeNull();
    expect(missing(shapeTapped(q, "Square")!)).toBeNull();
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
