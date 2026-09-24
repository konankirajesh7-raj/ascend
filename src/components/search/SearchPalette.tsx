'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { CheckSquare, FileText, Flag, FolderLock, Globe, ListChecks, Loader2, MessageCircle, Search } from 'lucide-react';
import Modal from '@/components/ui/Modal';
import { groupHits, highlightRuns, hitHref, type SearchHit, type SearchKind } from '@/lib/search/mine';
import { formatDay } from '@/lib/circulars/logic';
import { createClient } from '@/lib/supabase/client';
import { useSearchStore } from '@/stores/searchStore';

/**
 * Search everything the student has — notices (and the words inside them),
 * tasks, goals, documents, coach chats — from any page. "/" opens it. The
 * last row hands the words to the web resource finder.
 */

const ICONS: Record<SearchKind, typeof Search> = {
  notice: FileText,
  notice_item: ListChecks,
  task: CheckSquare,
  goal: Flag,
  document: FolderLock,
  chat: MessageCircle,
};

export function Snippet({ text }: { text: string }) {
  return (
    <>
      {highlightRuns(text.replace(/\s+/g, ' ')).map((run, index) =>
        run.mark ? (
          <mark key={index} className="rounded bg-[#64FFDA]/20 px-0.5 text-[#64FFDA]">
            {run.text}
          </mark>
        ) : (
          <span key={index}>{run.text}</span>
        ),
      )}
    </>
  );
}

function Palette({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [loading, setLoading] = useState(false);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => input.current?.focus(), []);

  // Debounced; a newer query wins over a slower older one.
  useEffect(() => {
    const words = query.trim();
    let stale = false;
    const timer = window.setTimeout(async () => {
      if (words.length < 2) {
        setHits([]);
        setLoading(false);
        return;
      }
      setLoading(true);
      const { data, error } = await createClient().rpc('search_everything', { p_query: words, p_limit: 30 });
      if (stale) return;
      setHits(error ? [] : ((data ?? []) as SearchHit[]));
      setActive(0);
      setLoading(false);
    }, 180);
    return () => {
      stale = true;
      window.clearTimeout(timer);
    };
  }, [query]);

  const groups = useMemo(() => groupHits(hits), [hits]);
  const flat = useMemo(() => groups.flatMap((group) => group.hits), [groups]);
  const words = query.trim();
  // The web row sits after the results.
  const total = flat.length + (words.length >= 2 ? 1 : 0);

  const go = (index: number) => {
    if (index < flat.length) router.push(hitHref(flat[index]));
    else if (words.length >= 2) router.push(`/search?q=${encodeURIComponent(words)}`);
    else return;
    onClose();
  };

  useEffect(() => {
    list.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 rounded-2xl border border-white/15 bg-white/[0.05] px-3 focus-within:border-[#64FFDA]/60">
        {loading ? <Loader2 size={17} className="animate-spin text-[#64FFDA]" /> : <Search size={17} className="text-white/50" />}
        <input
          ref={input}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown') {
              event.preventDefault();
              setActive((current) => (total ? (current + 1) % total : 0));
            } else if (event.key === 'ArrowUp') {
              event.preventDefault();
              setActive((current) => (total ? (current - 1 + total) % total : 0));
            } else if (event.key === 'Enter') {
              event.preventDefault();
              go(active);
            }
          }}
          maxLength={100}
          placeholder="Search notices, tasks, documents, chats…"
          className="min-w-0 flex-1 bg-transparent py-3 text-base text-white outline-none placeholder:text-white/35"
          aria-label="Search"
          role="combobox"
          aria-expanded={total > 0}
          aria-controls="search-results"
          aria-activedescendant={total ? `search-row-${active}` : undefined}
        />
      </div>

      <div ref={list} id="search-results" role="listbox" className="max-h-[60dvh] space-y-3 overflow-y-auto pr-1">
        {words.length >= 2 && !loading && !flat.length && <p className="px-1 text-sm text-white/50">Nothing of yours matches “{words}”.</p>}
        {groups.map((group) => (
          <div key={group.kind} className="space-y-1">
            <p className="px-1 text-[11px] font-semibold uppercase tracking-wide text-white/45">{group.label}</p>
            {group.hits.map((hit) => {
              const index = flat.indexOf(hit);
              const Icon = ICONS[hit.kind];
              return (
                <button
                  key={`${hit.kind}:${hit.id}`}
                  id={`search-row-${index}`}
                  data-index={index}
                  type="button"
                  role="option"
                  aria-selected={active === index}
                  onMouseEnter={() => setActive(index)}
                  onClick={() => go(index)}
                  className={`flex w-full items-start gap-3 rounded-xl px-3 py-2 text-left ${active === index ? 'bg-white/10' : 'hover:bg-white/[0.06]'}`}
                >
                  <Icon size={16} className="mt-0.5 flex-shrink-0 text-[#64FFDA]" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-white">{hit.title}</span>
                    {hit.snippet && (
                      <span className="line-clamp-2 text-xs text-white/55">
                        <Snippet text={hit.snippet} />
                      </span>
                    )}
                  </span>
                  {hit.day && <span className="flex-shrink-0 text-[11px] text-white/40">{formatDay(hit.day)}</span>}
                </button>
              );
            })}
          </div>
        ))}
        {words.length >= 2 && (
          <button
            id={`search-row-${flat.length}`}
            data-index={flat.length}
            type="button"
            role="option"
            aria-selected={active === flat.length}
            onMouseEnter={() => setActive(flat.length)}
            onClick={() => go(flat.length)}
            className={`flex w-full items-center gap-3 rounded-xl border border-dashed border-white/15 px-3 py-2.5 text-left text-sm ${active === flat.length ? 'bg-white/10' : 'hover:bg-white/[0.06]'}`}
          >
            <Globe size={16} className="flex-shrink-0 text-[#64FFDA]" />
            <span className="min-w-0 flex-1 truncate text-white/85">
              Find study resources for “{words}” on the web and GitHub
            </span>
          </button>
        )}
      </div>
      <p className="text-[11px] text-white/35">↑↓ to move · Enter to open · Esc to close</p>
    </div>
  );
}

/** Mounted once in the dashboard layout. */
export default function SearchPalette() {
  const { open, show, hide } = useSearchStore();

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
      event.preventDefault();
      show();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [show]);

  return (
    <Modal isOpen={open} onClose={hide} title="Search" size="lg">
      {open && <Palette onClose={hide} />}
    </Modal>
  );
}
