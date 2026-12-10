import type { NextConfig } from "next";

// The API's address for the /api rewrite. Rewrites are fixed when the app is built, so the
// Docker image is built with the in-cluster address (see the Dockerfile); dev reads .env.local.
const apiUrl = process.env.API_URL || "http://localhost:3001";

const config: NextConfig = {
  output: "standalone",
  // Ask waits for Claude to read whole pages; the API's own answer budget is 180s.
  experimental: { cpus: 2, proxyTimeout: 200_000 },
  poweredByHeader: false,
  // The browser talks to the API through this app, so the session cookie stays first-party.
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${apiUrl}/api/:path*` }];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        ],
      },
    ];
  },
};
export default config;
