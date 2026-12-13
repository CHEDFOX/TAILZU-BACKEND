/**
 * WORK APPS WHOSE MCP SERVER A CONSUMER ASSISTANT CANNOT USE (Box: per-enterprise
 * admin credentials; Figma: an allowlist with a waitlist; Salesforce: each
 * customer org registers the agent and pays per use), through their REST APIs
 * instead; and Mercado Libre, whose MCP server only searches its developer docs.
 */
import type { ApiSpec } from "../spec.js";

export const BOX: ApiSpec = {
  id: "box", app: "Box", base: "https://api.box.com/2.0",
  // Refresh tokens are single-use and last 60 days: each refresh brings a new one, which the engine keeps.
  oauth: {
    authorizeUrl: "https://account.box.com/api/oauth2/authorize",
    tokenUrl: "https://api.box.com/oauth2/token",
    tokenAuth: "body", pkce: false,
    scopes: ["root_readwrite"],
    revokeUrl: "https://api.box.com/oauth2/revoke",
  },
  tools: [
    {
      name: "search_files", risk: "read", verb: "read", method: "GET", path: "/search",
      description: "Find files and folders in the person's Box by name or content.",
      params: [{ name: "query", in: "query", type: "string", required: true, max: 200 }],
      query: { limit: "20", fields: "id,type,name,modified_at,parent" },
      keep: ["entries", "id", "type", "name", "modified_at", "parent"],
    },
    {
      name: "list_folder", risk: "read", verb: "read", method: "GET", path: "/folders/{folder_id}/items",
      description: "List what is in a Box folder, by its id (\"0\" for the top).",
      params: [{ name: "folder_id", in: "path", type: "string", required: true }],
      query: { limit: "50" },
      keep: ["entries", "id", "type", "name", "total_count"],
    },
    {
      name: "get_file", risk: "read", verb: "read", method: "GET", path: "/files/{file_id}",
      description: "A Box file's details (size, owner, when it changed, its shared link), by its id.",
      params: [{ name: "file_id", in: "path", type: "string", required: true }],
      query: { fields: "id,name,size,modified_at,owned_by,parent,shared_link" },
      keep: ["id", "name", "size", "modified_at", "owned_by", "parent", "shared_link", "url"],
      notFound: "I couldn't find that file in Box.",
    },
    {
      name: "create_folder", risk: "write", verb: "create", method: "POST", path: "/folders",
      description: "Make a new folder in Box, inside a folder by its id (\"0\" for the top).",
      params: [
        { name: "name", in: "body", type: "string", required: true, max: 255 },
        { name: "parent_id", in: "body", type: "string", required: true, as: "parent.id" },
      ],
      keep: ["id", "name"],
    },
    {
      name: "comment_on_file", risk: "send", verb: "send", method: "POST", path: "/comments",
      description: "Comment on a Box file, by its id. Everyone with access to the file sees it.",
      params: [
        { name: "file_id", in: "body", type: "string", required: true, as: "item.id" },
        { name: "message", in: "body", type: "string", required: true, max: 4000 },
      ],
      body: { item: { type: "file" } },
      keep: ["id", "message"],
    },
  ],
};

export const FIGMA: ApiSpec = {
  id: "figma", app: "Figma", base: "https://api.figma.com/v1",
  // A public OAuth app needs Figma's review; the refresh endpoint is its own.
  oauth: {
    authorizeUrl: "https://www.figma.com/oauth",
    tokenUrl: "https://api.figma.com/v1/oauth/token",
    refreshUrl: "https://api.figma.com/v1/oauth/refresh",
    tokenAuth: "basic", pkce: true,
    scopes: ["current_user:read", "file_metadata:read", "file_comments:read", "file_comments:write"],
  },
  tools: [
    {
      name: "get_file_info", risk: "read", verb: "read", method: "GET", path: "/files/{file_key}/meta",
      description: "A Figma file's name, owner and when it was last changed, by its key (the part after /file/ or /design/ in its link).",
      params: [{ name: "file_key", in: "path", type: "string", required: true, max: 64 }],
      keep: ["file", "name", "creator", "handle", "last_touched_at", "editorType", "url"],
      notFound: "I couldn't find that Figma file.",
    },
    {
      name: "list_comments", risk: "read", verb: "read", method: "GET", path: "/files/{file_key}/comments",
      description: "Read the comments on a Figma file, by its key.",
      params: [{ name: "file_key", in: "path", type: "string", required: true, max: 64 }],
      query: { as_md: "true" },
      keep: ["comments", "id", "message", "user", "handle", "created_at", "resolved_at", "parent_id"],
    },
    {
      name: "post_comment", risk: "send", verb: "send", method: "POST", path: "/files/{file_key}/comments",
      description: "Comment on a Figma file as the person, or reply to a comment by its id. Everyone on the file sees it.",
      params: [
        { name: "file_key", in: "path", type: "string", required: true, max: 64 },
        { name: "message", in: "body", type: "string", required: true, max: 4000 },
        { name: "reply_to", in: "body", type: "string", as: "comment_id" },
      ],
      keep: ["id", "message"],
    },
  ],
};

