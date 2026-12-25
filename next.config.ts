import type { NextConfig } from 'next';
const config: NextConfig = { poweredByHeader: false, reactStrictMode: true, devIndicators: false,
  // For the web pages; index.ts does the same for the API. The browser may load code only from this site (and Google Analytics, if switched on).
  headers: async () => [{ source: '/:path*', headers: Object.entries({
    'content-security-policy': `default-src 'self'; script-src 'self' 'unsafe-inline' https://www.googletagmanager.com${process.env.NODE_ENV === 'production' ? '' : " 'unsafe-eval'"}; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://*.google-analytics.com; font-src 'self' data:; connect-src 'self' ws: wss: https://*.google-analytics.com https://*.googletagmanager.com; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'`,
    'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': 'strict-origin-when-cross-origin', 'strict-transport-security': 'max-age=31536000', 'permissions-policy': 'camera=(), geolocation=(), microphone=(self)',
  }).map(([key, value]) => ({ key, value })) }],
};
export default config;
