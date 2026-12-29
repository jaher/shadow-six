import { BufferGeometry, Float32BufferAttribute, Group, Mesh } from 'three';
import { gameplayGeometry, setGameplayGeometry } from '../engine/gameplay-geometry.js';

// Build a few flat-shaded faces per bay in the original kiosk's metre frame.
// Each face gets private UVs, including the folded edges of the papers.
function faces() {
  const xyz = [], st = [], indices = [];
  let sin, cos;
  return {
    bay(i) {
      const angle = (i + .5) * Math.PI / 4;
      sin = Math.sin(angle);
      cos = Math.cos(angle);
    },
    quad(a, b, c, d, [l, bottom, r, top] = [0, 0, .4, .15]) {
      const k = xyz.length / 3;
      for (const [x, y, z] of [a, b, c, d]) xyz.push(cos * x + sin * z, y, cos * z - sin * x);
      st.push(l, bottom, r, bottom, r, top, l, top);
      indices.push(k, k + 1, k + 2, k, k + 2, k + 3);
    },
    build() {
      const g = new BufferGeometry();
      g.setAttribute('position', new Float32BufferAttribute(xyz, 3));
      g.setAttribute('uv', new Float32BufferAttribute(st, 2));
      g.setIndex(indices);
      g.computeVertexNormals();
      return g;
    },
  };
}

function bundle(page, rail, x, top, front) {
  const l = x - .147, r = x + .147, back = front - .219, base = 1.55;
  const edge = [.032, .988, .30, .95];
  page.quad([l, base, front], [r, base, front], [r, top, front], [l, top, front], edge);
  page.quad([r, base, back], [l, base, back], [l, top, back], [r, top, back], edge);
  page.quad([l, base, back], [l, base, front], [l, top, front], [l, top, back], edge);
  page.quad([r, base, front], [r, base, back], [r, top, back], [r, top, front], edge);
  page.quad([l, top, front], [r, top, front], [r, top, back], [l, top, back], [.028, .935, .31, .02]);
  // A narrow band over the fold, stood 2 mm clear of the printed face.
  const a = x - .007, b = x + .007, y = top + .002, z = front + .002;
  rail.quad([a, base, z], [b, base, z], [b, y, z], [a, y, z]);
  rail.quad([a, y, z], [b, y, z], [b, y, back], [a, y, back]);
}

/**
 * Refit one unplaced paris_kiosk.glb clone before placing its 16 copies. The
 * cast-iron shell, two former drums and all seven draw slots stay shared.
 * Reuse the bookseller's atlas cell and the Seine book stalls' open spreads.
 */
export function fitParisKiosk(root, shop, paper, mergeOverlay) {
  let steel, glass, pages;
  root.traverse(m => {
    if (!m.isMesh) return;
    switch (m.material.name.replace(/^paris:/, '')) {
      case 'paris_green': steel = m; break;
      case 'glass_dark': glass = m; break;
      case 'book_pages': pages = m; break;
    }
  });
  if (!steel || !glass || !pages) return;

  const rail = faces(), pane = faces(), page = faces();
  const edge = Math.tan(Math.PI / 8), front = 1.32 * Math.cos(Math.PI / 8);
  const back = front - .44, jaw = .47;
  // Overlap both quantized endpoints by a millimetre. Fold the lip round
  // the sloped paper carrier, then return it under the stock.
  function ring(y, z, h, d) {
    rail.quad([-edge * z, y, z], [edge * z, y, z], [edge * d, h, d], [-edge * d, h, d]);
  }
  for (let i = 0; i < 8; i++) {
    rail.bay(i); pane.bay(i); page.bay(i);
    ring(1.149, 1.274, 1.17, 1.33);
    ring(1.17, 1.33, 1.55, 1.3);
    ring(1.55, 1.3, 1.55, .68);

    // Printed spreads between the iron posts. Alternate issues around the kiosk.
    for (let j = 0; j < 3; j++) {
      const x = (j - 1) * .3, l = x - .137, r = x + .137;
      const u = ((j + i) % 3) / 3;
      page.quad([l, 1.196, 1.337], [r, 1.196, 1.337], [r, 1.525, 1.311], [l, 1.525, 1.311],
        [u + .008, .94, u + .325, .02]);
    }

    // An inset counter towards the starting square. Continue adjoining
    // shelves across posts, advancing by one shelf (66 source pixels) a pair.
    const z = i ? front : back, w = i ? front * edge : jaw;
    const u = i ? (i % 2 ? .042 : .5) : .22;
    const v = i ? .06 + .158 * Math.floor((i - 1) / 2) : .309;
    const du = i ? .458 : .575, dv = du * .9 / (w * 2);
    pane.quad([-w, 1.549, z], [w, 1.549, z], [w, 2.451, z], [-w, 2.451, z],
      [u / 3, (1 + v + dv) / 2, (u + du) / 3, (1 + v) / 2]);
  }
  rail.bay(0); page.bay(0);
  for (const x of [-jaw, jaw]) {
    const l = x < 0 ? front + .02 : back, r = x < 0 ? back : front + .02;
    rail.quad([x, 1.549, l], [x, 1.549, r], [x, 2.451, r], [x, 2.451, l]);
  }
  bundle(page, rail, -.247, 1.651, 1.27);
  bundle(page, rail, .19, 1.61, 1.204);

  root.updateMatrixWorld(true);
  for (const [mesh, panels, material] of [[pages, page, paper], [glass, pane, shop]]) {
    const g = panels.build().applyMatrix4(mesh.matrixWorld.clone().invert());
    g.computeBoundingBox();
    g.computeBoundingSphere();
    setGameplayGeometry(g, gameplayGeometry(mesh.geometry));
    mesh.geometry = g;
    mesh.material = material;
  }
  mergeOverlay(root, new Group().add(new Mesh(rail.build(), steel.material)));
}
