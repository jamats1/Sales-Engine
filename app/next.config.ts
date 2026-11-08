import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Server-only packages that must not be bundled into client code.
  serverExternalPackages: ["bcryptjs", "papaparse"],
};

export default nextConfig;
