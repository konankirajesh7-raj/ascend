import type { Metadata } from 'next';
import { Toaster } from 'sonner';
import './globals.css';
import KeyboardShortcuts from '@/components/layout/KeyboardShortcuts';

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000'),
  title: 'ASCEND — Turn Goals into Action',
  description:
    'Ascend turns your goals into daily and weekly action, rewards consistency with points, levels, and badges, and pairs it all with an AI coach that gives it to you straight when you\'re falling behind.',
  keywords: ['goal tracking', 'AI coach', 'habit tracker', 'gamification', 'personal growth'],
  openGraph: {
    title: 'ASCEND — Turn Goals into Action',
    description: 'AI-powered goal tracking with gamification and honest coaching.',
    type: 'website',
    url: '/',
  },
  twitter: { card: 'summary_large_image', title: 'ASCEND — Turn Goals into Action', description: 'AI-powered goal tracking with gamification and honest coaching.' },
  manifest: '/manifest.webmanifest',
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
        <KeyboardShortcuts />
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
      </body>
    </html>
  );
}
