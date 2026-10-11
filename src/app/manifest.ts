import type { MetadataRoute } from 'next';

// Single source of truth for the PWA manifest (plan P7-14). A duplicate static
// public/manifest.json used to shadow this route and drift from it.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'ASCEND',
    short_name: 'ASCEND',
    description: 'College notices into tasks, reminders and a checklist — with an AI coach.',
    start_url: '/dashboard',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#F7F7F8',
    theme_color: '#F7F7F8',
    categories: ['productivity', 'education'],
    // "Share → ASCEND" from WhatsApp, the gallery or a PDF viewer (Android).
    share_target: {
      action: '/share',
      method: 'POST',
      enctype: 'multipart/form-data',
      params: {
        title: 'title',
        text: 'text',
        url: 'url',
        files: [{ name: 'files', accept: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf', '.pdf', '.jpg', '.jpeg', '.png'] }],
      },
    },
    icons: [
      { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      { src: '/favicon.ico', sizes: '48x48 32x32 16x16', type: 'image/x-icon' },
    ],
  };
}
