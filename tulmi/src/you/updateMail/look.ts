/**
 * THE UPDATE MAIL: HOW IT LOOKS (what it says is mail.ts).
 *
 * The app's own page, in a mail: white paper and ink, Geist, a heading over a card with a hairline round it, and in each row what the Activities
 * tab has there (activityParts.ts): the sign of the thing on its disc, its name, how it stands, and when at the right. Colour is only on the
 * discs, as in the app. The words wrap where the tab would cut them: there is no row to open here.
 *
 * WHAT A MAIL APP CANNOT DO (tulmi/supabase/email/_README.md): tables for layout, every style and colour on its own element, no SVG. So a sign is
 * a small white picture (icons/signs/, scripts/make-mail-signs.ts) on a disc that is the mail's own: with pictures held back, the disc still stands.
 *
 * WHITE IN THE DARK TOO. It says that it is a light mail, which Apple Mail keeps to, and paints itself again where Outlook would turn it. Gmail's
 * apps turn it dark whatever it says; the discs are painted as pictures, which they leave alone, so a white sign is never on a pale disc.
 *
 * Every word that comes from a person or a bot goes through `esc`. Pure.
 */
import { appIconUrl } from "../../experience/appIcons.js";
import type { IconName } from "../../experience/bots/glyphs.js";
import { C, PALETTE_HEX } from "../../experience/bots/palette.js";

/** A line icon on a disc of its bot's colour; a connected app's logo; the ring of a to-do still to be done; the tick of one that is. */
export type MailSign = { glyph: IconName; color: string } | { app: string } | "ring" | "done";
export interface MailRowView { sign: MailSign; title: string; line: string; when: string }
/** `live`: it is waiting for them, so its heading has the app's dot. `more`: how many rows there were no room for. */
export interface MailPart { title: string; live: boolean; rows: MailRowView[]; more: number }
export interface MailView { day: string; line: string; parts: MailPart[]; open: string; off: string }

/** In every sign's address: raise it when a picture changes, since each is kept for a year (routes/app/staticFiles.ts). */
const SIGNS_V = 1;
const signUrl = (name: string): string => `${process.env.PUBLIC_ORIGIN || "https://api.x0bot.com"}/icons/signs/${name}.png?v=${SIGNS_V}`;

const FONT = "font-family:Geist,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const TABLE = `role="presentation" cellpadding="0" cellspacing="0" border="0"`;
const SIGN = 40, PAD = 16, GAP = 12;

const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const gap = (px: number): string => `<tr><td style="height:${px}px;line-height:${px}px;font-size:1px;">&nbsp;</td></tr>`;
/** How it stands, its parts apart: a line is broken after the dot between two of them, never before it. */
const standing = (s: string): string => esc(s).replace(/ · /g, "&nbsp;· ");
/** Words in the app's face. */
const say = (size: number, line: number, weight: number, color: string): string => `${FONT};font-size:${size}px;line-height:${line}px;font-weight:${weight};color:${color}`;

function signHtml(s: MailSign): string {
  if (s === "ring") return `<div style="width:20px;height:20px;margin:8px;border:2px solid ${C.idle};border-radius:12px;font-size:1px;line-height:1px;">&nbsp;</div>`;
  if (s === "done") return `<img src="${signUrl("done")}" width="24" height="24" alt="" style="display:block;width:24px;height:24px;margin:8px;border:0;">`;
  const logo = "app" in s ? appIconUrl(s.app) : undefined;
  if (logo) return `<img src="${esc(logo)}" width="${SIGN}" height="${SIGN}" alt="" style="display:block;width:${SIGN}px;height:${SIGN}px;border:0;">`;
  const { glyph, color } = "glyph" in s ? s : { glyph: "link", color: PALETTE_HEX.stone! };
  const on = /^#[0-9a-f]{6}$/i.test(color) ? color : PALETTE_HEX.stone!;
  return `<table ${TABLE} width="${SIGN}" style="width:${SIGN}px;border-collapse:separate;"><tr><td width="${SIGN}" height="${SIGN}" align="center" valign="middle" bgcolor="${on}" style="width:${SIGN}px;height:${SIGN}px;padding:0;border-radius:${SIGN / 2}px;background-color:${on};background-image:linear-gradient(${on},${on});font-size:1px;line-height:1px;"><img src="${signUrl(glyph)}" width="20" height="20" alt="" style="display:block;width:20px;height:20px;margin:0 auto;border:0;"></td></tr></table>`;
}

