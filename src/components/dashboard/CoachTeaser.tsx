'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Sparkles } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { resolveUserFast } from '@/lib/supabase/currentUser';

interface CoachTeaserProps {
  /** Today's numbers, used for the honest fallback line before any AI history exists. */
  completed: number;
  total: number;
}

/** First sentence, capped, so the banner never wraps into a paragraph. */
function firstLine(content: string) {
  const cleaned = content.replace(/\s+/g, ' ').trim();
  const sentenceEnd = cleaned.search(/[.!?](\s|$)/);
  const sentence = sentenceEnd > 0 ? cleaned.slice(0, sentenceEnd + 1) : cleaned;
  return sentence.length > 140 ? `${sentence.slice(0, 137)}…` : sentence;
}

export function CoachTeaser({ completed, total }: CoachTeaserProps) {
  const supabase = useMemo(() => createClient(), []);
  const [insight, setInsight] = useState<string | null>(null);

  // The banner used to show a hardcoded sentence, which made the coach look
  // live when it had never spoken. Read the real last thing it said instead:
  // most recent assistant chat turn, then the most recent daily summary.
  useEffect(() => {
    let cancelled = false;

    void (async () => {
      const user = await resolveUserFast(supabase);
      if (!user || cancelled) return;

      const { data: message } = await supabase
        .from('coach_messages')
        .select('content')
        .eq('user_id', user.id)
        .eq('role', 'assistant')
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (cancelled) return;
      if (message?.content) {
        setInsight(firstLine(message.content as string));
        return;
      }

      const { data: summary } = await supabase
        .from('summaries')
        .select('content')
        .eq('user_id', user.id)
        .eq('type', 'daily')
        .order('period_start', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (!cancelled && summary?.content) {
        setInsight(firstLine(summary.content as string));
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [supabase]);

  const fallback =
    total === 0
      ? 'Nothing scheduled today. Book one routine and the coach has something to work with.'
      : completed === total
      ? 'Every task today is done. That is what a streak is made of.'
      : `${completed} of ${total} done. Finish the rest before the day closes.`;

  return (
    <Link
      href="/coach"
      className="group flex items-center gap-3 rounded-2xl border border-[#64FFDA]/30 bg-[#64FFDA]/10 px-4 py-2.5 backdrop-blur-md transition-all hover:border-[#64FFDA]/50 hover:bg-[#64FFDA]/20"
    >
      <div className="rounded-xl bg-[#64FFDA]/20 p-2 text-[#64FFDA]">
        <Sparkles size={18} />
      </div>
      <div className="min-w-0">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-[#64FFDA]">
          <span>Coach Insight</span>
          <ArrowRight size={12} className="transition-transform group-hover:translate-x-1" />
        </div>
        <p className="line-clamp-1 text-xs text-white/80">{insight ?? fallback}</p>
      </div>
    </Link>
  );
}

export default CoachTeaser;
