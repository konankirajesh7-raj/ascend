import type { SupabaseClient } from '@supabase/supabase-js';
import { BUCKET, createCircular } from '@/lib/circulars/server';
import { sniffFileType } from '@/lib/utils/fileType';
import { BlockedUrlError, assertPublicUrl, checkRobots, safeFetch } from './guard';
import { extractNoticeLinks, pageText, type BoardLink } from './links';

/**
 * One visit to a watched notice board: read the page (politely — robots.txt,
 * size and time caps, public addresses only), find notice links, and turn the
 * ones not seen before into circulars in the student's review queue. The
 * first visit only records what is already there.
 */

type Db = SupabaseClient;

const MAX_PAGE_BYTES = 2 * 1024 * 1024;
const MAX_PDF_BYTES = 10 * 1024 * 1024;

export interface NoticeSource {
  id: string;
  user_id: string;
  url: string;
  baseline_done: boolean;
  imported_count: number;
}

export interface CheckResult {
  status: string;
  found: number;
  imported: { circularId: string; title: string }[];
  /** New links left for the next visit (import cap reached). */
  waiting: number;
}

/** An answer that will not change by trying again: the link is dead or forbidden. */
const permanent = (status: number) => status >= 400 && status < 500 && status !== 408 && status !== 429;

/**
 * Brings one notice home: the PDF into private storage, or the page's text.
 * Returns null for a link that is settled without a notice (robots.txt says
 * no, a dead link, a page with nothing on it); throws when trying again later
 * could work (a timeout, a server error).
 */
async function importLink(db: Db, source: NoticeSource, link: BoardLink, abortSignal?: AbortSignal): Promise<string | null> {
  const target = await assertPublicUrl(link.url);
  if (!(await checkRobots(target))) return null;
  const fetched = await safeFetch(target, { maxBytes: link.pdf ? MAX_PDF_BYTES : MAX_PAGE_BYTES });
  if (permanent(fetched.status)) return null;
  if (fetched.status >= 400) throw new Error(`the notice answered ${fetched.status}`);

  if (sniffFileType(fetched.body) === 'application/pdf') {
    // Each import writes its own file: if the same PDF was already imported
    // (from this board or another), the duplicate check removes this copy
    // only, never the file the earlier notice still uses.
    const path = `${source.user_id}/board-${link.hash}-${crypto.randomUUID()}.pdf`;
    const { error } = await db.storage.from(BUCKET).upload(path, fetched.body, { contentType: 'application/pdf', upsert: false });
    if (error) throw new Error(`could not store the PDF: ${error.message}`);
    const created = await createCircular(db, source.user_id, { paths: [path], text: null, source: 'notice_board', origin: originOf(source, link) }, { abortSignal });
    return created.id;
  }

  if (fetched.contentType.includes('text/html')) {
    const text = pageText(new TextDecoder().decode(fetched.body));
    // A link page with no notice on it (a menu, a gallery) is not worth reading.
    if (text.length < 200) return null;
    const created = await createCircular(
      db,
      source.user_id,
      { paths: [], text: `${link.text}\n\n${text}`, source: 'notice_board', origin: originOf(source, link) },
      { abortSignal },
    );
    return created.id;
  }
  return null;
}

/** Which board a notice came from and the link it was read at, for the Inbox. */
function originOf(source: NoticeSource, link: BoardLink) {
  let sender: string | undefined;
  try {
    sender = new URL(source.url).hostname.replace(/^www\./, '');
  } catch {
    sender = undefined;
  }
  return { sender, url: link.url.slice(0, 1000) };
}

/** Below this much time left, a new import (fetch plus an AI read) is not started. */
const MIN_IMPORT_MS = 25_000;

/**
 * `db` reads the board's links and writes notices (the student's own client
 * in the routes, the service role in the cron). The board's own status
 * columns are not writable by students, so they go through `statusDb` — the
 * service role.
 */
