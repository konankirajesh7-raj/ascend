'use client';

import { useMemo, useState, type FormEvent } from 'react';
import { Loader2, Plus, Save, Trash2, Undo2 } from 'lucide-react';
import { toastError, toastSuccess } from '@/components/ui/toast';
import TimetableImport from '@/components/profile/TimetableImport';
import { inputClass, labelClass } from '@/components/profile/AcademicForm';
import {
  ROUTINE_KIND_COLOUR,
  ROUTINE_KIND_LABEL,
  WEEKDAY_NAMES,
  WEEKDAY_SHORT,
  WEEK_ORDER,
  hhmm,
  toMinutes,
  validateBlocks,
} from '@/lib/profile/routine';
import { ROUTINE_KINDS, type RoutineBlock, type RoutineBlockDraft, type RoutineKind } from '@/types/profile';

interface RoutineEditorProps {
  blocks: RoutineBlock[];
  onSave: (drafts: RoutineBlockDraft[]) => Promise<void>;
}

const toDraft = (block: RoutineBlock): RoutineBlockDraft => ({
  weekday: block.weekday,
  start_time: hhmm(block.start_time),
  end_time: hhmm(block.end_time),
  kind: block.kind,
  label: block.label,
  location: block.location,
  source: block.source,
});

const sortDrafts = (drafts: RoutineBlockDraft[]) =>
  [...drafts].sort((a, b) => a.weekday - b.weekday || (toMinutes(a.start_time) ?? 0) - (toMinutes(b.start_time) ?? 0));

/** Where a block came from does not make the week different. */
const comparable = (drafts: RoutineBlockDraft[]) =>
  JSON.stringify(sortDrafts(drafts).map((d) => [d.weekday, d.start_time, d.end_time, d.kind, d.label, d.location ?? null]));

const same = (a: RoutineBlockDraft[], b: RoutineBlockDraft[]) => comparable(a) === comparable(b);

/**
 * The weekly routine as an editable grid. Changes are local until "Save
 * routine", which replaces the week in one transaction.
 */
