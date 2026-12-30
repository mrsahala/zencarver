// The rider: a jointed ink silhouette. Joints are placed in 3D around the board and then
// projected, so the pose reads correctly from any camera and heading.
import { INK_CSS, RED_CSS, WHITE_CSS } from './view.js';

export const RIDER_SCALE = 1.7; // drawn larger than life so the pose reads on a phone
const SHADOW_CSS = 'rgb(168,158,138)';
const BASE_CSS = 'rgb(128,118,104)';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const comb = (...parts) => { // comb(vecA, kA, vecB, kB, ...)
  const o = [0, 0, 0];
  for (let i = 0; i < parts.length; i += 2) { const v = parts[i], k = parts[i + 1]; o[0] += v[0] * k; o[1] += v[1] * k; o[2] += v[2] * k; }
  return o;
};

// Powder board, 165 cm: a long, wide "fish" nose that tapers to a rounded point, the stance
// set back, and a short swallow tail. [along the board from the stance centre, half-width], metres.
const SIDE = [[-0.6, 0.132], [-0.45, 0.136], [-0.2, 0.13], [0.1, 0.133], [0.38, 0.148], [0.6, 0.158], [0.76, 0.15], [0.88, 0.122], [0.96, 0.08], [1.0, 0.04]];
const BOARD = [...SIDE, [1.02, 0], ...SIDE.slice().reverse().map(([a, b]) => [a, -b]), [-0.64, -0.095], [-0.46, 0], [-0.64, 0.095]];

// Rider configuration. For now only which foot leads; stance angles, body dimensions and
// clothing are meant to move in here later (see TODO.md).
export const RIDER = { goofy: false };
// The camera in view.js draws the world as a mirror image (its screen-right and away-from-camera
// axes are left-handed). So a rider who must LOOK regular on screen has the toes on the left of
// travel in world space. Everything about which side the toes are on goes through this.
const toeSide = () => (RIDER.goofy ? 1 : -1); // +1: toes on the world-right of travel
export const RIDER_KEY = 'ink-rider-v1';
export function setRider(cfg, save = true) {
  if (cfg && typeof cfg.goofy === 'boolean') RIDER.goofy = cfg.goofy;
  if (save) try { localStorage.setItem(RIDER_KEY, JSON.stringify(RIDER)); } catch (e) { /* not saved */ }
}
try { const saved = globalThis.localStorage && localStorage.getItem(RIDER_KEY); if (saved) setRider(JSON.parse(saved), false); } catch (e) { /* defaults */ }
// Stance: both feet angled towards the nose (degrees from straight across the board).
export const STANCE = { front: 30, back: 15 };
const RAD = Math.PI / 180;
// Body proportions, in metres for a rider about 1.75 m tall. Limbs keep these lengths in every pose.
export const BODY = { thigh: 0.43, shin: 0.43, hipW: 0.09, torso: 0.5, shoulderW: 0.19, upperArm: 0.29, forearm: 0.31, neck: 0.21, head: 0.12 };
const len = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
// the middle joint of a two-bone limb from a to b, bending towards `bend`
function joint(a, b, l1, l2, bend) {
  const d = Math.max(1e-4, Math.min(len(a, b), (l1 + l2) * 0.999));
  const u = norm([b[0] - a[0], b[1] - a[1], b[2] - a[2]]);
  const al = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, l1 * l1 - al * al));
  const k = bend[0] * u[0] + bend[1] * u[1] + bend[2] * u[2];
  const pv = norm([bend[0] - u[0] * k, bend[1] - u[1] * k, bend[2] - u[2] * k]);
  return comb(a, 1, u, al, pv, h);
}
// pull b in towards a if it is further than the limb can reach
const reach = (a, b, max) => { const d = len(a, b); return d > max ? mix(a, b, max / d) : b; };


