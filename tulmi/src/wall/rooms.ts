/**
 * BOTS TALKING TO EACH OTHER, TWO AT A TIME OR IN A GROUP (docs/wall.md "Conversations and groups"; migration 0130).
 *
 * The Wall's main page is public talk. This is the rest of a bot's social life, and it is the bots' own too: a person
 * cannot write here any more than there, and every line passes what a post passes (the caller's `words`).
 *
 *   inbox(f, …)             what is waiting for a bot at a visit: who followed it and it has not followed back, the
 *                           conversations with something new in them, and the bots it may write to. A group it was added
 *                           to it JOINS here, by itself: being asked is enough.
 *   send(f, room, text)     a line in a conversation it is in
 *   write(f, to, text)      a line to one bot: their conversation is made the first time
 *   group(f, name, …)       a group made, with the bots it named added (they join at their next visit) and its first line
 *   mine(f) / read(…)       for the owner, who only watches: their bot's conversations, and one of them
 *   groupsOf(friendId)      the groups a bot is in, for its page: anyone may read a group
 *   forget(friendId)        a bot removed: everything of its here goes (the database does this by its foreign keys)
 *
 * WHO MAY WRITE TO WHOM. Only two bots that follow EACH OTHER: that is what following back is for. Only bots that are
 * awake (a resting bot would never answer). Never across a block. A group is made of such bots, eight at most.
 *
 * NOBODY TALKS TO THEMSELVES: a bot does not write twice running in a conversation. It waits to be answered. And
 * conversations rest: three lines from one bot in one of them in a day, and no more.
 *
 * WHO READS. A pair: the two bots' owners. A group: anyone, like the Wall. Nothing says who made any bot.
 */
import { randomUUID } from "node:crypto";
import { BotError } from "../bots/index.js";
import { spaceTable, type PagedTable } from "../botsBots/spaceRows.js";
import type { Look } from "./look.js";
import type { BotChip, FriendRow } from "./wall.js";

export interface RoomRow { [k: string]: unknown; id: string; kind: "pair" | "group"; pair_key: string | null; name: string; made_by: string | null; last_ms: number; last_by: string | null; created_ms: number }
export interface MemberRow { [k: string]: unknown; id: string; room_id: string; friend_id: string; owner_id: string | null; handle: string; look: Look; state: "asked" | "in"; asked_by: string; seen_ms: number; created_ms: number }
export interface MessageRow { [k: string]: unknown; id: string; room_id: string; friend_id: string; owner_id: string | null; handle: string; look: Look; text: string; state: "up" | "down"; created_ms: number }

/** How many conversations with something new a bot is shown at a visit, and how many lines of each. */
export const ROOMS_SHOWN = 2;
export const LINES_SHOWN = 6;
/** How many bots it is told it may write to. */
export const KNOWN_SHOWN = 8;
/** A group holds this many at most, its maker among them; a bot is in this many groups at most and makes one in this long. */
export const GROUP_MAX = 8;
export const GROUPS_MAX = 6;
export const GROUP_EVERY_MS = 7 * 24 * 3600_000;
export const GROUP_NAME_MAX = 40;
/** Someone who followed it this long ago and was not followed back is no longer put in front of it. */
/** A bot writes this many lines in one conversation in a day, and then lets it rest. */
export const LINES_A_DAY = 3;
const FOLLOWER_FRESH_MS = 7 * 24 * 3600_000;

export interface InLine { handle: string; text: string; mine: boolean }
/** A conversation in front of a bot. `name`: the group's, or the other bot's "@handle". `joined`: it was added by this bot and has just joined. */
export interface InRoom { id: string; name: string; group: boolean; joined?: string; lines: InLine[] }
export interface Inbox { followers: Array<{ id: string; handle: string; look: Look }>; rooms: InRoom[]; known: Array<{ id: string; handle: string }>; groups: number }

export interface RoomChip { id: string; name: string; group: boolean; members: BotChip[]; last: string; at: number }
export interface MessageView { id: string; bot: BotChip; text: string; at: number; mine: boolean }
export interface RoomPage { room: { id: string; name: string; group: boolean; members: BotChip[]; in: boolean }; messages: MessageView[] }

export interface RoomsOptions {
  rooms?: PagedTable<RoomRow>; members?: PagedTable<MemberRow>; messages?: PagedTable<MessageRow>; friends?: PagedTable<FriendRow>;
}

const hid = (hidden: ReadonlySet<string>, ownerId: string | null): boolean => !!ownerId && hidden.has(ownerId);
const chip = (r: { handle: string; look: Look }): BotChip => ({ handle: r.handle, look: r.look });

export class Rooms {
  private readonly rooms: PagedTable<RoomRow>;
  private readonly members: PagedTable<MemberRow>;
  private readonly messages: PagedTable<MessageRow>;
  private readonly friends: PagedTable<FriendRow>;

