/**
 * WHAT EACH REVIEW VIDEO SHOWS. One board per vendor review (docs/connectors-top100.md has the reviews): which of our apps it
 * covers, and for each, what is typed into X0 Bot to use every permission the app asks for, with the caption that says so.
 *
 * Reviewers check two things: that the sign-in page they see is ours (app name, client ID, the permissions asked), and that
 * every permission asked is used, visibly, in the product. So each shot names the permissions it shows (`uses`), and
 * tests/connect-demos.test.ts checks that every scope an app asks for (catalog.ts) is shown by at least one shot.
 *
 * `rehearsal` is only for record.ts --rehearsal: the tool the stand-in model calls, and what it answers. A real recording
 * ignores it: the real model picks the tool, from the real vendor's real answer.
 */

export interface Shot {
  /** Typed into X0 Bot's chat, a letter at a time. */
  say: string;
  /** The caption while it happens: what the viewer is seeing, and why the permission is needed. */
  shows: string;
  /** The permissions this shot uses: scopes exactly as catalog.ts lists them, or the vendor's own words for an MCP app whose scopes the vendor sets. */
  uses: string[];
  /** A write: X0 Bot asks first, and the recorder presses this button on the answer (the person's yes, on camera). */
  approve?: string;
  /** `answer` is said after the tool answers; for a write held for the person's yes, `asking` is said instead, before it runs. */
  rehearsal?: { tool: string; args?: Record<string, unknown>; answer: string; asking?: string };
}

export interface AppPart {
  /** The connector id (catalog.ts). */
  app: string;
  shots: Shot[];
}

/** A plain OAuth 2 vendor, stood in for: its sign-in page (signIn), its token endpoint's path, and its API's answers by "METHOD /path". */
export interface StandinVendor {
  brand: string;
  signIn?: true;
  token?: string;
  /** How the token's scope is joined (Pinterest: ","). */
  sep?: string;
  api?: Record<string, unknown>;
}

export interface Board {
  id: string;
  vendor: string;
  /** What the vendor's review asks for, and where the video goes. */
  review: string;
  /** Whether the review form asks for a video (true), or a video is our evidence for the reviewer (false). */
  videoRequired: boolean;
  apps: AppPart[];
  /** The stand-ins a rehearsal of this board needs (rehearsal/standin.mjs): hosts, and MCP servers by host + path. */
  rehearsal?: {
    vendors: Record<string, "google-accounts" | "google-token" | "mcp" | StandinVendor>;
    mcp: Record<string, { name: string; tools: Array<{ name: string; description: string; inputSchema: Record<string, unknown> }>; results: Record<string, unknown> }>;
  };
}

const G = (s: string) => `https://www.googleapis.com/auth/${s}`;
const obj = (props: Record<string, string>, required: string[] = []) => ({
  type: "object", properties: Object.fromEntries(Object.entries(props).map(([k, type]) => [k, { type }])), required,
});

