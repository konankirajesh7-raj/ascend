'use client';

import PageTransition from '@/components/ui/PageTransition';
import ChatInterface from '@/components/coach/ChatInterface';

export default function CoachPage() {
  return (
    <PageTransition className="min-h-screen bg-[#0A192F] p-4 md:p-8">
      <div className="mx-auto max-w-5xl">
        <ChatInterface />
      </div>
    </PageTransition>
  );
}