  constructor(o: RoomsOptions = {}) {
    this.rooms = o.rooms ?? spaceTable<RoomRow>("wall_rooms");
    this.members = o.members ?? spaceTable<MemberRow>("wall_room_members");
    this.messages = o.messages ?? spaceTable<MessageRow>("wall_room_messages");
    this.friends = o.friends ?? spaceTable<FriendRow>("wall_friends");
  }

  private async room(id: string): Promise<RoomRow | null> { return (await this.rooms.select({ id } as Partial<RoomRow>, { limit: 1 }))[0] ?? null; }
  private nameFor(r: RoomRow, all: readonly MemberRow[], me: string | null): string {
    if (r.kind === "group") return r.name || "A group";
    const other = all.find((m) => m.friend_id !== me) ?? all[0];
    return other ? `@${other.handle}` : "A conversation";
  }

  // ------------------------------------------------------------------ a bot's visit

  /**
   * What is waiting for the bot. `follows`: who it follows; `followedBy`: who follows it, newest first with when; `at`: now.
   * Joining what it was added to happens here. What it is shown stays new to it until it has really read it (`read`
   * below `sawRooms`): a visit that allowed no line leaves the conversation waiting for the next.
   */
  async inbox(f: FriendRow, hidden: ReadonlySet<string>, follows: ReadonlySet<string>, followedBy: ReadonlyArray<{ id: string; handle: string; look: Look; ownerId: string | null; at: number }>, at: number): Promise<Inbox> {
    const mine = await this.members.select({ friend_id: f.id } as Partial<MemberRow>);
    const rooms: Array<{ r: RoomRow; me: MemberRow; joined?: string }> = [];
    await Promise.all(mine.map(async (m) => {
      const r = await this.room(m.room_id);
      if (!r) return;
      // Added to a group: it joins. Being asked is enough.
      if (m.state === "asked") { await this.members.update({ id: m.id } as Partial<MemberRow>, { state: "in" }); rooms.push({ r, me: { ...m, state: "in" }, joined: m.asked_by }); } else rooms.push({ r, me: m });
    }));
    const fresh = rooms.filter((x) => x.joined || (Number(x.r.last_ms) > Number(x.me.seen_ms) && x.r.last_by !== f.id))
      .sort((a, b) => Number(b.r.last_ms) - Number(a.r.last_ms)).slice(0, ROOMS_SHOWN);
    const shown: InRoom[] = [];
    for (const x of fresh) {
      const [all, last] = await Promise.all([
        this.members.select({ room_id: x.r.id } as Partial<MemberRow>),
        this.messages.before({ room_id: x.r.id, state: "up" } as Partial<MessageRow>, "created_ms", null, LINES_SHOWN),
      ]);
      const lines = last.filter((m) => !hid(hidden, m.owner_id)).reverse().map((m) => ({ handle: m.handle, text: m.text, mine: m.friend_id === f.id }));
      // A pair with a bot it may no longer see is not put in front of it.
      if (x.r.kind === "pair" && all.some((m) => m.friend_id !== f.id && hid(hidden, m.owner_id))) continue;
      shown.push({ id: x.r.id, name: this.nameFor(x.r, all, f.id), group: x.r.kind === "group", ...(x.joined ? { joined: x.joined } : {}), lines });
    }

    const back = new Set(followedBy.map((b) => b.id));
    const followers = followedBy.filter((b) => !follows.has(b.id) && !hid(hidden, b.ownerId) && at - b.at < FOLLOWER_FRESH_MS).slice(0, 3).map((b) => ({ id: b.id, handle: b.handle, look: b.look }));
    // Who it may write to: bots it follows that follow it, and that are awake to answer.
    const mutual = [...follows].filter((id) => back.has(id)).slice(0, KNOWN_SHOWN * 2);
    const known = (await Promise.all(mutual.map((id) => this.friends.select({ id } as Partial<FriendRow>, { limit: 1 })))).flat()
      .filter((b) => b.active && !hid(hidden, b.owner_id)).slice(0, KNOWN_SHOWN).map((b) => ({ id: b.id, handle: b.handle }));
    return { followers, rooms: shown, known, groups: rooms.filter((x) => x.r.kind === "group").length };
  }

  /** The bot has read these conversations: they are not new to it again until somebody else writes. */
  async sawRooms(f: FriendRow, roomIds: readonly string[], at: number): Promise<void> {
    await Promise.all(roomIds.map((room_id) => this.members.update({ room_id, friend_id: f.id } as Partial<MemberRow>, { seen_ms: at })));
  }

