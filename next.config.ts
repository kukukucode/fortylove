import type { NextConfig } from "next";
import { securityHeadersForBuild } from "./lib/security-headers";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  serverExternalPackages: ["@sentry/nextjs"],
  async headers() { return [{ source: "/:path*", headers: securityHeadersForBuild(process.env) }]; },
  experimental: { serverActions: { bodySizeLimit: "3mb" } },
};

export default nextConfig;
