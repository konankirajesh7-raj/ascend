'use client';

import { useEffect, useMemo, useState } from 'react';
import { Check, Plus, Sparkles, X } from 'lucide-react';
import GlassCard from '@/components/ui/GlassCard';
import GlowButton from '@/components/ui/GlowButton';
import Skeleton from '@/components/ui/Skeleton';
import { toastError, toastSuccess } from '@/components/ui/toast';
import {
  DAILY_CAP_RANGE,
  DEFAULT_AUTOMATION,
  MAX_TRUSTED,
  normaliseContact,
  normaliseSender,
  parseAutomation,
  type AutomationSettings as Settings,
  type Strictness,
} from '@/lib/autoplan/settings';
import { createClient } from '@/lib/supabase/client';
import { resolveUserFast } from '@/lib/supabase/currentUser';

const STRICTNESS: { value: Strictness; label: string; hint: string }[] = [
  { value: 'balanced', label: 'Balanced', hint: 'Adds a notice when every step and date is clear.' },
  { value: 'strict', label: 'Strict', hint: 'Also waits when eligibility needs checking or a step is only fairly clear.' },
];

const fieldClass =
  'min-h-11 w-full rounded-xl border border-border bg-surface px-3 text-sm text-fg outline-none placeholder:text-subtle focus:border-primary';

