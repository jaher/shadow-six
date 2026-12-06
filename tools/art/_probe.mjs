import { readGlb } from '../glb-io.mjs';
import * as W from './glb-winding-core.mjs';
await W.ready;
for (const f of process.argv.slice(2)) {
  const t0 = Date.now();
  const doc = new W.Doc(readGlb(f));
  const r = W.analyse(doc);
  let n = 0; for (const s of r.flips.values()) n += s.size;
  console.log(`\n${f}: ${r.prims.length} prims, flip ${n} tris in ${r.flips.size} prims, px ${r.px?.toFixed(3)} (${Date.now() - t0} ms)`);
  for (const p of r.report) {
    const fl = p.rows.filter((x) => x.verdict === 'flip'), other = p.rows.filter((x) => x.verdict !== 'flip');
    console.log(`  prim ${p.prim} ${p.mat} tris ${p.tris}: flip ${fl.length} patches (${fl.map((x) => `${x.kind}:${x.n}/${x.tris} f${x.fNow} b${x.bNow}`).slice(0, 6).join(' ')}) other ${other.map((x) => `${x.verdict}:${x.kind}:${x.tris} f${x.fNow} b${x.bNow}`).slice(0, 5).join(' ')}`);
  }
  if (process.env.FIX) {
    const out = W.applyFixes(doc, r.flips, r.closes);
    const d2 = new W.Doc(out.glb);
    console.log('  applied', out.stats, 'dirty views', out.dirty, 'diff', W.diffDocs(doc, d2, r.closes, out.dups), 'bytes', doc.bin.length, '->', d2.bin.length);
  }
}
