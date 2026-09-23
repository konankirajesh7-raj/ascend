import type { Metadata, Viewport } from 'next';
import { Toaster } from 'sonner';
import { Analytics } from '@vercel/analytics/next';
import { SpeedInsights } from '@vercel/speed-insights/next';
import './globals.css';

export const viewport: Viewport = {
  themeColor: '#0A0A1A',
  width: 'device-width',
  initialScale: 1,
  maximumScale: 5,
};

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000'),
  title: {
    default: 'ASCEND — Turn Goals into Action',
    template: '%s | ASCEND',
  },
  description:
    'Ascend turns your goals into daily and weekly action, rewards consistency with points, levels, and badges, and pairs it all with an AI coach that gives it to you straight when you\'re falling behind.',
  keywords: ['goal tracking', 'AI coach', 'habit tracker', 'gamification', 'personal growth', 'productivity', 'habits', 'accountability'],
  authors: [{ name: 'ASCEND' }],
  creator: 'ASCEND',
  publisher: 'ASCEND',
  applicationName: 'ASCEND',
  openGraph: {
    title: 'ASCEND — Turn Goals into Action',
    description: 'AI-powered goal tracking with gamification and honest coaching.',
    type: 'website',
    url: '/',
    siteName: 'ASCEND',
    locale: 'en_US',
    // Image comes from src/app/opengraph-image.tsx — a 1200x630 card. The old
    // 512x512 icon rendered as a small square in every social preview.
  },
  twitter: {
    card: 'summary_large_image',
    title: 'ASCEND — Turn Goals into Action',
    description: 'AI-powered goal tracking with gamification and honest coaching.',
  },
  manifest: '/manifest.webmanifest',
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: 'any' },
      { url: '/icon.svg', type: 'image/svg+xml' },
      { url: '/icon-192.png', sizes: '192x192', type: 'image/png' },
    ],
    apple: [
      { url: '/icon-192.png', sizes: '192x192', type: 'image/png' },
    ],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      'max-video-preview': -1,
      'max-image-preview': 'large',
      'max-snippet': -1,
    },
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen bg-[#0A0A1A] text-white antialiased">
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify({
            '@context': 'https://schema.org',
            '@type': 'WebApplication',
            name: 'ASCEND',
            applicationCategory: 'LifestyleApplication',
            description: 'AI-powered goal tracking with gamification and honest coaching.',
            url: process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000',
          }) }}
        />
        {children}
        <Toaster
          position="bottom-right"
          toastOptions={{
            style: {
              background: 'rgba(255, 255, 255, 0.05)',
              backdropFilter: 'blur(16px)',
              border: '1px solid rgba(255, 255, 255, 0.08)',
              color: '#FFFFFF',
            },
          }}
        />
        {/* Page views and Core Web Vitals (plan P8-10). Both no-op outside
            Vercel, so local development is unaffected. */}
        <Analytics />
        <SpeedInsights />
      </body>
    </html>
  );
}
