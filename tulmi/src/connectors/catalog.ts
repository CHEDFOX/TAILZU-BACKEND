/**
 * THE CONNECTOR CATALOG: the apps Tailzu's assistant can act in, each one a
 * remote MCP server.
 *
 * Every entry is DISABLED until it is named in CONNECTORS_ENABLED_IDS.
 * Endpoints, transports and sign-in were read from each vendor's official docs
 * on 2026-10-22 (`docs` names the page, `notes` what it says). `verified: true`
 * means those docs confirm all three: the URL, the transport (this client
 * speaks Streamable HTTP only) and a sign-in route this code can drive (OAuth
 * with dynamic client registration, or a pasted token URL). It does NOT mean
 * tried against the live service: do that once, end to end, before an entry is
 * switched on for anybody. `verified: false` entries need something more (see
 * `notes`), for example a pre-registered client id (`preRegistered`), which has
 * to be made in the vendor's console and put in CONNECTOR_OAUTH_CLIENTS first.
 * Vendors move these; read the page again when one stops working.
 *
 * Only the docs count. A sign-in seen only in the vendor's live OAuth metadata
 * (its /.well-known documents) is `verified: false`, with notes that say to try
 * it once live; so is a transport the docs show only as a client setting
 * (`--transport http`, `"type": "http"`) and never name. Some vendors also take
 * client ID metadata documents (CIMD), which oauth.ts uses where the auth server
 * takes one and lets a client with no secret in (CONNECTOR_CLIENT_METADATA_URL);
 * elsewhere dynamic client registration is the way in.
 *
 * `aliases` are the words people actually say for an app ("calendar", "jira",
 * "tickets"), not product names alone: the app search on the screens matches
 * them (registry.ts). The router does not pick a catalog app by them: which
 * app does a job (JOB_APPS, with the order among apps that share one) and the
 * names that pick an app outright (PRODUCTS) are in intent.ts, and a new
 * entry goes there too (tests/connector-routing.test.ts fails until it does).
 * `oneLine` and `aliases` still route an app the job tables do not know.
 *
 * kind:
 *   "mcp"     (default) a remote MCP server the client in client.ts talks to.
 *   "native"  our own code against the vendor's documented REST API
 *             (src/connectors/google/), behind the same interface the engine
 *             uses: tools with names, descriptions, schemas and annotations,
 *             and call(tool, args). Router, risk gate, approvals, audit, cards
 *             and screens cannot tell the two apart. For these `verified: true`
 *             means the code was written against the vendor's documented API.
 *
 * auth:
 *   "oauth"  the vendor's OAuth. For an MCP app, signed in on the vendor's page
 *            (oauth.ts) as, in order: a client registered with the vendor in
 *            advance (CONNECTOR_OAUTH_CLIENTS), Tailzu's published client
 *            document (CIMD), or dynamic client registration. For a native
 *            Google app: authorization code + PKCE with our own registered
 *            client (google/oauth.ts). The screens treat both alike.
 *   "url"    a per-user secret URL the person pastes (Zapier MCP). It is the
 *            credential, so it is stored encrypted like a token, and it must
 *            be on the host of `url` below, over https.
 *   "none"   needs no permission at all (the email hand-off): there is nothing
 *            to connect, so it is `hidden` from the list of apps.
 *
 * An app a person added by link (connector_custom, customDef below) is a
 * ConnectorDef too, with `custom` set. Nobody vetted it, so everything that
 * would trust a catalog app treats it as a stranger: strict sign-in checks
 * (oauth.ts), a cleaned and pinned tool list (hygiene.ts), a per-tool policy
 * instead of a level (risk.ts), and the planner sees it only when the person
 * names it (router.ts). Its `auth` is "oauth" even when its server needs no
 * sign-in (`custom.authless`): "none" means "nothing to ask permission for"
 * here, and every app a person added asks.
 */
export interface ConnectorDef {
  id: string;
  name: string;
  category: string;
  /** What it does, in a sentence. Used for routing, never shown as marketing. */
  oneLine: string;
  /** Words people say when they mean this app. */
  aliases: string[];
  /** The vendor's remote MCP endpoint (for "url" auth: the host the pasted URL must be on; for a native app: the REST API it calls). */
  url: string;
  auth: "oauth" | "url" | "none";
  /** "mcp" unless said otherwise. "device": run by the person's own computer, never here, and offered only to a request that carries `capability` (device.ts). */
  kind?: "mcp" | "native" | "device";
  /** Device apps only: the capability a request must carry for the planner to be offered this app. */
  capability?: string;
  /** Native only: whose OAuth it is. */
  provider?: "google";
  /** Native OAuth only: the scopes asked, only when the person taps Connect on this app. All must be granted. */
  scopes?: string[];
  /** Not listed as an app to connect (the screens never see it); its tools are simply there. */
  hidden?: boolean;
  /**
   * The vendor registers no client on its own (no dynamic registration, no
   * client document): signing in needs a client made in its console, in
   * CONNECTOR_OAUTH_CLIENTS under this id. Without one, Connect answers
   * "not set up yet" (503) instead of sending anyone to a page that fails.
   */
  preRegistered?: true;
  /** The vendor's official docs confirm the URL, the transport and a sign-in route this code can drive. */
  verified: boolean;
  /** What the docs say about transport and sign-in, and what is still missing. For us, never shown. */
  notes?: string;
  /** The official docs page the facts above were read from. */
  docs?: string;
  /**
   * "url" auth only: where the person gets the link they paste, in words, and the page that makes it. Without this the box
   * says only "Paste the link from the app", which nobody can act on — the link is made on the vendor's own site, in a place
   * the app cannot send them to automatically (that is the whole reason this auth exists). The screens show both under the
   * box (experience/bots/screens/you.ts appConnectBody).
   */
  linkHelp?: { how: string; at: string };
  /** Set only on an app a person added by link: whose it is and how it signs in. */
  custom?: CustomApp;
}

