import { makeTerrain, sceneOf } from './terrain.js';
import { makeView, INK_CSS, WHITE_CSS, RED_CSS } from './view.js';
import { buildPath, createRun, DS } from './sim.js';
import { makeAudio } from './audio.js';
import { makePose, updatePose, drawRider, RIDER_SCALE } from './rider.js';

const TIME_SCALE = 1;
const BUILD = 'b26';
let lastHand = null;
const SIM_DT = 1 / 120;
const CAMS = [
  { name: 'side', pitch: 22, yaw: 32 },
  { name: 'low', pitch: 14, yaw: 50 },
  { name: 'front', pitch: 40, yaw: 0 },
];
let camIndex = Math.max(0, CAMS.findIndex((c) => c.name === new URLSearchParams(location.search).get('view')));

const canvas = document.getElementById('c');
const wrap = document.getElementById('wrap');
const ctx = canvas.getContext('2d');
const audio = makeAudio();

let W, H, PR, view, terrain;
let seed = Number(new URLSearchParams(location.search).get('seed')) || 7;
let strokeCv, strokeCtx, trackCv, trackCtx;
let tracks = [], curTrack = null; // one layer per run; old ones fade as the snowfall fills them in

// state: idle | drawing | ready | riding | done
let state = 'idle';
let stroke = [];      // {x, y, w, t} in device px
let strokeDirty = false;
let strokeAlpha = 0.6;
let run = null, readyT = 0, doneT = 0, acc = 0;
let lastTrack = null;
let bristles = [];
let particles = [];
let pose = makePose();
let puffSprite = null, shadeSprite = null, softSprite = null;
let flakes = [];
let hintAlpha = 1, usedOnce = false;
let brushLevel = 0;
let result = null;

function resize() {
  const vh = window.innerHeight, vw = window.innerWidth;
  const cw = Math.min(vw, Math.round(vh * 0.6));
  PR = Math.min(window.devicePixelRatio || 1, 2);
  W = Math.round(cw * PR); H = Math.round(vh * PR);
  canvas.width = W; canvas.height = H;
  canvas.style.width = cw + 'px'; canvas.style.height = vh + 'px';
  wrap.style.width = cw + 'px';
  strokeCv = document.createElement('canvas'); strokeCv.width = W; strokeCv.height = H;
  strokeCtx = strokeCv.getContext('2d');
  flakes = [];
  for (let i = 0; i < 150; i++) {
    const depth = Math.random();
    flakes.push({
      x: Math.random() * W, y: Math.random() * H,
      r: PR * (0.7 + 1.7 * depth * depth), vy: PR * (22 + 55 * depth), ph: Math.random() * 6.28, sw: 0.5 + Math.random(),
    });
  }
  build();
}

function build() {
  terrain = makeTerrain(seed);
  view = makeView(terrain, W, H, PR, CAMS[camIndex]);
  document.getElementById('view').textContent = 'view: ' + CAMS[camIndex].name;
  tracks = []; newTrackLayer();
  reset();
}

function newTrackLayer() {
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  curTrack = { cv, ctx: cv.getContext('2d'), age: 0, used: false };
  tracks.push(curTrack);
  if (tracks.length > 4) tracks.shift();
  trackCv = cv; trackCtx = curTrack.ctx;
}

function reset() {
  state = 'idle'; stroke = []; run = null; result = null; particles = []; lastTrack = null;
  strokeCtx.clearRect(0, 0, W, H);
  if (curTrack.used) newTrackLayer(); // the last run's track stays on the snow
  for (const t of terrain.trees) t.shake = 0;
  pose = makePose();
}

// ---------- drawing the stroke

function pointerPos(e) {
  const r = canvas.getBoundingClientRect();
  return [(e.clientX - r.left) * PR, (e.clientY - r.top) * PR];
}

canvas.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  audio.init();
  reset();
  const [x, y] = pointerPos(e);
  if (!view.worldAt(x, y)) return;
  canvas.setPointerCapture(e.pointerId);
  state = 'drawing'; strokeAlpha = 0.6;
  stroke = [{ x, y, w: PR * 3, t: performance.now() }];
  strokeDirty = true;
});

