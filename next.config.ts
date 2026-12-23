import type { NextConfig } from "next";

const RACE_SITE = "https://byc-races.vercel.app";

const nextConfig: NextConfig = {
  // Racing moved to Bay Yacht Club's own site; old links go there.
  async redirects() {
    return [
      { source: "/race-office/courses", destination: "/committee/courses", permanent: false },
      { source: "/races/:path*", destination: `${RACE_SITE}/races`, permanent: false },
      { source: "/race-office/:path*", destination: `${RACE_SITE}/race-office`, permanent: false },
    ];
  },
  async headers() {
    return [
      {
        // The service worker must never be cached, so updates reach phones quickly.
        source: "/sw.js",
        headers: [{ key: "Cache-Control", value: "no-cache, no-store, must-revalidate" }],
      },
    ];
  },
};

export default nextConfig;
