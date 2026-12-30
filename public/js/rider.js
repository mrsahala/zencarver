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

export function makePose() {
  return { edge: 0, skid: 0, lean: 0, crouch: 0.2, air: 0, slash: 0, drive: 0, hold: 0, float: 0.4, fx: null, fy: 0, sink: 0.55, gx: 0, gy: 0 };
}

// lean: -1.25..1.25, positive = toeside (turning towards the rider's toes)
export function updatePose(pose, s, terrain, dt) {
  let lean = 0, crouch = 0.3, air = 0, slash = 0, sink = 0, edge = 0, skid = 0;
  if (s.mode === 'ground' || s.mode === 'stop') {
    const ld = Math.min(1.25, s.gl);
    lean = (s.kap >= 0 ? 1 : -1) * ld;
    slash = clamp(Math.max(s.excess / 0.4, (ld - 0.6) / 0.45), 0, 1);
    // The board turns because it is tipped on edge, so the tilt follows how hard the turn is
    // being asked for (not only the g-force): even a slow turn is ridden on the edge.
    edge = (s.kap >= 0 ? 1 : -1) * Math.min(1.2, Math.max(ld, 0.9 * Math.min(1.3, s.load)));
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
  // The upper body is quiet: it reads the turn slowly. `hold` only builds in a turn that is
  // held for a while, and the chest faces a slow average of where the board has been heading,
  // so in quick short turns the legs work under shoulders that barely move.
  pose.hold += (clamp(lean, -1, 1) - pose.hold) * (1 - Math.exp(-dt / 0.42));
  if (pose.fx === null) { pose.fx = s.hx; pose.fy = s.hy; }
  const kf = 1 - Math.exp(-dt / 0.65);
  pose.fx += (s.hx - pose.fx) * kf; pose.fy += (s.hy - pose.fy) * kf;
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
  const T = norm([-hy, hx, gx * -hy + gy * hx]);           // towards the toes
  const N = norm([F[1] * T[2] - F[2] * T[1], F[2] * T[0] - F[0] * T[2], F[0] * T[1] - F[1] * T[0]]);
  const U = norm(comb(N, 0.55, [0, 0, 1], 0.45));          // the body stands between slope-normal and plumb

  const lean = clamp(pose.lean, -1.25, 1.25), cr = pose.crouch, air = pose.air;
  const toe = Math.max(0, lean), heel = Math.max(0, -lean);
  const K = RIDER_SCALE;
  const surf = [s.x, s.y, s.z + s.lift];
  // The rider stands knee-deep in the trench they are cutting, but the board itself planes
  // up towards the surface as speed builds and settles back down when slow.
  // Banked onto its edge it rides up on its base, so through a turn the tilted board and the
  // legs driving it are in view.
  const relief = 1 - 0.8 * Math.min(1, Math.abs(pose.edge)) * (1 - pose.air);
  const bd = pose.sink * (1 - 0.72 * pose.float) * (0.3 + 0.7 * relief);
  const base = add(surf, N, -K * bd);

  // board: tilted onto its edge, nose floating up
  const te = clamp(pose.edge, -1.2, 1.2) * 0.95 * (1 - 0.7 * air); // up to about 65 degrees in a hard carve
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
  // The rider's weight takes the inside line and the board swoops round the outside of it,
  // crossing back under the body at each edge change.
  const swing = -0.3 * Math.sin(clamp(pose.lean, -1, 1) * 0.75) * (1 - air);
  const bc = comb(base, 1, N, K * (0.05 + 0.05 * Math.abs(Math.sin(te))), T, K * swing);
  const board = [];
  for (const [al, bl] of BOARD) {
    const rocker = al > 0.45 ? 0.13 * ((al - 0.45) / 0.57) ** 2 : 0; // the nose curves up
    board.push(comb(bc, 1, Fb, K * al, Tb, K * bl, Nb, K * rocker));
  }
  const footF = comb(bc, 1, Fb, K * 0.25, Nb, K * 0.06);
  const footB = comb(bc, 1, Fb, K * -0.27, Nb, K * 0.06);

  // body axis leans to the inside of the turn
  // toeside the rider lays right over; heelside they sit back into it (reference/08-carve-sequence.jpg)
  // a deep, held turn lays the rider further over, even if that buries part of the body
  const deepT = clamp((pose.hold - 0.4) / 0.55, 0, 1), deepH = clamp((-pose.hold - 0.4) / 0.55, 0, 1);
  const phi = (Math.min(1, toe) * (0.7 + 0.22 * deepT) - Math.min(1, heel) * (0.52 + 0.16 * deepH)) * (1 + 0.1 * pose.slash);
  const A = comb(U, Math.cos(phi), T, Math.sin(phi));
  const Pp = comb(T, Math.cos(phi), U, -Math.sin(phi));    // towards the toes, square to the body
  const legCr = cr * (1 - 0.25 * Math.min(1, toe)); // toeside the legs stay long, heelside they fold
  const hipH = 0.84 - 0.5 * legCr + 0.08 * pose.sink * legCr; // buried legs can't fold as far
  const hip = comb(bc, 1, A, K * hipH, Pp, K * (0.12 * Math.min(1, toe) * cr - 0.3 * Math.min(1, heel) * cr), F, K * (-0.03 + 0.11 * fore));
  const kneeOut = 0.16 + 0.42 * cr; // the knees drive forward over the toe edge
  // forward stance angles: both knees point down the board
  const kneeF = comb(mix(footF, hip, 0.5), 1, Pp, K * kneeOut * 0.8, F, K * 0.16);
  const kneeB = comb(mix(footB, hip, 0.5), 1, Pp, K * kneeOut * 0.8, F, K * 0.12);

  // --- upper body: separated from the legs. The legs tip and steer the board; the torso stays
  // closer to upright, faces a steady direction, and the arms rest in front of it. Only a turn
  // that is held (a long carve) brings the big shapes from the reference photos.
  const sstep = (e0, e1, v) => { const t = clamp((v - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };
  const gT = sstep(0.4, 0.95, pose.hold), gH = sstep(0.4, 0.95, -pose.hold);
  const phiT = phi * (0.45 + 0.55 * Math.max(gT, gH)) * (phi < 0 ? 0.65 : 1); // heelside the torso stays up over the seat
  const At = comb(U, Math.cos(phiT), T, Math.sin(phiT));
  const Pt = comb(T, Math.cos(phiT), U, -Math.sin(phiT));
  const bend = 0.08 + (0.3 + 0.25 * gH + 0.05 * gT) * cr + 0.15 * pose.slash;
  const D = norm(comb(At, 1, Pt, bend, F, 0.1));
  const chest = add(hip, D, K * 0.5);

  // where the chest faces: a slow average of the heading, pulled towards the fall line,
  // as far round as the hips allow over the board
  let qx = pose.fx === null ? s.hx : pose.fx, qy = pose.fx === null ? s.hy : pose.fy;
  const gl = Math.hypot(pose.gx, pose.gy);
  if (gl > 0.05) { qx = 0.65 * qx - 0.35 * pose.gx / gl; qy = 0.65 * qy - 0.35 * pose.gy / gl; }
  let open = Math.atan2(qx * F[0] + qy * F[1], qx * T[0] + qy * T[1]);
  open = open < -Math.PI / 2 ? 1.9 : clamp(open, 0.2, 1.9);
  const Sh = comb(F, Math.cos(open), Pt, -Math.sin(open));  // back shoulder to front shoulder
  const C = comb(F, Math.sin(open), Pt, Math.cos(open));    // the way the chest faces
  const shF = add(chest, Sh, K * 0.17);
  const shB = add(chest, Sh, K * -0.17);
  const head = comb(chest, 1, D, K * 0.24, C, K * 0.07);

  // arms at rest: both hands low, a little ahead of the body
  let handF = comb(shF, 1, Sh, K * 0.3, C, K * 0.22, At, K * -0.2);
  let handB = comb(shB, 1, Sh, K * -0.24, C, K * 0.22, At, K * -0.22);
  // held heelside carve: front arm out ahead, back hand down to the snow behind (references 13, 15)
  const aT = sstep(0.18, 0.7, toe) * (1 - air), aH = sstep(0.18, 0.7, heel) * (1 - air); // the arms work with every turn, not only held ones
  handF = mix(handF, comb(shF, 1, Sh, K * 0.5, C, K * 0.14, At, K * -0.12), aH); // heelside: front arm reaches out down the hill
  // held toeside carve: front hand skims the snow, back arm trails high (reference 08)
  handB = mix(handB, comb(shB, 1, Sh, K * -0.42, At, K * 0.2, C, K * -0.04), 0.9 * aT); // toeside: the outside arm lifts away behind
  // Banked right over, the inside hand reaches ahead and down until the fingers brush the snow:
  // the front hand on a toeside turn, the back hand beside the hip on a heelside one.
  let touch = null;
  const brush = (sh, hand, fwd, side, amt) => {
    if (amt <= 0) return hand;
    const h = (sh[0] - surf[0]) * N[0] + (sh[1] - surf[1]) * N[1] + (sh[2] - surf[2]) * N[2];
    let tg = comb(sh, 1, N, -h + K * 0.04, F, K * fwd, T, K * side);
    const d = Math.hypot(tg[0] - sh[0], tg[1] - sh[1], tg[2] - sh[2]), max = K * 0.8;
    if (d > max) tg = mix(sh, tg, max / d); // not low enough yet: the arm reaches but does not touch
    else if (amt > 0.8) touch = { p: tg, w: (amt - 0.8) / 0.2 };
    return mix(hand, tg, amt);
  };
  handF = brush(shF, handF, 0.42, 0.34, aT);
  handB = brush(shB, handB, 0.08, -0.42, aH);
  handF = mix(handF, comb(shF, 1, C, K * 0.3, At, K * 0.16, Sh, K * 0.16), air);
  handB = mix(handB, comb(shB, 1, C, K * 0.3, At, K * 0.14, Sh, K * -0.1), air);
  const elF = comb(mix(shF, handF, 0.5), 1, At, K * -0.06);
  const elB = comb(mix(shB, handB, 0.5), 1, At, K * -0.06, Sh, K * -0.05);

  // on edge the board banks up out of the trench, so the legs and the base show in a turn
  return { touch, relief, Fb, Tb, F0: norm([hx, hy, 0]), T0: norm([-hy, hx, 0]), legCut: K * (pose.sink - bd) * (1 - air) * relief, F, surf, bc, board, footF, footB, kneeF, kneeB, hip, chest, shF, shB, head, handF, handB, elF, elB, D };
}

// Only what stands above the snow is drawn: above(v) is a point's height over the surface,
// and every limb and the board are cut where they go under.
function paint(ctx, fig, map, unit, colour, accent, above, aboveLeg, baseColour) {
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
  dot(fig.footB, 0.1, aboveLeg); dot(fig.footF, 0.1, aboveLeg);
  line([fig.footB, fig.kneeB, fig.hip], 0.17, aboveLeg);
  line([fig.footF, fig.kneeF, fig.hip], 0.17, aboveLeg);
  line([fig.hip, fig.chest], 0.31);
  line([fig.shB, fig.shF], 0.2);
  line([fig.shB, fig.elB, fig.handB], 0.105);
  line([fig.shF, fig.elF, fig.handF], 0.105);
  dot(fig.handB, 0.085); dot(fig.handF, 0.085);
  line([fig.chest, fig.head], 0.16);
  dot(fig.head, 0.135);
  if (accent) { // a red band on the hat: the one spot of colour on the page
    const top = add(fig.head, fig.D, RIDER_SCALE * 0.09);
    ctx.fillStyle = accent; dot(top, 0.075);
  }
}

export function drawRider(ctx, view, terrain, s, pose) {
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
  const above = (v) => (v[0] - s.x) * n[0] + (v[1] - s.y) * n[1] + (v[2] - gz) * n[2];
  ctx.save();
  ctx.globalCompositeOperation = 'darken';
  const aboveLeg = (v) => above(v) - fig.legCut; // the legs are hidden to the depth of the trench
  paint(ctx, fig, shadow, unit, SHADOW_CSS, null, above, aboveLeg);
  ctx.restore();
  ctx.globalAlpha = 1;
  paint(ctx, fig, (v) => view.project(v[0], v[1], v[2]), unit, INK_CSS, RED_CSS, above, aboveLeg, BASE_CSS);
  // snow piled against the legs on the camera's side, so the rider sits in it, not on it
  const depth = pose.sink * (1 - pose.air);
  if (depth > 0.06) {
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
