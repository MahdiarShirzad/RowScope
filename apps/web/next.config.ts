import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  transpilePackages: ["@rowscope/shared-types", "@rowscope/validators", "@rowscope/ui"],
};

export default nextConfig;