function addPoint(x, y, t) {
  const last = stroke[stroke.length - 1];
  const d = Math.hypot(x - last.x, y - last.y);
  if (d < PR * 1.5) return;
  const speed = d / PR / Math.max(1, t - last.t); // CSS px per ms
  const target = PR * (8.5 - 6 * Math.min(1, speed / 1.3));
  stroke.push({ x, y, w: last.w * 0.72 + target * 0.28, t });
  brushLevel = Math.min(0.16, 0.03 + speed * 0.12);
  strokeDirty = true;
}

canvas.addEventListener('pointermove', (e) => {
  if (state !== 'drawing') return;
  e.preventDefault();
  const list = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
  for (const ev of list.length ? list : [e]) {
    const [x, y] = pointerPos(ev);
    addPoint(x, y, ev.timeStamp || performance.now());
  }
});

function endStroke() {
  if (state !== 'drawing') return;
  brushLevel = 0;
  const pts = [];
  let wl = 0, prev = null;
  for (const p of stroke) {
    const w = view.worldAt(p.x, p.y);
    p.wl = wl;
    if (!w) continue; // over the sky: the line carries on where it meets snow again
    if (prev) wl += Math.hypot(w.x - prev.x, w.y - prev.y);
    p.wl = wl; prev = w;
    pts.push(w);
  }
  const path = buildPath(pts);
  renderStroke(true);
  if (path.length < 10) { state = 'idle'; strokeCtx.clearRect(0, 0, W, H); return; }
  run = createRun(terrain, path, view.inFrame);
  curTrack.used = true;
  state = 'ready'; readyT = 0; acc = 0; usedOnce = true;
  lastTrack = null;
  bristles = Array.from({ length: 6 }, () => Math.random() < 0.6);
}
canvas.addEventListener('pointerup', endStroke);
canvas.addEventListener('pointercancel', endStroke);

function renderStroke(final) {
  strokeCtx.clearRect(0, 0, W, H);
  if (stroke.length < 2) return;
  let total = 0;
  for (let i = 1; i < stroke.length; i++) total += Math.hypot(stroke[i].x - stroke[i - 1].x, stroke[i].y - stroke[i - 1].y);
  strokeCtx.fillStyle = INK_CSS;
  strokeCtx.beginPath();
  let dist = 0;
  const step = PR;
  for (let i = 1; i < stroke.length; i++) {
    const a = stroke[i - 1], b = stroke[i];
    const d = Math.hypot(b.x - a.x, b.y - a.y);
    const nSeg = Math.max(1, Math.ceil(d / step));
    for (let k = 0; k < nSeg; k++) {
      const u = k / nSeg;
      const dd = dist + d * u;
      let w = a.w + (b.w - a.w) * u;
      w *= Math.min(1, 0.25 + dd / (16 * PR));
      if (final) w *= Math.min(1, 0.12 + (total - dd) / (26 * PR));
      const x = a.x + (b.x - a.x) * u, y = a.y + (b.y - a.y) * u;
      strokeCtx.moveTo(x + w / 2, y);
      strokeCtx.arc(x, y, w / 2, 0, 6.2832);
    }
    dist += d;
  }
  strokeCtx.fill();
  strokeDirty = false;
}

document.getElementById('view').addEventListener('click', () => {
  audio.init();
  camIndex = (camIndex + 1) % CAMS.length;
  build();
});

document.getElementById('new').addEventListener('click', () => {
  audio.init();
  const was = sceneOf(seed);
  seed = 1 + Math.floor(Math.random() * 99999);
  while (sceneOf(seed) === was) seed++; // always a different kind of place
  build();
});

// ---------- the ride

function makeSprite(rgb, soft) {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  if (soft) { gr.addColorStop(0, `rgba(${rgb},0.9)`); gr.addColorStop(0.45, `rgba(${rgb},0.4)`); gr.addColorStop(1, `rgba(${rgb},0)`); }
  else { gr.addColorStop(0, `rgba(${rgb},1)`); gr.addColorStop(0.55, `rgba(${rgb},0.92)`); gr.addColorStop(0.82, `rgba(${rgb},0.3)`); gr.addColorStop(1, `rgba(${rgb},0)`); }
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  return c;
}

// unit screen direction of a direction on the ground, and screen px per metre along it
function screenDir(x, y, dx, dy) {
  const a = view.project(x, y, terrain.height(x, y));
  const b = view.project(x + dx * 0.5, y + dy * 0.5, terrain.height(x + dx * 0.5, y + dy * 0.5));
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  return [(b[0] - a[0]) / l, (b[1] - a[1]) / l, l / 0.5];
}
const rnd = (a, b) => a + (b - a) * Math.random();

