/**
 * THE WORLD'S MOST-USED APPS, round one (docs/connectors-top100.md).
 *
 * Each of the top 100 was checked in this order: the company's own remote
 * MCP server; else its official API with a per-person OAuth sign-in (run by
 * connectors/rest); else a hand-off that opens the app; else nothing. The
 * apps here are the first two kinds that were not in the catalog yet. Like
 * every entry, none is on until its id is in CONNECTORS_ENABLED_IDS, and
 * none works until the team has registered X0 Bot with that company: the
 * MCP ones in CONNECTOR_OAUTH_CLIENTS, the API ones in CONNECTOR_API_CLIENTS.
 */
import type { ConnectorDef } from "./catalog.js";
import { API_SPECS } from "./rest/apps/index.js";

/** Google's Workspace MCP servers: our own Google web client (the "AI-powered agent" box ticked), and a refresh token only with offline access. */
const GOOGLE_MCP = { auth: "oauth" as const, preRegistered: true as const, authParams: { access_type: "offline", prompt: "consent" } };
const G = "https://www.googleapis.com/auth/";

function mcpApps(): ConnectorDef[] {
  return [
    {
      id: "gmail", name: "Gmail", category: "Email",
      oneLine: "Search and read your Gmail, and write drafts for you to send.",
      aliases: ["gmail", "my inbox", "my email", "my mail"],
      // /mcp/v1self: the server without send, reply and forward, which ask the person through MCP elicitation, which our client does not offer. Sending stays with the email hand-off.
      url: "https://gmailmcp.googleapis.com/mcp/v1self", ...GOOGLE_MCP, verified: false,
      scopes: [`${G}gmail.readonly`, `${G}gmail.compose`],
      docs: "https://developers.google.com/workspace/gmail/api/guides/configure-mcp-server",
      notes: "Google's own server, Streamable HTTP, no DCR: our Google web client in CONNECTOR_OAUTH_CLIENTS (issuer https://accounts.google.com) with \"Use this client for an AI-powered agent\" ticked, and gmailmcp.googleapis.com plus the Gmail API enabled in that project. gmail.readonly and gmail.compose are RESTRICTED: Google's restricted-scope verification and a yearly CASA assessment before anyone outside the test users can connect. /mcp/v1 adds send, reply and forward behind MCP elicitation.",
    },
    {
      id: "google-drive", name: "Google Drive", category: "Docs",
      oneLine: "Find, read and add files in your Google Drive.",
      aliases: ["google drive", "gdrive", "my drive"],
      url: "https://drivemcp.googleapis.com/mcp/v1", ...GOOGLE_MCP, verified: false,
      scopes: [`${G}drive.readonly`, `${G}drive.file`],
      docs: "https://developers.google.com/workspace/guides/configure-mcp-servers",
      notes: "Google's own server (search_files, read_file_content, create_file, share_file, trash_file ...). drive.readonly is RESTRICTED (CASA), which reading any file needs; drive.file alone sees only files X0 Bot made or was handed.",
    },
    {
      id: "google-slides", name: "Google Slides", category: "Docs",
      oneLine: "Read your Google Slides decks and change them.",
      aliases: ["google slides", "slides deck", "my deck", "presentation"],
      url: "https://slidesmcp.googleapis.com/mcp/v1", ...GOOGLE_MCP, verified: false,
      scopes: [`${G}presentations`, `${G}drive.file`],
      docs: "https://developers.google.com/workspace/guides/configure-mcp-servers",
      notes: "Google's own server: read_presentation, read_slide_page, read_slide_page_thumbnail, update_presentation. Asked without drive.readonly (restricted): the docs do not say whether the server takes a token with only some of its scopes. Try once live.",
    },
    {
      id: "google-contacts", name: "Google Contacts", category: "Contacts",
      oneLine: "Look up the people in your Google Contacts: numbers, emails and birthdays.",
      aliases: ["google contacts", "my contacts", "contact list"],
      url: "https://people.googleapis.com/mcp/v1", ...GOOGLE_MCP, verified: false,
      scopes: [`${G}contacts.readonly`, `${G}userinfo.profile`],
      docs: "https://developers.google.com/workspace/guides/configure-mcp-servers",
      notes: "Google's People server: search_contacts, search_directory_people (Workspace only), get_user_profile. contacts.readonly is sensitive, not restricted.",
    },
    {
      id: "google-chat", name: "Google Chat", category: "Messages",
      oneLine: "Read and search your Google Chat conversations and send a message in one.",
      aliases: ["google chat", "gchat", "hangouts chat"],
      url: "https://chatmcp.googleapis.com/mcp/v1", ...GOOGLE_MCP, verified: false,
      scopes: [`${G}chat.spaces.readonly`, `${G}chat.memberships.readonly`, `${G}chat.messages.readonly`, `${G}chat.messages.create`],
      docs: "https://developers.google.com/workspace/guides/configure-mcp-servers",
      notes: "Google's own server. Sending needs a Chat app configured in our project (Workspace account); unclear whether personal Gmail users can use it. chat.messages.readonly is RESTRICTED (CASA).",
    },
    {
      id: "slack", name: "Slack", category: "Messages",
      oneLine: "Search and read your Slack, and send a message in a channel or DM.",
      aliases: ["slack", "slack channel", "slack dm"],
      url: "https://mcp.slack.com/mcp", auth: "oauth", preRegistered: true, verified: false,
      docs: "https://docs.slack.dev/ai/slack-mcp-server/",
      notes: "Slack's own server, Streamable HTTP, no DCR: our Slack app (user-token scopes, client_secret_post) in CONNECTOR_OAUTH_CLIENTS with issuer https://mcp.slack.com. \"Only Marketplace apps and internal apps can use the Slack MCP server\": the app must pass Slack Marketplace review. Workspaces with app approval on approve X0 Bot each.",
    },
    {
      id: "zoom", name: "Zoom", category: "Calendar",
      oneLine: "See, schedule and change your Zoom meetings, and read their recordings and notes.",
      aliases: ["zoom", "zoom meeting", "zoom call"],
      url: "https://mcp.zoom.us/mcp/zoom/streamable", auth: "oauth", preRegistered: true, verified: false,
      docs: "https://developers.zoom.us/docs/mcp/servers/connect-to-zoom-mcp-servers/",
      notes: "Zoom's own server, no DCR or CIMD: a General app on Zoom Marketplace, published so other accounts can authorise (issuer https://zoom.us, client_secret_basic). The docs say the person needs a paid plan with AI Companion features on.",
    },
    {
      id: "dropbox", name: "Dropbox", category: "Docs",
      oneLine: "Find, read and share files in your Dropbox.",
      aliases: ["dropbox"],
      url: "https://mcp.dropbox.com/mcp", auth: "oauth", preRegistered: true, verified: false,
      docs: "https://help.dropbox.com/integrations/connect-dropbox-mcp-server",
      notes: "Dropbox's own server. DCR exists but only for clients Dropbox trusts: our Dropbox app key and secret (production status) in CONNECTOR_OAUTH_CLIENTS with issuer https://www.dropbox.com, or ask Dropbox to add us to the DCR list.",
    },
    {
      id: "canva", name: "Canva", category: "Design",
      oneLine: "Find your Canva designs, make one from a brief, and export it.",
      aliases: ["canva", "canva design"],
      url: "https://api.canva.com/connect/v1/mcp", auth: "oauth", preRegistered: true, verified: false,
      docs: "https://www.canva.dev/docs/apps/mcp/access/",
      notes: "Canva's own server: an app in Canva's Developer Portal with its MCP toggle on gives a client id and secret (issuer https://www.canva.com); a public app passes Canva's review.",
    },
    {
      id: "hubspot", name: "HubSpot", category: "Sales",
      oneLine: "Look up and update contacts, companies and deals in your HubSpot.",
      aliases: ["hubspot", "hub spot", "my crm"],
      url: "https://mcp.hubspot.com", auth: "oauth", preRegistered: true, verified: false,
      docs: "https://developers.hubspot.com/docs/apps/developer-platform/build-apps/create-a-custom-mcp-connector",
      notes: "HubSpot's own server (the URL has no /mcp), no DCR: an \"MCP connector\" made in our HubSpot developer account, PKCE required, issuer https://mcp.hubspot.com. Whether one connector serves other companies' HubSpot accounts is not documented: try once live.",
    },
    {
      id: "miro", name: "Miro", category: "Design",
      oneLine: "Read your Miro boards and add notes, shapes and diagrams to them.",
      aliases: ["miro", "miro board", "whiteboard"],
      url: "https://mcp.miro.com/", auth: "oauth", verified: true,
      docs: "https://developers.miro.com/docs/miro-mcp-server-frequently-asked-questions",
      notes: "Miro's own server with DCR, \"any OAuth 2.1 client\": nothing to register. It gives confidential clients only, so the secret it returns is stored. Enterprise admins must switch MCP on.",
    },
    {
      id: "docusign", name: "DocuSign", category: "Docs",
      oneLine: "See your DocuSign envelopes and who still has to sign, and send one.",
      aliases: ["docusign", "e-sign", "esign", "envelope"],
      url: "https://mcp.docusign.com/mcp", auth: "oauth", preRegistered: true, verified: false,
      docs: "https://developers.docusign.com/platform/mcp-server/custom-connectors/",
      notes: "DocuSign's own server (mcp-d.docusign.com for the demo), no DCR: our integration key, DocuSign's go-live review, and their MCP allowlist form for production accounts. Issuer https://mcp.docusign.com.",
    },
    {
      id: "x-twitter", name: "X", category: "Social",
      oneLine: "Read your X timeline, bookmarks and mentions, and post for you.",
      aliases: ["twitter", "tweet", "x.com", "on x"],
      url: "https://api.x.com/mcp", auth: "oauth", preRegistered: true, verified: false,
      docs: "https://docs.x.com/tools/mcp",
      notes: "X's own hosted server, Streamable HTTP, no DCR: our X app (any callback) in CONNECTOR_OAUTH_CLIENTS, issuer https://api.x.com. Billed per use with no free tier: a post read $0.005, a post written $0.015.",
    },
    {
      id: "expedia", name: "Expedia", category: "Travel",
      oneLine: "Search Expedia for hotels, flights and trips, and see your bookings.",
      aliases: ["expedia"],
      url: "https://www.expedia.com/mcp", auth: "oauth", preRegistered: true, verified: false,
      docs: "https://www.expedia.com/playground/mcp/doc/",
      notes: "Expedia's own server. Its sign-in (accounts.expediagroup.com, scopes trips.all search.all) has neither DCR nor CIMD: only clients Expedia issues can connect, so it needs a partner conversation. Our probe was blocked by its bot protection.",
    },
    {
      id: "shop", name: "Shop", category: "Shopping",
      oneLine: "Shop across Shopify stores with Shop: find products and track your orders.",
      aliases: ["shop app", "shopify", "shop pay"],
      url: "https://mcp.shop.com/", auth: "oauth", preRegistered: true, verified: false,
      docs: "https://shopify.dev/docs/agents/shop-mcp",
      notes: "Shopify's own server, NOT YET OURS: it answers only MCP protocol 2026-07-28, and our SDK speaks up to 2025-11-25, so it waits for an SDK update. Sign-in accounts.shop.app takes CIMD, but Shop's docs ask for a Shop app enabled for the personal_agent scope in the Dev Dashboard.",
    },
  ];
}

