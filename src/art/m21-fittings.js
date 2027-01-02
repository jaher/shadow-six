/** Items in a single render batch can sit on different buildings. Record
 * their triangle ranges once at construction, not by spatial proximity:
 * aerials overlap surviving walls, and cables can span half the map.
 * All builders and geometries here are per scene. Never touch shared
 * materials or split the mesh into extra draws for the intact view. */
export class Fittings {
  constructor() {
    this.parts = new Map();
    this.lost = new Set();
  }
  attach(id, object, start, end) {
    if (start === end && start !== undefined) return;
    const record = { object, start, end };
    if (this.lost.has(id)) return remove(record);
    if (!this.parts.has(id)) this.parts.set(id, []);
    this.parts.get(id).push(record);
  }
  release(id) {
    this.lost.add(id);
    for (const part of this.parts.get(id) || []) remove(part);
    this.parts.delete(id);
  }
}

function remove({ object, start, end }) {
  if (start === undefined) {
    object.visible = false;
    return;
  }
  // Collapse these triangles in place. The surviving building's
  // intervals and material group offsets stay valid in either order.
  const { index, attributes } = object.geometry;
  if (index) {
    index.array.fill(index.getX(start), start, end);
    index.needsUpdate = true;
  } else {
    const p = attributes.position;
    for (let i = start + 1; i < end; i++) p.copyAt(i, p, start);
    p.needsUpdate = true;
  }
}
