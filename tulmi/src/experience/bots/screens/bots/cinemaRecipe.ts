/**
 * A RECIPE (src/cinema/recipes, docs/recipes.md): something made once, made again with a few things different.
 *
 *   bots.cinema.recipe     params: r (a recipe), or from and of (keep how that was made: "picture", "film" or "edit"); none: all of them
 *
 * From the top: its picture and what stays the same; a box for each detail that changes, showing what it was; anything else that is different;
 * Make it. Under that what was made with it, the newest large, and at the end when it is made by itself, its name and the way to delete it.
 */
import type { ActionSpec, Node, ScreenResponse } from "../../../../../../shared/types/sdui.js";
import { botTopic } from "../../../../live/topics.js";
import { recipesOn } from "../../../../cinema/switches.js";
import { vocab2 } from "../../../sdui2/build.js";
import {
  type BotsCtx, page, row, col, text, box, card, emptyState, grow, meta, notice, primaryButton, button, quietButton, icon, labelled, back, picture, secondaryButton, sectionLabel, statusMark,
  when, call, seq, open, SCREENS, toTab, C,
} from "../../kit.js";
import { screen, type BotsScreen } from "../../registry.js";
import { canUpload, uploadChip, uploadPick } from "../../media.js";
import { openMedia } from "../media.js";
import { saved, toast } from "../firstRun/parts.js";
import { editThis, mediaOf, openEdit, saveIt, workingLine } from "./cinemaEdit.js";
import { openFilm, statusLine } from "./cinemaScreens.js";
import { abs, plain } from "./editView.js";
import { mailField } from "./mailCards.js";
import { isDesk, refresh, setState } from "./parts.js";
import { loadRecipes, type MadeView, RECIPES, type RecipeSeen, recipeRows } from "./reuse.js";

/** What stays the same each time, in a line. */
function keeps(r: RecipeSeen): string {
  switch (r.kind) {
    case "picture": return r.cover ? "The look stays: its style, colours, light and layout." : "The words stay the same.";
    case "film": return `The look, the music and the pace stay${r.people.length ? `, and so ${r.people.length === 1 ? "does" : "do"} ${plain(r.people.slice(0, 3).join(", ").replace(/, ([^,]+)$/, " and $1"))}` : ""}.`;
    case "song": return r.lyrics ? "The style, the length and the lyrics stay." : "The style and the length stay.";
    case "move": return "It moves the same way, for as long.";
    case "edit": return r.did ? `Does this to another one: ${plain(r.did)}` : "The same changes, on another one.";
  }
}
const SEND = { image: ["Pick a picture", "photo"], video: ["Pick a video", "video"], sound: ["Pick a recording", "file"] } as const;
const THING = { image: "a picture", video: "a video", sound: "a recording" } as const;

/** What was made last, large, with what to do with it. */
function newest(ctx: BotsCtx, r: RecipeSeen, m: MadeView, desk: boolean): { nodes: Node[]; v2: boolean } {
  if (m.on === "edit") {
    const e = m.edit, v = e.versions.find((x) => x.n === e.head);
    if (e.state === "working") return { v2: false, nodes: [workingLine(e)] };
    if (!v || (e.error && e.versions.length < 2)) return { v2: false, nodes: [notice(e.error || "It didn't work this time. Make it again.", { mark: "close" })] };
    const see = mediaOf(ctx, e, v, desk, { most: 340, onTap: openEdit(e.id) });
    return { v2: see.v2, nodes: [see.node, row([button("Edit", openEdit(e.id), { kind: "secondary", size: "md" }), quietButton("Save", saveIt(e, v), { size: "md" })], { gap: 8 })] };
  }
  if (m.on === "film") return { v2: false, nodes: [filmRow(m)] };
  if (m.state === "making") return { v2: false, nodes: [row([statusMark("working", { color: C.ink }), text("Making it…", { size: 15, weight: 500, lineHeight: 20 })], { gap: 10, alignItems: "center" }), meta("It takes about a minute. You can leave: you'll be told when it's ready.", { size: 12.5, lineHeight: 17, lines: 2 })] };
  if (m.state === "failed") return { v2: false, nodes: [notice(m.why || "It didn't work this time. Make it again.", { mark: "close" })] };
  const url = abs(m.url), side = desk ? 400 : 340;
  return { v2: false, nodes: [
    labelled(box([picture(url, side, side, { radius: 18, fit: "contain", background: C.surface, label: plain(r.name) })], {}, editThis("picture", m.id)), "Open it"),
    row([button("Edit", editThis("picture", m.id), { kind: "secondary", size: "md" }), quietButton("Save", openMedia({ url, name: r.name.slice(0, 60), mime: m.type }), { size: "md" })], { gap: 8 }),
  ] };
}

