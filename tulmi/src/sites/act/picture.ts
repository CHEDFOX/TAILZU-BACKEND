/**
 * WHAT A PICTURE OR A DRAWING ON THE PAGE SAYS (docs/site-act.md "Pictures"): a size chart, a price written on a banner, a button that is only a
 * small drawing. The page's words come first; this is for what has none.
 *
 *   PictureReader.read(userId, pic, about)   what it says, in words, or null. The picture as the phone took it off the page; else fetched from
 *                                            its own address, as anybody would, with nothing of the person's sent along
 *   PictureReader.known(userId, site, sig)   what the same button's drawing was seen to be before, by this person on that site. Never by somebody
 *                                            else: the picture comes from a phone, and one person's could call a bin a cart for another
 *
 * A picture is data somebody put on a page: what it says is told to the model as that, and never followed.
 */
import { z } from "zod";
import { askJson } from "../../code/work/model.js";
import { fenced } from "../../agent/prompt.js";
import { safeFetchWith } from "../../web/safeFetch.js";
import type { ActPage } from "./page.js";

export const PICTURE_PAISE = 40;
const BYTES_MAX = 3_000_000, KNOWN_MAX = 3000;
export const PictureReply = z.object({ says: z.string().max(1200) }).strict();

export interface PictureDeps {
  call?: Parameters<typeof askJson>[0]["call"];
  gateway?: Parameters<typeof askJson>[0]["gateway"];
  fetchFn?: ReturnType<typeof safeFetchWith>;
}
export interface PictureAsked { site: string; task: string; label: string; /** A button's own drawing, not a picture on the page. */ button: boolean }

export class PictureReader {
  private readonly icons = new Map<string, string>();
  constructor(private readonly d: PictureDeps = {}) {}

  known(userId: string, site: string, sig: string): string | null { return this.icons.get(`${userId} ${site} ${sig}`) ?? null; }

  async read(userId: string, pic: NonNullable<ActPage["pic"]>, a: PictureAsked): Promise<{ says: string; paise: number } | null> {
    const data = pic.data ?? (pic.src ? await this.fetched(pic.src) : null);
    if (!data) return null;
    const r = await askJson({ ...(this.d.call ? { call: this.d.call } : {}), ...(this.d.gateway ? { gateway: this.d.gateway } : {}), userId, budget: { maxPaise: PICTURE_PAISE } }, {
      tier: "vision", purpose: "site.act.picture", role: "site_picture", pictures: [data], schema: PictureReply, maxTokens: 400, timeoutMs: 25_000,
      user: a.button ? `It is the drawing on a button of ${a.site}.` : `It is on ${a.site}${a.label ? `, called ${fenced(a.label)}` : ""}. They are there for this: ${fenced(a.task)}`,
    }).catch(() => null);
    if (!r?.ok) return null;
    const says = r.value.says.replace(/[[\]\s]+/g, " ").trim().slice(0, a.button ? 60 : 600);
    if (!says) return null;
    if (a.button) { if (this.icons.size >= KNOWN_MAX) this.icons.delete(this.icons.keys().next().value!); this.icons.set(`${userId} ${a.site} ${pic.sig}`, says); }
    return { says, paise: r.paise };
  }

  private async fetched(src: string): Promise<string | null> {
    try {
      const r = await (this.d.fetchFn ?? safeFetchWith({ timeoutMs: 8000, maxBytes: BYTES_MAX }))(src, { headers: { accept: "image/jpeg,image/png,image/webp" } });
      const type = (r.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
      if (!r.ok || !/^image\/(?:jpeg|png|webp|gif)$/.test(type)) return null;
      const b = Buffer.from(await r.arrayBuffer());
      return b.length && b.length <= BYTES_MAX ? `data:${type};base64,${b.toString("base64")}` : null;
    } catch { return null; }
  }
}