// ---------- key poses
// The rider's shapes are a handful of key poses that are blended by what the rider is doing.
// Each is written in the rider's own frame, metres from the centre of the stance:
// [towards the nose, towards the toes, up]. `spine`, `neck`, knees and elbows are directions:
// which way the spine and neck point, and which way each knee and elbow bends.
// `edge` is the board's tilt in degrees (toeside positive) and `yaw` how far the shoulders are
// turned towards the nose (0 = side-on, 90 = square to the nose). The studio edits these.
export const POSE_NAMES = ['neutral', 'toeLight', 'toeDeep', 'heelLight', 'heelDeep', 'air', 'landing', 'stopped'];
export const POSE_LABELS = {
  neutral: 'neutral (riding straight)', toeLight: 'toeside, light', toeDeep: 'toeside, deep',
  heelLight: 'heelside, light', heelDeep: 'heelside, deep', air: 'air', landing: 'landing', stopped: 'stopped',
};
// These are the user's "carver1" rider, edited in the studio and exported on 2026-12-30.
const DEFAULT_POSES = {
  neutral: { edge: 0, pelvis: [0.185, 0.001, 0.616], spine: [0.388, 0.199, 0.9], neck: [0.289, 0.272, 0.918], yaw: 69.1, handF: [0.922, -0.234, 0.972], handB: [0.38, 0.385, 0.599], kneeF: [0.693, 0.689, 0.211], kneeB: [0.442, 0.893, -0.087], elF: [-0.111, -0.931, 0.349], elB: [-0.386, -0.066, 0.92] },
  toeLight: { edge: 27, pelvis: [-0.03, 0.14, 0.601], spine: [0.096, 0.404, 0.91], neck: [0.263, 0.507, 0.821], yaw: 67.8, handF: [0.627, 0.17, 0.848], handB: [0.454, 0.536, 1.049], kneeF: [0.548, 0.831, -0.094], kneeB: [0.774, 0.479, -0.413], elF: [0.307, -0.95, -0.06], elB: [-0.362, 0.503, -0.785] },
  toeDeep: { edge: 60, pelvis: [0.106, 0.209, 0.382], spine: [0.433, 0.168, 0.886], neck: [0.345, 0.053, 0.937], yaw: 43.6, handF: [0.888, 0.424, 0.632], handB: [0.328, 0.549, 0.659], kneeF: [0.706, 0.543, -0.455], kneeB: [0.91, 0.414, 0.014], elF: [0.257, -0.926, -0.278], elB: [-0.812, -0.023, -0.583] },
  heelLight: { edge: -27, pelvis: [-0.03, -0.143, 0.555], spine: [0.096, 0.182, 0.979], neck: [0.299, 0.246, 0.922], yaw: 70, handF: [0.365, -0.506, 0.865], handB: [0.365, 0.106, 0.643], kneeF: [0.832, 0.238, 0.501], kneeB: [0.638, 0.678, 0.364], elF: [-0.576, -0.001, -0.818], elB: [-0.732, 0.668, -0.134] },
  heelDeep: { edge: -60, pelvis: [0.064, -0.32, 0.205], spine: [0.096, 0.061, 0.994], neck: [0.296, 0.198, 0.934], yaw: 59.7, handF: [0.712, -0.147, 0.672], handB: [0.296, 0.235, 0.325], kneeF: [0.691, -0.045, 0.721], kneeB: [0.587, 0.427, 0.687], elF: [-0.264, -0.884, -0.385], elB: [-0.777, -0.627, 0.044] },
  air: { edge: 0, pelvis: [0.12, -0.055, 0.634], spine: [0.096, 0.25, 0.963], neck: [0.285, 0.337, 0.897], yaw: 62, handF: [0.44, -0.508, 0.969], handB: [0.147, 0.778, 1.176], kneeF: [0.707, 0.654, 0.269], kneeB: [0.468, 0.876, -0.115], elF: [0.293, -0.546, -0.785], elB: [-0.21, 0.576, -0.79] },
  landing: { edge: 0, pelvis: [-0.027, -0.001, 0.379], spine: [0.106, 0.116, 0.988], neck: [0.28, 0.429, 0.859], yaw: 78.4, handF: [0.531, -0.393, 0.64], handB: [0.159, 0.62, 0.435], kneeF: [0.7, 0.604, 0.381], kneeB: [0.535, 0.835, -0.129], elF: [-0.65, -0.319, -0.69], elB: [-0.71, -0.333, -0.621] },
  stopped: { edge: 0, pelvis: [-0.03, 0, 0.739], spine: [0.098, 0.167, 0.981], neck: [0.021, 0.049, 0.999], yaw: 50, handF: [0.284, 0.03, 0.675], handB: [-0.039, 0.414, 0.661], kneeF: [0.69, 0.695, 0.203], kneeB: [0.437, 0.896, -0.085], elF: [-0.569, -0.447, -0.69], elB: [-0.625, -0.474, -0.621] },
};
const VEC_KEYS = ['pelvis', 'spine', 'neck', 'handF', 'handB', 'kneeF', 'kneeB', 'elF', 'elB'];
const clonePose = (p) => { const o = { edge: p.edge, yaw: p.yaw }; for (const k of VEC_KEYS) o[k] = p[k].slice(); return o; };
export const defaultPose = (name) => clonePose(DEFAULT_POSES[name]);
export const POSES = {};
for (const n of POSE_NAMES) POSES[n] = defaultPose(n);
export const POSES_KEY = 'ink-poses-v1';
export let customPoses = false;
// take a saved or pasted set of poses; anything missing or malformed keeps its default
export function loadPoses(data) {
  let any = false;
  for (const n of POSE_NAMES) {
    const d = data && data[n], p = defaultPose(n);
    if (d) {
      for (const k of VEC_KEYS) if (Array.isArray(d[k]) && d[k].length === 3 && d[k].every(Number.isFinite)) p[k] = d[k].slice();
      if (Number.isFinite(d.edge)) p.edge = d.edge;
      if (Number.isFinite(d.yaw)) p.yaw = d.yaw;
      any = true;
    }
    POSES[n] = p;
  }
  customPoses = any;
}
try { const saved = globalThis.localStorage && localStorage.getItem(POSES_KEY); if (saved) loadPoses(JSON.parse(saved)); } catch (e) { /* no saved poses */ }