// spray has two layers: soft cloud that hangs, and thrown chunks that fly and fall
function cloud(x, y, vx, vy, r, alpha, life, vap = false) {
  if (particles.length > 1500) return;
  particles.push({ k: 0, x, y, vx, vy, r, a: alpha, life: 0, max: life, vap, ph: Math.random() * 6.28 });
}
function chunk(x, y, vx, vy, r, life) {
  if (particles.length > 2000) return;
  particles.push({ k: 1, x, y, vx, vy, r, life: 0, max: life, g: Math.random() < 0.3 });
}
function burst(x, y, st, dirx = 0, diry = -0.5) {
  const S = view.S;
  for (let i = 0; i < 12 + 34 * st; i++) {
    const a = Math.random() * 6.2832, sp = S * rnd(0.4, 1.4 + 2.4 * st);
    cloud(x, y, (Math.cos(a) + dirx) * sp, (Math.sin(a) * 0.6 + diry) * sp, S * rnd(0.25, 0.4 + 0.5 * st), 0.5, rnd(0.8, 1.9));
  }
  for (let i = 0; i < 14 + 50 * st; i++) {
    const a = Math.random() * 6.2832, sp = S * rnd(1.2, 2.5 + 4 * st);
    chunk(x, y, (Math.cos(a) + dirx) * sp, (Math.sin(a) * 0.5 + diry - 0.6) * sp, PR * rnd(0.8, 2.6), rnd(0.5, 1.1));
  }
}

function splat(x, y, size) {
  const c = trackCtx;
  c.fillStyle = INK_CSS;
  for (let i = 0; i < 9; i++) {
    const a = Math.random() * 6.2832, d = Math.random() * size * 0.9;
    c.globalAlpha = 0.3 + Math.random() * 0.35;
    c.beginPath(); c.arc(x + Math.cos(a) * d, y + Math.sin(a) * d * 0.6, size * (0.15 + Math.random() * 0.35), 0, 6.2832); c.fill();
  }
  for (let i = 0; i < 12; i++) {
    const a = Math.random() * 6.2832, d = size * (1.2 + Math.random() * 2);
    c.globalAlpha = 0.5;
    c.beginPath(); c.arc(x + Math.cos(a) * d, y + Math.sin(a) * d * 0.6, size * (0.04 + Math.random() * 0.09), 0, 6.2832); c.fill();
  }
  c.globalAlpha = 1;
}