/** A list of short values with an input to add one and a cross to remove one. */
function TrustedList({
  label,
  hint,
  placeholder,
  values,
  normalise,
  invalid,
  onChange,
}: {
  label: string;
  hint: string;
  placeholder: string;
  values: string[];
  normalise: (value: string) => string | null;
  invalid: string;
  onChange: (values: string[]) => void;
}) {
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  const id = `trusted-${label.toLowerCase().replace(/\W+/g, '-')}`;

  const add = () => {
    const cleaned = normalise(draft);
    if (!cleaned) {
      setError(invalid);
      return;
    }
    if (values.length >= MAX_TRUSTED) {
      setError(`You can list up to ${MAX_TRUSTED}.`);
      return;
    }
    if (!values.includes(cleaned)) onChange([...values, cleaned]);
    setDraft('');
    setError(null);
  };

  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-muted">
        {label}
      </label>
      <div className="flex gap-2">
        <input
          id={id}
          value={draft}
          onChange={(event) => {
            setDraft(event.target.value);
            setError(null);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              add();
            }
          }}
          placeholder={placeholder}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          aria-invalid={Boolean(error)}
          aria-describedby={`${id}-hint`}
          className={fieldClass}
        />
        <button
          type="button"
          onClick={add}
          disabled={!draft.trim()}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-border-strong bg-surface px-3 text-sm font-medium text-fg hover:bg-surface-2 disabled:opacity-50"
        >
          <Plus size={15} /> Add
        </button>
      </div>
      <p id={`${id}-hint`} className={`mt-1 text-[11px] ${error ? 'text-danger-ink' : 'text-muted'}`} role={error ? 'alert' : undefined}>
        {error ?? hint}
      </p>
      {values.length > 0 && (
        <ul className="mt-2 flex flex-wrap gap-1.5">
          {values.map((value) => (
            <li key={value} className="inline-flex items-center gap-1 rounded-full border border-border bg-surface-2 py-0.5 pl-2.5 pr-1 text-xs text-fg-soft">
              {value}
              <button
                type="button"
                onClick={() => onChange(values.filter((entry) => entry !== value))}
                aria-label={`Remove ${value}`}
                className="flex h-6 min-h-0 w-6 items-center justify-center rounded-full text-muted hover:bg-surface-3 hover:text-fg"
              >
                <X size={12} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * Settings → Automation: whether notices that arrive on their own (a watched
 * notice board; Gmail and WhatsApp once connected) may go into the plan
 * without asking, how sure the planner must be, and whom it may trust.
 */
export default function AutomationSettings() {
  const supabase = useMemo(() => createClient(), []);
  const [userId, setUserId] = useState<string | null>(null);
  const [saved, setSaved] = useState<Settings | null>(null);
  const [draft, setDraft] = useState<Settings>(DEFAULT_AUTOMATION);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const user = await resolveUserFast(supabase);
        if (!user || cancelled) return;
        const { data } = await supabase.from('profiles').select('automation').eq('id', user.id).maybeSingle();
        if (cancelled) return;
        const parsed = parseAutomation((data as { automation?: unknown } | null)?.automation);
        setUserId(user.id);
        setSaved(parsed);
        setDraft(parsed);
      } catch (error) {
        console.error('Could not load the automation settings:', error);
        if (!cancelled) setSaved(DEFAULT_AUTOMATION);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [supabase]);

  const dirty = saved !== null && JSON.stringify(saved) !== JSON.stringify(draft);

  const save = async () => {
    if (!userId) return;
    setSaving(true);
    try {
      // Through the parser: what is stored is exactly what will be read back.
      const clean = parseAutomation(draft);
      const { error } = await supabase.from('profiles').update({ automation: clean }).eq('id', userId);
      if (error) throw error;
      setSaved(clean);
      setDraft(clean);
      toastSuccess(clean.autoAdd ? 'Saved. Clear notices from sources you trust will be added for you.' : 'Saved. Every notice will wait for you to review it.');
    } catch (error) {
      console.error('Could not save the automation settings:', error);
      toastError('Could not save. Try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <GlassCard className="space-y-5 p-6" hoverLift={false}>
      <div className="flex items-center gap-2.5 border-b border-border pb-2 font-semibold text-fg">
        <Sparkles size={18} className="text-primary-ink" />
        <h2>Automation</h2>
      </div>

      {saved === null ? (
        <div className="space-y-3" aria-busy="true">
          <Skeleton className="h-11 w-full" />
          <Skeleton className="h-20 w-full" />
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-fg">Add clear notices to my plan automatically</p>
              <p className="text-xs text-muted">
                When a notice arrives on its own and its dates are clear, its steps go into your free time. You get a notification with Undo. Anything unclear
                waits in your Inbox.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={draft.autoAdd}
              aria-label="Add clear notices to my plan automatically"
              onClick={() => setDraft((current) => ({ ...current, autoAdd: !current.autoAdd }))}
              className={`relative h-7 min-h-0 w-12 flex-shrink-0 rounded-full transition-colors ${draft.autoAdd ? 'bg-primary' : 'bg-border-strong'}`}
            >
              <span className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow-card transition-all ${draft.autoAdd ? 'left-[1.375rem]' : 'left-0.5'}`} />
            </button>
          </div>

          <fieldset disabled={!draft.autoAdd} className={`space-y-5 ${draft.autoAdd ? '' : 'opacity-50'}`}>
            <div>
              <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-muted">How sure it must be</span>
              <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="How sure it must be">
                {STRICTNESS.map(({ value, label, hint }) => (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={draft.strictness === value}
                    onClick={() => setDraft((current) => ({ ...current, strictness: value }))}
                    className={`rounded-xl border px-3 py-2.5 text-left transition-colors ${
                      draft.strictness === value ? 'border-primary bg-primary-soft' : 'border-border bg-surface hover:bg-surface-2'
                    }`}
                  >
                    <span className={`block text-sm font-semibold ${draft.strictness === value ? 'text-primary-ink' : 'text-fg'}`}>{label}</span>
                    <span className="block text-xs text-muted">{hint}</span>
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label htmlFor="automation-cap" className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-muted">
                At most this many notices a day
              </label>
              <input
                id="automation-cap"
                type="number"
                inputMode="numeric"
                min={DAILY_CAP_RANGE.min}
                max={DAILY_CAP_RANGE.max}
                value={draft.dailyCap}
                onChange={(event) => {
                  const value = Number(event.target.value);
                  if (Number.isFinite(value)) setDraft((current) => ({ ...current, dailyCap: value }));
                }}
                onBlur={() => setDraft((current) => ({ ...current, dailyCap: parseAutomation({ dailyCap: current.dailyCap }).dailyCap }))}
                className={`${fieldClass} max-w-28`}
              />
              <p className="mt-1 text-[11px] text-muted">After that, new notices wait for review until tomorrow.</p>
            </div>

            <TrustedList
              label="Trusted email senders"
              hint="Used once Gmail is connected. Add an address or domain; Gmail mail must also pass Google authentication checks to be added automatically, otherwise it stays in review."
              placeholder="@college.ac.in"
              values={draft.trustedSenders}
              normalise={normaliseSender}
              invalid="Enter an email address or a domain like @college.ac.in."
              onChange={(trustedSenders) => setDraft((current) => ({ ...current, trustedSenders }))}
            />

            <TrustedList
              label="Trusted WhatsApp contacts"
              hint="Used once WhatsApp is connected. The number with its country code."
              placeholder="+91 98765 43210"
              values={draft.trustedContacts}
              normalise={normaliseContact}
              invalid="Enter the full number with its country code."
              onChange={(trustedContacts) => setDraft((current) => ({ ...current, trustedContacts }))}
            />
          </fieldset>

          <p className="text-[11px] text-muted">A notice board you watch is always treated as trusted. Notices you upload yourself are never added without your review.</p>

          <GlowButton size="sm" onClick={() => void save()} loading={saving} disabled={!dirty}>
            <Check size={16} /> Save automation
          </GlowButton>
        </>
      )}
    </GlassCard>
  );
}
