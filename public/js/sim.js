// Rider simulation: follows a drawn path over the terrain with powder physics.
// Pure logic, no rendering, so it can run headless in tests.

export const P = {
  G: 9.81,
  V0: 4.5,          // drop-in speed (m/s)
  GAIN: 1.7,        // the fall line pulls harder than life, so speed comes back fast
  MU: 0.05,         // base powder drag as a fraction of g
  KD: 0.028,        // speed-squared drag
  CT: 0.06,         // drag per unit of lateral acceleration in a clean turn
  A_LAT: 17,        // lateral acceleration (m/s2) of the tightest clean turn
  RMIN: 2.6,        // tightest clean turn radius at low speed (m): the board carves an arc, it does not pivot
  SLASH_MAX: 1.5,   // slash can turn this many times tighter than clean
  SLASH_DRAG: 5,    // extra drag (m/s2) per unit of excess load in a slash
  EDGE_T: 0.34,     // time to roll from flat onto a full edge (s)
  CORNER: 1.5,      // heading change (rad) within 2 m of line that counts as a corner
  JUMP_ANGLE: 1.25, // heading error (rad) that forces a jump turn
  JUMP_LOAD: 6.5,   // requested load that forces a jump turn if sustained
  JUMP_HOLD: 0.16,  // seconds of that load before the jump turn
  JUMP_KEEP: 0.6,   // fraction of speed kept after a jump turn
  HOP_T: 0.3,       // jump turn air time (s)
  LAND_LOSS: 0.14,  // speed lost per m/s of landing impact (the rest goes as the rider ploughs out)
  DIG_DRAG: 9,      // drag (m/s2) per unit of landing dig while the rider is buried
  DIG_T: 0.45,      // time for the rider to float back up after a landing (s)
  LIFT: 1.5,        // how much the ground must fall away (in g) to take off
  TREE_R: 0.7,      // tree trunk collision radius (m)
};
export const DS = 0.5; // spacing of points along the line (m)

// Resample to DS spacing in plan and smooth out finger jitter.
export function buildPath(pts) {
  if (pts.length < 2) return [];
  const out = [{ x: pts[0].x, y: pts[0].y }];
  let px = pts[0].x, py = pts[0].y, carry = 0;
  for (let i = 1; i < pts.length; i++) {
    let dx = pts[i].x - px, dy = pts[i].y - py;
    let d = Math.hypot(dx, dy);
    while (carry + d >= DS) {
      const t = (DS - carry) / d;
      px += dx * t; py += dy * t;
      out.push({ x: px, y: py });
      dx = pts[i].x - px; dy = pts[i].y - py;
      d = Math.hypot(dx, dy);
      carry = 0;
    }
    carry += d; px = pts[i].x; py = pts[i].y;
  }
  // heading change across 2 m of line, measured before smoothing: a corner, whatever the speed
  const turn = out.map((b, i) => {
    const a = out[Math.max(0, i - 2)], c = out[Math.min(out.length - 1, i + 2)];
    const cr = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    return Math.abs(Math.atan2(cr, (b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y)));
  });
  for (let i = 0; i < out.length; i++) out[i].turn = turn[i];
  for (let pass = 0; pass < 1; pass++) {
    const src = out.map((p) => ({ x: p.x, y: p.y }));
    for (let i = 1; i < out.length - 1; i++) {
      let sx = 0, sy = 0, n = 0;
      for (let k = -2; k <= 2; k++) {
        const j = i + k;
        if (j < 0 || j >= src.length) continue;
        sx += src[j].x; sy += src[j].y; n++;
      }
      out[i].x = sx / n; out[i].y = sy / n;
    }
  }
  // signed curvature of the line itself, so sharp corners are seen before the rider cuts them
  for (let i = 0; i < out.length; i++) {
    const a = out[Math.max(0, i - 2)], b = out[i], c = out[Math.min(out.length - 1, i + 2)];
    const cr = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    const d = Math.hypot(b.x - a.x, b.y - a.y) * Math.hypot(c.x - b.x, c.y - b.y) * Math.hypot(c.x - a.x, c.y - a.y);
    out[i].k = d > 1e-6 ? (2 * cr) / d : 0;
  }
  return out;
}

