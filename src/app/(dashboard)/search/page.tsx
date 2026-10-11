'use client';

import { Suspense, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { BookOpen, Code2, ExternalLink, FileText, GraduationCap, Loader2, PlayCircle, Search, ShieldCheck, Sparkles, Star } from 'lucide-react';
import PageTransition from '@/components/ui/PageTransition';
import Markdown from '@/components/coach/Markdown';
import { Snippet } from '@/components/search/SearchPalette';
import { formatDay } from '@/lib/circulars/logic';
import { groupHits, hitHref, isOfficial, type SearchHit } from '@/lib/search/mine';
import type { Repo, ResourceLink } from '@/lib/ai/resources';
import { createClient } from '@/lib/supabase/client';
import { useCaptureStore } from '@/stores/captureStore';

const LINK_ICON: Record<ResourceLink['kind'], typeof BookOpen> = {
  video: PlayCircle,
  code: Code2,
  course: GraduationCap,
  docs: BookOpen,
  article: FileText,
};

interface Resources {
  summary: string;
  links: ResourceLink[];
  repos: Repo[];
}

function Results({ query }: { query: string }) {
  const showCapture = useCaptureStore((state) => state.show);
  const [mine, setMine] = useState<SearchHit[] | null>(null);
  const [resources, setResources] = useState<Resources | null>(null);
  const [resourceError, setResourceError] = useState<string | null>(null);
  const [loadingResources, setLoadingResources] = useState(true);

  useEffect(() => {
    let stale = false;
    const controller = new AbortController();
    void (async () => {
      const { data } = await createClient().rpc('search_everything', { p_query: query, p_limit: 20 });
      if (!stale) setMine((data ?? []) as SearchHit[]);
    })();
    void (async () => {
      try {
        const response = await fetch('/api/search/resources', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ q: query }),
          signal: controller.signal,
        });
        const body = (await response.json().catch(() => ({}))) as Partial<Resources> & { error?: string };
        if (stale) return;
        if (!response.ok || !body.summary) throw new Error(body.error ?? 'Resources could not be found right now.');
        setResources({ summary: body.summary, links: body.links ?? [], repos: body.repos ?? [] });
      } catch (error) {
        if (!stale) setResourceError(error instanceof Error ? error.message : 'Resources could not be found right now.');
      } finally {
        if (!stale) setLoadingResources(false);
      }
    })();
    return () => {
      stale = true;
      controller.abort();
    };
  }, [query]);

  const groups = useMemo(() => groupHits(mine ?? []), [mine]);

  return (
    <div className="grid gap-6 lg:grid-cols-5">
      <section className="min-w-0 space-y-4 lg:col-span-3" aria-labelledby="resources-heading">
        <h2 id="resources-heading" className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-muted">
          <Sparkles size={15} className="text-primary-ink" /> How to learn it
        </h2>
        {loadingResources ? (
          <div className="flex items-center gap-2 rounded-2xl border border-border bg-surface p-5 text-sm text-muted" role="status">
            <Loader2 size={16} className="animate-spin text-primary-ink" /> Searching the web for the best free resources…
          </div>
        ) : resourceError ? (
          <p role="alert" className="rounded-2xl border border-danger/30 bg-danger/10 p-4 text-sm text-danger-ink">
            {resourceError}
          </p>
        ) : resources ? (
          <>
            <div className="rounded-2xl border border-border bg-surface p-4 text-sm leading-relaxed text-fg-soft">
              <Markdown content={resources.summary} />
              <button
                type="button"
                onClick={() => showCapture('type', `Study plan for ${query}:\n${resources.summary}`)}
                className="mt-3 inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-primary/40 px-3 text-xs font-semibold text-primary-ink hover:bg-primary/10"
              >
                <Sparkles size={13} /> Turn these steps into tasks
              </button>
            </div>

            {resources.links.length > 0 && (
              <div className="space-y-2">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">Pages the search used</p>
                <ul className="grid gap-2 sm:grid-cols-2">
                  {resources.links.map((link) => {
                    const Icon = LINK_ICON[link.kind];
                    return (
                      <li key={link.url}>
                        <a
                          href={link.url}
                          target="_blank"
                          rel="noopener noreferrer nofollow"
                          className="flex items-start gap-2.5 rounded-xl border border-border bg-surface p-3 hover:border-primary/40"
                        >
                          <Icon size={16} className="mt-0.5 flex-shrink-0 text-primary-ink" />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm text-fg">{link.hint ?? link.domain}</span>
                            <span className="flex items-center gap-1 text-[11px] text-muted">
                              {link.domain}
                              {isOfficial(link.domain) && <ShieldCheck size={11} className="text-success-ink" aria-label="Official site" />}
                            </span>
                          </span>
                          <ExternalLink size={13} className="mt-1 flex-shrink-0 text-subtle" />
                        </a>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            {resources.repos.length > 0 && (
              <div className="space-y-2">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">On GitHub</p>
                <ul className="space-y-2">
                  {resources.repos.map((repo) => (
                    <li key={repo.url}>
                      <a href={repo.url} target="_blank" rel="noopener noreferrer nofollow" className="block rounded-xl border border-border bg-surface p-3 hover:border-primary/40">
                        <span className="flex items-center gap-2 text-sm text-fg">
                          <Code2 size={14} className="flex-shrink-0 text-primary-ink" />
                          <span className="min-w-0 flex-1 truncate">{repo.name}</span>
                          <span className="inline-flex flex-shrink-0 items-center gap-0.5 text-xs text-warning-ink">
                            <Star size={11} className="fill-current" /> {repo.stars.toLocaleString('en-IN')}
                          </span>
                        </span>
                        {repo.description && <span className="mt-1 line-clamp-2 block text-xs text-muted">{repo.description}</span>}
                        <span className="mt-1 block text-[11px] text-subtle">
                          {repo.language ?? 'Code'} · updated {formatDay(repo.updated)}
                        </span>
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        ) : null}
      </section>

      <section className="order-first min-w-0 space-y-3 lg:order-none lg:col-span-2" aria-labelledby="mine-heading">
        <h2 id="mine-heading" className="text-sm font-semibold uppercase tracking-wide text-muted">
          In your ASCEND
        </h2>
        {mine === null ? (
          <Loader2 size={16} className="animate-spin text-primary-ink" />
        ) : groups.length === 0 ? (
          <p className="text-sm text-muted">Nothing of yours mentions “{query}”.</p>
        ) : (
          groups.map((group) => (
            <div key={group.kind} className="space-y-1">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">{group.label}</p>
              {group.hits.map((hit) => (
                <Link key={`${hit.kind}:${hit.id}`} href={hitHref(hit)} className="block rounded-xl border border-border bg-surface px-3 py-2 hover:border-primary/40">
                  <span className="block truncate text-sm text-fg">{hit.title}</span>
                  {hit.snippet && (
                    <span className="line-clamp-2 text-xs text-muted">
                      <Snippet text={hit.snippet} />
                    </span>
                  )}
                </Link>
              ))}
            </div>
          ))
        )}
      </section>
    </div>
  );
}

function SearchPage() {
  const router = useRouter();
  const query = (useSearchParams().get('q') ?? '').trim().slice(0, 120);
  const [draft, setDraft] = useState(query);

  return (
    <PageTransition className="min-h-screen p-4 md:p-8">
      <div className="mx-auto max-w-6xl space-y-6">
        <header className="space-y-3">
          <h1 className="text-3xl font-extrabold text-fg">Search</h1>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              const next = draft.trim();
              if (next.length >= 2) router.replace(`/search?q=${encodeURIComponent(next)}`);
            }}
            className="flex items-center gap-2 rounded-2xl border border-border bg-surface px-3 focus-within:border-primary/60"
          >
            <Search size={17} className="text-muted" />
            <input
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              maxLength={120}
              placeholder="A topic to learn, or something in your notices…"
              className="min-w-0 flex-1 bg-transparent py-3 text-base text-fg outline-none placeholder:text-subtle"
              aria-label="Search"
            />
            <button type="submit" className="min-h-10 rounded-xl bg-primary px-4 text-sm font-bold text-white hover:bg-primary/90">
              Search
            </button>
          </form>
        </header>
        {query.length >= 2 ? (
          <Results key={query} query={query} />
        ) : (
          <p className="text-sm text-muted">Search a topic (“convolution”, “Arduino line follower”) for study resources, or anything in your notices, tasks and documents.</p>
        )}
      </div>
    </PageTransition>
  );
}

export default function Page() {
  return (
    <Suspense fallback={null}>
      <SearchPage />
    </Suspense>
  );
}