/** The hairline between two rows is the lower one's upper edge, as wide as the card. */
const edge = (first: boolean): string => (first ? "" : `border-top:1px solid ${C.divider};`);

function rowHtml(r: MailRowView, first: boolean): string {
  // With nothing to say but when, that is what stands under the name.
  const [line, when] = r.line ? [r.line, r.when] : [r.when, ""];
  const how = line ? `<table ${TABLE} width="100%" style="width:100%;"><tr>
<td class="x-meta" valign="top" style="padding:2px 0 0 0;${say(14, 19, 400, C.meta)};word-break:break-word;">${standing(line)}</td>
${when ? `<td class="x-meta" valign="top" align="right" style="padding:2px 0 0 12px;${say(14, 19, 400, C.meta)};white-space:nowrap;">${esc(when)}</td>` : ""}
</tr></table>` : "";
  return `<tr>
<td width="${SIGN}" valign="top" style="width:${SIGN}px;padding:13px ${GAP}px 13px ${PAD}px;${edge(first)}">${signHtml(r.sign)}</td>
<td valign="${how ? "top" : "middle"}" style="padding:12px ${PAD}px 13px 0;${edge(first)}"><div class="x-ink" style="${say(16, 21, 600, C.ink)};word-break:break-word;">${esc(r.title)}</div>${how}</td>
</tr>`;
}

function partHtml(p: MailPart, open: string): string {
  const dot = p.live ? `<td width="17" valign="middle" style="width:17px;padding:0;"><div class="x-dot" style="width:9px;height:9px;border-radius:5px;background-color:${C.ink};font-size:1px;line-height:1px;">&nbsp;</div></td>` : "";
  const more = p.more ? `<tr><td style="padding:0;${edge(false)}">&nbsp;</td><td style="padding:13px ${PAD}px 13px 0;${edge(false)}"><a class="x-meta" href="${esc(open)}" style="${say(14, 19, 500, C.meta)};text-decoration:none;">${p.more} more in Activities</a></td></tr>` : "";
  return `${gap(28)}
<tr><td style="padding:0 0 10px 0;"><table ${TABLE}><tr>${dot}<td class="x-ink" valign="middle" style="padding:0;${say(16, 21, 600, C.ink)};">${esc(p.title)}</td></tr></table></td></tr>
<tr><td style="padding:0;"><table ${TABLE} class="x-card" width="100%" bgcolor="${C.paper}" style="width:100%;border-collapse:separate;border:1px solid ${C.line};border-radius:20px;background-color:${C.paper};">
${p.rows.map((r, i) => rowHtml(r, i === 0)).join("\n")}
${more}
</table></td></tr>`;
}

