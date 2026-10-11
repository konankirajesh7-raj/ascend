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

const META_SIGNUP_SCRIPT = 'https://connect.facebook.net';
const META_SIGNUP_FRAME = 'https://www.facebook.com';
const META_SIGNUP_CONNECT = [
  'https://connect.facebook.net',
  'https://www.facebook.com',
  'https://graph.facebook.com',
];

function contentSecurityPolicy(allowMetaSignup = false) {
  const pageScriptSrc = allowMetaSignup ? `${scriptSrc} ${META_SIGNUP_SCRIPT}` : scriptSrc;
  const pageFrameSrc = allowMetaSignup
    ? `'self' https://challenges.cloudflare.com ${META_SIGNUP_FRAME}`
    : "'self' https://challenges.cloudflare.com";
  const pageConnectSrc = allowMetaSignup ? `${connectSrc} ${META_SIGNUP_CONNECT.join(' ')}` : connectSrc;

  return [
    "default-src 'self'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "object-src 'none'",
    `script-src ${pageScriptSrc}`,
    `frame-src ${pageFrameSrc}`,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    "img-src 'self' data: blob: https:",
    `connect-src ${pageConnectSrc}`,
    "media-src 'self' blob:",
    "worker-src 'self' blob:",
  ].join('; ') + ';';
}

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
            value: contentSecurityPolicy(),
          },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          // The capture bar records voice notes; the camera opens through the file picker.
          { key: 'Permissions-Policy', value: 'camera=(self), microphone=(self), geolocation=()' },
        ],
      },
      {
        // Next merges matching headers in order; this replaces only the CSP
        // value on Connections while retaining every global security header.
        source: '/connections',
        headers: [
          { key: 'Content-Security-Policy', value: contentSecurityPolicy(true) },
        ],
      },
    ];
  },
};

export default nextConfig;
