// Run with Node 24 from the repository root. Pass --check to compare
// against the ledger. Read the distributed GLBs, including gzip sources.
import { readFileSync, writeFileSync } from 'node:fs';
import { glbJson } from '../glb-io.mjs';

const root = new URL('../../assets/characters/',import.meta.url);
const ledger = new URL('../../docs/materials/cast-rigs.tsv',import.meta.url);
const manifest = JSON.parse(readFileSync(new URL('manifest.json',root)));
const digits = ['thumb','index','middle','ring','pinky'];
const rows = [['Rig','Group','Primary','Secondary','Headgear','Bytes','Body LODs',
  'Morph channels','Eye or jaw bones','Hand bones','Finger chains','Left mm','Right mm']];

for (const [id,model] of Object.entries(manifest.characters)) {
  if (['animals','dogs'].includes(model.group)) continue;
  const bytes = readFileSync(new URL(model.glb,root));
  const g = glbJson(bytes);
  const byName = new Map(g.nodes.map((n,i)=>[n.name,i]));
  const joints = new Set(g.skins.flatMap(s=>s.joints));
  const bone = name=>joints.has(byName.get(name));
  const morphs = g.meshes.reduce((a,m)=>a+Math.max(0,...m.primitives.map(p=>p.targets?.length||0)),0);
  const face = [...joints].filter(i=>/(?:jaw|eye|lid|lip)/i.test(g.nodes[i].name)).length;
  const hands = Number(bone('hand_l'))+Number(bone('hand_r'));
  let complete = 0;
  const lengths = ['l','r'].map(side=>digits.map(name=>{
    const path = ['01','02','03','04_leaf'].map(k=>byName.get(name+'_'+k+'_'+side));
    let length = 0;
    for (const [j,i] of path.entries()) {
      if (i==null || (j<3 && !joints.has(i))) return '-';
      const n = g.nodes[i];
      if (!j) continue;
      if (!g.nodes[path[j-1]].children?.includes(i)) return '-';
      // Joint 01 to leaf in the source rig, measured along the links.
      // Exclude the wrist link. The thumb starts at the base of the palm.
      if (!n.translation || n.matrix || n.scale) throw Error(id+' '+n.name);
      length += Math.hypot(...n.translation);
    }
    complete++;
    return (length*1000).toFixed(1);
  }).join('/'));
  const lods = g.nodes.filter(n=>n.mesh!=null && /^LOD[0-2]$/.test(n.name)).length;
  rows.push([id,model.group,model.weapon?.primary||'-',model.weapon?.secondary||'-',
    model.headgear?.type||'-',bytes.length,lods,morphs,face,hands,complete,...lengths]);
}
const out = rows.map(row=>row.join('\t')+'\n').join('');
if (process.argv.includes('--check')) {
  if (readFileSync(ledger,'utf8')!==out) throw Error('Regenerate with node tools/art/cast-rigs.mjs');
} else writeFileSync(ledger,out);
console.log(rows.length-1,'human rigs measured');