// The track is a brush mark: hair-thin on the straights, swelling through each turn, with
// a white rim and a band of crumbs on the outside, and a grey fan with run-out streaks
// where a turn becomes a slash.
function paintTrack(s) {
  if (s.mode !== 'ground' && s.mode !== 'stop') { lastTrack = null; return; }
  const p = view.project(s.x, s.y, s.z);
  if (!view.visible(p)) { lastTrack = null; return; } // behind a rise: the line breaks
  if (!lastTrack) { lastTrack = p; return; }
  const q = lastTrack;
  const d = Math.hypot(p[0] - q[0], p[1] - q[1]);
  if (d < 0.8 * PR) return;
  const c = trackCtx, S = view.S;
  const sg = s.kap >= 0 ? -1 : 1;
  const o = screenDir(s.x, s.y, -s.hy * sg, s.hx * sg); // outside of the turn, on screen
  const press = Math.min(1.25, s.gl);
  const ex = Math.min(1.8, Math.max(s.excess, 0.7 * (throwPower(s) - 0.35)));
  const steps = d / PR;
  const along = () => { const t = Math.random(); return [q[0] + (p[0] - q[0]) * t, q[1] + (p[1] - q[1]) * t]; };
  const w = PR * (2.4 + 4.2 * Math.pow(Math.min(1.2, press), 1.3) + 16 * s.dig); // a landing ploughs a wide trench that narrows as the rider floats back up

  if (ex > 0) {
    const fan = o[2] * (0.7 + 2.1 * ex);
    c.fillStyle = INK_CSS;
    for (let i = Math.ceil(steps * 1.5); i > 0; i--) { // soft grey patch of settled snow
      const a = along(), r = Math.pow(Math.random(), 0.65) * fan;
      c.globalAlpha = (0.07 + 0.08 * Math.random()) * (1 - 0.6 * r / fan);
      c.beginPath(); c.arc(a[0] + o[0] * r, a[1] + o[1] * r, PR * rnd(1.5, 5), 0, 6.2832); c.fill();
    }
    for (let i = Math.ceil(steps * 0.5); i > 0; i--) {  // pebbly crumbs in it
      const a = along(), r = Math.random() * fan;
      c.globalAlpha = rnd(0.18, 0.4);
      c.beginPath(); c.arc(a[0] + o[0] * r, a[1] + o[1] * r, PR * rnd(0.3, 1.1), 0, 6.2832); c.fill();
    }
    if (Math.random() < 0.09 * steps * Math.min(1, ex * 1.5)) { // a clump rolls on down the slope
      const g = terrain.gradient(s.x, s.y), gl = Math.hypot(g[0], g[1]) || 1;
      const dh = screenDir(s.x, s.y, -g[0] / gl, -g[1] / gl);
      const r0 = fan * rnd(0.5, 1.05), len = dh[2] * rnd(0.4, 2.4) * (0.5 + 0.5 * ex);
      const x0 = p[0] + o[0] * r0, y0 = p[1] + o[1] * r0;
      const x1 = x0 + dh[0] * len + o[0] * len * rnd(-0.05, 0.12), y1 = y0 + dh[1] * len + o[1] * len * rnd(-0.05, 0.12);
      c.strokeStyle = INK_CSS; c.lineCap = 'round';
      c.globalAlpha = rnd(0.2, 0.36); c.lineWidth = PR * rnd(0.45, 1);
      c.beginPath(); c.moveTo(x0, y0);
      c.quadraticCurveTo(x0 + dh[0] * len * 0.5 + o[0] * len * 0.1, y0 + dh[1] * len * 0.5 + o[1] * len * 0.1, x1, y1); c.stroke();
      c.globalAlpha = 0.45;
      c.beginPath(); c.arc(x1, y1, PR * rnd(0.7, 1.5), 0, 6.2832); c.fill();
    }
  }
  if (press > 0.22) { // crumbs thrown to the outside of a carve
    const band = PR * (3 + 13 * press), n = steps * 0.5 * press;
    for (let i = Math.floor(n) + (Math.random() < n % 1 ? 1 : 0); i > 0; i--) {
      const a = along(), r = w * 0.5 + PR * 2 + Math.random() * band;
      const white = Math.random() < 0.35;
      c.fillStyle = white ? WHITE_CSS : INK_CSS;
      c.globalAlpha = white ? 0.85 : rnd(0.2, 0.42);
      c.beginPath(); c.arc(a[0] + o[0] * r, a[1] + o[1] * r, PR * rnd(0.35, 1.1), 0, 6.2832); c.fill();
    }
  }
  // the trench: the shadowed inside wall, drawn as the brush stroke
  c.lineCap = 'round';
  const ix = -o[0] * w * 0.25, iy = -o[1] * w * 0.25;
  c.strokeStyle = INK_CSS; c.globalAlpha = 0.55 + 0.38 * Math.min(1, press * 2); c.lineWidth = w;
  c.beginPath(); c.moveTo(q[0] + ix, q[1] + iy); c.lineTo(p[0] + ix, p[1] + iy); c.stroke();
  if (press > 0.18) { // bright rim of piled snow on the outside
    const off = w * 0.3 + PR * (0.9 + 1.2 * press);
    c.strokeStyle = WHITE_CSS; c.globalAlpha = 0.9 * Math.min(1, (press - 0.18) * 3); c.lineWidth = PR * (0.9 + 1.7 * press);
    c.beginPath(); c.moveTo(q[0] + o[0] * off, q[1] + o[1] * off); c.lineTo(p[0] + o[0] * off, p[1] + o[1] * off); c.stroke();
  }
  c.globalAlpha = 1;
  lastTrack = p;
}

// how hard the snow is being thrown: every turn throws a plume, a slash throws a wave
function throwPower(s) {
  const ld = s.gl;
  return 0.45 * ld + 0.9 * ld * ld + 2.2 * s.dig * Math.min(1, s.v / 4) + 1.5 * Math.min(1.6, s.excess) * Math.min(1, s.v / 3.5) + (s.mode === 'stop' ? 0.9 : 0);
}

