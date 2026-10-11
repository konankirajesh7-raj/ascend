'use client';

import { Fragment, type ReactNode } from 'react';
import { tokenizeInline, type InlineToken } from '@/lib/utils/markdownInline';

/**
 * A small markdown renderer for coach replies.
 *
 * It builds React elements directly and never touches dangerouslySetInnerHTML,
 * so model output cannot inject markup. It covers what the coach prompts
 * actually produce — paragraphs, emphasis, lists, quotes, code and links —
 * rather than the whole CommonMark surface.
 */

function renderTokens(tokens: InlineToken[], keyPrefix: string): ReactNode[] {
  return tokens.map((token, index) => {
    const key = `${keyPrefix}-i${index}`;
    switch (token.kind) {
      case 'text':
        return <Fragment key={key}>{token.text}</Fragment>;
      case 'code':
        return (
          <code key={key} className="rounded bg-surface-2 px-1 py-0.5 font-mono text-[0.85em] text-primary-ink">
            {token.text}
          </code>
        );
      case 'strong':
        return (
          <strong key={key} className="font-semibold text-fg">
            {renderTokens(token.children, key)}
          </strong>
        );
      case 'strike':
        return (
          <span key={key} className="line-through opacity-70">
            {renderTokens(token.children, key)}
          </span>
        );
      case 'em':
        return (
          <em key={key} className="italic">
            {renderTokens(token.children, key)}
          </em>
        );
      case 'link':
        return token.href ? (
          <a
            key={key}
            href={token.href}
            target="_blank"
            rel="noopener noreferrer"
            className="text-primary-ink underline underline-offset-2 hover:text-fg"
          >
            {token.label}
          </a>
        ) : (
          <Fragment key={key}>{token.raw}</Fragment>
        );
    }
  });
}

function renderInline(text: string, keyPrefix: string): ReactNode[] {
  return renderTokens(tokenizeInline(text), keyPrefix);
}

const HEADING = /^(#{1,3})\s+(.*)$/;
const BULLET = /^\s*[-*+]\s+(.*)$/;
const NUMBERED = /^\s*\d+[.)]\s+(.*)$/;
const QUOTE = /^>\s?(.*)$/;
const RULE = /^(-{3,}|\*{3,}|_{3,})\s*$/;

const HEADING_CLASS = [
  'mt-3 mb-1 text-base font-bold text-fg',
  'mt-3 mb-1 text-sm font-bold text-fg',
  'mt-2 mb-1 text-sm font-semibold text-fg',
];

export function Markdown({ content, className }: { content: string; className?: string }) {
  const lines = content.split('\n');
  const blocks: ReactNode[] = [];
  let paragraph: string[] = [];
  let key = 0;

  const flushParagraph = () => {
    if (!paragraph.length) return;
    const text = paragraph.join('\n');
    paragraph = [];
    blocks.push(
      <p key={`p${key++}`} className="whitespace-pre-line leading-relaxed [&:not(:first-child)]:mt-2">
        {renderInline(text, `p${key}`)}
      </p>,
    );
  };

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];

    if (line.trimStart().startsWith('```')) {
      flushParagraph();
      const code: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trimStart().startsWith('```')) {
        code.push(lines[i]);
        i += 1;
      }
      blocks.push(
        <pre
          key={`c${key++}`}
          className="mt-2 overflow-x-auto rounded-lg bg-surface-2 p-3 font-mono text-xs text-primary-ink"
        >
          <code>{code.join('\n')}</code>
        </pre>,
      );
      continue;
    }

    if (!line.trim()) {
      flushParagraph();
      continue;
    }

    if (RULE.test(line)) {
      flushParagraph();
      blocks.push(<hr key={`r${key++}`} className="my-3 border-border" />);
      continue;
    }

    const heading = HEADING.exec(line);
    if (heading) {
      flushParagraph();
      const level = Math.min(heading[1].length, 3);
      const Tag = (['h3', 'h4', 'h5'] as const)[level - 1];
      blocks.push(
        <Tag key={`h${key++}`} className={HEADING_CLASS[level - 1]}>
          {renderInline(heading[2], `h${key}`)}
        </Tag>,
      );
      continue;
    }

    const quote = QUOTE.exec(line);
    if (quote) {
      flushParagraph();
      const quoted = [quote[1]];
      while (i + 1 < lines.length && QUOTE.test(lines[i + 1])) {
        i += 1;
        quoted.push(QUOTE.exec(lines[i])![1]);
      }
      blocks.push(
        <blockquote
          key={`q${key++}`}
          className="mt-2 border-l-2 border-primary/40 pl-3 italic text-fg-soft"
        >
          {renderInline(quoted.join('\n'), `q${key}`)}
        </blockquote>,
      );
      continue;
    }

    const ordered = NUMBERED.test(line);
    const listMatch = ordered ? NUMBERED.exec(line) : BULLET.exec(line);
    if (listMatch) {
      flushParagraph();
      const items = [listMatch[1]];
      const pattern = ordered ? NUMBERED : BULLET;
      while (i + 1 < lines.length && pattern.test(lines[i + 1])) {
        i += 1;
        items.push(pattern.exec(lines[i])![1]);
      }
      const listKey = `l${key++}`;
      const rendered = items.map((item, index) => (
        <li key={`${listKey}-${index}`} className="leading-relaxed">
          {renderInline(item, `${listKey}-${index}`)}
        </li>
      ));
      blocks.push(
        ordered ? (
          <ol key={listKey} className="mt-2 list-decimal space-y-1 pl-5 marker:text-primary-ink">
            {rendered}
          </ol>
        ) : (
          <ul key={listKey} className="mt-2 list-disc space-y-1 pl-5 marker:text-primary-ink">
            {rendered}
          </ul>
        ),
      );
      continue;
    }

    paragraph.push(line);
  }

  flushParagraph();

  return <div className={className}>{blocks}</div>;
}

export default Markdown;