/** What an app added by link carries beyond a catalog entry. */
export interface CustomApp {
  ownerId: string;
  /** The server answered without asking anyone to sign in. */
  authless?: boolean;
  /** Where its server is, for the words on the screens ("mcp.example.com"). */
  host: string;
  /** The person's own OAuth client: its id, its secret (encrypted) and, once a sign-in found it, its auth server. */
  client?: { id: string; secretEnc?: string; issuer?: string };
  /** Where its last sign-in sent the person ("auth.example.com"), for "You'll sign in at ..." */
  signInHost?: string;
}

export const CATALOG: readonly ConnectorDef[] = [
  {
    id: "github", name: "GitHub", category: "Code",
    oneLine: "Read repositories, issues and pull requests, and comment or open them on GitHub.",
    aliases: ["github", "repo", "repository", "pull request", "pr", "commit", "commits", "branch"],
    url: "https://api.githubcopilot.com/mcp/", auth: "oauth", preRegistered: true, verified: false,
    docs: "https://github.com/github/github-mcp-server/blob/main/README.md",
    notes: "The docs show type http but never name Streamable HTTP. OAuth is the default sign-in, but each MCP host application must configure its own GitHub App or OAuth App (a pre-registered client id, in CONNECTOR_OAUTH_CLIENTS with issuer https://github.com/login/oauth, the auth server its resource metadata names); dynamic client registration is not documented (also docs.github.com/en/copilot/how-tos/provide-context/use-mcp/set-up-the-github-mcp-server). A personal access token sent as a bearer is the documented alternative.",
  },
  {
    id: "sentry", name: "Sentry", category: "Code",
    oneLine: "See the errors and crashes in your apps, what caused them and who they hit, and resolve or assign them in Sentry.",
    aliases: ["sentry", "errors", "error", "crash", "crashes", "exception", "exceptions", "stack trace", "production errors", "bugs in production"],
    url: "https://mcp.sentry.dev/mcp", auth: "oauth", verified: false,
    docs: "https://docs.sentry.io/product/sentry-mcp/",
    notes: "Live metadata, read 2026-12-20: the 401 names resource_metadata https://mcp.sentry.dev/.well-known/oauth-protected-resource/mcp; its authorization server https://mcp.sentry.dev offers dynamic client registration (/oauth/register, token auth none), client ID metadata documents and PKCE S256; scopes org:read, project:write, team:write, event:write, alerts:write and more. Try once live. It can be held to one organisation and project as /mcp/{org}/{project}.",
  },
  {
    id: "vercel", name: "Vercel", category: "Code",
    oneLine: "See your Vercel projects and deployments, their build logs and analytics, and search Vercel's docs.",
    aliases: ["vercel", "deploy", "deploys", "deployment", "deployments", "build logs", "preview", "hosting"],
    url: "https://mcp.vercel.com", auth: "oauth", verified: false,
    docs: "https://vercel.com/docs/mcp/vercel-mcp",
    notes: "Live metadata, read 2026-12-20: the 401 names resource_metadata https://mcp.vercel.com/.well-known/oauth-protected-resource (resource https://mcp.vercel.com/, scope openid); its authorization server https://vercel.com offers dynamic client registration (https://api.vercel.com/login/oauth/register, token auth none among others), client ID metadata documents and PKCE S256. Try once live. Sources call it beta.",
  },
  {
    id: "supabase", name: "Supabase", category: "Code",
    oneLine: "Look at your Supabase projects: tables, data, logs and functions, and run queries against your database.",
    aliases: ["supabase", "database", "db", "postgres", "sql", "tables", "query", "edge functions"],
    url: "https://mcp.supabase.com/mcp", auth: "oauth", verified: false,
    docs: "https://supabase.com/docs/guides/getting-started/mcp",
    notes: "Live metadata, read 2026-12-20: the 401 names resource_metadata https://mcp.supabase.com/.well-known/oauth-protected-resource/mcp (\"Supabase MCP (Beta)\"); its authorization server https://api.supabase.com offers dynamic client registration (/platform/oauth/apps/register; it issues a client secret: client_secret_basic or _post) and PKCE S256; scopes organizations:read, projects:read/write, database:read/write and more. Try once live. Its docs advise ?read_only=true&project_ref=<id> to hold it to reading one project: a database write is destructive.",
  },
  {
    id: "cloudflare", name: "Cloudflare", category: "Code",
    oneLine: "Manage your Cloudflare account: Workers, DNS, domains, storage and settings, through Cloudflare's API.",
    aliases: ["cloudflare", "workers", "dns", "domain", "domains", "cdn", "r2", "pages"],
    url: "https://mcp.cloudflare.com/mcp", auth: "oauth", verified: false,
    docs: "https://developers.cloudflare.com/agents/model-context-protocol/mcp-servers-for-cloudflare/",
    notes: "Live metadata, read 2026-12-20: the 401 names resource_metadata https://mcp.cloudflare.com/.well-known/oauth-protected-resource/mcp (\"Cloudflare API MCP Server\", scopes user:read account:read); its authorization server https://mcp.cloudflare.com offers dynamic client registration (/register, token auth none), client ID metadata documents and PKCE S256. Try once live. Cloudflare also runs narrower servers on their own subdomains (docs.mcp.cloudflare.com and others); this is the whole-API one.",
  },
  {
    id: "stripe", name: "Stripe", category: "Payments",
    oneLine: "See your Stripe payments, customers, subscriptions and payouts, and make invoices, payment links and refunds.",
    aliases: ["stripe", "payments", "customers", "subscriptions", "invoices", "invoice", "refund", "refunds", "payouts", "revenue", "mrr", "payment link"],
    url: "https://mcp.stripe.com", auth: "oauth", verified: false,
    docs: "https://docs.stripe.com/mcp",
    notes: "Live metadata, read 2026-12-20: the 401 names resource_metadata https://mcp.stripe.com/.well-known/oauth-protected-resource (scope mcp); its authorization server https://access.stripe.com/mcp (metadata at /.well-known/oauth-authorization-server/mcp) offers dynamic client registration (/mcp/oauth2/register, token auth none) and PKCE S256. Try once live. Money moves here: a refund or a charge is destructive and asks every time; try it in test mode first.",
  },
  {
    id: "huggingface", name: "Hugging Face", category: "Code",
    oneLine: "Search Hugging Face's models, datasets, papers and docs, and run AI apps (Spaces) on it.",
    aliases: ["hugging face", "huggingface", "hf", "models", "datasets", "spaces", "papers"],
    url: "https://huggingface.co/mcp", auth: "oauth", verified: false,
    docs: "https://huggingface.co/docs/hub/en/hf-mcp-server",
    notes: "Live metadata, read 2026-12-20: initialize answers without any sign-in (server co.huggingface/mcp); signed in, it acts as the person. Its resource metadata (https://huggingface.co/.well-known/oauth-protected-resource/mcp) names https://huggingface.co, which offers dynamic client registration (/oauth/register; it issues a client secret), client ID metadata documents and PKCE S256; scopes read-mcp, read-repos, contribute-repos, write-repos, jobs. Try once live.",
  },
  {
    id: "linear", name: "Linear", category: "Projects",
    oneLine: "See, create and update issues and projects in Linear, and comment on them.",
    aliases: ["linear", "issue", "issues", "ticket", "tickets", "bug", "bugs", "cycle", "sprint", "backlog", "roadmap"],
    url: "https://mcp.linear.app/mcp", auth: "oauth", verified: false,
    docs: "https://linear.app/docs/mcp",
    notes: "Live metadata, read 2026-12-20: the 401 names resource_metadata https://mcp.linear.app/.well-known/oauth-protected-resource/mcp (scopes read write); its authorization server https://mcp.linear.app offers dynamic client registration (/register, token auth none), client ID metadata documents and PKCE S256. Try once live. Taken out on 15 Dec 2026 and back on 20 Dec.",
  },
  {
    id: "higgsfield", name: "Higgsfield", category: "Creative",
    oneLine: "Make pictures and videos in Higgsfield, from what you describe or a picture you give it.",
    aliases: ["higgsfield", "higgs field", "higgs"],
    url: "https://mcp.higgsfield.ai/mcp", auth: "oauth", verified: false,
    docs: "https://higgsfield.ai/creator-hub/help-center/integrations/how-do-i-connect-higgsfield-to-claude",
    notes: "The help centre gives https://mcp.higgsfield.ai/mcp, added as a custom connector and signed in with the person's Higgsfield account (a paid plan is needed); it does not name the transport or how a client registers. Live metadata, read 2026-12-15: the 401 names resource_metadata https://mcp.higgsfield.ai/.well-known/oauth-protected-resource/mcp, whose authorization server is https://higgsfield.ai/_clerk (Clerk), offering dynamic client registration (/_clerk/oauth/register, token auth none) and client ID metadata documents, PKCE S256, scopes openid email offline_access. Try once live. Generating costs the person's Higgsfield credits.",
  },
  {
    id: "canva", name: "Canva", category: "Design",
    oneLine: "Make, find and edit Canva designs from what you describe: posters, posts, slides, videos, and resize and export them.",
    aliases: ["canva", "design", "designs", "poster", "flyer", "logo", "banner", "thumbnail", "instagram post", "presentation", "invitation", "brand kit"],
    url: "https://mcp.canva.com/mcp", auth: "oauth", verified: false,
    docs: "https://www.canva.dev/docs/connect/canva-mcp-server-setup/",
    notes: "Live metadata, read 2026-12-20: the 401 names resource_metadata https://mcp.canva.com/.well-known/oauth-protected-resource/mcp; its authorization server https://mcp.canva.com offers dynamic client registration (/register, token auth none), client ID metadata documents and PKCE S256; scopes design, folder, asset, comment, brand template and brand kit. Try once live. Resizing and brand kits need Canva Pro; every tool has its own rate limit.",
  },
  {
    id: "adobe-creativity", name: "Adobe", category: "Design",
    oneLine: "Edit photos, make images with Firefly, and design in Adobe Express, with Photoshop, Lightroom and Adobe's other apps.",
    aliases: ["adobe", "photoshop", "lightroom", "firefly", "adobe express", "illustrator", "acrobat", "remove background", "photo edit"],
    url: "https://adobe-creativity.adobe.io/mcp", auth: "oauth", verified: false,
    docs: "https://helpx.adobe.com/creative-cloud/apps/integration-with-other-apps/adobe-connectors/adobe-for-claude.html",
    notes: "Live metadata, read 2026-12-20: the 401 names resource_metadata https://adobe-creativity.adobe.io/.well-known/oauth-protected-resource/mcp (protocol 2025-06-18); its authorization server https://ims-na1.adobelogin.com (Adobe IMS) offers dynamic client registration (/ims/register; it issues a client secret) and PKCE S256; scopes openid AdobeID offline_access llm.assets.manage llm.assets.upload. Try once live. Adobe publishes it as a connector for chat assistants (\"Adobe for creativity\"); some tools need a paid Adobe plan, and Express is not offered to enterprise accounts.",
  },
  {
    id: "figma", name: "Figma", category: "Design",
    oneLine: "Read Figma designs, frames and components, and turn a design into code.",
    aliases: ["figma", "design file", "frames", "components", "prototype", "mockup", "design to code"],
    url: "https://mcp.figma.com/mcp", auth: "oauth", verified: false,
    docs: "https://developers.figma.com/docs/figma-mcp-server/",
    notes: "Live metadata, read 2026-12-20: the 401 names resource_metadata https://mcp.figma.com/.well-known/oauth-protected-resource (scope mcp:connect); its authorization server https://api.figma.com offers dynamic client registration (/v1/oauth/mcp/register) and PKCE S256. OAuth only: no personal tokens. Try once live. Figma lets in only the clients listed in its MCP catalog; until X0 is accepted, sign-in fails. Apply before switching it on.",
  },
  {
    id: "frameio", name: "Frame.io", category: "Video",
    oneLine: "Share cuts for review on Frame.io, read the comments on them, and keep track of versions and approvals.",
    aliases: ["frame.io", "frameio", "frame io", "review", "review link", "comments on the cut", "versions", "approval"],
    url: "https://mcp.frame.io/v1/mcp", auth: "oauth", verified: false,
    docs: "https://forum.frame.io/t/introducing-the-frame-io-mcp-server/3466",
    notes: "Live metadata, read 2026-12-20: the 401 names resource_metadata https://mcp.frame.io/.well-known/oauth-protected-resource/v1/mcp (scopes openid AdobeID); its authorization server https://mcp.frame.io offers dynamic client registration (/register; it issues a client secret) and PKCE S256. Try once live. Public beta, Adobe sign-in, new Frame.io (V4) accounts only.",
  },
  {
    id: "descript", name: "Descript", category: "Video",
    oneLine: "Edit videos and podcasts in Descript by their words: cut, remove filler words, caption, and export or share.",
    aliases: ["descript", "edit video", "video edit", "podcast", "recording", "transcript", "captions", "subtitles", "filler words"],
    url: "https://api.descript.com/v2/mcp", auth: "oauth", verified: false,
    docs: "https://www.descript.com/api",
    notes: "Live metadata, read 2026-12-20: the 401 names resource_metadata https://api.descript.com/.well-known/oauth-protected-resource/v2/mcp; its authorization server https://auth.descript.com offers dynamic client registration (/v1/oauth2/register, token auth none), client ID metadata documents and PKCE S256; scopes openid profile offline_access mcp:call_tool mcp:full_access. Try once live.",
  },
  {
    id: "heygen", name: "HeyGen", category: "Video",
    oneLine: "Make videos with AI presenters and avatars from a script, and translate and dub videos, in HeyGen.",
    aliases: ["heygen", "hey gen", "avatar", "avatar video", "ai presenter", "talking head", "dub", "dubbing", "translate video"],
    url: "https://mcp.heygen.com/mcp/v1/", auth: "oauth", verified: false,
    docs: "https://www.heygen.com",
    notes: "Live metadata, read 2026-12-20: the 401 names resource_metadata https://mcp.heygen.com/.well-known/oauth-protected-resource/mcp/v1, which does not answer; the host's own (https://mcp.heygen.com/.well-known/oauth-protected-resource) names https://api2.heygen.com, which offers dynamic client registration (/v1/oauth/register, token auth none), client ID metadata documents and PKCE S256. Try once live. Generating spends the person's HeyGen credits.",
  },
  {
    id: "runway", name: "Runway", category: "Creative",
    oneLine: "Make and change videos and images with Runway's AI from what you describe or a picture you give it.",
    aliases: ["runway", "runwayml", "gen-4", "ai video", "video generation", "text to video", "image to video"],
    url: "https://mcp.runwayml.com/mcp", auth: "oauth", verified: false,
    docs: "https://mcp.runwayml.com/",
    notes: "Live metadata, read 2026-12-20: the 401 names resource_metadata https://mcp.runwayml.com/.well-known/oauth-protected-resource/mcp (scopes openid api:read_write); its authorization server https://mcp.runwayml.com offers dynamic client registration (/register, token auth none) and PKCE S256. Try once live. Runway's first MCP server was retired in 2026; this is the hosted one. Generating spends credits.",
  },
  {
    id: "replicate", name: "Replicate", category: "Creative",
    oneLine: "Find and run open AI models on Replicate: images, video, audio, music and more.",
    aliases: ["replicate", "open models", "flux", "stable diffusion", "run a model"],
    url: "https://mcp.replicate.com/mcp", auth: "oauth", verified: false,
    docs: "https://replicate.com/docs",
    notes: "Live metadata, read 2026-12-20: POST /mcp answers 401 (realm OAuth, no resource_metadata); the host's resource metadata (https://mcp.replicate.com/.well-known/oauth-protected-resource) names https://mcp.replicate.com/, which offers dynamic client registration (/register, token auth none) and PKCE S256. Try once live. Running a model costs the person's Replicate credit.",
  },
  {
    id: "elevenlabs", name: "ElevenLabs", category: "Audio",
    oneLine: "Make voiceovers, narration, sound effects and music with ElevenLabs, and transcribe audio.",
    aliases: ["elevenlabs", "eleven labs", "voiceover", "voice over", "voice", "narration", "text to speech", "tts", "clone voice", "sound effect"],
    url: "https://api.elevenlabs.io/v1/mcp", auth: "oauth", verified: false,
    docs: "https://elevenlabs.io/docs/eleven-api/resources/agent-tooling",
    notes: "Live metadata, read 2026-12-20: the 401 names resource_metadata https://api.elevenlabs.io/.well-known/oauth-protected-resource; its authorization server https://api.us.elevenlabs.io offers NO dynamic client registration, only client ID metadata documents (token auth none) and PKCE S256: sign-in needs CONNECTOR_CLIENT_METADATA_URL served. Try once live. Data-residency workspaces have their own address (api.eu.residency.elevenlabs.io and others). The local package is deprecated.",
  },
  {
    id: "epidemic-sound", name: "Epidemic Sound", category: "Audio",
    oneLine: "Find licensed music and sound effects for your videos in Epidemic Sound.",
    aliases: ["epidemic sound", "epidemic", "background music", "royalty free music", "music for my video", "sound effects", "sfx"],
    url: "https://www.epidemicsound.com/a/mcp-service/mcp", auth: "oauth", verified: false,
    docs: "https://www.epidemicsound.com/blog/mcp-server/",
    notes: "Live metadata, read 2026-12-20: the 401 names resource_metadata https://www.epidemicsound.com/.well-known/oauth-protected-resource; its authorization server https://login.epidemicsound.com/auth/realms/accounts (Keycloak) offers dynamic client registration (/clients-registrations/openid-connect), client ID metadata documents and PKCE S256. Try once live. Needs an active Epidemic Sound subscription.",
  },
  {
    id: "zapier", name: "Zapier", category: "Automation",
    oneLine: "Reach thousands of apps (email, calendar, Slack, sheets and more) through the actions set up in Zapier.",
    aliases: ["zapier", "email", "gmail", "calendar", "slack", "sheet", "sheets", "spreadsheet", "meeting", "schedule"],
    url: "https://mcp.zapier.com/api/v1/connect", auth: "url", verified: true,
    docs: "https://docs.zapier.com/mcp/overview/how-connections-work",
    linkHelp: {
      how: "Sign in at mcp.zapier.com, make a server, and copy the link it gives you. It works like a password, so paste it here and nowhere else.",
      at: "https://mcp.zapier.com",
    },
    notes: "Streamable HTTP only, no SSE. Sign-in is OAuth through the MCP client, or a connection token made at mcp.zapier.com and sent as Authorization: Bearer or as ?token= on the URL; the person pastes that URL here. The docs do not say whether dynamic client registration is supported, and this entry does not use it. The docs prefer the header to a URL token, so a pasted ?token= is sent as Authorization: Bearer (client.ts); the link is stored as pasted.",
  },
  {
    id: "google-calendar", name: "Google Calendar", category: "Calendar", kind: "native", provider: "google",
    oneLine: "See your schedule, find free time, and add, move or cancel events in Google Calendar.",
    aliases: ["calendar", "google calendar", "meeting", "meetings", "schedule", "invite", "event", "events", "appointment", "free time", "availability", "busy"],
    scopes: ["https://www.googleapis.com/auth/calendar.events"],
    url: "https://www.googleapis.com/calendar/v3", auth: "oauth", verified: true,
    docs: "https://developers.google.com/workspace/calendar/api/v3/reference",
    notes: "Our own code against Calendar API v3, events.list/get/insert/patch/delete only, each of which lists calendar.events among its scopes (read 2026-10-22), so that is the one scope asked. The calendar's time zone is the timeZone field of an events.list answer on the primary calendar (\"The time zone of the calendar\", read with fields=timeZone, so no event comes with it), and free time is worked out from events.list over the window (singleEvents, orderBy startTime, maxAttendees=1): events marked transparent (Show me as Available) or declined by the person do not count, overlaps are merged. So neither settings.get nor freeBusy.query is called, and calendar.readonly, which they need, is not asked. Someone who connected before 2026-10-22 also granted calendar.readonly; with include_granted_scopes it stays in their grant, unused, until they disconnect the last Google app, and the callback accepts a grant with or without it. OAuth 2.0 authorization code with PKCE, access_type=offline, tokens at oauth2.googleapis.com/token. calendar.events is sensitive: while Google reviews it only listed test users can connect.",
  },
  {
    id: "google-docs", name: "Google Docs", category: "Docs", kind: "native", provider: "google",
    oneLine: "Write a new Google Doc from your words, or turn a meeting note into a Doc.",
    aliases: ["doc", "docs", "document", "google doc", "google docs", "write up", "meeting note", "minutes"],
    scopes: ["https://www.googleapis.com/auth/drive.file"],
    url: "https://docs.googleapis.com/v1", auth: "oauth", verified: true,
    docs: "https://developers.google.com/workspace/docs/api/reference/rest/v1/documents",
    notes: "Our own code against Docs API v1 (documents.create and documents:batchUpdate), both of which accept the drive.file scope: X0 Bot can only touch the Docs it makes itself, never the rest of the Drive. Same OAuth as Calendar.",
  },
  {
    id: "google-tasks", name: "Google Tasks", category: "Tasks", kind: "native", provider: "google",
    oneLine: "See your to-do list, add a task or a reminder for a day, tick one off or delete it in Google Tasks.",
    aliases: ["google tasks", "tasks", "task", "to-do", "todo", "to-do list", "to do list", "remind me", "reminder", "reminders", "list", "kaam", "yaad dilana", "yaad dila do"],
    scopes: ["https://www.googleapis.com/auth/tasks"],
    url: "https://tasks.googleapis.com/tasks/v1", auth: "oauth", verified: true,
    docs: "https://developers.google.com/workspace/tasks/reference/rest",
    notes: "Our own code against Tasks API v1 (tasklists.list, tasks.list/insert/patch/delete). `tasks` is the one scope that writes (tasks.readonly only reads); Google treats it as sensitive. A task's due is a day only: the API records no time (\"It isn't possible to read or write the time that a task is scheduled for\"), so a time the person says goes in its notes. Same OAuth as Calendar.",
  },
  {
    id: "google-sheets", name: "Google Sheets", category: "Docs", kind: "native", provider: "google",
    oneLine: "Start a Google Sheet, add rows to one, or read one back: an expenses sheet, a list, a table.",
    aliases: ["google sheets", "google sheet", "sheet", "sheets", "spreadsheet", "expenses", "expense", "hisaab", "hisab", "kharcha", "budget", "table"],
    scopes: ["https://www.googleapis.com/auth/drive.file"],
    url: "https://sheets.googleapis.com/v4", auth: "oauth", verified: true,
    docs: "https://developers.google.com/workspace/sheets/api/reference/rest",
    notes: "Our own code against Sheets API v4 (spreadsheets.create, spreadsheets.values.append and .get), each of which lists drive.file among its scopes, and Drive API v3 files.list/get to find a sheet by name (drive.file lists only the files X0 Bot made). drive.file is non-sensitive. X0 Bot can only touch the sheets it made itself. Values go in RAW, never as formulas.",
  },
  {
    id: "google-forms", name: "Google Forms", category: "Docs", kind: "native", provider: "google",
    oneLine: "Make a Google Form (a survey, a quiz, a poll) with its questions, and see who answered what.",
    aliases: ["google forms", "google form", "form", "forms", "quiz", "survey", "poll", "questionnaire", "responses", "sign-up form"],
    scopes: ["https://www.googleapis.com/auth/drive.file"],
    url: "https://forms.googleapis.com/v1", auth: "oauth", verified: true,
    docs: "https://developers.google.com/workspace/forms/api/reference/rest",
    notes: "Our own code against Forms API v1 (forms.create, forms.batchUpdate, forms.setPublishSettings, forms.get, forms.responses.list), every one of which lists drive.file among its scopes, so no Forms scope (forms.body, forms.responses.readonly, both sensitive) is asked. Forms made through the API after 2026-06-30 start unpublished; X0 Bot creates with unpublished=true, adds the questions, then publishes. Same Drive lookup as Sheets.",
  },
  {
    id: "google-classroom", name: "Google Classroom", category: "School", kind: "native", provider: "google",
    oneLine: "See your classes, what classwork and homework is due and whether you turned it in, and the latest announcements in Google Classroom.",
    aliases: ["google classroom", "classroom", "class", "classes", "assignment", "assignments", "homework", "due", "classwork", "coursework", "announcement", "announcements", "padhai"],
    scopes: [
      "https://www.googleapis.com/auth/classroom.courses.readonly",
      "https://www.googleapis.com/auth/classroom.coursework.me.readonly",
      "https://www.googleapis.com/auth/classroom.announcements.readonly",
    ],
    url: "https://classroom.googleapis.com/v1", auth: "oauth", verified: true,
    docs: "https://developers.google.com/workspace/classroom/reference/rest",
    notes: "Our own code against Classroom API v1, read only: courses.list (classroom.courses.readonly), courses.courseWork.list and courses.courseWork.studentSubmissions.list with userId=me (classroom.coursework.me.readonly), courses.announcements.list (classroom.announcements.readonly). All three sensitive. Due dates and times come in UTC. A school's Google Workspace admin can block third-party apps from Classroom data; then sign-in fails for that school's accounts.",
  },
];

