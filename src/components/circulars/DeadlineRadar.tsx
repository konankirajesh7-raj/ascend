'use client';

import { useEffect, useState } from 'react';
import { AlertTriangle, Radar } from 'lucide-react';
import { deadlineRadar, type Load, type RadarWeek } from '@/lib/circulars/insights';
import { addDays, formatDay } from '@/lib/circulars/logic';
import { createClient } from '@/lib/supabase/client';
import { resolveUserFast } from '@/lib/supabase/currentUser';
import { localDateString } from '@/lib/utils/dates';

/**
 * The next four weeks, rated by how many separate notice deadlines fall in
 * each and how many hours of work are planned — so a heavy week shows up
 * while there is still time to start early.
 */

const LOAD_STYLE: Record<Load, { bar: string; text: string; label: string; height: string }> = {
  free: { bar: 'bg-white/10', text: 'text-white/45', label: 'Free', height: 'h-3' },
  light: { bar: 'bg-[#64FFDA]/60', text: 'text-[#64FFDA]', label: 'Light', height: 'h-8' },
  busy: { bar: 'bg-amber-400/70', text: 'text-amber-200', label: 'Busy', height: 'h-14' },
  heavy: { bar: 'bg-red-400/80', text: 'text-red-200', label: 'Heavy', height: 'h-20' },
};

const work = (minutes: number) => (minutes < 60 ? `${minutes} min` : `${Math.round(minutes / 60)} h`);

function weekLabel(week: RadarWeek, index: number) {
  if (index === 0) return 'This week';
  if (index === 1) return 'Next week';
  return `${formatDay(week.start).replace(/^\w+, /, '')}–${formatDay(week.end).replace(/^\w+, /, '')}`;
}

export default function DeadlineRadar() {
  const [weeks, setWeeks] = useState<RadarWeek[] | null>(null);
  const [open, setOpen] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      const supabase = createClient();
      const user = await resolveUserFast(supabase);
      if (!user) return;
      const today = localDateString();
      const until = addDays(today, 27);
      const [{ data: items }, { data: circulars }, { data: tasks }] = await Promise.all([
        supabase
          .from('circular_items')
          .select('title, due_date, kind, circular_id')
          .eq('user_id', user.id)
          .eq('done', false)
          .in('kind', ['deadline', 'fee', 'action'])
          .gte('due_date', today)
          .lte('due_date', until),
        supabase.from('circulars').select('id, title').eq('user_id', user.id).eq('status', 'committed'),
        supabase
          .from('tasks')
          .select('scheduled_date, duration_minutes')
          .eq('user_id', user.id)
          .eq('status', 'pending')
          .gte('scheduled_date', today)
          .lte('scheduled_date', until)
          .limit(1000),
      ]);
      if (cancelled) return;
      const titles = new Map(((circulars ?? []) as { id: string; title: string }[]).map((row) => [row.id, row.title]));
      const rows = ((items ?? []) as { title: string; due_date: string; kind: string; circular_id: string }[]).filter((item) => titles.has(item.circular_id));
      // A "last date" line restates the date of the step due that day; count the step once.
      const stepDays = new Set(rows.filter((item) => item.kind !== 'deadline').map((item) => `${item.circular_id}:${item.due_date}`));
      const deadlines = rows
        .filter((item) => item.kind !== 'deadline' || !stepDays.has(`${item.circular_id}:${item.due_date}`))
        .map((item) => ({ title: item.title, date: item.due_date, notice: titles.get(item.circular_id) ?? null }));
      setWeeks(deadlineRadar(deadlines, (tasks ?? []) as { scheduled_date: string; duration_minutes: number | null }[], today));
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, []);

  if (!weeks) return null;
  const heavy = weeks.findIndex((week) => week.load === 'heavy');

  return (
    <section aria-labelledby="radar-heading" className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
      <h2 id="radar-heading" className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-white/60">
        <Radar size={15} className="text-[#64FFDA]" /> Deadline radar — next 4 weeks
      </h2>
      {heavy >= 0 && (
        <p className="mt-2 flex items-start gap-1.5 text-xs text-red-200">
          <AlertTriangle size={13} className="mt-0.5 flex-shrink-0" />
          {heavy === 0 ? 'This week is heavy' : `${weekLabel(weeks[heavy], heavy)} is heavy`} — {weeks[heavy].deadlines.length} deadlines
          {weeks[heavy].taskMinutes >= 60 ? ` and ${Math.round(weeks[heavy].taskMinutes / 60)} h of planned work` : ''}. Start the earliest ones now.
        </p>
      )}
      <div className="mt-3 grid grid-cols-4 items-end gap-2">
        {weeks.map((week, index) => {
          const style = LOAD_STYLE[week.load];
          return (
            <button
              key={week.start}
              type="button"
              onClick={() => setOpen(open === index ? null : index)}
              aria-expanded={open === index}
              aria-label={`${weekLabel(week, index)}: ${style.label}, ${week.deadlines.length} due, ${work(week.taskMinutes)} of work planned`}
              className={`flex flex-col items-center gap-1.5 rounded-xl p-2 text-center transition hover:bg-white/[0.05] ${open === index ? 'bg-white/[0.06]' : ''}`}
            >
              <span className="flex h-20 w-full items-end justify-center">
                <span className={`w-full max-w-12 rounded-md ${style.bar} ${style.height}`} />
              </span>
              <span className={`text-[11px] font-semibold ${style.text}`}>{style.label}</span>
              <span className="text-[11px] leading-tight text-white/60">{weekLabel(week, index)}</span>
              <span className="text-[10px] text-white/40">
                {week.deadlines.length} due · {work(week.taskMinutes)}
              </span>
            </button>
          );
        })}
      </div>
      {open !== null && (
        <ul className="mt-2 space-y-1 border-t border-white/10 pt-2">
          {weeks[open].deadlines.length ? (
            weeks[open].deadlines.map((deadline) => (
              <li key={`${deadline.date}-${deadline.title}`} className="flex gap-2 text-xs text-white/75">
                <span className="w-20 flex-shrink-0 text-white/45">{formatDay(deadline.date)}</span>
                <span className="min-w-0 flex-1">
                  {deadline.title}
                  {deadline.notice && <span className="text-white/40"> · {deadline.notice}</span>}
                </span>
              </li>
            ))
          ) : (
            <li className="text-xs text-white/45">No notice deadlines that week.</li>
          )}
        </ul>
      )}
    </section>
  );
}
