// The blast cutter ended at 2.5 m. Two clipped winches, the middle
// divider and loose reinforcing rods were left in midair. Load the mask
// after cutParts has removed M03's shore hut, including on late LODs.
import { BufferGeometry } from 'three';
import { gameplayGeometry, setGameplayGeometry } from '../engine/gameplay-geometry.js';
import { skinIslands } from './body-kit.js';

// dam_arch_destroyed.glb and its two reductions. Each material records
// [removed triangle count, unsupported islands]. Key by the least
// quantized (x,y) pair on an island, independent of remapped indices.
// 5 mm shell contact graph. To regenerate the rows after a mesh bake,
// PRINT_DAM_REMNANTS=1 node tests/unit/run.mjs dam-remnants
const debris = [
  {
    cast_iron: [628, [
      840840254,842478653,842675261,855061257,855192310,856044278,864367043,866857411,
      874197112,874262650,894709227,896740824,899165347,941237169,944120080,944120098,
      947920860,949101160,949756522,974075254,974330212,974658219,974854827,977737774,
      977934364,981939435,988550889,988689855,998454507,1012217067,1098127524,1115035653,
      1116412105,1119565174,1119885821,1120671751,1124081919,1127429355,1130569988,1131820480,
      1133256036,1135419683,1136400823,1138956683,1140597958,1143944427,1146887700,1147673553,
      1154096340,1154292718,1154751992,1157706987,1159341374,1159930524,1160781860,1164910151,
      1167336347,1168516349,1214066755,1227174494,1231761881,1235693138,1240673577,1242968237,
      1242968685,1245000060,1260663152,1266102262,
    ]],
    conc_dark: [36, [981939435,989017421,998454507,1012217067,1127429355,1132082509,1143944427,1157706987]],
    concrete_board: [92, [1050223404,1050223922]],
  },
  {
    cast_iron: [347, [
      842478663,842740807,855323382,864432560,865415599,866988482,873541748,874328185,
      874459238,894971351,896740824,899230885,910960174,941433778,944120098,944251162,
      948117448,959258256,970923003,974075254,974330212,974658220,974854837,977737774,
      984364267,988550889,988689855,999306475,1012544747,1098127524,1116412105,1119565174,
      1119885821,1121064987,1124081919,1126373690,1127757274,1130569988,1131755023,1133256036,
      1135616301,1135941758,1136400823,1139284355,1140597978,1144337643,1146887700,1147935698,
      1154227412,1159341374,1159930524,1160132058,1167926174,1168778501,1190273617,1214066755,
      1227371102,1231761901,1236414038,1240673577,1242968237,1243165290,
    ]],
    conc_dark: [13, [989279512,999306475,1132082509,1144337643]],
    concrete_board: [40, [1050223404,1050223922]],
  },
  {
    cast_iron: [78, [
      860041940,878850125,903687292,922559704,946283391,948510972,948838649,971709727,
      975117282,978269509,979049117,992745173,1123235141,1134239994,1144202425,1217409047,
      1218850397,
    ]],
    concrete_board: [28, [1054156048,1054614284]],
    steel_painted: [4, [426454901,621424501,1523527541,1720725365]],
  },
];

function stripLoose(root, lod) {
  const plan = debris[lod];
  if (!root || !plan) return;
  root.traverse(mesh => {
    if (!mesh.isMesh || !mesh.visible) return;
    const part = mesh.material?.name?.split('~')[0];
    const mask = part?.startsWith('kit:') && plan[part.slice(4)];
    const src = mesh.geometry, pos = src?.attributes.position, idx = src?.index;
    if (!mask || !idx || !(pos?.array instanceof Uint16Array) || pos.normalized) return;
    const [count, keys] = mask, loose = new Set(keys);
    const island = skinIslands(src), first = new Float64Array(pos.count).fill(Infinity);
    for (let i = 0; i < pos.count; i++) {
      const id = island[i];
      first[id] = Math.min(first[id], pos.getX(i) * 65536 + pos.getY(i));
    }
    const keep = [], matched = new Set();
    for (let i = 0; i < idx.count; i += 3) {
      const a = idx.getX(i), code = first[island[a]];
      if (loose.has(code)) matched.add(code);
      else keep.push(a, idx.getX(i + 1), idx.getX(i + 2));
    }
    // Reject a partial match on a re-export or a smaller door primitive.
    if (matched.size !== keys.length || idx.count - keep.length !== count * 3) return;
    const drawn = new BufferGeometry();
    for (const [name, attr] of Object.entries(src.attributes)) drawn.setAttribute(name, attr);
    drawn.setIndex(keep);
    setGameplayGeometry(drawn, gameplayGeometry(src));
    mesh.geometry = drawn;
  });
}

export function clearDamBreach(building) {
  const data = building.object3d.userData, previous = data.onLodAttached;
  building.lods.forEach(stripLoose);
  data.onLodAttached = (i, lod) => {
    previous?.(i, lod);
    stripLoose(lod, i);
  };
}
