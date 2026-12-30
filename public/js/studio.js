// Studio: benchmark lines ridden by the real simulation, recorded, and played back close up
// so the rider's body shapes can be judged and tuned away from the game.
import { makeTerrain } from './terrain.js';
import { makeView, INK_CSS, RED_CSS } from './view.js';
import { buildPath, createRun } from './sim.js';
import { makePose, updatePose, drawRider, RIDER_SCALE, POSES, POSE_NAMES, POSE_LABELS, POSES_KEY, defaultPose, loadPoses, solve, boardOutline, paint, dominantPose, RIDER, setRider } from './rider.js';

const sine = (amp, wl) => { const p = []; for (let y = 2; y <= 23; y += 0.25) p.push({ x: amp * Math.sin((y * 2 * Math.PI) / wl), y }); return p; };
const arc = (side) => { const p = []; for (let y = 2; y <= 23; y += 0.25) p.push({ x: side * 3.6 * Math.sin((Math.PI * (y - 2)) / 21), y }); return p; };
const zigzag = (amp, wl) => {
  const p = [];
  for (let y = 4; y <= 23; y += 0.25) { const u = ((y / wl + 0.25) % 1 + 1) % 1; p.push({ x: amp * (u < 0.5 ? 4 * u - 1 : 3 - 4 * u), y }); }
  return p;
};
// seeds: 7 ridge, 8 glade, 9 rollers, 10 pillows (see sceneOf in terrain.js)
const BENCH = [
  { name: 'wide carves', seed: 7, pts: sine(3, 14) },
  { name: 'medium S-turns', seed: 7, pts: sine(1.8, 11) },
  { name: 'short quick turns', seed: 7, pts: sine(1, 5) },
  { name: 'tight wiggles', seed: 7, pts: sine(0.6, 3) },
  { name: 'one long arc, to the left', seed: 7, pts: arc(-1) },
  { name: 'one long arc, to the right', seed: 7, pts: arc(1) },
  { name: 'straight down the fall line', seed: 7, pts: sine(0, 11) },
  { name: 'zigzag corners (jump turns)', seed: 7, pts: zigzag(2, 6) },
  { name: 'rollers, medium turns', seed: 9, pts: sine(1.8, 11) },
  { name: 'pillows, drops and landings', seed: 10, pts: sine(0.8, 12) },
  { name: 'trees, medium turns', seed: 8, pts: sine(1.8, 11) },
];
const CAMS = [
  { name: 'side', pitch: 22, yaw: 32 },
  { name: 'low', pitch: 14, yaw: 50 },
  { name: 'front', pitch: 40, yaw: 0 },
];
const FPS = 60, VW = 780, VH = 1688, VPR = 2;

const $ = (id) => document.getElementById(id);
const stage = $('stage'), sctx = stage.getContext('2d');
const strip = $('strip'), tctx = strip.getContext('2d');
const scrub = $('scrub'), read = $('read');
const q = new URLSearchParams(location.search);
let benchI = Math.min(BENCH.length - 1, Math.max(0, Number(q.get('bench')) || 0));
let camI = Math.max(0, CAMS.findIndex((c) => c.name === q.get('view')));
let terrain, view, frames = [], keys = [], pathScreen = [];
let fi = 0, playing = true, speed = 0.25, xray = false, acc = 0, last = 0;
let PR = 1, SW = 0, SH = 0;
const TILE = 118;

BENCH.forEach((b, i) => $('bench').add(new Option(b.name, i)));
CAMS.forEach((c, i) => $('cam').add(new Option('view: ' + c.name, i)));

// ride the line with the real simulation and keep every frame
function record() {
  const b = BENCH[benchI];
  terrain = makeTerrain(b.seed);
  view = makeView(terrain, VW, VH, VPR, CAMS[camI]);
  const run = createRun(terrain, buildPath(b.pts), view.inFrame);
  const pose = makePose(), ev = [];
  frames = [];
  let tail = 0;
  for (let n = 0; n < FPS * 40 && tail < FPS * 0.8; n++) {
    run.step(1 / 120, ev); run.step(1 / 120, ev);
    updatePose(pose, run.s, terrain, 1 / FPS);
    frames.push({ s: { ...run.s, stats: { ...run.s.stats } }, pose: { ...pose } });
    if (run.s.mode === 'done') tail++;
  }
  pathScreen = run.path.map((p) => view.project(p.x, p.y, terrain.height(p.x, p.y)));
  findKeys();
  fi = 0; acc = 0;
  scrub.max = frames.length - 1;
  drawStrip();
}

