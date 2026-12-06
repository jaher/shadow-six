const W = await import('./glb-winding-core.mjs');
const { readGlb } = await import('../glb-io.mjs');
await W.ready;
const [f, rx, res] = process.argv.slice(2);
const doc = new W.Doc(readGlb(f));
const prs = W.primitives(doc);
const seen = new Set();
for (const pr of prs) {
  if (!new RegExp(rx).test(pr.matName)) continue;
  const key = `${pr.mesh}:${pr.prim}`; if (seen.has(key)) continue; seen.add(key);
  const g = W.primGeometry(doc, pr), P = W.patches(g);
  const c = {};
  for (const q of P.patches) { const k = `${q.closed ? 'closed' : 'open'}${q.orientable ? '' : '-nonor'} vol${q.vol > 1e-9 ? '+' : q.vol < -1e-9 ? '-' : '0'}`; c[k] = (c[k] || 0) + q.tris.length; }
  console.log(key, pr.matName, 'tris', g.tris.length / 3, 'patches', P.patches.length, JSON.stringify(c));
}
if (res) {
  const r = W.analyse(doc, { res: +res });
  for (const p of r.report) { const cl = p.rows.filter((x) => x.verdict === 'close'); if (cl.length) console.log('res', res, p.key, p.mat, 'close rows', cl.length, 'tris', cl.reduce((s, x) => s + x.n, 0), 'b', cl.reduce((s, x) => s + x.bNow, 0)); }
  console.log('flips', [...r.flips.values()].reduce((s, x) => s + x.size, 0), 'closes', [...r.closes.values()].reduce((s, x) => s + x.size, 0), 'px', r.px);
}
