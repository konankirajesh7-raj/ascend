'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Bell, CalendarDays, Check, ChevronDown, Mail, MessageCircle, Newspaper } from 'lucide-react';
import { useCircularList } from '@/lib/hooks/useCirculars';
import { usePushNotifications } from '@/lib/hooks/usePushNotifications';
import { useRoutine } from '@/lib/hooks/useStudentProfile';

type SetupRowProps = {
  icon: typeof CalendarDays;
  title: string;
  detail: string;
  state: string;
  complete?: boolean;
  unavailable?: boolean;
  action?: React.ReactNode;
};

function SetupRow({ icon: Icon, title, detail, state, complete = false, unavailable = false, action }: SetupRowProps) {
  return (
    <li className="flex items-start gap-3 py-3">
      <span
        aria-hidden="true"
        className={`mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full ${
          complete ? 'bg-success-soft text-success-ink' : unavailable ? 'bg-surface-2 text-subtle' : 'bg-primary/10 text-primary-ink'
        }`}
      >
        {complete ? <Check size={16} /> : <Icon size={16} />}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <p className="text-sm font-semibold text-fg">{title}</p>
          <span className={`text-xs ${complete ? 'text-success-ink' : unavailable ? 'text-subtle' : 'text-muted'}`}>
            {state}
          </span>
        </div>
        <p className="mt-1 text-xs leading-relaxed text-muted">{detail}</p>
      </div>
      {action ? <div className="shrink-0 self-center">{action}</div> : null}
    </li>
  );
}

const actionClass =
  'inline-flex min-h-9 items-center justify-center rounded-lg border border-border px-3 text-xs font-medium text-fg-soft transition hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary';

export default function SetupChecklist() {
  const { blocks, isLoading: isRoutineLoading } = useRoutine();
  const { circulars, isLoading: areNoticesLoading } = useCircularList();
  const { permission, isPending, subscribe } = usePushNotifications();
  const [pushChecked, setPushChecked] = useState(false);
  const [deviceHasPush, setDeviceHasPush] = useState(false);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    let active = true;

    if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
      queueMicrotask(() => {
        if (active) setPushChecked(true);
      });
      return () => {
        active = false;
      };
    }

    void navigator.serviceWorker
      .getRegistration()
      .then((registration) => registration?.pushManager.getSubscription() ?? null)
      .then((subscription) => {
        if (!active) return;
        setDeviceHasPush(Boolean(subscription));
        setPushChecked(true);
      })
      .catch(() => {
        if (active) setPushChecked(true);
      });

    return () => {
      active = false;
    };
  }, []);

  const enablePush = async () => {
    const result = await subscribe();
    if (result.ok) {
      setDeviceHasPush(true);
      toast.success('Reminders are on for this device.');
    } else {
      toast.error(result.reason);
    }
  };

  const pushUnavailable = permission === 'unsupported';
  const pushBlocked = permission === 'denied';
  const completedSteps = [
    !isRoutineLoading && blocks.length > 0,
    pushChecked && deviceHasPush,
    !areNoticesLoading && circulars.length > 0,
  ].filter(Boolean).length;

  return (
    <section
      data-tour="today-setup"
      aria-labelledby="today-setup-title"
      className="rounded-2xl border border-border bg-surface p-4 shadow-card sm:p-5"
    >
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls="today-setup-list"
        onClick={() => setExpanded((value) => !value)}
        className="flex min-h-11 w-full items-center justify-between gap-3 text-left"
      >
        <span className="min-w-0">
          <span id="today-setup-title" className="block text-base font-bold text-fg">Get set up</span>
          <span className="mt-0.5 block text-xs text-muted">Timetable, reminders, and your first notice · {completedSteps}/3 ready</span>
        </span>
        <ChevronDown size={18} className={`shrink-0 text-muted transition-transform ${expanded ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>

      <div id="today-setup-list" hidden={!expanded}>
        <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
          <p className="text-xs text-muted">Connect what is available; skip anything you do not need.</p>
          <Link href="/help" className="text-xs font-medium text-primary-ink underline-offset-4 hover:underline">
            How ASCEND works
          </Link>
        </div>

      <ul className="divide-y divide-border">
        <SetupRow
          icon={CalendarDays}
          title="Timetable"
          detail={isRoutineLoading ? 'Checking your saved timetable.' : blocks.length ? 'Your weekly classes are saved in your profile.' : 'Add your weekly classes so Today can show the shape of your day.'}
          state={isRoutineLoading ? 'Checking' : blocks.length ? 'Added' : 'Not set up'}
          complete={!isRoutineLoading && blocks.length > 0}
          action={<Link className={actionClass} href="/profile?tab=routine">{blocks.length ? 'View' : 'Add'}</Link>}
        />

        <SetupRow
          icon={Bell}
          title="Notifications"
          detail={pushUnavailable ? 'Push reminders are not supported in this browser.' : pushBlocked ? 'Notifications are blocked by your browser. Allow them in site settings to continue.' : 'Optional study reminders for this device.'}
          state={pushUnavailable ? 'Unavailable here' : pushBlocked ? 'Blocked in browser' : !pushChecked ? 'Checking' : deviceHasPush ? 'On for this device' : 'Optional'}
          complete={pushChecked && deviceHasPush}
          unavailable={pushUnavailable || pushBlocked}
          action={pushUnavailable || pushBlocked ? null : deviceHasPush ? <Link className={actionClass} href="/settings">Settings</Link> : (
            <button type="button" className={actionClass} onClick={() => void enablePush()} disabled={isPending || !pushChecked}>
              {isPending ? 'Enabling…' : 'Enable'}
            </button>
          )}
        />

        <SetupRow
          icon={Mail}
          title="Gmail"
          detail="A Gmail connection is not available in this ASCEND build yet."
          state="Not available yet"
          unavailable
        />

        <SetupRow
          icon={MessageCircle}
          title="WhatsApp"
          detail="A WhatsApp connection is not available in this ASCEND build yet."
          state="Not available yet"
          unavailable
        />

        <SetupRow
          icon={Newspaper}
          title="First notice"
          detail={areNoticesLoading ? 'Checking your inbox.' : circulars.length ? 'Your inbox already has a saved notice.' : 'Add or upload a college notice in Inbox to turn its dates into things to do.'}
          state={areNoticesLoading ? 'Checking' : circulars.length ? 'Added' : 'Ready when you are'}
          complete={!areNoticesLoading && circulars.length > 0}
          action={<Link className={actionClass} href="/inbox">Open Inbox</Link>}
        />
      </ul>
      </div>
    </section>
  );
}
