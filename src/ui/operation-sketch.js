/**
 * Small printed map for the dispatch. Draw only authored geography. No world,
 * GPU, network, navmesh or discovery state is needed while the game loads.
 * @module ui/operation-sketch
 */
import { drawSketch } from './sketch.js';
import { gridInterval } from './survey.js';

export function operationSketch(canvas, def, marks) {
  const [w, h] = def.size;
  // Preserve scale in both directions, including the long Paris riverfront.
  const scale = 416 / Math.max(w, h);
  const width = Math.round(w * scale), height = Math.round(h * scale);
  canvas.width = width + 52;
  canvas.height = height + 52;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.translate(26, 26);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, width, height);
  ctx.clip();
  // Same orientation, symbols and square grid as the notebook. The built
  // navigation grid only becomes available after the mission has loaded.
  drawSketch(ctx, def, w * scale, h * scale);
  const step = gridInterval(def.size) * scale;
  ctx.beginPath();
  for (let x = 0; x < width; x += step) { ctx.moveTo(x, 0); ctx.lineTo(x, height); }
  for (let y = 0; y < height; y += step) { ctx.moveTo(0, y); ctx.lineTo(width, y); }
  ctx.lineWidth = 1.4;
  ctx.strokeStyle = '#4a463a66';
  ctx.stroke();
  ctx.restore();
  ctx.strokeStyle = '#343228';
  ctx.lineWidth = 2;
  ctx.strokeRect(0, 0, width, height);
  // Concentric grease-pencil rings mark the objective areas.
  for (const pt of marks) {
    if (!pt) continue;
    const x = pt.x * scale, y = pt.z * scale;
    ctx.strokeStyle = '#982b19';
    ctx.fillStyle = '#982b19';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.ellipse(x, y, 21, 17, -.46, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x, y, 5, 0, Math.PI * 2);
    ctx.fill();
  }
}
