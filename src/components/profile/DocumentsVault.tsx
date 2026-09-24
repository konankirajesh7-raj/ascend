'use client';

import { useRef, useState, type FormEvent } from 'react';
import { CheckCircle2, Circle, ExternalLink, FileText, Loader2, Paperclip, Plus, Trash2 } from 'lucide-react';
import Modal from '@/components/ui/Modal';
import { toastError, toastSuccess } from '@/components/ui/toast';
import { inputClass, labelClass } from '@/components/profile/AcademicForm';
import { DOCUMENT_TYPES, MAX_DOCUMENT_BYTES, type DocumentInput } from '@/lib/hooks/useStudentProfile';
import { DOCUMENT_KIND_LABEL, expiryState } from '@/lib/profile/routine';
import { localDateString } from '@/lib/utils/dates';
import { DOCUMENT_KINDS, type DocumentKind, type VaultDocument } from '@/types/profile';

interface DocumentsVaultProps {
  documents: VaultDocument[];
  onAdd: (input: DocumentInput, file: File | null) => Promise<unknown>;
  onRemove: (document: VaultDocument) => Promise<void>;
  onOpen: (document: VaultDocument) => Promise<string | null>;
}

/** What college notices ask for most often — shown as a have / missing list. */
const COMMONLY_ASKED: DocumentKind[] = [
  'aadhaar',
  'passport_photo',
  'college_id',
  'income_certificate',
  'caste_certificate',
  'bonafide',
  'marksheet_12',
  'bank_passbook',
];

