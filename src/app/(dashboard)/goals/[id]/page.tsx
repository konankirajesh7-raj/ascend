'use client';

import React, { use } from 'react';
import PageTransition from '@/components/ui/PageTransition';
import { GoalDetail } from '@/components/goals/GoalDetail';
import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';

export default function GoalDetailPage({ params }: { params: Promise<{ id: string }> }) {
  // Use React.use() to unwrap params since Next.js 16
  const { id } = use(params);

  return (
    <PageTransition className="min-h-screen bg-[#1A0A2E]/30 p-6 md:p-8">
      <div className="max-w-4xl mx-auto space-y-6">
        <Link href="/goals" className="inline-flex items-center gap-2 text-sm text-white/60 hover:text-white transition-colors">
          <ArrowLeft size={16} /> Back to Goals
        </Link>
        
        <GoalDetail goalId={id} />
      </div>
    </PageTransition>
  );
}