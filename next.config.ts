import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  reactCompiler: true,
  // The dev-only "N" route indicator sat over the sidebar footer; errors are still shown without it.
  devIndicators: false,
  // Media folders hold multi-GB recordings: never trace them into the build. Keys are matched against route
  // paths, so "/**" is needed to cover every route (the proxy included); "*" alone matches none of them.
  outputFileTracingExcludes: {
    "/**": ["./storage/**/*", "./fortis_assests/**/*", "./tools/**/*"],
    "*": ["./storage/**/*", "./fortis_assests/**/*", "./tools/**/*"],
  },
  // Native binaries and Node-only libraries must not be bundled.
  serverExternalPackages: [
    "ffmpeg-static",
    "ffprobe-static",
    "postgres",
    "@electric-sql/pglite",
    "unpdf",
    "mammoth",
    "opentype.js",
    "@resvg/resvg-js",
    "onnxruntime-node",
    "harfbuzzjs",
  ],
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