export function html(m: MailView): string {
  return `<!doctype html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office" style="margin:0;padding:0;background-color:${C.paper};">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<meta name="format-detection" content="telephone=no,date=no,address=no,email=no,url=no">
<meta name="color-scheme" content="light only">
<meta name="supported-color-schemes" content="light only">
<title>${esc(m.day)}</title>
<link href="https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600;700&display=swap" rel="stylesheet">
<!--[if gte mso 9]><xml><o:OfficeDocumentSettings><o:AllowPNG/><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml><![endif]-->
<style>
:root { color-scheme: light only; supported-color-schemes: light only; }
html, body { margin: 0 !important; padding: 0 !important; width: 100% !important; background-color: ${C.paper} !important; }
* { -ms-text-size-adjust: 100%; -webkit-text-size-adjust: 100%; }
table, td { mso-table-lspace: 0pt; mso-table-rspace: 0pt; }
a[x-apple-data-detectors] { color: inherit !important; text-decoration: none !important; }
[data-ogsb] .x-ground, [data-ogsb] .x-card { background-color: ${C.paper} !important; }
[data-ogsb] .x-button, [data-ogsb] .x-dot { background-color: ${C.ink} !important; }
[data-ogsc] .x-button a { color: ${C.paper} !important; }
[data-ogsc] .x-ink { color: ${C.ink} !important; }
[data-ogsc] .x-meta { color: ${C.meta} !important; }
@media (max-width: 480px) { .x-pad { padding: 28px 16px 40px 16px !important; } }
</style>
</head>
<body class="x-ground" bgcolor="${C.paper}" style="margin:0;padding:0;width:100%;background-color:${C.paper};">
<!-- The line beside the subject in an inbox and on a lock screen: ours, so no name of theirs is drawn there; the rest keeps the client from filling it. -->
<div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;color:${C.paper};">Your day in X0 Bot${"&#847;&zwnj;&nbsp;".repeat(60)}</div>
<table ${TABLE} class="x-ground" width="100%" bgcolor="${C.paper}" style="width:100%;background-color:${C.paper};border-collapse:collapse;">
<tr><td class="x-ground" align="center" valign="top" bgcolor="${C.paper}" style="background-color:${C.paper};padding:0;">
<!--[if mso]><table ${TABLE} width="584" align="center"><tr><td><![endif]-->
<table ${TABLE} width="100%" style="max-width:584px;width:100%;margin:0 auto;">
<tr><td class="x-pad" align="left" style="padding:40px 32px 56px 32px;">
<table ${TABLE} width="100%" style="width:100%;">
<tr><td style="padding:0;"><table ${TABLE} width="100%" style="width:100%;"><tr>
<td width="46" valign="middle" style="width:46px;padding:0;"><img src="https://api.x0bot.com/media/k/email.face" width="36" height="36" alt="" style="display:block;width:36px;height:36px;border:0;border-radius:8px;"></td>
<td class="x-ink" valign="middle" style="padding:0;${say(16, 21, 600, C.ink)};">X0&nbsp;Bot</td>
<td class="x-meta" valign="middle" align="right" style="padding:0;${say(14, 19, 400, C.meta)};white-space:nowrap;">${esc(m.day)}</td>
</tr></table></td></tr>
${gap(28)}
<tr><td class="x-ink" style="padding:0;${say(28, 34, 700, C.ink)};letter-spacing:-0.6px;">${esc(m.line)}</td></tr>
${m.parts.map((p) => partHtml(p, m.open)).join("\n")}
${gap(28)}
<tr><td style="padding:0;"><table ${TABLE} width="100%" style="width:100%;border-collapse:separate;"><tr><td class="x-button" bgcolor="${C.ink}" align="center" style="background-color:${C.ink};border-radius:24px;"><a href="${esc(m.open)}" style="display:block;padding:14px 24px;${say(15, 20, 600, C.paper)};text-decoration:none;">Open Activities</a></td></tr></table></td></tr>
${gap(28)}
<tr><td class="x-meta" align="center" style="padding:0;${say(12, 18, 400, C.meta)};">You get this because you turned on Email update in X0&nbsp;Bot.<br><a class="x-meta" href="${esc(m.off)}" style="color:${C.meta};text-decoration:underline;">Turn it off</a> &nbsp;&middot;&nbsp; <a class="x-meta" href="mailto:support@x0bot.com" style="color:${C.meta};text-decoration:underline;">support@x0bot.com</a></td></tr>
</table>
</td></tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr>
</table>
</body>
</html>`;
}
