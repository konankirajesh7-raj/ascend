'use client';

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { createClient } from '@/lib/supabase/client';
import { useUser } from '@/lib/hooks/useUser';

type FaqLanguage = 'en' | 'te' | 'hi';

type FaqEntry = {
  id: string;
  question: string;
  answer: string;
  language: FaqLanguage;
  tags: string[];
};

type FaqForm = {
  id?: string;
  question: string;
  answer: string;
  language: FaqLanguage;
  tags: string;
  error: string;
};

type OwnerForm = { ownerId: string; value: FaqForm };
type OwnerMessage = { ownerId: string; value: string };
type OwnerPending = { ownerId: string; id: string | null; action: 'save' | 'delete' };
type FaqSnapshot = {
  ownerId: string;
  requestId: number;
  entries: FaqEntry[];
  error: string;
  notice: string;
};

const FAQ_COLUMNS = 'id, question, answer, language, tags';

function emptyForm(): FaqForm {
  return { question: '', answer: '', language: 'en', tags: '', error: '' };
}

function characterCount(value: string) {
  return Array.from(value).length;
}

function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

function sortEntries(entries: FaqEntry[]) {
  return [...entries].sort((left, right) => left.question.localeCompare(right.question));
}

export default function WhatsAppFaqs() {
  const { user, isLoading: authLoading } = useUser();
  const supabase = useMemo(() => createClient(), []);
  const ownerId = user?.id ?? null;
  const [snapshot, setSnapshot] = useState<FaqSnapshot | null>(null);
  const [reloadId, setReloadId] = useState(0);
  const [formState, setFormState] = useState<OwnerForm | null>(null);
  const [pending, setPending] = useState<OwnerPending | null>(null);
  const [deleteCandidate, setDeleteCandidate] = useState<OwnerMessage | null>(null);

  useEffect(() => {
    if (!ownerId) return;

    let active = true;
    const requestId = reloadId;

    void (async () => {
      try {
        const { data, error } = await supabase
          .from('kb_entries')
          .select(FAQ_COLUMNS)
          .eq('user_id', ownerId)
          .order('question', { ascending: true });

        if (!active) return;
        if (error) throw error;
        setSnapshot({
          ownerId,
          requestId,
          entries: sortEntries((data ?? []) as FaqEntry[]),
          error: '',
          notice: '',
        });
      } catch (error) {
        if (!active) return;
        setSnapshot({
          ownerId,
          requestId,
          entries: [],
          error: errorMessage(error, 'Could not load your FAQs.'),
          notice: '',
        });
      }
    })();

    return () => {
      active = false;
    };
  }, [ownerId, reloadId, supabase]);

  const currentSnapshot = snapshot?.ownerId === ownerId ? snapshot : null;
  const entries = currentSnapshot?.entries ?? [];
  const loading = Boolean(ownerId && (!currentSnapshot || currentSnapshot.requestId !== reloadId));
  const form = formState?.ownerId === ownerId ? formState.value : null;
  const isBusy = Boolean(pending?.ownerId === ownerId);
  const isSaving = isBusy && pending?.action === 'save' && pending.id === (form?.id ?? null);

  function updateForm(updates: Partial<FaqForm>) {
    if (!ownerId) return;
    setFormState((current) => {
      const value = current?.ownerId === ownerId ? current.value : emptyForm();
      return { ownerId, value: { ...value, ...updates, error: updates.error ?? '' } };
    });
  }

  function beginAdd() {
    if (!ownerId) return;
    setFormState({ ownerId, value: emptyForm() });
  }

  function beginEdit(entry: FaqEntry) {
    if (!ownerId) return;
    setFormState({
      ownerId,
      value: {
        id: entry.id,
        question: entry.question,
        answer: entry.answer,
        language: entry.language,
        tags: entry.tags.join(', '),
        error: '',
      },
    });
  }

  function cancelForm() {
    setFormState(null);
  }

  async function saveFaq(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ownerId || !form) return;

    const question = form.question.trim();
    const answer = form.answer.trim();
    const tags = form.tags.split(',').map((tag) => tag.trim()).filter(Boolean);
    let validationError = '';

    if (!question) validationError = 'Enter a question.';
    else if (characterCount(question) > 2000) validationError = 'Question must be 2,000 characters or fewer.';
    else if (!answer) validationError = 'Enter an answer.';
    else if (characterCount(answer) > 8000) validationError = 'Answer must be 8,000 characters or fewer.';
    else if (tags.length > 20) validationError = 'Use no more than 20 tags.';

    if (validationError) {
      updateForm({ error: validationError });
      return;
    }

    const entryId = form.id;
    setPending({ ownerId, id: entryId ?? null, action: 'save' });
    setSnapshot((current) => current?.ownerId === ownerId
      ? { ...current, error: '', notice: '' }
      : current);

    try {
      const values = { question, answer, language: form.language, tags };
      const result = entryId
        ? await supabase
            .from('kb_entries')
            .update(values)
            .eq('id', entryId)
            .eq('user_id', ownerId)
            .select(FAQ_COLUMNS)
            .maybeSingle()
        : await supabase
            .from('kb_entries')
            .insert({ ...values, user_id: ownerId })
            .select(FAQ_COLUMNS)
            .single();

      if (result.error) throw result.error;
      if (!result.data) throw new Error('This FAQ could not be saved. It may have been removed.');

      const savedEntry = result.data as FaqEntry;
      setSnapshot((current) => {
        if (current?.ownerId !== ownerId) return current;
        const nextEntries = entryId
          ? current.entries.map((entry) => entry.id === savedEntry.id ? savedEntry : entry)
          : [...current.entries, savedEntry];
        return {
          ...current,
          entries: sortEntries(nextEntries),
          error: '',
          notice: entryId ? 'FAQ updated.' : 'FAQ added.',
        };
      });
      setFormState((current) => current?.ownerId === ownerId ? null : current);
    } catch (error) {
      setSnapshot((current) => current?.ownerId === ownerId
        ? { ...current, error: errorMessage(error, 'Could not save this FAQ.'), notice: '' }
        : current);
    } finally {
      setPending((current) => current?.ownerId === ownerId && current.id === (entryId ?? null) ? null : current);
    }
  }

  async function deleteFaq(entry: FaqEntry) {
    if (!ownerId) return;
    setPending({ ownerId, id: entry.id, action: 'delete' });
    setSnapshot((current) => current?.ownerId === ownerId
      ? { ...current, error: '', notice: '' }
      : current);

    try {
      const { data, error } = await supabase
        .from('kb_entries')
        .delete()
        .eq('id', entry.id)
        .eq('user_id', ownerId)
        .select('id')
        .maybeSingle();

      if (error) throw error;
      if (!data) throw new Error('This FAQ could not be deleted. It may have already been removed.');

      setSnapshot((current) => current?.ownerId === ownerId
        ? {
            ...current,
            entries: current.entries.filter((item) => item.id !== entry.id),
            error: '',
            notice: 'FAQ deleted.',
          }
        : current);
      setDeleteCandidate(null);
      setFormState((current) => current?.ownerId === ownerId && current.value.id === entry.id ? null : current);
    } catch (error) {
      setSnapshot((current) => current?.ownerId === ownerId
        ? { ...current, error: errorMessage(error, 'Could not delete this FAQ.'), notice: '' }
        : current);
    } finally {
      setPending((current) => current?.ownerId === ownerId && current.id === entry.id ? null : current);
    }
  }

  if (authLoading) {
    return <section className="rounded-2xl border border-border bg-surface p-6 text-sm text-muted" aria-live="polite">Loading your FAQ editor…</section>;
  }

  if (!ownerId) {
    return <section className="rounded-2xl border border-border bg-surface p-6 text-sm text-muted">Sign in to manage your WhatsApp FAQs.</section>;
  }

  return (
    <section className="space-y-5 rounded-2xl border border-border bg-surface p-5 sm:p-6" aria-labelledby="whatsapp-faqs-heading">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="whatsapp-faqs-heading" className="text-lg font-semibold text-fg">WhatsApp FAQs</h2>
          <p className="mt-1 max-w-2xl text-sm text-muted">
            Write answers in your own words. The WhatsApp processor matches this content; this editor does not call an AI model.
          </p>
        </div>
        {!form && (
          <button type="button" onClick={beginAdd} disabled={loading || isBusy} className="min-h-10 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white disabled:opacity-60">
            Add FAQ
          </button>
        )}
      </header>

      {loading && <p className="text-sm text-muted" role="status">Loading your FAQs…</p>}
      {currentSnapshot?.error && <div className="rounded-xl border border-danger/30 bg-danger/5 p-3 text-sm text-danger-ink" role="alert">{currentSnapshot.error}</div>}
      {currentSnapshot?.notice && <p className="rounded-xl border border-success/30 bg-success/5 p-3 text-sm text-success-ink" role="status" aria-live="polite">{currentSnapshot.notice}</p>}
      {currentSnapshot?.error && !loading && (
        <button type="button" onClick={() => setReloadId((value) => value + 1)} className="min-h-9 rounded-lg border border-border px-3 py-2 text-sm text-fg">
          Try loading again
        </button>
      )}

      {form && (
        <form onSubmit={saveFaq} className="space-y-4 rounded-xl border border-border bg-bg/50 p-4" aria-labelledby="whatsapp-faq-form-heading">
          <h3 id="whatsapp-faq-form-heading" className="font-medium text-fg">{form.id ? 'Edit FAQ' : 'Add an FAQ'}</h3>

          <div className="space-y-1.5">
            <label htmlFor="whatsapp-faq-question" className="block text-sm font-medium text-fg">Question</label>
            <textarea
              id="whatsapp-faq-question"
              value={form.question}
              onChange={(event) => updateForm({ question: event.target.value })}
              rows={3}
              aria-describedby="whatsapp-faq-question-count"
              required
              className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-fg"
            />
            <p id="whatsapp-faq-question-count" className="text-xs text-muted">{characterCount(form.question)} / 2,000 characters</p>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="whatsapp-faq-answer" className="block text-sm font-medium text-fg">Answer</label>
            <textarea
              id="whatsapp-faq-answer"
              value={form.answer}
              onChange={(event) => updateForm({ answer: event.target.value })}
              rows={5}
              aria-describedby="whatsapp-faq-answer-count"
              required
              className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-fg"
            />
            <p id="whatsapp-faq-answer-count" className="text-xs text-muted">{characterCount(form.answer)} / 8,000 characters</p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label htmlFor="whatsapp-faq-language" className="block text-sm font-medium text-fg">Language</label>
              <select
                id="whatsapp-faq-language"
                value={form.language}
                onChange={(event) => updateForm({ language: event.target.value as FaqLanguage })}
                className="min-h-10 w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-fg"
              >
                <option value="en">English</option>
                <option value="te">Telugu</option>
                <option value="hi">Hindi</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <label htmlFor="whatsapp-faq-tags" className="block text-sm font-medium text-fg">Tags</label>
              <input
                id="whatsapp-faq-tags"
                value={form.tags}
                onChange={(event) => updateForm({ tags: event.target.value })}
                aria-describedby="whatsapp-faq-tags-help"
                placeholder="fees, timetable, exams"
                className="min-h-10 w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-fg placeholder:text-muted"
              />
              <p id="whatsapp-faq-tags-help" className="text-xs text-muted">Separate tags with commas (up to 20).</p>
            </div>
          </div>

          {form.error && <p role="alert" className="text-sm text-danger-ink">{form.error}</p>}
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={isBusy} className="min-h-10 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white disabled:opacity-60">
              {isSaving ? 'Saving…' : form.id ? 'Save changes' : 'Save FAQ'}
            </button>
            <button type="button" onClick={cancelForm} disabled={isBusy} className="min-h-10 rounded-lg border border-border px-4 py-2 text-sm text-fg disabled:opacity-60">
              Cancel
            </button>
          </div>
        </form>
      )}

      {!loading && !currentSnapshot?.error && entries.length === 0 && (
        <p className="rounded-xl border border-dashed border-border p-5 text-sm text-muted">No FAQs yet. Add a question and answer to build your WhatsApp knowledge base.</p>
      )}

      {entries.length > 0 && (
        <ul className="space-y-3" aria-label="Your WhatsApp FAQs">
          {entries.map((entry) => {
            const confirmingDelete = deleteCandidate?.ownerId === ownerId && deleteCandidate.value === entry.id;
            const isDeleting = pending?.ownerId === ownerId && pending.action === 'delete' && pending.id === entry.id;
            return (
              <li key={entry.id} className="rounded-xl border border-border p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-fg">{entry.question}</p>
                    <p className="mt-2 whitespace-pre-wrap text-sm text-muted">{entry.answer}</p>
                    <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-muted">
                      <span className="rounded-full bg-surface-2 px-2 py-1">{entry.language.toUpperCase()}</span>
                      {entry.tags.map((tag, index) => <span key={`${tag}-${index}`} className="rounded-full bg-surface-2 px-2 py-1">{tag}</span>)}
                    </div>
                  </div>
                  <div className="flex shrink-0 gap-2">
                    <button type="button" onClick={() => beginEdit(entry)} disabled={loading || isBusy} aria-label={`Edit FAQ: ${entry.question}`} className="min-h-9 rounded-lg border border-border px-3 py-2 text-sm text-fg disabled:opacity-60">
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteCandidate({ ownerId, value: entry.id })}
                      disabled={loading || isBusy}
                      aria-label={`Delete FAQ: ${entry.question}`}
                      className="min-h-9 rounded-lg border border-danger/30 px-3 py-2 text-sm text-danger-ink disabled:opacity-60"
                    >
                      Delete
                    </button>
                  </div>
                </div>
                {confirmingDelete && (
                  <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-border pt-3" aria-label={`Confirm deletion of ${entry.question}`}>
                    <span className="mr-1 text-sm text-fg">Delete this FAQ?</span>
                    <button type="button" onClick={() => void deleteFaq(entry)} disabled={isDeleting} className="min-h-9 rounded-lg bg-danger px-3 py-2 text-sm font-medium text-white disabled:opacity-60">
                      {isDeleting ? 'Deleting…' : 'Confirm delete'}
                    </button>
                    <button type="button" onClick={() => setDeleteCandidate(null)} disabled={isDeleting} className="min-h-9 rounded-lg border border-border px-3 py-2 text-sm text-fg disabled:opacity-60">
                      Keep FAQ
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