/**
 * Apps that are simply there when CONNECTORS is on, with nothing to connect:
 * the hand-offs (src/connectors/handoffs), and YouTube's search. Not in
 * CATALOG, so CONNECTORS_ENABLED_IDS neither turns them on nor off (an old
 * "google-youtube" left there is an id the catalog no longer has, ignored
 * like any other), and not listed on the screens (`hidden`).
 *
 * Each hand-off opens another app on the person's own device with everything
 * filled in (an email in Gmail, a message in WhatsApp, a payment in their UPI
 * app, a route in Maps) for them to finish there. Tailzu never sees the
 * account, never sends and never pays, so they ask for no permission and need
 * no key. `url` is the link each one opens; `verified: true` means the vendor
 * documents that link, `false` that it is the vendor's own search address,
 * long-standing but undocumented (see `notes`).
 *
 * YouTube's search asks for no permission either: it reads YouTube's public
 * search results with Tailzu's own API key (YOUTUBE_API_KEY), never anyone's
 * account, and without the key it opens YouTube's own search instead, as the
 * play hand-off does. Its `url` is the API it calls.
 */
const handoff = (o: Pick<ConnectorDef, "id" | "name" | "category" | "oneLine" | "aliases" | "url" | "verified" | "notes" | "docs">): ConnectorDef =>
  ({ ...o, kind: "native", hidden: true, auth: "none" });

