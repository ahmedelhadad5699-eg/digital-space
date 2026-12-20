import * as THREE from './three.module.min.js';
import { World, CHUNK } from './world.js';
import { initRecords, getRecordById, recordCount } from './records.js';

const params = new URLSearchParams(location.search);
const seedParam = parseInt(params.get('seed') || '', 10);
const SEED = Number.isFinite(seedParam) && seedParam > 0 ? seedParam : 1299;

const canvas = document.getElementById('scene');
const hudFps = document.getElementById('fps');
const hudSeed = document.getElementById('seedval');
const panel = document.getElementById('panel');
const elType = document.getElementById('p-type');
const elTitle = document.getElementById('p-title');
const elDesc = document.getElementById('p-desc');
const elArea = document.getElementById('p-area');
const elStatus = document.getElementById('p-status');
const elId = document.getElementById('p-id');
const loading = document.getElementById('loading');
const hint = document.getElementById('hint');
const stick = document.getElementById('stick');
const knob = document.getElementById('knob');

const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: true, powerPreference: 'high-performance' });
let pixelRatio = Math.min(window.devicePixelRatio || 1, 1.5);
renderer.setPixelRatio(pixelRatio);
renderer.setSize(window.innerWidth, window.innerHeight, false);
renderer.setClearAlpha(0);

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xc3cfd8, 26, 92);

const camera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.1, 240);
camera.rotation.order = 'YXZ';

scene.add(new THREE.HemisphereLight(0xdceaf7, 0x6d6558, 1.15));
const sun = new THREE.DirectionalLight(0xfff1d9, 1.45);
sun.position.set(55, 120, 35);
scene.add(sun);
const fill = new THREE.DirectionalLight(0xa7bccd, 0.35);
fill.position.set(-60, 45, -70);
scene.add(fill);

const player = { x: 7.5, z: 26, yaw: 0.12, pitch: -0.02 };
let world = null;
let shownId = null;
let bob = 0;
let elapsed = 0;

// ---------- input: joystick (move) + drag (look) ----------
const move = { x: 0, y: 0, mag: 0 };
const keys = new Set();

function stickStart(e) {
  e.preventDefault();
  e.stopPropagation();
  stick.dataset.active = '1';
  try { stick.setPointerCapture(e.pointerId); } catch (err) {}
  stickMove(e);
}
function stickMove(e) {
  if (stick.dataset.active !== '1') return;
  e.preventDefault();
  e.stopPropagation();
  const r = stick.getBoundingClientRect();
  const cx = r.left + r.width / 2;
  const cy = r.top + r.height / 2;
  const R = r.width * 0.40;
  let dx = e.clientX - cx;
  let dy = e.clientY - cy;
  const len = Math.hypot(dx, dy);
  if (len > R) { dx = dx * (R / len); dy = dy * (R / len); }
  knob.style.transform = 'translate(' + dx.toFixed(1) + 'px,' + dy.toFixed(1) + 'px)';
  const nx = dx / R, ny = dy / R;
  const mag = Math.min(1, Math.hypot(nx, ny));
  if (mag < 0.14) { move.x = 0; move.y = 0; move.mag = 0; return; }
  move.x = nx; move.y = ny; move.mag = mag;
}
function stickEnd(e) {
  if (e) { e.stopPropagation(); }
  stick.dataset.active = '';
  knob.style.transform = 'translate(0px,0px)';
  move.x = 0; move.y = 0; move.mag = 0;
}
stick.addEventListener('pointerdown', stickStart);
stick.addEventListener('pointermove', stickMove);
stick.addEventListener('pointerup', stickEnd);
stick.addEventListener('pointercancel', stickEnd);
stick.addEventListener('lostpointercapture', stickEnd);

let lookId = null, lastX = 0, lastY = 0;
canvas.addEventListener('pointerdown', (e) => {
  if (lookId !== null) return;
  lookId = e.pointerId;
  lastX = e.clientX; lastY = e.clientY;
  try { canvas.setPointerCapture(e.pointerId); } catch (err) {}
  hideHint();
});
canvas.addEventListener('pointermove', (e) => {
  if (e.pointerId !== lookId) return;
  const dx = e.clientX - lastX;
  const dy = e.clientY - lastY;
  lastX = e.clientX; lastY = e.clientY;
  player.yaw -= dx * 0.0034;
  player.pitch -= dy * 0.0028;
  player.pitch = Math.max(-1.35, Math.min(1.35, player.pitch));
});
function lookEnd(e) {
  if (e.pointerId !== lookId) return;
  lookId = null;
}
canvas.addEventListener('pointerup', lookEnd);
canvas.addEventListener('pointercancel', lookEnd);

window.addEventListener('keydown', (e) => {
  keys.add(e.key.toLowerCase());
  if (e.key.startsWith('Arrow') || e.key === ' ') e.preventDefault();
});
window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));

let hintTimer = setTimeout(hideHint, 9000);
function hideHint() {
  if (hint) hint.classList.add('gone');
  clearTimeout(hintTimer);
}

