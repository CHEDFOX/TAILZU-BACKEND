/**
 * What the secret scan is asked about in tests/code-safety-mask.test.ts, made when asked for: forty providers' tokens (evals/secrets/providers.ts, no token is
 * written anywhere) in the shapes they are found in, stand-ins, and a few thousand lines of names and values drawn from a seeded shuffle. The same on every run.
 */
import { PROVIDERS } from "../../../evals/secrets/providers.js";

let seed = 77_001;
const next = (n: number): number => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return Math.floor((seed / 0x80000000) * n); };
const pick = <T>(list: readonly T[]): T => list[next(list.length)]!;
export const made = (n: number, alphabet = "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789"): string => Array.from({ length: n }, () => alphabet[next(alphabet.length)]).join("");

export interface Asked { path: string; content: string }
const NAMES = ["api_key", "clientSecret", "SECRET_KEY", "auth-token", "accessToken", "private_key", "user", "title", "password", "DB_PASSWORD", "secret", "colour"];
const PATHS = ["src/app.ts", "config.yml", "a/b/main.py", "package-lock.json", "docs/setup.md", "node_modules/x/index.js", ".env", ".env.example", ".env.local", "k8s/secret.yaml", "infra/main.tf", "vendor/lib.go"];

/** Each provider's token, alone and as it is written in code, and where a scan leaves a path out. */
export const providers: Asked[] = PROVIDERS.flatMap((p) => {
  const token = p.make();
  return [
    { path: p.path ?? "src/app.ts", content: token },
    { path: p.path ?? "src/app.ts", content: `export const x = "${token.replace(/\n/g, "\\n").replace(/"/g, "'")}";\nrun(x);\n` },
    { path: p.path ?? "package-lock.json", content: `value: ${token}\n` },
  ];
});
export const standIns: Asked[] = ["your-api-key-here-1234567890", "changeme_changeme_changeme_1", "${API_KEY}", "xxxxxxxxxxxxxxxxxxxxxxxxxxxx1", "REPLACE_ME_WITH_A_REAL_KEY_1"].map((v) => ({ path: "src/a.ts", content: `const api_key = "${v}";\n` }));
export const drawn: Asked[] = Array.from({ length: 900 }, () => ({
  path: pick(PATHS),
  content: Array.from({ length: 1 + next(8) }, () => `${pick(["", "const ", "  ", "export "])}${pick(NAMES)}${pick([" = ", ": ", "=", "\": \"", ": '"])}${pick(["", "\"", "'"])}${made(4 + next(44))}${pick(["", "\"", "'", ";"])}`).join("\n"),
}));
export const corpus: Asked[] = [...providers, ...standIns, ...drawn, { path: "src/big.ts", content: `${"x".repeat(1_048_577)} api_key = "${made(40)}"` }];
