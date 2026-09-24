import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV === 'development';

// Vercel Analytics and Speed Insights load their script from here and beacon
// back to it. Harmless to allow in development — both no-op off-platform.
const VERCEL_INSIGHTS = 'https://va.vercel-scripts.com';

// React's development build uses eval() to rebuild stack traces across the
// server/client boundary. Production never does, so this is scoped to dev
// rather than weakening the shipped policy.
const scriptSrc = [
  "'self'",
  "'unsafe-inline'",
  isDev ? "'unsafe-eval'" : null,
  // challenges.cloudflare.com serves the Turnstile widget shown after repeated
  // failed logins; it also needs frame-src for its iframe.
  'https://challenges.cloudflare.com',
  VERCEL_INSIGHTS,
].filter(Boolean).join(' ');

const connectSrc = [
  "'self'",
  'https://*.supabase.co',
  'wss://*.supabase.co',
  'https://fonts.googleapis.com',
  'https://fonts.gstatic.com',
  VERCEL_INSIGHTS,
  // Turbopack's HMR channel in development.
  isDev ? 'ws://localhost:*' : null,
].filter(Boolean).join(' ');

const nextConfig: NextConfig = {
  poweredByHeader: false,
  compress: true,
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          {
            key: 'Content-Security-Policy',
            value: [
              "default-src 'self'",
              "base-uri 'self'",
              "form-action 'self'",
              "frame-ancestors 'none'",
              "object-src 'none'",
              `script-src ${scriptSrc}`,
              "frame-src 'self' https://challenges.cloudflare.com",
              // globals.css pulls Inter + JetBrains Mono (plan section 5.2) from
              // Google Fonts; without these two the typography is CSP-blocked.
              "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
              "font-src 'self' data: https://fonts.gstatic.com",
              "img-src 'self' data: blob: https:",
              `connect-src ${connectSrc}`,
              "media-src 'self' blob:",
              "worker-src 'self' blob:",
            ].join('; ') + ';',
          },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          // The capture bar records voice notes; the camera opens through the file picker.
          { key: 'Permissions-Policy', value: 'camera=(self), microphone=(self), geolocation=()' },
        ],
      },
    ];
  },
};

export default nextConfig;