export const ALWAYS_ON: readonly ConnectorDef[] = [
  handoff({
    id: "email-handoff", name: "Gmail", category: "Email",
    oneLine: "Write an email in Gmail for you to check and send yourself.",
    aliases: ["email", "e-mail", "mail", "gmail", "compose", "draft an email", "write an email", "send an email"],
    url: "https://mail.google.com/mail/", verified: true,
    docs: "https://www.rfc-editor.org/rfc/rfc6068",
    notes: "No API and no sign-in: a Gmail compose link (https://mail.google.com/mail/?view=cm&fs=1&to=&su=&body=) opened in the person's own browser, with a mailto: link (RFC 6068) as the fallback. Gmail does not document its compose link; it is long-standing and widely used, and if it ever stops working the mailto: still does. The person presses Send.",
  }),
  handoff({
    id: "whatsapp", name: "WhatsApp", category: "Messages",
    oneLine: "Write a WhatsApp message to someone for you to send yourself.",
    aliases: ["whatsapp", "whats app", "message", "tell", "text", "msg", "chat", "message karo", "bata do", "bol do"],
    url: "https://wa.me/", verified: true,
    docs: "https://faq.whatsapp.com/5913398998672934",
    notes: "WhatsApp's click to chat: https://wa.me/<number>?text=<message> opens that chat with the message written; https://wa.me/?text=<message> lets the person pick the chat. The number is digits only with the country code (no +, zeros, brackets or dashes). The Help Center page draws itself with a script, so on 2026-10-22 its text was read from copies of it; the format is long-standing.",
  }),
  handoff({
    id: "telegram", name: "Telegram", category: "Messages",
    oneLine: "Write a Telegram message for you to send yourself.",
    aliases: ["telegram", "tg", "telegram message"],
    url: "https://t.me/", verified: true,
    docs: "https://core.telegram.org/api/links",
    notes: "Public username links t.me/<username>?text=<draft> put the draft in that chat's text box; share links t.me/share/url?url=<url>&text=<text> ask which chat. The share link's url is its one required field and goes first in the text box, so a message with no link of its own is sent as the url.",
  }),
  handoff({
    id: "phone", name: "Phone", category: "Calls",
    oneLine: "Call a number, or write a text message, on your phone for you to tap Call or Send.",
    aliases: ["call", "phone", "ring", "dial", "sms", "text message", "call karo", "phone karo"],
    url: "tel:", verified: true,
    docs: "https://www.rfc-editor.org/rfc/rfc5724",
    notes: "tel: (RFC 3966) opens the dialer; sms:<number>?body=<text> (RFC 5724) opens Messages with the text written, the same link the phone app's own sms action writes. Phone only: a computer is told to ask on the phone.",
  }),
  handoff({
    id: "upi", name: "UPI", category: "Payments",
    oneLine: "Fill in a UPI payment in your UPI app for you to check and pay with your PIN.",
    aliases: ["pay", "upi", "gpay", "google pay", "phonepe", "phone pe", "paytm", "bhim", "send money", "transfer money", "paise bhejo", "pay karo", "payment"],
    url: "upi://pay", verified: true,
    docs: "https://www.npci.org.in/PDF/npci/upi/circular/2017/Circular%20on%20Non-compliance%20of%20UPI%20apps%20to%20Deeplinking%20specs%20Circular%2037-%201.11.2017.pdf",
    notes: "NPCI's UPI Linking Specification (deep linking; NPCI circular 37 of 2017 holds every UPI app to it): upi://pay?pa=<vpa>&pn=<name>&am=<amount>&cu=INR&tn=<note>, pa and pn required, INR the only currency. The specification is not on a public NPCI page (npci.org.in refuses scripted reads); a copy of its v1.6 draft was read on 2026-10-22. Phone only. Some UPI apps decline a prefilled payment to a personal UPI ID (one that is not a merchant's); the PIN is always the person's own, typed in their UPI app. X0 Bot pays nothing.",
  }),
  handoff({
    id: "maps", name: "Google Maps", category: "Travel",
    oneLine: "Open directions to a place, or find a place, in Google Maps.",
    aliases: ["directions", "direction", "navigate", "navigation", "map", "maps", "google maps", "route", "raasta", "rasta", "near me", "nearby"],
    url: "https://www.google.com/maps/", verified: true,
    docs: "https://developers.google.com/maps/documentation/urls/get-started",
    notes: "Maps URLs: https://www.google.com/maps/dir/?api=1&destination=..&travelmode=driving|walking|bicycling|two-wheeler|transit and https://www.google.com/maps/search/?api=1&query=..; at most 2,048 characters. They open the Maps app on a phone.",
  }),
  handoff({
    id: "uber", name: "Uber", category: "Travel",
    oneLine: "Open Uber with a ride to a place for you to book.",
    aliases: ["uber", "cab", "taxi", "ride", "book a cab", "book a ride"],
    url: "https://m.uber.com/ul/", verified: false,
    docs: "https://developer.uber.com/docs/riders/ride-requests/tutorials/deep-links/introduction",
    notes: "https://m.uber.com/ul/?action=setPickup&pickup=my_location&dropoff[formatted_address]=.. is Uber's older universal link, still widely used. Uber's page now documents uber://?action=setPickup&pickup=my_location&dropoff[..] and https://m.uber.com/looking?drop[0]=<Location JSON>, both with coordinates; a drop given only as an address is not documented. Try it on a phone before relying on it.",
  }),
  handoff({
    id: "shopping", name: "Shopping", category: "Shopping",
    oneLine: "Search Amazon or Flipkart for something to buy.",
    aliases: ["buy", "order", "shop", "shopping", "amazon", "flipkart", "kharido", "mangao", "mangwa do"],
    url: "https://www.amazon.in/s", verified: false,
    notes: "https://www.amazon.in/s?k=.. and https://www.flipkart.com/search?q=.. are the addresses each site's own search box goes to. Neither is documented as a link format.",
  }),
  handoff({
    id: "play", name: "Play", category: "Music and video",
    oneLine: "Find a song or a video on YouTube, YouTube Music or Spotify to play.",
    aliases: ["play", "song", "songs", "music", "video", "videos", "youtube", "yt", "youtube music", "spotify", "listen", "gaana", "gana", "bajao", "chalao"],
    url: "https://www.youtube.com/results", verified: false,
    notes: "https://www.youtube.com/results?search_query=.., https://music.youtube.com/search?q=.. and https://open.spotify.com/search/.. are each service's own search address, opened in its app on a phone. None is documented as a link format.",
  }),
  handoff({
    id: "threads", name: "Threads", category: "Social",
    oneLine: "Write a Threads post for you to check and post yourself.",
    aliases: ["threads", "post on threads", "thread post", "post"],
    url: "https://www.threads.com/intent/post", verified: true,
    docs: "https://developers.facebook.com/docs/threads/threads-web-intents",
    notes: "Threads Web Intents: https://www.threads.com/intent/post?text=.. (Meta's page names threads.com; threads.net links still redirect). On a phone it opens the Threads app. A post is at most 500 characters.",
  }),
  handoff({
    id: "booking", name: "Booking.com", category: "Travel",
    oneLine: "Find hotels in a place on Booking.com for you to pick and book.",
    aliases: ["hotel", "hotels", "booking", "booking com", "stay", "room", "rooms"],
    url: "https://www.booking.com/searchresults.html", verified: false,
    notes: "https://www.booking.com/searchresults.html?ss=<place>&checkin=YYYY-MM-DD&checkout=YYYY-MM-DD&group_adults=<n>&no_rooms=1 is what Booking.com's own search form sends. It is not documented publicly.",
  }),
  // Last, so a hand-off wins a tie: "play X on YouTube" is the play hand-off's.
  handoff({
    id: "youtube", name: "YouTube", category: "Music and video",
    oneLine: "Find YouTube videos for some words, with their titles, channels and links.",
    // Not "video" alone: it is on for everyone, a search spends the day's
    // shared 100, and "edit the video" or "send the video on WhatsApp" are
    // not searches. A video with no YouTube said is the play hand-off's,
    // which opens YouTube's own search for nothing.
    aliases: ["youtube", "you tube", "yt", "youtube search", "search youtube", "youtube pe", "youtube par", "video dhoondo", "video dikhao"],
    url: "https://www.googleapis.com/youtube/v3/search", verified: true,
    docs: "https://developers.google.com/youtube/v3/docs/search/list",
    notes: "Our own code against YouTube Data API v3 search.list (part=snippet, type=video, maxResults=5), called with the server's API key (YOUTUBE_API_KEY, from the same Google Cloud project, restricted to YouTube Data API v3; sent in the x-goog-api-key header, never in the address) and no OAuth: search results are public, so there is no sign-in and no Google scope. Quota: a search costs 100 of the project's 10,000 units a day (search.list's page now says it is a bucket of its own, 100 calls a day), shared by everyone, so about 100 searches a day until Google raises it. Without the key, on 403 quotaExceeded, or when Google can't be reached, it opens https://www.youtube.com/results?search_query=.. through the play hand-off instead. Playing a video is the play hand-off, not this. It replaces google-youtube (OAuth, the youtube scope, playlists), dropped 2026-10-22.",
  }),
];

