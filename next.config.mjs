/** @type {import('next').NextConfig} */
const nextConfig = {
  // The app used to live under /dashboard: old bookmarks, shared challenge
  // links and notifications already sent keep working.
  async redirects() {
    return [
      { source: "/dashboard", destination: "/", permanent: true },
      { source: "/dashboard/statistics", destination: "/stats", permanent: true },
      { source: "/dashboard/recent-matches", destination: "/recent", permanent: true },
      { source: "/dashboard/:path*", destination: "/:path*", permanent: true },
      // Passaparola was renamed Word Wheel (2026-10-31).
      { source: "/passaparola", destination: "/word-wheel", permanent: true },
    ];
  },
  experimental: {
    staleTimes: {
      // 0: games save from the browser, so a cached page would show an old board.
      dynamic: 0,
      static: 180,
    },
  },
};

export default nextConfig;
