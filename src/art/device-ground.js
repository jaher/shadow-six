/**
 * Absolute visual support for small equipment placed at (x,z).
 * A boot's stride can step up a plinth outside the object. Sample the
 * actual footprint, including raised walks, paving and track beds.
 * Called with the world as receiver, like Entity.syncTransform surfaces.
 */
export function deviceGroundY(x,z) {
  if (!this) return 0;
  const h=this.lyingY?.(x,z) ?? this.groundY?.(x,z) ?? 0;
  const top=this.drawGroundY?.(x,z,true);
  return (this.grid?.elevAt?.(x,z) ?? 0) + (top == null ? h : Math.max(h,top));
}
