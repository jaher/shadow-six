// Solid oak planks in the bridge frame. u is distance along the deck,
// w runs across it. The frame has the same handedness as world (x,z).
export function deckBoards(g, at, u0, u1, half, top, thickness) {
  const count = Math.max(1, Math.round((u1 - u0) / 0.3));
  const pitch = (u1 - u0) / count;
  for (let i = 0; i < count; i++) {
    const left = u0 + i * pitch,
      right = u0 + (i + 1) * pitch;
    const width = half - 0.004 * g.R();
    const edge = 0.003 + 0.004 * g.R(),
      shade = 0.78 + 0.28 * g.R();
    const l = i ? left + 0.003 : left,
      r = i + 1 < count ? right - 0.003 : right;
    // Recessed oak tongue in the joint. No sky between adjoining boards.
    if (i) tongue(g, at, left, half - 0.008, top, thickness);
    const outline = [
      [l, -thickness],
      [r, -thickness],
      [r, -edge],
      [r - edge, 0],
      [l + edge, 0],
      [l, -edge],
    ];
    const ring = (w) => outline.map(([u, y]) => at(u, w, top + y));
    const a = ring(-width),
      b = ring(width);
    // A two metre scan contains eight vertical boards. Stay in one
    // strip, with its grain following the length of this plank.
    const start = 0.018 + 0.25 * Math.floor(8 * g.R()),
      phase = 2 * g.R();
    // Side faces need vertical travel in the scan as well. Sharing
    // the same U at the top and bottom gives a singular tangent basis.
    const uv = (j, w, t) => [
      start + (t === 1 || t === 5 ? thickness + outline[j][1] : (0.214 * (outline[j][0] - left)) / pitch),
      w + phase,
    ];
    for (let j = 0; j < 6; j++) {
      const k = (j + 1) % 6;
      const tone = shade * [0.73, 0.44, 0.88, 1, 0.95, 0.54][j];
      g.quadUV(
        'planks',
        a[j],
        a[k],
        b[k],
        b[j],
        [uv(j, -width, j), uv(k, -width, j), uv(k, width, j), uv(j, width, j)],
        tone
      );
    }
    const face = (j) => [start + (0.214 * (outline[j][0] - left)) / pitch, outline[j][1] + phase];
    for (let j = 2; j < 6; j++) {
      g.tri('planks', a[0], a[j], a[j - 1], 0.87 * shade, [face(0), face(j), face(j - 1)]);
      g.tri('planks', b[0], b[j - 1], b[j], 0.87 * shade, [face(0), face(j - 1), face(j)]);
    }
  }
}
function tongue(g, at, u, w, y, h) {
  const layer = (dy) => [at(u - 0.003, -w, dy), at(u - 0.003, w, dy), at(u + 0.003, w, dy), at(u + 0.003, -w, dy)];
  g.hexa('timber', [...layer(y - h + 0.007), ...layer(y - 0.011)], 0.42, { bottom: true });
}
