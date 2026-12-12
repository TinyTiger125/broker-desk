import type { NextConfig } from "next";
import path from "path";
import { fileURLToPath } from "url";

const projectRoot = path.dirname(fileURLToPath(import.meta.url));

const nextConfig: NextConfig = {
  outputFileTracingRoot: projectRoot,
  turbopack: {
    root: projectRoot,
  },
  experimental: {
    proxyClientMaxBodySize: "72mb",
    serverActions: {
      bodySizeLimit: "72mb",
    },
  },
  // @pdfme/converter uses clawpdf's Node PDFium loader. Keep both packages
  // external in server bundles so its runtime-resolved vendor/WASM assets are
  // available in Serverless functions instead of being inlined with a build-
  // machine file URL.
  serverExternalPackages: ["@pdfme/converter", "clawpdf", "pdfjs-dist"],
  // PDF.js loads its Node worker from a computed relative URL. Keep the
  // worker beside the external parser in a file-traced server deployment.
  outputFileTracingIncludes: {
    "/properties/new": [
      "./node_modules/@napi-rs/canvas/*.js",
      "./node_modules/@napi-rs/canvas/package.json",
      "./node_modules/@napi-rs/canvas-*/package.json",
      "./node_modules/@napi-rs/canvas-*/*.node",
      "./node_modules/pdfjs-dist/package.json",
      "./node_modules/pdfjs-dist/legacy/build/pdf.mjs",
      "./node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs",
    ],
  },
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "images.unsplash.com",
      },
    ],
  },
  async headers() {
    const headers = [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
      { key: "X-DNS-Prefetch-Control", value: "off" },
    ];

    if (process.env.NODE_ENV === "production") {
      headers.push({ key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" });
    }

    return [
      { source: "/(.*)", headers },
      {
        source: "/auth/invite",
        headers: [
          { key: "Cache-Control", value: "private, no-store" },
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
        ],
      },
      {
        source: "/auth/confirm",
        headers: [
          { key: "Cache-Control", value: "private, no-store" },
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
        ],
      },
    ];
  },
};

export default nextConfig;
