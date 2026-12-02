import type { NextConfig } from "next";
import { execSync } from "node:child_process";

/** Short commit id shown in the app so reviewers can tell which build they are looking at. */
const BUILD = (() => {
  try {
    return execSync("git rev-parse --short HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
  } catch {
    return "local";
  }
})();

const nextConfig: NextConfig = {
  env: { NEXT_PUBLIC_BUILD: BUILD, NEXT_PUBLIC_BUILT_AT: new Date().toISOString() },
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // Engine: fictional fixtures, recorded model responses and eval reports are read at runtime.
  outputFileTracingIncludes: {
    "/api/**": ["./data/fictional/**/*", "./data/model-cache/**/*", "./data/demo-seed.json", "./evals/*.json"],
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
