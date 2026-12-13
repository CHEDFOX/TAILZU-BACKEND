/**
 * GOOGLE APPS WITH NO MCP SERVER AND NO NATIVE CODE OF OURS: Meet and the
 * person's own YouTube account (playlists, likes, subscriptions). They sign
 * in with the same Google web client as the native apps (google/oauth.ts),
 * so CONNECTOR_API_CLIENTS gives them GOOGLE_CONNECT_CLIENT_ID / _SECRET.
 *
 * No revokeUrl, on purpose: Google keeps ONE grant per person and client
 * (include_granted_scopes), so revoking here would end Calendar, Docs and
 * the rest too. A disconnect forgets the token; the grant ends when the last
 * Google app is disconnected (revokeGoogleAccess).
 */
import type { ApiOAuth, ApiSpec } from "../spec.js";

const oauth = (scopes: string[]): ApiOAuth => ({
  authorizeUrl: "https://accounts.google.com/o/oauth2/v2/auth",
  tokenUrl: "https://oauth2.googleapis.com/token",
  tokenAuth: "body",
  pkce: true,
  scopes,
  extraAuthParams: { access_type: "offline", prompt: "consent", include_granted_scopes: "true" },
});

export const GOOGLE_MEET: ApiSpec = {
  id: "google-meet", app: "Google Meet", base: "https://meet.googleapis.com/v2",
  // Both sensitive, neither restricted: Google's verification, no CASA.
  oauth: oauth(["https://www.googleapis.com/auth/meetings.space.created", "https://www.googleapis.com/auth/meetings.space.readonly"]),
  tools: [
    {
      name: "create_meeting", risk: "write", verb: "create", method: "POST", path: "/spaces",
      description: "Make a new Google Meet link for the person to share.",
      keep: ["meetingUri", "meetingCode"],
    },
    {
      name: "list_meetings", risk: "read", verb: "read", method: "GET", path: "/conferenceRecords",
      description: "List the person's recent Google Meet calls (when they started and ended), each with its id.",
      query: { pageSize: "10" },
      keep: ["conferenceRecords", "name", "startTime", "endTime", "space"],
    },
    {
      name: "list_transcripts", risk: "read", verb: "read", method: "GET", path: "/conferenceRecords/{record_id}/transcripts",
      description: "The transcripts of one Google Meet call (Workspace plans that record them), by the call's id from list_meetings, e.g. \"abc-123\".",
      params: [{ name: "record_id", in: "path", type: "string", required: true, description: "The part after conferenceRecords/." }],
      keep: ["transcripts", "name", "state", "docsDestination", "exportUri"],
    },
  ],
};

export const YOUTUBE_ACCOUNT: ApiSpec = {
  id: "youtube-account", app: "YouTube", base: "https://www.googleapis.com/youtube/v3",
  // Sensitive, not restricted. The quota (10,000 units a day for the whole project) is shared by every person: reads only cost 1.
  // Its own grant, not added to the one Calendar and Docs share (no include_granted_scopes): their tokens never carry YouTube.
  oauth: { ...oauth(["https://www.googleapis.com/auth/youtube"]), extraAuthParams: { access_type: "offline", prompt: "consent" } },
  tools: [
    {
      name: "list_my_playlists", risk: "read", verb: "read", method: "GET", path: "/playlists",
      description: "List the person's own YouTube (and YouTube Music) playlists, with their ids.",
      query: { part: "snippet,contentDetails", mine: "true", maxResults: "25" },
      keep: ["items", "id", "snippet", "title", "contentDetails", "itemCount"],
    },
    {
      name: "list_playlist", risk: "read", verb: "read", method: "GET", path: "/playlistItems",
      description: "List the videos in one of the person's playlists, by its id from list_my_playlists.",
      params: [{ name: "playlist_id", in: "query", type: "string", required: true, as: "playlistId" }],
      query: { part: "snippet", maxResults: "25" },
      keep: ["items", "snippet", "title", "resourceId", "videoId", "videoOwnerChannelTitle"],
    },
    {
      name: "list_liked_videos", risk: "read", verb: "read", method: "GET", path: "/videos",
      description: "List the videos the person liked on YouTube.",
      query: { part: "snippet", myRating: "like", maxResults: "25" },
      keep: ["items", "id", "snippet", "title", "channelTitle"],
    },
    {
      name: "list_subscriptions", risk: "read", verb: "read", method: "GET", path: "/subscriptions",
      description: "List the YouTube channels the person subscribes to.",
      query: { part: "snippet", mine: "true", maxResults: "50" },
      keep: ["items", "snippet", "title", "resourceId", "channelId"],
    },
    {
      name: "add_to_playlist", risk: "write", verb: "append", method: "POST", path: "/playlistItems",
      description: "Add a video to one of the person's YouTube playlists: the playlist's id and the video's id.",
      params: [
        { name: "playlist_id", in: "body", type: "string", required: true, as: "snippet.playlistId" },
        { name: "video_id", in: "body", type: "string", required: true, as: "snippet.resourceId.videoId" },
      ],
      query: { part: "snippet" },
      body: { snippet: { resourceId: { kind: "youtube#video" } } },
      keep: ["id"],
    },
  ],
};

export const GOOGLE: ApiSpec[] = [GOOGLE_MEET, YOUTUBE_ACCOUNT];