export function createRun(terrain, path, inFrame) {
  const H = terrain.height;
  const n = path.length;
  const look = path[Math.min(6, n - 1)];
  let hx = look.x - path[0].x, hy = look.y - path[0].y;
  const hl = Math.hypot(hx, hy) || 1;
  const s = {
    x: path[0].x, y: path[0].y, z: H(path[0].x, path[0].y), lift: 0,
    hx: hx / hl, hy: hy / hl,
    v: P.V0, kap: 0, load: 0, excess: 0, gl: 0,
    sink: 0.55, dig: 0, nG: 1, // how deep the board rides in the snow, and the extra from a landing (rider heights)
    cornerDone: -1,
    mode: 'ground', // ground | air | hop | stop | done
    vel: [0, 0, 0], airT: 0, hopT: 0, cool: 0, overT: 0, bogT: 0, treeCool: 0,
    i: 0, t: 0, endReason: '',
    stats: { clean: 0, slash: 0, air: 0, hops: 0, slashes: 0, drops: 0, trees: 0, top: 0, dist: 0 },
    wasSlash: false,
  };

  function advance(maxAhead) {
    let best = s.i, bd = Infinity;
    const end = Math.min(n - 1, s.i + maxAhead);
    for (let j = s.i; j <= end; j++) {
      const d = (path[j].x - s.x) ** 2 + (path[j].y - s.y) ** 2;
      if (d < bd) { bd = d; best = j; }
    }
    s.i = best;
    return Math.sqrt(bd);
  }

  function target(off) {
    // the further off the line, the further down it we aim, so the rider rejoins on a diagonal
    const La = Math.max(2, Math.min(6, 0.55 * s.v)) + 1.2 * Math.max(0, off - 0.5);
    const j = Math.min(n - 1, s.i + Math.round(La / DS));
    return path[j];
  }

  function finish(reason, ev) {
    s.mode = 'done'; s.endReason = reason; s.load = 0; s.excess = 0; s.gl = 0;
    ev.push({ type: 'end', reason });
  }

  function groundStep(dt, ev) {
    const off = advance(40);
    const stopping = s.mode === 'stop';
    if (!stopping && s.i >= n - 3) { s.mode = 'stop'; s.stopSign = s.kap >= 0 ? 1 : -1; return; }

    const kClean = Math.min(1 / P.RMIN, P.A_LAT / Math.max(1, s.v * s.v));
    const kMax = kClean * P.SLASH_MAX;
    let kCmd;
    if (stopping) {
      kCmd = s.stopSign * kMax;
    } else {
      const T = target(off);
      const dx = T.x - s.x, dy = T.y - s.y;
      const L2 = dx * dx + dy * dy || 1;
      const lat = s.hx * dy - s.hy * dx;
      const kReq = (2 * lat) / L2;
      const ang = Math.atan2(lat, s.hx * dx + s.hy * dy);
      let kNeed = Math.abs(kReq);
      for (let j = s.i; j <= Math.min(n - 1, s.i + 4); j++) kNeed = Math.max(kNeed, Math.abs(path[j].k));
      s.overT = kNeed > P.JUMP_LOAD * kClean ? s.overT + dt : 0;
      // far off the line (after an air, say) the rider carves back to it; jump turns are for corners
      let corner = false;
      for (let j = Math.max(s.i, s.cornerDone + 1); j <= Math.min(n - 1, s.i + 3); j++) if (path[j].turn > P.CORNER) corner = true;
      // at speed the rider never pivots: a line too tight to carve is surfed through on a wider arc
      const slow = s.v < 4;
      if (s.cool <= 0 && off < 1.5 && (corner || (slow && (Math.abs(ang) > P.JUMP_ANGLE || s.overT > P.JUMP_HOLD)))) {
        s.cornerDone = s.i + 8;
        s.mode = 'hop'; s.hopT = 0; s.kap = 0; s.overT = 0; s.gl = 0;
        s.stats.hops++;
        ev.push({ type: 'hop' });
        return;
      }
      kCmd = Math.max(-kMax, Math.min(kMax, kReq));
    }
    const rate = (kMax / P.EDGE_T) * dt;
    s.kap += Math.max(-rate, Math.min(rate, kCmd - s.kap));
    s.load = Math.abs(s.kap) / kClean;
    s.excess = Math.max(0, s.load - 1.05);
    s.gl = Math.min(1.4, (Math.abs(s.kap) * s.v * s.v) / 14 + 0.5 * s.excess); // how hard the turn pushes on the snow

    const g = terrain.gradient(s.x, s.y);
    const m = g[0] * s.hx + g[1] * s.hy;
    const q = Math.sqrt(1 + m * m);
    let a = (-P.G * P.GAIN * m) / q - P.MU * P.G - P.KD * s.v * s.v - P.CT * Math.abs(s.kap) * s.v * s.v
      - P.SLASH_DRAG * s.excess * Math.min(1, s.v / 6);
    if (stopping) a -= 7;
    // deep snow: the board floats higher with speed, digs in through a turn, and a landing
    // punches the rider down, who then ploughs back up to the surface
    a -= P.DIG_DRAG * s.dig * Math.min(1, s.v / 4);
    s.dig *= Math.exp(-dt / P.DIG_T);
    // Knee-deep (the knee is about 0.45), and never still: the board planes up with speed and
    // wallows when slow, presses down through each turn and rises at the edge change, is
    // squeezed into hollows and goes light over rolls, and porpoises gently as it runs.
    s.sink = 0.56 - 0.22 * Math.min(1, s.v / 9) + 0.17 * Math.min(1.2, s.gl) + 0.16 * (s.nG - 1)
      + 0.045 * Math.sin(s.stats.dist * 1.1) + 0.025 * Math.sin(s.stats.dist * 2.7 + 1) + s.dig;
    s.v += a * dt;
    if (s.v < 0.9) {
      s.v = 0.9;
      if (stopping) return finish('finish', ev);
      s.bogT += dt;
      if (s.bogT > 1.0) return finish('bogged', ev);
    } else s.bogT = 0;

    const vp = s.v / q;
    const dphi = s.kap * vp * dt;
    const c = Math.cos(dphi), sn = Math.sin(dphi);
    const nhx = s.hx * c - s.hy * sn, nhy = s.hx * sn + s.hy * c;
    s.hx = nhx; s.hy = nhy;
    s.x += s.hx * vp * dt; s.y += s.hy * vp * dt;
    s.z = H(s.x, s.y);

    const step = s.v * dt;
    s.stats.dist += step;
    const isSlash = s.excess > 0;
    if (isSlash) s.stats.slash += step; else s.stats.clean += step;
    if (isSlash && !s.wasSlash) s.stats.slashes++;
    s.wasSlash = isSlash;
    if (s.v > s.stats.top) s.stats.top = s.v;

    // trees
    if (s.treeCool <= 0) {
      for (let k = 0; k < terrain.trees.length; k++) {
        const t = terrain.trees[k];
        const dx = s.x - t.x, dy = s.y - t.y;
        const d = Math.hypot(dx, dy);
        if (d < P.TREE_R) {
          const side = s.hx * dy - s.hy * dx >= 0 ? 1 : -1;
          s.x = t.x + -s.hy * side * (P.TREE_R + 0.3);
          s.y = t.y + s.hx * side * (P.TREE_R + 0.3);
          s.z = H(s.x, s.y);
          s.v *= 0.35; s.treeCool = 0.8; s.stats.trees++;
          ev.push({ type: 'tree', index: k });
          break;
        }
      }
    }

    // take off when the ground falls away faster than gravity can follow
    if (!stopping) {
      const ga = terrain.gradient(s.x + s.hx * 0.6, s.y + s.hy * 0.6);
      const gb = terrain.gradient(s.x - s.hx * 0.6, s.y - s.hy * 0.6);
      const ma = ga[0] * s.hx + ga[1] * s.hy;
      const mb = gb[0] * s.hx + gb[1] * s.hy;
      const zpp = (ma - mb) / 1.2;
      s.nG = Math.max(0.3, Math.min(1.9, 1 + (zpp * vp * vp) / P.G)); // how heavy the terrain makes the rider
      if (zpp * vp * vp < -P.G * P.LIFT || ma < -1.4) {
        s.mode = 'air'; s.airT = 0;
        s.vel = [s.hx * vp, s.hy * vp, Math.min(m, 0.1) * vp];
        s.kap = 0; s.load = 0; s.excess = 0; s.gl = 0;
        ev.push({ type: 'takeoff' });
      }
    }
  }

  function airStep(dt, ev) {
    s.airT += dt;
    s.x += s.vel[0] * dt; s.y += s.vel[1] * dt;
    s.vel[2] -= P.G * dt;
    s.z += s.vel[2] * dt;
    const zt = H(s.x, s.y);
    if (s.z <= zt) {
      s.z = zt;
      const g = terrain.gradient(s.x, s.y);
      const m = g[0] * s.hx + g[1] * s.hy;
      const q = Math.sqrt(1 + m * m);
      const along = (s.vel[0] * s.hx + s.vel[1] * s.hy + s.vel[2] * m) / q;
      const nl = Math.sqrt(g[0] * g[0] + g[1] * g[1] + 1);
      const imp = Math.max(0, -(-g[0] * s.vel[0] - g[1] * s.vel[1] + s.vel[2]) / nl);
      s.v = Math.max(0.8, along - P.LAND_LOSS * imp);
      if (imp > 7) s.v *= 0.65;
      s.mode = 'ground'; s.cool = 0.25;
      s.dig = s.airT > 0.18 ? Math.min(0.42, 0.05 + 0.06 * imp) : 0.04;
      s.stats.air += s.airT;
      if (s.airT > 0.3) s.stats.drops++;
      advance(80);
      ev.push({ type: 'land', imp, air: s.airT });
    }
  }

  function hopStep(dt, ev) {
    s.hopT += dt;
    const g = terrain.gradient(s.x, s.y);
    const m = g[0] * s.hx + g[1] * s.hy;
    const vp = (0.5 * s.v) / Math.sqrt(1 + m * m);
    s.x += s.hx * vp * dt; s.y += s.hy * vp * dt;
    s.z = H(s.x, s.y);
    const u = s.hopT / P.HOP_T;
    s.lift = 2.0 * u * (1 - u);
    if (u >= 1) {
      s.lift = 0;
      const off = advance(60);
      const T = target(off);
      const dx = T.x - s.x, dy = T.y - s.y;
      const d = Math.hypot(dx, dy);
      if (d > 0.5) { s.hx = dx / d; s.hy = dy / d; }
      s.v = Math.max(1.2, s.v * P.JUMP_KEEP);
      s.mode = 'ground'; s.cool = 0.6; s.dig = 0.22;
      ev.push({ type: 'hopland' });
    }
  }

  function step(dt, ev) {
    if (s.mode === 'done') return;
    s.t += dt;
    if (s.cool > 0) s.cool -= dt;
    if (s.treeCool > 0) s.treeCool -= dt;
    if (s.mode === 'ground' || s.mode === 'stop') groundStep(dt, ev);
    else if (s.mode === 'air') airStep(dt, ev);
    else if (s.mode === 'hop') hopStep(dt, ev);
    if (s.mode !== 'done' && (Math.abs(s.x) > 150 || s.y > 250 || s.y < -60 || s.t > 90 || (inFrame && !inFrame(s.x, s.y)))) finish('finish', ev);
  }

  return { s, step, path };
}