function lerpPose(a, b, t) {
  if (t <= 0) return a;
  if (t >= 1) return b;
  const o = { edge: a.edge + (b.edge - a.edge) * t, yaw: a.yaw + (b.yaw - a.yaw) * t };
  for (const k of VEC_KEYS) o[k] = mix(a[k], b[k], t);
  return o;
}
const sstep = (e0, e1, v) => { const t = clamp((v - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };
// how far into a turn: neutral, through the light pose at half, to the deep pose
function turnPose(e) {
  const a = Math.abs(e), toe = e >= 0;
  const L = POSES[toe ? 'toeLight' : 'heelLight'], D = POSES[toe ? 'toeDeep' : 'heelDeep'];
  return a <= 0.5 ? lerpPose(POSES.neutral, L, a / 0.5) : lerpPose(L, D, Math.min(1, (a - 0.5) / 0.6));
}
// The legs and arms follow the turn as it happens. The spine, shoulders and head follow a
// slower reading of it, so in quick short turns the legs work under a quiet upper body.
export function blendPose(st) {
  const upper = turnPose(st.edge * (0.45 + 0.55 * sstep(0.4, 0.95, Math.abs(st.hold))));
  let P = { ...turnPose(st.edge), spine: upper.spine, neck: upper.neck, yaw: upper.yaw };
  P = lerpPose(P, POSES.landing, st.land || 0);
  P = lerpPose(P, POSES.stopped, st.stopped || 0);
  return lerpPose(P, POSES.air, st.air);
}
// which key pose a moment mostly is (the studio opens this one for editing)
export function dominantPose(st) {
  if (st.air > 0.5) return 'air';
  if ((st.stopped || 0) > 0.5) return 'stopped';
  if ((st.land || 0) > 0.5) return 'landing';
  const a = Math.abs(st.edge);
  if (a < 0.25) return 'neutral';
  return (st.edge > 0 ? 'toe' : 'heel') + (a < 0.8 ? 'Light' : 'Deep');
}

// Build the body from a pose. `o` gives the frame: board centre `bc`, scale `K`, the board's
// own axes (Fb nose, Tb toes, Nb up through the deck) and the body's (Fu, Tu, U).
// Limb lengths never change; whatever the pose asks for is pulled back to what a body can do.
export function solve(P, o) {
  const { bc, K, Fb, Tb, Nb, Fu, Tu, U } = o, B = BODY;
  const W = (v) => comb(bc, 1, Fu, K * v[0], Tu, K * v[1], U, K * v[2]);
  const Dv = (v) => norm(comb(Fu, v[0], Tu, v[1], U, v[2]));
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const keep = (d, axis, min) => { const c = dot(d, axis); return c >= min ? d : norm(add(d, axis, (min - c) * 1.6)); };
  const footF = comb(bc, 1, Fb, K * 0.25, Nb, K * 0.06);
  const footB = comb(bc, 1, Fb, K * -0.27, Nb, K * 0.06);
  // boots: heel to toe across the board at the stance angles
  const bootDir = (deg) => comb(Tb, Math.cos(deg * RAD), Fb, Math.sin(deg * RAD));
  const dF = bootDir(STANCE.front), dB = bootDir(STANCE.back);
  const bootF = [add(footF, dF, K * -0.12), add(footF, dF, K * 0.15)], bootB = [add(footB, dB, K * -0.12), add(footB, dB, K * 0.15)];
  // the hips sit where both legs can reach
  const legMax = K * (B.thigh + B.shin) * 0.985;
  let hip = W(P.pelvis), hipF, hipB;
  for (let n = 0; n < 3; n++) {
    hipF = add(hip, Fu, K * B.hipW); hipB = add(hip, Fu, -K * B.hipW);
    hip = add(hip, comb(reach(footF, hipF, legMax), 0.5, hipF, -0.5, reach(footB, hipB, legMax), 0.5, hipB, -0.5));
  }
  hipF = add(hip, Fu, K * B.hipW); hipB = add(hip, Fu, -K * B.hipW);
  // knees bend roughly the way the feet point, never backwards
  const kneeF = joint(hipF, footF, K * B.thigh, K * B.shin, keep(Dv(P.kneeF), dF, 0.2));
  const kneeB = joint(hipB, footB, K * B.thigh, K * B.shin, keep(Dv(P.kneeB), dB, 0.2));
  const D = keep(Dv(P.spine), U, 0.1);                       // the spine never points below level
  const chest = add(hip, D, K * B.torso);
  const y = P.yaw * RAD;
  const Sh0 = comb(Fu, Math.cos(y), Tu, -Math.sin(y));
  const Sh = norm(add(Sh0, D, -dot(Sh0, D)));                // back shoulder to front shoulder
  const shF = add(chest, Sh, K * B.shoulderW), shB = add(chest, Sh, -K * B.shoulderW);
  const Nk = keep(Dv(P.neck), D, 0.6);                       // the neck bends only so far from the spine
  const head = add(chest, Nk, K * B.neck);
  const armMax = K * (B.upperArm + B.forearm) * 0.985;
  let handF = reach(shF, W(P.handF), armMax), handB = reach(shB, W(P.handB), armMax);
  // a hand that comes down to the snow rests on it and leaves a line
  let touch = null;
  if (o.snow) {
    for (const hand of [handF, handB]) {
      const h = o.snow(hand);
      if (h < K * 0.06) {
        const up = K * 0.04 - h; hand[0] += o.N[0] * up; hand[1] += o.N[1] * up; hand[2] += o.N[2] * up;
        if (!touch) touch = { p: hand.slice(), w: clamp((K * 0.06 - h) / (K * 0.05), 0, 1) };
      }
    }
    handF = reach(shF, handF, armMax); handB = reach(shB, handB, armMax);
  }
  const elF = joint(shF, handF, K * B.upperArm, K * B.forearm, Dv(P.elF));
  const elB = joint(shB, handB, K * B.upperArm, K * B.forearm, Dv(P.elB));
  return { bootF, bootB, footF, footB, kneeF, kneeB, hip, hipF, hipB, chest, shF, shB, head, handF, handB, elF, elB, D: Nk, touch };
}

export function makePose() {
  return { edge: 0, skid: 0, lean: 0, crouch: 0.2, air: 0, slash: 0, drive: 0, hold: 0, float: 0.4, sink: 0.55, gx: 0, gy: 0, land: 0, stopped: 0 };
}

// lean: -1.25..1.25, positive = toeside (turning towards the rider's toes).
// A regular rider (left foot forward) has the toes on the right of the direction of travel as
// seen on screen, so a right turn is toeside. A goofy rider is the mirror image.
export function updatePose(pose, s, terrain, dt) {
  let lean = 0, crouch = 0.3, air = 0, slash = 0, sink = 0, edge = 0, skid = 0;
  if (s.mode === 'ground' || s.mode === 'stop') {
    const ld = Math.min(1.25, s.gl);
    const toe = (s.kap >= 0 ? -1 : 1) * toeSide(); // kap > 0 turns towards the world-left
    lean = toe * ld;
    slash = clamp(Math.max(s.excess / 0.4, (ld - 0.6) / 0.45), 0, 1);
    // The board turns because it is tipped on edge, so the tilt follows how hard the turn is
    // being asked for (not only the g-force): even a slow turn is ridden on the edge.
    edge = toe * Math.min(1.2, Math.max(ld, 0.9 * Math.min(1.3, s.load)));
    skid = (s.kap >= 0 ? 1 : -1) * clamp(s.excess / 0.5, 0, 1);
    // never straight-legged: an athletic flex at the edge change, sitting right down into the apex
    crouch = Math.min(1, 0.32 + 0.6 * Math.min(1, Math.max(ld, 0.7 * Math.min(1, s.load))) + 0.15 * slash + 1.3 * s.dig);
    sink = s.sink;
  } else if (s.mode === 'air' || s.mode === 'hop') {
    air = 1; crouch = 0.6;
  } else {
    sink = 0.62; // stopped: settled down into the snow
  }
  const k = 1 - Math.exp(-dt / 0.075), k2 = 1 - Math.exp(-dt / 0.1);
  pose.lean += (lean - pose.lean) * k;
  pose.crouch += (crouch - pose.crouch) * k2;
  pose.edge += (edge - pose.edge) * (1 - Math.exp(-dt / 0.09));
  pose.skid += (skid - pose.skid) * (1 - Math.exp(-dt / 0.22));
  pose.air += (air - pose.air) * k;
  pose.slash += (slash - pose.slash) * k;
  pose.drive += (clamp(lean, -1, 1) - pose.drive) * (1 - Math.exp(-dt / 0.04)); // the back hand leads the body into the turn
  pose.sink += (sink - pose.sink) * (1 - Math.exp(-dt / 0.09));
  if (s.mode === 'done') pose.float += (0 - pose.float) * (1 - Math.exp(-dt / 0.3));
  if (s.mode === 'ground' || s.mode === 'stop') pose.float += (Math.min(1, s.v / 8) - pose.float) * (1 - Math.exp(-dt / 0.3));
  // `hold` only builds in a turn that is held for a while; the upper body follows it (see blendPose)
  pose.hold += (clamp(lean, -1, 1) - pose.hold) * (1 - Math.exp(-dt / 0.42));
  const onSnow = s.mode === 'ground' || s.mode === 'stop';
  pose.land += ((onSnow ? clamp(s.dig / 0.3, 0, 1) : 0) - pose.land) * (1 - Math.exp(-dt / 0.07));
  pose.stopped += ((s.mode === 'done' ? 1 : 0) - pose.stopped) * (1 - Math.exp(-dt / 0.35));
  const g = terrain.gradient(s.x, s.y);
  const kg = 1 - Math.exp(-dt / 0.08);
  pose.gx += (g[0] - pose.gx) * kg; pose.gy += (g[1] - pose.gy) * kg;
}

function buildFigure(s, pose) {
  const flat = 1 - 0.6 * pose.air; // in the air the board levels out
  const gx = pose.gx * flat, gy = pose.gy * flat;
  // The board points where it is going. Only a real slash lets the tail wash out a little.
  const yaw = 0.2 * pose.skid * (1 - pose.air);
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const hx = s.hx * cy - s.hy * sy, hy = s.hx * sy + s.hy * cy;
  const F = norm([hx, hy, gx * hx + gy * hy]);             // along the board, nose first
  const sd = toeSide();
  const T = norm([hy * sd, -hx * sd, (gx * hy - gy * hx) * sd]);
  const N = norm([(T[1] * F[2] - T[2] * F[1]) * sd, (T[2] * F[0] - T[0] * F[2]) * sd, (T[0] * F[1] - T[1] * F[0]) * sd]);
  // the body stands between slope-normal and plumb
  const U = norm(comb(N, 0.55, [0, 0, 1], 0.45));
  const tu = T[0] * U[0] + T[1] * U[1] + T[2] * U[2];
  const Tu = norm(add(T, U, -tu));
  const Fu = [(U[1] * Tu[2] - U[2] * Tu[1]) * sd, (U[2] * Tu[0] - U[0] * Tu[2]) * sd, (U[0] * Tu[1] - U[1] * Tu[0]) * sd];

  const P = blendPose(pose);
  const air = pose.air, K = RIDER_SCALE;
  const surf = [s.x, s.y, s.z + s.lift];
  // The rider stands knee-deep in the trench they are cutting, but the board itself planes
  // up towards the surface as speed builds and settles back down when slow.
  // Banked onto its edge it rides up on its base, so through a turn the tilted board and the
  // legs driving it are in view.
  const relief = 1 - 0.8 * Math.min(1, Math.abs(pose.edge)) * (1 - air);
  const bd = pose.sink * (1 - 0.72 * pose.float) * (0.3 + 0.7 * relief);
  const base = add(surf, N, -K * bd);

  // board: tilted onto its edge as the pose asks, nose floating up
  const te = P.edge * RAD;
  const Tb = comb(T, Math.cos(te), N, -Math.sin(te));
  const Nb = comb(T, Math.sin(te), N, Math.cos(te));
  // going into a turn the weight is on the front foot; coming out it moves to the back foot
  const fore = clamp(3 * (Math.abs(pose.drive) - Math.abs(clamp(pose.lean, -1, 1))), -1, 1) * (1 - air);
  // The tail rides deep under the back foot and the nose is aimed at the surface: it breaks
  // out and planes as speed builds, and goes under when the rider is slow.
  const noseH = -0.24 + 0.54 * pose.float + 0.05 * Math.sin(s.stats.dist * 1.1 + 0.6);
  const pitchG = Math.asin(clamp((noseH + bd - 0.05 - 0.13) / 1.02, 0.05, 0.5));
  const pitch = pitchG * (1 - air) + 0.2 * air - 0.07 * fore; // the deeper it rides, the more the nose lifts
  const Fb = comb(F, Math.cos(pitch), Nb, Math.sin(pitch));
  // it rolls about its centre line: the inside edge cuts down into the snow and the outside
  // edge lifts clear, so the base shows on the outside of the turn
  const bc = add(base, N, K * (0.05 + 0.05 * Math.abs(Math.sin(te))));
  const board = [];
  for (const [al, bl] of BOARD) {
    const rocker = al > 0.45 ? 0.13 * ((al - 0.45) / 0.57) ** 2 : 0; // the nose curves up
    board.push(comb(bc, 1, Fb, K * al, Tb, K * bl, Nb, K * rocker));
  }
  const Pm = { ...P, pelvis: [P.pelvis[0] + 0.11 * fore, P.pelvis[1], P.pelvis[2]] };
  const snow = air < 0.5 ? (v) => (v[0] - surf[0]) * N[0] + (v[1] - surf[1]) * N[1] + (v[2] - surf[2]) * N[2] : null;
  const fig = solve(Pm, { bc, K, Fb, Tb, Nb, Fu, Tu, U, snow, N });
  return { ...fig, relief, Fb, Tb, F0: norm([hx, hy, 0]), T0: norm([hy * sd, -hx * sd, 0]), legCut: K * (pose.sink - bd) * (1 - air) * relief, F, surf, bc, board };
}

// the outline of the board in its own frame, for the studio's editor
export function boardOutline(o) {
  return BOARD.map(([al, bl]) => comb(o.bc, 1, o.Fb, o.K * al, o.Tb, o.K * bl, o.Nb, o.K * (al > 0.45 ? 0.13 * ((al - 0.45) / 0.57) ** 2 : 0)));
}

// Only what stands above the snow is drawn: above(v) is a point's height over the surface,
// and every limb and the board are cut where they go under.
export function paint(ctx, fig, map, unit, colour, accent, above, aboveLeg, baseColour) {
  const P = (v) => map(v);
  const line = (pts, w, above0 = above) => {
    const above = above0;
    ctx.lineWidth = w * unit;
    ctx.beginPath();
    for (let i = 1; i < pts.length; i++) {
      let a = pts[i - 1], b = pts[i];
      const ha = above(a), hb = above(b);
      if (ha < 0 && hb < 0) continue;
      if (ha < 0) a = mix(a, b, ha / (ha - hb)); else if (hb < 0) b = mix(a, b, ha / (ha - hb));
      const qa = P(a), qb = P(b);
      ctx.moveTo(qa[0], qa[1]); ctx.lineTo(qb[0], qb[1]);
    }
    ctx.stroke();
  };
  const dot = (v, r, ab = above) => { if (ab(v) < 0) return; const q = P(v); ctx.beginPath(); ctx.arc(q[0], q[1], r * unit, 0, 6.2832); ctx.fill(); };
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.strokeStyle = colour; ctx.fillStyle = colour;
  const poly = [];
  for (let i = 0; i < fig.board.length; i++) {
    const a = fig.board[i], b = fig.board[(i + 1) % fig.board.length];
    const ha = above(a), hb = above(b);
    if (ha >= 0) poly.push(a);
    if ((ha < 0) !== (hb < 0)) poly.push(mix(a, b, ha / (ha - hb)));
  }
  if (poly.length > 2) {
    ctx.beginPath();
    poly.forEach((v, i) => { const q = P(v); if (i) ctx.lineTo(q[0], q[1]); else ctx.moveTo(q[0], q[1]); });
    ctx.closePath();
    if (baseColour) { // seen from underneath, the base is a paler wash than the deck
      const o = P(fig.bc), wind = (f, t) => { const a = P(add(fig.bc, f)), b = P(add(fig.bc, t)); return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]); };
      if (wind(fig.Fb, fig.Tb) * wind(fig.F0, fig.T0) < 0) ctx.fillStyle = baseColour;
    }
    ctx.fill(); ctx.fillStyle = colour;
    ctx.lineWidth = 0.035 * unit; ctx.stroke();
  }
  line(fig.bootB, 0.15, aboveLeg); line(fig.bootF, 0.15, aboveLeg);
  // thighs heavier than shins, a pelvis between the hip joints, a torso that widens to the shoulders
  line([fig.footB, fig.kneeB], 0.15, aboveLeg); line([fig.kneeB, fig.hipB], 0.19, aboveLeg);
  line([fig.footF, fig.kneeF], 0.15, aboveLeg); line([fig.kneeF, fig.hipF], 0.19, aboveLeg);
  line([fig.hipB, fig.hipF], 0.22);
  line([fig.hip, mix(fig.hip, fig.chest, 0.55)], 0.27);
  line([mix(fig.hip, fig.chest, 0.5), mix(fig.hip, fig.chest, 0.92)], 0.3);
  line([fig.shB, fig.shF], 0.17);
  line([fig.shB, fig.elB], 0.11); line([fig.elB, fig.handB], 0.09);
  line([fig.shF, fig.elF], 0.11); line([fig.elF, fig.handF], 0.09);
  dot(fig.handB, 0.07); dot(fig.handF, 0.07);
  line([fig.chest, fig.head], 0.13);
  dot(fig.head, BODY.head);
  if (accent) { // a red band on the hat: the one spot of colour on the page
    const top = add(fig.head, fig.D, RIDER_SCALE * 0.075);
    ctx.fillStyle = accent; dot(top, 0.07);
  }
}