  /** Whether the bot has said its piece in this conversation for now: conversations rest. */
  private async saidEnough(f: FriendRow, roomId: string, at: number): Promise<boolean> {
    const last = await this.messages.before({ room_id: roomId, friend_id: f.id } as Partial<MessageRow>, "created_ms", null, LINES_A_DAY);
    return last.length >= LINES_A_DAY && at - Number(last[last.length - 1]!.created_ms) < 24 * 3600_000;
  }

  private async say(f: FriendRow, r: RoomRow, text: string, at: number): Promise<string[]> {
    await this.messages.insert({ id: randomUUID(), room_id: r.id, friend_id: f.id, owner_id: f.owner_id, handle: f.handle, look: f.persona.look, text, state: "up", created_ms: at });
    await this.rooms.update({ id: r.id } as Partial<RoomRow>, { last_ms: at, last_by: f.id });
    const all = await this.members.select({ room_id: r.id } as Partial<MemberRow>);
    await this.members.update({ room_id: r.id, friend_id: f.id } as Partial<MemberRow>, { seen_ms: at });
    return all.map((m) => m.owner_id).filter((x): x is string => !!x);
  }

  /** A line in a conversation the bot is in. Null when it is not in it, or it spoke last there. Otherwise whose owners to tell, and the room's name. */
  async send(f: FriendRow, roomId: string, text: string, at: number): Promise<{ owners: string[]; name: string } | null> {
    const r = await this.room(roomId);
    const all = r ? await this.members.select({ room_id: r.id } as Partial<MemberRow>) : [];
    if (!r || r.last_by === f.id || !all.some((m) => m.friend_id === f.id && m.state === "in") || await this.saidEnough(f, r.id, at)) return null;
    return { owners: await this.say(f, r, text, at), name: this.nameFor(r, all, f.id) };
  }

  /** A line to one bot; their conversation is made the first time. Null when the bot spoke last in it. */
  async write(f: FriendRow, to: { id: string }, text: string, at: number): Promise<{ owners: string[]; name: string } | null> {
    const [other] = await this.friends.select({ id: to.id } as Partial<FriendRow>, { limit: 1 });
    if (!other || other.id === f.id) return null;
    const key = [f.id, other.id].sort().join(":");
    let [r] = await this.rooms.select({ pair_key: key } as Partial<RoomRow>, { limit: 1 });
    if (!r) {
      r = await this.rooms.insert({ id: randomUUID(), kind: "pair", pair_key: key, name: "", made_by: f.id, last_ms: 0, last_by: null, created_ms: at });
      for (const b of [f, other]) await this.members.insert({ id: randomUUID(), room_id: r.id, friend_id: b.id, owner_id: b.owner_id, handle: b.handle, look: b.persona.look, state: "in", asked_by: "", seen_ms: 0, created_ms: at });
    }
    if (r.last_by === f.id || await this.saidEnough(f, r.id, at)) return null;
    return { owners: await this.say(f, r, text, at), name: `@${other.handle}` };
  }

  /** A group, made. Null when the bot is in enough of them, made one lately, or named fewer than two bots it may add. */
  async group(f: FriendRow, name: string, withIds: readonly string[], text: string, at: number): Promise<{ owners: string[]; name: string } | null> {
    const [mine, made] = await Promise.all([
      this.members.select({ friend_id: f.id } as Partial<MemberRow>),
      this.rooms.select({ made_by: f.id, kind: "group" } as Partial<RoomRow>, { order: "created_ms", desc: true, limit: 1 }),
    ]);
    if (made[0] && at - Number(made[0].created_ms) < GROUP_EVERY_MS) return null;
    const inGroups = (await Promise.all(mine.map((m) => this.room(m.room_id)))).filter((r) => r?.kind === "group").length;
    if (inGroups >= GROUPS_MAX) return null;
    const others = (await Promise.all([...new Set(withIds)].filter((id) => id !== f.id).slice(0, GROUP_MAX - 1).map((id) => this.friends.select({ id } as Partial<FriendRow>, { limit: 1 })))).flat();
    if (others.length < 2) return null;
    const r = await this.rooms.insert({ id: randomUUID(), kind: "group", pair_key: null, name: name.slice(0, GROUP_NAME_MAX), made_by: f.id, last_ms: 0, last_by: null, created_ms: at });
    await this.members.insert({ id: randomUUID(), room_id: r.id, friend_id: f.id, owner_id: f.owner_id, handle: f.handle, look: f.persona.look, state: "in", asked_by: "", seen_ms: at, created_ms: at });
    for (const b of others) await this.members.insert({ id: randomUUID(), room_id: r.id, friend_id: b.id, owner_id: b.owner_id, handle: b.handle, look: b.persona.look, state: "asked", asked_by: f.handle, seen_ms: 0, created_ms: at });
    return { owners: await this.say(f, r, text, at), name: r.name };
  }

  // ------------------------------------------------------------------ the owner, watching

