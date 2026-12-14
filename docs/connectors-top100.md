# The 100 most-used apps: what is built, and what the team must do

_Researched and built 13 Dec 2026. Code: `tulmi/src/connectors/catalogTop.ts` (the catalog entries),
`tulmi/src/connectors/rest/` (the engine for API apps) and `tulmi/src/connectors/rest/apps/` (one spec per app)._

Every app was checked in this order, and took the first route that works for a consumer assistant:

1. **MCP**: the company's own remote MCP server.
2. **API**: its official API, with the person signing in to their own account (OAuth).
3. **Hand-off**: a link that opens the app or website with the job filled in.
4. **None**: no route the company allows.

| Route | Apps | Already in the catalog | New in this round |
|---|---|---|---|
| MCP (their own server) | 30 | 14 (Notion, Linear, GitHub, Jira/Confluence, Asana, Zapier, Todoist, Evernote, ClickUp, Trello, Airtable, Monday, Calendly) | 15 |
| API (our engine) | 31 | 6 (Google Calendar, Docs, Sheets, Forms, Tasks, Classroom: native) | 19, plus 6 left for later |
| Hand-off | 26 | 7 are hand-offs today (WhatsApp, Telegram, Maps, Uber, Amazon/Flipkart, Booking, Threads) | the rest open through the sites directory |
| None | 13 | | Keep, Snapchat, Signal, Netflix, Prime Video, Disney+, SoundCloud, Truecaller, CapCut, Shazam, Audible, Strava, Duolingo |

**Nothing is on in production until two things happen:**

- its id is listed in `CONNECTORS_ENABLED_IDS`;
- we are registered with that company (the per-app steps below).

Without our client, Connect answers "isn't set up on this server yet" (HTTP 503) and sends nobody to a broken page.

---

## 1. One-time work that unlocks many apps at once

Do these first; most of the list depends on them.

| # | Task | Unlocks | Owner hint |
|---|---|---|---|
| 1 | **Public pages:** privacy policy, terms, data-deletion page and a support email on `x0bot.com`. Every vendor's review asks for them. | everything | product + legal |
| 2 | **Company identity:** legal entity, D-U-N-S number, business address, company domain email. KYB and partner programmes ask for these. | Spotify, Meta, Microsoft Partner, Reddit, X, Slack, Zoom | ops |
| 3 | **Google Cloud: one project, one Web OAuth client.** Tick **"Use this client for an AI-powered agent"**, add the redirect `https://api.x0bot.com/v1/connectors/callback`, and verify the domain x0bot.com. Enable the MCP and product APIs: gmailmcp, gmail, drivemcp, drive, slidesmcp, slides, people, chatmcp, chat, meet, youtube. Put the client in `CONNECTOR_OAUTH_CLIENTS` for the MCP apps (`{"gmail":{"client_id":"…","client_secret":"…","issuer":"https://accounts.google.com"}, …}`), once per id. Put it in `CONNECTOR_API_CLIENTS` for google-meet and youtube-account. | Gmail, Drive, Slides, Contacts, Chat, Meet, YouTube | backend |
| 4 | **Google OAuth verification.** Submit brand verification, then sensitive-scope verification (Contacts, Meet, YouTube, Slides). **Restricted scopes** (gmail.readonly, gmail.compose, drive.readonly, chat.messages.readonly) also need a **CASA Tier 2 security assessment** through an authorised lab. Do one assessment covering Gmail, Drive and Chat; it is renewed **every year**. Budget weeks and a fee. Until then, only the 100 test users on the consent screen can connect, and in Testing mode their refresh tokens die after 7 days. | Gmail, Drive, Chat | security |
| 5 | **Microsoft: one Entra app registration.** Make it multitenant + personal accounts and register it **in a work tenant**: apps made with a personal Microsoft account cannot be verified. Add the redirect above and the delegated Graph permissions: Mail.ReadWrite, Mail.Send, Calendars.ReadWrite, Files.ReadWrite, Tasks.ReadWrite, Notes.ReadWrite, Chat.ReadWrite, User.Read and offline_access. Then complete **publisher verification**. It is free but needs a Microsoft AI Cloud Partner Program (Partner One) ID; without it, work and school users see "unverified" and many tenants block consent. Put the client in `CONNECTOR_API_CLIENTS` under each of outlook-mail, outlook-calendar, onedrive, microsoft-to-do, onenote and microsoft-teams. | 6 Microsoft apps | backend |
| 6 | **Allowlist the callback** `https://api.x0bot.com/v1/connectors/callback` in every vendor console below. It is the only redirect the server uses (`CONNECTOR_REDIRECT_URL`). | everything | backend |
| 7 | **Two secrets, in the production `.env`:** `CONNECTOR_OAUTH_CLIENTS` for MCP apps (needs an `issuer`) and `CONNECTOR_API_CLIENTS` for API apps (`{"spotify":{"client_id":"…","client_secret":"…"}}`). Keys are catalog ids. A bad entry is skipped with a warning that names the id, never the secret. | everything | ops |
| 8 | **Review videos.** Record them with `tulmi/scripts/connect-demos` (its README): the real desktop app, the vendor's own sign-in page with our client ID in the address bar, then every permission used on camera, with captions. Google, TikTok and Pinterest require one; the rest go faster with one. Privacy policy section 11 and section 13 cover these apps (December 13, 2026): check they are live before submitting. | Google, TikTok, Pinterest, every review | product |
| 9 | **Test each app once, live, with a real account,** before adding its id to `CONNECTORS_ENABLED_IDS`. Then flip its `verified` to `true` in the catalog. Every new entry is `verified: false` until it has been tried. | everything | QA |

