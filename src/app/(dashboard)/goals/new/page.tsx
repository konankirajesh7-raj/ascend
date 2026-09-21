'use client';

import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import GlassCard from '@/components/ui/GlassCard';
import GradientText from '@/components/ui/GradientText';
import PageTransition from '@/components/ui/PageTransition';
import GoalWizard, { type GoalWizardData } from '@/components/goals/GoalWizard';
import { useGoals } from '@/lib/hooks/useGoals';

export default function NewGoalPage() {
  const router = useRouter();
  const { createGoal } = useGoals();

  const handleSubmit = async (data: GoalWizardData) => {
    try {
      await createGoal(data);
      toast.success('Goal launched successfully!');
      router.push('/goals');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to create goal');
    }
  };

  return (
    <PageTransition className="min-h-screen p-4 md:p-8">
      <div className="mx-auto max-w-3xl space-y-6">
        <Link
          href="/goals"
          className="inline-flex items-center gap-2 text-sm text-white/60 hover:text-white transition-colors"
        >
          <ArrowLeft size={16} /> Back to goals
        </Link>

        <div>
          <h1 className="text-3xl font-bold">
            <GradientText from="#A855F7" to="#34D399">
              Create New Goal
            </GradientText>
          </h1>
          <p className="text-white/60 text-sm mt-1">
            Turn your aspiration into daily action backed by intelligent AI scheduling.
          </p>
        </div>

        <GlassCard className="p-6 md:p-8">
          <GoalWizard onSubmit={handleSubmit} />
        </GlassCard>
      </div>
    </PageTransition>
  );
}
