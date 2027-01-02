/**
 * THE CONTRACT BETWEEN THE APP AND THE ARTIFACT VIEWER.
 *
 * An artifact is a small self-contained thing a bot makes (a page, a component, a chart, a
 * diagram) that the person sees live and can click. It runs in the viewer: a page on its own
 * site (never the app's), inside an iframe with `sandbox="allow-scripts"` and no network. The
 * app (phone, desktop, web) is the iframe's parent; the two talk only through postMessage, in
 * the messages below. The viewer never holds a Tailzu token: anything that needs the server
 * (saved data, asking the bot) goes up to the parent, which calls the API as the person.
 *
 * Both sides import this file: the server (tulmi/src/artifacts) and the viewer Worker (viewer/).
 */

export const PROTOCOL_VERSION = 1;

/** What an artifact is written in. */
export type ArtifactType = "html" | "react" | "svg" | "mermaid" | "markdown";

/**
 * The libraries a react artifact may import, by bare name. The viewer hosts pinned builds of
 * each on its own origin and loads a heavy one only when the artifact imports it. Anything else
 * is a compile error the bot is asked to fix.
 */
export const ARTIFACT_LIBS = [
  "react",
  "react-dom",
  "recharts",
  "lucide-react",
  "d3",
  "three",
  "mermaid",
] as const;

/**
 * Every element the person can point at carries this attribute, set by the viewer as it compiles:
 * `"<line>:<col>"`, 1-based, of the `<` that opens the element in the artifact's ORIGINAL source
 * (before any transform). The server finds the element's source span from it, so an edit can be
 * scoped to just that element.
 */
export const ELEMENT_ID_ATTR = "data-tz-id";

/** A project's look, for artifacts made "in the style of" a project: CSS the viewer adds first. */
export interface DesignKitCss {
  /** `:root { --tz-…: … }` variables, font-face/@import lines, base element styles. */
  css: string;
  /** Font stylesheet URLs to load (only from the viewer's allowed font hosts). */
  fonts?: string[];
  /** "tailwind" when the project uses Tailwind: the viewer loads its Tailwind runtime with `config`. */
  tailwind?: { config: Record<string, unknown> };
}

export interface ArtifactPayload {
  id: string;
  version: number;
  type: ArtifactType;
  title: string;
  content: string;
}

/**
 * A FILE THAT GOES WITH A PAGE: a 3D model, a picture, a sound another bot made for it. The page names it as `asset:<name>`, wherever an
 * address goes (`<img src>`, a style's `url()`, `<x0-model src>`), and never an address of ours: the viewer has no network to fetch one with.
 */
export interface PageAsset {
  /** ASSET_NAME: letters, digits, dot, dash and underscore. */
  name: string;
  mime: string;
  /** The bytes, in base64. */
  data: string;
}
/** The same, for whoever holds the viewer and fetches it first: a signed link, good for a day. */
export interface PageLink { name: string; mime: string; url: string }
/** Where such a link leads. Here, with nothing else beside it, because the viewer's own tests load the page that fetches them (livehost.ts). */
export const PAGE_FILE_PATH = "/v1/artifacts/files/";
export const ASSET_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/;
/** What a page may be given. Nothing that runs: no script, no markup, no SVG. */
export const ASSET_MIMES = [
  "model/gltf-binary", "image/png", "image/jpeg", "image/webp", "image/gif", "audio/mpeg", "audio/mp4", "audio/wav", "audio/ogg", "video/mp4", "video/webm",
] as const;
export const MODEL_MIME = "model/gltf-binary";

// ------------------------------------------------------------------ parent → viewer

export type HostMsg =
  /** Show this artifact (first load, or a new version). */
  | { t: "load"; artifact: ArtifactPayload; theme?: "light" | "dark"; kit?: DesignKitCss; /** Its files. An html artifact only. */ assets?: PageAsset[] }
  /** The source so far while the bot is still writing it; the viewer re-renders, debounced. */
  | { t: "stream"; content: string; done: boolean }
  /** Point-and-change mode: hovering outlines elements, a click sends `select` and does nothing else. */
  | { t: "select-mode"; on: boolean }
  | { t: "storage-result"; reqId: string; ok: boolean; value?: unknown; keys?: string[]; error?: string }
  | { t: "ask-result"; reqId: string; ok: boolean; text?: string; error?: string };

// ------------------------------------------------------------------ viewer → parent

export type FrameMsg =
  | { t: "ready"; protocol: number }
  | { t: "rendered"; version: number; ms: number }
  | {
      t: "error";
      kind: "compile" | "runtime" | "import" | "limit";
      message: string;
      line?: number;
      col?: number;
      stack?: string;
    }
  | {
      t: "select";
      elementId: string;
      tag: string;
      /** Visible text of the element, cut to 200 characters. */
      text: string;
      rect: { x: number; y: number; w: number; h: number };
    }
  /** Saved data for this artifact. `shared` data is seen by everyone who opens the artifact; the rest is the viewer's own. */
  | { t: "storage"; reqId: string; op: "get" | "set" | "delete" | "list"; key?: string; value?: unknown; shared?: boolean }
  /** The artifact asks the bot a question (metered against the person who opened it). */
  | { t: "ask"; reqId: string; prompt: string }
  | { t: "download"; name: string; mime: string; dataBase64: string }
  | { t: "resize"; height: number }
  /**
   * The person clicked a link in the artifact (or its code called `window.open`). The viewer never navigates; it asks. `url` is an
   * absolute http(s) address (the viewer checks; the app checks again). The app confirms with the person, then opens the system browser.
   */
  | { t: "open"; url: string };

/** Hard limits both sides enforce. */
export const LIMITS = {
  /** Largest artifact source. */
  contentBytes: 512 * 1024,
  /** Largest value one storage key may hold. */
  storageValueBytes: 64 * 1024,
  /** Most keys one artifact may store per scope. */
  storageKeys: 500,
  /** Longest `ask` prompt. */
  askChars: 8000,
  /** Largest `download` payload. */
  downloadBytes: 5 * 1024 * 1024,
  /**
   * Most files one page has, and how much they may weigh together (their bytes, not their base64). The page itself stays small whatever they weigh: it
   * fetches them by link (livehost.ts). What this holds down is a phone's memory, which has each of them whole while the page opens.
   */
  assets: 8,
  assetBytes: 48 * 1024 * 1024,
} as const;