// ---------- record panel ----------
async function openRecord(id) {
  if (id === shownId) return;
  shownId = id;
  const rec = await getRecordById(id);
  if (shownId !== id) return;
  if (!rec) { panel.classList.remove('open'); return; }
  elType.textContent = rec.type || '';
  elTitle.textContent = rec.title || 'بدون عنوان';
  elDesc.textContent = rec.description || '';
  elArea.textContent = rec.area ? 'الحي: ' + rec.area : '';
  elStatus.textContent = rec.status ? 'الحالة: ' + rec.status : '';
  elId.textContent = '#' + rec.id;
  panel.classList.add('open');
}
function closeRecord() {
  shownId = null;
  panel.classList.remove('open');
}

// ---------- loop ----------
let last = performance.now();
let fpsAcc = 0, fpsFrames = 0, fpsShown = 0;

function update(dt) {
  elapsed += dt;
  let fwd = -move.y;
  let side = move.x;
  if (keys.has('w') || keys.has('arrowup')) fwd += 1;
  if (keys.has('s') || keys.has('arrowdown')) fwd -= 1;
  if (keys.has('a') || keys.has('arrowleft')) side -= 1;
  if (keys.has('d') || keys.has('arrowright')) side += 1;
  const mag = Math.hypot(fwd, side);
  let speed = 0;
  if (mag > 0.001) {
    const nf = fwd / Math.max(1, mag);
    const ns = side / Math.max(1, mag);
    const running = move.mag > 0.86 || keys.has('shift');
    speed = running ? 7.2 : 4.3;
    const sinY = Math.sin(player.yaw), cosY = Math.cos(player.yaw);
    const vx = (-sinY * nf + cosY * ns) * speed;
    const vz = (-cosY * nf - sinY * ns) * speed;
    const nx = player.x + vx * dt;
    const nz = player.z + vz * dt;
    if (world && !world.blocked(nx, player.z, 0.42)) player.x = nx;
    if (world && !world.blocked(player.x, nz, 0.42)) player.z = nz;
    bob += dt * speed * 1.6;
  }

  camera.position.x = player.x;
  camera.position.z = player.z;
  camera.position.y = 1.66 + Math.sin(bob) * 0.028 * Math.min(1, speed / 4.3);
  camera.rotation.y = player.yaw;
  camera.rotation.x = player.pitch;

  if (world) {
    world.update(player.x, player.z);
    const near = world.nearest(player.x, player.z);
    if (near && near.dist < 8.0) {
      if (near.recordId !== shownId) openRecord(near.recordId);
    } else if (shownId !== null && (!near || near.dist > 11.0)) {
      closeRecord();
    }
  }
}

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
  last = now;
  update(dt);
  renderer.render(scene, camera);

  fpsAcc += dt; fpsFrames++;
  if (fpsAcc >= 0.5) {
    fpsShown = Math.round(fpsFrames / fpsAcc);
    if (hudFps) hudFps.textContent = fpsShown + ' إطار/ث';
    // keep it smooth on weak phones: shed resolution before frames
    if (fpsShown > 0 && fpsShown < 26 && pixelRatio > 1.01) {
      pixelRatio = Math.max(1, pixelRatio - 0.25);
      renderer.setPixelRatio(pixelRatio);
      renderer.setSize(window.innerWidth, window.innerHeight, false);
    }
    fpsAcc = 0; fpsFrames = 0;
  }
}

function onResize() {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.setPixelRatio(pixelRatio);
}
window.addEventListener('resize', onResize);
window.addEventListener('orientationchange', () => setTimeout(onResize, 250));

async function boot() {
  const count = await initRecords();
  world = new World(scene, { seed: SEED, recordCount: count, radius: 2, maxAniso: renderer.capabilities.getMaxAnisotropy() });
  if (hudSeed) hudSeed.textContent = String(SEED);
  world.update(player.x, player.z);
  if (world.blocked(player.x, player.z, 0.5)) { player.z -= 9; world.update(player.x, player.z); }
  loading.classList.add('gone');

  window.__space = {
    seed: SEED,
    player,
    world,
    teleport(x, z) { player.x = x; player.z = z; world.update(x, z); },
    step(dt, n) { for (let i = 0; i < (n || 1); i++) update(dt || 0.016); renderer.render(scene, camera); return this.getStats(); },
    getStats() {
      const s = world.stats();
      const near = world.nearest(player.x, player.z);
      return {
        fps: fpsShown,
        pos: [Math.round(player.x * 10) / 10, Math.round(player.z * 10) / 10],
        yaw: player.yaw,
        chunks: s.chunks,
        buildings: s.buildings,
        keys: s.keys.sort(),
        calls: renderer.info.render.calls,
        triangles: renderer.info.render.triangles,
        recordCount: count,
        nearest: near ? { recordId: near.recordId, dist: Math.round(near.dist * 10) / 10 } : null,
        panelOpen: panel.classList.contains('open'),
        panelTitle: elTitle.textContent
      };
    }
  };

  requestAnimationFrame(frame);
}

document.getElementById('newseed').addEventListener('click', () => {
  const s = 1 + Math.floor(Math.random() * 999999);
  location.href = location.pathname + '?seed=' + s;
});

boot().catch((err) => {
  loading.textContent = 'تعذّر تحميل العالم: ' + (err && err.message ? err.message : err);
  console.error(err);
});
