import type { NextConfig } from 'next';

const isDev = process.env.NODE_ENV !== 'production';

function origin(url: string | undefined, fallback: string): string {
  try {
    return new URL(url ?? fallback).origin;
  } catch {
    return new URL(fallback).origin;
  }
}

// The browser talks to the API directly (cookies, fetch), so connect-src needs its origin.
// HTTPS-only directives are on when the API is served over https (a real deployment), so local http demos keep working.
const https = (process.env.NEXT_PUBLIC_API_URL ?? '').startsWith('https://') && !isDev;
const apiOrigin = origin(process.env.NEXT_PUBLIC_API_URL, 'http://localhost:3001');

/**
 * Content Security Policy for the web app. Next.js adds small inline bootstrap scripts, so script-src keeps
 * 'unsafe-inline' (a nonce would make every page dynamic); everything else is locked down. 'unsafe-eval' is development only (React refresh).
 */
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  `connect-src 'self' ${apiOrigin}${isDev ? ' ws: wss:' : ''}`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'", // a form can never post credentials to another site
  "frame-ancestors 'none'",
  ...(https ? ['upgrade-insecure-requests'] : []),
].join('; ');

const securityHeaders = [
  { key: 'Content-Security-Policy', value: csp },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'same-origin' },
  { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()' },
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
  { key: 'Cross-Origin-Resource-Policy', value: 'same-origin' },
  ...(https ? [{ key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' }] : []),
];

const config: NextConfig = {
  transpilePackages: ['@outfitted/shared'],
  output: 'standalone',
  poweredByHeader: false,
  async redirects() {
    return [{ source: '/my/items', destination: '/my-items', permanent: false }];
  },
  async headers() {
    return [
      { source: '/:path*', headers: securityHeaders },
      // Pages that handle credentials or one-time tokens are never cached.
      ...['/login', '/first-login/:path*', '/forgot-password', '/reset-password'].map((source) => ({
        source,
        headers: [
          { key: 'Cache-Control', value: 'no-store' },
          { key: 'Referrer-Policy', value: 'no-referrer' },
        ],
      })),
    ];
  },
};
export default config;