/** The apps reached through their official API (connectors/rest): the spec is the source of the URL and the scopes. */
const API_META: Array<[id: string, name: string, category: string, oneLine: string, aliases: string[], verified: boolean, docs: string]> = [
  ["outlook-mail", "Outlook", "Email", "Search and read your Outlook mail, write drafts, and send an email.", ["outlook", "hotmail", "outlook mail", "live.com"], true, "https://learn.microsoft.com/graph/api/resources/mail-api-overview"],
  ["outlook-calendar", "Outlook Calendar", "Calendar", "See your Outlook Calendar, and add, move or delete events.", ["outlook calendar", "microsoft calendar"], true, "https://learn.microsoft.com/graph/api/resources/calendar"],
  ["onedrive", "OneDrive", "Docs", "Find files in your OneDrive, and read your Excel sheets there.", ["onedrive", "one drive", "excel", "excel sheet", "word doc"], true, "https://learn.microsoft.com/graph/api/resources/onedrive"],
  ["microsoft-to-do", "Microsoft To Do", "Tasks", "See your Microsoft To Do lists, add tasks and tick them off.", ["microsoft to do", "ms todo", "to do app"], true, "https://learn.microsoft.com/graph/api/resources/todo-overview"],
  ["onenote", "OneNote", "Notes", "Find and read your OneNote pages.", ["onenote", "one note"], true, "https://learn.microsoft.com/graph/api/resources/onenote-api-overview"],
  ["microsoft-teams", "Microsoft Teams", "Messages", "Read your Teams chats and send a message in one (work or school accounts).", ["teams", "ms teams", "teams chat"], true, "https://learn.microsoft.com/graph/api/resources/chat"],
  ["google-meet", "Google Meet", "Calendar", "Make a Meet link, and see your recent calls and their transcripts.", ["google meet", "gmeet", "meet link"], true, "https://developers.google.com/workspace/meet/api/guides/overview"],
  ["youtube-account", "YouTube (your account)", "Music and video", "Your YouTube playlists, likes and subscriptions, and adding a video to a playlist.", ["my youtube", "youtube playlist", "liked videos", "youtube music playlist"], true, "https://developers.google.com/youtube/v3/docs"],
  ["linkedin", "LinkedIn", "Social", "Post on LinkedIn for you.", ["linkedin", "linked in"], true, "https://learn.microsoft.com/linkedin/consumer/integrations/self-serve/share-on-linkedin"],
  ["tiktok", "TikTok", "Social", "Your TikTok profile and videos, with their views and likes.", ["tiktok", "tik tok"], true, "https://developers.tiktok.com/doc/display-api-overview"],
  ["reddit", "Reddit", "Social", "Search Reddit, see your subreddits, and post for you.", ["reddit", "subreddit"], false, "https://www.reddit.com/dev/api/"],
  ["pinterest", "Pinterest", "Social", "Your Pinterest boards and pins, and a new board.", ["pinterest", "pins", "pin board"], true, "https://developers.pinterest.com/docs/api/v5/"],
  ["twitch", "Twitch", "Music and video", "Who you follow on Twitch is live now, and finding channels.", ["twitch", "twitch stream"], true, "https://dev.twitch.tv/docs/api/reference/"],
  ["discord", "Discord", "Messages", "The Discord servers you are in.", ["discord", "discord server"], true, "https://discord.com/developers/docs/topics/oauth2"],
  ["spotify", "Spotify", "Music and video", "Search Spotify, see what is playing and your playlists, and queue a song.", ["spotify", "my spotify"], true, "https://developer.spotify.com/documentation/web-api"],
  ["box", "Box", "Docs", "Find files in your Box, make folders and comment on files.", ["box", "box.com", "box folder"], true, "https://developer.box.com/guides/authentication/oauth2/"],
  ["figma", "Figma", "Design", "Your Figma files' details and comments, and a comment from you.", ["figma", "figma file"], false, "https://www.figma.com/developers/api"],
  ["salesforce", "Salesforce", "Sales", "Search your Salesforce records and add a lead, contact or task.", ["salesforce", "sfdc"], false, "https://developer.salesforce.com/docs/atlas.en-us.api_rest.meta/api_rest/"],
  ["mercado-libre", "Mercado Libre", "Shopping", "Your Mercado Libre purchases and saved items, and searching its catalogue.", ["mercado libre", "mercadolibre", "mercado livre"], false, "https://developers.mercadolibre.com.ar/en_us/api-docs"],
];

function apiApps(): ConnectorDef[] {
  return API_META.map(([id, name, category, oneLine, aliases, verified, docs]) => {
    const spec = API_SPECS[id];
    if (!spec) throw new Error(`catalogTop: no API spec for ${id}`);
    return {
      id, name, category, oneLine, aliases, url: spec.base, auth: "oauth", kind: "native", provider: "api",
      scopes: spec.oauth.scopes, verified, docs,
      notes: "Reached through its official REST API with our own client at the company (CONNECTOR_API_CLIENTS): see connectors/rest/apps and docs/connectors-top100.md for its review and limits.",
    };
  });
}

export function TOP_APPS(): ConnectorDef[] {
  return [...mcpApps(), ...apiApps()];
}
