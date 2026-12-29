/**
 * THE MEETING BOT'S WORDS (src/meet/words.ts): which links are meetings (Google Meet, Zoom, Teams, Webex, and nothing else, not even a
 * meeting link inside another site's address); whether a line someone said in the call has the bot's name in it, whether it plainly calls it
 * (set off, greeted, in a question), and what its brain is asked, which is what tells a line to it from a line about it; and the two things
 * it does at once when told: stop talking, leave.
 */
import { describe, expect, it } from "vitest";
import { addressed, commandOf, meetingOf, wakeNames } from "../src/meet/words.js";

describe("meeting links", () => {
  it("finds the meeting in an invite, cleaned, with its platform", () => {
    expect(meetingOf("Join: https://meet.google.com/abc-defg-hij?authuser=0")).toEqual({ url: "https://meet.google.com/abc-defg-hij?authuser=0", platform: "google_meet" });
    expect(meetingOf("Zoom https://us02web.zoom.us/j/1234567890?pwd=xyz.")).toEqual({ url: "https://us02web.zoom.us/j/1234567890?pwd=xyz", platform: "zoom" });
    expect(meetingOf("https://teams.microsoft.com/l/meetup-join/19%3ameeting_x/0")?.platform).toBe("teams");
    expect(meetingOf("https://acme.webex.com/meet/asha")?.platform).toBe("webex");
    expect(meetingOf("meet.google.com/abc-defg-hij")).toEqual({ url: "https://meet.google.com/abc-defg-hij", platform: "google_meet" });
  });

  it("takes nothing else for a meeting", () => {
    expect(meetingOf("https://zoom.us/pricing")).toBeNull();
    expect(meetingOf("https://meet.google.com/")).toBeNull();
    expect(meetingOf("https://evil.com/meet.google.com/abc-defg-hij")).toBeNull();
    expect(meetingOf("https://meet.google.com.evil.com/abc-defg-hij")).toBeNull();
    expect(meetingOf("javascript:alert(1)")).toBeNull();
    expect(meetingOf("")).toBeNull();
  });
});

describe("talking to it", () => {
  const names = wakeNames("X0 Bot");

  it("answers to X0 as people say it and speech-to-text writes it", () => {
    expect(names).toEqual(expect.arrayContaining(["x0", "x zero", "ex zero", "ex oh"]));
    expect(wakeNames("Nova from Leaf & Co")).toContain("nova");
    expect(wakeNames("The Notes Bot")).not.toContain("the");
  });

  it("is called when its name is set off at the start, greeted, or in a question, and asked what is left without the name", () => {
    expect(addressed("X0, what did Ravi say about the launch date?", names)).toEqual({ named: true, called: true, rest: "what did ravi say about the launch date", asked: "what did Ravi say about the launch date?" });
    expect(addressed("Hey x zero what's next", names)).toMatchObject({ named: true, called: true, asked: "what's next" });
    expect(addressed("Ex oh, recap please", names)).toMatchObject({ named: true, called: true, asked: "recap please" });
    expect(addressed("X-0, leave the meeting", names)).toMatchObject({ named: true, called: true, asked: "leave the meeting" });
    // Its whole name, as its intro in the chat tells people to say it.
    expect(addressed("X0 Bot, what did Ravi say?", names)).toMatchObject({ named: true, called: true, asked: "what did Ravi say?" });
    expect(addressed("Nova, recap please", wakeNames("Nova"))).toMatchObject({ named: true, called: true, asked: "recap please" });
  });

  it("is called at the end of a question, and the whole line is what is asked", () => {
    expect(addressed("What do you think, X0?", names)).toMatchObject({ named: true, called: true, asked: "What do you think, X0?" });
    expect(addressed("Bye, X0", names)).toMatchObject({ named: true, called: true, asked: "Bye, X0" });
  });

  it("takes just its name as said to it, with nothing asked yet", () => {
    expect(addressed("X0?", names)).toEqual({ named: true, called: true, rest: "", asked: "" });
  });

  it("any other line with its name goes whole to its brain, which says whether it was to it or about it: no list of first words decides", () => {
    for (const line of ["X0 can you sum up", "X0 start a poll", "So X0 write that down", "Can you summarize so far X0", "X0 is slow on Android", "X0 Bot is slow on Android", "The X0 app crashed yesterday", "We shipped it, X0 works now"]) {
      expect(addressed(line, names), line).toMatchObject({ named: true, called: false, asked: line });
    }
    expect(addressed("Let's move on", names)).toMatchObject({ named: false, called: false, asked: "" });
    // A word that only has the name's letters in it is not its name.
    expect(addressed("The exobiology paper is out", names).named).toBe(false);
  });

  it("reads a command from what comes after its name, never from a line that only ends with it", () => {
    expect(commandOf(addressed("X0, bye", names).rest)).toBe("leave");
    expect(commandOf(addressed("Bye, X0", names).rest)).toBeNull();
  });

  it("stops talking, or leaves, when told", () => {
    expect(commandOf("stop")).toBe("stop");
    expect(commandOf("Stop talking please")).toBe("stop");
    expect(commandOf("leave the call")).toBe("leave");
    expect(commandOf("you can go now")).toBe("leave");
    expect(commandOf("what's the budget?")).toBeNull();
    expect(commandOf("stop the launch")).toBeNull();
  });
});