function emitSpray(s, dt) {
  if (s.mode !== 'ground' && s.mode !== 'stop') return;
  const p = view.project(s.x, s.y, s.z);
  if (!view.visible(p)) return;
  const S = view.S;
  const sg = s.kap >= 0 ? -1 : 1;
  const out = screenDir(s.x, s.y, -s.hy * sg, s.hx * sg);
  const back = screenDir(s.x, s.y, -s.hx, -s.hy);
  const sp = Math.min(1.3, s.v / 7);
  const pw = Math.min(3, throwPower(s));
  const half = 0.75 * RIDER_SCALE * back[2];   // half the board, on screen
  const k = Math.min(1, pw / 0.6);
  // the sheet leaves the outside edge of the board, mostly sideways with some of the rider's speed
  const dx = out[0] * k - back[0] * 0.25 * k + back[0] * (1 - k) * 0.5;
  const dy = out[1] * k - back[1] * 0.25 * k + back[1] * (1 - k) * 0.5;
  const size = 0.3 + 0.52 * Math.min(2.4, pw);

  // the body of the wave: thick white puffs thrown out and up, hanging, then sinking
  let n = (sp * 14 + 190 * pw) * dt;
  for (n = Math.floor(n) + (Math.random() < n % 1 ? 1 : 0); n > 0; n--) {
    const t = rnd(-1, 0.75), e = Math.random();
    const v = S * (1.2 + 5.2 * e) * (0.35 + 0.42 * pw);
    cloud(p[0] + back[0] * half * t + out[0] * S * 0.2, p[1] + back[1] * half * t + out[1] * S * 0.2,
      dx * v + rnd(-0.3, 0.3) * v, dy * v * 0.8 - S * (1.0 + 5.0 * e) * (0.3 + 0.42 * pw),
      S * rnd(0.3, 0.58) * size * (1.15 - 0.5 * e), 0.2 + 0.5 * Math.min(1, pw), rnd(0.9, 1.7) + 0.25 * pw);
  }
  // vapour: the finest snow keeps billowing outward at the edge of the wave and drifts off
  let q = 70 * pw * dt;
  for (q = Math.floor(q) + (Math.random() < q % 1 ? 1 : 0); q > 0; q--) {
    const t = rnd(-1, 0.75), e = rnd(0.5, 1);
    const v = S * (1.2 + 5.2 * e) * (0.35 + 0.42 * pw);
    cloud(p[0] + back[0] * half * t, p[1] + back[1] * half * t,
      dx * v + rnd(-0.35, 0.35) * v, dy * v * 0.8 - S * (1.0 + 5.0 * e) * (0.3 + 0.42 * pw),
      S * rnd(0.45, 0.8) * size, 0.2 + 0.1 * Math.min(1, pw), rnd(2.0, 3.4), true);
  }
  // chunks fly beyond it and make the ragged leading edge
  let m = (sp * 8 + 260 * pw) * dt;
  for (m = Math.floor(m) + (Math.random() < m % 1 ? 1 : 0); m > 0; m--) {
    const t = rnd(-1, 0.75);
    const v = S * rnd(2.5, 8) * (0.4 + 0.42 * pw);
    chunk(p[0] + back[0] * half * t, p[1] + back[1] * half * t,
      dx * v + rnd(-0.35, 0.35) * v, dy * v * 0.8 - S * rnd(2, 8.5) * (0.3 + 0.4 * pw),
      PR * rnd(0.5, 1.5) * (1 + 0.35 * Math.min(2, pw)), rnd(0.7, 1.5));
  }
}

