'use client';

import { useRef, useState } from 'react';
import { Camera, Loader2, AlertTriangle } from 'lucide-react';
import { WEEKDAY_SHORT, hhmm } from '@/lib/profile/routine';
import type { RoutineBlockDraft } from '@/types/profile';

interface TimetableImportProps {
  /** Hands the reviewed blocks to the editor; nothing is saved here. */
  onImport: (blocks: RoutineBlockDraft[], mode: 'replace' | 'add') => void;
}

const MAX_UPLOAD = 4 * 1024 * 1024;
const MAX_EDGE = 2000;

/**
 * Phone photos are often 5–12 MB — over the server's request limit. Shrink to
 * a 2000px JPEG in the browser; timetables stay perfectly readable.
 */
async function shrink(file: File): Promise<Blob> {
  if (file.type === 'application/pdf') return file;
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) {
    throw new Error(
      file.type.includes('heic') || file.type.includes('heif')
        ? 'This browser cannot read HEIC photos. Take a screenshot of it, or change the camera format to JPG.'
        : 'That image could not be read. Try a JPG or PNG.',
    );
  }
  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Could not prepare the image.'))), 'image/jpeg', 0.85),
  );
}

export default function TimetableImport({ onImport }: TimetableImportProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [found, setFound] = useState<RoutineBlockDraft[] | null>(null);
  const [notes, setNotes] = useState<string | null>(null);
  const [keep, setKeep] = useState<boolean[]>([]);

  const read = async (file: File) => {
    setBusy(true);
    setError(null);
    setFound(null);
    try {
      const body = await shrink(file);
      if (body.size > MAX_UPLOAD) throw new Error('That PDF is over 4 MB. Try a photo of the timetable instead.');
      const form = new FormData();
      form.append('file', body, file.type === 'application/pdf' ? 'timetable.pdf' : 'timetable.jpg');
      const response = await fetch('/api/ai/timetable', { method: 'POST', body: form });
      const payload = (await response.json().catch(() => ({}))) as { blocks?: RoutineBlockDraft[]; notes?: string | null; error?: string };
      if (!response.ok || !payload.blocks) throw new Error(payload.error ?? 'The timetable could not be read. Try a clearer photo.');
      if (!payload.blocks.length) throw new Error(payload.notes || 'No classes were found in that image. Try a clearer, straight-on photo.');
      setFound(payload.blocks);
      setKeep(payload.blocks.map(() => true));
      setNotes(payload.notes ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The timetable could not be read.');
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const chosen = found?.filter((_, index) => keep[index]) ?? [];

  return (
    <div className="rounded-2xl border border-dashed border-[#64FFDA]/30 bg-[#64FFDA]/5 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-white">Fill it from your timetable</p>
          <p className="text-xs text-white/50">Upload a photo or PDF. You review every block before anything is saved.</p>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={() => inputRef.current?.click()}
          className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-[#64FFDA]/40 px-4 text-sm font-medium text-[#64FFDA] hover:bg-[#64FFDA]/10 disabled:opacity-60"
        >
          {busy ? <Loader2 size={15} className="animate-spin" /> : <Camera size={15} />}
          {busy ? 'Reading… (up to a minute)' : 'Upload timetable'}
        </button>
        <input
          ref={inputRef}
          type="file"
          accept="image/*,application/pdf"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void read(file);
          }}
        />
      </div>

      {error && (
        <p role="alert" className="mt-3 flex items-start gap-2 text-xs text-red-300">
          <AlertTriangle size={14} className="mt-px flex-shrink-0" /> {error}
        </p>
      )}

      {found && (
        <div className="mt-4 space-y-3">
          <p className="text-xs text-white/70">
            Found {found.length} {found.length === 1 ? 'block' : 'blocks'}. Untick anything that is wrong.
          </p>
          {notes && <p className="text-xs text-amber-200">Note: {notes}</p>}
          <ul className="max-h-72 space-y-1 overflow-y-auto pr-1">
            {found.map((block, index) => (
              <li key={`${block.weekday}-${block.start_time}-${index}`}>
                <label className="flex cursor-pointer items-center gap-3 rounded-lg px-2 py-1.5 text-sm text-white/80 hover:bg-white/5">
                  <input
                    type="checkbox"
                    checked={keep[index] ?? false}
                    onChange={(event) => setKeep((current) => current.map((value, i) => (i === index ? event.target.checked : value)))}
                    className="h-4 w-4 accent-[#64FFDA]"
                  />
                  <span className="w-10 text-white/50">{WEEKDAY_SHORT[block.weekday]}</span>
                  <span className="w-24 tabular-nums text-white/60">{hhmm(block.start_time)}–{hhmm(block.end_time)}</span>
                  <span className="min-w-0 flex-1 truncate">{block.label}</span>
                  <span className="text-xs text-white/40">{block.kind}</span>
                </label>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={!chosen.length}
              onClick={() => {
                onImport(chosen, 'replace');
                setFound(null);
              }}
              className="min-h-10 rounded-xl bg-[#64FFDA] px-4 text-sm font-semibold text-[#0A192F] disabled:opacity-50"
            >
              Use these ({chosen.length}) instead of my routine
            </button>
            <button
              type="button"
              disabled={!chosen.length}
              onClick={() => {
                onImport(chosen, 'add');
                setFound(null);
              }}
              className="min-h-10 rounded-xl border border-white/15 px-4 text-sm text-white/80 hover:bg-white/10 disabled:opacity-50"
            >
              Add to my routine
            </button>
            <button type="button" onClick={() => setFound(null)} className="min-h-10 px-3 text-sm text-white/50 hover:text-white">
              Discard
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
