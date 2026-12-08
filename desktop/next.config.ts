import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: 'export',
  trailingSlash: true,
  images: {
    unoptimized: true,
  },
  // A package-lock.json higher up the disk must not become the project root.
  turbopack: {
    root: path.resolve(__dirname),
  },
};

export default nextConfig;