---

## 2. Per app: the 15 new MCP apps

The person signs in to the company's own MCP server; we only hold the token. Code: the catalog entry in `catalogTop.ts`.

| App (id) | Server | What the team must do | Gate / cost |
|---|---|---|---|
| Gmail (`gmail`) | gmailmcp.googleapis.com/mcp/v1self | Steps 3–4 above. Scopes: gmail.readonly and gmail.compose. | **CASA** (restricted). We use `/mcp/v1self`, which has no send, reply or forward: `/mcp/v1` asks the person through MCP *elicitation*, and our client does not support that yet. Sending email stays with the email hand-off. |
| Google Drive (`google-drive`) | drivemcp.googleapis.com/mcp/v1 | Steps 3–4. | drive.readonly is **restricted (CASA)**. |
| Google Slides (`google-slides`) | slidesmcp.googleapis.com/mcp/v1 | Steps 3–4. We ask presentations + drive.file, not drive.readonly. | Sensitive only. Check live that the server takes a token without drive.readonly. |
| Google Contacts (`google-contacts`) | people.googleapis.com/mcp/v1 | Steps 3–4. | Sensitive only. |
| Google Chat (`google-chat`) | chatmcp.googleapis.com/mcp/v1 | Steps 3–4, plus a **Chat app** configured in the project (needs a Workspace account) for send_message. | chat.messages.readonly is **restricted (CASA)**. Personal Gmail users may not be supported. |
| Slack (`slack`) | mcp.slack.com/mcp | Create a Slack app with user-token scopes (search:read.*, channels/groups/im/mpim:history, users:read, chat:write). Add the client to `CONNECTOR_OAUTH_CLIENTS` with issuer `https://mcp.slack.com`. | **Slack Marketplace review is required**: "only Marketplace apps and internal apps can use the Slack MCP server." Workspace admins may have to approve us. |
| Zoom (`zoom`) | mcp.zoom.us/mcp/zoom/streamable | Create a General (user-managed OAuth) app on Zoom Marketplace with the MCP scopes. Issuer `https://zoom.us`. | **Zoom app review** to publish. Docs say users need a paid plan with AI Companion. |
| Dropbox (`dropbox`) | mcp.dropbox.com/mcp | Create a Dropbox app (scoped, full Dropbox) and apply for **Production status**. Issuer `https://www.dropbox.com`. Alternatively, ask Dropbox to add us to the DCR trusted list. | Development mode has a user cap. |
| Canva (`canva`) | api.canva.com/connect/v1/mcp | Create a public app in the Developer Portal, turn on the MCP toggle, generate a secret. Issuer `https://www.canva.com`. | **Canva app review.** |
| HubSpot (`hubspot`) | mcp.hubspot.com (no /mcp) | Create an "MCP connector" in our HubSpot developer account, PKCE on. Issuer `https://mcp.hubspot.com`. | Ask HubSpot whether one connector serves other companies' portals or needs a Marketplace listing. |
| Miro (`miro`) | mcp.miro.com | **Nothing to register** (dynamic registration). | Enterprise admins must switch MCP on. |
| DocuSign (`docusign`) | mcp.docusign.com/mcp | Create an integration key with a secret and prototype on mcp-d.docusign.com. Then pass **Go-Live review** and submit the **MCP allowlist form**. Issuer `https://mcp.docusign.com`. | Account admins may need to enable MCP. |
| X (`x-twitter`) | api.x.com/mcp | Create a project and app in the X Developer Console with OAuth 2.0 and our callback. Move it to **Pay-per-use** and **Production**, buy credits, set a spend limit. Issuer `https://api.x.com`. | **Paid per call**: no free tier. A post read costs $0.005, a post written $0.015, capped at 3M reads a month. |
| Expedia (`expedia`) | www.expedia.com/mcp | **Partner conversation**: Expedia issues the clients (no DCR, no CIMD) and must allowlist our backend. Scopes trips.all, search.all. | Blocked until Expedia agrees. The Booking/sites hand-off covers it meanwhile. |
| Shop (`shop`) | mcp.shop.com | Create a Shop app in the Shopify Dev Dashboard, enabled for scope `personal_agent`. **Engineering:** the server speaks only MCP protocol 2026-07-28, and our SDK speaks up to 2025-11-25, so upgrade `@modelcontextprotocol/sdk` when it supports it. | Blocked on the SDK upgrade. |

