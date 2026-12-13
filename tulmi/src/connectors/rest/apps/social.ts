/**
 * SOCIAL AND MEDIA APPS WITH A PER-PERSON API AND NO MCP SERVER WE CAN USE:
 * LinkedIn, TikTok, Reddit, Pinterest, Twitch, Discord and Spotify. Each with
 * the few calls its self-serve access allows; every vendor's review and tier
 * is in docs/connectors-top100.md.
 */
import type { ApiSpec } from "../spec.js";

export const LINKEDIN: ApiSpec = {
  id: "linkedin", app: "LinkedIn", base: "https://api.linkedin.com",
  // Self-serve products only: Sign In with LinkedIn (openid profile email) and Share on LinkedIn (w_member_social).
  // Tokens last 60 days and refresh tokens are for partners only: the person signs in again after that.
  oauth: {
    authorizeUrl: "https://www.linkedin.com/oauth/v2/authorization",
    tokenUrl: "https://www.linkedin.com/oauth/v2/accessToken",
    tokenAuth: "body", pkce: false,
    scopes: ["openid", "profile", "w_member_social"],
  },
  // The Posts API is versioned by month (YYYYMM); a version is served for about a year.
  headers: { "linkedin-version": "202611", "x-restli-protocol-version": "2.0.0" },
  account: { url: "https://api.linkedin.com/v2/userinfo", fields: { sub: "sub" } },
  tools: [
    {
      name: "get_profile", risk: "read", verb: "read", method: "GET", path: "/v2/userinfo",
      description: "The person's own LinkedIn name and photo.",
      keep: ["name", "given_name", "family_name", "picture"],
    },
    {
      name: "create_post", risk: "send", verb: "send", method: "POST", path: "/rest/posts",
      description: "Post to the person's LinkedIn feed, as them, for everyone (PUBLIC) or their connections (CONNECTIONS).",
      params: [
        { name: "text", in: "body", type: "string", required: true, as: "commentary", max: 3000 },
        { name: "visibility", in: "body", type: "string", enum: ["PUBLIC", "CONNECTIONS"] },
      ],
      body: {
        author: "urn:li:person:{account.sub}", visibility: "PUBLIC", lifecycleState: "PUBLISHED", isReshareDisabledByAuthor: false,
        distribution: { feedDistribution: "MAIN_FEED", targetEntities: [], thirdPartyDistributionChannels: [] },
      },
    },
  ],
};

export const TIKTOK: ApiSpec = {
  id: "tiktok", app: "TikTok", base: "https://open.tiktokapis.com/v2",
  oauth: {
    authorizeUrl: "https://www.tiktok.com/v2/auth/authorize/",
    tokenUrl: "https://open.tiktokapis.com/v2/oauth/token/",
    tokenAuth: "body", pkce: false, clientIdParam: "client_key", scopeSeparator: ",",
    scopes: ["user.info.basic", "user.info.profile", "user.info.stats", "video.list"],
    revokeUrl: "https://open.tiktokapis.com/v2/oauth/revoke/",
  },
  tools: [
    {
      name: "get_profile", risk: "read", verb: "read", method: "GET", path: "/user/info/",
      description: "The person's own TikTok profile: name, bio, followers, likes and video count.",
      query: { fields: "display_name,username,bio_description,follower_count,following_count,likes_count,video_count,profile_deep_link" },
      keep: ["data", "user", "display_name", "username", "bio_description", "follower_count", "following_count", "likes_count", "video_count", "profile_deep_link"],
    },
    {
      name: "list_my_videos", risk: "read", verb: "read", method: "POST", path: "/video/list/",
      description: "List the person's own TikTok videos, newest first, with views and likes.",
      params: [{ name: "max_count", in: "body", type: "integer", description: "At most 20." }],
      query: { fields: "id,title,video_description,create_time,share_url,view_count,like_count" },
      body: { max_count: 10 },
      keep: ["data", "videos", "id", "title", "video_description", "create_time", "share_url", "view_count", "like_count"],
    },
  ],
};

