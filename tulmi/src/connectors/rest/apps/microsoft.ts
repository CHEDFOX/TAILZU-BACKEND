/**
 * MICROSOFT 365, through Microsoft Graph, for personal and work/school accounts.
 *
 * Microsoft has no MCP server a consumer app can use: Work IQ MCP and the
 * Enterprise MCP server are work/school only, need admin consent and a
 * Copilot licence. So each app is Graph with ONE Entra app registration of
 * ours (multitenant + personal accounts, authority /common), each Tailzu app
 * asking only its own delegated scopes. Docs: https://learn.microsoft.com/graph/auth-v2-user
 *
 * Teams chat is work/school only: Graph's chat APIs answer "Not supported"
 * for personal accounts, and many tenants require an admin to consent.
 */
import type { ApiOAuth, ApiSpec } from "../spec.js";

const GRAPH = "https://graph.microsoft.com/v1.0";

const oauth = (scopes: string[]): ApiOAuth => ({
  authorizeUrl: "https://login.microsoftonline.com/common/oauth2/v2.0/authorize",
  tokenUrl: "https://login.microsoftonline.com/common/oauth2/v2.0/token",
  tokenAuth: "body",
  pkce: true,
  // offline_access is what brings a refresh token; Graph reports the granted scopes without it and without openid.
  scopes: ["offline_access", "User.Read", ...scopes],
  extraAuthParams: { response_mode: "query", prompt: "select_account" },
});

/** Graph leaves offline_access and openid out of the granted list it returns, so only the resource scopes are checked. */
const ZONE = { name: "time_zone", in: "body" as const, type: "string" as const, description: "IANA or Windows zone name, e.g. \"Asia/Kolkata\". Default UTC." };

export const OUTLOOK_MAIL: ApiSpec = {
  id: "outlook-mail", app: "Outlook", base: GRAPH,
  oauth: oauth(["Mail.ReadWrite", "Mail.Send"]),
  tools: [
    {
      name: "search_mail", risk: "read", verb: "read", method: "GET", path: "/me/messages",
      description: "Search the person's Outlook mail by words (sender, subject, body). Newest first; each comes back with its id.",
      params: [
        { name: "query", in: "query", type: "string", as: "$search", description: "Words to look for, e.g. \"invoice from:amazon\"." },
        { name: "top", in: "query", type: "integer", as: "$top", description: "How many, at most 25." },
      ],
      query: { $select: "id,subject,from,receivedDateTime,bodyPreview,isRead,webLink" },
      keep: ["value", "id", "subject", "from", "emailAddress", "name", "address", "receivedDateTime", "bodyPreview", "isRead", "webLink"],
    },
    {
      name: "read_mail", risk: "read", verb: "read", method: "GET", path: "/me/messages/{message_id}",
      description: "Read one Outlook email in full, by its id from search_mail.",
      params: [{ name: "message_id", in: "path", type: "string", required: true }],
      query: { $select: "subject,from,toRecipients,ccRecipients,receivedDateTime,body,hasAttachments,webLink" },
      keep: ["subject", "from", "toRecipients", "ccRecipients", "emailAddress", "name", "address", "receivedDateTime", "body", "content", "hasAttachments", "webLink"],
      notFound: "I couldn't find that email in Outlook.",
    },
    {
      name: "draft_mail", risk: "write", verb: "create", method: "POST", path: "/me/messages",
      description: "Save an email as a draft in Outlook, for the person to look over and send.",
      params: [
        { name: "to", in: "body", type: "array", each: "emailAddress.address", as: "toRecipients", description: "Email addresses the person gave." },
        { name: "subject", in: "body", type: "string", required: true, max: 255 },
        { name: "text", in: "body", type: "string", required: true, as: "body.content", max: 20000 },
      ],
      body: { body: { contentType: "Text" } },
      keep: ["id", "webLink"],
    },
    {
      name: "send_mail", risk: "send", verb: "send", method: "POST", path: "/me/sendMail",
      description: "Send an email from the person's Outlook to addresses they gave.",
      params: [
        { name: "to", in: "body", type: "array", required: true, each: "emailAddress.address", as: "message.toRecipients", description: "Email addresses the person gave." },
        { name: "subject", in: "body", type: "string", required: true, as: "message.subject", max: 255 },
        { name: "text", in: "body", type: "string", required: true, as: "message.body.content", max: 20000 },
      ],
      body: { message: { body: { contentType: "Text" } }, saveToSentItems: true },
    },
  ],
};

