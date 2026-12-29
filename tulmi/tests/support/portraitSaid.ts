/** What somebody said to their bots, read the way the server reads it (src/portrait/sources.ts turns and said), from a list a test holds. */
import type { Said, Sources } from "../../src/portrait/sources.js";

export const saidFrom = (list: () => readonly Said[]): Pick<Sources, "turns" | "said"> => ({
  turns: async (_u, since) => list().filter((x) => x.at > since).map(({ bot, at }) => ({ bot, at })),
  said: async (_u, q) => {
    const all = list().filter((x) => x.at > q.after && x.at < q.before).sort((a, b) => (a.at - b.at) * (q.newest ? -1 : 1)), got = all.slice(0, q.limit), end = all.length < q.limit;
    return { list: got, end, edge: end ? (q.newest ? q.after : q.before) : got[got.length - 1]!.at };
  },
});