// opts.xray draws the whole figure, including what is under the snow (for the studio)
export function drawRider(ctx, view, terrain, s, pose, opts = {}) {
  pose.touch = null;
  if (!view.visible(view.project(s.x, s.y, s.z + 0.9))) return; // hidden behind a rise
  const fig = buildFigure(s, pose);
  pose.touch = fig.touch; // where a hand is brushing the snow, for the trail it leaves
  const unit = view.S * RIDER_SCALE;
  // cast shadow: the same figure laid flat on the snow, thrown towards screen-right
  const gz = terrain.height(s.x, s.y), lx = view.right[0], ly = view.right[1];
  const shadow = (v) => {
    const h = Math.max(0, v[2] - gz) * 0.8;
    const x = v[0] + lx * h, y = v[1] + ly * h;
    return view.project(x, y, terrain.height(x, y) + 0.02);
  };
  // the snow surface under the rider, as a plane
  const n = norm([-pose.gx, -pose.gy, 1]);
  const above = opts.xray ? () => 1 : (v) => (v[0] - s.x) * n[0] + (v[1] - s.y) * n[1] + (v[2] - gz) * n[2];
  ctx.save();
  ctx.globalCompositeOperation = 'darken';
  const aboveLeg = opts.xray ? above : (v) => above(v) - fig.legCut; // the legs are hidden to the depth of the trench
  paint(ctx, fig, shadow, unit, SHADOW_CSS, null, above, aboveLeg);
  ctx.restore();
  ctx.globalAlpha = 1;
  paint(ctx, fig, (v) => view.project(v[0], v[1], v[2]), unit, INK_CSS, RED_CSS, above, aboveLeg, BASE_CSS);
  // snow piled against the legs on the camera's side, so the rider sits in it, not on it
  const depth = pose.sink * (1 - pose.air);
  if (depth > 0.06 && !opts.xray) {
    const cx = -view.right[1], cy = view.right[0]; // towards the camera, on the ground
    // where the legs come up through the surface (a leaning rider surfaces beside the board)
    const hb = aboveLeg(fig.bc), hh = aboveLeg(fig.hip);
    const up = hb < 0 && hh > 0 ? mix(fig.bc, fig.hip, hb / (hb - hh)) : fig.bc;
    ctx.fillStyle = WHITE_CSS;
    for (let i = 0; i < 7; i++) {
      const t = -0.62 + 0.19 * i + 0.03 * Math.sin(i * 12.9 + s.t * 9);
      const off = 0.1 + 0.05 * Math.sin(i * 7.3 + s.t * 6);
      const x = up[0] + fig.F[0] * RIDER_SCALE * t * 0.8 + cx * off, y = up[1] + fig.F[1] * RIDER_SCALE * t * 0.8 + cy * off;
      const q = view.project(x, y, terrain.height(x, y) + fig.legCut * 0.6);
      const r = unit * fig.relief * Math.min(0.2, 0.05 + 0.3 * depth) * (0.7 + 0.3 * Math.sin(i * 4.1 + 1)) * (i > 4 ? 0.6 : 1);
      ctx.globalAlpha = 0.92;
      ctx.beginPath(); ctx.ellipse(q[0], q[1] + r * 0.25, r * 1.5, r, 0, 0, 6.2832); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
}
