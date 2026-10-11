'use client';

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { createClient } from '@/lib/supabase/client';
import { useUser } from '@/lib/hooks/useUser';

type WhatsAppMode = 'ai' | 'human' | 'paused';

type WhatsAppNumber = {
  id: string;
  display_phone_number: string;
  status: string;
  default_mode: WhatsAppMode;
  persona: { name?: unknown; tone?: unknown };
  share_free_busy: boolean;
  share_class_task_names: boolean;
  human_takeover_minutes: number;
  assistant_signature: string;
};

type SettingsForm = {
  default_mode: WhatsAppMode;
  persona_name: string;
  persona_tone: string;
  share_free_busy: boolean;
  share_class_task_names: boolean;
  human_takeover_minutes: number | '';
  assistant_signature: string;
};

type SettingsSnapshot = { ownerId: string; requestId: number; numbers: WhatsAppNumber[]; error: string };
type OwnerSelection = { ownerId: string; numberId: string };
type OwnerDraft = { ownerId: string; numberId: string; value: SettingsForm; error: string };
type OwnerFeedback = { ownerId: string; numberId: string; kind: 'success' | 'error'; message: string };
type OwnerPending = { ownerId: string; numberId: string };

const NUMBER_COLUMNS = 'id, display_phone_number, status, default_mode, persona, share_free_busy, share_class_task_names, human_takeover_minutes, assistant_signature';

function characterCount(value: string) {
  return Array.from(value).length;
}

function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

function settingsFromNumber(number: WhatsAppNumber): SettingsForm {
  return {
    default_mode: number.default_mode,
    persona_name: typeof number.persona?.name === 'string' ? number.persona.name : '',
    persona_tone: typeof number.persona?.tone === 'string' ? number.persona.tone : '',
    share_free_busy: number.share_free_busy,
    share_class_task_names: number.share_class_task_names,
    human_takeover_minutes: number.human_takeover_minutes,
    assistant_signature: number.assistant_signature,
  };
}

