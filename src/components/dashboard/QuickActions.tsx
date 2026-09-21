import Link from 'next/link';
import GlassCard from '@/components/ui/GlassCard';

export function QuickActions() {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      <Link href="/goals/new"><GlassCard className="p-5 text-white hover:bg-white/10">Create a goal</GlassCard></Link>
      <Link href="/dashboard#today-tasks"><GlassCard className="p-5 text-white hover:bg-white/10">Add a task</GlassCard></Link>
    </div>
  );
}