/** The ids named in CONNECTORS_ENABLED_IDS ("notion, linear"), cleaned. */
export function enabledIds(list: string | undefined): string[] {
  return (list ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
}

/** The catalog entries switched on. An id that is not in the catalog is ignored. */
export function enabledCatalog(ids: string[], all: readonly ConnectorDef[] = CATALOG): ConnectorDef[] {
  return all.filter((c) => ids.includes(c.id));
}

// ------------------------------------------------------------- apps added by link

/** The category every app a person added shows under. */
const CUSTOM_CATEGORY = "Added by you";

/** The ConnectorDef of an app a person added by link. */
export function customDef(row: {
  id: string; userId: string; name: string; url: string; auth: "oauth" | "none";
  clientId: string | null; clientSecretEnc: string | null; clientIssuer: string | null; signInHost?: string | null;
}): ConnectorDef {
  const host = new URL(row.url).host;
  return {
    id: row.id, name: row.name, category: CUSTOM_CATEGORY,
    // Our words, not the server's: what an app says about itself is not read until it is cleaned (hygiene.ts).
    oneLine: `An app you added, at ${host}.`,
    aliases: [], url: row.url, auth: "oauth", verified: false,
    custom: {
      ownerId: row.userId, host,
      ...(row.auth === "none" ? { authless: true } : {}),
      ...(row.signInHost ? { signInHost: row.signInHost } : {}),
      ...(row.clientId ? {
        client: {
          id: row.clientId,
          ...(row.clientSecretEnc ? { secretEnc: row.clientSecretEnc } : {}),
          ...(row.clientIssuer ? { issuer: row.clientIssuer } : {}),
        },
      } : {}),
    },
  };
}

/**
 * Where the catalog's vendors sign people in, beyond the hosts of their MCP
 * servers: the auth servers named in the catalog's notes (GitHub's, Asana's,
 * Atlassian's tenants under auth.atlassian.com) and Google's own sign-in.
 * Compared by site (siteOf), so a vendor moving between its own hosts is
 * still caught; Notion's and Linear's are their MCP hosts' sites, counted
 * from the catalog itself.
 */
const VENDOR_SIGN_IN_HOSTS = ["github.com", "accounts.google.com"];

/**
 * Second-level labels under which a registrable domain takes three labels
 * ("example.co.uk"), for the countries Tailzu's people are mostly in. Not the
 * whole public suffix list: siteOf only has to tell our vendors' sites apart
 * from the rest, and none of them sits under a suffix like these.
 */
const TWO_PART_SUFFIXES = new Set([
  "co.uk", "org.uk", "ac.uk", "gov.uk", "co.in", "net.in", "org.in", "gov.in", "ac.in", "com.au", "net.au", "org.au",
  "co.nz", "co.jp", "ne.jp", "com.br", "com.cn", "com.sg", "com.hk", "co.za", "com.mx", "co.kr", "com.tr",
]);

/** The registrable domain of a hostname ("auth.notion.com" -> "notion.com"); an address stays as it is. */
export function siteOf(hostname: string): string {
  const h = hostname.toLowerCase().replace(/\.$/, "").replace(/^\[|\]$/g, "");
  if (/^[\d.]+$/.test(h) || h.includes(":")) return h;
  const labels = h.split(".").filter(Boolean);
  const take = labels.length >= 3 && TWO_PART_SUFFIXES.has(labels.slice(-2).join(".")) ? 3 : 2;
  return labels.slice(-take).join(".");
}

/**
 * The sites where the catalog's vendors sign people in: their MCP servers'
 * and auth servers' hosts, and the issuers of the clients registered with
 * them (CONNECTOR_OAUTH_CLIENTS). An app added by link that sends people to
 * sign in at one of these, from somewhere else, is refused (oauth.ts): with
 * Tailzu's one client id, the person would sign in to their real Notion and
 * the token would go to a stranger's server.
 */
export function vendorSites(issuers: Iterable<string> = []): Set<string> {
  const hosts = [...CATALOG, ...ALWAYS_ON].map((c) => new URL(c.url).hostname);
  for (const i of issuers) { try { hosts.push(new URL(i).hostname); } catch { /* not a URL: nothing to add */ } }
  return new Set([...hosts, ...VENDOR_SIGN_IN_HOSTS].map(siteOf));
}