export const OUTLOOK_CALENDAR: ApiSpec = {
  id: "outlook-calendar", app: "Outlook Calendar", base: GRAPH,
  oauth: oauth(["Calendars.ReadWrite"]),
  tools: [
    {
      name: "list_events", risk: "read", verb: "read", method: "GET", path: "/me/calendarView",
      description: "List the person's Outlook Calendar events between two times (ISO 8601, e.g. 2026-12-14T00:00:00). Each comes back with its id.",
      params: [
        { name: "start", in: "query", type: "string", required: true, as: "startDateTime" },
        { name: "end", in: "query", type: "string", required: true, as: "endDateTime" },
      ],
      query: { $select: "id,subject,start,end,location,attendees,webLink,onlineMeeting", $orderby: "start/dateTime", $top: "25" },
      keep: ["value", "id", "subject", "start", "end", "dateTime", "timeZone", "location", "displayName", "attendees", "emailAddress", "name", "address", "webLink", "onlineMeeting", "joinUrl"],
    },
    {
      name: "create_event", risk: "write", verb: "create", method: "POST", path: "/me/events",
      description: "Add an event to the person's Outlook Calendar. Times are local ISO 8601 (2026-12-14T16:00:00) in time_zone. Guests get an invitation.",
      params: [
        { name: "subject", in: "body", type: "string", required: true, max: 255 },
        { name: "start", in: "body", type: "string", required: true, as: "start.dateTime" },
        { name: "end", in: "body", type: "string", required: true, as: "end.dateTime" },
        { ...ZONE, as: ["start.timeZone", "end.timeZone"] },
        { name: "location", in: "body", type: "string", as: "location.displayName" },
        { name: "guests", in: "body", type: "array", each: "emailAddress.address", as: "attendees", description: "Email addresses the person gave." },
      ],
      body: { start: { timeZone: "UTC" }, end: { timeZone: "UTC" } },
      keep: ["id", "subject", "start", "end", "dateTime", "timeZone", "webLink"],
    },
    {
      name: "move_event", risk: "write", verb: "move", method: "PATCH", path: "/me/events/{event_id}",
      description: "Move or rename an Outlook Calendar event, by its id from list_events.",
      params: [
        { name: "event_id", in: "path", type: "string", required: true },
        { name: "subject", in: "body", type: "string", max: 255 },
        { name: "start", in: "body", type: "string", as: "start.dateTime" },
        { name: "end", in: "body", type: "string", as: "end.dateTime" },
        { ...ZONE, as: ["start.timeZone", "end.timeZone"] },
      ],
      keep: ["id", "subject", "start", "end", "dateTime", "timeZone"],
      notFound: "I couldn't find that event in Outlook Calendar.",
    },
    {
      name: "delete_event", risk: "destructive", verb: "delete", method: "DELETE", path: "/me/events/{event_id}",
      description: "Delete an Outlook Calendar event, by its id from list_events.",
      params: [{ name: "event_id", in: "path", type: "string", required: true }],
      notFound: "I couldn't find that event in Outlook Calendar.",
    },
  ],
};

const DRIVE_ITEM = ["value", "id", "name", "webUrl", "lastModifiedDateTime", "size", "file", "mimeType", "folder", "childCount", "parentReference", "path"];

export const ONEDRIVE: ApiSpec = {
  id: "onedrive", app: "OneDrive", base: GRAPH,
  oauth: oauth(["Files.ReadWrite"]),
  tools: [
    {
      name: "search_files", risk: "read", verb: "read", method: "GET", path: "/me/drive/root/search(q='{query}')",
      description: "Find files and folders in the person's OneDrive (Word, Excel, PowerPoint, PDFs, photos) by name or content.",
      params: [{ name: "query", in: "path", type: "string", required: true, max: 200 }],
      query: { $top: "20" },
      keep: DRIVE_ITEM,
    },
    {
      name: "list_folder", risk: "read", verb: "read", method: "GET", path: "/me/drive/items/{item_id}/children",
      description: "List what is in a OneDrive folder, by its id (\"root\" for the top).",
      params: [{ name: "item_id", in: "path", type: "string", required: true }],
      keep: DRIVE_ITEM,
    },
    {
      name: "list_sheets", risk: "read", verb: "read", method: "GET", path: "/me/drive/items/{item_id}/workbook/worksheets",
      description: "List the sheets of an Excel workbook in OneDrive, by the file's id.",
      params: [{ name: "item_id", in: "path", type: "string", required: true }],
      keep: ["value", "id", "name", "position"],
    },
    {
      name: "read_cells", risk: "read", verb: "read", method: "GET", path: "/me/drive/items/{item_id}/workbook/worksheets/{sheet}/range(address='{range}')",
      description: "Read cells from an Excel workbook in OneDrive: the file's id, the sheet's name and a range like A1:D20.",
      params: [
        { name: "item_id", in: "path", type: "string", required: true },
        { name: "sheet", in: "path", type: "string", required: true },
        { name: "range", in: "path", type: "string", required: true, max: 40 },
      ],
      keep: ["address", "values", "text"],
    },
  ],
};