const filmRow = (m: Extract<MadeView, { on: "film" }>): Node => {
  const f = m.film;
  return card([row([
    f.poster ? picture(abs(f.poster), 64, 64, { radius: 10, fit: "cover", background: C.surface }) : box([icon("video", { size: 22, color: C.meta })], { width: 64, height: 64, borderRadius: 10, backgroundColor: C.surface, alignItems: "center", justifyContent: "center" }),
    col([text(plain(f.title) || "Your video", { size: 15, weight: 600, lineHeight: 20, lines: 1 }), meta(statusLine({ status: f.status, hold: f.hold, shots: f.shots, done: f.done }), { size: 13, lineHeight: 18, lines: 2 })], { gap: 2, flexGrow: 1, flexShrink: 1, minWidth: 0 }),
    icon("chevron", { size: 16, color: C.meta }),
  ], { gap: 12, alignItems: "center" }, openFilm(f.id))]);
};

/** The ones before it, small. */
function older(list: readonly MadeView[]): Node[] {
  const tile = (n: Node, on: ActionSpec, label: string): Node => labelled(box([n], {}, on), label);
  const none = (name: "video" | "mic"): Node => box([icon(name, { size: 22, color: C.meta })], { width: 88, height: 88, borderRadius: 10, backgroundColor: C.surface, alignItems: "center", justifyContent: "center" });
  const pic = (url: string): Node => picture(abs(url), 88, 88, { radius: 10, fit: "cover", background: C.surface });
  const tiles = list.flatMap((m): Node[] => {
    if (m.on === "picture") return m.state === "there" ? [tile(pic(m.url), editThis("picture", m.id), "Open it")] : [];
    if (m.on === "film") return [tile(m.film.poster ? pic(m.film.poster) : none("video"), openFilm(m.film.id), plain(m.film.title) || "Your video")];
    const v = m.edit.versions.find((x) => x.n === m.edit.head);
    return v ? [tile(m.edit.kind === "image" ? pic(v.url) : none(m.edit.kind === "video" ? "video" : "mic"), openEdit(m.edit.id), plain(m.edit.name))] : [];
  });
  return tiles.length ? [row(tiles, { gap: 8, flexWrap: "wrap" })] : [];
}

/** Made by itself, on a schedule: the cinema bot is asked for it by name (src/routines). Only one that needs nothing given to it. */
function byItself(ctx: BotsCtx, r: RecipeSeen, desk: boolean): Node[] {
  if (r.needs) return [];
  const save = {
    kind: "condition", if: { truthy: "rc_when" },
    then: call("POST", "/v1/routines", { task: `Make my recipe "${r.name.replace(/"/g, "")}"`, when: "$state.rc_when", tz: ctx.tzOffsetMinutes, bot: "cinema" }, {
      ok: seq(setState("rc_when", ""), setState("rc_auto", false), saved("Saved. It's in your routines.")), fail: toast("$event"),
    }),
    else: toast("Say when, like “every Monday at 9”."),
  } as ActionSpec;
  return [
    when({ falsy: "rc_auto" }, quietButton("Make it on a schedule", setState("rc_auto", true), { size: "md" })),
    when({ truthy: "rc_auto" }, card([
      text("When should it be made?", { size: 15, weight: 600, lineHeight: 20 }),
      mailField("rc_when", "Every Monday at 9", desk, { label: "when to make it", onSubmit: save }),
      row([secondaryButton("Save", save, { size: "md" }), quietButton("Not now", setState("rc_auto", false), { size: "md" }), grow(), quietButton("Routines", open(SCREENS.routines), { size: "md" })], { gap: 8, alignItems: "center", flexWrap: "wrap" }),
    ], { gap: 10 })),
  ];
}

