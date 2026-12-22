/**
 * THE TOOLS A MADE BOT GETS FROM ITS BLUEPRINT (bots/tools.ts adds them when the bot has one).
 *
 *   rows_list, rows_add, rows_update, rows_delete   its own tables: every row checked against the table's fields
 *   bot_change                                      changing itself when its owner asks in its chat ("also keep who paid",
 *                                                   "stop the nightly check"): one change, checked, said back in a line
 *   site_act                                        steps on a site it may act on: sealed, shown as a card, done by the phone
 *                                                   only when the person taps it, and never paying
 *
 * Every write goes through MadeBots (service.ts), the same as the screen's and the routes', so the checks are the same.
 */
import type { ToolDef } from "../../code/brain/types.js";
import { FIELD_TYPES, type Blueprint } from "./types.js";
import type { BlueprintChange, MadeBots } from "./service.js";
import type { StoredBot } from "../types.js";
import { SITE_ACT_SCHEME, type SiteStep } from "./siteAct.js";
import type { ToolRecord } from "../tools.js";

export interface MadePort {
  made: MadeBots;
  /** The bot as kept now (a change earlier in the run is seen by the next call). */
  bot(userId: string, botId: string): Promise<StoredBot | null>;
}

export interface MadeTool { def: ToolDef; run(args: Record<string, unknown>): Promise<{ content: string; ok: boolean }> }

const tableKeys = (b: Blueprint) => b.tables.map((t) => t.key);

