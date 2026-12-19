/**
 * Run `build` or `dev` with `SKIP_ENV_VALIDATION` to skip env validation. This is especially useful
 * for Docker builds.
 */
await import('./src/env.mjs');
const { AVATAR_HOSTS } = await import('./src/constants/avatar-hosts.mjs');

const contentSecurityPolicy = [
  // Avatars are the only remote images; see avatar-hosts.mjs.
  `img-src 'self' data: ${AVATAR_HOSTS.map(host => `https://${host}`).join(' ')}`,
  // No other site may frame the game and trick a click (end game, leave...).
  "frame-ancestors 'none'"
].join('; ');

/** @type {import("next").NextConfig} */
const config = {
  reactStrictMode: true,
  images: {},
  typescript: {
    ignoreBuildErrors: true
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'Content-Security-Policy', value: contentSecurityPolicy },
          { key: 'X-Frame-Options', value: 'DENY' }
        ]
      }
    ];
  }
};

export default config;
