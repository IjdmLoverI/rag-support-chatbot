import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  agentRules: false,
  poweredByHeader: false,
  // Native or WASM-heavy packages stay outside the server bundle.
  serverExternalPackages: [
    "better-sqlite3",
    "@huggingface/transformers",
    "onnxruntime-node",
    "sharp",
    "unpdf",
    "mammoth",
  ],
  outputFileTracingIncludes: {
    "/api/admin/documents/import-samples": ["./samples/help-centre/**/*"],
  },
};

export default nextConfig;
