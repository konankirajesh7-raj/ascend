'use client';

import { useEffect, useState } from 'react';
import { toastError, toastSuccess } from '@/components/ui/toast';
import type { AttendanceMark, AttendanceStatus, ClassSession } from '@/lib/hooks/useAttendance';
import { toMinutes } from '@/lib/profile/routine';

interface AttendanceClassListProps {
  date: string;
  today: string;
  sessions: ClassSession[];
  marks: AttendanceMark[];
  onMark: (session: ClassSession, date: string, status: AttendanceStatus) => Promise<unknown>;
  onCancelClass: (session: ClassSession) => Promise<void>;
}

const STATUS_LABEL: Record<AttendanceStatus, string> = {
  present: 'Present',
  absent: 'Absent',
  cancelled: 'Cancelled',
};

function dayBefore(date: string) {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() - 1);
  return value.toISOString().slice(0, 10);
}

function clock(value: string) {
  return value.slice(0, 5);
}

export default function AttendanceClassList({ date, today, sessions, marks, onMark, onCancelClass }: AttendanceClassListProps) {
  const [busyId, setBusyId] = useState<string | null>(null);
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

  const record = async (session: ClassSession, status: AttendanceStatus) => {
    const busyKey = `${session.source}:${session.id}`;
    setBusyId(busyKey);
    try {
      await onMark(session, date, status);
      toastSuccess(`${session.label}: ${STATUS_LABEL[status].toLowerCase()} recorded.`);
    } catch (error) {
      toastError(error instanceof Error ? error.message : 'Could not mark attendance.');
    } finally {
      setBusyId(null);
    }
  };

  const cancel = async (session: ClassSession) => {
    if (!session.routine_block_id || !window.confirm(`Cancel ${session.label} on ${date}?`)) return;
    setBusyId(`${session.source}:${session.id}`);
    try {
      await onCancelClass(session);
      toastSuccess(`${session.label} removed from that day.`);
    } catch (error) {
      toastError(error instanceof Error ? error.message : 'Could not cancel this class.');
    } finally {
      setBusyId(null);
    }
  };

  if (!sessions.length) {
    return <p className="rounded-xl border border-dashed border-border px-3 py-4 text-sm text-muted">No classes scheduled for this date.</p>;
  }

  return (
    <ul className="space-y-2">
      {sessions.map((session) => {
        const mark = marks.find((item) => item.class_date === date && (
          session.routine_block_id ? item.routine_block_id === session.routine_block_id : item.exception_id === session.exception_id
        ));
        const busy = busyId === `${session.source}:${session.id}`;
        const canMarkForSession = date === dayBefore(today) || (
          date === today &&
          nowMinutes !== null &&
          (toMinutes(session.end_time) ?? Number.POSITIVE_INFINITY) <= nowMinutes
        );
        return (
          <li key={session.id} className="rounded-xl border border-border bg-surface p-3">
            <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
              <span className="w-24 flex-shrink-0 text-xs font-medium tabular-nums text-muted">{clock(session.start_time)}–{clock(session.end_time)}</span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-fg">{session.label}</p>
                <p className="text-xs text-muted">{session.source === 'exception' ? 'Extra class' : session.kind === 'lab' ? 'Lab' : 'Class'}{session.location ? ` · ${session.location}` : ''}</p>
              </div>
              {session.routine_block_id && (
                <button type="button" disabled={busy} onClick={() => void cancel(session)} className="min-h-9 rounded-lg px-2 text-xs text-muted hover:bg-danger/10 hover:text-danger-ink disabled:opacity-50">
                  Cancel this class
                </button>
              )}
            </div>
            <div className="mt-3 border-t border-border pt-2">
              {mark ? (
                <p className="text-xs text-muted" aria-live="polite">Attendance recorded: <span className="font-semibold text-fg">{STATUS_LABEL[mark.status]}</span>{mark.points_awarded > 0 ? ` · +${mark.points_awarded} points` : ''}</p>
              ) : date === today || date === dayBefore(today) ? (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="mr-1 text-xs text-muted">Mark attendance</span>
                  {(['present', 'absent', 'cancelled'] as const).map((status) => (
                    <button key={status} type="button" disabled={busy || (status !== 'cancelled' && !canMarkForSession)} onClick={() => void record(session, status)} className="min-h-9 rounded-lg border border-border px-2.5 text-xs font-medium text-fg-soft hover:border-primary/40 hover:bg-primary/10 disabled:opacity-50">
                      {busy ? 'Saving…' : STATUS_LABEL[status]}
                    </button>
                  ))}
                  {!canMarkForSession && <span className="w-full text-xs text-subtle">Present or Absent is available after {clock(session.end_time)}.</span>}
                </div>
              ) : (
                <p className="text-xs text-subtle">Attendance can be marked today or yesterday.</p>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