// the moments worth looking at: each turn's apex, each edge change, each air, start and stop
function findKeys() {
  keys = [{ i: Math.min(frames.length - 1, 12), label: 'start' }];
  const L = (i) => frames[i].pose.lean;
  let lastApex = -99;
  for (let i = 2; i < frames.length - 2; i++) {
    const f = frames[i], a = Math.abs(L(i));
    if (f.s.mode === 'ground' && a > 0.3 && a >= Math.abs(L(i - 1)) && a > Math.abs(L(i + 1)) && i - lastApex > 10) {
      keys.push({ i, label: (L(i) > 0 ? 'toeside' : 'heelside') + ' ' + a.toFixed(2) });
      lastApex = i;
    }
    if (f.s.mode === 'ground' && frames[i - 1].s.mode === 'ground' && frames[i].pose.edge * frames[i - 1].pose.edge < 0
      && Math.abs(L(Math.max(0, i - 8))) > 0.25) keys.push({ i, label: 'edge change' });
    if ((f.s.mode === 'air' || f.s.mode === 'hop') && frames[i - 1].s.mode === 'ground') {
      let j = i; while (j < frames.length - 1 && frames[j].s.mode === f.s.mode) j++;
      keys.push({ i: Math.floor((i + j) / 2), label: f.s.mode === 'hop' ? 'jump turn' : 'air ' + ((j - i) / FPS).toFixed(2) + 's' });
      if (j < frames.length - 4) keys.push({ i: j + 3, label: 'landing' });
    }
    if (f.s.mode === 'done' && frames[i - 1].s.mode !== 'done') keys.push({ i: Math.min(frames.length - 1, i + 30), label: 'stopped' });
  }
  keys.sort((a, b) => a.i - b.i);
  if (keys.length > 16) { // too many: keep an even spread
    const k = keys; keys = [];
    for (let n = 0; n < 16; n++) keys.push(k[Math.round((n * (k.length - 1)) / 15)]);
  }
}

// one frame, close up: the game's own picture magnified around the rider
function drawFrame(c, f, x0, y0, w, h, zoom, opts = {}) {
  const p = view.project(f.s.x, f.s.y, f.s.z + f.s.lift * 0.5);
  const ox = x0 + w * 0.5, oy = y0 + h * 0.62;
  c.save();
  c.beginPath(); c.rect(x0, y0, w, h); c.clip();
  c.fillStyle = 'rgb(214,202,176)'; c.fillRect(x0, y0, w, h);
  c.save();
  c.translate(ox - p[0] * zoom, oy - p[1] * zoom); c.scale(zoom, zoom);
  c.imageSmoothingQuality = 'high';
  c.drawImage(view.bg, 0, 0);
  c.drawImage(view.treeCv, 0, 0);
  if (opts.trail) { // where the rider has actually been
    c.strokeStyle = INK_CSS; c.globalAlpha = 0.35; c.lineWidth = 1.2 / zoom * PR; c.beginPath();
    for (let i = Math.max(0, opts.trail - 240); i <= opts.trail; i += 2) {
      const g = frames[i].s; if (g.mode !== 'ground' && g.mode !== 'stop') { c.stroke(); c.beginPath(); continue; }
      const t = view.project(g.x, g.y, g.z); c.lineTo(t[0], t[1]);
    }
    c.stroke(); c.globalAlpha = 1;
  }
  c.restore();
  const zv = { ...view, S: view.S * zoom, visible: () => true,
    project: (x, y, z) => { const t = view.project(x, y, z); return [(t[0] - p[0]) * zoom + ox, (t[1] - p[1]) * zoom + oy, t[2]]; } };
  drawRider(c, zv, terrain, f.s, { ...f.pose }, { xray });
  c.restore();
}

