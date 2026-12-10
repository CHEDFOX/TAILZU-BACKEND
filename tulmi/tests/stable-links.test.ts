/**
 * A signed link made twice for the same thing a few ms apart is the same URL (its expiry is rounded up to a bucket), still verifies,
 * and never lives shorter than its ttl.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { filePicturePath, stableExp, verifyFilePicture } from "../src/media/link.js";
import { signMedia, verifyMedia } from "../src/cinema/media.js";
import { signQuery, verifyQuery } from "../src/botsBots/spaceLinks.js";

const HOUR = 3_600_000;
const USER = "user_1";
const FILE = "123e4567-e89b-12d3-a456-426614174000";
const KEY = `u/${USER}/cinema/watch/abc/w0.jpg`;
// Just after the start of a bucket, so a few ms later is in the same one.
const T0 = 1_800_000_000_000 - (1_800_000_000_000 % HOUR) + 5_000;

afterEach(() => vi.useRealTimers());

describe("stable signed links", () => {
  it("rounds up, never below the ttl: an hour bucket for a long ttl, a quarter of the ttl for a short one", () => {
    expect(stableExp(T0, 24 * HOUR)).toBeGreaterThanOrEqual(T0 + 24 * HOUR);
    expect(stableExp(T0, 24 * HOUR) % HOUR).toBe(0);
    expect(stableExp(T0, HOUR) % (HOUR / 4)).toBe(0);
    expect(stableExp(T0, HOUR)).toBeGreaterThanOrEqual(T0 + HOUR);
    expect(stableExp(T0, HOUR)).toBeLessThan(T0 + HOUR + HOUR / 4);
  });
  it("a file picture link is the same within a bucket and verifies", () => {
    vi.useFakeTimers(); vi.setSystemTime(T0);
    const a = filePicturePath(USER, FILE);
    vi.setSystemTime(T0 + 7);
    const b = filePicturePath(USER, FILE);
    expect(b).toBe(a);
    const q = new URL(a, "http://x").searchParams;
    expect(verifyFilePicture({ userId: USER, id: FILE, exp: q.get("exp"), sig: q.get("sig") })).toBe(true);
  });
  it("a cinema media link is the same within a bucket and verifies", () => {
    vi.useFakeTimers(); vi.setSystemTime(T0);
    const a = signMedia(KEY, { secret: "s" });
    vi.setSystemTime(T0 + 7);
    expect(signMedia(KEY, { secret: "s" })).toBe(a);
    const q = new URL(a, "http://x").searchParams;
    expect(verifyMedia(KEY, q.get("exp")!, q.get("sig")!, { secret: "s" })).toBe(true);
  });
  it("a shared-file link is the same within a bucket and verifies", () => {
    const a = signQuery("me", ["t", "m", "f"], T0);
    expect(signQuery("me", ["t", "m", "f"], T0 + 7)).toBe(a);
    const q = Object.fromEntries(new URLSearchParams(a));
    expect(verifyQuery(q, ["t", "m", "f"], T0 + 7)).toBe("me");
    expect(verifyQuery(q, ["t", "m", "x"], T0 + 7)).toBeNull();
    expect(verifyQuery(q, ["t", "m", "f"], T0 + HOUR + HOUR / 4 + 1)).toBeNull();
  });
});
