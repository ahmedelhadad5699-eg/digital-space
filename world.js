// world.js — endless chunked city, fully determined by a seed.
// Knows nothing about records beyond their count: every building carries a
// recordId (a number) and nothing else. Data lookup lives in records.js.
import * as THREE from './three.module.min.js';

export const CHUNK = 45;
const ROAD_HALF = 6;          // road half width around each chunk border
const INSET = ROAD_HALF + 2;  // sidewalk

function hashInt(a, b, c, d) {
  let h = 2166136261 >>> 0;
  const mix = (v) => {
    h = (h ^ ((v | 0) >>> 0)) >>> 0;
    h = Math.imul(h, 16777619) >>> 0;
    h = (h ^ (h >>> 13)) >>> 0;
  };
  mix(a); mix(b); mix(c); mix(d);
  h = Math.imul(h ^ (h >>> 16), 2246822507) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 3266489909) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const WALLS = [0xcfc0a8, 0xc2a98d, 0xb9a389, 0xaaa59b, 0x9fa9ae, 0x8f9aa0, 0xd6ccb9, 0xb08a72, 0xa9b3b0, 0xc7bfae];

function groundTexture() {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  const px = (units) => (units / CHUNK) * S;
  g.fillStyle = '#63686c';
  g.fillRect(0, 0, S, S);
  // asphalt grain
  for (let i = 0; i < 900; i++) {
    const a = 0.02 + Math.random() * 0.04;
    g.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,' + a + ')' : 'rgba(0,0,0,' + a + ')';
    g.fillRect(Math.random() * S, Math.random() * S, 2, 2);
  }
  const m = Math.round(px(INSET));
  g.fillStyle = '#bab4a9';
  g.fillRect(m, m, S - 2 * m, S - 2 * m);
  // pavement slabs
  g.strokeStyle = 'rgba(110,104,95,0.35)';
  g.lineWidth = 1;
  const step = px(2.6);
  for (let x = m; x <= S - m + 0.5; x += step) {
    g.beginPath(); g.moveTo(x, m); g.lineTo(x, S - m); g.stroke();
  }
  for (let y = m; y <= S - m + 0.5; y += step) {
    g.beginPath(); g.moveTo(m, y); g.lineTo(S - m, y); g.stroke();
  }
  // curb
  g.strokeStyle = '#8f8a81';
  g.lineWidth = Math.max(2, px(0.5));
  g.strokeRect(m, m, S - 2 * m, S - 2 * m);
  // lane dashes along the chunk borders (roads join across tiles)
  g.fillStyle = 'rgba(244,238,224,0.92)';
  const dash = Math.round(px(2.2)), gap = Math.round(px(2.8)), w = Math.max(2, Math.round(px(0.3)));
  for (let i = 0; i < S; i += dash + gap) {
    g.fillRect(0, i, w, dash);
    g.fillRect(S - w, i, w, dash);
    g.fillRect(i, 0, dash, w);
    g.fillRect(i, S - w, dash, w);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(8, 8);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function boxGeometryWithShade() {
  const g = new THREE.BoxGeometry(1, 1, 1);
  g.translate(0, 0.5, 0);
  const pos = g.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const v = 0.66 + 0.34 * Math.min(1, Math.max(0, pos.getY(i)));
    colors[i * 3] = v; colors[i * 3 + 1] = v; colors[i * 3 + 2] = v;
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

export class World {
  constructor(scene, opts = {}) {
    this.scene = scene;
    this.seed = (opts.seed | 0) || 1;
    this.recordCount = Math.max(1, opts.recordCount | 0);
    this.radius = opts.radius || 2;
    this.chunks = new Map();
    this.maxAniso = opts.maxAniso || 1;

    this.geoBox = boxGeometryWithShade();
    this.geoCone = new THREE.ConeGeometry(1, 1, 6);
    this.geoCone.translate(0, 0.5, 0);

    this.matWall = new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true });
    this.matRoof = new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true });
    this.matTree = new THREE.MeshLambertMaterial({ color: 0x4f7a4a });

    const tex = groundTexture();
    tex.anisotropy = Math.min(4, this.maxAniso);
    this.ground = new THREE.Mesh(
      new THREE.PlaneGeometry(CHUNK * 8, CHUNK * 8),
      new THREE.MeshLambertMaterial({ map: tex })
    );
    this.ground.rotation.x = -Math.PI / 2;
    this.ground.position.y = 0;
    this.scene.add(this.ground);

    this._m = new THREE.Matrix4();
    this._c = new THREE.Color();
    this._center = { cx: NaN, cz: NaN };
    this.buildingCount = 0;
  }

  key(cx, cz) { return cx + ',' + cz; }

  // deterministic chunk content
  buildChunk(cx, cz) {
    const rand = mulberry32(hashInt(this.seed, cx, cz, 7717));
    const ox = cx * CHUNK, oz = cz * CHUNK;
    const inner = CHUNK - 2 * INSET;      // 29 units
    const n = 3;
    const cell = inner / n;
    const buildings = [];
    const trees = [];

    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        const bx = ox + INSET + (i + 0.5) * cell;
        const bz = oz + INSET + (j + 0.5) * cell;
        const roll = rand();
        if (roll < 0.63) {
          const w = 4.2 + rand() * 3.6;
          const d = 4.2 + rand() * 3.6;
          const tall = rand();
          const h = tall > 0.9 ? 20 + rand() * 16 : 5 + rand() * 11;
          const x = bx + (rand() - 0.5) * Math.max(0, cell - w - 1.4);
          const z = bz + (rand() - 0.5) * Math.max(0, cell - d - 1.4);
          const recordId = hashInt(this.seed, cx * 977 + i, cz * 613 + j, 4441) % this.recordCount;
          const colorIdx = hashInt(this.seed, cx * 31 + i, cz * 17 + j, 91) % WALLS.length;
          buildings.push({ x, z, w, d, h, recordId, color: WALLS[colorIdx], seed: hashInt(cx, i, cz, j) });
        } else if (roll < 0.86) {
          const count = 1 + Math.floor(rand() * 4);
          for (let k = 0; k < count; k++) {
            trees.push({
              x: bx + (rand() - 0.5) * cell * 0.8,
              z: bz + (rand() - 0.5) * cell * 0.8,
              h: 2.4 + rand() * 2.6,
              r: 0.9 + rand() * 0.7,
              trunk: 1.0 + rand() * 0.8
            });
          }
        }
      }
    }

    const group = new THREE.Group();
    const meshes = [];
    const details = [];

    for (const b of buildings) {
      details.push({ x: b.x, y: 0, z: b.z, w: b.w + 0.6, h: 3.1, d: b.d + 0.6, color: 0x7d766c });
      // ribbon windows: thin dark bands wrapping the facade, one per floor-ish
      const bands = Math.min(9, Math.max(2, Math.floor(b.h / 3.3)));
      for (let k = 0; k < bands; k++) {
        const y = 3.7 + k * 3.15;
        if (y + 0.9 > b.h - 0.5) break;
        details.push({ x: b.x, y, z: b.z, w: b.w + 0.08, h: 0.85, d: b.d + 0.08, color: 0x41505a });
      }
      if (b.h < 20) details.push({ x: b.x, y: b.h, z: b.z, w: b.w + 0.7, h: 0.45, d: b.d + 0.7, color: 0x767068 });
      if ((b.seed & 3) !== 0) {
        const rw = 1.2 + (b.seed % 5) * 0.25;
        details.push({ x: b.x + b.w * 0.18, y: b.h, z: b.z - b.d * 0.16, w: rw, h: 1.1 + (b.seed % 3) * 0.5, d: rw, color: 0x8b857b });
      }
    }
    for (const t of trees) {
      details.push({ x: t.x, y: 0, z: t.z, w: 0.34, h: t.trunk + 0.6, d: 0.34, color: 0x5a4632 });
    }

    if (buildings.length) {
      const bm = new THREE.InstancedMesh(this.geoBox, this.matWall, buildings.length);
      for (let k = 0; k < buildings.length; k++) {
        const b = buildings[k];
        this._m.makeScale(b.w, b.h, b.d);
        this._m.setPosition(b.x, 0, b.z);
        bm.setMatrixAt(k, this._m);
        bm.setColorAt(k, this._c.setHex(b.color));
      }
      bm.instanceMatrix.needsUpdate = true;
      if (bm.instanceColor) bm.instanceColor.needsUpdate = true;
      group.add(bm);
      meshes.push(bm);
    }

    if (details.length) {
      const dm = new THREE.InstancedMesh(this.geoBox, this.matRoof, details.length);
      for (let k = 0; k < details.length; k++) {
        const d = details[k];
        this._m.makeScale(d.w, d.h, d.d);
        this._m.setPosition(d.x, d.y, d.z);
        dm.setMatrixAt(k, this._m);
        dm.setColorAt(k, this._c.setHex(d.color));
      }
      dm.instanceMatrix.needsUpdate = true;
      if (dm.instanceColor) dm.instanceColor.needsUpdate = true;
      group.add(dm);
      meshes.push(dm);
    }

    if (trees.length) {
      const tm = new THREE.InstancedMesh(this.geoCone, this.matTree, trees.length);
      for (let k = 0; k < trees.length; k++) {
        const t = trees[k];
        this._m.makeScale(t.r, t.h, t.r);
        this._m.setPosition(t.x, t.trunk, t.z);
        tm.setMatrixAt(k, this._m);
        tm.setColorAt(k, this._c.setHex(k % 3 === 0 ? 0x46703f : 0x517f4a));
      }
      tm.instanceMatrix.needsUpdate = true;
      if (tm.instanceColor) tm.instanceColor.needsUpdate = true;
      group.add(tm);
      meshes.push(tm);
    }

    this.scene.add(group);
    const chunk = { cx, cz, group, meshes, buildings };
    this.chunks.set(this.key(cx, cz), chunk);
    return chunk;
  }

  dropChunk(key) {
    const ch = this.chunks.get(key);
    if (!ch) return;
    for (const m of ch.meshes) { if (m.dispose) m.dispose(); }
    this.scene.remove(ch.group);
    this.chunks.delete(key);
  }

  update(px, pz) {
    const cx = Math.floor(px / CHUNK);
    const cz = Math.floor(pz / CHUNK);
    const R = this.radius;
    if (cx !== this._center.cx || cz !== this._center.cz) {
      this._center.cx = cx; this._center.cz = cz;
      const want = new Set();
      for (let i = -R; i <= R; i++) {
        for (let j = -R; j <= R; j++) {
          const k = this.key(cx + i, cz + j);
          want.add(k);
          if (!this.chunks.has(k)) this.buildChunk(cx + i, cz + j);
        }
      }
      for (const k of Array.from(this.chunks.keys())) {
        if (!want.has(k)) this.dropChunk(k);
      }
      let count = 0;
      for (const ch of this.chunks.values()) count += ch.buildings.length;
      this.buildingCount = count;
    }
    const gx = Math.round(px / CHUNK) * CHUNK;
    const gz = Math.round(pz / CHUNK) * CHUNK;
    this.ground.position.x = gx;
    this.ground.position.z = gz;
  }

  nearbyBuildings(x, z, reach = 1) {
    const cx = Math.floor(x / CHUNK), cz = Math.floor(z / CHUNK);
    const out = [];
    for (let i = -reach; i <= reach; i++) {
      for (let j = -reach; j <= reach; j++) {
        const ch = this.chunks.get(this.key(cx + i, cz + j));
        if (ch) out.push(ch.buildings);
      }
    }
    return out;
  }

  blocked(x, z, r) {
    const lists = this.nearbyBuildings(x, z, 1);
    for (const list of lists) {
      for (const b of list) {
        if (x > b.x - b.w / 2 - r && x < b.x + b.w / 2 + r &&
            z > b.z - b.d / 2 - r && z < b.z + b.d / 2 + r) return true;
      }
    }
    return false;
  }

  // distance from a point to the closest building wall
  nearest(x, z) {
    const lists = this.nearbyBuildings(x, z, 1);
    let best = null;
    for (const list of lists) {
      for (const b of list) {
        const dx = Math.max(b.x - b.w / 2 - x, 0, x - (b.x + b.w / 2));
        const dz = Math.max(b.z - b.d / 2 - z, 0, z - (b.z + b.d / 2));
        const dist = Math.hypot(dx, dz);
        if (!best || dist < best.dist) best = { dist, recordId: b.recordId, x: b.x, z: b.z, h: b.h };
      }
    }
    return best;
  }

  stats() {
    let b = 0;
    for (const ch of this.chunks.values()) b += ch.buildings.length;
    return { chunks: this.chunks.size, buildings: b, keys: Array.from(this.chunks.keys()) };
  }
}
