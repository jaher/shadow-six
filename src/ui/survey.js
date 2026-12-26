/** North-up survey in CSS pixels. Keep backing-store and device scales out of the maths. */
export function pageSize([W, D], [ow, oh], pageLimit) {
  // Open a landscape sheet for broad missions. Limit its reach into the play area.
  const width = Math.max(ow, Math.min(244, ow * W / D, pageLimit));
  // The binding takes 8 ref pixels. Reserve three label units across and five and a half down.
  const height = W <= D ? oh : Math.min(oh, Math.ceil((width - 8) * (19 * D / W + 5.5) / 22));
  return [width, height];
}

export function gridInterval([W, D]) {
  // Roughly eight intervals on the longer side. Keep the same grid at every zoom and HUD size.
  return [5, 10, 15, 20, 25, 30, 40, 50, 75, 100].find(m => 9 * m >= Math.max(W, D)) || Math.ceil(Math.max(W, D) / 8);
}

export function gridRef(size, x, z) {
  const step = gridInterval(size);
  const cell = (p, extent) => Math.max(0, Math.min(Math.floor(p / step), Math.ceil(extent / step) - 1));
  return String.fromCharCode(65 + cell(x, size[0])) + (1 + cell(z, size[1]));
}

/**
 * Fit the whole mission at 1×. On zoom use spare paper on the short axis before cropping it.
 * The binding, scale, compass and grid labels stay outside the clickable rectangle.
 */
export function survey(size, zoom, target, { width, height }) {
  const [W, D] = size;
  const unit = Math.min(width / 15, Math.max(7.75, width / 22), height / 12);
  const span = Math.max(1, width - 3 * unit), depth = Math.max(1, height - 5.5 * unit);
  const scale = Math.min(span / W, depth / D) * zoom;
  const w = zoom === 1 ? W : Math.min(W, span / scale);
  const d = zoom === 1 ? D : Math.min(D, depth / scale);
  const x0 = Math.max(0, Math.min(W - w, (target?.x ?? W / 2) - w / 2));
  const z0 = Math.max(0, Math.min(D - d, (target?.z ?? D / 2) - d / 2));
  const left = (width - w * scale) / 2, top = (height - d * scale) / 2;
  return { width, height, unit, scale, left, top, x0, z0, w, d };
}

export function plot(v, x, z) {
  return [v.left + (x - v.x0) * v.scale, v.top + (z - v.z0) * v.scale];
}

export function readPlot(v, px, py) {
  const dx = (px - v.left) / v.scale, dz = (py - v.top) / v.scale;
  if (dx < -1e-8 || dx > v.w + 1e-8 || dz < -1e-8 || dz > v.d + 1e-8) return null;
  return { x: v.x0 + Math.max(0, Math.min(v.w, dx)), z: v.z0 + Math.max(0, Math.min(v.d, dz)) };
}

const INK = '#273c43';
const RED = '#8e3025';

function label(ctx, text, x, y, size, align = 'center', color = INK) {
  ctx.font = `bold ${size}px monospace`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = align;
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}

function north(ctx, x, y, u) {
  label(ctx, 'N', x, y - 0.62 * u, u);
  ctx.beginPath();
  ctx.moveTo(x, y - 0.15 * u);
  ctx.lineTo(x + 0.54 * u, y + u);
  ctx.lineTo(x, y + 0.73 * u);
  ctx.lineTo(x - 0.54 * u, y + u);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = RED;
  ctx.beginPath();
  ctx.moveTo(x, y - 0.15 * u);
  ctx.lineTo(x, y + 0.73 * u);
  ctx.lineTo(x - 0.54 * u, y + u);
  ctx.fill();
}

function scaleBar(ctx, v, step) {
  const { width, unit: u } = v;
  // A physical scale bar in metres. Reduce the interval as the player magnifies the page.
  const metres = [step, 50, 30, 25, 20, 15, 10, 5, 2, 1].find(m => m * v.scale <= width * 0.19) || 1;
  const start = 3.5 * u, len = metres * v.scale, yBar = v.height - 1.04 * u;
  ctx.fillStyle = ctx.strokeStyle = INK;
  ctx.lineWidth = 0.1 * u;
  ctx.strokeRect(start, yBar, len, 0.45 * u);
  for (let i = 0; i < 4; i += 2) ctx.fillRect(start + len * i / 4, yBar, len / 4, 0.45 * u);
  label(ctx, `${metres}m`, start + len + 0.45 * u, yBar + 0.3 * u, u, 'left');
}

/** A cached graticule, keyed from the NW mission corner even as the window pans. */
export function drawSurvey(ctx, v, size) {
  const { width, height, unit: u, scale, left, top, x0, z0, w, d } = v;
  const step = gridInterval(size);
  const right = width - left, bottom = height - top;
  ctx.save();
  ctx.fillStyle = 'rgba(240,228,195,0.78)';
  ctx.beginPath();
  ctx.rect(0, 0, width, height);
  ctx.rect(left, top, right - left, bottom - top);
  ctx.fill('evenodd');
  north(ctx, left - 0.75 * u, top - 1.28 * u, 0.89 * u);
  scaleBar(ctx, v, step);
  ctx.beginPath();
  const axis = (origin, span, start, across) => {
    for (let i = Math.floor(origin / step); i * step < origin + span; ++i) {
      const a = start + (i * step - origin) * scale;
      const low = Math.max(start, a), high = Math.min(start + span * scale, a + step * scale);
      if (a > start) {
        if (across) { ctx.moveTo(a, top); ctx.lineTo(a, bottom); }
        else { ctx.moveTo(left, a); ctx.lineTo(right, a); }
      }
      if (high - low < 0.57 * u) continue;
      const mid = (low + high) / 2;
      if (across) {
        const col = String.fromCharCode(65 + i);
        label(ctx, col, mid, top - 0.74 * u, u);
        label(ctx, col, mid, bottom + 0.87 * u, u);
      } else {
        label(ctx, String(1 + i), left - 0.77 * u, mid, u);
        // A pencil overlaps the right edge of the rendered page on narrow displays.
        if (left > 2.7 * u) label(ctx, String(1 + i), right + 0.72 * u, mid, u);
      }
    }
  };
  axis(x0, w, left, true);
  axis(z0, d, top, false);
  ctx.lineWidth = 0.22 * u;
  ctx.strokeStyle = 'rgba(250,238,214,0.36)';
  ctx.stroke();
  ctx.lineWidth = 0.094 * u;
  ctx.strokeStyle = 'rgba(24,67,83,0.67)';
  ctx.stroke();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 0.12 * u;
  ctx.strokeRect(left, top, right - left, bottom - top);
  ctx.restore();
}

export function drawReference(ctx, v, size, p, cursor) {
  if (!p) return;
  const u = v.unit, ref = gridRef(size, p.x, p.z);
  const value = v.width < 19 * u ? ref : `${ref}  ${Math.floor(p.x)}/${Math.floor(p.z)}`;
  label(ctx, value, v.width - 2.1 * u, v.height - 0.75 * u, 1.12 * u, 'right', cursor ? INK : RED);
}