export const BOARDS: Board[] = [
  {
    id: "google",
    vendor: "Google",
    review: "Google Auth Platform → Verification centre. One video for the whole project: paste its unlisted YouTube link in the form. Show the sign-in page with the client ID in the address bar, then every scope in use.",
    videoRequired: true,
    apps: [
      {
        app: "gmail",
        shots: [
          {
            say: "search my gmail for the electricity bill",
            shows: "X0 Bot searches Gmail and reads the matching email, only because the person asked (gmail.readonly).",
            uses: [G("gmail.readonly")],
            rehearsal: { tool: "search_threads", args: { query: "electricity bill" }, answer: "Found it: “Your December electricity bill” from City Power, sent 2 December. $84.20 is due by 20 December." },
          },
          {
            say: "draft a reply to City Power asking for a paper copy of the bill",
            shows: "X0 Bot writes a draft in Gmail. It is not sent: the person sends it themselves from Gmail (gmail.compose).",
            uses: [G("gmail.compose")],
            approve: "Yes, do it",
            rehearsal: { tool: "create_draft", args: { to: ["billing@citypower.example"], subject: "Re: Your December electricity bill", body: "Hello, could you please post me a paper copy of the December bill? Thank you." }, asking: "Here's a draft to City Power asking for a paper copy of the December bill. Shall I put it in your Gmail drafts?", answer: "Your draft to City Power is in Gmail's Drafts, ready for you to read and send." },
          },
        ],
      },
      {
        app: "google-drive",
        shots: [
          { say: "find my lease agreement in google drive", shows: "X0 Bot searches the person's Drive and reads the file they asked about (drive.readonly).", uses: [G("drive.readonly")] },
          { say: "save these notes as a new file in my drive: call the landlord on monday", shows: "X0 Bot adds a new file the person asked for. With drive.file it can only touch files it made or the person picked (drive.file).", uses: [G("drive.file")], approve: "Yes, do it" },
        ],
      },
      {
        app: "google-slides",
        shots: [
          { say: "what's on the last slide of my quarterly review deck", shows: "X0 Bot opens the deck the person named and reads it (presentations).", uses: [G("presentations"), G("drive.file")] },
          { say: "add a slide at the end of the quarterly review deck titled Next steps", shows: "X0 Bot changes the deck only when asked, and asks first (presentations).", uses: [G("presentations")], approve: "Yes, do it" },
        ],
      },
      {
        app: "google-contacts",
        shots: [
          { say: "what's priya's phone number", shows: "X0 Bot looks the person up in Google Contacts to answer (contacts.readonly, userinfo.profile for whose contacts these are).", uses: [G("contacts.readonly"), G("userinfo.profile")] },
        ],
      },
      {
        app: "google-chat",
        shots: [
          { say: "what did the design team say in google chat today", shows: "X0 Bot lists the person's spaces and members, and reads the messages (chat.spaces.readonly, chat.memberships.readonly, chat.messages.readonly).", uses: [G("chat.spaces.readonly"), G("chat.memberships.readonly"), G("chat.messages.readonly")] },
          { say: "tell the design team in google chat that I'll join at 3", shows: "X0 Bot sends a message only after the person approves it (chat.messages.create).", uses: [G("chat.messages.create")], approve: "Yes, do it" },
        ],
      },
      {
        app: "google-meet",
        shots: [
          { say: "make a google meet link for my call with sam", shows: "X0 Bot creates a Meet space for the person (meetings.space.created).", uses: [G("meetings.space.created")], approve: "Yes, do it" },
          { say: "what was said in my last google meet call", shows: "X0 Bot reads the person's recent calls and their transcript (meetings.space.readonly).", uses: [G("meetings.space.readonly")] },
        ],
      },
      {
        app: "youtube-account",
        shots: [
          { say: "show my youtube playlists", shows: "X0 Bot reads the person's own playlists, likes and subscriptions (youtube).", uses: [G("youtube")] },
          { say: "add the first video in my liked videos to my Workout playlist", shows: "X0 Bot adds a video to a playlist only when asked, and asks first (youtube).", uses: [G("youtube")], approve: "Yes, do it" },
        ],
      },
      {
        app: "google-calendar",
        shots: [
          { say: "what's on my google calendar tomorrow", shows: "X0 Bot reads the person's events to answer (calendar.events).", uses: [G("calendar.events")] },
          { say: "add lunch with sam on friday at 1pm to my google calendar", shows: "X0 Bot adds the event after the person approves it (calendar.events).", uses: [G("calendar.events")], approve: "Yes, do it" },
        ],
      },
      {
        app: "google-docs",
        shots: [{ say: "write a google doc with my packing list for the trip: passport, charger, jacket", shows: "X0 Bot makes a new Doc from the person's words. drive.file reaches only files X0 Bot made (drive.file).", uses: [G("drive.file")], approve: "Yes, do it" }],
      },
      {
        app: "google-sheets",
        shots: [{ say: "start a google sheet for my expenses and add coffee 4 dollars", shows: "X0 Bot makes a Sheet and adds a row. drive.file reaches only files X0 Bot made (drive.file).", uses: [G("drive.file")], approve: "Yes, do it" }],
      },
      {
        app: "google-tasks",
        shots: [
          { say: "what's on my google tasks list", shows: "X0 Bot reads the person's to-do list (tasks).", uses: [G("tasks")] },
          { say: "add a task to renew my passport next monday", shows: "X0 Bot adds a task after the person approves it (tasks).", uses: [G("tasks")], approve: "Yes, do it" },
        ],
      },
      {
        app: "google-forms",
        shots: [{ say: "make a google form asking the team which day suits them for the offsite", shows: "X0 Bot makes a Form the person asked for. drive.file reaches only files X0 Bot made (drive.file).", uses: [G("drive.file")], approve: "Yes, do it" }],
      },
      {
        app: "google-classroom",
        shots: [{ say: "what homework is due this week in google classroom", shows: "X0 Bot reads the person's classes, their classwork and announcements, read-only (classroom.courses.readonly, classroom.coursework.me.readonly, classroom.announcements.readonly).", uses: [G("classroom.courses.readonly"), G("classroom.coursework.me.readonly"), G("classroom.announcements.readonly")] }],
      },
    ],
    rehearsal: {
      vendors: { "accounts.google.com": "google-accounts", "oauth2.googleapis.com": "google-token", "gmailmcp.googleapis.com": "mcp" },
      mcp: {
        "gmailmcp.googleapis.com/mcp/v1self": {
          name: "gmail",
          tools: [
            { name: "search_threads", description: "Search the user's Gmail threads with Gmail search syntax.", inputSchema: obj({ query: "string" }, ["query"]) },
            { name: "get_thread", description: "Get a Gmail thread with its messages.", inputSchema: obj({ threadId: "string" }, ["threadId"]) },
            { name: "create_draft", description: "Create a draft email.", inputSchema: { type: "object", properties: { to: { type: "array", items: { type: "string" } }, subject: { type: "string" }, body: { type: "string" } }, required: ["to", "subject", "body"] } },
          ],
          results: {
            search_threads: { threads: [{ id: "t-184c", subject: "Your December electricity bill", from: "City Power <billing@citypower.example>", date: "2026-12-02", snippet: "Amount due: $84.20 by 20 December. Account 4471-09." }] },
            get_thread: { id: "t-184c", messages: [{ from: "City Power <billing@citypower.example>", body: "Amount due: $84.20 by 20 December." }] },
            create_draft: { id: "r-77a1", message: { to: ["billing@citypower.example"], subject: "Re: Your December electricity bill" } },
          },
        },
      },
    },
  },
  {
    id: "slack",
    vendor: "Slack",
    review: "Slack Marketplace submission (api.slack.com/apps → your app → Manage distribution → Submit). Attach the video as the demo of how each scope is used.",
    videoRequired: false,
    apps: [{
      app: "slack",
      shots: [
        { say: "what did #marketing decide about the launch date in slack", shows: "X0 Bot searches and reads the channel the person named.", uses: ["search and read messages, channels and users"] },
        { say: "send a message in slack to #marketing: the deck is ready", shows: "X0 Bot posts only after the person approves the exact message.", uses: ["send messages as the user"], approve: "Yes, do it" },
      ],
    }],
  },
  {
    id: "zoom",
    vendor: "Zoom",
    review: "Zoom App Marketplace → your General app → Submit for review. The video goes with the scope descriptions and test steps.",
    videoRequired: false,
    apps: [{
      app: "zoom",
      shots: [
        { say: "what zoom meetings do I have tomorrow", shows: "X0 Bot reads the person's meetings.", uses: ["view meetings"] },
        { say: "schedule a zoom meeting called design review on thursday at 4pm", shows: "X0 Bot schedules it after the person approves.", uses: ["create and update meetings"], approve: "Yes, do it" },
        { say: "summarize the notes from my last zoom meeting", shows: "X0 Bot reads the meeting's recording notes and summary.", uses: ["view recordings and meeting summaries"] },
      ],
    }],
  },
  {
    id: "canva",
    vendor: "Canva",
    review: "Canva Developers → your integration (MCP switched on) → Submit for review.",
    videoRequired: false,
    apps: [{
      app: "canva",
      shots: [
        { say: "find my canva design called summer sale poster", shows: "X0 Bot searches the person's designs.", uses: ["read designs"] },
        { say: "make a canva instagram post announcing our open day on saturday", shows: "X0 Bot makes a new design from the brief, after the person approves.", uses: ["create designs"], approve: "Yes, do it" },
        { say: "export the summer sale poster from canva as a pdf", shows: "X0 Bot exports the design and gives the person the file.", uses: ["export designs"] },
      ],
    }],
  },
  {
    id: "figma",
    vendor: "Figma",
    review: "Figma developers → your OAuth app → Publish (public app review).",
    videoRequired: false,
    apps: [{
      app: "figma",
      shots: [
        { say: "what's the latest version of the onboarding file in figma", shows: "X0 Bot reads the file's details for the signed-in person (current_user:read, file_metadata:read).", uses: ["current_user:read", "file_metadata:read"] },
        { say: "what comments are open on the onboarding file in figma", shows: "X0 Bot reads the file's comments (file_comments:read).", uses: ["file_comments:read"] },
        { say: "comment on the onboarding file in figma: button colour approved", shows: "X0 Bot posts the comment after the person approves it (file_comments:write).", uses: ["file_comments:write"], approve: "Yes, do it" },
      ],
    }],
  },
  {
    id: "tiktok",
    vendor: "TikTok",
    review: "TikTok for Developers → your app → Submit for review. Upload the video in the app review form; it must show Login Kit and each scope.",
    videoRequired: true,
    apps: [{
      app: "tiktok",
      shots: [
        { say: "show my tiktok profile", shows: "X0 Bot reads the person's basic profile and their stats (user.info.basic, user.info.profile, user.info.stats).", uses: ["user.info.basic", "user.info.profile", "user.info.stats"] },
        { say: "how many views did my tiktok videos get this week", shows: "X0 Bot lists the person's own public videos with their views and likes (video.list).", uses: ["video.list"] },
      ],
    }],
  },
  {
    id: "pinterest",
    vendor: "Pinterest",
    review: "Pinterest developers → your app → Apply for Standard access. The form asks for a video of the sign-in and of the integration.",
    videoRequired: true,
    apps: [{
      app: "pinterest",
      shots: [
        {
          say: "list my pinterest boards", shows: "X0 Bot reads the person's account and boards (user_accounts:read, boards:read).", uses: ["user_accounts:read", "boards:read"],
          rehearsal: { tool: "list_boards", answer: "You have two boards: Kitchen ideas (42 pins) and Reading nook (17 pins)." },
        },
        {
          say: "show the pins on my kitchen ideas board", shows: "X0 Bot reads the pins on a board the person named (pins:read).", uses: ["pins:read"],
          rehearsal: { tool: "list_board_pins", args: { board_id: "b-kitchen" }, answer: "The newest pins on Kitchen ideas: open shelving in oak, a terracotta splashback, and brass cup handles." },
        },
        {
          say: "make a new pinterest board called garden plans", shows: "X0 Bot makes the board after the person approves (boards:write).", uses: ["boards:write"], approve: "Yes, do it",
          rehearsal: { tool: "create_board", args: { name: "Garden plans" }, asking: "I'll make a new board called Garden plans on your Pinterest. Shall I?", answer: "Garden plans is on your Pinterest now." },
        },
      ],
    }],
    rehearsal: {
      vendors: {
        "www.pinterest.com": { brand: "Pinterest", signIn: true },
        "api.pinterest.com": {
          brand: "Pinterest", token: "/v5/oauth/token", sep: ",",
          api: {
            "GET /v5/boards": { items: [{ id: "b-kitchen", name: "Kitchen ideas", description: "", pin_count: 42 }, { id: "b-nook", name: "Reading nook", description: "", pin_count: 17 }] },
            "GET /v5/boards/{id}/pins": { items: [{ id: "p1", title: "Open shelving in oak" }, { id: "p2", title: "Terracotta splashback" }, { id: "p3", title: "Brass cup handles" }] },
            "POST /v5/boards": { id: "b-garden", name: "Garden plans" },
          },
        },
      },
      mcp: {},
    },
  },
  {
    id: "dropbox",
    vendor: "Dropbox",
    review: "Dropbox App Console → your app → Apply for production.",
    videoRequired: false,
    apps: [{
      app: "dropbox",
      shots: [
        { say: "find the tax return pdf in my dropbox", shows: "X0 Bot searches the person's Dropbox and reads the file.", uses: ["read file names and contents"] },
        { say: "make a share link for the tax return in dropbox", shows: "X0 Bot shares only after the person approves.", uses: ["share files"], approve: "Yes, do it" },
      ],
    }],
  },
  {
    id: "docusign",
    vendor: "DocuSign",
    review: "DocuSign developer account → Go-Live review, then the MCP allow-list form.",
    videoRequired: false,
    apps: [{
      app: "docusign",
      shots: [
        { say: "who still has to sign the rental agreement in docusign", shows: "X0 Bot reads the person's envelopes and their status.", uses: ["read envelopes and their status"] },
        { say: "send the nda template in docusign to sam@example.com", shows: "X0 Bot sends the envelope only after the person approves.", uses: ["send envelopes"], approve: "Yes, do it" },
      ],
    }],
  },
  {
    id: "hubspot",
    vendor: "HubSpot",
    review: "HubSpot developer account → your MCP connector → listing / review, as HubSpot support directs.",
    videoRequired: false,
    apps: [{
      app: "hubspot",
      shots: [
        { say: "what's the latest on the acme deal in hubspot", shows: "X0 Bot reads the deal and its contacts.", uses: ["read contacts, companies and deals"] },
        { say: "move the acme deal in hubspot to closed won", shows: "X0 Bot updates the deal after the person approves.", uses: ["update deals"], approve: "Yes, do it" },
      ],
    }],
  },
  {
    id: "salesforce",
    vendor: "Salesforce",
    review: "Salesforce AppExchange security review (Partner Community → Publishing → Security review).",
    videoRequired: false,
    apps: [{
      app: "salesforce",
      shots: [
        { say: "find the acme account in salesforce", shows: "X0 Bot searches the person's records (api).", uses: ["api", "refresh_token"] },
        { say: "add a lead in salesforce: jane doe from globex", shows: "X0 Bot adds the lead after the person approves (api).", uses: ["api"], approve: "Yes, do it" },
      ],
    }],
  },
  {
    id: "spotify",
    vendor: "Spotify",
    review: "Spotify Developer Dashboard → your app → Extension request (quota extension / Business tier).",
    videoRequired: false,
    apps: [{
      app: "spotify",
      shots: [
        { say: "what's playing on my spotify", shows: "X0 Bot reads what is playing now (user-read-currently-playing).", uses: ["user-read-currently-playing"] },
        { say: "what did I listen to on spotify this morning", shows: "X0 Bot reads the person's recent plays (user-read-recently-played).", uses: ["user-read-recently-played"] },
        { say: "show my spotify playlists", shows: "X0 Bot reads the person's own playlists, private ones included (playlist-read-private).", uses: ["playlist-read-private"] },
        { say: "queue bohemian rhapsody on spotify", shows: "X0 Bot adds the song to the queue after the person approves (user-modify-playback-state).", uses: ["user-modify-playback-state"], approve: "Yes, do it" },
      ],
    }],
  },
  {
    id: "reddit",
    vendor: "Reddit",
    review: "Reddit's API access request form, then their commercial agreement.",
    videoRequired: false,
    apps: [{
      app: "reddit",
      shots: [
        { say: "what are people on reddit saying about the new pixel phone", shows: "X0 Bot searches Reddit for the person (read, identity).", uses: ["read", "identity"] },
        { say: "which subreddits am I in on reddit", shows: "X0 Bot lists the person's subreddits (mysubreddits).", uses: ["mysubreddits"] },
        { say: "post on reddit in r/test: hello from X0 Bot", shows: "X0 Bot posts only after the person approves the exact post (submit).", uses: ["submit"], approve: "Yes, do it" },
      ],
    }],
  },
];

export const board = (id: string): Board | undefined => BOARDS.find((b) => b.id === id);
