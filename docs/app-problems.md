# When the desktop app breaks

The desktop app tells the server when something in it breaks: an error nobody caught, a page that went away, or a helper process that died
(TAILZU-DESKTOP `src/main/problems.js` → `POST /v1/app/problem`, `tulmi/src/routes/app/problem.ts`).

- **What is sent.** The kind, the error's name, its words with quoted text, addresses, emails, file paths, keys and long numbers taken out, the
  place in the app's own code, and the app's version, system and chip. Never who it is, or anything typed, said or read. The privacy policy says so (section 1.4).
- **How often.** The same problem once a day, five a day at most (`desktop.problems.perDay`, 0 for none). What cannot be sent is kept and sent at
  the next start. A copy run from the source sends nothing.
- **Where it is seen.** The server's log (`docker compose logs backend | grep "app problem"`), and Sentry when `SENTRY_DSN` is set. A kind not seen before in that
  version is pushed to the owner (`OPS_ALERT_USER_ID`), three a day at most. The push carries only the app's name, version and the place in our code: the route
  is open, so nothing somebody wrote can reach the owner's phone.

The phone app reports to Sentry itself (TAILZU-FRONTEND `app/src/telemetry/sentry.ts`).