function drawStrip() {
  const n = keys.length;
  strip.width = n * TILE * PR; strip.height = (TILE + 18) * PR;
  strip.style.width = n * TILE + 'px'; strip.style.height = TILE + 18 + 'px';
  const zoom = (0.5 * TILE * PR) / (view.S * RIDER_SCALE * 1.8);
  keys.forEach((k, n) => {
    drawFrame(tctx, frames[k.i], n * TILE * PR, 0, TILE * PR - PR, TILE * PR, zoom);
    tctx.fillStyle = 'rgb(214,202,176)'; tctx.fillRect(n * TILE * PR, TILE * PR, TILE * PR, 18 * PR);
    tctx.fillStyle = INK_CSS; tctx.font = `italic ${11 * PR}px Georgia, serif`; tctx.textAlign = 'center';
    tctx.fillText(k.label, (n + 0.5) * TILE * PR, (TILE + 13) * PR);
  });
}

function drawStage() {
  const f = frames[fi];
  const zoom = (0.4 * SH) / (view.S * RIDER_SCALE * 1.8);
  drawFrame(sctx, f, 0, 0, SW, SH, zoom, { trail: fi });
  // inset: the whole run, with the drawn line and where the rider is
  const iw = SW * 0.2, ih = (iw * VH) / VW, ix = SW - iw - 8 * PR, iy = 8 * PR, k = iw / VW;
  sctx.globalAlpha = 0.92; sctx.drawImage(view.bg, ix, iy, iw, ih); sctx.globalAlpha = 1;
  sctx.strokeStyle = INK_CSS; sctx.lineWidth = PR; sctx.strokeRect(ix, iy, iw, ih);
  sctx.globalAlpha = 0.6; sctx.beginPath();
  for (const t of pathScreen) sctx.lineTo(ix + t[0] * k, iy + t[1] * k);
  sctx.stroke(); sctx.globalAlpha = 1;
  const rp = view.project(f.s.x, f.s.y, f.s.z);
  sctx.fillStyle = RED_CSS; sctx.beginPath(); sctx.arc(ix + rp[0] * k, iy + rp[1] * k, 3 * PR, 0, 6.2832); sctx.fill();

  const s = f.s, p = f.pose, n = (v, d = 2) => (v >= 0 ? ' ' : '') + v.toFixed(d);
  read.textContent =
    `frame ${String(fi).padStart(3)}/${frames.length - 1}  t ${(fi / FPS).toFixed(2)}s  ${s.mode.padEnd(6)} ${(s.v * 3.6).toFixed(0).padStart(2)} km/h\n` +
    `lean ${n(p.lean)} (${p.lean > 0.05 ? 'toe ' : p.lean < -0.05 ? 'heel' : 'flat'})  edge ${n(p.edge)}  hold ${n(p.hold)}\n` +
    `sink ${n(p.sink)}  float ${n(p.float)}  air ${n(p.air)}  key pose: ${POSE_LABELS[dominantPose(p)]}`;
}

// On a wide window the viewer and the four pose views are sized to fill it.
function layout() {
  const col = $('col'), pan = $('panels'), vw = window.innerWidth, vh = window.innerHeight;
  if (vw < 900) { col.style.removeProperty('--leftw'); pan.style.gridTemplateColumns = ''; return; }
  const editing = document.body.classList.contains('editing'), cl = (v, a, b) => Math.max(a, Math.min(b, v));
  // the viewer is as big as the window height allows (its picture is 0.9 as tall as it is wide)
  let leftW = editing ? cl(Math.min(0.3 * vw, (vh - 400) / 0.9), 340, 760) : cl((vh - 360) / 0.9, 420, vw - 44);
  if (editing) {
    // four views in a row or two by two, whichever makes them bigger
    const rightW = vw - 44 - leftW - 18, availH = vh - 170; // the views may run a little below the fold on a short screen
    const s4 = Math.min((rightW - 24) / 4, availH), s2 = Math.min((rightW - 8) / 2, (availH - 8) / 2);
    var n = s4 >= s2 ? 4 : 2, sz = Math.max(200, Math.floor(Math.max(s4, s2)));
    // any width the views cannot use goes to the viewer
    const slack = rightW - (n * sz + (n - 1) * 8);
    if (slack > 0) leftW = Math.min(leftW + slack, Math.max(leftW, (vh - 330) / 0.9), 900);
  }
  col.style.setProperty('--leftw', Math.round(leftW) + 'px');
  if (!editing) return;
  pan.style.gridTemplateColumns = `repeat(${n}, ${sz}px)`;
}

