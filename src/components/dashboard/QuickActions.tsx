'use client';

import { tintStyle } from '@/lib/utils/tint';
import Link from 'next/link';
import { Target, Bot, TrendingUp, Award, ArrowRight } from 'lucide-react';
import GlassCard from '@/components/ui/GlassCard';

export function QuickActions() {
  const actions = [
    {
      title: 'Create a Goal',
      description: 'Break down an ambition into daily milestones',
      href: '/goals/new',
      icon: Target,
      color: '#9333EA',
    },
    {
      title: 'Consult AI Coach',
      description: 'Get honest, data-grounded performance feedback',
      href: '/coach',
      icon: Bot,
      color: '#4F46E5',
    },
    {
      title: 'Analyze Progress',
      description: 'Review consistency rates and completion trends',
      href: '/progress',
      icon: TrendingUp,
      color: '#0284C7',
    },
    {
      title: 'View Badges',
      description: 'Check unlocked achievements and streak milestones',
      href: '/badges',
      icon: Award,
      color: '#D97706',
    },
  ];

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
      {actions.map((action) => {
        const Icon = action.icon;
        return (
          <Link key={action.href} href={action.href} className="group block">
            <GlassCard
              className="p-5 h-full transition-all duration-300 group-hover:-translate-y-0.5 group-hover:bg-surface-3"
              style={{ borderLeftColor: action.color, borderLeftWidth: 3 }}
            >
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-3">
                  <div
                    className="p-2.5 rounded-xl"
                    style={tintStyle(action.color)}
                  >
                    <Icon size={20} />
                  </div>
                  <div>
                    <h3 className="font-semibold text-fg group-hover:text-fg transition-colors">
                      {action.title}
                    </h3>
                    <p className="text-xs text-muted mt-0.5">{action.description}</p>
                  </div>
                </div>
                <ArrowRight
                  size={16}
                  className="text-subtle group-hover:text-fg group-hover:translate-x-1 transition-all mt-1"
                />
              </div>
            </GlassCard>
          </Link>
        );
      })}
    </div>
  );
}
