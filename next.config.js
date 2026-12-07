const supabaseUrl = process.env.SUPABASE_URL?.replace(/\/$/, "");
const bucket = process.env.SUPABASE_BUCKET || "uploads";

module.exports = {
  poweredByHeader: false,
  reactStrictMode: true,
  experimental: { cpus: 2 },
  turbopack: { root: __dirname },
  outputFileTracingRoot: __dirname,
  // Menu photos are stored as /uploads/<file>; serve them from Supabase
  // Storage when configured, otherwise from the local upload folder.
  async rewrites() {
    return [
      {
        source: "/uploads/:file*",
        destination: supabaseUrl
          ? `${supabaseUrl}/storage/v1/object/public/${bucket}/:file*`
          : "/api/v1/files/:file*",
      },
    ];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
          { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};
