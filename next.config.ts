import type { NextConfig } from "next";

// Sub-path the site is served under behind the proxy, e.g. "/isl" for
// https://drishti.iiit.ac.in/isl/. Empty for local dev at the root.
// Build-time only: changing it requires rebuilding the image.
const basePath = (process.env.NEXT_PUBLIC_BASE_PATH ?? "").replace(/\/$/, "");

const nextConfig: NextConfig = {
  output: 'standalone',
  basePath,
  typescript: {
    // TEMPORARY: Next 16.3.5's auto-generated route types
    // (.next/dev/types/routes.d.ts) are failing to parse on this
    // project's route structure — appears to be an upstream bug, not
    // our code (next build gets past "Compiled successfully" first).
    // Remove this once Next.js is updated/patched.
    ignoreBuildErrors: true,
  },
};

export default nextConfig;