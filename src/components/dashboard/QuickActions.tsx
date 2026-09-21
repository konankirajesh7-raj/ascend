'use client';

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
      color: '#A855F7',
    },
    {
      title: 'Consult AI Coach',
      description: 'Get honest, data-grounded performance feedback',
      href: '/coach',
      icon: Bot,
      color: '#64FFDA',
    },
    {
      title: 'Analyze Progress',
      description: 'Review consistency rates and completion trends',
      href: '/progress',
      icon: TrendingUp,
      color: '#00D4FF',
    },
    {
      title: 'View Badges',
      description: 'Check unlocked achievements and streak milestones',
      href: '/badges',
      icon: Award,
      color: '#FFD93D',
    },
  ];

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
      {actions.map((action) => {
        const Icon = action.icon;
        return (
          <Link key={action.href} href={action.href} className="group block">
            <GlassCard
              className="p-5 h-full transition-all duration-300 group-hover:-translate-y-0.5 group-hover:bg-white/[0.08]"
              style={{ borderLeftColor: action.color, borderLeftWidth: 3 }}
            >
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-3">
                  <div
                    className="p-2.5 rounded-xl"
                    style={{ backgroundColor: `${action.color}20`, color: action.color }}
                  >
                    <Icon size={20} />
                  </div>
                  <div>
                    <h3 className="font-semibold text-white group-hover:text-white transition-colors">
                      {action.title}
                    </h3>
                    <p className="text-xs text-white/60 mt-0.5">{action.description}</p>
                  </div>
                </div>
                <ArrowRight
                  size={16}
                  className="text-white/40 group-hover:text-white group-hover:translate-x-1 transition-all mt-1"
                />
              </div>
            </GlassCard>
          </Link>
        );
      })}
    </div>
  );
}