export async function checkSource(
  db: Db,
  source: NoticeSource,
  options: { maxImports: number; deadline?: number; statusDb: Db },
): Promise<CheckResult> {
  const finish = async (status: string, extra: Partial<CheckResult> = {}, fields: Record<string, unknown> = {}) => {
    const { error } = await options.statusDb
      .from('notice_sources')
      .update({ last_checked_at: new Date().toISOString(), last_status: status.slice(0, 200), ...fields })
      .eq('id', source.id);
    if (error) console.error('[notice-board] could not record the visit:', error.message);
    return { status, found: 0, imported: [], waiting: 0, ...extra };
  };

  // Claimed at the start: a visit that dies midway (a timeout, a crash) still
  // moves this board to the back of the queue instead of retrying it first.
  await options.statusDb.from('notice_sources').update({ last_checked_at: new Date().toISOString() }).eq('id', source.id);

  let page;
  try {
    const url = await assertPublicUrl(source.url);
    if (!(await checkRobots(url))) return finish('This site asks bots not to read that page (robots.txt), so it is not checked.');
    page = await safeFetch(url, { maxBytes: MAX_PAGE_BYTES });
  } catch (error) {
    return finish(error instanceof BlockedUrlError ? error.message : 'The page could not be reached. It will be tried again later.');
  }
  if (page.status >= 400) return finish(`The page answered with an error (${page.status}). It will be tried again later.`);
  if (!page.contentType.includes('html')) return finish('That address is not a web page. Use the page that lists the notices.');

  const links = extractNoticeLinks(new TextDecoder().decode(page.body), page.url);
  const { data: seenRows } = await db
    .from('notice_source_links')
    .select('link_hash')
    .eq('source_id', source.id)
    .in('link_hash', links.length ? links.map((link) => link.hash) : ['-'.repeat(32)]);
  const seen = new Set((seenRows ?? []).map((row) => row.link_hash as string));
  const fresh = links.filter((link) => !seen.has(link.hash));

  // First visit: remember what is already there instead of importing a year of old notices.
  if (!source.baseline_done) {
    if (fresh.length) {
      await db.from('notice_source_links').upsert(
        fresh.map((link) => ({ source_id: source.id, link_hash: link.hash, url: link.url.slice(0, 1000), title: link.text.slice(0, 200) })),
        { onConflict: 'source_id,link_hash', ignoreDuplicates: true },
      );
    }
    return finish(
      links.length ? `Watching — ${links.length} notices already on the board. New ones will come to your inbox.` : 'Watching — no notice links found on this page yet.',
      { found: links.length },
      { baseline_done: true },
    );
  }

  // The AI read stops at the deadline (the notice is then marked failed, with
  // "Read again") rather than running past the function's time limit.
  const abortSignal = options.deadline ? AbortSignal.timeout(Math.max(1, options.deadline - Date.now())) : undefined;
  const imported: CheckResult['imported'] = [];
  let settled = 0;
  let attempts = 0;
  for (const link of fresh) {
    // Failed attempts do not use up the import slots — a link that keeps
    // failing must not block the ones after it — but they are capped.
    if (imported.length >= options.maxImports || attempts >= options.maxImports + 3) break;
    if (options.deadline && options.deadline - Date.now() < MIN_IMPORT_MS) break;
    attempts += 1;
    let circularId: string | null = null;
    try {
      circularId = await importLink(db, source, link, abortSignal);
    } catch (error) {
      // Could work later: leave it unseen so the next visit tries again.
      if (!(error instanceof BlockedUrlError)) {
        console.warn('[notice-board] import failed, will retry:', error instanceof Error ? error.message : error);
        continue;
      }
    }
    const { error: seenError } = await db
      .from('notice_source_links')
      .upsert({ source_id: source.id, link_hash: link.hash, url: link.url.slice(0, 1000), title: link.text.slice(0, 200), circular_id: circularId }, { onConflict: 'source_id,link_hash' });
    if (seenError) console.error('[notice-board] could not record a seen link:', seenError.message);
    settled += 1;
    if (circularId) imported.push({ circularId, title: link.text });
  }

  const waiting = Math.max(0, fresh.length - settled);
  const status = imported.length
    ? `${imported.length} new notice${imported.length === 1 ? '' : 's'} added to your inbox${waiting ? ` · ${waiting} more next time` : ''}.`
    : fresh.length && waiting
      ? `${waiting} new notice${waiting === 1 ? '' : 's'} found — reading them shortly.`
      : 'No new notices.';
  return finish(status, { found: links.length, imported, waiting }, { imported_count: source.imported_count + imported.length });
}
