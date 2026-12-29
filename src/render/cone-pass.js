/**
 * A vision cone already has the right sight spans. The last few centimetres are
 * a rendering problem. Lifting a translucent sheet over a road hides parts of
 * boots, cuts teeth into banks and puts a one-sided gap along every crest.
 *
 * Keep the CPU sector for visibility, including its cuts for cover and decks.
 * Project it at surface height, check each fragment against the actual visible
 * surface, then combine the two sight bands once, ahead of the ordinary decals.
 * Only the composer has readable depth. Split screens and the rifle lens can
 * still draw the same geometry directly.
 */
import * as THREE from 'three';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { B } from '../world/grid.js';

const registered = new WeakMap();
export function registerSector(group, cone) { registered.set(group, cone); }

// Both paths use the same angular and radial distances. Signed distance in
// metres avoids the atan seam and its undefined derivative at the apex.
// Derivatives must be evaluated before any discard.
export const windowGLSL = `
  uniform vec2 uApex;
  uniform float uHead, uHalf, uNear, uFar;
  varying float vLowVis;

  vec2 bands(vec2 floorXZ) {
    vec2 p = floorXZ - uApex;
    vec2 dir = vec2(cos(uHead), sin(uHead));
    float r = length(p);
    float side = sin(uHalf) * dot(p, dir) - cos(uHalf) * abs(dot(p, vec2(-dir.y, dir.x)));
    float ds = clamp(fwidth(side), 0.004, 0.20);
    float dr = clamp(fwidth(r), 0.004, 0.24);
    float angle = uHalf >= 3.14159 ? 1.0 : smoothstep(-0.60 * ds, 0.90 * ds, side);
    float reach = smoothstep(0.0, 1.3 * dr, uFar - r);
    float inner = vLowVis * smoothstep(-dr, dr, uNear - r);
    return vec2(angle * reach, inner);
  }
`;

const maskVertex = `
  attribute float lowVis;
  varying float vLowVis;
  varying vec3 vSurface;
  uniform float uLift;
  void main() {
    vLowVis = lowVis;
    vec4 world = modelMatrix * vec4(position, 1.);
    world.y -= uLift;
    vSurface = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const maskFragment = windowGLSL + `
  uniform sampler2D tDepth, tFloor;
  uniform mat4 uWorldFromClip;
  uniform vec2 uPixel, uCell;
  uniform float uOpacity;
  varying vec3 vSurface;
  void main() {
    vec2 uv = gl_FragCoord.xy * uPixel;
    float z = texture2D(tDepth, uv).x;
    vec4 q = uWorldFromClip * vec4(uv * 2. - 1., z * 2. - 1., 1.);
    vec3 hit = q.xyz / q.w; // world axes relative to the eye
    vec3 gap = hit - (vSurface - cameraPosition);
    // Reject geometry in front and detached fragments over drops. The second
    // term also limits projection along a grazing ray at shoulder height.
    float error = max(abs(gap.y), 0.15 * length(gap));
    // Allow a full kerb height on level ground, only a few centimetres
    // on a tilted surface (e.g. boots). Derivative pairs spanning a step
    // see an artificial slope. Use their height jump to avoid dotted lines.
    vec3 n = cross(dFdx(hit), dFdy(hit));
    float up = abs(n.y) * inversesqrt(max(dot(n, n), 1.e-18));
    float stepEdge = smoothstep(0.008, 0.022, fwidth(hit.y));
    float level = max(smoothstep(0.968, 0.99995, up), stepEdge);
    float fade = 1. - smoothstep(0.043 + 0.140 * level, 0.096 + 0.144 * level, error);
    fade *= max(level, smoothstep(0.36, 0.60, up));
    // A sight ray can end *inside* its first solid cell. Soften those teeth
    // on the blocked side, leaving clear cell centres and the sea apron alone.
    vec2 cell = (hit.xz + cameraPosition.xz) * uCell;
    float floorMask = texture2D(tFloor, cell).r;
    if (all(equal(cell, clamp(cell, 0., 1.)))) fade *= smoothstep(0.50, 0.85, floorMask);
    vec2 b = bands(vSurface.xz);
    float total = b.x * fade * float(z < 1.);
    vec2 cover = vec2(total, total * b.y);
    gl_FragColor = vec4(cover, cover * uOpacity);
  }
`;

// RG hold union coverage (all, near). BA hold opacity with the spotter boost.
// A component-wise maximum keeps overlapping triangles and guards independent
// of sort order. A bright far band never paints over another guard's near band.
const resolveFragment = `
  uniform sampler2D tMask;
  uniform vec2 uPixel;
  uniform vec3 uDark, uLight;
  varying vec2 vUv;
  void main() {
    vec4 here = texture2D(tMask, vUv);
    if (here.r == 0.) discard;
    vec2 stepUV = uPixel * 0.94;
    vec4 sum = texture2D(tMask, vUv + stepUV) + texture2D(tMask, vUv - stepUV)
             + texture2D(tMask, vUv + vec2(stepUV.x, -stepUV.y))
             + texture2D(tMask, vUv + vec2(-stepUV.x, stepUV.y));
    // Filter only inside the visible footprint. Never bloom onto a wall,
    // a passing actor or the other side of a fence.
    vec4 m = here * 0.40 + sum * 0.15;
    float nearFraction = m.g / max(m.r, 0.001);
    float a = m.a + m.b * (1. - nearFraction);
    gl_FragColor = vec4(mix(uLight, uDark, nearFraction), min(a, here.b));
  }