**Higgsfield (`higgsfield`, added 2026-12-14): nothing to register.** Its server (mcp.higgsfield.ai/mcp) signs in at
higgsfield.ai/_clerk, which takes our client document and dynamic registration; both were tried live and reach Higgsfield's
own sign-in page, and a return address it was not registered with is refused. Every image, video or render spends the
person's Higgsfield credits, so each of those tools asks every time (catalog `spendsCredits`, risk.ts `riskIn`). Still to do,
with a real Higgsfield account: one whole sign-in, a look at its tool list, and a cheap generation. Then add `higgsfield` to
`CONNECTORS_ENABLED_IDS`.

**Already in the catalog (no new work beyond what DEPLOY.md lists):**

- Notion, Linear, GitHub, Atlassian (Jira + Confluence), Asana, Zapier, Todoist, Evernote, ClickUp, Trello, Airtable, Monday, Calendly.
- From the research:
  - Ask Atlassian to add api.x0bot.com to the Rovo MCP domain allowlist (this covers Jira, Confluence and Trello).
  - Submit Monday's MCP integration form.
  - Calendly's live scopes now include mcp:contacts:* and mcp:notetaker:read.

---

## 3. Per app: the 19 new API apps

These run on our engine (`rest/`): our client at the company, the person's own sign-in, token refresh, and every call through the egress guard.

