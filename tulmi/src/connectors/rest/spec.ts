/**
 * AN APP WITH AN OFFICIAL API AND NO MCP SERVER, WRITTEN DOWN.
 *
 * Most of the world's big apps have a REST API that a person can let Tailzu
 * use with their own OAuth sign-in, and no MCP server. Each of them is one
 * ApiSpec: how its sign-in works, which calls we make and what each one
 * risks. The engine (engine.ts, oauth.ts) turns a spec into the same native
 * connector the Google apps are, so the router, the risk gate, approvals and
 * the screens treat it like any other app.
 *
 * A spec is data, not code, on purpose: adding an app is a reviewable file
 * of URLs, scopes and tools, and the only code that touches a token, a
 * redirect or a response is the engine's, written and tested once.
 */
import type { Verb } from "../intent.js";
import type { Risk } from "../risk.js";

/** How the vendor's sign-in works. Every field is from the vendor's own OAuth docs. */
export interface ApiOAuth {
  authorizeUrl: string;
  tokenUrl: string;
  /** Where the client secret goes on the token request: HTTP Basic (client_secret_basic) or the form (client_secret_post). Default "body". */
  tokenAuth?: "basic" | "body";
  /** The token request's body: a form (the standard) or JSON (Notion, Atlassian). Default "form". */
  tokenBody?: "form" | "json";
  /** Send a PKCE S256 challenge. Default true: a vendor that ignores it loses nothing. */
  pkce?: boolean;
  /** The scopes asked, only when the person taps Connect on this app. */
  scopes: string[];
  /** How scopes are joined in the URL. Default " ". */
  scopeSeparator?: string;
  /** The authorize URL's parameter for them. Default "scope" (Slack's user scopes are "user_scope"). */
  scopeParam?: string;
  /** More parameters on the authorize URL (access_type=offline, duration=permanent, audience=api.atlassian.com, …). */
  extraAuthParams?: Record<string, string>;
  /** Where the token is in the token response, when it is not at the top (Slack's user token is under "authed_user"). */
  tokenAt?: string;
  /** Where a refresh goes, when not to tokenUrl (Figma). */
  refreshUrl?: string;
  /** The name our client id goes by, on the sign-in URL and the token request, when not client_id (TikTok's client_key). */
  clientIdParam?: string;
  /** Revoke on disconnect: POST the token here as a form field `token` (RFC 7009). */
  revokeUrl?: string;
}

/** Where an argument goes on the request. */
export type ParamIn = "path" | "query" | "body";

export interface ApiParam {
  name: string;
  in: ParamIn;
  type: "string" | "integer" | "number" | "boolean" | "array" | "object";
  required?: boolean;
  description?: string;
  /** For an array: the type of its items. Default "string". */
  items?: "string" | "integer" | "number";
  enum?: string[];
  /** Where it goes in the body, dotted ("message.text"), when not at the top under its own name; "." spreads an object over the body. Query and path: the name sent. */
  as?: string | string[];
  /** A string is cut to this many characters. Default 4000. */
  max?: number;
  /** For an array: each item is put at this dotted path in an object of its own (Graph's recipients: "emailAddress.address"). */
  each?: string;
}

export interface ApiTool {
  name: string;
  description: string;
  /** Declared by us, from what the call does, never from its name alone. */
  risk: Risk;
  verb?: Verb;
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  /**
   * The URL, absolute or under the spec's `base`, with {name} for a path
   * argument and {account.key} for something read once at sign-in (ApiSpec.account).
   */
  path: string;
  params?: ApiParam[];
  /** Fixed query parameters (Spotify's type=track). A value may name {account.key}. */
  query?: Record<string, string>;
  /** Fixed body fields, merged under the arguments. A string in them may name {account.key}. */
  body?: Record<string, unknown>;
  /** The request body as a form instead of JSON. */
  form?: boolean;
  /**
   * The response is cut to these keys, at any depth, before anyone reads it:
   * what the planner needs and nothing it should not see. Left out, the whole
   * answer is kept (cut to the result's size like every other).
   */
  keep?: string[];
  /** What a 404 means here ("I couldn't find that playlist."). */
  notFound?: string;
}

export interface ApiSpec {
  /** The catalog id. */
  id: string;
  /** The app's name, as said in its errors. */
  app: string;
  /** Every relative tool path is under this. */
  base: string;
  oauth: ApiOAuth;
  /**
   * The API's address is the account's own (Salesforce's instance_url, from the token answer): that account key, and the
   * host suffix it must have. The tool paths are then under it.
   */
  baseFromAccount?: { key: string; hostSuffix: string };
  /** A header every call carries our client id in (Twitch's Client-Id). */
  clientIdHeader?: string;
  /** Headers every call carries (Notion-Version, an Accept the vendor wants). */
  headers?: Record<string, string>;
  /**
   * Read once, right after sign-in, and kept with the token: what the calls
   * need about the account (a LinkedIn member id, an Atlassian site id).
   * `fields` maps a key to a dotted path in the answer ("0.id").
   */
  account?: { url: string; fields: Record<string, string> };
  /** Kept from the token answer itself, as account keys (Salesforce's instance_url). key -> dotted path. */
  tokenFields?: Record<string, string>;
  tools: ApiTool[];
}
