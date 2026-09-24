import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groupHits, highlightRuns, hitHref, isOfficial } from '@/lib/search/mine';

test('ts_headline markers become highlighted runs', () => {
  assert.deepEqual(highlightRuns('and complete «biometric» authentication'), [
    { text: 'and complete ', mark: false },
    { text: 'biometric', mark: true },
    { text: ' authentication', mark: false },
  ]);
  assert.deepEqual(highlightRuns('no markers'), [{ text: 'no markers', mark: false }]);
});

test('each kind of hit opens the right page', () => {
  const hit = (kind, extra = {}) => ({ kind, id: 'id1', title: 't', snippet: null, parent_id: null, day: null, score: 1, ...extra });
  assert.equal(hitHref(hit('notice')), '/inbox/id1');
  assert.equal(hitHref(hit('notice_item', { parent_id: 'c9' })), '/inbox/c9');
  assert.equal(hitHref(hit('task', { parent_id: 'g2' })), '/goals/g2');
  assert.equal(hitHref(hit('goal')), '/goals/id1');
  assert.equal(hitHref(hit('document')), '/profile?tab=documents');
  assert.equal(hitHref(hit('chat')), '/coach');
});

test('groups keep a fixed order and drop empty kinds', () => {
  const groups = groupHits([
    { kind: 'chat', id: '1', title: 'a', snippet: null, parent_id: null, day: null, score: 0.5 },
    { kind: 'notice', id: '2', title: 'b', snippet: null, parent_id: null, day: null, score: 0.4 },
  ]);
  assert.deepEqual(groups.map((group) => group.kind), ['notice', 'chat']);
});

test('official sites are government, university and board domains', () => {
  for (const domain of ['telanganaepass.cgg.gov.in', 'scholarships.gov.in', 'jntuh.ac.in', 'nptel.ac.in', 'mit.edu', 'nic.in'.replace(/^/, 'x.')]) {
    assert.equal(isOfficial(domain), true, domain);
  }
  for (const domain of ['buddy4study.com', 'shiksha.com', 'gov.in.example.com', 'youtube.com']) {
    assert.equal(isOfficial(domain), false, domain);
  }
});
