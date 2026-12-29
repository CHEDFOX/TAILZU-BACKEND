import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globals: false,
    include: ["tests/**/*.test.ts"],
    // Empties the app's env surface before each file loads, so the suite is
    // not reading the machine it happens to be running on. See tests/setup.ts.
    setupFiles: ["tests/setup.ts"],
    // Each test loads the config module which reads env — start from a clean
    // slate so one test's overrides can't leak into another's.
    isolate: true,
    // A deploy waits for these (.github/workflows/ci.yml): a slow machine is given time, so it does not read as a broken test.
    testTimeout: 20_000,
    hookTimeout: 30_000,
    reporters: ["default"],
    // Explicit cache dir so container test runs don't scribble on host mounts.
    cache: false,
  },
});
