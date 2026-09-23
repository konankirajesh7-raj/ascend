import assert from 'node:assert/strict';
import test from 'node:test';

import { tokenizeInline, safeHref } from '@/lib/utils/markdownInline';

// Each case runs under a hard time budget. The original implementation looped
// forever on bold/italic, which would hang the suite; this makes a regression
// fail fast instead.
function tokenizeWithin(text, ms = 200) {
  const started = performance.now();
  const tokens = tokenizeInline(text);
  const elapsed = performance.now() - started;
  assert.ok(elapsed < ms, `tokenizing took ${elapsed.toFixed(1)}ms — likely an infinite loop`);
  return tokens;
}

test('bold text terminates — this exact reply froze the coach chat', () => {
  const tokens = tokenizeWithin('You skipped **3 evening blocks** this week');
  assert.deepEqual(tokens, [
    { kind: 'text', text: 'You skipped ' },
    { kind: 'strong', children: [{ kind: 'text', text: '3 evening blocks' }] },
    { kind: 'text', text: ' this week' },
  ]);
});

test('italic text terminates — underscore and asterisk forms', () => {
  assert.deepEqual(tokenizeWithin('Try _one_ thing'), [
    { kind: 'text', text: 'Try ' },
    { kind: 'em', children: [{ kind: 'text', text: 'one' }] },
    { kind: 'text', text: ' thing' },
  ]);
  assert.deepEqual(tokenizeWithin('a *b* c')[1], {
    kind: 'em',
    children: [{ kind: 'text', text: 'b' }],
  });
});

test('several emphasised spans in one line are each found once', () => {
  const tokens = tokenizeWithin('**A** then **B** then _C_');
  const kinds = tokens.map((token) => token.kind);
  assert.deepEqual(kinds, ['strong', 'text', 'strong', 'text', 'em']);
});

test('nested emphasis inside bold is tokenized, not re-scanned forever', () => {
  const [strong] = tokenizeWithin('**really _very_ important**');
  assert.equal(strong.kind, 'strong');
  assert.deepEqual(
    strong.children.map((child) => child.kind),
    ['text', 'em', 'text'],
  );
});

test('code spans are literal — no emphasis parsed inside', () => {
  assert.deepEqual(tokenizeWithin('run `**not bold**` now'), [
    { kind: 'text', text: 'run ' },
    { kind: 'code', text: '**not bold**' },
    { kind: 'text', text: ' now' },
  ]);
});

test('links: web and in-app paths are kept, anything else is neutralised', () => {
  const [safe] = tokenizeWithin('[docs](https://example.com)');
  assert.equal(safe.kind, 'link');
  assert.equal(safe.href, 'https://example.com');

  const [local] = tokenizeWithin('[goals](/goals)');
  assert.equal(local.href, '/goals');

  const [script] = tokenizeWithin('[click](javascript:alert(1))');
  assert.equal(script.href, null, 'javascript: URLs must never become anchors');
  assert.equal(safeHref('data:text/html,hi'), null);
});

test('plain text and empty input pass through', () => {
  assert.deepEqual(tokenizeWithin('just words'), [{ kind: 'text', text: 'just words' }]);
  assert.deepEqual(tokenizeWithin(''), []);
});

test('a long reply with heavy formatting stays fast', () => {
  const line = 'Do **this** and _that_, then ~~skip~~ `code` [x](/x). ';
  const tokens = tokenizeWithin(line.repeat(400), 500);
  assert.ok(tokens.length > 400);
});
