'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { attendanceBySubject } from '@/lib/attendance/logic';
import { useClientToday } from '@/lib/hooks/useClientToday';
import { useAttendance } from '@/lib/hooks/useAttendance';

export default function AttendanceSummary() {
  const { routine, exceptions, marks, term, threshold, isLoading, error } = useAttendance();
  const today = useClientToday();
  const [nowMinutes, setNowMinutes] = useState<number | null>(null);

  useEffect(() => {
    const updateClock = () => {
      const now = new Date();
      setNowMinutes(now.getHours() * 60 + now.getMinutes());
    };
    updateClock();
    const interval = setInterval(updateClock, 60_000);
    return () => clearInterval(interval);
  }, []);

  const summary = useMemo(() => {
    if (!today || nowMinutes === null || !term.term_start || !term.term_end) return [];
    return attendanceBySubject({ today, nowMinutes, threshold, term, routine, exceptions, marks });
  }, [exceptions, marks, nowMinutes, routine, term, threshold, today]);

  return (
    <section className="rounded-2xl border border-border bg-surface p-4 md:p-5" aria-labelledby="attendance-summary-title">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 id="attendance-summary-title" className="text-lg font-bold text-fg">Class attendance</h2>
          <p className="mt-0.5 text-xs text-muted">Goal: keep each subject at or above {threshold}%.</p>
        </div>
        <span className="text-xs text-subtle">Unmarked past classes count as absent.</span>
      </div>

      {isLoading ? (
        <p className="mt-4 text-sm text-muted" role="status">Loading attendance…</p>
      ) : error ? (
        <p className="mt-4 text-sm text-danger-ink" role="alert">Attendance could not be loaded.</p>
      ) : !term.term_start || !term.term_end ? (
        <p className="mt-4 rounded-xl bg-surface-2 p-3 text-sm text-muted">
          Add your term start and end dates in <Link href="/profile?tab=academic" className="font-semibold text-primary-ink hover:underline">Profile</Link> to see subject attendance and remaining classes.
        </p>
      ) : !today || nowMinutes === null ? (
        <p className="mt-4 text-sm text-muted" role="status">Preparing attendance…</p>
      ) : summary.length === 0 ? (
        <p className="mt-4 rounded-xl bg-surface-2 p-3 text-sm text-muted">Mark a class as present or absent in Calendar to start tracking attendance.</p>
      ) : (
        <ul className="mt-4 divide-y divide-border">
          {summary.map((item) => (
            <li key={item.subject} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-fg">{item.subject}</p>
                <p className="text-xs text-muted">{item.attended} present · {item.held} classes held</p>
              </div>
              <div className="text-right">
                <p className={`text-lg font-bold tabular-nums ${(item.percent ?? 0) >= threshold ? 'text-success-ink' : 'text-warning-ink'}`}>
                  {item.percent === null ? '—' : `${item.percent}%`}
                </p>
                <p className="max-w-64 text-xs text-muted">
                  {item.percent === null
                    ? `${item.futureSessions} class${item.futureSessions === 1 ? '' : 'es'} remaining this term`
                    : item.percent >= threshold
                      ? item.canMissMore === null
                        ? 'Attend each remaining class to keep this goal'
                        : `Can miss ${item.canMissMore} more and stay ≥ ${threshold}%`
                      : item.attendNext === null
                        ? 'Even attending every remaining class will not reach this goal'
                        : `Attend the next ${item.attendNext} to reach ${threshold}%`}
                </p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
