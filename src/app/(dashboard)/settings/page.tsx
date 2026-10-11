'use client';

import { useMemo, useRef, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  User,
  Sliders,
  Bell,
  Shield,
  Download,
  KeyRound,
  Trash2,
  Sparkles,
  Check,
  LogOut,
  Link2,
  Unlink,
  Camera,
  Send,
  Clock,
  CalendarDays,
  Locate,
  GraduationCap,
  ChevronRight,
} from 'lucide-react';
import type { UserIdentity } from '@supabase/supabase-js';
import GlassCard from '@/components/ui/GlassCard';
import GlowButton from '@/components/ui/GlowButton';
import GradientText from '@/components/ui/GradientText';
import Modal from '@/components/ui/Modal';
import PageTransition from '@/components/ui/PageTransition';
import ErrorBoundary from '@/components/ui/ErrorBoundary';
import { CardSkeleton } from '@/components/ui/Skeletons';
import Skeleton from '@/components/ui/Skeleton';
import EmptyState from '@/components/ui/EmptyState';
import AutomationSettings from '@/components/settings/AutomationSettings';
import ThemeToggle from '@/components/theme/ThemeToggle';
import { toastSuccess, toastError, toastInfo } from '@/components/ui/toast';
import { createClient } from '@/lib/supabase/client';
import { resolveUser } from '@/lib/supabase/currentUser';
import { useUser } from '@/lib/hooks/useUser';
import { usePushNotifications } from '@/lib/hooks/usePushNotifications';
import { localDateString } from '@/lib/utils/dates';

const TONE_PREVIEWS = {
  blunt:
    '"You dropped 3 evening study blocks this week for the same reason. Stop scheduling slots you know you\'ll skip."',
  balanced:
    '"Evenings aren\'t working well for you this week. Want to shift that block to the afternoon instead of writing it off again?"',
  gentle:
    '"Great job on your morning block yesterday! Evenings seemed a bit packed—let\'s find a time that feels lighter."',
};

// Slider positions, left (most direct) to right (softest).
const TONE_SCALE = ['blunt', 'balanced', 'gentle'] as const;
type Tone = (typeof TONE_SCALE)[number];

const NUDGE_OPTIONS = ['minimal', 'normal', 'aggressive'] as const;
type NudgeFrequency = (typeof NUDGE_OPTIONS)[number];

// Only used when the runtime cannot enumerate zones for us.
const FALLBACK_TIMEZONES = [
  'UTC',
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'Europe/London',
  'Europe/Paris',
  'Europe/Berlin',
  'Asia/Tokyo',
  'Asia/Kolkata',
  'Asia/Singapore',
  'Australia/Sydney',
];

const PROVIDER_LABELS: Record<string, string> = {
  google: 'Google',
  email: 'Email and password',
  github: 'GitHub',
  apple: 'Apple',
};

function readString(source: Record<string, unknown>, key: string, fallback: string) {
  const value = source[key];
  return typeof value === 'string' && value.length > 0 ? value : fallback;
}

