import { defineConfig } from "vitest/config";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
      "server-only": path.resolve(__dirname, "src/engine/testing/server-only-stub.ts"),
    },
  },
  test: {
    environment: "node",
    include: ["scripts/e2e/**/*.e2e.test.ts"],
    testTimeout: 60_000,
    fileParallelism: false,
    env: { CARETHREAD_STORE: "memory", EVAL_LIVE: "0" },
  },
});
