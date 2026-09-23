'use client';

import React, { use } from 'react';
import PageTransition from '@/components/ui/PageTransition';
import { GoalDetail } from '@/components/goals/GoalDetail';
import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';

export default function GoalDetailPage({
  params,
}: {
  params: Promise<{ id: string }> | { id: string };
}) {
  const routerParams = useParams();
  const unwrappedParams = params
    ? typeof (params as { then?: unknown }).then === 'function'
      ? use(params as Promise<{ id: string }>)
      : (params as { id: string })
    : null;

  const id = (routerParams?.id as string) || unwrappedParams?.id || '';

  return (
    <PageTransition className="min-h-screen bg-[#1A0A2E]/30 p-6 md:p-8">
      <div className="max-w-4xl mx-auto space-y-6">
        <Link
          href="/goals"
          className="inline-flex items-center gap-2 text-sm text-white/60 hover:text-white transition-colors"
        >
          <ArrowLeft size={16} /> Back to Goals
        </Link>

        {id ? (
          <GoalDetail goalId={id} />
        ) : (
          <div className="py-12 text-center text-sm text-white/50">Loading goal...</div>
        )}
      </div>
    </PageTransition>
  );
}