/**
 * The scripts X0 runs on a person's server, and how what they print is cleaned: shared/servers/ops.cjs and output.cjs, the same files that
 * run on the server itself (routes/servers/serverTool.ts hands them out).
 */
import { createRequire } from "node:module";
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export type OpName = "health" | "services" | "logs" | "list" | "read" | "find" | "raw" | "run" | "write" | "control";
export interface Built { script: string; change: boolean; timeoutSec: number }
interface Ops {
  build(op: string, args: Record<string, unknown>): Built;
  OpError: new (message: string) => Error;
  LIMITS: { command: number; path: number; writeBytes: number; lines: number };
}
interface Collector { write(chunk: string): void; end(): void; text(): string; readonly omitted: number }
interface Output { collector(o?: { onText?: (s: string) => void; head?: number; tail?: number }): Collector; clean(text: string): string }

/** Where one of shared/servers is, in the repository and in the image. */
export function sharedServers(name: string): string {
  const here = dirname(fileURLToPath(import.meta.url));
  const at = [
    process.env.TULMI_SHARED_DIR && resolve(process.env.TULMI_SHARED_DIR, "servers", name),
    resolve(here, "..", "..", "..", "shared", "servers", name),
    resolve(here, "..", "..", "..", "..", "..", "shared", "servers", name),
    resolve(process.cwd(), "..", "shared", "servers", name),
    resolve(process.cwd(), "shared", "servers", name),
  ].find((p): p is string => !!p && existsSync(p));
  if (!at) throw new Error(`shared/servers/${name} is missing`);
  return at;
}
const load = <T>(name: string): T => createRequire(import.meta.url)(sharedServers(name)) as T;

let ops: Ops | null = null;
let output: Output | null = null;
export const serverOps = (): Ops => (ops ??= load<Ops>("ops.cjs"));
export const serverOutput = (): Output => (output ??= load<Output>("output.cjs"));
