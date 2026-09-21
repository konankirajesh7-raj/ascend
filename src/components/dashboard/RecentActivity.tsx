import GlassCard from '@/components/ui/GlassCard';

export function RecentActivity() {
  return (
    <GlassCard className="p-6">
      <h2 className="mb-4 text-lg font-semibold text-white">Recent activity</h2>
      <p className="text-sm text-white/60">Your latest accomplishments will appear here.</p>
    </GlassCard>
  );
}
