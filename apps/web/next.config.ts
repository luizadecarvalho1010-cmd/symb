import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@symb/shared"],
  // O banco é acessado com o driver `postgres` direto do servidor.
  serverExternalPackages: ["postgres"],
};

export default nextConfig;
