import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // Engine: fictional fixtures, recorded model responses and eval reports are read at runtime.
  outputFileTracingIncludes: {
    "/api/**": ["./data/fictional/**/*", "./data/model-cache/**/*", "./evals/*.json"],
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