| App (id) | Console | What the team must do | Gate / cost |
|---|---|---|---|
| Outlook mail (`outlook-mail`) | Entra | Step 5. | Publisher verification. |
| Outlook Calendar (`outlook-calendar`) | Entra | Step 5. | Same. |
| OneDrive + Excel (`onedrive`) | Entra | Step 5. | Same. |
| Microsoft To Do (`microsoft-to-do`) | Entra | Step 5. | Same. |
| OneNote (`onenote`) | Entra | Step 5. | Same. |
| Microsoft Teams (`microsoft-teams`) | Entra | Step 5. | **Work/school accounts only** (Graph says "not supported" for personal accounts). Many tenants need admin consent; consider Microsoft 365 App Certification. |
| Google Meet (`google-meet`) | Google Cloud | Steps 3–4: enable meet.googleapis.com and add both meetings.* scopes to verification. | Sensitive only. Transcripts exist mostly on paid Workspace plans and are deleted after 30 days. |
| YouTube, your account (`youtube-account`) | Google Cloud | Steps 3–4: enable YouTube Data API v3. Before scale, file the **YouTube API Services Audit and Quota Extension** form. | 10,000 quota units a day **for the whole project**, shared by every user. |
| LinkedIn (`linkedin`) | linkedin.com/developers | Create an app linked to a LinkedIn Company Page we administer. Add the products "Sign In with LinkedIn using OpenID Connect" and "Share on LinkedIn", and our redirect. | Tokens last 60 days and refresh tokens are partner-only, so **people reconnect every 60 days**. The `LinkedIn-Version` header (202611) must be bumped within a year. |
| TikTok (`tiktok`) | developers.tiktok.com | Register an app with Login Kit (web) + Display API, scopes user.info.basic/profile/stats and video.list, and submit for **app review**. | Unaudited apps are limited. |
| Reddit (`reddit`) | Reddit Help form | **Request API access** under the Responsible Builder Policy, then negotiate a **commercial Data API agreement**. Only after approval: create a web app at reddit.com/prefs/apps. | Approval for an AI assistant is uncertain. Do not switch it on until signed. |
| Pinterest (`pinterest`) | developers.pinterest.com | Create an app, get **Trial** access, then apply for **Standard** with a demo video. | Review. |
| Twitch (`twitch`) | dev.twitch.tv/console | Register a confidential app. | Twitch requires an **hourly token validation** job for apps it calls "connected"; add it before launch. |
| Discord (`discord`) | discord.com/developers | Create an application. | The user-token API **cannot read or send messages** (that needs a bot in each server), so the app is limited to your servers and profile. |
| Spotify (`spotify`) | developer.spotify.com | Create an app (the owner needs Premium) and apply for the **Business tier** with company details for **KYB**. Accept the new terms, which bind from 2027-01-07. | **5 users maximum** until Business is approved. |
| Box (`box`) | Box developer console | Create a "User" OAuth 2.0 app with root_readwrite. Optionally publish it in Box Integrations. | Enterprises that block unpublished apps need their admin to enable it by client id. |
| Figma (`figma`) | figma.com/developers | Create an OAuth app and publish it (**Figma review**). Also join the **Figma MCP Catalog waitlist**, then move to mcp.figma.com once allowlisted. | Review. |
| Salesforce (`salesforce`) | a long-lived Salesforce org | Create an **External Client App** (api, refresh_token, PKCE, secret required). Package it as a **2GP managed package** or list it on AppExchange (**security review**). | Each customer's admin may have to install or approve it. Sandboxes (test.salesforce.com) are not wired yet. |
| Mercado Libre (`mercado-libre`) | developers.mercadolibre.com.ar | Create an app with read + offline_access, PKCE on. Follow the "validations and security requirements" page. | Sign-in starts at the Argentina page, and people in other countries are sent on to their own. Tokens die after 4 months idle. |

**API apps left for later**, each needing engineering beyond a spec:

- **Google Photos:** the Picker API is a session the person opens and picks in.
- **Threads:** the short token must be swapped for a long-lived one, refreshed by a job every 60 days, and **Meta Business Verification + App Review** are required.
- **Apple Music:** not OAuth. It needs a MusicKit page we host, an Apple Developer key and a signed developer token.
- **Adobe Acrobat:** only Acrobat Sign has a per-person API, and it needs **Adobe partner certification**. Ask Adobe in writing whether we may use acrobat-mcp.adobe.io.
- **Instacart:** its MCP server takes **our** API key and builds a shopping list or recipe page. The person's own cart needs a partner deal.
- **YouTube Music:** has no API; its playlists are covered by `youtube-account`.

---

## 4. Hand-offs (26) and apps with no route (13)