function handleEvents(ev, s) {
  for (const e of ev) {
    const p = view.project(s.x, s.y, s.z);
    if (e.type === 'land') {
      const big = Math.min(1, e.imp / 7);
      if (e.air > 0.18) {
        // the rider punches into the snow and ploughs out; only a really heavy hit leaves a hole
        audio.whoomph(0.3 + 0.7 * big);
        if (big > 0.8) splat(p[0], p[1], PR * (5 + 8 * big));
        burst(p[0], p[1], 0.15 + 0.6 * big);
      } else burst(p[0], p[1], 0.05);
    } else if (e.type === 'hopland') {
      audio.whoomph(0.4);
      burst(p[0], p[1], 0.3);
    } else if (e.type === 'tree') {
      audio.whoomph(0.55);
      const t = view.treeScreen[e.index];
      terrain.trees[e.index].shake = 1;
      burst(t.x, t.y - t.h * 0.45, 0.5, 0, 0.6);
      splat(p[0], p[1], PR * 4);
    } else if (e.type === 'end') {
      const st = s.stats;
      const ground = st.clean + st.slash || 1;
      let score = 100 - 12 * st.hops - 12 * st.trees - (e.reason === 'bogged' ? 30 : 0);
      score = Math.max(0, Math.round(score));
      let word;
      if (e.reason === 'bogged') word = 'bogged';
      else if (st.dist < 7) word = 'brief';
      else if (score >= 92) word = st.slashes >= 3 ? 'surf' : 'silk';
      else if (score >= 76) word = 'flow';
      else if (score >= 62) word = 'loose';
      else if (score >= 40) word = 'scrappy';
      else word = 'wallow';
      result = {
        word,
        line: `${score}% flow  ·  ${Math.round(st.dist)} m  ·  ${Math.round(st.top * 3.6)} km/h`,
        detail: [
          st.slashes ? `${st.slashes} slash${st.slashes > 1 ? 'es' : ''}` : '',
          st.hops ? `${st.hops} jump turn${st.hops > 1 ? 's' : ''}` : '',
          st.drops ? `${st.drops} air${st.drops > 1 ? 's' : ''}` : '',
          st.trees ? `${st.trees} tree${st.trees > 1 ? 's' : ''}` : '',
        ].filter(Boolean).join('  ·  '),
      };
      state = 'done'; doneT = 0;
      if (e.reason === 'bogged') { audio.whoomph(0.3); burst(p[0], p[1], 0.1); }
    }
  }
}

// ---------- frame

function text(str, x, y, size, alpha, align = 'center', color = INK_CSS, style = 'italic') {
  ctx.globalAlpha = alpha; ctx.fillStyle = color; ctx.textAlign = align;
  ctx.font = `${style} ${Math.round(size * PR)}px Georgia, 'Iowan Old Style', 'Times New Roman', serif`;
  ctx.fillText(str, x, y);
  ctx.globalAlpha = 1;
}

