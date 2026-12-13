import type { NextConfig } from "next";
const config: NextConfig = {
  turbopack: { root: process.cwd() },
  devIndicators: false,
  outputFileTracingIncludes: { "/*": ["./data/morocco-places.json.gz", "./data/landmarks.json", "./data/landmark-index.json"] },
  serverExternalPackages: [
    "@openai/agents",
    "@openai/agents-core",
    "@openai/agents-openai",
  ],
};
export default config;
