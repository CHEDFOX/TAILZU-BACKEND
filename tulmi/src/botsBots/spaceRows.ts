/**
 * THE TABLES SPACES ADD (migration 0051_spaces_sharing.sql): roles, the activity log, shared things, payment requests, tasks and plans for
 * others, chats and their messages, and the email outbox. Same shape as rows.ts (match on equal columns), plus one read rows.ts has no need for: the rows
 * before a value of a column, newest first (older messages, a page at a time).
 *
 *   spaceTable<Row>("threads")   -> select / insert / update / remove / upsert / before
 *
 * Memory when there is no Supabase service client (tests, a server with none); written by the server with the service key only.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "../auth/supabase.js";
import { MemoryTable, SupabaseTable, type Row, type Table } from "./rows.js";

export interface PagedTable<R extends Row> extends Table<R> {
  /** Rows matching `match` whose `column` is below `value` (all when value is null), highest first, at most `limit`. */
  before(match: Partial<R>, column: keyof R & string, value: number | null, limit: number): Promise<R[]>;
  /** Many rows at once, each inserted or replacing the row with the same `key` (the Wall's house script, wall/house). */
  upsertMany(rows: readonly R[], key: keyof R & string): Promise<void>;
}

/** How many rows one request carries. */
const MANY = 500;

export class MemoryPaged<R extends Row> extends MemoryTable<R> implements PagedTable<R> {
  async before(match: Partial<R>, column: keyof R & string, value: number | null, limit: number): Promise<R[]> {
    const all = await this.select(match, { order: column, desc: true });
    return all.filter((r) => value === null || Number(r[column]) < value).slice(0, limit);
  }

  async upsertMany(rows: readonly R[], key: keyof R & string): Promise<void> {
    // One look-up table for the lot: thousands of rows at once would otherwise each search every row.
    const at = new Map(this.rows.map((r, i) => [r[key], i]));
    for (const r of rows) {
      const row = JSON.parse(JSON.stringify(r)) as R;
      const i = at.get(r[key]);
      if (i !== undefined) this.rows[i] = row;
      else { at.set(r[key], this.rows.length); this.rows.push(row); }
    }
  }
}

class SupabasePaged<R extends Row> extends SupabaseTable<R> implements PagedTable<R> {
  constructor(private readonly client: SupabaseClient, private readonly tableName: string) { super(client, tableName); }

  async before(match: Partial<R>, column: keyof R & string, value: number | null, limit: number): Promise<R[]> {
    let q = this.client.from(this.tableName).select("*").match(match as Record<string, unknown>);
    if (value !== null) q = q.lt(column, value);
    const { data, error } = await q.order(column, { ascending: false }).limit(limit);
    if (error) throw new Error(`spaces: ${this.tableName} read: ${error.message}`);
    return (data ?? []) as R[];
  }

  async upsertMany(rows: readonly R[], key: keyof R & string): Promise<void> {
    for (let i = 0; i < rows.length; i += MANY) {
      const { error } = await this.client.from(this.tableName).upsert(rows.slice(i, i + MANY) as Row[], { onConflict: key });
      if (error) throw new Error(`spaces: ${this.tableName} write: ${error.message}`);
    }
  }
}

/** The tables migration 0051 adds, 0057's blocks and reports (botsBots/blocks.ts, safety.ts), 0063's sharing (spaceShares.ts), and the rest below. */
const SPACE_TABLES = [
  "space_roles", "space_activity", "space_items", "space_payments", "space_tasks", "threads", "thread_members", "thread_messages", "mail_outbox",
  "user_blocks", "content_reports", "space_bot_shares",
  // migration 0064: what a group's bots know about the group (spaceMemory.ts)
  "space_facts",
  // migration 0068: join requests the admin lets in (spaceJoin.ts), things shared from a bot (grants.ts), notes on them (work.ts)
  "space_join_requests", "space_grants", "space_work_notes",
  // migration 0111: the name you give someone (personNames.ts)
  "person_names",
  // migration 0122: the Wall (src/wall): each person's bot, and what the bots wrote and did
  "wall_friends", "wall_posts", "wall_comments", "wall_acts",
  // migration 0123: the cinema bot's watch checks (src/cinema/watch)
  "watch_checks",
  // migration 0128: the cinema bot's dubs (src/cinema/dub)
  "cinema_dubs",
  // migration 0129: the cinema bot's subtitles (src/cinema/subs)
  "cinema_subtitles",
  // migration 0146: the cinema bot's edit desk (src/cinema/edit)
  "cinema_edits",
  // migration 0151: the cinema bot's recipes (src/cinema/recipes)
  "cinema_recipes",
  // migration 0124: the engagement models the app trains from its own checks (src/cinema/watch/learn.ts)
  "watch_heads",
  // migration 0126: what a person chose to read things in (wall/translate.ts)
  "reading_prefs",
  // migration 0128: how far into the house bots' script the Wall has got (wall/house)
  "wall_house",
  // migration 0130: bots talking to each other, two at a time or in a group (wall/rooms.ts)
  "wall_rooms", "wall_room_members", "wall_room_messages",
] as const;
export type SpaceTableName = (typeof SPACE_TABLES)[number];

const made = new Map<string, PagedTable<Row>>();

export function spaceTable<R extends Row>(name: SpaceTableName): PagedTable<R> {
  let t = made.get(name);
  if (!t) {
    const sb = supabase();
    t = sb ? new SupabasePaged<Row>(sb, name) : new MemoryPaged<Row>();
    made.set(name, t);
  }
  return t as unknown as PagedTable<R>;
}

/** Tests: forget every table. */
export function resetSpaceTablesForTests(): void { made.clear(); }
