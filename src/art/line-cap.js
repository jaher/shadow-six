// The officer's hat, from the hanging strap to the brow. Coordinates
// are mm about the centre of the sweatband. +z faces the peak.
import * as THREE from 'three';
import { lineUV, uniformMaterial } from './line-wool.js';

function cutCap() {
  const idx = [],
    pos = [],
    uv = [];
  const { cos, sin, PI, abs, max } = Math;

  // The closing point and its neighbour have identical slope and UV.
  function panel(n, m, point, s = 1) {
    let i = pos.length / 3;
    for (let j = 0; j <= m; j++)
      for (let k = 0; k <= n; k++, i++) {
        const [x, y, z, u, v, piece] = point(k / n, j / m, j);
        pos.push(x * 0.001, y * 0.001, z * 0.001);
        const [tx, ty] = lineUV(u, v, piece);
        uv.push(tx / 1024, 1 - ty / 1024);
        if (!j || !k) continue;
        const a = i - n - 2;
        if (s > 0) idx.push(a, a + 1, i, i, i - 1, a);
        else idx.push(a, i, a + 1, i, a, i - 1);
      }
  }
  // Raised front, low seat at the rear, pinched in above the temples.
  function shell(rings, fabric) {
    panel(52, rings.length - 1, (u, v, j) => {
      const a = 2 * PI * u,
        [r, y, h] = rings[j],
        l = cos(a),
        f = sin(a);
      const cut = 1 + 0.008 * sin(a * 4 + 0.25) + 0.004 * cos(a * 7);
      const pinch = h * sin(a * 3 + 0.42);
      const x = f * r * 0.94 * cut,
        z = l * r * 1.085 * cut;
      const high = 18 * l + 8 * l * l + 2.5 * pinch;
      return [x, y + h * high, z + 0.5 * pinch, u, v, fabric];
    });
  }
  shell(
    [
      [84, 13, 0],
      [86, 2, 0],
      [88, 0, 0],
      [90, 1, 0],
      [92, 4, 0],
      [92, 7, 0],
      [92, 39, 0.1],
      [94, 42, 0.13],
      [93, 44, 0.13],
    ],
    'band'
  );
  shell(
    [
      [93, 42, 0.13],
      [96, 46, 0.18],
      [97, 49, 0.26],
      [102, 57, 0.54],
      [111, 66, 0.89],
      [116, 72, 0.99],
      [118, 76, 1],
      [118, 79, 1],
      [117, 81, 1],
    ],
    null
  );
  // Radial crown, curved top seam and piping, with the grain cut across.
  const rings = [
    [117, 80],
    [115, 83],
    [109, 83],
    [102, 81],
    [93, 82],
    [79, 83],
    [62, 83],
    [44, 83],
    [26, 83],
    [9, 84],
    [0.001, 84],
  ];
  panel(52, rings.length - 1, (u, v, j) => {
    const a = u * 2 * PI,
      [r, h] = rings[j];
    const f = r / 117,
      x = sin(a) * f,
      z = cos(a) * f;
    const y = h + z * 18 + z * z * 8 + 2.4 * f * sin(a * 3 + 0.42) - 2 * max(0, 1 - abs(x * 5));
    return [
      x * 110 * (1 + 0.008 * sin(a * 4 + 0.25) + 0.004 * cos(a * 7)),
      y,
      z * 127 * (1 + 0.008 * sin(a * 4 + 0.25) + 0.004 * cos(a * 7)),
      0.5 + 0.45 * x,
      0.5 + 0.47 * z,
    ];
  });
  // Stitched top seam and the two narrow welts.
  for (const [r, h, l, f] of [
    [118, 79, 1, null],
    [94, 43, 0.13, null],
    [92, 3, 0, 'peak'],
  ])
    shell(
      [
        [r - 0.9, h - 2, l],
        [r + 1.5, h - 1, l],
        [r + 2, h + 0.7, l],
        [r - 0.6, h + 2, l],
      ],
      f
    );
  // The brim projects past the forehead and bends down at the temples.
  const visor = [
    [0, 0],
    [0.24, 0.1],
    [0.7, 0],
    [0.96, 0],
    [1, -1],
    [1, -3],
    [0.96, -4],
    [0.58, -4],
    [0, -4],
  ];
  panel(
    38,
    visor.length - 1,
    (u, v, j) => {
      const a = (u - 0.5) * 2.71,
        f = cos(a),
        x = sin(a),
        [k, d] = visor[j];
      const depth = (f - 0.19) * k;
      return [
        x * (85 + 12 * depth),
        7 + d - x * x * 10 - 31 * depth * depth,
        98 * f + depth * 74,
        u,
        0.04 + 0.91 * k,
        'peak',
      ];
    },
    -1
  );
  // Stacked chin strap, burnished side studs, concentric cockade.
  for (const dy of [0, 7]) {
    panel(38, 4, (u, v) => {
      const a = (u - 0.5) * PI,
        t = sin(a),
        r = 96 + 1.2 * sin(PI * v);
      return [r * t * 0.94, 8 + dy + 8 * v + 4 * t * t, r * cos(a) * 1.08, u, v, 'peak'];
    });
  }
  function badge(a, y, r, profiles) {
    panel(24, profiles.length - 1, (u, v, j) => {
      const [k, d, part] = profiles[j],
        x = r * k * cos(2 * PI * u);
      return [
        sin(a) * (0.94 * d) + cos(a) * x,
        y + r * k * sin(2 * PI * u),
        cos(a) * 1.08 * d - sin(a) * x,
        0.5 + 0.46 * k * cos(2 * PI * u),
        0.5 + 0.46 * k * sin(2 * PI * u),
        part,
      ];
    });
  }
  for (const sign of [-1, 1])
    badge(1.52 * sign, 21, 7, [
      [1, 94, 'pin'],
      [0.9, 98, 'pin'],
      [0.01, 100, 'pin'],
    ]);
  badge(0, 31, 10, [
    [1, 92, 'pin'],
    [1, 96, 'pin'],
    [0.8, 98, 'pin'],
    [0.02, 98, 'pin'],
  ]);
  badge(0, 31, 6, [
    [1, 98, 'peak'],
    [0.98, 99, 'peak'],
    [0.02, 99, 'peak'],
  ]);
  badge(0, 31, 3, [
    [1, 99, 'pin'],
    [0.02, 100, 'pin'],
  ]);

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export function serviceCap() {
  const cap = new THREE.Mesh(cutCap(), uniformMaterial('cap'));
  cap.name = 'officer_cap';
  cap.castShadow = cap.receiveShadow = true;
  cap.userData.ownGeo = true;
  return cap;
}
