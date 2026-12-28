/**
 * THE UPDATE MAIL: HOW IT LOOKS (what it says is mail.ts).
 *
 * The sign-in mail's room (tulmi/supabase/email/magic-link.html, whose _README.md says why email HTML is written this way): the black ground
 * painted in every place a client looks for one, the X0 face, Bricolage Grotesque for the heading and Instrument Sans for the rest, tables for
 * layout, every style and colour on its own element. The app's one live colour marks the one live part, what needs them.
 *
 * Every word that comes from a person or a bot goes through `esc`. Pure.
 */

export interface MailRowView { title: string; line: string; when: string }
/** `live`: it is waiting for them, so it wears the live colour. `more`: how many rows there were no room for. */
export interface MailPart { title: string; live: boolean; rows: MailRowView[]; more: number }
export interface MailView { day: string; line: string; parts: MailPart[]; open: string; off: string }

const GROUND = "#000000", INK = "#FFFFFF", INK2 = "#B5B3AE", MUTED = "#8F8D88", HAIR = "#2B2A28", LIVE = "#CBF1BE";
const SYSTEM = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const HEAD = `font-family:'Bricolage Grotesque',${SYSTEM}`;
const BODY = `font-family:'Instrument Sans',${SYSTEM}`;
const TABLE = `role="presentation" cellpadding="0" cellspacing="0" border="0"`;

const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const gap = (px: number): string => `<tr><td style="height:${px}px;line-height:${px}px;font-size:1px;">&nbsp;</td></tr>`;
const hair = `<tr><td colspan="2" height="1" bgcolor="${HAIR}" style="height:1px;line-height:1px;font-size:1px;background-color:${HAIR};">&nbsp;</td></tr>`;

function rowHtml(r: MailRowView): string {
  const line = r.line ? `<div class="x-ink2" style="padding-top:2px;font-size:13px;line-height:19px;font-weight:400;color:${INK2};">${esc(r.line)}</div>` : "";
  return `<tr>
<td class="x-ink" valign="top" style="padding:14px 16px 14px 0;${BODY};font-size:15px;line-height:21px;font-weight:500;color:${INK};word-break:break-word;">${esc(r.title)}${line}</td>
<td class="x-muted" valign="top" align="right" style="padding:14px 0;${BODY};font-size:13px;line-height:21px;color:${MUTED};white-space:nowrap;">${esc(r.when)}</td>
</tr>`;
}

function partHtml(p: MailPart): string {
  const more = p.more ? `${hair}<tr><td colspan="2" class="x-muted" style="padding:12px 0;${BODY};font-size:13px;line-height:19px;color:${MUTED};">and ${p.more} more</td></tr>` : "";
  return `${gap(36)}
<tr><td class="${p.live ? "x-live" : "x-muted"}" style="padding:0 0 10px 0;${BODY};font-size:11px;line-height:15px;font-weight:500;letter-spacing:1.5px;text-transform:uppercase;color:${p.live ? LIVE : MUTED};">${esc(p.title)}</td></tr>
<tr><td style="padding:0;"><table ${TABLE} width="100%" style="width:100%;">
${p.rows.map((r) => hair + rowHtml(r)).join("\n")}
${more}${hair}
</table></td></tr>`;
}