`;

function newMaskMesh(cone, shared) {
  const material = new THREE.ShaderMaterial({
    uniforms: {
      ...shared, uApex: { value: new THREE.Vector2() }, uHead: { value: 0 }, uHalf: { value: 0 },
      uNear: { value: 0 }, uFar: { value: 0 }, uOpacity: { value: 0 },
    },
    vertexShader: maskVertex, fragmentShader: maskFragment,
    depthTest: false, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation,
    blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, toneMapped: false,
  });
  const mesh = new THREE.Mesh(cone.geo, material);
  mesh.frustumCulled = false;
  return mesh;
}


// The chain-link panel writes colour but deliberately leaves depth at
// the ground behind the diamonds. At the eye, take its strand coverage
// out of the finished cone mask, once per visible panel. Keep the gaps
// transparent and leave the tactical overview alone.
function screenWire(shared, geometry) {
  const m = new THREE.ShaderMaterial({
    uniforms: { tWire: { value: null }, tDepth: shared.tDepth, uPixel: shared.uPixel, uEye: { value: 0 } },
    vertexShader: `
      varying vec2 vWire;
      varying vec3 vPosition;
      void main() {
        vec4 p = modelViewMatrix * vec4(position, 1.);
        vWire = uv;
        vPosition = p.xyz;
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: `
      uniform sampler2D tWire, tDepth;
      uniform vec2 uPixel;
      uniform float uEye;
      varying vec2 vWire;
      varying vec3 vPosition;
      void main() {
        float strand = texture2D(tWire, vWire).a;
        if (gl_FragCoord.z >= texture2D(tDepth, gl_FragCoord.xy * uPixel).r) discard;
        float alpha = uEye * (1. - smoothstep(1.5, 3., length(vPosition))) * strand;
        gl_FragColor = vec4(0., 0., 0., alpha);
      }`,
    depthTest: false, depthWrite: false, side: THREE.DoubleSide,
    transparent: true, forceSinglePass: true, toneMapped: false,
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
    blendSrc: THREE.ZeroFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  });
  const wire = new THREE.Mesh(geometry, m);
  wire.matrixAutoUpdate = false;
  return wire;
}

export class GroundDecalPass extends RenderPass {
  constructor(scene, camera) {
    super(scene, camera);
    this.clear = false;
    this.shown = [];
    this.field = new THREE.Scene();
    this.background = new THREE.Color();
  }

  // A byte per static cell, refreshed with the same revision as the CPU
  // sector. Moving objects already occlude in depth and in the sight spans.
  _floor(grid) {
    const block = grid?.block;
    if (this.floor && this.block === block && this.version === grid?.version) return;
    const w = block ? grid.cols : 1, h = block ? grid.rows : 1;
    if (this.floor?.image.width !== w || this.floor.image.height !== h) {
      this.floor?.dispose();
      const t = this.floor = new THREE.DataTexture(new Uint8Array(w * h), w, h, THREE.RedFormat);
      t.magFilter = t.minFilter = THREE.LinearFilter;
      t.name = 'Vision cone wall edges';
      this.shared.tFloor.value = t;
    }
    const pixels = this.floor.image.data;
    for (let i = 0; i < pixels.length; i++) pixels[i] = block?.[i] === B.HIGH ? 0 : 255;
    this.floor.needsUpdate = true;
    this.shared.uCell.value.set(block ? 1 / (grid.cell * w) : 0, block ? 1 / (grid.cell * h) : 0);
    this.block = block;
    this.version = grid?.version;
  }

  _prepare(buffer) {
    if (!this.mask) {
      const target = this.mask = new THREE.WebGLRenderTarget(buffer.width, buffer.height, {
        depthBuffer: false, stencilBuffer: false, generateMipmaps: false,
      });
      target.texture.name = 'Vision cone coverage';
      this.shared = {
        tDepth: { value: null }, uPixel: { value: new THREE.Vector2() },
        tFloor: { value: null }, uCell: { value: new THREE.Vector2() },
        uWorldFromClip: { value: new THREE.Matrix4() }, uLift: { value: 0 },
      };
      this.resolve = new FullScreenQuad(new THREE.ShaderMaterial({
        uniforms: {
          uPixel: this.shared.uPixel, tMask: { value: target.texture },
          uDark: { value: new THREE.Color() }, uLight: { value: new THREE.Color() },
        },
        vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
        fragmentShader: resolveFragment,
        depthWrite: false, depthTest: false, transparent: true, toneMapped: false,
      }));
    }
    this.mask.setSize(buffer.width, buffer.height);
    this.shared.tDepth.value = buffer.depthTexture;
    this.shared.uPixel.value.set(1 / buffer.width, 1 / buffer.height);
    this.shared.uWorldFromClip.value.copy(this.camera.matrixWorld).setPosition(0, 0, 0)
      .multiply(this.camera.projectionMatrixInverse);
    const first = this.shown[0], colors = this.resolve.material.uniforms;
    this._floor(first.enemy?.world?.grid || first.world?.grid);
    this.shared.uLift.value = first.lift;
    colors.uDark.value.copy(first.nearMesh.material.color);
    colors.uLight.value.copy(first.farMesh.material.color);

    const n = this.shown.length, slots = this.field.children;
    for (let i = 0; i < n; i++) {
      const c = this.shown[i], u = c._u;
      if (i === slots.length) this.field.add(newMaskMesh(c, this.shared));
      const m = slots[i], dst = m.material.uniforms;
      m.visible = true;
      m.geometry = c.geo;
      m.position.copy(c.group.position);
      dst.uApex.value.copy(u.apex.value);
      dst.uHead.value = u.head.value;
      dst.uHalf.value = u.half.value;
      dst.uNear.value = u.near.value;
      dst.uFar.value = u.far.value;
      dst.uOpacity.value = c.nearMesh.material.opacity;
    }
  }

