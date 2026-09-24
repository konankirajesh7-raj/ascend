import fs from 'node:fs';
for (const line of fs.readFileSync('.env.local', 'utf8').split(/\r?\n/)) {
  const m = line.match(/^([A-Z_][A-Z0-9_]*)=(.*)$/);
  if (m) process.env[m[1]] = m[2].trim().replace(/^"(.*)"$/, '$1');
}
const { extractTimetable } = await import('@/lib/ai/timetable');
const data = new Uint8Array(fs.readFileSync(process.argv[2]));
const t = Date.now();
const r = await extractTimetable({ data, mediaType: 'image/jpeg' }, { userId: '96a1a2fa-d508-4b8b-be89-b7bfb6f597a6' });
console.log(`${r.provider}/${r.model} in ${Date.now() - t}ms, ${r.drafts.length} blocks, notes: ${r.object.notes}`);
const days = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
for (const b of r.drafts) console.log(' ', days[b.weekday], b.start_time + '-' + b.end_time, b.label, '[' + b.kind + ']', b.location ?? '');
