import { withSentryConfig } from '@sentry/nextjs';

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  experimental: {
    instrumentationHook: true,
  },
  typescript: {
    ignoreBuildErrors: false,
  },
  eslint: {
    ignoreDuringBuilds: false,
  },
  // Vercel and Netlify provide their own /api routing. Render and local
  // deployments proxy /api to the separate Express API service.
  async rewrites() {
    if (process.env.VERCEL || process.env.NETLIFY) return [];
    const configuredApiOrigin = process.env.API_ORIGIN || 'http://localhost:4000';
    // Render's fromService hostport is an internal host:port, while local
    // development may provide a complete URL.
    const apiOrigin = /^https?:\/\//i.test(configuredApiOrigin)
      ? configuredApiOrigin
      : `http://${configuredApiOrigin}`;
    return [{ source: '/api/:path*', destination: `${apiOrigin}/api/:path*` }];
  },
};

// Source maps upload only when SENTRY_AUTH_TOKEN, SENTRY_ORG and SENTRY_PROJECT are set.
export default withSentryConfig(nextConfig, {
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  authToken: process.env.SENTRY_AUTH_TOKEN,
  silent: !process.env.CI,
  widenClientFileUpload: true,
  hideSourceMaps: true,
  disableLogger: true,
  telemetry: false,
  sourcemaps: { disable: !process.env.SENTRY_AUTH_TOKEN },
});
