import fs from 'node:fs';
for (const line of fs.readFileSync('.env.local', 'utf8').split(/\r?\n/)) {
  const m = line.match(/^([A-Z_][A-Z0-9_]*)=(.*)$/);
  if (m) process.env[m[1]] = m[2].trim().replace(/^"(.*)"$/, '$1');
}
const { extractTimetable } = await import('@/lib/ai/timetable');
const data = new Uint8Array(fs.readFileSync(process.argv[2]));
const days = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
// Ground truth, from the image.
const truth = {
  Mon: ['09:15 DSC-E1','10:15 DVLSI','11:15 T&P','12:15 LUNCH','13:00 MPMC LAB','15:00 Student'],
  Tue: ['09:15 DSC-E1','10:15 MPMC','11:15 DIVP','12:15 LUNCH','13:00 CS','14:00 DVLSI','15:00 Student'],
  Wed: ['09:15 CS','10:15 DBMS LAB','12:15 LUNCH','13:00 SE','14:00 DSC-E1','15:00 Student'],
  Thu: ['09:15 SE','10:15 CS','11:15 MPMC','12:15 LUNCH','13:00 DVLSI','14:00 DIVP','15:00 Student'],
  Fri: ['09:15 SE','10:15 MPMC','11:15 DIVP','12:15 LUNCH','13:00 CODING','15:00 Student'],
};
for (let run = 1; run <= 3; run++) {
  const t = Date.now();
  try {
    const r = await extractTimetable({ data, mediaType: 'image/jpeg' }, { userId: '96a1a2fa-d508-4b8b-be89-b7bfb6f597a6' });
    let hit = 0, total = 0; const miss = [];
    for (const [day, cells] of Object.entries(truth)) for (const cell of cells) {
      total++; const [time, code] = [cell.slice(0,5), cell.slice(6)];
      const found = r.drafts.find((b) => days[b.weekday] === day && b.start_time === time && b.label.toUpperCase().startsWith(code.toUpperCase()));
      if (found) hit++; else miss.push(`${day} ${cell}`);
    }
    console.log(`run ${run}: read by ${r.provider}/${r.model}, ${Date.now() - t}ms, ${r.drafts.length} blocks, weekday cells correct ${hit}/${total}`, miss.length ? 'missed: ' + miss.join('; ') : '');
    if (run === 1) console.log('   sample:', r.drafts.filter((b) => b.weekday === 1).map((b) => `${b.start_time}-${b.end_time} ${b.label} [${b.kind}] ${b.location ?? ''}`).join(' | '));
  } catch (e) { console.log(`run ${run} FAILED ${Date.now() - t}ms`, JSON.stringify(e.failures ?? e.message)); }
  if (run < 3) await new Promise((r) => setTimeout(r, 35_000));
}