export default function RoutineEditor({ blocks, onSave }: RoutineEditorProps) {
  const saved = useMemo(() => blocks.map(toDraft), [blocks]);
  const [drafts, setDrafts] = useState<RoutineBlockDraft[]>(saved);
  const [baseline, setBaseline] = useState(saved);
  const [saving, setSaving] = useState(false);

  // New data from the server (after a save or reload) resets the editor.
  if (baseline !== saved) {
    setBaseline(saved);
    setDrafts(saved);
  }

  const [days, setDays] = useState<number[]>([1]);
  const [start, setStart] = useState('09:00');
  const [end, setEnd] = useState('10:00');
  const [kind, setKind] = useState<RoutineKind>('class');
  const [label, setLabel] = useState('');
  const [location, setLocation] = useState('');

  const problems = useMemo(() => validateBlocks(drafts), [drafts]);
  const dirty = !same(drafts, saved);

  const add = (event: FormEvent) => {
    event.preventDefault();
    if (!days.length) {
      toastError('Pick at least one day.');
      return;
    }
    const additions = days.map((weekday) => ({
      weekday,
      start_time: start,
      end_time: end,
      kind,
      label: label.trim() || ROUTINE_KIND_LABEL[kind],
      location: location.trim() || null,
      source: 'manual' as const,
    }));
    const issues = validateBlocks([...drafts, ...additions]).filter((problem) => problem.index >= drafts.length);
    if (issues.length) {
      toastError(issues[0].message);
      return;
    }
    setDrafts((current) => sortDrafts([...current, ...additions]));
    setLabel('');
  };

  const save = async () => {
    if (problems.length) {
      toastError(problems[0].message);
      return;
    }
    setSaving(true);
    try {
      await onSave(sortDrafts(drafts));
      toastSuccess('Routine saved.');
    } catch (error) {
      toastError(error instanceof Error ? error.message : 'Could not save your routine.');
    } finally {
      setSaving(false);
    }
  };

  const problemAt = new Map(problems.map((problem) => [problem.index, problem.message]));
  const indexed = drafts.map((draft, index) => ({ draft, index }));

  return (
    <div className="space-y-5">
      <p className="text-xs text-white/50">
        Your fixed week: classes, travel, meals, sleep. Tasks from college notices are scheduled into the gaps.
      </p>

      <TimetableImport
        onImport={(imported, mode) => {
          setDrafts((current) => sortDrafts(mode === 'replace' ? imported : [...current, ...imported]));
          toastSuccess('Added to the grid below. Review it, then Save routine.');
        }}
      />

      {/* Week grid: seven columns on wide screens, one day per row on phones. */}
      <div className="grid gap-3 lg:grid-cols-7">
        {WEEK_ORDER.map((weekday) => {
          const items = indexed.filter(({ draft }) => draft.weekday === weekday);
          return (
            <div key={weekday} className="min-w-0 rounded-2xl border border-white/10 bg-black/20 p-3">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-white/60">
                <span className="lg:hidden">{WEEKDAY_NAMES[weekday]}</span>
                <span className="hidden lg:inline">{WEEKDAY_SHORT[weekday]}</span>
              </p>
              {items.length === 0 && <p className="text-xs text-white/30">Nothing fixed</p>}
              <ul className="space-y-1.5">
                {items.map(({ draft, index }) => (
                  <li
                    key={`${index}-${draft.start_time}-${draft.label}`}
                    className="group relative rounded-lg border-l-2 bg-white/5 py-1.5 pl-2 pr-7 text-xs"
                    style={{ borderLeftColor: ROUTINE_KIND_COLOUR[draft.kind] }}
                  >
                    <p className="tabular-nums text-white/50">{draft.start_time}–{draft.end_time}</p>
                    <p className="break-words font-medium text-white">{draft.label}</p>
                    {draft.location && <p className="truncate text-white/40">{draft.location}</p>}
                    {problemAt.has(index) && <p className="mt-0.5 text-amber-300">{problemAt.get(index)}</p>}
                    <button
                      type="button"
                      onClick={() => setDrafts((current) => current.filter((_, i) => i !== index))}
                      className="absolute right-1 top-1 rounded p-1 text-white/40 hover:bg-white/10 hover:text-red-300"
                      aria-label={`Remove ${draft.label} on ${WEEKDAY_NAMES[draft.weekday]}`}
                    >
                      <Trash2 size={12} />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>

      <form onSubmit={add} className="space-y-4 rounded-2xl border border-white/10 bg-white/[0.03] p-4">
        <p className="text-sm font-semibold text-white">Add a block</p>
        <fieldset>
          <legend className={labelClass}>Days</legend>
          <div className="flex flex-wrap gap-1.5">
            {WEEK_ORDER.map((weekday) => {
              const on = days.includes(weekday);
              return (
                <button
                  key={weekday}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setDays((current) => (on ? current.filter((d) => d !== weekday) : [...current, weekday]))}
                  className={`min-h-9 min-w-11 rounded-lg border px-2 text-xs ${on ? 'border-[#64FFDA]/50 bg-[#64FFDA]/15 text-[#64FFDA]' : 'border-white/10 text-white/60'}`}
                >
                  {WEEKDAY_SHORT[weekday]}
                </button>
              );
            })}
            <button type="button" onClick={() => setDays([1, 2, 3, 4, 5])} className="min-h-9 px-2 text-xs text-white/50 hover:text-white">
              Mon–Fri
            </button>
            <button type="button" onClick={() => setDays([1, 2, 3, 4, 5, 6])} className="min-h-9 px-2 text-xs text-white/50 hover:text-white">
              Mon–Sat
            </button>
          </div>
        </fieldset>
        <div className="grid gap-3 sm:grid-cols-5">
          <div>
            <label className={labelClass} htmlFor="block-start">From</label>
            <input id="block-start" type="time" className={inputClass} value={start} onChange={(e) => setStart(e.target.value)} required />
          </div>
          <div>
            <label className={labelClass} htmlFor="block-end">To</label>
            <input id="block-end" type="time" className={inputClass} value={end} onChange={(e) => setEnd(e.target.value)} required />
          </div>
          <div>
            <label className={labelClass} htmlFor="block-kind">Type</label>
            <select id="block-kind" className={inputClass} value={kind} onChange={(e) => setKind(e.target.value as RoutineKind)}>
              {ROUTINE_KINDS.map((value) => <option key={value} value={value}>{ROUTINE_KIND_LABEL[value]}</option>)}
            </select>
          </div>
          <div>
            <label className={labelClass} htmlFor="block-label">Name</label>
            <input id="block-label" className={inputClass} value={label} onChange={(e) => setLabel(e.target.value)} maxLength={120} placeholder={ROUTINE_KIND_LABEL[kind]} />
          </div>
          <div>
            <label className={labelClass} htmlFor="block-location">Where (optional)</label>
            <input id="block-location" className={inputClass} value={location} onChange={(e) => setLocation(e.target.value)} maxLength={120} placeholder="Room 204" />
          </div>
        </div>
        <button type="submit" className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-white/15 px-4 text-sm text-white hover:bg-white/10">
          <Plus size={15} /> Add to grid
        </button>
      </form>

      <div className="sticky bottom-20 z-10 flex flex-wrap items-center gap-3 rounded-2xl border border-white/10 bg-[#0A192F]/95 p-3 backdrop-blur md:bottom-4">
        <button
          type="button"
          onClick={() => void save()}
          disabled={!dirty || saving}
          className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#64FFDA] px-5 text-sm font-semibold text-[#0A192F] disabled:opacity-50"
        >
          {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
          Save routine
        </button>
        {dirty && (
          <button type="button" onClick={() => setDrafts(saved)} className="inline-flex min-h-11 items-center gap-2 px-3 text-sm text-white/60 hover:text-white">
            <Undo2 size={15} /> Discard changes
          </button>
        )}
        <span className="text-xs text-white/40">
          {drafts.length} {drafts.length === 1 ? 'block' : 'blocks'}
          {problems.length ? ` · ${problems.length} to fix` : dirty ? ' · unsaved' : ''}
        </span>
      </div>
    </div>
  );
}