  _occludeWire() {
    if (!this.camera.isPerspectiveCamera) return;
    const first = this.shown[0], game = (first.enemy?.world || first.world)?.game;
    const eye = game?.cameraController?.shoulder?.inside;
    if (!eye) return;
    const wire = game.mapHandle?.wire;
    if (!wire?.group.visible) return;
    // Panels are emitted in map coordinates. Cheap bounds first, so
    // distant or absent runs cost no draw, texture fetch or material.
    const w = this.camera.matrixWorld.elements, x = w[12], z = w[14];
    let close = false;
    for (const { a, b } of wire.parts.panels) {
      if (x < Math.min(a[0], b[0])-3 || x > Math.max(a[0], b[0])+3 ||
          z < Math.min(a[1], b[1])-3 || z > Math.max(a[1], b[1])+3) continue;
      close = true;
      break;
    }
    if (!close) return;
    const panel = wire.group.children.find(m => m.name === 'wire:chainlink' && m.visible);
    if (!panel?.material.map) return;
    const mesh = this.strands ??= screenWire(this.shared, panel.geometry);
    mesh.geometry = panel.geometry;
    mesh.matrix.copy(panel.matrixWorld);
    mesh.matrixWorldNeedsUpdate = true;
    mesh.material.uniforms.tWire.value = panel.material.map;
    mesh.material.uniforms.uEye.value = eye;
    this.field.add(mesh);
  }

  render(renderer, writeBuffer, buffer, dt, maskActive) {
    const list = this.shown;
    list.length = 0;
    if (!this.renderToScreen && buffer.depthTexture && !maskActive) {
      for (const o of this.scene.children) {
        if (!o.visible || !o.layers.test(this.camera.layers)) continue;
        const c = registered.get(o);
        if (!c || !c.geo.drawRange.count) continue;
        // Optional mixed alert palettes need the two individual colours.
        if (list.length && (!c.nearMesh.material.color.equals(list[0].nearMesh.material.color)
            || !c.farMesh.material.color.equals(list[0].farMesh.material.color))) { list.length = 0; break; }
        list.push(c);
      }
    }
    if (!list.length) {
      // Let the GPU reclaim large textures between uses, keeping the
      // compiled shaders warm for the next tap on a guard.
      if (this.mask && ++this.idle === 240) {
        this.mask.dispose();
        this.floor.dispose();
        this.block = null;
      }
      return super.render(renderer, writeBuffer, buffer, dt, maskActive);
    }
    this.idle = 0;
    this._prepare(buffer);
    const auto = renderer.autoClear, alpha = renderer.getClearAlpha();
    renderer.getClearColor(this.background);
    try {
      renderer.autoClear = false;
      renderer.setRenderTarget(this.mask);
      renderer.setClearColor(0, 0);
      renderer.clear(true, false, false);
      this._occludeWire();
      renderer.render(this.field, this.camera);
      renderer.setRenderTarget(buffer);
      this.resolve.render(renderer);
      for (const c of list) c.group.visible = false;
      super.render(renderer, writeBuffer, buffer, dt, maskActive);
    } finally {
      for (const c of list) c.group.visible = true;
      if (this.strands?.parent) {
        this.field.remove(this.strands);
        this.strands.geometry = null;
        this.strands.material.uniforms.tWire.value = null;
      }
      for (const mesh of this.field.children) {
        mesh.visible = false;
        mesh.geometry = null; // borrowed for this frame, owned by VisionCone
      }
      list.length = 0;
      renderer.setClearColor(this.background, alpha);
      renderer.autoClear = auto;
      this.shared.tDepth.value = null;
    }
  }

  dispose() {
    this.floor?.dispose();
    this.mask?.dispose();
    this.resolve?.material.dispose();
    this.resolve?.dispose();
    this.strands?.material.dispose();
    this.strands = null;
    for (const mesh of this.field.children) mesh.material.dispose();
    this.field.clear();
    this.block = this.floor = this.mask = this.resolve = this.shared = null;
  }
}
