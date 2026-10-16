/** @type {import('next').NextConfig} */
const backend = process.env.BACKEND_URL ?? 'http://localhost:4000';

const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Socket.IO uses "/api/socket.io/?EIO=…" (trailing slash); don't let Next redirect it away.
  skipTrailingSlashRedirect: true,
  async rewrites() {
    // Same-origin API: the httpOnly session cookie set by the backend is first-party for the app.
    return [
      { source: '/api/socket.io/', destination: `${backend}/api/socket.io/` },
      { source: '/api/:path*', destination: `${backend}/api/:path*` },
    ];
  },
  async headers() {
    return [
      { source: '/sw.js', headers: [{ key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' }, { key: 'Service-Worker-Allowed', value: '/' }] },
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Permissions-Policy', value: 'camera=(self), microphone=(self), geolocation=()' },
        ],
      },
    ];
  },
};

export default nextConfig;
