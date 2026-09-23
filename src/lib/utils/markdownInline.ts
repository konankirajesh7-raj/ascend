/**
 * Inline markdown tokenizer for coach replies: code, bold, strikethrough,
 * emphasis and links. Pure — no React — so it can be unit tested.
 *
 * It used to share one module-level /g regex across recursive calls. A bold
 * token recursed into its inner text, and the inner call reset that shared
 * regex's lastIndex to 0 on its way out. The outer loop's next exec() then
 * started from the beginning, found the same token again and recursed again —
 * forever. Any coach reply containing **bold** or _italic_ froze the tab.
 * Every call now builds its own RegExp, so recursion cannot disturb a caller.
 */

export type InlineToken =
  | { kind: 'text'; text: string }
  | { kind: 'code'; text: string }
  | { kind: 'strong' | 'strike' | 'em'; children: InlineToken[] }
  | { kind: 'link'; label: string; href: string | null; raw: string };

const INLINE_SOURCE = String.raw`(` +
  String.raw`\x60[^\x60\n]+\x60` + // `code`
  String.raw`)|(\*\*[^*]+\*\*)` + // **bold**
  String.raw`|(__[^_]+__)` + // __bold__
  String.raw`|(~~[^~]+~~)` + // ~~strike~~
  String.raw`|(\*[^*\n]+\*)` + // *em*
  String.raw`|(_[^_\n]+_)` + // _em_
  String.raw`|(\[[^\]\n]+\]\([^)\s]+\))`; // [label](href)

/** Real replies nest two or three levels at most; this only stops abuse. */
const MAX_DEPTH = 6;

/** Only absolute web links and in-app paths become anchors. */
export function safeHref(href: string): string | null {
  return /^https?:\/\//i.test(href) || href.startsWith('/') ? href : null;
}

export function tokenizeInline(text: string, depth = 0): InlineToken[] {
  if (depth > MAX_DEPTH) return text ? [{ kind: 'text', text }] : [];

  const tokens: InlineToken[] = [];
  const pattern = new RegExp(INLINE_SOURCE, 'g');
  let cursor = 0;

  for (let match = pattern.exec(text); match; match = pattern.exec(text)) {
    if (match.index > cursor) tokens.push({ kind: 'text', text: text.slice(cursor, match.index) });
    const token = match[0];

    if (token.startsWith('`')) {
      tokens.push({ kind: 'code', text: token.slice(1, -1) });
    } else if (token.startsWith('**') || token.startsWith('__')) {
      tokens.push({ kind: 'strong', children: tokenizeInline(token.slice(2, -2), depth + 1) });
    } else if (token.startsWith('~~')) {
      tokens.push({ kind: 'strike', children: tokenizeInline(token.slice(2, -2), depth + 1) });
    } else if (token.startsWith('[')) {
      const split = token.indexOf('](');
      tokens.push({
        kind: 'link',
        label: token.slice(1, split),
        href: safeHref(token.slice(split + 2, -1)),
        raw: token,
      });
    } else {
      tokens.push({ kind: 'em', children: tokenizeInline(token.slice(1, -1), depth + 1) });
    }

    cursor = match.index + token.length;
  }

  if (cursor < text.length) tokens.push({ kind: 'text', text: text.slice(cursor) });
  return tokens;
}