function formatSize(bytes: number | null) {
  if (!bytes) return null;
  return bytes > 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export default function DocumentsVault({ documents, onAdd, onRemove, onOpen }: DocumentsVaultProps) {
  const today = localDateString();
  const fileRef = useRef<HTMLInputElement>(null);
  const [kind, setKind] = useState<DocumentKind>('aadhaar');
  const [title, setTitle] = useState('');
  const [issued, setIssued] = useState('');
  const [expires, setExpires] = useState('');
  const [notes, setNotes] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<VaultDocument | null>(null);
  const [deleting, setDeleting] = useState(false);

  const have = new Set(documents.map((document) => document.kind));

  const reset = () => {
    setTitle('');
    setIssued('');
    setExpires('');
    setNotes('');
    setFile(null);
    if (fileRef.current) fileRef.current.value = '';
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (issued && expires && expires < issued) {
      toastError('The expiry date is before the issue date.');
      return;
    }
    setSaving(true);
    try {
      await onAdd(
        { kind, title: title.trim() || DOCUMENT_KIND_LABEL[kind], issued_on: issued || null, expires_on: expires || null, notes: notes || null },
        file,
      );
      toastSuccess('Saved to your vault.');
      reset();
    } catch (error) {
      toastError(error instanceof Error ? error.message : 'Could not save that document.');
    } finally {
      setSaving(false);
    }
  };

  const open = async (document: VaultDocument) => {
    // Opened synchronously so pop-up blockers allow it, then pointed at the link.
    // (With 'noopener' the call returns null, so the opener is cut by hand.)
    const tab = window.open('about:blank', '_blank');
    if (tab) tab.opener = null;
    try {
      const url = await onOpen(document);
      if (url && tab) tab.location.href = url;
      else if (url) window.location.assign(url);
      else tab?.close();
    } catch (error) {
      tab?.close();
      toastError(error instanceof Error ? error.message : 'Could not open that file.');
    }
  };

  return (
    <div className="space-y-6">
      <p className="text-xs text-white/50">
        Keep the documents colleges keep asking for. When a notice lists required documents, the ones you already
        have are ticked off. Files are private to you and open through links that expire in a minute.
      </p>

      <div>
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-white/50">Commonly asked for</p>
        <ul className="grid gap-1.5 sm:grid-cols-2">
          {COMMONLY_ASKED.map((item) => (
            <li key={item} className="flex items-center gap-2 text-sm">
              {have.has(item) ? (
                <CheckCircle2 size={16} className="text-emerald-400" />
              ) : (
                <Circle size={16} className="text-white/25" />
              )}
              <span className={have.has(item) ? 'text-white' : 'text-white/50'}>{DOCUMENT_KIND_LABEL[item]}</span>
            </li>
          ))}
        </ul>
      </div>

      <div className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-wide text-white/50">Your documents</p>
        {documents.length === 0 && <p className="text-sm text-white/40">Nothing saved yet.</p>}
        <ul className="space-y-2">
          {documents.map((document) => {
            const state = expiryState(document.expires_on, today);
            return (
              <li key={document.id} className="flex items-start gap-3 rounded-xl border border-white/10 bg-white/5 p-3">
                <FileText size={18} className="mt-0.5 flex-shrink-0 text-[#64FFDA]" />
                <div className="min-w-0 flex-1">
                  <p className="break-words text-sm font-medium text-white">{document.title}</p>
                  <p className="text-xs text-white/50">
                    {DOCUMENT_KIND_LABEL[document.kind]}
                    {document.file_path ? ` · ${formatSize(document.size_bytes) ?? 'file attached'}` : ' · no file'}
                  </p>
                  {state === 'expired' && <p className="mt-1 text-xs font-medium text-red-300">Expired on {document.expires_on}</p>}
                  {state === 'expiring' && <p className="mt-1 text-xs font-medium text-amber-300">Expires on {document.expires_on}</p>}
                  {document.notes && <p className="mt-1 break-words text-xs text-white/40">{document.notes}</p>}
                </div>
                <div className="flex flex-shrink-0 gap-1">
                  {document.file_path && (
                    <button type="button" onClick={() => void open(document)} className="rounded-lg p-2 text-white/60 hover:bg-white/10 hover:text-white" aria-label={`Open ${document.title}`}>
                      <ExternalLink size={16} />
                    </button>
                  )}
                  <button type="button" onClick={() => setConfirmDelete(document)} className="rounded-lg p-2 text-white/60 hover:bg-white/10 hover:text-red-300" aria-label={`Delete ${document.title}`}>
                    <Trash2 size={16} />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      </div>

      <form onSubmit={submit} className="space-y-4 rounded-2xl border border-white/10 bg-white/[0.03] p-4">
        <p className="text-sm font-semibold text-white">Add a document</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className={labelClass} htmlFor="doc-kind">Type</label>
            <select id="doc-kind" className={inputClass} value={kind} onChange={(e) => setKind(e.target.value as DocumentKind)}>
              {DOCUMENT_KINDS.map((value) => <option key={value} value={value}>{DOCUMENT_KIND_LABEL[value]}</option>)}
            </select>
          </div>
          <div>
            <label className={labelClass} htmlFor="doc-title">Name</label>
            <input id="doc-title" className={inputClass} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} placeholder={DOCUMENT_KIND_LABEL[kind]} />
          </div>
          <div>
            <label className={labelClass} htmlFor="doc-issued">Issued on (optional)</label>
            <input id="doc-issued" type="date" className={inputClass} value={issued} onChange={(e) => setIssued(e.target.value)} />
          </div>
          <div>
            <label className={labelClass} htmlFor="doc-expires">Valid until (optional)</label>
            <input id="doc-expires" type="date" className={inputClass} value={expires} onChange={(e) => setExpires(e.target.value)} />
          </div>
          <div className="sm:col-span-2">
            <label className={labelClass} htmlFor="doc-notes">Notes (optional)</label>
            <input id="doc-notes" className={inputClass} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} placeholder="e.g. attested copy with the HOD" />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={() => fileRef.current?.click()} className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-white/15 px-4 text-sm text-white/80 hover:bg-white/10">
            <Paperclip size={15} /> {file ? 'Change file' : 'Attach file (optional)'}
          </button>
          {file && <span className="min-w-0 truncate text-xs text-white/60">{file.name} · {formatSize(file.size)}</span>}
          <input
            ref={fileRef}
            type="file"
            accept={DOCUMENT_TYPES.join(',')}
            className="hidden"
            onChange={(event) => {
              const chosen = event.target.files?.[0] ?? null;
              if (chosen && chosen.size > MAX_DOCUMENT_BYTES) {
                toastError('Files must be under 10 MB.');
                event.target.value = '';
                return;
              }
              setFile(chosen);
            }}
          />
        </div>

        <button type="submit" disabled={saving} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#64FFDA] px-5 text-sm font-semibold text-[#0A192F] disabled:opacity-60">
          {saving ? <Loader2 size={16} className="animate-spin" /> : <Plus size={16} />}
          Save document
        </button>
      </form>

      <Modal isOpen={confirmDelete !== null} onClose={() => setConfirmDelete(null)} title="Delete this document?">
        <p className="text-sm text-white/70">
          “{confirmDelete?.title}” and its file will be permanently deleted.
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={() => setConfirmDelete(null)} className="min-h-10 rounded-xl px-4 text-sm text-white/70 hover:bg-white/10">
            Cancel
          </button>
          <button
            type="button"
            disabled={deleting}
            onClick={async () => {
              if (!confirmDelete) return;
              setDeleting(true);
              try {
                await onRemove(confirmDelete);
                toastSuccess('Deleted.');
                setConfirmDelete(null);
              } catch (error) {
                toastError(error instanceof Error ? error.message : 'Could not delete that document.');
              } finally {
                setDeleting(false);
              }
            }}
            className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-red-500/80 px-4 text-sm font-semibold text-white hover:bg-red-500 disabled:opacity-60"
          >
            {deleting && <Loader2 size={14} className="animate-spin" />} Delete
          </button>
        </div>
      </Modal>
    </div>
  );
}
