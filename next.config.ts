import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // firebase-admin uses dynamic requires / native deps that break when bundled by
  // Turbopack/webpack — keep it external so it's required at runtime on the server.
  serverExternalPackages: ["firebase-admin"],
  experimental: {
    // /admin/exam-bank "นำเข้าไฟล์ข้อสอบ (JSON)": files up to 5 MB are gzipped in the browser before upload.
    // Stay under Vercel's 4.5 MB function body limit.
    serverActions: { bodySizeLimit: "4mb" }
  }
};

export default nextConfig;
