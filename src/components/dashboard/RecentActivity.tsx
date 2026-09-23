'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import { formatDistanceToNow } from 'date-fns';
import { Award, CheckCircle2, SkipForward } from 'lucide-react';
import GlassCard from '@/components/ui/GlassCard';
import { useProgressStats } from '@/lib/hooks/useProgressStats';
import { getBadgeDefinition, useEarnedBadges } from '@/lib/utils/badges';

interface ActivityEntry {
  id: string;
  at: string;
  kind: 'completed' | 'skipped' | 'badge';
  title: string;
  detail: string | null;
  href: string;
}

const MAX_ENTRIES = 6;

export function RecentActivity() {
  const { tasks, isLoading } = useProgressStats();
  const { earned, isLoading: badgesLoading } = useEarnedBadges();

  const entries = useMemo<ActivityEntry[]>(() => {
    const completions: ActivityEntry[] = tasks
      .filter((task) => task.status === 'completed' && task.completed_at)
      .map((task) => ({
        id: `task-${task.id}`,
        at: task.completed_at as string,
        kind: 'completed' as const,
        title: task.title,
        detail: task.points_earned > 0 ? `+${task.points_earned} XP` : null,
        href: `/goals/${task.goal_id}`,
      }));

    // Skips are part of an honest record — hiding them would make the feed a
    // highlight reel rather than a log of what actually happened.
    const skips: ActivityEntry[] = tasks
      .filter((task) => task.status === 'skipped')
      .map((task) => ({
        id: `skip-${task.id}`,
        at: `${task.scheduled_date}T23:59:59`,
        kind: 'skipped' as const,
        title: task.title,
        detail: task.skip_reason,
        href: `/goals/${task.goal_id}`,
      }));

    const badges: ActivityEntry[] = earned.map((row) => {
      const definition = getBadgeDefinition(row.slug);
      return {
        id: `badge-${row.id}`,
        at: row.earnedAt,
        kind: 'badge' as const,
        title: definition ? `${definition.icon} ${definition.name}` : 'Badge unlocked',
        detail: definition ? `+${definition.points_value} XP` : null,
        href: '/badges',
      };
    });

    return [...completions, ...skips, ...badges]
      .filter((entry) => !Number.isNaN(new Date(entry.at).getTime()))
      .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())
      .slice(0, MAX_ENTRIES);
  }, [tasks, earned]);

  const iconFor = (kind: ActivityEntry['kind']) => {
    if (kind === 'completed') return <CheckCircle2 size={15} className="text-emerald-400" />;
    if (kind === 'skipped') return <SkipForward size={15} className="text-amber-400" />;
    return <Award size={15} className="text-[#FFD93D]" />;
  };

  return (
    <GlassCard className="p-6">
      <h2 className="mb-4 text-lg font-semibold text-white">Recent activity</h2>

      {isLoading || badgesLoading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((item) => (
            <div key={item} className="h-10 animate-pulse rounded-lg bg-white/5" />
          ))}
        </div>
      ) : entries.length === 0 ? (
        <p className="text-sm text-white/60">
          Nothing logged yet. Complete a routine and it shows up here.
        </p>
      ) : (
        <ul className="space-y-1">
          {entries.map((entry) => (
            <li key={entry.id}>
              <Link
                href={entry.href}
                className="flex items-start gap-3 rounded-lg px-2 py-2 transition-colors hover:bg-white/5"
              >
                <span className="mt-0.5 shrink-0">{iconFor(entry.kind)}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm text-white">{entry.title}</span>
                  <span className="block text-[11px] text-white/45">
                    {formatDistanceToNow(new Date(entry.at), { addSuffix: true })}
                    {entry.detail ? ` · ${entry.detail}` : ''}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </GlassCard>
  );
}

export default RecentActivity;