function size() {
  layout();
  PR = Math.min(window.devicePixelRatio || 1, 2);
  const w = document.getElementById('left').clientWidth - 2;
  SW = Math.round(w * PR); SH = Math.round(w * 0.9 * PR);
  stage.width = SW; stage.height = SH; stage.style.height = Math.round(w * 0.9) + 'px';
}

function tick(now) {
  const dt = Math.min(0.1, (now - last) / 1000 || 0); last = now;
  if (playing && frames.length) {
    acc += dt * speed * FPS;
    while (acc >= 1) { acc -= 1; fi = (fi + 1) % frames.length; }
    scrub.value = fi;
  }
  if (frames.length) drawStage();
  requestAnimationFrame(tick);
}

const setPlaying = (v) => { playing = v; $('play').textContent = v ? 'pause' : 'play'; };
const jump = (i) => { fi = Math.max(0, Math.min(frames.length - 1, i)); scrub.value = fi; setPlaying(false); };
$('bench').value = benchI; $('cam').value = camI;
$('bench').addEventListener('change', (e) => { benchI = Number(e.target.value); record(); });
$('cam').addEventListener('change', (e) => { camI = Number(e.target.value); const keep = fi; record(); fi = Math.min(keep, frames.length - 1); });
$('play').addEventListener('click', () => setPlaying(!playing));
$('prev').addEventListener('click', () => jump(fi - 1));
$('nextf').addEventListener('click', () => jump(fi + 1));
$('xray').addEventListener('click', (e) => { xray = !xray; e.target.classList.toggle('on', xray); drawStrip(); });
scrub.addEventListener('input', () => jump(Number(scrub.value)));
document.querySelectorAll('[data-speed]').forEach((b) => b.addEventListener('click', () => {
  speed = Number(b.dataset.speed);
  document.querySelectorAll('[data-speed]').forEach((o) => o.classList.toggle('on', o === b));
  setPlaying(true);
}));
strip.addEventListener('click', (e) => {
  const k = keys[Math.floor((e.clientX - strip.getBoundingClientRect().left) / TILE)];
  if (k) jump(k.i);
});
let rz = 0;
window.addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { size(); drawStrip(); }, 150); });


// ---------- pose editor
const RAD = Math.PI / 180, RED = '#b8321f', BLUE = '#2f5d8a', GREY = 'rgb(152,143,126)';
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
const cl = (v, a, b) => Math.max(a, Math.min(b, v));
const r3 = (v) => v.map((x) => Math.round(x * 1000) / 1000);
let cur = 'neutral', selected = null, az = 0.9, el = 0.35, undoStack = [], drag = null;
const panels = [...document.querySelectorAll('#panels canvas')];
const CENTRE = [0.15, 0, 0.55];
const HANDLES = [
  { id: 'pelvis', label: 'hips', col: INK_CSS, at: (f) => f.hip },
  { id: 'chest', label: 'chest (leans the spine)', col: INK_CSS, at: (f) => f.chest },
  { id: 'head', label: 'head', col: INK_CSS, at: (f) => f.head },
  { id: 'shF', label: 'front shoulder (turns the shoulders)', col: RED, at: (f) => f.shF },
  { id: 'handF', label: 'front hand', col: RED, at: (f) => f.handF },
  { id: 'elF', label: 'front elbow', col: RED, at: (f) => f.elF },
  { id: 'kneeF', label: 'front knee', col: RED, at: (f) => f.kneeF },
  { id: 'handB', label: 'back hand', col: BLUE, at: (f) => f.handB },
  { id: 'elB', label: 'back elbow', col: BLUE, at: (f) => f.elB },
  { id: 'kneeB', label: 'back knee', col: BLUE, at: (f) => f.kneeB },
];
POSE_NAMES.forEach((n) => $('pose').add(new Option(POSE_LABELS[n], n)));
function stanceLabels() {
  const g = RIDER.goofy;
  $('cap-side').textContent = `front, from the toe side (nose ${g ? 'left' : 'right'})`;
  $('cap-back').textContent = `from behind the tail (toes ${g ? 'left' : 'right'})`;
  $('cap-top').textContent = `from above (nose up, toes ${g ? 'left' : 'right'})`;
  $('stance').value = g ? 'goofy' : 'regular';
}
$('stance').addEventListener('change', (e) => {
  setRider({ goofy: e.target.value === 'goofy' });
  const keep = fi; record(); fi = Math.min(keep, frames.length - 1); // which turns are toeside changes
  stanceLabels(); riderUI(); if (document.body.classList.contains('editing')) drawPanels();
});
stanceLabels();