export default function WhatsAppAssistantSettings() {
  const { user, isLoading: authLoading } = useUser();
  const supabase = useMemo(() => createClient(), []);
  const ownerId = user?.id ?? null;
  const [snapshot, setSnapshot] = useState<SettingsSnapshot | null>(null);
  const [reloadId, setReloadId] = useState(0);
  const [selection, setSelection] = useState<OwnerSelection | null>(null);
  const [draft, setDraft] = useState<OwnerDraft | null>(null);
  const [feedback, setFeedback] = useState<OwnerFeedback | null>(null);
  const [pending, setPending] = useState<OwnerPending | null>(null);

  useEffect(() => {
    if (!ownerId) return;

    let active = true;
    const requestId = reloadId;

    void (async () => {
      try {
        const { data, error } = await supabase
          .from('wa_numbers')
          .select(NUMBER_COLUMNS)
          .eq('user_id', ownerId)
          .eq('status', 'connected')
          .order('display_phone_number', { ascending: true });

        if (!active) return;
        if (error) throw error;
        const numbers = (data ?? []) as WhatsAppNumber[];
        setSnapshot({ ownerId, requestId, numbers, error: '' });
        setSelection((current) => {
          const currentId = current?.ownerId === ownerId ? current.numberId : '';
          const nextId = numbers.some((number) => number.id === currentId) ? currentId : (numbers[0]?.id ?? '');
          return { ownerId, numberId: nextId };
        });
      } catch (error) {
        if (!active) return;
        setSnapshot({ ownerId, requestId, numbers: [], error: errorMessage(error, 'Could not load connected WhatsApp numbers.') });
      }
    })();

    return () => {
      active = false;
    };
  }, [ownerId, reloadId, supabase]);

  const currentSnapshot = snapshot?.ownerId === ownerId ? snapshot : null;
  const numbers = currentSnapshot?.numbers ?? [];
  const loading = Boolean(ownerId && (!currentSnapshot || currentSnapshot.requestId !== reloadId));
  const selectedId = selection?.ownerId === ownerId ? selection.numberId : '';
  const selectedNumber = numbers.find((number) => number.id === selectedId) ?? numbers[0] ?? null;
  const currentDraft = draft?.ownerId === ownerId && draft.numberId === selectedNumber?.id ? draft : null;
  const values = currentDraft?.value ?? (selectedNumber ? settingsFromNumber(selectedNumber) : null);
  const currentFeedback = feedback?.ownerId === ownerId && feedback.numberId === selectedNumber?.id ? feedback : null;
  const isSaving = Boolean(pending?.ownerId === ownerId && pending.numberId === selectedNumber?.id);

  function updateDraft(updates: Partial<SettingsForm>) {
    if (!ownerId || !selectedNumber) return;
    setDraft((current) => {
      const base = current?.ownerId === ownerId && current.numberId === selectedNumber.id
        ? current.value
        : settingsFromNumber(selectedNumber);
      return { ownerId, numberId: selectedNumber.id, value: { ...base, ...updates }, error: '' };
    });
    setFeedback(null);
  }

  function selectNumber(numberId: string) {
    if (!ownerId) return;
    setSelection({ ownerId, numberId });
    setDraft(null);
    setFeedback(null);
  }

  async function saveSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ownerId || !selectedNumber || !values) return;

    let validationError = '';
    if (characterCount(values.persona_name) > 60) validationError = 'Persona name must be 60 characters or fewer.';
    else if (characterCount(values.persona_tone) > 80) validationError = 'Persona tone must be 80 characters or fewer.';
    else if (typeof values.human_takeover_minutes !== 'number' || !Number.isInteger(values.human_takeover_minutes) || values.human_takeover_minutes < 15 || values.human_takeover_minutes > 1440) {
      validationError = 'Human takeover duration must be a whole number from 15 to 1,440 minutes.';
    } else if (characterCount(values.assistant_signature) > 120) {
      validationError = 'Assistant signature must be 120 characters or fewer.';
    }

    if (validationError) {
      setDraft({ ownerId, numberId: selectedNumber.id, value: values, error: validationError });
      setFeedback(null);
      return;
    }

    const numberId = selectedNumber.id;
    setPending({ ownerId, numberId });
    setFeedback(null);

    try {
      const { data, error } = await supabase
        .from('wa_numbers')
        .update({
          default_mode: values.default_mode,
          persona: { name: values.persona_name.trim(), tone: values.persona_tone.trim() },
          share_free_busy: values.share_free_busy,
          share_class_task_names: values.share_class_task_names,
          human_takeover_minutes: values.human_takeover_minutes,
          assistant_signature: values.assistant_signature.trim(),
        })
        .eq('id', numberId)
        .eq('user_id', ownerId)
        .eq('status', 'connected')
        .select(NUMBER_COLUMNS)
        .maybeSingle();

      if (error) throw error;
      if (!data) throw new Error('Settings were not saved. This WhatsApp number may no longer be connected.');

      const savedNumber = data as WhatsAppNumber;
      setSnapshot((current) => current?.ownerId === ownerId
        ? { ...current, numbers: current.numbers.map((number) => number.id === numberId ? savedNumber : number), error: '' }
        : current);
      setDraft((current) => current?.ownerId === ownerId && current.numberId === numberId ? null : current);
      setFeedback({ ownerId, numberId, kind: 'success', message: 'Assistant settings saved.' });
    } catch (error) {
      setFeedback({ ownerId, numberId, kind: 'error', message: errorMessage(error, 'Could not save assistant settings.') });
    } finally {
      setPending((current) => current?.ownerId === ownerId && current.numberId === numberId ? null : current);
    }
  }

  if (authLoading) {
    return <section className="rounded-2xl border border-border bg-surface p-6 text-sm text-muted" aria-live="polite">Loading assistant settings…</section>;
  }

  if (!ownerId) {
    return <section className="rounded-2xl border border-border bg-surface p-6 text-sm text-muted">Sign in to manage WhatsApp assistant settings.</section>;
  }

  return (
    <section className="space-y-5 rounded-2xl border border-border bg-surface p-5 sm:p-6" aria-labelledby="whatsapp-assistant-settings-heading">
      <header>
        <h2 id="whatsapp-assistant-settings-heading" className="text-lg font-semibold text-fg">Assistant settings</h2>
        <p className="mt-1 text-sm text-muted">Choose how the assistant behaves for each connected WhatsApp number.</p>
      </header>

      {loading && <p role="status" className="text-sm text-muted">Loading connected numbers…</p>}
      {currentSnapshot?.error && <div role="alert" className="rounded-xl border border-danger/30 bg-danger/5 p-3 text-sm text-danger-ink">{currentSnapshot.error}</div>}
      {currentSnapshot?.error && !loading && (
        <button type="button" onClick={() => setReloadId((value) => value + 1)} className="min-h-9 rounded-lg border border-border px-3 py-2 text-sm text-fg">
          Try loading again
        </button>
      )}

      {!loading && !currentSnapshot?.error && numbers.length === 0 && (
        <p className="rounded-xl border border-dashed border-border p-5 text-sm text-muted">Connect a WhatsApp number to configure its assistant.</p>
      )}

      {!loading && selectedNumber && values && (
        <>
          {numbers.length > 1 && (
            <div className="max-w-md space-y-1.5">
              <label htmlFor="whatsapp-settings-number" className="block text-sm font-medium text-fg">Connected WhatsApp number</label>
              <select
                id="whatsapp-settings-number"
                value={selectedNumber.id}
                onChange={(event) => selectNumber(event.target.value)}
                disabled={isSaving}
                className="min-h-10 w-full rounded-lg border border-border bg-bg px-3 py-2 text-sm text-fg"
              >
                {numbers.map((number) => <option key={number.id} value={number.id}>{number.display_phone_number}</option>)}
              </select>
            </div>
          )}

          {numbers.length === 1 && <p className="text-sm text-muted">Connected number: <span className="font-medium text-fg">{selectedNumber.display_phone_number}</span></p>}

          {currentFeedback?.kind === 'error' && <p role="alert" className="rounded-xl border border-danger/30 bg-danger/5 p-3 text-sm text-danger-ink">{currentFeedback.message}</p>}
          {currentFeedback?.kind === 'success' && <p role="status" aria-live="polite" className="rounded-xl border border-success/30 bg-success/5 p-3 text-sm text-success-ink">{currentFeedback.message}</p>}

          <form onSubmit={saveSettings} className="space-y-5" aria-label={`Assistant settings for ${selectedNumber.display_phone_number}`}>
            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-1.5">
                <label htmlFor="whatsapp-default-mode" className="block text-sm font-medium text-fg">Default mode for new contacts</label>
                <select
                  id="whatsapp-default-mode"
                  value={values.default_mode}
                  onChange={(event) => updateDraft({ default_mode: event.target.value as WhatsAppMode })}
                  disabled={isSaving}
                  className="min-h-10 w-full rounded-lg border border-border bg-bg px-3 py-2 text-sm text-fg"
                >
                  <option value="ai">AI drafts and replies when allowed</option>
                  <option value="human">Human takeover</option>
                  <option value="paused">Paused</option>
                </select>
              </div>
              <div className="space-y-1.5">
                <label htmlFor="whatsapp-takeover-minutes" className="block text-sm font-medium text-fg">Human takeover duration (minutes)</label>
                <input
                  id="whatsapp-takeover-minutes"
                  type="number"
                  min={15}
                  max={1440}
                  step={1}
                  value={values.human_takeover_minutes}
                  onChange={(event) => updateDraft({ human_takeover_minutes: event.target.value === '' ? '' : Number(event.target.value) })}
                  aria-describedby="whatsapp-takeover-help"
                  disabled={isSaving}
                  required
                  className="min-h-10 w-full rounded-lg border border-border bg-bg px-3 py-2 text-sm text-fg"
                />
                <p id="whatsapp-takeover-help" className="text-xs text-muted">Choose between 15 minutes and 24 hours.</p>
              </div>
            </div>

            <fieldset className="space-y-3">
              <legend className="text-sm font-medium text-fg">Assistant persona</legend>
              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-1.5">
                  <label htmlFor="whatsapp-persona-name" className="block text-sm text-fg">Persona name</label>
                  <input
                    id="whatsapp-persona-name"
                    value={values.persona_name}
                    onChange={(event) => updateDraft({ persona_name: event.target.value })}
                    aria-describedby="whatsapp-persona-name-count"
                    disabled={isSaving}
                    className="min-h-10 w-full rounded-lg border border-border bg-bg px-3 py-2 text-sm text-fg"
                  />
                  <p id="whatsapp-persona-name-count" className="text-xs text-muted">{characterCount(values.persona_name)} / 60 characters</p>
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="whatsapp-persona-tone" className="block text-sm text-fg">Persona tone</label>
                  <input
                    id="whatsapp-persona-tone"
                    value={values.persona_tone}
                    onChange={(event) => updateDraft({ persona_tone: event.target.value })}
                    aria-describedby="whatsapp-persona-tone-count"
                    disabled={isSaving}
                    placeholder="friendly and concise"
                    className="min-h-10 w-full rounded-lg border border-border bg-bg px-3 py-2 text-sm text-fg placeholder:text-muted"
                  />
                  <p id="whatsapp-persona-tone-count" className="text-xs text-muted">{characterCount(values.persona_tone)} / 80 characters</p>
                </div>
              </div>
            </fieldset>

            <fieldset className="space-y-3">
              <legend className="text-sm font-medium text-fg">Information the assistant may share</legend>
              <label className="flex items-start gap-3 text-sm text-fg">
                <input type="checkbox" checked={values.share_free_busy} onChange={(event) => updateDraft({ share_free_busy: event.target.checked })} disabled={isSaving} className="mt-0.5 size-4 accent-primary" />
                <span>Share free/busy availability</span>
              </label>
              <label className="flex items-start gap-3 text-sm text-fg">
                <input type="checkbox" checked={values.share_class_task_names} onChange={(event) => updateDraft({ share_class_task_names: event.target.checked })} disabled={isSaving} className="mt-0.5 size-4 accent-primary" />
                <span>Share class and task names</span>
              </label>
            </fieldset>

            <div className="max-w-xl space-y-1.5">
              <label htmlFor="whatsapp-assistant-signature" className="block text-sm font-medium text-fg">Assistant signature</label>
              <input
                id="whatsapp-assistant-signature"
                value={values.assistant_signature}
                onChange={(event) => updateDraft({ assistant_signature: event.target.value })}
                aria-describedby="whatsapp-assistant-signature-count"
                disabled={isSaving}
                className="min-h-10 w-full rounded-lg border border-border bg-bg px-3 py-2 text-sm text-fg"
              />
              <p id="whatsapp-assistant-signature-count" className="text-xs text-muted">{characterCount(values.assistant_signature)} / 120 characters</p>
            </div>

            {currentDraft?.error && <p role="alert" className="text-sm text-danger-ink">{currentDraft.error}</p>}
            <button type="submit" disabled={isSaving} className="min-h-10 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white disabled:opacity-60">
              {isSaving ? 'Saving…' : 'Save assistant settings'}
            </button>
          </form>
        </>
      )}
    </section>
  );
}
