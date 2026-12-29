/**
 * THE UPDATE MAIL'S PAGES IN A BROWSER (src/you/updateMail, docs/update-mail.md). No sign-in: the link in the mail is the key (off.ts).
 *
 *   GET  /v1/you/mail/off?t=     asks first, with one button. A mail scanner opens every link it is given, so opening it turns nothing off
 *   POST /v1/you/mail/off?t=     turns it off: that button, and the mail app's own Unsubscribe (RFC 8058, List-Unsubscribe=One-Click)
 *   GET  /s/bots.activities      the mail's button where no app took the link: a phone goes on to its store, a computer to the download page
 */
import type { FastifyInstance, FastifyReply } from "fastify";
import { SITE_ORIGIN } from "../../domains.js";
import { SITE_UI } from "../../experience/site/copy.js";
import { applyPatch } from "../../you/settings.js";
import type { YouStore } from "../../you/store.js";
import { offUser, UPDATE_OFF_PATH } from "../../you/updateMail/off.js";
import { OPEN_SCREEN } from "../../you/updateMail/send.js";
import { siteShell } from "../site/policies/shell.js";
import type { BotsAreaDeps } from "./botsArea.js";

const CSP = [
  "default-src 'none'", "style-src 'unsafe-inline' https://fonts.googleapis.com", "font-src https://fonts.gstatic.com", "form-action 'self'", "base-uri 'none'", "frame-ancestors 'none'",
].join("; ");

const WORDS = {
  ask: { title: "Turn off Email update?", body: "You won't get your day by email any more. Your notifications stay as they are.", button: true },
  off: { title: "Email update is off", body: "You won't get it any more. To have it back, open X0 Bot, then You, then What pings you.", button: false },
  wrong: { title: "This link doesn't work", body: "You can turn Email update off in X0 Bot: open You, then What pings you.", button: false },
  failed: { title: "That didn't work", body: "Email update is still on. Try again in a minute.", button: true },
} as const;

function page(reply: FastifyReply, which: keyof typeof WORDS): FastifyReply {
  const s = WORDS[which];
  const main = `<h1>${s.title}</h1>
<p class="lede">${s.body}</p>
${s.button ? `<form method="post" style="margin-top:28px"><button class="btn" type="submit">Turn it off</button></form>` : ""}`;
  return reply.code(which === "wrong" ? 400 : which === "failed" ? 503 : 200)
    .header("content-security-policy", CSP).header("referrer-policy", "no-referrer").header("x-robots-tag", "noindex").header("cache-control", "no-store")
    .type("text/html; charset=utf-8").send(siteShell({ title: s.title, main, pixel: false, noindex: true }));
}

export function registerUpdateMailRoutes(app: FastifyInstance, deps: Pick<BotsAreaDeps, "rateLimit">, o: { store: YouStore; changed: (userId: string) => void }): void {
  const RL = { config: { rateLimit: { max: Math.min(30, deps.rateLimit.rateLimit.max), timeWindow: deps.rateLimit.rateLimit.timeWindow } } };
  const userOf = (q: unknown): string | null => offUser((q as { t?: unknown } | undefined)?.t);

  void app.register(async (p) => {
    // The button's form, and a mail app's one-click post: its body says nothing the link does not.
    p.addContentTypeParser("application/x-www-form-urlencoded", { parseAs: "string", bodyLimit: 1024 }, (_req, _body, done) => done(null, {}));

    p.get(UPDATE_OFF_PATH, RL, async (req, reply) => page(reply, userOf(req.query) ? "ask" : "wrong"));

    p.post(UPDATE_OFF_PATH, RL, async (req, reply) => {
      const userId = userOf(req.query);
      if (!userId) return page(reply, "wrong");
      try {
        const next = applyPatch(await o.store.getSettings(userId), { notify: { mail: false } });
        if (next.ok) await o.store.putSettings(userId, next.settings, Date.now());
        o.changed(userId);
        return page(reply, "off");
      } catch (err) {
        app.log.error({ err: (err as Error)?.message }, "update mail: could not be turned off");
        return page(reply, "failed");
      }
    });
  });

  app.get(`/s/${OPEN_SCREEN}`, RL, async (req, reply) => {
    const ua = String(req.headers["user-agent"] ?? "");
    const to = /iPhone|iPad|iPod/i.test(ua) ? SITE_UI.stores.ios : /Android/i.test(ua) ? SITE_UI.stores.android : `${SITE_ORIGIN}/download`;
    return reply.header("cache-control", "no-store").redirect(to, 302);
  });
}