export function madeTools(o: { port: MadePort; userId: string; botId: string; blueprint: Blueprint; record: ToolRecord; tz?: number }): MadeTool[] {
  const { port, userId, botId, record } = o;
  const b = o.blueprint;
  const now = () => port.bot(userId, botId);
  const fail = (errors: string[]) => ({ content: errors.join(" "), ok: false });
  const out: MadeTool[] = [];

  if (b.tables.length) {
    const tables = tableKeys(b);
    out.push({
      def: {
        name: "rows_list",
        description: "Read rows of one of your tables, newest first. Use it before answering about what you keep, and to find a row's id to change or remove.",
        parameters: { type: "object", additionalProperties: false, required: ["table"], properties: {
          table: { type: "string", enum: tables }, limit: { type: "integer", minimum: 1, maximum: 100 },
        } },
      },
      async run(a) {
        const bot = await now(); if (!bot) return fail(["The bot is gone."]);
        const rows = await port.made.rows(userId, bot, String(a.table), Number(a.limit) || 30);
        if (!rows.length) return { content: `No rows in ${a.table} yet.`, ok: true };
        return { content: rows.map((r) => `${r.id}\t${JSON.stringify(r.data)}`).join("\n"), ok: true };
      },
    });
    out.push({
      def: {
        name: "rows_add",
        description: "Add a row to one of your tables. Give its fields by key; money and numbers as numbers, dates as YYYY-MM-DD, a choice as one of its options.",
        parameters: { type: "object", additionalProperties: false, required: ["table", "row"], properties: {
          table: { type: "string", enum: tables }, row: { type: "object", description: "The row's fields, by key." },
        } },
      },
      async run(a) {
        const bot = await now(); if (!bot) return fail(["The bot is gone."]);
        const r = await port.made.add(userId, bot, String(a.table), a.row);
        return r.ok ? { content: `${r.said} (id ${r.value.id})`, ok: true } : fail(r.errors);
      },
    });
    out.push({
      def: {
        name: "rows_update",
        description: "Change some fields of one row, by its id (from rows_list). Only the fields given change.",
        parameters: { type: "object", additionalProperties: false, required: ["id", "row"], properties: { id: { type: "string" }, row: { type: "object" } } },
      },
      async run(a) {
        const bot = await now(); if (!bot) return fail(["The bot is gone."]);
        const r = await port.made.update(userId, bot, String(a.id), a.row);
        return r.ok ? { content: r.said, ok: true } : fail(r.errors);
      },
    });
    out.push({
      def: {
        name: "rows_delete",
        description: "Remove one row, by its id. Only when the owner asked for it to go.",
        parameters: { type: "object", additionalProperties: false, required: ["id"], properties: { id: { type: "string" } } },
      },
      async run(a) {
        const bot = await now(); if (!bot) return fail(["The bot is gone."]);
        const r = await port.made.remove(userId, bot, String(a.id));
        return r.ok ? { content: r.said, ok: true } : fail(r.errors);
      },
    });
  }

  out.push({
    def: {
      name: "bot_change",
      description: "Change yourself, only when your owner asks you to in this chat: keep a new field, keep a new table, add or remove a job, pause or "
        + "resume a job, add a rule, or show a new number on your screen. One change a call. Say back what changed.",
      parameters: { type: "object", additionalProperties: false, required: ["op"], properties: {
        op: { type: "string", enum: ["add_field", "remove_field", "add_table", "add_job", "set_job", "remove_job", "add_rule", "add_metric"] },
        table: { type: "string", description: "add_field, remove_field: the table's key." },
        field: { type: "object", description: `add_field: { key, label, type (${FIELD_TYPES.join("|")}), options? }.` },
        key: { type: "string", description: "remove_field: the field's key. set_job, remove_job: the job's key." },
        on: { type: "boolean", description: "set_job: true to resume, false to pause." },
        new_table: { type: "object", description: "add_table: { key, name, fields: [...], title (a field key) }." },
        job: { type: "object", description: "add_job: { key, name, task, trigger: { kind: schedule, schedule: { every: day|weekdays|week|month|hours, minute, days?, monthDay?, hours? } } | { kind: watch, source, hours } | { kind: ask } }." },
        rule: { type: "string", description: "add_rule: one short rule." },
        metric: { type: "object", description: "add_metric: { label, table, op: count|sum, field?, where?: { field, is } }." },
      } },
    },
    async run(a) {
      const bot = await now(); if (!bot) return fail(["The bot is gone."]);
      const op = String(a.op);
      const ch: BlueprintChange | null =
        op === "add_field" ? { op, table: String(a.table ?? ""), field: a.field as never }
        : op === "remove_field" ? { op, table: String(a.table ?? ""), key: String(a.key ?? "") }
        : op === "add_table" ? { op, table: a.new_table as never }
        : op === "add_job" ? { op, job: { on: true, ...(a.job as object) } as never }
        : op === "set_job" ? { op, key: String(a.key ?? ""), on: a.on === true }
        : op === "remove_job" ? { op, key: String(a.key ?? "") }
        : op === "add_rule" ? { op, rule: String(a.rule ?? "") }
        : op === "add_metric" ? { op, metric: a.metric as never }
        : null;
      if (!ch) return fail([`There is no change called ${op}.`]);
      const r = await port.made.change(userId, bot, ch, o.tz ?? 330);
      return r.ok ? { content: r.said, ok: true } : fail(r.errors);
    },
  });

  const acts = b.connections.filter((c) => c.kind === "site" && c.may === "act").map((c) => (c as { site: string }).site);
  if (acts.length) {
    out.push({
      def: {
        name: "site_act",
        description: "Get steps ready on a site you may act on, for your owner to start with one tap: open a page, press a button by what it says, type into a "
          + "field by its label, pick from a list. NOTHING happens until they tap it, and you must say so. Never paying, placing an order or confirming a "
          + "purchase: stop before that, it is always theirs.",
        parameters: { type: "object", additionalProperties: false, required: ["site", "steps", "why"], properties: {
          site: { type: "string", enum: acts },
          steps: { type: "array", maxItems: 12, items: { type: "object", additionalProperties: false, required: ["do", "target"], properties: {
            do: { type: "string", enum: ["open", "click", "type", "select"] }, target: { type: "string" }, value: { type: "string" },
          } } },
          why: { type: "string", description: "What the steps are for, in a few words." },
        } },
      },
      async run(a) {
        const bot = await now(); if (!bot) return fail(["The bot is gone."]);
        const r = port.made.siteAct(userId, bot, String(a.site), (Array.isArray(a.steps) ? a.steps : []) as SiteStep[], String(a.why ?? ""));
        if (!r.ok) return fail(r.errors);
        record.opens.push({ label: `Do it on ${r.value.site}`, url: `${SITE_ACT_SCHEME}${r.value.token}` });
        return { content: r.said, ok: true };
      },
    });
  }
  return out;
}

/** The blueprint in the bot's own instructions: its tables and fields, its jobs and what they say, where it works. */
export function blueprintWords(b: Blueprint): string {
  const lines: string[] = [];
  for (const t of b.tables) lines.push(`Table ${t.key} ("${t.name}"): ${t.fields.map((f) => `${f.key} (${f.type}${f.options?.length ? `: ${f.options.join("/")}` : ""}${f.required ? ", needed" : ""})`).join(", ")}. Rows are called by ${t.title}.`);
  for (const c of b.connections) lines.push(c.kind === "app" ? `App ${c.id}: you may ${c.may === "change" ? "read and change things (each change asks the owner first)" : "read"}.` : `Site ${c.site}: you may ${c.may === "act" ? "read it and get steps ready with site_act" : "read it"}.`);
  for (const j of b.jobs) lines.push(`Job ${j.key} ("${j.name}", ${j.on ? "on" : "paused"}): ${j.task}`);
  // How its real work is done (bots/flowRun.ts runs these stage by stage; a single run still knows the way).
  for (const f of b.flows ?? []) lines.push(`Workflow ${f.key} ("${f.name}"), for ${f.for}: ${f.stages.map((x, i) => `${i + 1}. ${x.name}: ${x.does}`).join(" ")}`);
  return lines.length ? `What you are built from (your blueprint):\n${lines.join("\n")}` : "";
}