// the pose on its own, in its own frame: metres, nose along x, toes along y, up along z
function localFrame(P) {
  const te = P.edge * RAD;
  return { bc: [0, 0, 0], K: 1, Fb: [1, 0, 0], Tb: [0, Math.cos(te), -Math.sin(te)], Nb: [0, Math.sin(te), Math.cos(te)], Fu: [1, 0, 0], Tu: [0, 1, 0], U: [0, 0, 1] };
}
function figure() { const P = POSES[cur], o = localFrame(P), f = solve(P, o); f.board = boardOutline(o); return f; }
function basis(name) {
  // regular stance: seen from the toe side the nose is on the right; from behind and from
  // above (nose up) the toes are on the right
  const m = RIDER.goofy ? -1 : 1; // a goofy rider is the mirror image
  if (name === 'side') return { r: [m, 0, 0], u: [0, 0, 1] };
  if (name === 'back') return { r: [0, m, 0], u: [0, 0, 1] };
  if (name === 'top') return { r: [0, m, 0], u: [1, 0, 0] };
  const d = [-Math.cos(el) * Math.cos(az), -Math.cos(el) * Math.sin(az), -Math.sin(el)];
  const r = unit([d[1], -d[0], 0]);
  const u = [r[1] * d[2] - r[2] * d[1], r[2] * d[0] - r[0] * d[2], r[0] * d[1] - r[1] * d[0]];
  return { r: [r[0], -m * r[1], r[2]], u: [u[0], -m * u[1], u[2]] }; // the toes axis is mirrored for a regular stance
}
function drawPanels() {
  const f = figure(), P = POSES[cur];
  for (const cv of panels) {
    const w = cv.clientWidth; if (!w) continue;
    const px = Math.round(w * PR);
    if (cv.width !== px) { cv.width = px; cv.height = px; cv.style.height = w + 'px'; }
    const c = cv.getContext('2d'), b = basis(cv.dataset.view), sc = px / 2.05;
    const map = (v) => { const q = sub(v, CENTRE); return [px / 2 + sc * dot(q, b.r), px * 0.54 - sc * dot(q, b.u)]; };
    cv._map = map; cv._b = b; cv._sc = sc;
    c.fillStyle = 'rgb(214,202,176)'; c.fillRect(0, 0, px, px);
    if (cv.dataset.view === 'side' || cv.dataset.view === 'back') { // roughly where the snow surface is in a turn
      const y = map([0, 0, 0.12])[1];
      c.strokeStyle = 'rgba(30,27,24,0.3)'; c.lineWidth = PR; c.setLineDash([4 * PR, 5 * PR]);
      c.beginPath(); c.moveTo(0, y); c.lineTo(px, y); c.stroke(); c.setLineDash([]);
      c.fillStyle = 'rgba(30,27,24,0.45)'; c.font = `italic ${10 * PR}px Georgia, serif`; c.textAlign = 'right';
      c.fillText('snow, roughly', px - 6 * PR, y - 4 * PR); c.textAlign = 'left';
    }
    paint(c, f, map, sc, GREY, null, () => 1, () => 1, null);
    const bone = (pts, col) => { c.strokeStyle = col; c.lineWidth = 1.6 * PR; c.beginPath(); pts.forEach((v, i) => { const q = map(v); if (i) c.lineTo(q[0], q[1]); else c.moveTo(q[0], q[1]); }); c.stroke(); };
    bone([f.footB, f.kneeB, f.hipB], BLUE); bone([f.shB, f.elB, f.handB], BLUE);
    bone([f.hipB, f.hipF], INK_CSS); bone([f.hip, f.chest, f.head], INK_CSS); bone([f.shB, f.shF], INK_CSS);
    bone([f.footF, f.kneeF, f.hipF], RED); bone([f.shF, f.elF, f.handF], RED);
    for (const h of HANDLES) {
      const q = map(h.at(f)), on = selected === h.id;
      c.beginPath(); c.arc(q[0], q[1], (on ? 8 : 5.5) * PR, 0, 6.2832);
      c.fillStyle = on ? '#f4ecd6' : h.col; c.fill();
      c.lineWidth = (on ? 3 : 1.5) * PR; c.strokeStyle = on ? h.col : '#f4ecd6'; c.stroke();
    }
  }
  $('edge').value = P.edge; $('edgeo').textContent = Math.round(P.edge) + '°';
  $('yaw').value = P.yaw; $('yawo').textContent = Math.round(P.yaw) + '°';
  const h = HANDLES.find((x) => x.id === selected);
  $('sel').textContent = h ? `${h.label}: nose ${h.at(f)[0].toFixed(2)}  toes ${h.at(f)[1].toFixed(2)}  up ${h.at(f)[2].toFixed(2)} m` : 'tap a dot to select it';
}
// move one handle to a point; the solver then pulls the body back to what it can do
function applyHandle(id, p) {
  const P = POSES[cur], f = figure();
  if (id === 'pelvis') P.pelvis = [cl(p[0], -0.5, 0.6), cl(p[1], -0.95, 0.95), cl(p[2], 0.12, 0.95)];
  else if (id === 'chest') P.spine = unit(sub(p, f.hip));
  else if (id === 'head') P.neck = unit(sub(p, f.chest));
  else if (id === 'shF') { const v = sub(p, f.chest); P.yaw = cl(Math.atan2(-v[1], v[0]) / RAD, -30, 120); }
  else if (id === 'handF' || id === 'handB') { P[id] = p; P[id] = figure()[id].slice(); }
  else if (id === 'kneeF') P.kneeF = unit(sub(p, mid(f.hipF, f.footF)));
  else if (id === 'kneeB') P.kneeB = unit(sub(p, mid(f.hipB, f.footB)));
  else if (id === 'elF') P.elF = unit(sub(p, mid(f.shF, f.handF)));
  else if (id === 'elB') P.elB = unit(sub(p, mid(f.shB, f.handB)));
}
function savePoses() {
  for (const n of POSE_NAMES) { const P = POSES[n]; for (const k of Object.keys(P)) P[k] = Array.isArray(P[k]) ? r3(P[k]) : Math.round(P[k] * 10) / 10; }
  try { localStorage.setItem(POSES_KEY, JSON.stringify(POSES)); } catch (e) { /* private mode */ }
  drawStrip(); riderUI();
}
const pushUndo = () => { undoStack.push([cur, JSON.stringify(POSES[cur])]); if (undoStack.length > 60) undoStack.shift(); };
function handleAt(cv, clientX, clientY) {
  const r = cv.getBoundingClientRect(), x = (clientX - r.left) * PR, y = (clientY - r.top) * PR, f = figure();
  let best = null, bd = 26 * PR;
  for (const h of HANDLES) { const q = cv._map(h.at(f)), d = Math.hypot(q[0] - x, q[1] - y); if (d < bd) { bd = d; best = h; } }
  return best;
}
for (const cv of panels) {
  // On a touch screen, a finger on a dot edits and a finger anywhere else scrolls the page
  // (except in the turnable view, where the background turns the figure).
  cv.addEventListener('touchstart', (e) => {
    const t = e.touches[0];
    if (cv.dataset.view === 'free' || (cv._map && handleAt(cv, t.clientX, t.clientY))) e.preventDefault();
  }, { passive: false });
  cv.addEventListener('pointerdown', (e) => {
    const r = cv.getBoundingClientRect(), x = (e.clientX - r.left) * PR, y = (e.clientY - r.top) * PR, f = figure();
    const best = handleAt(cv, e.clientX, e.clientY);
    if (best || cv.dataset.view === 'free') cv.setPointerCapture(e.pointerId);
    if (best) { selected = best.id; pushUndo(); drag = { cv, id: best.id, x, y, p0: best.at(f).slice() }; }
    else if (cv.dataset.view === 'free') drag = { cv, orbit: true, x, y, az, el };
    else selected = null;
    drawPanels();
  });
  cv.addEventListener('pointermove', (e) => {
    if (!drag || drag.cv !== cv) return;
    const r = cv.getBoundingClientRect(), dx = (e.clientX - r.left) * PR - drag.x, dy = (e.clientY - r.top) * PR - drag.y;
    if (drag.orbit) { az = drag.az - dx / (120 * PR); el = cl(drag.el + dy / (160 * PR), -0.2, 1.4); }
    else {
      const b = cv._b, k = 1 / cv._sc;
      applyHandle(drag.id, [0, 1, 2].map((i) => drag.p0[i] + b.r[i] * dx * k - b.u[i] * dy * k));
    }
    drawPanels();
  });
  const end = () => { if (drag && drag.cv === cv) { if (!drag.orbit) savePoses(); drag = null; } };
  cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
}
for (const id of ['edge', 'yaw']) {
  $(id).addEventListener('pointerdown', pushUndo);
  $(id).addEventListener('input', (e) => { POSES[cur][id] = Number(e.target.value); drawPanels(); });
  $(id).addEventListener('change', savePoses);
}
$('pose').addEventListener('change', (e) => { cur = e.target.value; selected = null; drawPanels(); });
$('edit').addEventListener('click', (e) => {
  const on = document.body.classList.toggle('editing');
  e.target.classList.toggle('on', on);
  if (on) { cur = dominantPose(frames[fi].pose); $('pose').value = cur; setPlaying(false); }
  size(); drawStrip(); if (on) drawPanels();
});
$('undo').addEventListener('click', () => {
  const u = undoStack.pop(); if (!u) return;
  cur = u[0]; $('pose').value = cur; POSES[cur] = JSON.parse(u[1]); savePoses(); drawPanels();
});
$('resetp').addEventListener('click', () => { pushUndo(); POSES[cur] = defaultPose(cur); savePoses(); drawPanels(); });
$('export').addEventListener('click', () => {
  const io = $('io'); io.style.display = 'block'; io.value = JSON.stringify(POSES);
  io.select(); if (navigator.clipboard) navigator.clipboard.writeText(io.value).catch(() => {});
  $('sel').textContent = 'pose data is in the box below (and copied, if the browser allowed it)';
});
$('import').addEventListener('click', () => {
  const io = $('io');
  if (io.style.display !== 'block' || !io.value.trim()) { io.style.display = 'block'; io.value = ''; io.placeholder = 'paste pose data here, then press import again'; io.focus(); return; }
  try { loadPoses(JSON.parse(io.value)); savePoses(); drawPanels(); $('sel').textContent = 'imported'; } catch (err) { $('sel').textContent = 'that is not valid pose data'; }
});
window.addEventListener('resize', () => setTimeout(() => { if (document.body.classList.contains('editing')) drawPanels(); }, 200));