export const REDDIT: ApiSpec = {
  id: "reddit", app: "Reddit", base: "https://oauth.reddit.com",
  // New access needs approval under Reddit's Responsible Builder Policy; commercial use a separate agreement.
  oauth: {
    authorizeUrl: "https://www.reddit.com/api/v1/authorize",
    tokenUrl: "https://www.reddit.com/api/v1/access_token",
    tokenAuth: "basic", pkce: false,
    scopes: ["identity", "mysubreddits", "read", "submit"],
    extraAuthParams: { duration: "permanent" },
    revokeUrl: "https://www.reddit.com/api/v1/revoke_token",
  },
  // Reddit refuses calls without a descriptive User-Agent.
  headers: { "user-agent": "web:com.x0bot.assistant:1.0 (by /u/x0bot)" },
  tools: [
    {
      name: "search_reddit", risk: "read", verb: "read", method: "GET", path: "/search",
      description: "Search Reddit posts by words, best first.",
      params: [
        { name: "query", in: "query", type: "string", required: true, as: "q", max: 300 },
        { name: "sort", in: "query", type: "string", enum: ["relevance", "top", "new", "comments"] },
      ],
      query: { limit: "10", raw_json: "1" },
      keep: ["data", "children", "title", "subreddit", "permalink", "score", "num_comments"],
    },
    {
      name: "list_my_subreddits", risk: "read", verb: "read", method: "GET", path: "/subreddits/mine/subscriber",
      description: "List the subreddits the person has joined.",
      query: { limit: "50" },
      keep: ["data", "children", "display_name", "title"],
    },
    {
      name: "submit_post", risk: "send", verb: "send", method: "POST", path: "/api/submit", form: true,
      description: "Post to a subreddit as the person: a text post (text) or a link (url).",
      params: [
        { name: "subreddit", in: "body", type: "string", required: true, as: "sr", max: 50 },
        { name: "title", in: "body", type: "string", required: true, max: 300 },
        { name: "kind", in: "body", type: "string", required: true, enum: ["self", "link"] },
        { name: "text", in: "body", type: "string", max: 10000 },
        { name: "url", in: "body", type: "string", max: 2000 },
      ],
      body: { api_type: "json" },
      keep: ["json", "data", "url", "errors"],
    },
  ],
};

export const PINTEREST: ApiSpec = {
  id: "pinterest", app: "Pinterest", base: "https://api.pinterest.com/v5",
  oauth: {
    authorizeUrl: "https://www.pinterest.com/oauth/",
    tokenUrl: "https://api.pinterest.com/v5/oauth/token",
    tokenAuth: "basic", pkce: false, scopeSeparator: ",",
    // No pins:write: no tool here saves or makes a pin, and a reviewer refuses a permission that is never used.
    scopes: ["user_accounts:read", "boards:read", "pins:read", "boards:write"],
  },
  tools: [
    {
      name: "list_boards", risk: "read", verb: "read", method: "GET", path: "/boards",
      description: "List the person's Pinterest boards with their ids.",
      query: { page_size: "25" },
      keep: ["items", "id", "name", "description", "pin_count"],
    },
    {
      name: "list_board_pins", risk: "read", verb: "read", method: "GET", path: "/boards/{board_id}/pins",
      description: "List the pins on one of the person's boards, by its id from list_boards.",
      params: [{ name: "board_id", in: "path", type: "string", required: true }],
      query: { page_size: "25" },
      keep: ["items", "id", "title", "description", "link"],
    },
    {
      name: "search_my_pins", risk: "read", verb: "read", method: "GET", path: "/search/pins",
      description: "Search the person's own saved pins by words.",
      params: [{ name: "query", in: "query", type: "string", required: true, max: 200 }],
      keep: ["items", "id", "title", "description", "board_id", "link"],
    },
    {
      name: "create_board", risk: "write", verb: "create", method: "POST", path: "/boards",
      description: "Make a new Pinterest board.",
      params: [
        { name: "name", in: "body", type: "string", required: true, max: 180 },
        { name: "description", in: "body", type: "string", max: 500 },
      ],
      body: { privacy: "SECRET" },
      keep: ["id", "name"],
    },
  ],
};

