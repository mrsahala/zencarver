// Terrain: a single mountain face as a height function z(x, y).
// x = across the face (m), y = distance downhill from the summit (m), z = height (m, summit = 0).

export const WORLD_W = 18; // metres of face visible across the screen
export const WORLD_L = 105; // metres of slope visible top to bottom, roughly

export function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function makeNoise(seed) {
  const rnd = mulberry32(seed * 7919 + 13);
  const N = 256;
  const tab = new Float32Array(N * N);
  for (let i = 0; i < tab.length; i++) tab[i] = rnd() * 2 - 1;
  function n2(x, y) {
    const xi = Math.floor(x), yi = Math.floor(y);
    const fx = x - xi, fy = y - yi;
    const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
    const x0 = xi & 255, x1 = (xi + 1) & 255;
    const y0 = (yi & 255) * N, y1 = ((yi + 1) & 255) * N;
    const a = tab[y0 + x0], b = tab[y0 + x1], c = tab[y1 + x0], d = tab[y1 + x1];
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }
  function fbm(x, y) {
    return n2(x, y) * 0.55 + n2(x * 2.1 + 31, y * 2.1 + 17) * 0.3 + n2(x * 4.3 + 71, y * 4.3 + 53) * 0.15;
  }
  return { n2, fbm };
}

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const sstep = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

export const SCENES = ['ridge', 'glade', 'rollers', 'pillows'];
export const sceneOf = (seed) => SCENES[(((seed + 1) % 4) + 4) % 4];