function recipePage(ctx: BotsCtx, r: RecipeSeen): ScreenResponse {
  const desk = isDesk(ctx), R = `${RECIPES}/${r.id}`;
  const made = r.made ?? [], last = made[0];
  const working = last?.on === "picture" ? last.state === "making" : last?.on === "edit" && last.edit.state === "working";

  const values = Object.fromEntries(r.blanks.map((b) => [b.key, `$state.rc_${b.key}`]));
  const go = call("POST", `${R}/make`, { values, say: "$state.rc_say", files: "$state.rc_files" }, {
    ok: seq(...r.blanks.map((b) => setState(`rc_${b.key}`, "")), setState("rc_say", ""), { kind: "clearState", path: "rc_files" }, { kind: "clearState", path: "sent" }, refresh), fail: toast("$event"),
  });
  const make: ActionSpec = r.needs ? { kind: "condition", if: { truthy: "rc_files.0" }, then: go, else: toast(`Pick ${THING[r.needs]} first.`) } as ActionSpec : go;
  const up = canUpload(ctx), [pickWords, pick] = r.needs ? SEND[r.needs] : (["", "photo"] as const);

  const form: Node[] = [
    ...r.blanks.map((b) => col([sectionLabel(plain(b.ask)), mailField(`rc_${b.key}`, plain(b.was), desk, { label: b.ask, onSubmit: make })], { gap: 6 })),
    ...(r.kind === "edit" ? [] : [col([sectionLabel(r.blanks.length ? "Anything else different" : "What's different this time"), mailField("rc_say", r.blanks.length ? "Nothing else" : "Say it, or make another one like it", desk, { label: "what is different this time", onSubmit: make })], { gap: 6 })]),
    ...(r.needs ? (up ? [uploadChip("rc_files", { wide: true }), row([secondaryButton(pickWords, uploadPick(pick, "rc_files"), { size: "md", icon: "plus" })])] : [meta(`Send ${THING[r.needs]} to Xobe and say “${plain(r.name)}”.`, { size: 13, lineHeight: 18, lines: 3 })]) : []),
    ...(r.needs && !up ? [] : [row([primaryButton(working ? "Make another" : "Make it", make, { size: "md" })])]),
  ];
  const see = last ? newest(ctx, r, last, desk) : null;
  const rename = { kind: "condition", if: { truthy: "rc_name" }, then: call("POST", `${R}/rename`, { name: "$state.rc_name" }, { ok: seq(setState("rc_edit", false), refresh), fail: toast("$event") }), else: setState("rc_edit", false) } as ActionSpec;

  const out = page(ctx, {
    back: desk, title: r.name, nav: "cinema", ...(desk ? { maxWidth: 640 } : {}), gap: 20, live: [botTopic("cinema")],
    state: { rc_say: "", rc_files: [], rc_when: "", rc_auto: false, rc_sure: false, rc_edit: false, rc_name: r.name, ...Object.fromEntries(r.blanks.map((b) => [`rc_${b.key}`, ""])) },
    body: [
      top(desk, r.name),
      row([
        ...(r.cover ? [picture(abs(r.cover), 96, 96, { radius: 14, fit: "cover", background: C.surface, label: plain(r.name) })] : []),
        col([text(keeps(r), { size: 14, lineHeight: 20 }), ...(r.words && r.kind !== "edit" ? [meta(plain(r.words), { size: 12.5, lineHeight: 17, lines: 3 })] : [])], { gap: 4, flexShrink: 1, minWidth: 0 }),
      ], { gap: 14, alignItems: "center" }),
      col(form, { gap: 14 }),
      ...(see ? [col([sectionLabel("Made with it"), ...see.nodes, ...older(made.slice(1))], { gap: 10 })] : []),
      ...byItself(ctx, r, desk),
      when({ truthy: "rc_edit" }, row([box([mailField("rc_name", "Its name", desk, { label: "the recipe's name", onSubmit: rename })], { flexGrow: 1, flexShrink: 1 }), secondaryButton("Save", rename, { size: "md" })], { gap: 8, alignItems: "center" })),
      row([
        when({ falsy: "rc_edit" }, quietButton("Rename", setState("rc_edit", true), { size: "md" })),
        when({ falsy: "rc_sure" }, quietButton("Delete", setState("rc_sure", true), { size: "md" })),
        when({ truthy: "rc_sure" }, button("Yes, delete the recipe", call("DELETE", R, undefined, { ok: seq(saved("Deleted. What you made with it stays."), back()), fail: toast("$event") }), { kind: "secondary", size: "md" })),
      ], { gap: 0, flexWrap: "wrap", marginLeft: -12, alignItems: "center" }),
    ],
  });
  return see?.v2 ? vocab2(out) : out;
}

