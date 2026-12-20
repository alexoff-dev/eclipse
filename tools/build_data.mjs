// node tools/build_data.mjs elements.json  ->  data/eclipses.js (elements, type and map path)
import fs from 'fs';
import { track, sky, observer } from '../engine.js';
const names = { '2043-04-09': 'total', '2043-10-03': 'annular' };   // the shadow's axis misses the Earth, its edge does not
const out = JSON.parse(fs.readFileSync(process.argv[2])).map((e) => {
  e.ms = Date.parse(e.t0); delete e.t0; delete e.g;
  const t = track(e, 2), r = (l) => l.map(([a, b]) => [+a.toFixed(3), +b.toFixed(3)]);
  let type = names[e.id] || 'partial';
  if (t.mid.length) {
    const k = t.mid.map(([lat, lon, , ms]) => sky(e, observer({ lat, lon }), ms).L2 < 0);
    type = k.every((x) => x) ? 'total' : k.some((x) => x) ? 'hybrid' : 'annular';
  }
  return { id: e.id, type, ...e, path: t.mid.length ? { mid: r(t.mid), north: r(t.north), south: r(t.south) } : null };
});
fs.writeFileSync('data/eclipses.js', '// Made by tools/build_elements.py and tools/build_data.mjs. Times are UTC; t in hours from ms.\nexport default [\n' + out.map((e) => JSON.stringify(e)).join(',\n') + '\n];\n');
console.log(out.map((e) => e.id + ' ' + e.type).join('\n'));
