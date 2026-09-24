/** A row from search_everything, and where it leads. Shared by the palette and the search page. */

export type SearchKind = 'notice' | 'notice_item' | 'task' | 'goal' | 'document' | 'chat';

export interface SearchHit {
  kind: SearchKind;
  id: string;
  title: string;
  snippet: string | null;
  parent_id: string | null;
  day: string | null;
  score: number;
}

export const KIND_LABEL: Record<SearchKind, string> = {
  notice: 'Notices',
  notice_item: 'In your notices',
  task: 'Tasks',
  goal: 'Goals',
  document: 'Documents',
  chat: 'Coach chats',
};

export const KIND_ORDER: SearchKind[] = ['notice', 'notice_item', 'task', 'goal', 'document', 'chat'];

export function hitHref(hit: SearchHit): string {
  switch (hit.kind) {
    case 'notice':
      return `/inbox/${hit.id}`;
    case 'notice_item':
      return hit.parent_id ? `/inbox/${hit.parent_id}` : '/inbox';
    case 'goal':
      return `/goals/${hit.id}`;
    case 'task':
      return hit.parent_id ? `/goals/${hit.parent_id}` : '/dashboard';
    case 'document':
      return '/profile?tab=documents';
    case 'chat':
      return '/coach';
  }
}

/** Groups hits by kind in a fixed order, keeping the rank order inside each group. */
export function groupHits(hits: SearchHit[]) {
  return KIND_ORDER.map((kind) => ({ kind, label: KIND_LABEL[kind], hits: hits.filter((hit) => hit.kind === kind) })).filter(
    (group) => group.hits.length > 0,
  );
}

/** Splits a ts_headline snippet ("… «biometric» …") into plain and highlighted runs. */
export function highlightRuns(snippet: string): { text: string; mark: boolean }[] {
  const runs: { text: string; mark: boolean }[] = [];
  const pattern = /«([^»]*)»/g;
  let last = 0;
  for (let match = pattern.exec(snippet); match; match = pattern.exec(snippet)) {
    if (match.index > last) runs.push({ text: snippet.slice(last, match.index), mark: false });
    runs.push({ text: match[1], mark: true });
    last = match.index + match[0].length;
  }
  if (last < snippet.length) runs.push({ text: snippet.slice(last), mark: false });
  return runs;
}

/** Government, university and board sites — shown with an "official" mark. */
export function isOfficial(domain: string) {
  return /(\.gov\.in|\.nic\.in|\.ac\.in|\.edu(\.in)?|\.gov|\.res\.in)$/i.test(domain);
}
