import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Server-only packages that must not be bundled into client code.
  serverExternalPackages: ["bcryptjs", "papaparse", "nodemailer", "imapflow"],
};

export default nextConfig;
