'use client';

import { useCallback, useEffect, useState } from 'react';
import { ChevronDown, Loader2, Radar, RefreshCw, Trash2 } from 'lucide-react';
import { toastError, toastSuccess } from '@/components/ui/toast';
import { createClient } from '@/lib/supabase/client';
import { resolveUserFast } from '@/lib/supabase/currentUser';

/**
 * Watch the college's public notice board: new PDFs and notice pages posted
 * there are read and land in this inbox for review, checked every six hours
 * (or now, on request). Public https pages only.
 */

interface Board {
  id: string;
  url: string;
  label: string | null;
  enabled: boolean;
  last_checked_at: string | null;
  last_status: string | null;
  imported_count: number;
}

function ago(iso: string | null) {
  if (!iso) return 'not checked yet';
  const minutes = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  if (minutes < 1) return 'checked just now';
  if (minutes < 60) return `checked ${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  return hours < 24 ? `checked ${hours} h ago` : `checked ${Math.round(hours / 24)} d ago`;
}

export default function NoticeBoards({ onImported }: { onImported: () => void }) {
  const [boards, setBoards] = useState<Board[] | null>(null);
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState('');
  const [adding, setAdding] = useState(false);
  const [checking, setChecking] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const supabase = createClient();
    const user = await resolveUserFast(supabase);
    if (!user) return;
    const { data } = await supabase
      .from('notice_sources')
      .select('id, url, label, enabled, last_checked_at, last_status, imported_count')
      .eq('user_id', user.id)
      .order('created_at');
    const rows = (data ?? []) as Board[];
    setBoards(rows);
    if (rows.length) setOpen(true);
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const add = async () => {
    if (!url.trim()) return;
    setAdding(true);
    setError(null);
    try {
      const response = await fetch('/api/notice-sources', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: url.trim() }),
      });
      const body = (await response.json().catch(() => ({}))) as { source?: Board; error?: string };
      if (!response.ok || !body.source) throw new Error(body.error ?? 'That board could not be added.');
      setBoards((current) => [...(current ?? []), body.source!]);
      setUrl('');
      toastSuccess('Watching that notice board');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That board could not be added.');
    } finally {
      setAdding(false);
    }
  };

  const checkNow = async (board: Board) => {
    setChecking(board.id);
    try {
      const response = await fetch(`/api/notice-sources/${board.id}/check`, { method: 'POST' });
      const body = (await response.json().catch(() => ({}))) as { status?: string; imported?: unknown[]; error?: string };
      if (!response.ok || !body.status) throw new Error(body.error ?? 'The board could not be checked.');
      if (body.imported?.length) onImported();
      await load();
    } catch (err) {
      toastError(err instanceof Error ? err.message : 'The board could not be checked.');
    } finally {
      setChecking(null);
    }
  };

  const remove = async (board: Board) => {
    const { error: deleteError } = await createClient().from('notice_sources').delete().eq('id', board.id);
    if (deleteError) {
      toastError('That board could not be removed.');
      return;
    }
    setBoards((current) => (current ?? []).filter((row) => row.id !== board.id));
  };

  if (boards === null) return null;

  return (
    <section className="rounded-2xl border border-white/10 bg-white/[0.03]">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="flex w-full items-center gap-3 px-4 py-3 text-left"
      >
        <Radar size={17} className="flex-shrink-0 text-[#64FFDA]" />
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-white">College notice board</span>
          <span className="block text-xs text-white/50">
            {boards.length ? `Watching ${boards.length} ${boards.length === 1 ? 'page' : 'pages'} — new notices arrive here` : 'Watch your college’s notices page — new notices arrive here by themselves'}
          </span>
        </span>
        <ChevronDown size={16} className={`flex-shrink-0 text-white/40 transition ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="space-y-3 border-t border-white/10 px-4 py-3">
          {boards.map((board) => (
            <div key={board.id} className="flex flex-wrap items-start gap-2 rounded-xl border border-white/10 bg-white/[0.03] p-3">
              <div className="min-w-0 flex-1">
                <a href={board.url} target="_blank" rel="noopener noreferrer nofollow" className="block truncate text-sm text-white hover:underline">
                  {board.label ?? board.url}
                </a>
                <p className="text-xs text-white/55">{board.last_status ?? 'Not checked yet.'}</p>
                <p className="text-[11px] text-white/35">
                  {ago(board.last_checked_at)} · {board.imported_count} imported
                </p>
              </div>
              <button
                type="button"
                onClick={() => void checkNow(board)}
                disabled={checking !== null}
                className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-[#64FFDA]/40 px-2.5 text-xs font-medium text-[#64FFDA] hover:bg-[#64FFDA]/10 disabled:opacity-50"
              >
                {checking === board.id ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />} Check now
              </button>
              <button
                type="button"
                onClick={() => void remove(board)}
                className="inline-flex min-h-9 min-w-9 items-center justify-center rounded-lg text-white/40 hover:bg-white/10 hover:text-red-200"
                aria-label={`Stop watching ${board.label ?? board.url}`}
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))}

          {boards.length < 3 && (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void add();
              }}
              className="flex flex-wrap gap-2"
            >
              <input
                value={url}
                onChange={(event) => setUrl(event.target.value)}
                inputMode="url"
                placeholder="https://yourcollege.ac.in/notices"
                maxLength={500}
                className="min-w-0 flex-1 rounded-xl border border-white/15 bg-white/[0.05] px-3 text-sm text-white outline-none placeholder:text-white/30 focus:border-[#64FFDA]/60"
                aria-label="Notice board address"
              />
              <button
                type="submit"
                disabled={adding || !url.trim()}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-[#64FFDA] px-4 text-sm font-bold text-[#0A192F] hover:bg-[#64FFDA]/90 disabled:opacity-50"
              >
                {adding && <Loader2 size={14} className="animate-spin" />} Watch
              </button>
            </form>
          )}
          {error && (
            <p role="alert" className="text-xs text-red-200">
              {error}
            </p>
          )}
          <p className="text-[11px] text-white/35">
            Public pages only. Checked every 6 hours; robots.txt is respected. The first check just notes the notices already there.
            {boards.length < 3 && (
              <>
                {' '}
                <button
                  type="button"
                  onClick={() => setUrl(`${window.location.origin}/samples/notice-board.html`)}
                  style={{ minHeight: 0 }}
                  className="text-[#64FFDA]/80 underline-offset-2 hover:underline"
                >
                  Try the sample board
                </button>
              </>
            )}
          </p>
        </div>
      )}
    </section>
  );
}
