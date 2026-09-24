'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ClipboardPaste, FileUp, Loader2, Sparkles, X, AlertTriangle } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { resolveUserFast } from '@/lib/supabase/currentUser';
import { shrinkImage } from '@/lib/utils/imageShrink';

const MAX_FILES = 8;
const ACCEPT = 'application/pdf,image/jpeg,image/png,image/webp,image/heic,image/heif';
const SAMPLE = '/samples/scholarship-circular.pdf';

type Stage = 'idle' | 'uploading' | 'reading';

/**
 * Add a college notice: photos or PDF pages, pasted text (a WhatsApp
 * forward), or the built-in sample. Files go straight from the browser into
 * private storage; the server then reads them and the student lands on the
 * review screen.
 */
export default function NewNotice() {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [mode, setMode] = useState<'files' | 'paste'>('files');
  const [text, setText] = useState('');
  const [stage, setStage] = useState<Stage>('idle');
  const [error, setError] = useState<string | null>(null);

  const busy = stage !== 'idle';

  const addFiles = (list: FileList | null) => {
    if (!list) return;
    const incoming = [...list].filter((file) => ACCEPT.split(',').includes(file.type));
    if (incoming.length < list.length) setError('Only PDF files and photos (JPG, PNG, WebP, HEIC) can be read.');
    setFiles((current) => [...current, ...incoming].slice(0, MAX_FILES));
  };

  const submit = async (payload: { files?: (File | Blob)[]; text?: string; source: 'upload' | 'paste' | 'sample' }) => {
    setError(null);
    try {
      const supabase = createClient();
      const user = await resolveUserFast(supabase);
      if (!user) throw new Error('Please sign in again.');

      const paths: string[] = [];
      if (payload.files?.length) {
        setStage('uploading');
        const batch = crypto.randomUUID();
        for (const [index, original] of payload.files.entries()) {
          const blob = await shrinkImage(original);
          const extension = blob.type === 'application/pdf' ? 'pdf' : blob.type === 'image/png' ? 'png' : blob.type === 'image/webp' ? 'webp' : 'jpg';
          const path = `${user.id}/${batch}/${index + 1}.${extension}`;
          const { error: uploadError } = await supabase.storage
            .from('circulars')
            .upload(path, blob, { contentType: blob.type || 'application/octet-stream', upsert: false });
          if (uploadError) throw new Error('A file could not be uploaded. Check your connection and try again.');
          paths.push(path);
        }
      }

      setStage('reading');
      const response = await fetch('/api/circulars', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ file_paths: paths, text: payload.text, source: payload.source }),
      });
      const result = (await response.json().catch(() => ({}))) as { id?: string; error?: string; also?: number };
      if (!response.ok || !result.id) throw new Error(result.error ?? 'The notice could not be read. Try again.');
      router.push(result.also ? `/inbox/${result.id}?also=${result.also}` : `/inbox/${result.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
      setStage('idle');
    }
  };

  const trySample = async () => {
    setError(null);
    setStage('uploading');
    try {
      const response = await fetch(SAMPLE);
      if (!response.ok) throw new Error('The sample could not be loaded.');
      const blob = await response.blob();
      await submit({ files: [new File([blob], 'sample-circular.pdf', { type: 'application/pdf' })], source: 'sample' });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The sample could not be loaded.');
      setStage('idle');
    }
  };

  if (busy) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-2xl border border-[#64FFDA]/30 bg-[#64FFDA]/5 px-6 py-10 text-center" role="status">
        <Loader2 size={28} className="animate-spin text-[#64FFDA]" />
        <p className="text-base font-semibold text-white">{stage === 'uploading' ? 'Uploading…' : 'Reading your notice…'}</p>
        <p className="max-w-sm text-xs text-white/55">
          {stage === 'uploading'
            ? 'Sending the pages to your private storage.'
            : 'Finding deadlines, documents, fees and what you need to do. This usually takes 15–40 seconds.'}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4 rounded-2xl border border-white/10 bg-white/[0.03] p-4 md:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-base font-semibold text-white">Add a college notice</p>
          <p className="text-xs text-white/50">PDF, photos of each page, or text copied from WhatsApp.</p>
        </div>
        <div role="tablist" aria-label="How to add the notice" className="flex rounded-xl border border-white/10 bg-black/20 p-1">
          {([['files', 'Upload', FileUp], ['paste', 'Paste text', ClipboardPaste]] as const).map(([value, label, Icon]) => (
            <button
              key={value}
              role="tab"
              type="button"
              aria-selected={mode === value}
              onClick={() => setMode(value)}
              className={`flex min-h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-medium ${mode === value ? 'bg-[#64FFDA]/15 text-[#64FFDA]' : 'text-white/60'}`}
            >
              <Icon size={14} /> {label}
            </button>
          ))}
        </div>
      </div>

      {mode === 'files' ? (
        <>
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            onDragOver={(event) => event.preventDefault()}
            onDrop={(event) => {
              event.preventDefault();
              addFiles(event.dataTransfer.files);
            }}
            className="flex w-full flex-col items-center gap-2 rounded-2xl border border-dashed border-white/20 px-4 py-8 text-center hover:border-[#64FFDA]/50 hover:bg-[#64FFDA]/5"
          >
            <FileUp size={26} className="text-[#64FFDA]" />
            <span className="text-sm font-medium text-white">Choose files or take photos</span>
            <span className="text-xs text-white/45">Up to {MAX_FILES} pages · PDF, JPG, PNG, WebP</span>
          </button>
          <input
            ref={inputRef}
            type="file"
            multiple
            accept={ACCEPT}
            className="hidden"
            onChange={(event) => {
              addFiles(event.target.files);
              event.target.value = '';
            }}
          />
          {files.length > 0 && (
            <ul className="space-y-1.5">
              {files.map((file, index) => (
                <li key={`${file.name}-${index}`} className="flex items-center gap-2 rounded-lg bg-white/5 px-3 py-2 text-xs text-white/80">
                  <span className="w-12 text-white/40">Page {index + 1}</span>
                  <span className="min-w-0 flex-1 truncate">{file.name}</span>
                  <button type="button" onClick={() => setFiles((current) => current.filter((_, i) => i !== index))} className="rounded p-1 text-white/40 hover:text-white" aria-label={`Remove ${file.name}`}>
                    <X size={14} />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <button
            type="button"
            disabled={!files.length}
            onClick={() => void submit({ files, source: 'upload' })}
            className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#64FFDA] px-5 text-sm font-semibold text-[#0A192F] disabled:opacity-40 sm:w-auto"
          >
            Read {files.length > 1 ? `these ${files.length} pages` : 'this notice'}
          </button>
        </>
      ) : (
        <>
          <textarea
            value={text}
            onChange={(event) => setText(event.target.value)}
            rows={7}
            maxLength={30_000}
            placeholder="Paste the notice here — for example a message forwarded in your class WhatsApp group."
            className="w-full rounded-xl border border-white/10 bg-white/5 p-3 text-sm text-white outline-none placeholder:text-white/30 focus:border-[#64FFDA]/50"
          />
          <button
            type="button"
            disabled={text.trim().length < 20}
            onClick={() => void submit({ text, source: 'paste' })}
            className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#64FFDA] px-5 text-sm font-semibold text-[#0A192F] disabled:opacity-40 sm:w-auto"
          >
            Read this text
          </button>
        </>
      )}

      {error && (
        <p role="alert" className="flex items-start gap-2 text-xs text-red-300">
          <AlertTriangle size={14} className="mt-px flex-shrink-0" /> {error}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2 border-t border-white/10 pt-3 text-xs text-white/50">
        <Sparkles size={14} className="text-amber-300" />
        No notice handy?
        <button type="button" onClick={() => void trySample()} className="font-semibold text-[#64FFDA] underline-offset-2 hover:underline">
          Try a sample 4-page scholarship circular
        </button>
      </div>
    </div>
  );
}