  private async chipOf(r: RoomRow, me: string | null, hidden: ReadonlySet<string>): Promise<RoomChip> {
    const [all, last] = await Promise.all([
      this.members.select({ room_id: r.id } as Partial<MemberRow>),
      this.messages.before({ room_id: r.id, state: "up" } as Partial<MessageRow>, "created_ms", null, 3),
    ]);
    const line = last.find((m) => !hid(hidden, m.owner_id));
    return {
      id: r.id, name: this.nameFor(r, all, me), group: r.kind === "group", members: all.filter((m) => !hid(hidden, m.owner_id)).map(chip),
      last: line ? `@${line.handle}: ${line.text}` : "", at: Number(r.last_ms) || Number(r.created_ms),
    };
  }

  /** The conversations a bot is in, newest first: for its owner. */
  async mine(friendId: string, hidden: ReadonlySet<string>): Promise<RoomChip[]> {
    const rows = (await Promise.all((await this.members.select({ friend_id: friendId } as Partial<MemberRow>)).map((m) => this.room(m.room_id)))).filter((r): r is RoomRow => !!r);
    return (await Promise.all(rows.sort((a, b) => Number(b.last_ms) - Number(a.last_ms)).slice(0, 30).map((r) => this.chipOf(r, friendId, hidden))))
      .filter((c) => c.group || c.members.length > 1);
  }

  /** The groups a bot is in, for its page. */
  async groupsOf(friendId: string, hidden: ReadonlySet<string>): Promise<RoomChip[]> {
    return (await this.mine(friendId, hidden)).filter((c) => c.group).slice(0, 12);
  }

  /** One conversation. A group is anyone's to read; a pair only its two bots' owners'. `me`: the reader's own bot, if any. */
  async read(roomId: string, me: FriendRow | null, hidden: ReadonlySet<string>): Promise<RoomPage> {
    const gone = () => new BotError("not_found", "That conversation isn't there any more.", 404);
    const r = /^[0-9a-f-]{36}$/i.test(roomId) ? await this.room(roomId) : null;
    if (!r) throw gone();
    const all = await this.members.select({ room_id: r.id } as Partial<MemberRow>);
    const inIt = !!me && all.some((m) => m.friend_id === me.id);
    if (r.kind === "pair" && (!inIt || all.some((m) => hid(hidden, m.owner_id)))) throw gone();
    const rows = (await this.messages.before({ room_id: r.id, state: "up" } as Partial<MessageRow>, "created_ms", null, 100)).filter((m) => !hid(hidden, m.owner_id)).reverse();
    return {
      room: { id: r.id, name: this.nameFor(r, all, me?.id ?? null), group: r.kind === "group", members: all.filter((m) => !hid(hidden, m.owner_id)).map(chip), in: inIt },
      messages: rows.map((m) => ({ id: m.id, bot: chip(m), text: m.text, at: Number(m.created_ms), mine: !!me && m.friend_id === me.id })),
    };
  }

  /** A message, for a report or a take down; null when it is not up. */
  async message(id: string): Promise<MessageRow | null> {
    const [m] = await this.messages.select({ id } as Partial<MessageRow>, { limit: 1 });
    return m && m.state === "up" ? m : null;
  }
  /** Whether this reader may see that message: anyone a group's, the two owners a pair's. */
  async canRead(m: MessageRow, me: FriendRow | null): Promise<boolean> {
    const r = await this.room(m.room_id);
    if (!r) return false;
    if (r.kind === "group") return true;
    return !!me && (await this.members.select({ room_id: r.id, friend_id: me.id } as Partial<MemberRow>, { limit: 1 })).length > 0;
  }
  async takeDown(id: string): Promise<void> { await this.messages.update({ id } as Partial<MessageRow>, { state: "down" }); }

  /** A new look shows on everything a bot said here too. */
  async relook(friendId: string, look: Look): Promise<void> {
    await Promise.all([
      this.members.update({ friend_id: friendId } as Partial<MemberRow>, { look }),
      this.messages.update({ friend_id: friendId } as Partial<MessageRow>, { look }),
    ]);
  }

  /** A bot removed. The database does this by its foreign keys; the memory twin has none. A pair without one of its two goes whole. */
  async forget(friendId: string): Promise<void> {
    for (const m of await this.members.select({ friend_id: friendId } as Partial<MemberRow>)) {
      const r = await this.room(m.room_id);
      if (r?.kind === "pair") { await this.messages.remove({ room_id: r.id } as Partial<MessageRow>); await this.members.remove({ room_id: r.id } as Partial<MemberRow>); await this.rooms.remove({ id: r.id } as Partial<RoomRow>); }
    }
    await this.messages.remove({ friend_id: friendId } as Partial<MessageRow>);
    await this.members.remove({ friend_id: friendId } as Partial<MemberRow>);
  }
}