export default function SettingsPage() {
  const router = useRouter();
  const { user, profile, profileLoaded, isLoading, signOut, updateProfile } = useUser();
  const { permission, subscribed, isPending: isPushPending, subscribe, unsubscribe } =
    usePushNotifications();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const timezones = useMemo(() => {
    try {
      const values = Intl.supportedValuesOf('timeZone');
      return values.length > 0 ? values : FALLBACK_TIMEZONES;
    } catch {
      return FALLBACK_TIMEZONES;
    }
  }, []);

  const defaultName = profile?.full_name ?? user?.user_metadata?.full_name ?? '';
  const defaultTimezone = profile?.timezone ?? 'UTC';
  const defaultTone = (profile?.coaching_tone ?? 'balanced') as Tone;

  const [enteredName, setEnteredName] = useState<string | null>(null);
  const [enteredTimezone, setEnteredTimezone] = useState<string | null>(null);
  const [enteredTone, setEnteredTone] = useState<Tone | null>(null);

  const name = enteredName ?? defaultName;
  const setName = setEnteredName;
  const timezone = enteredTimezone ?? defaultTimezone;
  const setTimezone = setEnteredTimezone;
  const tone = enteredTone ?? defaultTone;
  const setTone = setEnteredTone;

  // Derived from the profile the same way name/timezone/tone are above, so the
  // saved values show up as soon as the profile loads without an effect that
  // sets state during render.
  const savedPrefs = (profile?.notification_preferences ?? {}) as Record<string, unknown>;
  const [enteredNudge, setEnteredNudge] = useState<NudgeFrequency | null>(null);
  const [enteredQuietStart, setEnteredQuietStart] = useState<string | null>(null);
  const [enteredQuietEnd, setEnteredQuietEnd] = useState<string | null>(null);
  const [enteredSummaryTime, setEnteredSummaryTime] = useState<string | null>(null);
  const [enteredWeekStart, setEnteredWeekStart] = useState<0 | 1 | null>(null);

  const nudgeFrequency =
    enteredNudge ?? (readString(savedPrefs, 'nudge_frequency', 'normal') as NudgeFrequency);
  const setNudgeFrequency = setEnteredNudge;
  const quietStart = enteredQuietStart ?? readString(savedPrefs, 'quiet_hours_start', '22:00');
  const setQuietStart = setEnteredQuietStart;
  const quietEnd = enteredQuietEnd ?? readString(savedPrefs, 'quiet_hours_end', '07:00');
  const setQuietEnd = setEnteredQuietEnd;
  const summaryTime = enteredSummaryTime ?? readString(savedPrefs, 'daily_summary_time', '21:00');
  const setSummaryTime = setEnteredSummaryTime;
  const weekStartDay = enteredWeekStart ?? (savedPrefs.week_start_day === 0 ? 0 : 1);
  const setWeekStartDay = setEnteredWeekStart;

  const [deleteConfirmation, setDeleteConfirmation] = useState('');
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isUploadingAvatar, setIsUploadingAvatar] = useState(false);
  const [isSendingTest, setIsSendingTest] = useState(false);
  const [linkingProvider, setLinkingProvider] = useState<string | null>(null);
  const [refreshedIdentities, setRefreshedIdentities] = useState<UserIdentity[] | null>(null);

  if (isLoading) {
    return (
      <div className="mx-auto max-w-3xl space-y-6 py-6">
        <Skeleton variant="text" className="h-8 w-48" />
        <CardSkeleton label="Loading your profile" lines={3} />
        <CardSkeleton label="Loading your preferences" lines={4} />
        <CardSkeleton label="Loading your notification settings" lines={3} />
      </div>
    );
  }

  if (!user) {
    return (
      <EmptyState
        icon={User}
        tone="muted"
        title="You're signed out"
        description="Sign back in to change your coaching tone, reminders, and privacy settings."
        action={
          <GlowButton size="sm" onClick={() => router.push('/login')}>
            Go to sign in
          </GlowButton>
        }
      />
    );
  }

  const identities = refreshedIdentities ?? user.identities ?? [];
  const hasPasswordLogin =
    identities.some((identity) => identity.provider === 'email') ||
    user.app_metadata?.provider === 'email';
  const googleIdentity = identities.find((identity) => identity.provider === 'google') ?? null;
  const avatarUrl =
    profile?.avatar_url ?? (user.user_metadata?.avatar_url as string | undefined) ?? null;
  const detectedTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const toneIndex = Math.max(TONE_SCALE.indexOf(tone), 0);

  const refreshIdentities = async () => {
    try {
      const supabase = createClient();
      // Bounded, but a real server round-trip: identities must be fresh
      // right after linking or unlinking a provider.
      const data = { user: await resolveUser(supabase) };
      setRefreshedIdentities(data.user?.identities ?? []);
    } catch {
      // Leaving the previous list in place is better than blanking the card.
    }
  };

  const handleTogglePush = async () => {
    const result = subscribed ? await unsubscribe() : await subscribe();
    if (result.ok) {
      toastSuccess(subscribed ? 'Notifications turned off on this device.' : 'Notifications are on.');
    } else {
      toastError(result.reason);
    }
  };

  const handleSavePreferences = async () => {
    if (!timezones.includes(timezone)) {
      toastError(`"${timezone}" isn't a timezone we recognise. Pick one from the list.`);
      return;
    }

    // Until the real row has loaded, every field above is a default; saving
    // then would overwrite the user's actual preferences with those defaults.
    if (!profileLoaded || !profile) {
      toastError('Still loading your settings — try again in a moment.');
      return;
    }

    setIsSaving(true);
    try {
      const { error } = await updateProfile({
        full_name: name.trim() || null,
        timezone,
        coaching_tone: tone,
        // Merged over what is stored, so keys this card doesn't own survive.
        // `push` is deliberately left alone: whether *this* browser holds a
        // subscription says nothing about the account-wide preference, and
        // writing it here turned push off everywhere from any unsubscribed
        // device. The push toggle owns that key.
        notification_preferences: {
          ...savedPrefs,
          nudge_frequency: nudgeFrequency,
          quiet_hours_start: quietStart,
          quiet_hours_end: quietEnd,
          daily_summary_time: summaryTime,
          week_start_day: weekStartDay,
        },
      });
      if (error) {
        toastError('Could not save your settings. Try again in a moment.');
        return;
      }
      toastSuccess('Settings saved.');
    } catch {
      toastError('Could not save your settings. Try again in a moment.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleAvatarSelected = async (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      toastError('Choose an image file.');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      toastError('That image is over 2 MB. Pick a smaller one.');
      return;
    }

    setIsUploadingAvatar(true);
    try {
      const supabase = createClient();
      const extension = file.name.split('.').pop()?.toLowerCase() || 'jpg';
      const path = `${user.id}/${Date.now()}.${extension}`;

      const { error: uploadError } = await supabase.storage
        .from('avatars')
        .upload(path, file, { upsert: true, contentType: file.type });
      if (uploadError) throw uploadError;

      const { data } = supabase.storage.from('avatars').getPublicUrl(path);
      const result = await updateProfile({ avatar_url: data.publicUrl });
      if (result?.error) throw result.error;

      toastSuccess('Profile photo updated.');
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      toastError(
        /bucket|not found/i.test(message)
          ? 'Photo storage is not set up on this project yet, so the upload had nowhere to go.'
          : 'Could not upload that photo. Try again in a moment.'
      );
    } finally {
      setIsUploadingAvatar(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSendTestNotification = async () => {
    setIsSendingTest(true);
    try {
      const response = await fetch('/api/notifications/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'test',
          title: 'Test notification',
          body: 'If you can read this, your ASCEND reminders are wired up correctly.',
        }),
      });
      const payload = (await response.json()) as {
        error?: string;
        push?: { sent: number; failed: number };
      };
      if (!response.ok) throw new Error(payload.error ?? 'Send failed');

      if ((payload.push?.sent ?? 0) > 0) {
        toastSuccess('Test notification sent — check your device.');
      } else {
        toastInfo(
          'Saved to your in-app notifications. No subscribed device to push to yet — enable push above.'
        );
      }
    } catch {
      toastError('Could not send the test notification.');
    } finally {
      setIsSendingTest(false);
    }
  };

  const handleExportData = async () => {
    setIsExporting(true);
    try {
      const response = await fetch('/api/account');
      if (!response.ok) throw new Error('Export failed');
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `ascend-data-${localDateString()}.json`;
      // Attached, and revoked a tick later: Firefox ignores click() on a
      // detached anchor, and revoking in the same task can cancel the
      // download before the browser has started reading the blob.
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      toastSuccess('Your data is downloading.');
    } catch {
      toastError('Could not export your data. Try again in a moment.');
    } finally {
      setIsExporting(false);
    }
  };

  const handleSendResetPassword = async () => {
    if (!user.email) return;
    try {
      const supabase = createClient();
      const { error } = await supabase.auth.resetPasswordForEmail(user.email, {
        redirectTo: `${window.location.origin}/reset-password`,
      });
      if (error) throw error;
      toastSuccess('Password reset email sent.');
    } catch {
      toastError('Could not send the reset link.');
    }
  };

  const handleLinkGoogle = async () => {
    setLinkingProvider('google');
    try {
      const supabase = createClient();
      const { error } = await supabase.auth.linkIdentity({
        provider: 'google',
        options: { redirectTo: `${window.location.origin}/auth/callback` },
      });
      if (error) throw error;
      // A successful call redirects to Google; nothing else to do here.
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      toastError(
        /manual linking|not enabled/i.test(message)
          ? 'Account linking is turned off for this project. An admin has to enable it in Supabase first.'
          : 'Could not start linking your Google account.'
      );
      setLinkingProvider(null);
    }
  };

  const handleUnlink = async (identity: UserIdentity) => {
    if (identities.length < 2) {
      toastError('That is your only sign-in method — link another one before removing it.');
      return;
    }

    setLinkingProvider(identity.provider);
    try {
      const supabase = createClient();
      const { error } = await supabase.auth.unlinkIdentity(identity);
      if (error) throw error;
      await refreshIdentities();
      toastInfo(`${PROVIDER_LABELS[identity.provider] ?? identity.provider} disconnected.`);
    } catch {
      toastError('Could not disconnect that account.');
    } finally {
      setLinkingProvider(null);
    }
  };

  const handleDeleteAccount = async () => {
    if (deleteConfirmation !== 'DELETE') return;
    setIsDeleting(true);
    try {
      const response = await fetch('/api/account', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirmation: deleteConfirmation }),
      });
      if (!response.ok) throw new Error('Deletion failed');
      setShowDeleteModal(false);
      await signOut();
      toastInfo('Your account and everything in it has been deleted.');
      router.replace('/');
    } catch {
      toastError('Could not delete your account. Contact support.');
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    // Until the shared dashboard shell owns one keyed boundary (P7-24), this is
    // what gives /settings a transition at all.
    <PageTransition className="mx-auto max-w-3xl space-y-8 pb-24">
      <header>
        <h1 className="text-3xl font-extrabold text-fg">
          <GradientText>
            Account Settings
          </GradientText>
        </h1>
        <p className="mt-1 text-sm text-muted">
          Customize your coaching personality, notification routines, and privacy.
        </p>
      </header>

      {/* Studies, routine and documents live on their own page. */}
      <Link
        href="/profile"
        className="flex min-h-16 items-center gap-3 rounded-2xl border border-primary/25 bg-primary/5 px-5 py-4 transition hover:bg-primary/10"
      >
        <GraduationCap size={20} className="flex-shrink-0 text-primary-ink" />
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-fg">Academic profile, routine &amp; documents</span>
          <span className="block text-xs text-muted">College, year and branch · weekly timetable · certificates vault</span>
        </span>
        <ChevronRight size={18} className="text-subtle" />
      </Link>

      {/* 1. Profile Section */}
      <ErrorBoundary section="Profile details">
        <GlassCard className="p-6 space-y-4">
          <div className="flex items-center gap-2.5 pb-2 border-b border-border text-fg font-semibold">
            <User size={18} className="text-primary-ink" />
            <h2>Profile Details</h2>
          </div>

          <div className="flex items-center gap-4">
            <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded-full border border-border bg-surface">
              {avatarUrl ? (
                <Image
                  // Google avatars live on lh3.googleusercontent.com, which is
                  // not in images.remotePatterns yet; serving the original
                  // keeps this working without a config change.
                  unoptimized
                  src={avatarUrl}
                  alt="Your profile photo"
                  width={64}
                  height={64}
                  className="h-16 w-16 object-cover"
                />
              ) : (
                <span className="flex h-full w-full items-center justify-center text-subtle">
                  <User size={26} />
                </span>
              )}
            </div>

            <div className="space-y-1.5">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="sr-only"
                onChange={(e) => void handleAvatarSelected(e.target.files?.[0])}
              />
              <button
                type="button"
                disabled={isUploadingAvatar}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-border bg-surface px-4 text-xs font-semibold text-fg transition-colors hover:bg-surface-3 disabled:opacity-50"
              >
                <Camera size={14} />
                {isUploadingAvatar ? 'Uploading...' : avatarUrl ? 'Change photo' : 'Upload a photo'}
              </button>
              <p className="text-[11px] text-subtle">PNG, JPG or WebP, up to 2 MB.</p>
            </div>
          </div>

          <div>
            <label
              htmlFor="settings-full-name"
              className="block text-xs font-semibold uppercase tracking-wider text-muted mb-1.5"
            >
              Full Name
            </label>
            <input
              id="settings-full-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="min-h-11 w-full rounded-xl border border-border bg-surface px-4 py-2.5 text-sm text-fg placeholder:text-subtle focus:border-primary focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs text-muted pt-2">
            <div>
              <span className="block text-subtle mb-0.5">Email Address</span>
              <span className="text-fg font-medium">{user.email || 'N/A'}</span>
            </div>
            <div>
              <span className="block text-subtle mb-0.5">Member Since</span>
              <span className="text-fg font-medium">
                {new Date(user.created_at).toLocaleDateString(undefined, {
                  year: 'numeric',
                  month: 'long',
                  day: 'numeric',
                })}
              </span>
            </div>
          </div>
        </GlassCard>
      </ErrorBoundary>

      {/* 2. Preferences & Coaching Tone */}
      <ErrorBoundary section="Coaching preferences">
        <GlassCard className="p-6 space-y-6">
          <div className="flex items-center gap-2.5 pb-2 border-b border-border text-fg font-semibold">
            <Sliders size={18} className="text-primary-ink" />
            <h2>Coaching Personality & Preferences</h2>
          </div>

          {/* Timezone — the full IANA list, filtered as you type. */}
          <div>
            <label
              htmlFor="settings-timezone"
              className="block text-xs font-semibold uppercase tracking-wider text-muted mb-1.5"
            >
              Timezone
            </label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                id="settings-timezone"
                list="settings-timezone-options"
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                placeholder="Start typing a city or region"
                autoComplete="off"
                className="min-h-11 w-full rounded-xl border border-border bg-surface px-4 py-2.5 text-sm text-fg placeholder:text-subtle focus:border-primary focus:outline-none"
              />
              <datalist id="settings-timezone-options">
                {timezones.map((tz) => (
                  <option key={tz} value={tz} />
                ))}
              </datalist>
              <button
                type="button"
                onClick={() => setTimezone(detectedTimezone)}
                className="inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-border bg-surface px-3 text-xs font-semibold text-fg-soft transition-colors hover:bg-surface-3 hover:text-fg"
              >
                <Locate size={14} /> Use {detectedTimezone}
              </button>
            </div>
          </div>

          {/* Coaching Tone Slider */}
          <div className="space-y-3">
            <label
              htmlFor="settings-tone"
              className="block text-xs font-semibold uppercase tracking-wider text-muted"
            >
              Coaching Tone
            </label>
            <input
              id="settings-tone"
              type="range"
              min={0}
              max={TONE_SCALE.length - 1}
              step={1}
              value={toneIndex}
              onChange={(e) => setTone(TONE_SCALE[Number(e.target.value)])}
              aria-valuetext={tone}
              className="h-11 w-full cursor-pointer accent-primary"
            />
            <div className="flex justify-between text-[11px] text-muted">
              {TONE_SCALE.map((option) => (
                <span
                  key={option}
                  className={`capitalize ${option === tone ? 'font-semibold text-primary-ink' : ''}`}
                >
                  {option}
                </span>
              ))}
            </div>

            {/* Tone Preview Message */}
            <div className="rounded-xl border border-primary/30 bg-primary/10 p-4 text-xs">
              <p className="flex items-center gap-1.5 font-semibold text-primary-ink mb-1">
                <Sparkles size={14} /> Tone Preview ({tone}):
              </p>
              <p className="text-fg-soft italic leading-relaxed">{TONE_PREVIEWS[tone]}</p>
            </div>
          </div>

          {/* Daily summary time + week start day */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="settings-summary-time"
                className="block text-xs font-semibold uppercase tracking-wider text-muted mb-1.5"
              >
                Daily summary time
              </label>
              <input
                id="settings-summary-time"
                type="time"
                value={summaryTime}
                onChange={(e) => setSummaryTime(e.target.value)}
                className="min-h-11 w-full rounded-xl border border-border bg-surface px-3 py-2 text-sm text-fg focus:border-primary focus:outline-none"
              />
              <p className="mt-1 flex items-center gap-1 text-[11px] text-subtle">
                <Clock size={11} /> When your recap of the day arrives, in your timezone.
              </p>
            </div>

            <div>
              <span className="block text-xs font-semibold uppercase tracking-wider text-muted mb-1.5">
                Week starts on
              </span>
              <div className="grid grid-cols-2 gap-2" role="group" aria-label="Week start day">
                {([
                  { value: 0 as const, label: 'Sunday' },
                  { value: 1 as const, label: 'Monday' },
                ]).map(({ value, label }) => (
                  <button
                    key={label}
                    type="button"
                    aria-pressed={weekStartDay === value}
                    onClick={() => setWeekStartDay(value)}
                    className={`min-h-11 rounded-xl border px-3 text-xs font-medium transition-all ${
                      weekStartDay === value
                        ? 'border-primary bg-primary/20 text-fg '
                        : 'border-border bg-surface text-muted hover:bg-surface-3 hover:text-fg'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <p className="mt-1 flex items-center gap-1 text-[11px] text-subtle">
                <CalendarDays size={11} /> Used by your week view and weekly recap.
              </p>
            </div>
          </div>

          <GlowButton
            size="sm"
            onClick={handleSavePreferences}
            loading={isSaving}
          >
            <Check size={16} /> Save Preferences
          </GlowButton>
        </GlassCard>
      </ErrorBoundary>

      {/* 3. Notifications & Quiet Hours */}
      <ErrorBoundary section="Notification settings">
        <GlassCard className="p-6 space-y-5">
          <div className="flex items-center gap-2.5 pb-2 border-b border-border text-fg font-semibold">
            <Bell size={18} className="text-gold-ink" />
            <h2>Push Notifications & Quiet Hours</h2>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm font-medium text-fg">Browser Push Notifications</p>
              <p className="text-xs text-muted">
                Receive timely 15-minute reminders and summary notifications.
              </p>
            </div>
            <button
              type="button"
              disabled={isPushPending}
              aria-busy={isPushPending}
              onClick={handleTogglePush}
              className={`min-h-11 rounded-xl px-4 text-xs font-semibold transition-colors disabled:opacity-60 ${
                subscribed
                  ? 'bg-success text-white'
                  : 'bg-surface-3 text-fg hover:bg-surface-3'
              }`}
            >
              {isPushPending
                ? 'Working…'
                : subscribed
                  ? 'On for this device'
                  : permission === 'unsupported'
                    ? 'How to enable'
                    : 'Enable Push'}
            </button>
          </div>

          {/* Nudge Frequency */}
          <div>
            <span className="block text-xs font-semibold uppercase tracking-wider text-muted mb-1.5">
              Nudge Frequency
            </span>
            <div className="grid grid-cols-3 gap-2" role="group" aria-label="Nudge frequency">
              {NUDGE_OPTIONS.map((freq) => (
                <button
                  key={freq}
                  type="button"
                  aria-pressed={nudgeFrequency === freq}
                  onClick={() => setNudgeFrequency(freq)}
                  className={`min-h-11 rounded-xl border px-2 text-xs font-medium capitalize transition-all ${
                    nudgeFrequency === freq
                      ? 'border-gold bg-gold/20 text-fg '
                      : 'border-border bg-surface text-muted hover:bg-surface-3 hover:text-fg'
                  }`}
                >
                  {freq}
                </button>
              ))}
            </div>
          </div>

          {/* Quiet Hours */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
            <div>
              <label
                htmlFor="settings-quiet-start"
                className="block text-xs font-semibold uppercase tracking-wider text-muted mb-1"
              >
                Quiet Hours Start
              </label>
              <input
                id="settings-quiet-start"
                type="time"
                value={quietStart}
                onChange={(e) => setQuietStart(e.target.value)}
                className="min-h-11 w-full rounded-xl border border-border bg-surface px-3 py-2 text-sm text-fg"
              />
            </div>
            <div>
              <label
                htmlFor="settings-quiet-end"
                className="block text-xs font-semibold uppercase tracking-wider text-muted mb-1"
              >
                Quiet Hours End
              </label>
              <input
                id="settings-quiet-end"
                type="time"
                value={quietEnd}
                onChange={(e) => setQuietEnd(e.target.value)}
                className="min-h-11 w-full rounded-xl border border-border bg-surface px-3 py-2 text-sm text-fg"
              />
            </div>
          </div>

          {/* Saving lives in this card too — the notification choices above are
              part of the same profile write, and a card with no save button is
              a quiet way to lose someone's changes. */}
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <GlowButton
              size="sm"
              onClick={handleSavePreferences}
              loading={isSaving}
            >
              <Check size={16} /> Save notification settings
            </GlowButton>

            <button
              type="button"
              disabled={isSendingTest}
              onClick={() => void handleSendTestNotification()}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-border bg-surface px-4 text-xs font-semibold text-fg transition-colors hover:bg-surface-3 disabled:opacity-50"
            >
              <Send size={14} />
              {isSendingTest ? 'Sending...' : 'Send test notification'}
            </button>
          </div>
        </GlassCard>
      </ErrorBoundary>

      {/* What may be added to the plan without asking */}
      <ErrorBoundary section="Automation">
        <AutomationSettings />
      </ErrorBoundary>

      <ErrorBoundary section="Appearance">
        <GlassCard className="flex flex-wrap items-center justify-between gap-3 p-6" hoverLift={false}>
          <div>
            <h2 className="font-semibold text-fg">Appearance</h2>
            <p className="text-xs text-muted">Light, dark, or follow this device.</p>
          </div>
          <ThemeToggle />
        </GlassCard>
      </ErrorBoundary>

      {/* 4. Connected Accounts */}
      <ErrorBoundary section="Connected accounts">
        <GlassCard className="p-6 space-y-4">
          <div className="flex items-center gap-2.5 pb-2 border-b border-border text-fg font-semibold">
            <Link2 size={18} className="text-primary-ink" />
            <h2>Connected Accounts</h2>
          </div>

          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface p-4">
              <div className="min-w-0">
                <p className="text-sm font-medium text-fg">Google</p>
                <p className="truncate text-xs text-muted">
                  {googleIdentity
                    ? `Connected${
                        googleIdentity.identity_data?.email
                          ? ` as ${googleIdentity.identity_data.email}`
                          : ''
                      }`
                    : 'Not connected — link it to sign in with one tap.'}
                </p>
              </div>

              {googleIdentity ? (
                <button
                  type="button"
                  disabled={linkingProvider === 'google' || identities.length < 2}
                  onClick={() => void handleUnlink(googleIdentity)}
                  title={
                    identities.length < 2
                      ? 'This is your only sign-in method.'
                      : 'Disconnect Google'
                  }
                  className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-border bg-surface px-4 text-xs font-semibold text-fg transition-colors hover:bg-danger/10 hover:text-danger-ink disabled:opacity-40"
                >
                  <Unlink size={14} />
                  {linkingProvider === 'google' ? 'Working...' : 'Disconnect'}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={linkingProvider === 'google'}
                  onClick={() => void handleLinkGoogle()}
                  className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-primary/40 bg-primary/15 px-4 text-xs font-semibold text-primary-ink transition-colors hover:bg-primary/25 disabled:opacity-40"
                >
                  <Link2 size={14} />
                  {linkingProvider === 'google' ? 'Redirecting...' : 'Connect'}
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface p-4">
              <div className="min-w-0">
                <p className="text-sm font-medium text-fg">Email and password</p>
                <p className="truncate text-xs text-muted">
                  {hasPasswordLogin
                    ? user.email ?? 'Connected'
                    : 'Not set — you sign in through a provider.'}
                </p>
              </div>
              <span className="text-xs text-subtle">
                {hasPasswordLogin ? 'Connected' : 'Unavailable'}
              </span>
            </div>
          </div>

          <p className="text-[11px] text-subtle">
            Keep at least one sign-in method connected, or you will be locked out.
          </p>
        </GlassCard>
      </ErrorBoundary>

      {/* 5. Security & Data Privacy (GDPR) */}
      <ErrorBoundary section="Privacy and account">
        <GlassCard className="p-6 space-y-5">
          <div className="flex items-center gap-2.5 pb-2 border-b border-border text-fg font-semibold">
            <Shield size={18} className="text-primary-ink" />
            <h2>Data Privacy & Danger Zone</h2>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={isExporting}
              onClick={() => void handleExportData()}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-border bg-surface px-4 text-xs font-semibold text-fg hover:bg-surface-3 transition-colors disabled:opacity-50"
            >
              <Download size={14} /> {isExporting ? 'Exporting...' : 'Export My Data (JSON)'}
            </button>

            {hasPasswordLogin ? (
              <button
                type="button"
                onClick={() => void handleSendResetPassword()}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-border bg-surface px-4 text-xs font-semibold text-fg hover:bg-surface-3 transition-colors"
              >
                <KeyRound size={14} /> Send Password Reset Email
              </button>
            ) : (
              <span className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-border bg-surface px-4 text-xs font-medium text-muted">
                <KeyRound size={14} /> Sign-in managed by your provider
              </span>
            )}

            <button
              type="button"
              onClick={() => void signOut()}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-border bg-surface px-4 text-xs font-semibold text-fg hover:bg-surface-3 transition-colors"
            >
              <LogOut size={14} /> Sign Out
            </button>
          </div>

          {/* Delete Account */}
          <div className="rounded-xl border border-danger/30 bg-danger/10 p-5 mt-6 space-y-3">
            <div className="flex items-center gap-2 text-danger-ink font-semibold text-sm">
              <Trash2 size={16} />
              <span>Delete Account</span>
            </div>
            <p className="text-xs text-fg-soft leading-relaxed">
              Permanently delete your profile, goals, routines, points history, badges, and every
              coach conversation. This cannot be undone.
            </p>
            <button
              type="button"
              onClick={() => {
                setDeleteConfirmation('');
                setShowDeleteModal(true);
              }}
              className="min-h-11 w-full rounded-xl bg-danger px-5 text-xs font-bold text-white hover:bg-danger-hover transition-colors sm:w-auto"
            >
              Delete my account
            </button>
          </div>
        </GlassCard>
      </ErrorBoundary>

      <Modal
        isOpen={showDeleteModal}
        onClose={() => setShowDeleteModal(false)}
        title="Delete your account"
        size="sm"
      >
        <div className="space-y-4">
          <p className="text-sm leading-relaxed text-fg-soft">
            This erases everything tied to {user.email ?? 'your account'} — goals, routines,
            points, badges, and coach history — and signs you out of every device. There is no
            undo, so export your data first if you want a copy.
          </p>

          <div>
            <label
              htmlFor="delete-confirmation"
              className="block text-xs font-semibold uppercase tracking-wider text-muted mb-1.5"
            >
              Type DELETE to confirm
            </label>
            <input
              id="delete-confirmation"
              value={deleteConfirmation}
              onChange={(e) => setDeleteConfirmation(e.target.value)}
              placeholder="DELETE"
              autoComplete="off"
              className="min-h-11 w-full rounded-xl border border-danger/30 bg-surface-2 px-3 py-2 text-sm text-fg placeholder:text-subtle focus:border-danger focus:outline-none"
            />
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
            <GlowButton size="sm" variant="ghost" onClick={() => setShowDeleteModal(false)}>
              Keep my account
            </GlowButton>
            <GlowButton
              size="sm"
              variant="danger"
              loading={isDeleting}
              disabled={deleteConfirmation !== 'DELETE'}
              onClick={() => void handleDeleteAccount()}
            >
              <Trash2 size={15} /> Permanently delete
            </GlowButton>
          </div>
        </div>
      </Modal>
    </PageTransition>
  );
}