export const SALESFORCE: ApiSpec = {
  id: "salesforce", app: "Salesforce", base: "https://login.salesforce.com/services/data/v66.0",
  // Each org has its own address (instance_url, in the token answer); the calls go there and nowhere else.
  oauth: {
    authorizeUrl: "https://login.salesforce.com/services/oauth2/authorize",
    tokenUrl: "https://login.salesforce.com/services/oauth2/token",
    tokenAuth: "body", pkce: true,
    scopes: ["api", "refresh_token"],
    revokeUrl: "https://login.salesforce.com/services/oauth2/revoke",
  },
  tokenFields: { instance_url: "instance_url" },
  baseFromAccount: { key: "instance_url", hostSuffix: ".salesforce.com" },
  tools: [
    {
      name: "search_records", risk: "read", verb: "read", method: "GET", path: "/parameterizedSearch",
      description: "Search the person's Salesforce for accounts, contacts, leads and opportunities by words.",
      params: [{ name: "query", in: "query", type: "string", required: true, as: "q", max: 200 }],
      query: { sobject: "Account,Contact,Lead,Opportunity", "Account.fields": "Name", "Contact.fields": "Name,Email", "Lead.fields": "Name,Company", "Opportunity.fields": "Name,StageName,Amount" },
      keep: ["searchRecords", "attributes", "type", "Id", "Name", "Email", "Company", "StageName", "Amount"],
    },
    {
      name: "get_record", risk: "read", verb: "read", method: "GET", path: "/sobjects/{object}/{record_id}",
      description: "One Salesforce record, by its type (Account, Contact, Lead, Opportunity, Case, Task) and id.",
      params: [
        { name: "object", in: "path", type: "string", required: true, enum: ["Account", "Contact", "Lead", "Opportunity", "Case", "Task"] },
        { name: "record_id", in: "path", type: "string", required: true, max: 18 },
      ],
      notFound: "I couldn't find that record in Salesforce.",
    },
    {
      name: "create_record", risk: "write", verb: "create", method: "POST", path: "/sobjects/{object}/",
      description: "Add a Salesforce record (a Lead, Contact, Task, ...) with its fields, e.g. {\"LastName\":\"Rao\",\"Company\":\"Acme\"}.",
      params: [
        { name: "object", in: "path", type: "string", required: true, enum: ["Account", "Contact", "Lead", "Opportunity", "Case", "Task"] },
        { name: "fields", in: "body", type: "object", required: true, as: "." },
      ],
      keep: ["id", "success"],
    },
  ],
};

export const MERCADO_LIBRE: ApiSpec = {
  id: "mercado-libre", app: "Mercado Libre", base: "https://api.mercadolibre.com",
  // The sign-in page is per country (auth.mercadolivre.com.br, .com.mx, ...); Argentina's sends people on to theirs.
  oauth: {
    authorizeUrl: "https://auth.mercadolibre.com.ar/authorization",
    tokenUrl: "https://api.mercadolibre.com/oauth/token",
    tokenAuth: "body", pkce: true,
    scopes: [],
  },
  account: { url: "https://api.mercadolibre.com/users/me", fields: { id: "id", site: "site_id" } },
  tools: [
    {
      name: "list_my_purchases", risk: "read", verb: "read", method: "GET", path: "/orders/search",
      description: "The person's recent Mercado Libre purchases: what, when, how much and their status.",
      query: { buyer: "{account.id}", sort: "date_desc", limit: "10" },
      keep: ["results", "id", "status", "date_created", "total_amount", "currency_id", "order_items", "item", "title", "quantity"],
    },
    {
      name: "search_products", risk: "read", verb: "read", method: "GET", path: "/products/search",
      description: "Search Mercado Libre's catalogue in the person's country.",
      params: [{ name: "query", in: "query", type: "string", required: true, as: "q", max: 200 }],
      query: { status: "active", site_id: "{account.site}", limit: "10" },
      keep: ["results", "id", "name", "domain_id"],
    },
    {
      name: "get_product", risk: "read", verb: "read", method: "GET", path: "/products/{product_id}",
      description: "A Mercado Libre product's details, price and link, by its id from search_products.",
      params: [{ name: "product_id", in: "path", type: "string", required: true, max: 40 }],
      keep: ["id", "name", "permalink", "buy_box_winner", "price", "short_description", "content"],
    },
    {
      name: "list_saved", risk: "read", verb: "read", method: "GET", path: "/users/me/bookmarks",
      description: "The items the person saved (favourites) on Mercado Libre.",
      keep: ["item_id", "bookmarked_date"],
    },
  ],
};

export const WORK: ApiSpec[] = [BOX, FIGMA, SALESFORCE, MERCADO_LIBRE];
