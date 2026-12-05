import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@symb/shared"],
  // O banco é acessado com o driver `postgres` direto do servidor.
  serverExternalPackages: ["postgres"],
  async headers() {
    return [
      // Runtime do modelo de embeddings: a pasta tem a versão no nome, então pode ficar em cache para sempre.
      { source: "/ort/:path*", headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }] },
    ];
  },
};

export default nextConfig;
