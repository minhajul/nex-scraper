import type { NextConfig } from "next";
import { API_URL, LONG_TIMEOUT_MS } from "./src/lib/api-url";

const config: NextConfig = {
  output: "standalone",
  // Ask waits for Claude to read whole pages; the API's own answer budget is 180s.
  experimental: { cpus: 2, proxyTimeout: LONG_TIMEOUT_MS },
  poweredByHeader: false,
  // The browser talks to the API through this app, so the session cookie stays first-party.
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${API_URL}/api/:path*` }];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
          // The Content-Security-Policy is set per request, with its nonce, in src/proxy.ts.
        ],
      },
    ];
  },
};
export default config;
