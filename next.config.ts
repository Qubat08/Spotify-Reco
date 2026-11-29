import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Build « autonome » : .next/standalone contient tout le nécessaire pour l'image Docker (sans node_modules complet).
  output: "standalone",
};

export default nextConfig;