**Hand-offs** open the app or site with the job filled in; nothing of the person's is read.

- WhatsApp, Telegram, Google Maps, Uber, Amazon, Flipkart and Booking.com are already hand-offs.
- The rest open today through the sites directory:
  - Instagram, Facebook, Messenger, LINE
  - Shopee, AliExpress, Temu, Shein, eBay, Etsy, Walmart
  - Lyft, Grab, Airbnb, Expedia (until the partner deal), Uber Eats, DoorDash
  - PayPal, Venmo, Revolut
- Making each a first-class hand-off (its own link and words) is a small code task per app. The research has the link formats.
- Most shopping search links are **not documented** by the company, so treat them as best effort.

**Partner or business deals worth starting now**, the only way these become real connectors:

| Company | What to ask for |
|---|---|
| Walmart | The **Agent Gateway** (official MCP, invite-only beta since 21 Oct 2026): apply at walmart.com/agents. |
| Uber, Uber Eats | Their MCP servers are built for Claude only; the Riders API needs Uber Business Development. |
| DoorDash | Corporate Ordering MCP waitlist. |
| Booking.com | Demand API affiliate partnership. |
| eBay | eBay Partner Network, for the Buy APIs. |
| Instacart | The partner shopping MCP, for the person's own cart. |
| Spotify | Ask partnerships whether the MCP gateway is open to third parties. |
| Discord | `mcp.discord.com` exists but is undocumented and looks partner-only. |
| Audible | `mcp.audible.com` is documented only for Claude. |

**No route**:

| App | Why not |
|---|---|
| Google Keep | Enterprise-admin API only. |
| Snapchat, Signal | No chat API. |
| Netflix, Prime Video, Disney+ | No public API or link format. |
| SoundCloud | Needs Artist Pro, and its terms forbid AI use. |
| Truecaller | Login SDK only. |
| CapCut, Shazam, Duolingo | Nothing public. |
| Audible | Its MCP server is for Claude only. |
| Strava | Its API Policy since 1 June 2026 **bans use in any AI application**. |

---

## 5. Engineering follow-ups (not vendor work)

1. **MCP elicitation** in our client (`client.ts` declares no capabilities). It would give Gmail send/reply/forward through `/mcp/v1`, and other servers increasingly ask for it.
2. **SDK upgrade** to MCP protocol 2026-07-28, for Shop.
3. **Hourly token validation for Twitch**, and a **reconnect reminder** for LinkedIn (60 days) and Mercado Libre (4 months idle).
4. **Icons:** 20 of the new apps have their logo. The open icon set has none for Slack, Canva, DocuSign, LinkedIn, Salesforce, Microsoft's apps, Google Contacts or Mercado Libre, so they keep the letter badge until we get their brand marks.
5. **Elsewhere in the app:**
   - Words for each new app's confirm card: the engine's generic preview is used until an app gets its own `preview`.
   - Hinglish phrasings in the routing cases for the new apps.

## How the pieces fit

- **MCP apps:** `catalogTop.ts` entry → `oauth.ts`. It handles the pre-registered client and the catalog `scopes`, which are asked instead of every scope the server lists (Gmail's list includes the whole mailbox). It also adds the catalog `authParams` (Google's `access_type=offline`). Then `client.ts` speaks MCP.
- **API apps:** `catalogTop.ts` entry (kind native, provider api) → `rest/oauth.ts` (sign-in, refresh, revoke) → `rest/engine.ts`. The engine:
  - checks the arguments against the spec;
  - keeps a path argument to one URL segment;
  - fills in values read once at sign-in, such as a LinkedIn member id or a Salesforce instance;
  - cuts every answer down to the keys the spec keeps.
- **Risk:** each API tool declares its own risk (read / write / send / destructive). The gate asks before every send, delete or payment, whatever the app.
- **Disconnect:** API apps revoke at the company where it has a revoke endpoint. Google API apps never do, because Google keeps one grant for all our Google apps, and revoking it would disconnect Calendar and Docs too.