export const MICROSOFT_TODO: ApiSpec = {
  id: "microsoft-to-do", app: "Microsoft To Do", base: GRAPH,
  oauth: oauth(["Tasks.ReadWrite"]),
  tools: [
    {
      name: "list_lists", risk: "read", verb: "read", method: "GET", path: "/me/todo/lists",
      description: "List the person's Microsoft To Do lists with their ids (\"Tasks\" is the default one).",
      keep: ["value", "id", "displayName", "wellknownListName"],
    },
    {
      name: "list_tasks", risk: "read", verb: "read", method: "GET", path: "/me/todo/lists/{list_id}/tasks",
      description: "List the open tasks in a Microsoft To Do list, by the list's id from list_lists.",
      params: [{ name: "list_id", in: "path", type: "string", required: true }],
      query: { $filter: "status ne 'completed'", $top: "50" },
      keep: ["value", "id", "title", "status", "importance", "dueDateTime", "dateTime", "timeZone"],
    },
    {
      name: "add_task", risk: "write", verb: "create", method: "POST", path: "/me/todo/lists/{list_id}/tasks",
      description: "Add a task to a Microsoft To Do list, with a due time if they gave one (local ISO 8601 in time_zone).",
      params: [
        { name: "list_id", in: "path", type: "string", required: true },
        { name: "title", in: "body", type: "string", required: true, max: 255 },
        { name: "due", in: "body", type: "string", as: "dueDateTime.dateTime" },
        { ...ZONE, as: "dueDateTime.timeZone" },
        { name: "notes", in: "body", type: "string", as: "body.content", max: 4000 },
      ],
      keep: ["id", "title", "dueDateTime", "dateTime"],
    },
    {
      name: "complete_task", risk: "write", verb: "complete", method: "PATCH", path: "/me/todo/lists/{list_id}/tasks/{task_id}",
      description: "Tick off a Microsoft To Do task, by its id from list_tasks.",
      params: [
        { name: "list_id", in: "path", type: "string", required: true },
        { name: "task_id", in: "path", type: "string", required: true },
      ],
      body: { status: "completed" },
      keep: ["id", "title", "status"],
      notFound: "I couldn't find that task in Microsoft To Do.",
    },
  ],
};

export const ONENOTE: ApiSpec = {
  id: "onenote", app: "OneNote", base: GRAPH,
  oauth: oauth(["Notes.ReadWrite"]),
  tools: [
    {
      name: "list_sections", risk: "read", verb: "read", method: "GET", path: "/me/onenote/sections",
      description: "List the sections of the person's OneNote notebooks, with their ids.",
      keep: ["value", "id", "displayName", "parentNotebook"],
    },
    {
      name: "find_pages", risk: "read", verb: "read", method: "GET", path: "/me/onenote/pages",
      description: "List the person's most recent OneNote pages, with their titles and ids.",
      query: { $top: "20", $orderby: "lastModifiedDateTime desc", $select: "id,title,lastModifiedDateTime,parentSection,links" },
      keep: ["value", "id", "title", "lastModifiedDateTime", "parentSection", "displayName"],
    },
    {
      name: "read_page", risk: "read", verb: "read", method: "GET", path: "/me/onenote/pages/{page_id}/content",
      description: "Read a OneNote page, by its id from find_pages.",
      params: [{ name: "page_id", in: "path", type: "string", required: true }],
      notFound: "I couldn't find that page in OneNote.",
    },
  ],
};

export const TEAMS: ApiSpec = {
  id: "microsoft-teams", app: "Microsoft Teams", base: GRAPH,
  oauth: oauth(["Chat.ReadWrite"]),
  tools: [
    {
      name: "list_chats", risk: "read", verb: "read", method: "GET", path: "/me/chats",
      description: "List the person's recent Teams chats with their ids, topics and last message (work or school accounts).",
      query: { $expand: "lastMessagePreview", $orderby: "lastMessagePreview/createdDateTime desc", $top: "20" },
      keep: ["value", "id", "topic", "chatType", "lastMessagePreview", "body", "content", "from", "user", "displayName", "webUrl"],
    },
    {
      name: "read_chat", risk: "read", verb: "read", method: "GET", path: "/me/chats/{chat_id}/messages",
      description: "Read the latest messages of one Teams chat, by its id from list_chats.",
      params: [{ name: "chat_id", in: "path", type: "string", required: true }],
      query: { $top: "20" },
      keep: ["value", "createdDateTime", "from", "user", "displayName", "body", "content"],
    },
    {
      name: "send_chat_message", risk: "send", verb: "send", method: "POST", path: "/chats/{chat_id}/messages",
      description: "Send a message in one of the person's Teams chats, by the chat's id from list_chats.",
      params: [
        { name: "chat_id", in: "path", type: "string", required: true },
        { name: "text", in: "body", type: "string", required: true, as: "body.content", max: 4000 },
      ],
      body: { body: { contentType: "text" } },
      keep: ["id", "createdDateTime", "webUrl"],
    },
  ],
};

export const MICROSOFT: ApiSpec[] = [OUTLOOK_MAIL, OUTLOOK_CALENDAR, ONEDRIVE, MICROSOFT_TODO, ONENOTE, TEAMS];
