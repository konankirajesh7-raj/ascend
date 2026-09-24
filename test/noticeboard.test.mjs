import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assertPublicUrl, isPrivateAddress, robotsAllows, robotsRules, BlockedUrlError } from '@/lib/noticeboard/guard';
import { extractNoticeLinks, pageText } from '@/lib/noticeboard/links';

test('private, loopback, metadata and mapped addresses are refused', () => {
  for (const address of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1', '::1', 'fd00::1', 'fe80::1', '::ffff:10.0.0.1', '64:ff9b::a00:1']) {
    assert.equal(isPrivateAddress(address), true, address);
  }
  for (const address of ['8.8.8.8', '172.32.0.1', '103.21.244.1', '2606:4700::1111']) {
    assert.equal(isPrivateAddress(address), false, address);
  }
});

test('only plain public https URLs pass, before any DNS lookup is needed', async () => {
  const refused = [
    'http://college.ac.in/notices',
    'https://user:pw@college.ac.in/',
    'https://college.ac.in:8443/',
    'https://127.0.0.1/',
    'https://[::1]/',
    'https://169.254.169.254/latest/meta-data',
    'https://localhost/',
    'https://intranet.corp/',
    'ftp://college.ac.in/',
    'not a url',
  ];
  for (const url of refused) {
    await assert.rejects(assertPublicUrl(url), BlockedUrlError, url);
  }
  // A public IP literal needs no DNS.
  assert.equal((await assertPublicUrl('https://8.8.8.8/')).hostname, '8.8.8.8');
});

test('robots.txt: our group wins over *, longest rule wins', () => {
  const text = `User-agent: *\nDisallow: /\n\nUser-agent: ASCEND-NoticeBot\nDisallow: /admin\nAllow: /admin/notices\n`;
  const rules = robotsRules(text);
  assert.equal(robotsAllows(rules, '/notices'), true);
  assert.equal(robotsAllows(rules, '/admin/secret'), false);
  assert.equal(robotsAllows(rules, '/admin/notices/2026'), true);

  const star = robotsRules('User-agent: *\nDisallow: /private\nDisallow: /*.pdf$\n');
  assert.equal(robotsAllows(star, '/notices'), true);
  assert.equal(robotsAllows(star, '/private/x'), false);
  assert.equal(robotsAllows(star, '/files/a.pdf'), false);
  assert.equal(robotsAllows(robotsRules(''), '/anything'), true);
});

test('notice links are picked out of a board page', () => {
  const html = `
    <nav><a href="/">Home</a><a href="/about">About</a><a href="https://facebook.com/college">FB</a></nav>
    <ul>
      <li><a href="/uploads/exam-fee-circular.pdf">Supplementary exam fee — last date 30 Sep</a></li>
      <li><a href="notices/sports-meet.html">Annual sports meet registration notice</a></li>
      <li><a href="/uploads/exam-fee-circular.pdf#page=2">duplicate</a></li>
      <li><a href="/gallery">Photo gallery</a></li>
      <li><a href="/files/ePass.pdf">ఈపాస్ సర్క్యులర్</a></li>
    </ul>`;
  const links = extractNoticeLinks(html, new URL('https://college.ac.in/board/'));
  assert.deepEqual(
    links.map((link) => [link.url, link.pdf]),
    [
      ['https://college.ac.in/uploads/exam-fee-circular.pdf', true],
      ['https://college.ac.in/board/notices/sports-meet.html', false],
      ['https://college.ac.in/files/ePass.pdf', true],
    ],
  );
  assert.equal(links[0].hash.length, 32);
});

test('page text drops scripts and navigation', () => {
  const text = pageText('<html><body><nav>Menu</nav><script>alert(1)</script><main><h1>Notice</h1><p>Fee due 30 Sep.</p></main></body></html>');
  assert.match(text, /Notice/);
  assert.match(text, /Fee due 30 Sep\./);
  assert.doesNotMatch(text, /Menu|alert/);
});
