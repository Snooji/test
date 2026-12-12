import fs from 'fs';
import { MeshoptSimplifier } from 'meshoptimizer';
await MeshoptSimplifier.ready;
const [src, dst, target] = process.argv.slice(2);
const d = fs.readFileSync(src);
const jl = d.readUInt32LE(12), j = JSON.parse(d.slice(20, 20 + jl).toString()), bo = 20 + jl + 8;
const bin = d.slice(bo);
const CT = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const NC = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
function read(ai) {
  const a = j.accessors[ai], bv = j.bufferViews[a.bufferView], T = CT[a.componentType], n = NC[a.type];
  const off = (bv.byteOffset || 0) + (a.byteOffset || 0), stride = bv.byteStride || T.BYTES_PER_ELEMENT * n;
  const out = new T(a.count * n);
  for (let i = 0; i < a.count; i++) for (let k = 0; k < n; k++) out[i * n + k] = new T(bin.buffer.slice(bin.byteOffset + off + i * stride + k * T.BYTES_PER_ELEMENT, bin.byteOffset + off + i * stride + (k + 1) * T.BYTES_PER_ELEMENT))[0];
  return out;
}
const prim = j.meshes[0].primitives[0], at = prim.attributes;
const pos = read(at.POSITION), nor = read(at.NORMAL), uv = read(at.TEXCOORD_0), jt = read(at.JOINTS_0), wt = read(at.WEIGHTS_0), idx = read(prim.indices);
const wacc = j.accessors[at.WEIGHTS_0]; const wNorm = wacc.normalized; const wMax = wNorm ? (wacc.componentType === 5121 ? 255 : 65535) : 1;
const nv = pos.length / 3;
const attrs = new Float32Array(nv * 9);
for (let i = 0; i < nv; i++) { attrs.set([uv[i*2], uv[i*2+1], nor[i*3], nor[i*3+1], nor[i*3+2]], i*9); for (let k = 0; k < 4; k++) attrs[i*9+5+k] = wt[i*4+k] / wMax; }
const aw = [4, 4, 1, 1, 1, 2, 2, 2, 2];
const tIdx = Math.floor(Number(target) * 3);
let [out, err] = MeshoptSimplifier.simplifyWithAttributes(new Uint32Array(idx), pos, 3, attrs, 9, aw, null, tIdx, 0.05, ['LockBorder'].slice(0, 0));
console.log('tris', idx.length / 3, '->', out.length / 3, 'error', err);
// compact vertices
const map = new Int32Array(nv).fill(-1); let m = 0; const keep = [];
for (const i of out) if (map[i] < 0) { map[i] = m++; keep.push(i); }
const nIdx = Uint32Array.from(out, i => map[i]);
const g = (arr, n) => { const o = new arr.constructor(m * n); keep.forEach((s, k) => { for (let c = 0; c < n; c++) o[k*n+c] = arr[s*n+c]; }); return o; };
const P = g(pos, 3), N = g(nor, 3), U = g(uv, 2), J = g(jt, 4), W = g(wt, 4);
// rebuild buffer: new mesh views + every other referenced view
const chunks = []; let len = 0; const views = []; 
const addView = (buf, target) => { while (len % 4) { chunks.push(Buffer.from([0])); len++; } const b = Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength); views.push({ buffer: 0, byteOffset: len, byteLength: b.length, ...(target ? { target } : {}) }); chunks.push(b); len += b.length; return views.length - 1; };
const accessors = [];
const addAcc = (arr, type, ct, count, extra = {}) => { const bv = addView(arr, extra.target); delete extra.target; accessors.push({ bufferView: bv, componentType: ct, count, type, ...extra }); return accessors.length - 1; };
const mn = [Infinity,Infinity,Infinity], mx = [-Infinity,-Infinity,-Infinity];
for (let i = 0; i < m; i++) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], P[i*3+k]); mx[k] = Math.max(mx[k], P[i*3+k]); }
const newAt = { POSITION: addAcc(P, 'VEC3', 5126, m, { min: mn, max: mx, target: 34962 }), NORMAL: addAcc(N, 'VEC3', 5126, m, { target: 34962 }), TEXCOORD_0: addAcc(U, 'VEC2', 5126, m, { target: 34962 }),
  JOINTS_0: addAcc(J, 'VEC4', j.accessors[at.JOINTS_0].componentType, m, { target: 34962 }), WEIGHTS_0: addAcc(W, 'VEC4', wacc.componentType, m, { normalized: wNorm, target: 34962 }) };
const newIdx = addAcc(nIdx, 'SCALAR', 5125, nIdx.length, { target: 34963 });
// other accessors (animations, skins) and images: copy through
const copyAcc = (ai) => { const a = j.accessors[ai], bv = j.bufferViews[a.bufferView], T = CT[a.componentType], n = NC[a.type]; const raw = read(ai); const na = { ...a }; delete na.byteOffset; na.bufferView = addView(raw); accessors.push(na); return accessors.length - 1; };
for (const an of j.animations || []) { for (const s of an.samplers) { s.input = copyAcc(s.input); s.output = copyAcc(s.output); } }
for (const s of j.skins) if (s.inverseBindMatrices !== undefined) s.inverseBindMatrices = copyAcc(s.inverseBindMatrices);
for (const im of j.images || []) { const bv = j.bufferViews[im.bufferView]; im.bufferView = addView(bin.slice(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength)); }
prim.attributes = newAt; prim.indices = newIdx;
j.accessors = accessors; j.bufferViews = views; j.buffers = [{ byteLength: len }];
const js = Buffer.from(JSON.stringify(j)); const jp = Buffer.concat([js, Buffer.alloc((4 - js.length % 4) % 4, 0x20)]);
while (len % 4) { chunks.push(Buffer.from([0])); len++; }
const body = Buffer.concat(chunks);
const hdr = Buffer.alloc(12); hdr.write('glTF', 0); hdr.writeUInt32LE(2, 4); hdr.writeUInt32LE(12 + 8 + jp.length + 8 + body.length, 8);
const h1 = Buffer.alloc(8); h1.writeUInt32LE(jp.length, 0); h1.write('JSON', 4); const h2 = Buffer.alloc(8); h2.writeUInt32LE(body.length, 0); h2.write('BIN\0', 4);
fs.writeFileSync(dst, Buffer.concat([hdr, h1, jp, h2, body]));
console.log('wrote', dst, (fs.statSync(dst).size / 1e6).toFixed(1), 'MB');