// ---------- saved riders
// What is being edited is a working copy. A saved rider is a snapshot (poses and stance) that
// changes only on "save", so an edit can always be thrown away with "revert".
const RIDERS_KEY = 'ink-riders-v1', BUILTIN = 'built-in default';
const VECS = ['pelvis', 'spine', 'neck', 'handF', 'handB', 'kneeF', 'kneeB', 'elF', 'elB'];
let lib = { cur: BUILTIN, riders: {} };
try { const j = JSON.parse(localStorage.getItem(RIDERS_KEY)); if (j && j.riders && typeof j.cur === 'string') lib = j; } catch (e) { /* none saved */ }
if (lib.cur !== BUILTIN && !lib.riders[lib.cur]) lib.cur = BUILTIN;
const tidy = (p) => { const o = { edge: Math.round(p.edge * 10) / 10, yaw: Math.round(p.yaw * 10) / 10 }; for (const k of VECS) o[k] = r3(p[k]); return o; };
const snap = (poses, goofy) => JSON.stringify({ poses: Object.fromEntries(POSE_NAMES.map((n) => [n, tidy(poses[n])])), goofy: !!goofy });
const working = () => snap(POSES, RIDER.goofy);
const saved = (name) => (name === BUILTIN ? snap(Object.fromEntries(POSE_NAMES.map((n) => [n, defaultPose(n)])), false) : snap(lib.riders[name].poses, lib.riders[name].goofy));
const dirty = () => working() !== saved(lib.cur);
const keepLib = () => { try { localStorage.setItem(RIDERS_KEY, JSON.stringify(lib)); } catch (e) { /* private mode */ } };
function riderUI() {
  const sel = $('rider'); if (!sel) return;
  sel.innerHTML = '';
  for (const n of [BUILTIN, ...Object.keys(lib.riders).sort()]) sel.add(new Option(n, n));
  sel.value = lib.cur;
  const d = dirty(), own = lib.cur !== BUILTIN;
  $('rstatus').innerHTML = d
    ? `<b>unsaved changes</b> to “${lib.cur}”. ${own ? '“save” keeps them' : '“save as…” keeps them as a new rider'}; “revert” throws them away.`
    : `“${lib.cur}” is as saved.`;
  $('rsave').disabled = !d; $('rrevert').disabled = !d; $('rdelete').disabled = !own;
}
function useRider(name) {
  const s = JSON.parse(saved(name));
  lib.cur = name; keepLib();
  loadPoses(s.poses); setRider({ goofy: s.goofy });
  undoStack = []; selected = null;
  savePoses();
  if (name === BUILTIN) try { localStorage.removeItem(POSES_KEY); } catch (e) { /* nothing saved */ }
  const keep = fi; record(); fi = Math.min(keep, frames.length - 1);
  stanceLabels(); riderUI(); if (document.body.classList.contains('editing')) drawPanels();
}
function saveAs() {
  const name = (prompt('Name for this rider:', lib.cur === BUILTIN ? '' : lib.cur) || '').trim().slice(0, 40);
  if (!name) return;
  if (name === BUILTIN) { alert('That name is taken by the built-in rider.'); return; }
  if (lib.riders[name] && name !== lib.cur && !confirm(`Replace the saved rider “${name}”?`)) return;
  lib.riders[name] = JSON.parse(working()); lib.cur = name; keepLib(); riderUI();
}
$('rider').addEventListener('change', (e) => {
  if (dirty() && !confirm(`Throw away the unsaved changes to “${lib.cur}”?`)) { e.target.value = lib.cur; return; }
  useRider(e.target.value);
});
$('rsave').addEventListener('click', () => { if (lib.cur === BUILTIN) return saveAs(); lib.riders[lib.cur] = JSON.parse(working()); keepLib(); riderUI(); });
$('rsaveas').addEventListener('click', saveAs);
$('rrevert').addEventListener('click', () => { if (confirm(`Go back to “${lib.cur}” as it was last saved?`)) useRider(lib.cur); });
$('rdelete').addEventListener('click', () => {
  if (lib.cur === BUILTIN || !confirm(`Delete the saved rider “${lib.cur}”?`)) return;
  delete lib.riders[lib.cur]; useRider(BUILTIN);
});
riderUI();

size(); record();
requestAnimationFrame(tick);
window.__studio = { get lib() { return lib; }, dirty, get frames() { return frames; }, get keys() { return keys; }, jump, get fi() { return fi; }, POSES, applyHandle, figure, drawPanels, get cur() { return cur; } };
