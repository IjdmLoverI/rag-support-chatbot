import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  agentRules: false,
  poweredByHeader: false,
  // The Docker image runs the self-contained server; `npm run start` uses the normal build.
  output: process.env.NEXT_OUTPUT === "standalone" ? "standalone" : undefined,
  // Native or WASM-heavy packages stay outside the server bundle.
  serverExternalPackages: [
    "better-sqlite3",
    "@huggingface/transformers",
    "onnxruntime-node",
    "sharp",
    "unpdf",
    "mammoth",
  ],
  headers: async () => [
    { source: "/:path*", headers: [{ key: "X-Content-Type-Options", value: "nosniff" }, { key: "Content-Security-Policy", value: "frame-ancestors 'self'" }, { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" }] },
    { source: "/admin/:path*", headers: [{ key: "X-Frame-Options", value: "DENY" }, { key: "Content-Security-Policy", value: "frame-ancestors 'none'" }] },
  ],
  outputFileTracingIncludes: {
    "/api/admin/documents/import-samples": ["./samples/help-centre/**/*"],
    // Transformers.js requires the ONNX runtime at run time, where the tracer cannot see it.
    "/**": [
      "./node_modules/onnxruntime-common/{package.json,dist/**}",
      `./node_modules/onnxruntime-node/{package.json,dist/**,bin/napi-v6/${process.platform}/${process.arch}/**}`,
    ],
  },
};

export default nextConfig;
