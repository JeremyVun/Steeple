#!/usr/bin/env node
// Prints, for each shot in a report that used keep:, which map fields changed
// between each kept probe and the final one. A reading aid for a smoke drive;
// it asserts nothing.
//
//   node tools/compare.mjs runs/shots/report.jsonl [name-prefix]

import fs from 'node:fs';

const [file, prefix = ''] = process.argv.slice(2);
const FIELDS = ['mapZoom', 'mapCentre', 'markKeys', 'markSpots'];
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

for (const text of fs.readFileSync(file, 'utf8').split('\n').filter(Boolean)) {
  const line = JSON.parse(text);
  if (!line.name.startsWith(prefix) || !line.custom) continue;
  const labels = Object.keys(line.kept ?? {});
  const points = labels.map((label) => [label, line.kept[label]]).concat([['end', line.custom]]);
  for (let i = 1; i < points.length; i += 1) {
    const [from, a] = points[i - 1];
    const [to, b] = points[i];
    const changed = FIELDS.filter((field) => !same(a[field], b[field]));
    console.log(`${line.name}--${line.frame} ${from} -> ${to}: ${changed.length ? `CHANGED ${changed.join(', ')}` : 'map unchanged'}`
      + ` (zoom ${b.mapZoom}, ${b.marks} marks, place ${b.placeId}, open ${b.openId ? 'yes' : 'no'}, pinShift ${JSON.stringify(b.pinShift)}, countsUnderPin ${b.countsUnderPin})`);
  }
}
