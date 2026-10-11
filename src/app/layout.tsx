import type { Metadata, Viewport } from 'next';
import { Analytics } from '@vercel/analytics/next';
import { SpeedInsights } from '@vercel/speed-insights/next';
import ThemeProvider from '@/components/theme/ThemeProvider';
import AppToaster from '@/components/theme/AppToaster';
import './globals.css';

export const viewport: Viewport = {
  // The browser bar follows the device setting; the in-app switch cannot reach it.
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#F7F7F8' },
    { media: '(prefers-color-scheme: dark)', color: '#0B0B0E' },
  ],
  width: 'device-width',
  initialScale: 1,
  maximumScale: 5,
};

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000'),
  title: {
    default: 'ASCEND — College notices into action',
    template: '%s | ASCEND',
  },
  description:
    'Upload a college circular and ASCEND turns its deadlines, documents and fees into tasks planned around your timetable — then keeps you on track with reminders, a checklist, a deadline calendar and an honest AI coach. English and Telugu.',
  keywords: ['college circular', 'notice to tasks', 'deadline tracker', 'student planner', 'scholarship deadlines', 'AI coach', 'Telugu', 'timetable'],
  authors: [{ name: 'ASCEND' }],
  creator: 'ASCEND',
  publisher: 'ASCEND',
  applicationName: 'ASCEND',
  openGraph: {
    title: 'ASCEND — College notices into action',
    description: 'Upload a college circular and get its deadlines, documents and fees as tasks planned around your timetable — with reminders, a checklist and an honest AI coach.',
    type: 'website',
    url: '/',
    siteName: 'ASCEND',
    locale: 'en_US',
    // Image comes from src/app/opengraph-image.tsx — a 1200x630 card. The old
    // 512x512 icon rendered as a small square in every social preview.
  },
  twitter: {
    card: 'summary_large_image',
    title: 'ASCEND — College notices into action',
    description: 'Upload a college circular and get its deadlines, documents and fees as tasks planned around your timetable — with reminders, a checklist and an honest AI coach.',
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
    // next-themes sets the theme class on <html> before hydration, so React
    // must not treat that attribute as a mismatch.
    <html lang="en" suppressHydrationWarning>
      <body className="min-h-screen bg-bg text-fg antialiased">
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify({
            '@context': 'https://schema.org',
            '@type': 'WebApplication',
            name: 'ASCEND',
            applicationCategory: 'LifestyleApplication',
            description: 'Upload a college circular and get its deadlines, documents and fees as tasks planned around your timetable — with reminders, a checklist and an honest AI coach.',
            url: process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000',
          }) }}
        />
        <ThemeProvider>
          {children}
          <AppToaster />
        </ThemeProvider>
        {/* Page views and Core Web Vitals (plan P8-10). Both no-op outside
            Vercel, so local development is unaffected. */}
        <Analytics />
        <SpeedInsights />
      </body>
    </html>
  );
}
