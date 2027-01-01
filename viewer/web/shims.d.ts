// The libraries the viewer imports by bare name are resolved at run time by the page's import map (see scripts/build.mjs): they are not
// in this package's node_modules, so they are typed here, as little as the viewer needs.

declare module "react" {
  const React: any;
  export default React;
}

declare module "react-dom/client" {
  export function createRoot(el: Element): { render(node: unknown): void; unmount(): void };
}

declare module "@tz/sucrase" {
  export function transform(
    code: string,
    options: Record<string, unknown>,
  ): { code: string; sourceMap?: { mappings: string; sources?: string[] } };
}

declare module "@tz/compile" {
  export const compileReact: typeof import("./compile.js").compileReact;
  export const locateImportName: typeof import("./compile.js").locateImportName;
}

declare module "@tz/react-host" {
  export const show: typeof import("./react-host.js").show;
  export const unmount: typeof import("./react-host.js").unmount;
}

declare module "@tz/model" {
  export const defineModel: typeof import("./model.js").defineModel;
  export const openModel: typeof import("./model.js").openModel;
}

// three ships no types of its own, and the one file that uses it (web/model.ts) uses a handful of its names.
declare module "three" {
  const ns: any;
  export = ns;
}
declare module "three/addons/loaders/GLTFLoader.js" { export const GLTFLoader: any; }
declare module "three/addons/controls/OrbitControls.js" { export const OrbitControls: any; }
declare module "three/addons/environments/RoomEnvironment.js" { export const RoomEnvironment: any; }

declare module "mermaid" {
  const mermaid: {
    initialize(config: Record<string, unknown>): void;
    render(id: string, text: string): Promise<{ svg: string }>;
    parse(text: string, opts?: { suppressErrors?: boolean }): Promise<unknown>;
  };
  export default mermaid;
}