export const TWITCH: ApiSpec = {
  id: "twitch", app: "Twitch", base: "https://api.twitch.tv/helix",
  oauth: {
    authorizeUrl: "https://id.twitch.tv/oauth2/authorize",
    tokenUrl: "https://id.twitch.tv/oauth2/token",
    tokenAuth: "body", pkce: false,
    scopes: ["user:read:follows"],
    revokeUrl: "https://id.twitch.tv/oauth2/revoke",
  },
  clientIdHeader: "client-id",
  account: { url: "https://api.twitch.tv/helix/users", fields: { id: "data.0.id" } },
  tools: [
    {
      name: "live_now", risk: "read", verb: "read", method: "GET", path: "/streams/followed",
      description: "Which channels the person follows on Twitch are live right now, and what they are streaming.",
      query: { user_id: "{account.id}", first: "20" },
      keep: ["data", "user_name", "game_name", "title", "viewer_count", "started_at"],
    },
    {
      name: "list_followed", risk: "read", verb: "read", method: "GET", path: "/channels/followed",
      description: "List the Twitch channels the person follows.",
      query: { user_id: "{account.id}", first: "50" },
      keep: ["data", "broadcaster_id", "broadcaster_name", "followed_at", "total"],
    },
    {
      name: "search_channels", risk: "read", verb: "read", method: "GET", path: "/search/channels",
      description: "Find Twitch channels by name or game.",
      params: [
        { name: "query", in: "query", type: "string", required: true, max: 100 },
        { name: "live_only", in: "query", type: "boolean" },
      ],
      keep: ["data", "id", "display_name", "game_name", "is_live", "title"],
    },
  ],
};

export const DISCORD: ApiSpec = {
  id: "discord", app: "Discord", base: "https://discord.com/api/v10",
  // The user-token API cannot read or send messages (that needs a bot in each server): servers and profile only.
  oauth: {
    authorizeUrl: "https://discord.com/oauth2/authorize",
    tokenUrl: "https://discord.com/api/oauth2/token",
    tokenAuth: "basic", pkce: true,
    scopes: ["identify", "guilds"],
    extraAuthParams: { prompt: "consent" },
    revokeUrl: "https://discord.com/api/oauth2/token/revoke",
  },
  tools: [
    {
      name: "get_profile", risk: "read", verb: "read", method: "GET", path: "/users/@me",
      description: "The person's own Discord name.",
      keep: ["username", "global_name"],
    },
    {
      name: "list_servers", risk: "read", verb: "read", method: "GET", path: "/users/@me/guilds",
      description: "List the Discord servers the person is in, with member counts.",
      query: { with_counts: "true" },
      keep: ["id", "name", "owner", "approximate_member_count", "approximate_presence_count"],
    },
  ],
};

export const SPOTIFY: ApiSpec = {
  id: "spotify", app: "Spotify", base: "https://api.spotify.com/v1",
  // Since 2026-12-08: "Personal" (5 people, owner needs Premium) until Spotify's "Business" tier (a registered company, KYB).
  oauth: {
    authorizeUrl: "https://accounts.spotify.com/authorize",
    tokenUrl: "https://accounts.spotify.com/api/token",
    tokenAuth: "basic", pkce: true,
    scopes: ["user-read-currently-playing", "user-read-recently-played", "playlist-read-private", "user-modify-playback-state"],
  },
  tools: [
    {
      name: "search_music", risk: "read", verb: "read", method: "GET", path: "/search",
      description: "Search Spotify for songs, artists, albums or playlists. Each comes back with its uri.",
      params: [
        { name: "query", in: "query", type: "string", required: true, as: "q", max: 200 },
        { name: "type", in: "query", type: "string", enum: ["track", "artist", "album", "playlist"] },
      ],
      query: { type: "track", limit: "5" },
      keep: ["tracks", "artists", "albums", "playlists", "items", "name", "uri"],
    },
    {
      name: "now_playing", risk: "read", verb: "read", method: "GET", path: "/me/player/currently-playing",
      description: "What the person is listening to on Spotify right now.",
      keep: ["is_playing", "item", "name", "uri", "artists", "album"],
    },
    {
      name: "recently_played", risk: "read", verb: "read", method: "GET", path: "/me/player/recently-played",
      description: "The songs the person played last on Spotify.",
      query: { limit: "15" },
      keep: ["items", "played_at", "track", "name", "uri", "artists"],
    },
    {
      name: "list_my_playlists", risk: "read", verb: "read", method: "GET", path: "/me/playlists",
      description: "List the person's Spotify playlists.",
      query: { limit: "30" },
      keep: ["items", "id", "name", "uri", "owner", "display_name"],
    },
    {
      name: "add_to_queue", risk: "write", verb: "append", method: "POST", path: "/me/player/queue",
      description: "Queue a song next on the person's playing Spotify (Premium), by its uri from search_music.",
      params: [{ name: "uri", in: "query", type: "string", required: true, max: 100 }],
    },
  ],
};

export const SOCIAL: ApiSpec[] = [LINKEDIN, TIKTOK, REDDIT, PINTEREST, TWITCH, DISCORD, SPOTIFY];