const top = (desk: boolean, title: string): Node => (desk ? text(plain(title), { size: 22, weight: 600, lineHeight: 28, lines: 2 }) : row([
  labelled(box([icon("back", { size: 24 })], { width: 44, height: 44, marginLeft: -10, alignItems: "center", justifyContent: "center" }, back()), "Back"),
  text(plain(title), { size: 19, weight: 600, lineHeight: 24, lines: 2, style: { flexShrink: 1 } }),
], { gap: 6, alignItems: "center" }));

/** All of them, or why there is nothing to show. */
function listPage(ctx: BotsCtx, d: { list?: RecipeSeen[]; error?: string }): ScreenResponse {
  const desk = isDesk(ctx);
  return page(ctx, {
    back: desk, title: "Your recipes", nav: "cinema", ...(desk ? { maxWidth: 640 } : {}), gap: 16, live: [botTopic("cinema")],
    body: [
      top(desk, d.error ? "Recipe" : "Your recipes"),
      ...(d.error ? [notice(d.error, { mark: "close" })] : []),
      ...(d.list?.length ? recipeRows(d.list, { all: true }) : d.error ? [] : [emptyState({
        title: "Nothing kept yet", body: "Make something with Xobe, then press Reuse under it. It stays here, ready to be made again with a few things different.", action: { label: "Open Xobe", onPress: toTab("talk") },
      } as Parameters<typeof emptyState>[0])]),
    ],
  });
}

const idIn = (v: unknown): string => (/^[A-Za-z0-9_-]{1,80}$/.test(String(v ?? "")) ? String(v) : "");

export const cinemaRecipeScreens: BotsScreen[] = [
  screen<{ one?: RecipeSeen; list?: RecipeSeen[]; error?: string }>({
    id: SCREENS.cinemaRecipe,
    load: async (ctx, deps) => {
      if (!recipesOn()) return { error: "Recipes aren't available just now." };
      const r = idIn(ctx.params.r), from = String(ctx.params.from ?? ""), of = idIn(ctx.params.of);
      const why = (err: unknown, plainly: string): { error: string } => ({ error: (err as { said?: string } | null)?.said || plainly });
      // Keeping the same thing twice is the same recipe, so drawing the screen again makes nothing new.
      if (of) return deps.api<RecipeSeen>("POST", RECIPES, { from, id: of }).then((one) => ({ one }), (err) => why(err, "That couldn't be kept. It may have been deleted."));
      if (r) return deps.api<RecipeSeen>("GET", `${RECIPES}/${r}`).then((one) => ({ one }), (err) => why(err, "That recipe isn't there any more."));
      const list = await loadRecipes(deps);
      return list ? { list } : { error: "Your recipes couldn't be read just now. Pull to try again." };
    },
    build: (ctx, d) => (d?.one ? recipePage(ctx, d.one) : listPage(ctx, d ?? {})),
  }),
];