let lastT = performance.now();
let paused = false;
function frame(now) {
  const dt = paused ? 0 : Math.min(0.05, (now - lastT) / 1000);
  lastT = now;

  if (state === 'ready') { readyT += dt; if (readyT > 0.25) state = 'riding'; }
  if (state === 'riding') {
    strokeAlpha += (0.3 - strokeAlpha) * Math.min(1, dt * 3);
    // the drawn line dissolves behind the rider, leaving only the track they actually made
    const prog = run.s.i * DS;
    strokeCtx.save();
    strokeCtx.globalCompositeOperation = 'destination-out';
    strokeCtx.globalAlpha = Math.min(1, dt * 7);
    strokeCtx.lineCap = 'round'; strokeCtx.lineJoin = 'round'; strokeCtx.lineWidth = PR * 16;
    strokeCtx.beginPath();
    let np = 0;
    for (const p of stroke) { if (p.wl > prog) break; if (np++) strokeCtx.lineTo(p.x, p.y); else strokeCtx.moveTo(p.x, p.y); }
    if (np === 1) strokeCtx.lineTo(stroke[0].x + 0.1, stroke[0].y);
    if (np) strokeCtx.stroke();
    strokeCtx.restore();
    acc += dt * TIME_SCALE;
    const ev = [];
    while (acc >= SIM_DT && run.s.mode !== 'done') {
      acc -= SIM_DT;
      run.step(SIM_DT, ev);
      paintTrack(run.s);
      emitSpray(run.s, SIM_DT);
      if (ev.length) { handleEvents(ev, run.s); ev.length = 0; }
    }
    const s = run.s;
    if (s.mode === 'ground' || s.mode === 'stop') {
      const ld = Math.min(1.2, s.gl), ex = Math.min(1.5, s.excess);
      audio.setRide(Math.min(0.55, (s.v / 16) * (0.07 + 0.2 * ld + 0.3 * ex)), 420 + 480 * ld + 600 * ex);
    } else audio.setRide(0.008, 300);
  } else audio.setRide(0, 400);
  if (state === 'done') { doneT += dt; strokeAlpha += (0 - strokeAlpha) * Math.min(1, dt * 4); }

  if (state === 'drawing') { if (strokeDirty) renderStroke(false); brushLevel *= 0.86; audio.setBrush(brushLevel); }
  else audio.setBrush(0);

  // paint
  ctx.globalAlpha = 1;
  ctx.drawImage(view.bg, 0, 0);
  for (let i = tracks.length - 1; i >= 0; i--) {
    const L = tracks[i];
    if (L !== curTrack || state === 'done' || state === 'idle') L.age += dt;
    if (L !== curTrack && L.age > 190) { tracks.splice(i, 1); continue; }
  }
  for (const L of tracks) {
    if (!L.used) continue;
    ctx.globalAlpha = Math.exp(-L.age / 55);
    ctx.drawImage(L.cv, 0, 0);
  }
  ctx.globalAlpha = 1; ctx.drawImage(view.treeCv, 0, 0);
  if (run && state !== 'idle' && state !== 'drawing') {
    updatePose(pose, run.s, terrain, state === 'riding' ? dt * TIME_SCALE : dt);
    drawRider(ctx, view, terrain, run.s, pose);
    // a hand brushing the snow leaves its own fine line beside the track
    const tc = state === 'riding' && pose.touch;
    if (tc) {
      const hp = view.project(tc.p[0], tc.p[1], terrain.height(tc.p[0], tc.p[1]));
      if (lastHand && Math.hypot(hp[0] - lastHand[0], hp[1] - lastHand[1]) < 40 * PR) {
        trackCtx.globalAlpha = 0.24 + 0.24 * tc.w; trackCtx.strokeStyle = INK_CSS; trackCtx.lineCap = 'round';
        trackCtx.lineWidth = PR * (1 + 0.8 * tc.w);
        trackCtx.beginPath(); trackCtx.moveTo(lastHand[0], lastHand[1]); trackCtx.lineTo(hp[0], hp[1]); trackCtx.stroke();
        trackCtx.globalAlpha = 1;
      }
      lastHand = hp;
    } else lastHand = null;
    // trees standing nearer than the rider go back over them
    const rp = view.project(run.s.x, run.s.y, run.s.z), m = view.S * RIDER_SCALE * 1.6;
    for (const t of view.treeScreen) {
      if (!t.cv || t.w > rp[2] - 0.3) continue;
      if (rp[0] < t.dx - m || rp[0] > t.dx + t.cv.width + m || rp[1] < t.dy - m || rp[1] > t.dy + t.cv.height + m) continue;
      ctx.globalAlpha = t.alpha; ctx.drawImage(t.cv, t.dx, t.dy);
    }
    ctx.globalAlpha = 1;
  }
  ctx.globalAlpha = strokeAlpha; ctx.drawImage(strokeCv, 0, 0);
  ctx.globalAlpha = 1;

  // spray: a grey underside for body, then the white cloud, then the chunks on top
  if (!puffSprite) { puffSprite = makeSprite('251,248,240'); shadeSprite = makeSprite('70,64,56', true); softSprite = makeSprite('251,248,240', true); }
  const pdt = state === 'riding' ? dt * TIME_SCALE : dt * 0.8;
  const grav = view.S * 4.2;
  let w = 0;
  for (let i = 0; i < particles.length; i++) {
    const p = particles[i];
    p.life += pdt;
    if (p.life >= p.max) continue;
    particles[w++] = p;
    p.x += p.vx * pdt; p.y += p.vy * pdt;
    if (p.k === 0) {
      const u = p.life / p.max, dr = Math.exp(-(p.vap ? 2.0 : 2.6) * pdt);
      const wob = Math.sin(now / 420 + p.ph) * view.S * 0.5;
      p.vx = p.vx * dr + (wob - view.S * 0.35) * pdt;
      p.vy = p.vy * dr + view.S * (p.vap ? -0.15 : 0.8) * pdt; // dust hangs; vapour barely sinks at all
      p.rad = p.r * (p.vap ? 0.6 + 2.6 * Math.sqrt(u) : 0.5 + 1.5 * Math.sqrt(u));
      p.al = p.a * Math.min(1, u * (p.vap ? 6 : 14)) * Math.pow(1 - u, p.vap ? 1.2 : 1.6);
      ctx.globalAlpha = p.al * (p.vap ? 0.1 : 0.3);
      ctx.drawImage(shadeSprite, p.x - p.rad * 0.72, p.y - p.rad * 0.6, p.rad * 2, p.rad * 2);
    } else {
      const dc = Math.exp(-2.0 * pdt); p.vx *= dc; p.vy = p.vy * dc + grav * pdt; // light flecks: they float down
    }
  }
  particles.length = w;
  for (let i = 0; i < w; i++) {
    const p = particles[i];
    if (p.k !== 0) continue;
    ctx.globalAlpha = p.al;
    ctx.drawImage(p.vap ? softSprite : puffSprite, p.x - p.rad, p.y - p.rad, p.rad * 2, p.rad * 2);
  }
  for (let i = 0; i < w; i++) {
    const p = particles[i];
    if (p.k !== 1) continue;
    const u = p.life / p.max;
    const dark = p.g || view.isSky(p.x, p.y);
    ctx.fillStyle = dark ? 'rgb(104,97,86)' : WHITE_CSS;
    ctx.globalAlpha = (dark ? 0.7 : 0.95) * (1 - u * u * u);
    ctx.beginPath(); ctx.arc(p.x, p.y, p.r * (1 - 0.4 * u), 0, 6.2832); ctx.fill();
  }

  // falling snow
  ctx.globalAlpha = 0.9; ctx.fillStyle = WHITE_CSS;
  ctx.beginPath();
  const tt = now / 1000;
  for (const f of flakes) {
    f.y += f.vy * dt; f.x += Math.sin(tt * f.sw + f.ph) * 9 * PR * dt - 5 * PR * dt;
    if (f.y > H + 4) { f.y = -4; f.x = Math.random() * W; }
    if (f.x < -4) f.x = W + 4;
    ctx.moveTo(f.x + f.r, f.y); ctx.arc(f.x, f.y, f.r, 0, 6.2832);
  }
  ctx.fill();

  text(BUILD, W - 8 * PR, H - 8 * PR, 9, 0.3, 'right');

  // words
  const hintTarget = state === 'idle' && !usedOnce ? 1 : 0;
  hintAlpha += (hintTarget - hintAlpha) * Math.min(1, dt * 4);
  if (hintAlpha > 0.01) {
    text('draw a line down the slope', W / 2, H - 64 * PR, 17, 0.75 * hintAlpha);
    text('one stroke, then let go', W / 2, H - 42 * PR, 13, 0.5 * hintAlpha);
  }
  if (state === 'done' && result) {
    const a = Math.min(1, Math.max(0, (doneT - 0.5) / 0.5));
    if (a > 0) {
      // a wash of bare paper under the words so they stay readable over trees
      const gr = ctx.createLinearGradient(0, H - 135 * PR, 0, H - 95 * PR);
      gr.addColorStop(0, 'rgba(214,202,176,0)'); gr.addColorStop(1, `rgba(214,202,176,${0.82 * a})`);
      ctx.fillStyle = gr; ctx.fillRect(0, H - 135 * PR, W, 135 * PR);
      const sz = 62 * PR, cx = W - 52 * PR, cy = H - 92 * PR;
      ctx.save();
      ctx.translate(cx, cy); ctx.rotate(-0.07);
      ctx.globalAlpha = 0.88 * a; ctx.fillStyle = RED_CSS;
      ctx.beginPath(); ctx.roundRect(-sz / 2, -sz / 2, sz, sz, 5 * PR); ctx.fill();
      ctx.textBaseline = 'middle';
      text(result.word, 0, 0, result.word.length > 5 ? 13 : 17, a, 'center', WHITE_CSS, 'italic bold');
      ctx.textBaseline = 'alphabetic';
      ctx.restore();
      text(result.line, 18 * PR, H - 84 * PR, 14, 0.8 * a, 'left');
      if (result.detail) text(result.detail, 18 * PR, H - 64 * PR, 12, 0.55 * a, 'left');
      text('draw again', 18 * PR, H - 36 * PR, 12, 0.45 * a, 'left');
    }
  }
  requestAnimationFrame(frame);
}

let rz = 0;
window.addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(resize, 150); });
resize();
requestAnimationFrame(frame);

// test hook: lets a script draw a stroke from screen points (CSS px)
window.__ink = {
  draw(points) {
    reset();
    state = 'drawing'; strokeAlpha = 0.6;
    stroke = points.map(([x, y], i) => ({ x: x * PR, y: y * PR, w: PR * (4 + 2 * Math.sin(i * 0.3)), t: i * 16 }));
    endStroke();
  },
  set paused(v) { paused = v; },
  // draw from points on the ground: [x across, y down the slope] in metres
  drawWorld(points) { this.draw(points.map(([x, y]) => { const q = view.project(x, y, terrain.height(x, y)); return [q[0] / PR, q[1] / PR]; })); },
  get side() { return terrain.side; },
  get kind() { return terrain.kind; },
  get view() { return view; },
  get pose() { return pose; },
  clearSpray() { particles = []; },
  get state() { return state; },
  get result() { return result; },
  get run() { return run; },
};
