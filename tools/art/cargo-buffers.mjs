/** Repack an existing, quantised freight GLB. Keep the original compressed
 * AO image, small texture references, material IDs and scene hierarchy.
 * All geometry uses the source asset's 15-bit position grid. */
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import { gzipSync } from 'node:zlib';
import assert from 'node:assert/strict';
import { readGlb } from '../glb-io.mjs';

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
const ext = 'EXT_meshopt_compression';
const width = { SCALAR:1, VEC2:2, VEC3:3, VEC4:4 };
const arrays = { 5120:Int8Array, 5121:Uint8Array, 5123:Uint16Array, 5126:Float32Array };
const aligned = n => (n+3) & ~3;

export function readCargo(file, keepDecals=false) {
  const bytes = readGlb(file), end = 20 + bytes.readUInt32LE(12);
  const json = JSON.parse(bytes.subarray(20, end)), bin = bytes.subarray(end+8);
  const node = json.nodes.find(n => n.mesh===0), views = [];
  assert.ok(!node.rotation && node.scale.every(a => a===node.scale[0]));
  function read(i) {
    const a = json.accessors[i], id = a.bufferView;
    const fmt = json.bufferViews[id].extensions[ext];
    if (!views[id]) {
      const out = new Uint8Array(fmt.byteStride*fmt.count);
      MeshoptDecoder.decodeGltfBuffer(out, fmt.count, fmt.byteStride,
        bin.subarray(fmt.byteOffset, fmt.byteOffset+fmt.byteLength), fmt.mode, fmt.filter);
      views[id] = out;
    }
    const ctor = arrays[a.componentType], stride = fmt.byteStride/ctor.BYTES_PER_ELEMENT;
    const data = new ctor(views[id].buffer,a.byteOffset ?? 0,a.count*stride);
    return Array.from({length:a.count}, (_,j) => Array.from(data.subarray(j*stride,j*stride+width[a.type])));
  }
  const parts = json.meshes[0].primitives.map(q => {
    const attrs = Object.fromEntries(Object.entries(q.attributes).map(([key,i]) => [key,read(i)]));
    return { attrs, index:read(q.indices).flat(), material:q.material };
  });
  // Cargo E has a second, independent decal mesh. Its streams share
  // compressed buffer views with the cargo. Save the original slices.
  const decals = !keepDecals ? [] : json.meshes.slice(1).flatMap(m => m.primitives).map(p => {
    assert.equal(json.materials[p.material].name, 'kit:decals');
    const attrs = Object.fromEntries(Object.entries(p.attributes).map(([k,i])=>[k,read(i)]));
    const vertices = attrs.POSITION.map((v,i)=>({p:v,n:attrs.NORMAL[i],uv:attrs.TEXCOORD_0[i],c:attrs.COLOR_0[i]}));
    return { material:p.material, vertices, index:read(p.indices).flat(), decal:p };
  });
  return { json, node, bin, parts, decals };
}

export function replaceParts(target, source, batches) {
  const { json, node } = target;
  assert.ok(json.meshes.length === 1 || target.decals.length, 'Unmapped secondary meshes');
  assert.ok(json.images.every(im => im.uri || im.bufferView===0));
  node.translation = source.node.translation;
  node.scale = source.node.scale;
  const ao = json.bufferViews[0];
  assert.equal(ao.byteOffset ?? 0,0);
  const chunks = [target.bin.subarray(0,aligned(ao.byteLength))];
  let offset = chunks[0].length, logical = 0;
  json.bufferViews = [ao];
  json.accessors = [];
  function store(data, size, stride, mode, filter) {
    const count = data.length / stride;
    const enc = MeshoptEncoder.encodeGltfBuffer(data, count, stride, mode);
    const cfg = { buffer:0, byteOffset:offset, byteLength:enc.length, byteStride:stride, count, mode };
    if (filter) cfg.filter = filter;
    const view = { buffer:1, byteOffset:logical, byteLength:size, extensions:{[ext]:cfg} };
    view.target = mode==='ATTRIBUTES' ? 34962 : 34963;
    if (mode==='ATTRIBUTES') view.byteStride = stride;
    logical += aligned(size);
    chunks.push(enc,Buffer.alloc(aligned(enc.length)-enc.length));
    offset += aligned(enc.length);
    return json.bufferViews.push(view)-1;
  }
  const prims = [];
  for (const batch of [...batches.filter(b => b.index.length), ...target.decals]) {
    const p = { material:batch.material, attributes:{} };
    function emit(key, values, componentType, type, normalized=false) {
      const index = key==='indices', C = arrays[componentType];
      const count = values.length, stride = index ? 2 : aligned(C.BYTES_PER_ELEMENT*width[type]);
      const out = new C(count*stride/C.BYTES_PER_ELEMENT);
      const lo = [Infinity,Infinity,Infinity], hi = [-Infinity,-Infinity,-Infinity];
      if (index) out.set(values);
      else for (let i=0; i<count; i++) {
        out.set(values[i],i*stride/C.BYTES_PER_ELEMENT);
        if (key==='POSITION') for (let a=0; a<3; a++) {
          const x = values[i][a];
          assert.ok(Number.isFinite(x) && x>=0 && x<65536);
          lo[a] = Math.min(lo[a],x);
          hi[a] = Math.max(hi[a],x);
        }
      }
      let packed = new Uint8Array(out.buffer), filter;
      if (type==='VEC2') {
        packed = MeshoptEncoder.encodeFilterExp(out,count,stride,18,'SharedComponent');
        filter = 'EXPONENTIAL';
      } else if (componentType===5120) {
        packed = MeshoptEncoder.encodeFilterOct(Float32Array.from(out,v=>v/127),count,stride,8);
        filter = 'OCTAHEDRAL';
      }
      const view = store(packed,out.byteLength,stride,index?'TRIANGLES':'ATTRIBUTES',filter);
      const a = { bufferView:view, byteOffset:0, componentType,count,type };
      if (normalized) a.normalized = true;
      if (key==='POSITION') { a.min=lo; a.max=hi; }
      const id = json.accessors.push(a)-1;
      if (index) p.indices = id;
      else p.attributes[key] = id;
    }
    const v = batch.vertices;
    assert.ok(v.length<65536);
    emit('POSITION', v.map(q=>q.p),5123,'VEC3');
    emit('NORMAL', v.map(q=>q.n),5120,'VEC3',true);
    emit('TEXCOORD_0', v.map(q=>q.uv),5126,'VEC2');
    if (!batch.decal) {
      emit('TEXCOORD_1', v.map(q=>q.ao),5126,'VEC2');
      emit('TANGENT', v.map(q=>q.t),5120,'VEC4',true);
    }
    emit('COLOR_0', v.map(q=>q.c),5121,'VEC4',true);
    emit('indices', batch.index,5123,'SCALAR');
    if (batch.decal) Object.assign(batch.decal,p);
    else prims.push(p);
  }
  json.meshes[0].primitives = prims;
  json.buffers[0].byteLength = offset;
  json.buffers[1].byteLength = logical;
  const text = Buffer.from(JSON.stringify(json));
  const header = Buffer.alloc(20), bin = Buffer.alloc(8);
  header.write('glTF');
  header.writeUInt32LE(2,4);
  header.writeUInt32LE(28+aligned(text.length)+offset,8);
  header.writeUInt32LE(aligned(text.length),12);
  header.write('JSON',16);
  bin.writeUInt32LE(offset);
  bin.write('BIN\0',4);
  return gzipSync(Buffer.concat([header,text,Buffer.alloc(aligned(text.length)-text.length,32),bin,...chunks]),{level:9});
}