export function html(m: MailView): string {
  return `<!doctype html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office" style="margin:0;padding:0;height:100%;background-color:${GROUND};">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<meta name="format-detection" content="telephone=no,date=no,address=no,email=no,url=no">
<meta name="color-scheme" content="dark">
<meta name="supported-color-schemes" content="dark">
<title>${esc(m.day)}</title>
<link href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,800&family=Instrument+Sans:wght@400;500&display=swap" rel="stylesheet">
<!--[if gte mso 9]><xml><o:OfficeDocumentSettings><o:AllowPNG/><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml><![endif]-->
<style>
:root { color-scheme: dark; supported-color-schemes: dark; }
html, body { margin: 0 !important; padding: 0 !important; width: 100% !important; height: 100% !important; background-color: ${GROUND} !important; }
* { -ms-text-size-adjust: 100%; -webkit-text-size-adjust: 100%; }
table, td { mso-table-lspace: 0pt; mso-table-rspace: 0pt; }
a[x-apple-data-detectors] { color: inherit !important; text-decoration: none !important; }
[data-ogsb] .x-ground { background-color: ${GROUND} !important; }
[data-ogsb] .x-button { background-color: ${INK} !important; }
[data-ogsc] .x-button a { color: ${GROUND} !important; }
[data-ogsc] .x-ink { color: ${INK} !important; }
[data-ogsc] .x-ink2 { color: ${INK2} !important; }
[data-ogsc] .x-muted { color: ${MUTED} !important; }
[data-ogsc] .x-live { color: ${LIVE} !important; }
@media (max-width: 480px) { .x-pad { padding: 40px 20px 56px 20px !important; } }
</style>
</head>
<body class="x-ground" bgcolor="${GROUND}" style="margin:0;padding:0;width:100%;height:100%;background-color:${GROUND};">
<!--[if gte mso 9]><v:background xmlns:v="urn:schemas-microsoft-com:vml" fill="t"><v:fill type="tile" color="${GROUND}"/></v:background><![endif]-->
<!-- The line beside the subject in an inbox and on a lock screen: ours, so no name of theirs is drawn there; the rest keeps the client from filling it. -->
<div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;color:${GROUND};">Your day in X0 Bot${"&#847;&zwnj;&nbsp;".repeat(60)}</div>
<div class="x-ground" style="margin:0;padding:0;width:100%;min-height:100vh;background-color:${GROUND};">
<table ${TABLE} class="x-ground" width="100%" bgcolor="${GROUND}" style="width:100%;background-color:${GROUND};border-collapse:collapse;">
<tr><td class="x-ground" align="center" valign="top" height="960" bgcolor="${GROUND}" style="background-color:${GROUND};padding:0;">
<!--[if mso]><table ${TABLE} width="520" align="center"><tr><td><![endif]-->
<table ${TABLE} width="100%" style="max-width:520px;width:100%;margin:0 auto;">
<tr><td class="x-pad" align="left" style="padding:56px 32px 72px 32px;">
<table ${TABLE} width="100%" style="width:100%;">
<tr><td style="padding:0;"><img src="https://api.x0bot.com/media/k/email.face" width="48" height="48" alt="X0" style="display:block;width:48px;height:48px;border:0;border-radius:11px;background-color:${GROUND};${BODY};font-size:11px;line-height:48px;text-align:center;color:${INK};"></td></tr>
${gap(28)}
<tr><td class="x-muted" style="padding:0 0 6px 0;${BODY};font-size:13px;line-height:19px;color:${MUTED};">${esc(m.day)}</td></tr>
<tr><td class="x-ink" style="padding:0;${HEAD};font-size:26px;line-height:32px;font-weight:800;letter-spacing:-0.6px;color:${INK};">${esc(m.line)}</td></tr>
${m.parts.map(partHtml).join("\n")}
${gap(32)}
<tr><td style="padding:0;"><table ${TABLE} style="border-collapse:separate;"><tr><td class="x-button" bgcolor="${INK}" align="center" style="background-color:${INK};border-radius:999px;"><a href="${esc(m.open)}" style="display:inline-block;padding:13px 24px;${BODY};font-size:15px;line-height:20px;font-weight:500;color:${GROUND};text-decoration:none;">Open Activities</a></td></tr></table></td></tr>
${gap(48)}
<tr><td class="x-muted" style="padding:0;${BODY};font-size:12px;line-height:18px;color:${MUTED};">You get this because you turned on Email update in X0&nbsp;Bot. <a class="x-ink2" href="${esc(m.off)}" style="color:${INK2};text-decoration:underline;">Turn it off</a><br>Questions? <a class="x-ink2" href="mailto:support@x0bot.com" style="color:${INK2};text-decoration:underline;">support@x0bot.com</a></td></tr>
</table>
</td></tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr>
</table>
</div>
</body>
</html>`;
}
