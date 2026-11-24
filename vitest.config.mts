import { defineConfig } from "vitest/config";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig(({ mode }) => ({
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
      // `server-only` throws outside a React Server environment; tests run in Node.
      "server-only": path.resolve(__dirname, "src/engine/testing/server-only-stub.ts"),
    },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts", "evals/**/*.test.ts", "scripts/**/*.test.ts"],
    exclude: ["**/node_modules/**", "**/*.e2e.test.ts"],
    testTimeout: mode === "live" ? 300_000 : 20_000,
    // Default: in-memory store and recorded model responses (offline, deterministic).
    // `npm run test:live` (mode=live) makes real model calls.
    env: { CARETHREAD_STORE: "memory", EVAL_LIVE: mode === "live" ? "1" : "0" },
  },
}));