// Each mountain is one small scene, about 18 m across. The kind of scene sets its character:
//   ridge   - a spine and bowl under a crest that sits against the sky, one rock step
//   glade   - a moderate slope through scattered pines, no sky
//   rollers - a low-angle field of soft rolls
//   pillows - a steeper field of snow-capped boulders with rock showing under each lip
export function makeTerrain(seed, kind = sceneOf(seed)) {
  const rnd = mulberry32(seed);
  const noise = makeNoise(seed);
  const R = (a, b) => a + (b - a) * rnd();
  const ridged = kind === 'ridge';

  const side = rnd() < 0.5 ? -1 : 1;
  const tilt = -side * R(0.02, 0.05);
  const rs = side * R(0.08, 0.18);
  const ridgeY = (x) => rs * x + 0.7 * noise.n2(x * 0.2 + 11, 3.7);
  const SL = kind === 'ridge' ? R(0.37, 0.43) : kind === 'glade' ? R(0.3, 0.36) : kind === 'rollers' ? R(0.2, 0.25) : R(0.4, 0.46);
  const focus = { x: 0, y: 14.5 };

  // features are laid out as the painting sees them: uu = metres across the picture,
  // w = metres into it (the default view stands 32 degrees off the fall line)
  const CY = Math.cos(0.5585), SY = Math.sin(0.5585);
  const cam = (uu, w) => [focus.x + uu * CY - w * side * SY, focus.y - uu * side * SY - w * CY];
  function spots(n, u0, u1, w0, w1, minD, taken = []) {
    const out = [];
    let guard = 0;
    while (out.length < n && guard++ < 400) {
      const q = cam(R(u0, u1), R(w0, w1));
      let ok = true;
      for (const o of out) if (Math.hypot(o[0] - q[0], o[1] - q[1]) < minD) { ok = false; break; }
      for (const o of taken) if (Math.hypot(o.xc - q[0], o.yc - q[1]) < minD) { ok = false; break; }
      if (ok) out.push(q);
    }
    return out;
  }

  let spine = null, bowl = null;
  const rollers = [], cliffs = [], pillows = [];
  const roller = (x, y, big = 1) => rollers.push({ yc: y, xc: x, sx: R(1.5, 2.1) * big, sy: R(1.6, 2.1), h: R(0.7, 1.1), wob: R(-0.1, 0.1) });
  const pillow = (x, y) => pillows.push({ xc: x, yc: y, sx: R(1.6, 2.6), su: R(2.4, 3.2), sd: R(0.85, 1.2), h: R(0.65, 1.15) });

  if (ridged) {
    spine = { x0: -side * R(3.8, 4.8), m: R(-0.04, 0.04), s: 1.5, h: R(0.9, 1.3) };
    bowl = { x0: spine.x0 + side * R(3.0, 3.6), s: 1.7, d: R(0.45, 0.7) };
    roller(side * R(1.5, 3.2), R(11.5, 14));
    roller(-side * R(0.5, 2.5), R(18.5, 21));
    roller(side * R(0.5, 3.5), R(26, 29));
    cliffs.push({ y0: R(8, 9.5), xc: side * R(2.4, 3.2), hw: R(2.2, 2.9), h: R(1.3, 1.8), slant: -side * R(0.05, 0.25), ph: R(0, 6) });
  } else if (kind === 'glade') {
    for (const q of spots(4, -8, 8, -10, 24, 6)) roller(q[0], q[1], R(1, 1.5));
    for (const q of spots(2, -7, 7, -4, 20, 5, rollers)) pillow(q[0], q[1]);
  } else if (kind === 'rollers') {
    for (const q of spots(11, -10, 10, -13, 30, 4.2)) {
      roller(q[0], q[1], R(1, 2));
      const o = rollers[rollers.length - 1];
      o.h = R(0.65, 1.15); o.sy = R(1.3, 1.8);
    }
  } else {
    for (const q of spots(12, -9.5, 9.5, -11, 26, 3.6)) pillow(q[0], q[1]);
    for (const q of spots(2, -8, 8, -8, 22, 4.5, pillows)) roller(q[0], q[1]);
  }

  function height(x, y) {
    let z;
    if (ridged) {
      const yy0 = y - ridgeY(x);
      const r = yy0 < 0 ? -yy0 * 3 : yy0;
      z = -(SL * r + 2.2 * (1 - Math.exp(-r / 13))) + tilt * x;
      z += 0.16 * noise.fbm(x * 0.13 + 3.3, y * 0.13 + 8.1) * sstep(1, 5, r);
      const bdx = x - bowl.x0;
      z -= bowl.d * Math.exp(-(bdx * bdx) / (2 * bowl.s * bowl.s)) * sstep(2, 8, y) * (1 - sstep(19, 29, y));
      const sdx = x - (spine.x0 + spine.m * (y - 14));
      z += spine.h * Math.exp(-(sdx * sdx) / (2 * spine.s * spine.s)) * sstep(1, 7, y) * (1 - sstep(21, 31, y));
      // the far edge of the face rolls over, so it has a profile against the sky
      const ad = -side * x - 6.4;
      if (ad > 0) z -= 0.13 * ad * ad;
    } else {
      // an open slope that carries on above and below the picture, with broad swells
      z = -SL * y + tilt * x + 0.8 * noise.fbm(x * 0.05 + 3.3, y * 0.05 + 8.1) + 0.16 * noise.fbm(x * 0.13 + 3.3, y * 0.13 + 8.1);
    }
    for (let i = 0; i < rollers.length; i++) {
      const o = rollers[i];
      const dx = x - o.xc;
      const dy = y - (o.yc + o.wob * dx);
      const e = (dx * dx) / (2 * o.sx * o.sx) + (dy * dy) / (2 * o.sy * o.sy);
      if (e < 12) z += o.h * Math.exp(-e);
    }
    // pillows: a boulder under the snow. A round dome that merges into the slope above it
    // and ends in a sudden rounded lip below
    for (let i = 0; i < pillows.length; i++) {
      const o = pillows[i];
      const nx = (x - o.xc) / o.sx;
      if (nx >= 1 || nx <= -1) continue;
      const dy = y - o.yc;
      const ny = dy < 0 ? dy / o.su : dy / o.sd;
      const rho = Math.sqrt(nx * nx + ny * ny);
      if (rho >= 1) continue;
      z += o.h * (1 - sstep(dy < 0 ? 0.15 : 0.55 - 0.4 * Math.min(1, -ny * 0 + nx * nx), 1, rho));
    }
    for (let i = 0; i < cliffs.length; i++) {
      const c = cliffs[i];
      const dx = x - c.xc;
      const ax = dx < 0 ? -dx : dx;
      if (ax >= c.hw) continue;
      const win = 1 - sstep(c.hw - 1.7, c.hw, ax);
      const yc = c.y0 + c.slant * dx + 0.45 * Math.sin(dx * 0.9 + c.ph);
      const u = clamp((y - yc) / 0.7 + 0.5, 0, 1);
      const s = u * u * (3 - 2 * u);
      const above = y < yc ? Math.exp((y - yc) / 5) : 1;
      const below = y > yc ? Math.exp(-(y - yc) / 7) : 1;
      z += 0.5 * c.h * win * ((1 - s) * above - s * below);
    }
    return z;
  }

  function gradient(x, y) {
    const e = 0.2;
    return [
      (height(x + e, y) - height(x - e, y)) / (2 * e),
      (height(x, y + e) - height(x, y - e)) / (2 * e),
    ];
  }

  const trees = [];
  function plant(x, y, h, minD) {
    const g = gradient(x, y);
    if (Math.hypot(g[0], g[1]) > 0.85) return false;
    for (const t of trees) if (Math.hypot(t.x - x, t.y - y) < minD) return false;
    trees.push({ x, y, h, shake: 0 });
    return true;
  }
  function group(cx, cy, n, h0, h1, sx, sy) {
    let guard = 0, made = 0;
    while (made < n && guard++ < 200) {
      if (plant(cx + (rnd() + rnd() - 1) * sx, cy + (rnd() + rnd() - 1) * sy, R(h0, h1), 1.5)) made++;
    }
  }
  // scattered through the picture, in clumps with clearings between, where keep() allows
  function scatter(n, u0, u1, w0, w1, h0, h1, minD, keep) {
    let guard = 0, made = 0;
    while (made < n && guard++ < 900) {
      const uu = R(u0, u1), w = R(w0, w1);
      if (keep && !keep(uu, w)) continue;
      const q = cam(uu, w);
      if (plant(q[0], q[1], R(h0, h1), minD)) made++;
    }
  }
  if (ridged) {
    group(side * R(11.6, 12.8), R(21.5, 25), 2, 5.5, 7.5, 0.8, 1.6);   // framing pair, near bottom corner
    group(-side * R(8.4, 9.4), R(11, 15), 1, 6, 7.5, 0.4, 1);      // one beyond the far crest
  } else if (kind === 'glade') {
    const ph = R(0, 6), amp = R(2, 3.5);
    const lane = (w) => amp * Math.sin(w * 0.16 + ph);           // one winding clearing to ride
    const clump = (uu, w) => Math.abs(uu - lane(w)) > 2.3 && noise.n2(uu * 0.16 + 40, w * 0.16 + 9) > -0.3;
    scatter(Math.round(R(20, 26)), -11, 11, -17, 31, 3.6, 7.2, 2.3, clump);
  } else if (kind === 'rollers') {
    scatter(Math.round(R(3, 5)), -11, 11, 14, 31, 4.5, 7, 3);       // a far stand
    scatter(Math.round(R(2, 3)), -10.5, 10.5, -14, 8, 4.5, 7.5, 5, (uu) => Math.abs(uu) > 5);
  } else {
    scatter(Math.round(R(3, 5)), -11, 11, 10, 30, 4.5, 7, 3, (uu) => Math.abs(uu) > 3);
    scatter(Math.round(R(1, 2)), -10.5, 10.5, -13, 2, 5.5, 7.5, 5, (uu) => Math.abs(uu) > 7.5);
  }
  trees.sort((a, b) => a.y - b.y);

  return { seed, kind, side, focus, height, gradient, noise, trees, cliffs, rollers, pillows, slope: SL, shade: kind === 'rollers' ? 2 : 1, far: ridged ? 46 : kind === 'rollers' ? 62 : 52 };
}
