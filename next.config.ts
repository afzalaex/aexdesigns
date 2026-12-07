import path from "node:path";
import { fileURLToPath } from "node:url";
import type { NextConfig } from "next";

const projectRoot = path.dirname(fileURLToPath(import.meta.url));

const nextConfig: NextConfig = {
  outputFileTracingRoot: projectRoot,
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          {
            key: "X-Content-Type-Options",
            value: "nosniff",
          },
          {
            key: "Referrer-Policy",
            value: "strict-origin-when-cross-origin",
          },
          {
            key: "X-Frame-Options",
            value: "SAMEORIGIN",
          },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=()",
          },
          {
            key: "Content-Security-Policy",
            value: "base-uri 'self'; object-src 'none'; frame-ancestors 'self'",
          },
        ],
      },
      {
        source: "/api/notion-image/:path*",
        headers: [
          {
            key: "Content-Security-Policy",
            value: "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'self'",
          },
        ],
      },
    ];
  },
  async redirects() {
    return [
      // Redirect www to non-www (preferred canonical domain)
      {
        source: "/:path*",
        has: [{ type: "host", value: "www.aex.design" }],
        destination: "https://aex.design/:path*",
        permanent: true,
      },
      {
        source: "/collections/pixcapes",
        destination: "/pixcapes",
        permanent: true,
      },
      {
        source: "/designassetpack1",
        destination: "/dsp1",
        permanent: true,
      },
      {
        source: "/designassetpack2",
        destination: "/dsp2",
        permanent: true,
      },
      // Notion shell page under Tools/Assets → real app route
      {
        source: "/type-playground",
        destination: "/typeplayground",
        permanent: true,
      },
      // Old Assets slug → Tools/Assets
      {
        source: "/assets",
        destination: "/ta",
        permanent: true,
      },
    ];
  },
};

export default nextConfig;
