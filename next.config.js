/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'standalone',
  experimental: {
    serverActions: {
      allowedOrigins: [
        '2026yd.com',
        'www.2026yd.com',
        'yueman-sheets-2026.fly.dev',
      ],
    },
  },
}

module.exports = nextConfig