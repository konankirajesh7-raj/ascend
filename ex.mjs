import fs from 'node:fs';
for (const line of fs.readFileSync('.env.local', 'utf8').split(/\r?\n/)) {
  const m = line.match(/^([A-Z_][A-Z0-9_]*)=(.*)$/);
  if (m) process.env[m[1]] = m[2].trim().replace(/^"(.*)"$/, '$1');
}
const { extractCircular } = await import('@/lib/ai/circular');
const { buildReviewItems, scheduleItems, appliesToMe, eligibilityVerdict } = await import('@/lib/circulars/logic');
const { extractText, getDocumentProxy } = await import('unpdf');
const pdfBytes = new Uint8Array(fs.readFileSync('public/samples/scholarship-circular.pdf'));
const { text } = await extractText(await getDocumentProxy(pdfBytes.slice()), { mergePages: false });
const pageText = text.map((t, i) => `--- Page ${i + 1} ---\n${t}`).join('\n');
const mode = process.argv[2];
const t = Date.now();
const input = mode === 'text' ? { files: [], text: pageText } : { files: [{ data: pdfBytes, mediaType: 'application/pdf' }], text: pageText };
const r = await extractCircular(input, { userId: '96a1a2fa-d508-4b8b-be89-b7bfb6f597a6', today: '2026-09-24', telugu: true });
const e = r.extraction;
console.log(`[${mode}] ${r.provider}/${r.model} ${Date.now() - t}ms`);
console.log('title:', e.title, '| ref:', e.reference_no, '| issued:', e.issued_on, '| priority:', e.priority);
console.log('summary:', e.summary);
console.log('te:', (e.summary_te ?? '').slice(0, 120));
console.log('audience:', JSON.stringify(e.audience), '| elig:', JSON.stringify(e.eligibility));
console.log('deadlines:', e.deadlines.map((d) => `${d.label} ${d.date} ${d.time ?? ''} p${d.page} c${d.confidence}`).join(' | '));
console.log('actions:', e.actions.map((a) => `${a.title} (${a.minutes}m, due ${a.due_date})`).join(' | '));
console.log('documents:', e.documents.map((d) => `${d.name}[${d.kind}]`).join(' | '));
console.log('fees:', JSON.stringify(e.fees.map((f) => [f.label, f.amount, f.late_fine])));
console.log('events:', e.events.map((ev) => `${ev.title} ${ev.date} ${ev.time} @${ev.venue}`).join(' | '));
const items = buildReviewItems(e, '2026-09-24', new Set(['aadhaar']));
console.log('YOU HAVE', items.filter((i) => i.makeTask).length, 'TASKS');
const routine = [1,2,3,4,5].map((weekday) => ({ weekday, start_time: '09:15', end_time: '16:00' }));
const placed = scheduleItems(items.filter((i) => i.makeTask), routine, '2026-09-24', { nowMinutes: 20 * 60 });
items.filter((i) => i.makeTask).forEach((i, n) => console.log('  ', i.title, '→', placed[n].scheduled_date, placed[n].scheduled_time, placed[n].tight ? 'TIGHT' : ''));
console.log('applies (ECE yr3):', appliesToMe(e.audience, { program: 'B.Tech', branch: 'ECE', year_of_study: 3, semester: 5, section: 'B' }).verdict,
  '| elig:', eligibilityVerdict(e.eligibility, { cgpa: 8, residence: 'day_scholar' }).verdict);
