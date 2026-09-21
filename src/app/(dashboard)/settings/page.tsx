'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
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
} from 'lucide-react';
import GlassCard from '@/components/ui/GlassCard';
import GlowButton from '@/components/ui/GlowButton';
import GradientText from '@/components/ui/GradientText';
import { createClient } from '@/lib/supabase/client';
import { useUser } from '@/lib/hooks/useUser';
import { usePushNotifications } from '@/lib/hooks/usePushNotifications';

const TONE_PREVIEWS = {
  blunt:
    '"You dropped 3 evening study blocks this week for the same reason. Stop scheduling slots you know you\'ll skip."',
  balanced:
    '"Evenings aren\'t working well for you this week. Want to shift that block to the afternoon instead of writing it off again?"',
  gentle:
    '"Great job on your morning block yesterday! Evenings seemed a bit packed—let\'s find a time that feels lighter."',
};

const COMMON_TIMEZONES = [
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

export default function SettingsPage() {
  const router = useRouter();
  const { user, profile, isLoading, signOut, updateProfile } = useUser();
  const { permission, subscribed, subscribe, unsubscribe } = usePushNotifications();

  const defaultName = profile?.full_name ?? user?.user_metadata?.full_name ?? '';
  const defaultTimezone = profile?.timezone ?? 'UTC';
  const defaultTone = profile?.coaching_tone ?? 'balanced';

  const [enteredName, setEnteredName] = useState<string | null>(null);
  const [enteredTimezone, setEnteredTimezone] = useState<string | null>(null);
  const [enteredTone, setEnteredTone] = useState<'blunt' | 'balanced' | 'gentle' | null>(null);

  const name = enteredName ?? defaultName;
  const setName = setEnteredName;
  const timezone = enteredTimezone ?? defaultTimezone;
  const setTimezone = setEnteredTimezone;
  const tone = enteredTone ?? defaultTone;
  const setTone = setEnteredTone;

  const [nudgeFrequency, setNudgeFrequency] = useState('normal');
  const [quietStart, setQuietStart] = useState('22:00');
  const [quietEnd, setQuietEnd] = useState('07:00');
  const [deleteConfirmation, setDeleteConfirmation] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  if (isLoading) {
    return (
      <div className="mx-auto max-w-3xl space-y-6 py-6">
        <div className="h-8 w-48 animate-pulse rounded bg-white/10" />
        <div className="h-64 animate-pulse rounded-2xl bg-white/10" />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="py-12 text-center text-sm text-white/60">
        Please sign in to configure your settings.
      </div>
    );
  }

  const handleSavePreferences = async () => {
    setIsSaving(true);
    try {
      await updateProfile({
        full_name: name.trim() || null,
        timezone,
        coaching_tone: tone,
        notification_preferences: {
          push: subscribed,
          nudge_frequency: nudgeFrequency,
          quiet_hours_start: quietStart,
          quiet_hours_end: quietEnd,
        },
      });
      toast.success('Preferences saved successfully!');
    } catch {
      toast.error('Failed to save preferences');
    } finally {
      setIsSaving(false);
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
      link.download = `ascend-data-${new Date().toISOString().slice(0, 10)}.json`;
      link.click();
      URL.revokeObjectURL(url);
      toast.success('Export completed! File downloaded.');
    } catch {
      toast.error('Failed to export your data');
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
      toast.success('Password reset email sent!');
    } catch {
      toast.error('Failed to send reset link');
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
      await signOut();
      toast.success('Your account has been deleted.');
      router.replace('/');
    } catch {
      toast.error('Could not delete account. Contact support.');
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-8 pb-24">
      <header>
        <h1 className="text-3xl font-extrabold text-white">
          <GradientText from="#6C63FF" to="#00D4FF">
            Account Settings
          </GradientText>
        </h1>
        <p className="mt-1 text-sm text-white/60">
          Customize your coaching personality, notification routines, and privacy.
        </p>
      </header>

      {/* 1. Profile Section */}
      <GlassCard className="p-6 space-y-4">
        <div className="flex items-center gap-2.5 pb-2 border-b border-white/10 text-white font-semibold">
          <User size={18} className="text-[#6C63FF]" />
          <h2>Profile Details</h2>
        </div>

        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-white/60 mb-1.5">
            Full Name
          </label>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full rounded-xl border border-white/15 bg-white/5 px-4 py-2.5 text-sm text-white placeholder:text-white/30 focus:border-[#6C63FF] focus:outline-none"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs text-white/60 pt-2">
          <div>
            <span className="block text-white/40 mb-0.5">Email Address</span>
            <span className="text-white font-medium">{user.email || 'N/A'}</span>
          </div>
          <div>
            <span className="block text-white/40 mb-0.5">Member Since</span>
            <span className="text-white font-medium">
              {new Date(user.created_at).toLocaleDateString(undefined, {
                year: 'numeric',
                month: 'long',
                day: 'numeric',
              })}
            </span>
          </div>
        </div>
      </GlassCard>

      {/* 2. Preferences & Coaching Tone */}
      <GlassCard className="p-6 space-y-6">
        <div className="flex items-center gap-2.5 pb-2 border-b border-white/10 text-white font-semibold">
          <Sliders size={18} className="text-[#64FFDA]" />
          <h2>Coaching Personality & Preferences</h2>
        </div>

        {/* Timezone */}
        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-white/60 mb-1.5">
            Timezone
          </label>
          <select
            value={timezone}
            onChange={(e) => setTimezone(e.target.value)}
            className="w-full rounded-xl border border-white/15 bg-white/5 px-4 py-2.5 text-sm text-white focus:border-[#64FFDA] focus:outline-none"
          >
            {COMMON_TIMEZONES.map((tz) => (
              <option key={tz} value={tz} className="bg-[#0A192F] text-white">
                {tz}
              </option>
            ))}
          </select>
        </div>

        {/* Coaching Tone Slider */}
        <div className="space-y-3">
          <label className="block text-xs font-semibold uppercase tracking-wider text-white/60">
            Coaching Tone
          </label>
          <div className="grid grid-cols-3 gap-2">
            {(['gentle', 'balanced', 'blunt'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTone(t)}
                className={`rounded-xl border p-3 text-xs font-medium capitalize transition-all ${
                  tone === t
                    ? 'border-[#64FFDA] bg-[#64FFDA]/20 text-white shadow-[0_0_15px_rgba(100,255,218,0.2)]'
                    : 'border-white/10 bg-white/5 text-white/60 hover:bg-white/10 hover:text-white'
                }`}
              >
                {t}
              </button>
            ))}
          </div>

          {/* Tone Preview Message */}
          <div className="rounded-xl border border-[#64FFDA]/30 bg-[#64FFDA]/10 p-4 text-xs">
            <p className="flex items-center gap-1.5 font-semibold text-[#64FFDA] mb-1">
              <Sparkles size={14} /> Tone Preview ({tone}):
            </p>
            <p className="text-white/80 italic leading-relaxed">{TONE_PREVIEWS[tone]}</p>
          </div>
        </div>

        <GlowButton
          size="sm"
          onClick={handleSavePreferences}
          loading={isSaving}
          glowColor="rgba(100, 255, 218, 0.4)"
        >
          <Check size={16} /> Save Preferences
        </GlowButton>
      </GlassCard>

      {/* 3. Notifications & Quiet Hours */}
      <GlassCard className="p-6 space-y-5">
        <div className="flex items-center gap-2.5 pb-2 border-b border-white/10 text-white font-semibold">
          <Bell size={18} className="text-[#FFD93D]" />
          <h2>Push Notifications & Quiet Hours</h2>
        </div>

        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm font-medium text-white">Browser Push Notifications</p>
            <p className="text-xs text-white/50">
              Receive timely 15-minute reminders and summary notifications.
            </p>
          </div>
          {permission !== 'unsupported' ? (
            <button
              type="button"
              onClick={() => (subscribed ? unsubscribe() : subscribe())}
              className={`rounded-xl px-4 py-2 text-xs font-semibold transition-colors ${
                subscribed ? 'bg-emerald-500 text-black' : 'bg-white/10 text-white hover:bg-white/20'
              }`}
            >
              {subscribed ? 'Subscribed' : 'Enable Push'}
            </button>
          ) : (
            <span className="text-xs text-white/40">Unsupported in browser</span>
          )}
        </div>

        {/* Nudge Frequency */}
        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-white/60 mb-1.5">
            Nudge Frequency
          </label>
          <div className="grid grid-cols-3 gap-2">
            {(['minimal', 'normal', 'aggressive'] as const).map((freq) => (
              <button
                key={freq}
                type="button"
                onClick={() => setNudgeFrequency(freq)}
                className={`rounded-xl border p-2.5 text-xs font-medium capitalize transition-all ${
                  nudgeFrequency === freq
                    ? 'border-[#FFD93D] bg-[#FFD93D]/20 text-white shadow-[0_0_15px_rgba(255,217,61,0.2)]'
                    : 'border-white/10 bg-white/5 text-white/60 hover:bg-white/10 hover:text-white'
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
            <label className="block text-xs font-semibold uppercase tracking-wider text-white/60 mb-1">
              Quiet Hours Start
            </label>
            <input
              type="time"
              value={quietStart}
              onChange={(e) => setQuietStart(e.target.value)}
              className="w-full rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-sm text-white"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-white/60 mb-1">
              Quiet Hours End
            </label>
            <input
              type="time"
              value={quietEnd}
              onChange={(e) => setQuietEnd(e.target.value)}
              className="w-full rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-sm text-white"
            />
          </div>
        </div>
      </GlassCard>

      {/* 4. Security & Data Privacy (GDPR) */}
      <GlassCard className="p-6 space-y-5">
        <div className="flex items-center gap-2.5 pb-2 border-b border-white/10 text-white font-semibold">
          <Shield size={18} className="text-purple-400" />
          <h2>Data Privacy & Danger Zone</h2>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={isExporting}
            onClick={handleExportData}
            className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-4 py-2.5 text-xs font-semibold text-white hover:bg-white/10 transition-colors"
          >
            <Download size={14} /> {isExporting ? 'Exporting...' : 'Export My Data (JSON)'}
          </button>

          <button
            type="button"
            onClick={handleSendResetPassword}
            className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-4 py-2.5 text-xs font-semibold text-white hover:bg-white/10 transition-colors"
          >
            <KeyRound size={14} /> Send Password Reset Email
          </button>
        </div>

        {/* Delete Account */}
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-5 mt-6 space-y-3">
          <div className="flex items-center gap-2 text-red-400 font-semibold text-sm">
            <Trash2 size={16} />
            <span>Delete Account</span>
          </div>
          <p className="text-xs text-white/70 leading-relaxed">
            Permanently delete your profile, goals, habits, XP history, and AI coach interactions.
            This action cannot be undone.
          </p>
          <div className="flex flex-col sm:flex-row items-center gap-3 pt-2">
            <input
              value={deleteConfirmation}
              onChange={(e) => setDeleteConfirmation(e.target.value)}
              placeholder="Type DELETE to confirm"
              className="w-full sm:w-64 rounded-xl border border-red-500/30 bg-black/40 px-3 py-2 text-xs text-white placeholder:text-white/30 focus:border-red-400 focus:outline-none"
            />
            <button
              type="button"
              disabled={deleteConfirmation !== 'DELETE' || isDeleting}
              onClick={handleDeleteAccount}
              className="w-full sm:w-auto rounded-xl bg-red-500 px-5 py-2 text-xs font-bold text-white hover:bg-red-600 disabled:opacity-40 transition-colors"
            >
              {isDeleting ? 'Deleting...' : 'Permanently Delete'}
            </button>
          </div>
        </div>
      </GlassCard>
    </div>
  );
}
