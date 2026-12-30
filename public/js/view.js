// Fixed painting view: projects the terrain and paints it once as ink on toned paper.
import { WORLD_W, mulberry32 } from './terrain.js';

export const PAPER = [214, 202, 176];
export const INK = [30, 27, 24];
export const WHITE = [251, 248, 240];
export const INK_CSS = 'rgb(30,27,24)';
export const WHITE_CSS = 'rgb(251,248,240)';
export const RED_CSS = '#b8321f';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const sstep = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// cam = { pitch, yaw } in degrees: pitch is how far the camera looks down, yaw how far it
// stands off to the side of the fall line (on the terrain's hero side).
export function makeView(terrain, W, H, PR, cam) {
  // device px per metre: a phone-shaped picture shows WORLD_W metres across; a wider window keeps
  // that scale (set by its height) and simply shows more of the mountain to either side
  const S = Math.min(W, H * 0.6) / WORLD_W;
  const th = (cam.pitch * Math.PI) / 180, ps = (cam.yaw * Math.PI) / 180, cs = terrain.side;
  const sinT = Math.sin(th), cosT = Math.cos(th);
  const ux = Math.cos(ps), uy = -cs * Math.sin(ps);  // screen-right on the ground
  const ax = -cs * Math.sin(ps), ay = -Math.cos(ps); // away from the camera on the ground
  const Hf = terrain.height;
  const n2 = terrain.noise.n2;
  const Cx = terrain.focus.x, Cy = terrain.focus.y, zC = Hf(Cx, Cy);
  const Y0 = Math.round(H * 0.55);

  const project = (x, y, z) => {
    const dx = x - Cx, dy = y - Cy;
    const w = dx * ax + dy * ay;
    return [W / 2 + (dx * ux + dy * uy) * S, Y0 - S * (w * sinT + (z - zC) * cosT), w];
  };
  const Hc = (uu, w) => Hf(Cx + uu * ux + w * ax, Cy + uu * uy + w * ay);
  const rowOf = (w, z) => Y0 - S * (w * sinT + (z - zC) * cosT);

  // --- floating-horizon pass: which bit of terrain is under each pixel (depth w, NaN = sky)
  const ybuf = new Float32Array(W * H).fill(NaN);
  const stp = new Float32Array(W * H);
  const sid = new Float32Array(W * H);
  const edge = new Uint8Array(W * H);

  const um = W / 2 / S;
  let WN = 0;
  for (const uu of [-um, 0, um]) {
    let w = 0;
    while (w > -400 && rowOf(w, Hc(uu, w)) < H + 30 * PR) w -= 5;
    if (w < WN) WN = w;
  }
  WN -= 10;
  const WF = terrain.far || 46, dw = 0.055;
  const K = Math.ceil((WF - WN) / dw);
  let zPrev = new Float32Array(K), zCur = new Float32Array(K);

  for (let c = 0; c < W; c++) {
    const uu = (c + 0.5 - W / 2) / S;
    let minRow = H + 1e6, prevRow = 0, prevW = 0, prevVis = false, wHold = WN, any = false;
    for (let k = 0; k < K; k++) {
      const w = WN + k * dw;
      const z = Hc(uu, w);
      zCur[k] = z;
      const row = rowOf(w, z);
      if (row < minRow) {
        const r0 = Math.max(0, Math.ceil(row));
        const r1 = Math.min(H - 1, Math.ceil(minRow) - 1);
        if (r1 >= r0) {
          const steep = k > 0 ? (z - zCur[k - 1]) / dw : 0.4;
          const side = c > 0 ? (z - zPrev[k]) * S : 0;
          for (let r = r0; r <= r1; r++) {
            const idx = r * W + c;
            ybuf[idx] = prevVis ? w + ((r - row) / (prevRow - row)) * (prevW - w) : w;
            stp[idx] = steep; sid[idx] = side;
          }
          if (!prevVis && any && w - wHold > 0.5 && r1 + 1 < H) edge[(r1 + 1) * W + c] = 1;
          any = true;
        }
        minRow = row; prevVis = true; wHold = w;
      } else prevVis = false;
      prevRow = row; prevW = w;
    }
    const sk = Math.ceil(minRow);
    if (sk >= 0 && sk < H) edge[sk * W + c] = 2;
    const t = zPrev; zPrev = zCur; zCur = t;
  }
  const shadeK = terrain.shade || 1;
  const baseSteep = terrain.slope * Math.cos(ps), baseSide = terrain.slope * cs * Math.sin(ps);

  // --- ink pass
  const ink = new Float32Array(W * H);
  const wht = new Float32Array(W * H);
  const LIP = Math.round(6 * PR);
  const q = 1 / PR; // texture coordinates in CSS px so the look is the same on any screen
  for (let r = 0; r < H; r++) {
    for (let c = 0; c < W; c++) {
      const idx = r * W + c;
      const px = c * q, py = r * q;
      if (ybuf[idx] !== ybuf[idx]) {
        // sky: an uneven grey wash, with two far ridges fading into mist
        let a = 0.2 + 0.08 * n2(px * 0.006, py * 0.011);
        const u = c / W;
        const r1 = H * 0.115 + PR * (26 * n2(u * 2.6 + 4, 5.5) + 9 * n2(u * 9 + 1, 9.5));
        const r2 = H * 0.2 + PR * (30 * n2(u * 3.4 + 14, 2.5) + 8 * n2(u * 12 + 7, 3.5));
        if (r > r1) a += 0.13 * Math.exp(-(r - r1) / (60 * PR));
        if (r > r2) a += 0.17 * Math.exp(-(r - r2) / (75 * PR));
        ink[idx] = a;
        continue;
      }
      const steep = (stp[idx] - baseSteep) * shadeK, side = (sid[idx] - baseSide) * shadeK;
      const gmag = Math.hypot(stp[idx], sid[idx]);
      const far = 1 - 0.45 * sstep(7, 38, ybuf[idx]); // distance thins the ink
      const brush = 0.85 + 0.4 * n2(px * 0.05, py * 0.028) + 0.3 * n2(px * 0.013, py * 0.013);
      let wash = clamp((steep - 0.05) * 0.7, 0, 0.4) + clamp(side * 0.32, 0, 0.2);
      wash *= clamp(brush, 0.75, 1.25) * far;
      // lay the shading down as a few flat washes with wobbly edges, like layered ink,
      // so hollows and rolls have a readable shape instead of a soft smudge
      const wv = wash + 0.03 * n2(px * 0.08 + 2, py * 0.08 + 6);
      wash = 0.62 * wash + 0.035 * sstep(0.05, 0.09, wv) + 0.04 * sstep(0.16, 0.2, wv);
      // lip line: where the slope rolls over, the brush presses down
      const up = idx - LIP * W, dn = idx + LIP * W;
      if (up >= 0 && dn < W * H && ybuf[up] === ybuf[up] && ybuf[dn] === ybuf[dn]) {
        const lip = stp[dn] - stp[up];
        if (lip > 0.13) wash += clamp((lip - 0.13) * 2.2, 0, 0.5) * clamp(0.7 + 0.9 * n2(px * 0.05 + 9, py * 0.05), 0.2, 1.2);
      }
      const rock = sstep(1.4, 1.95, gmag);
      if (rock > 0) {
        // rock: solid ink, broken by snow ledges and a few dry-brush flecks
        const ledge = n2(px * 0.035 + 7, py * 0.17 + 3);
        const fleck = n2(px * 0.3 + 1, py * 0.055);
        const dry = Math.max(0.1, 0.92 - 0.3 * sstep(0.3, 0.44, ledge) - 0.45 * sstep(0.3, 0.45, fleck));
        wash = wash + (dry * (0.6 + 0.4 * far) - wash) * rock;
      }
      ink[idx] = wash;
      wht[idx] = (clamp(-side * 0.55, 0, 0.34) + clamp(-steep * 0.9 - 0.03, 0, 0.4)) * (1 - rock) * clamp(0.55 + 0.8 * n2(px * 0.05, py * 0.012), 0, 1);
    }
  }
  // ridge strokes: dark at the crest, washing out downhill
  const fade = Math.round(26 * PR);
  for (let r = 0; r < H; r++) {
    for (let c = 0; c < W; c++) {
      const e = edge[r * W + c];
      if (!e) continue;
      const px = c * q, py = r * q;
      const press = 0.5 + 0.5 * n2(px * 0.028, py * 0.028 + 3);
      const gap = n2(px * 0.09 + 50, 1.5) < -0.42 ? 0.35 : 1; // the brush skips now and then
      const th = Math.max(1, Math.round(PR * (0.7 + 2.4 * press)));
      for (let k = 0; k < th + fade; k++) {
        const rr = r + k;
        if (rr >= H) break;
        const j = rr * W + c;
        if (ybuf[j] !== ybuf[j]) continue;
        if (k < th) ink[j] = Math.max(ink[j], 0.86 * gap);
        else {
          const f = 1 - (k - th) / fade;
          ink[j] += (e === 2 ? 0.2 : 0.26) * f * f * (0.55 + 0.6 * n2(px * 0.06, rr * q * 0.02));
        }
      }
    }
  }

  const bg = document.createElement('canvas');
  bg.width = W; bg.height = H;
  const bctx = bg.getContext('2d');
  const img = bctx.createImageData(W, H);
  const d = img.data;
  const hr = mulberry32(terrain.seed + 99);
  const mist0 = H * 0.86;
  for (let r = 0; r < H; r++) {
    const mist = r > mist0 ? 1 - 0.75 * sstep(mist0, H, r) : 1;
    for (let c = 0; c < W; c++) {
      const idx = r * W + c;
      const px = c * q, py = r * q;
      const grain = (hr() - 0.5) * 9 + 6 * n2(px * 0.011 + 20, py * 0.011 + 30) + 3 * n2(px * 0.6, py * 0.045);
      const a = clamp(ink[idx], 0, 0.95) * mist;
      const w = wht[idx] * mist;
      const o = idx * 4;
      for (let ch = 0; ch < 3; ch++) {
        let v = PAPER[ch] + grain;
        v += (WHITE[ch] - v) * w;
        v += (INK[ch] - v) * a;
        d[o + ch] = v;
      }
      d[o + 3] = 255;
    }
  }
  bctx.putImageData(img, 0, 0);

  // --- trees: a few brush dabs each
  const tr = mulberry32(terrain.seed + 5);
  // trees go on their own layer, painted over the rider's track, so a line that passes
  // behind a tree is hidden by it
  const treeCv = document.createElement('canvas');
  treeCv.width = W; treeCv.height = H;
  const tctx = treeCv.getContext('2d');
  const treeScreen = terrain.trees.map((t) => {
    const p = project(t.x, t.y, Hf(t.x, t.y));
    return { x: p[0], y: p[1], w: p[2], h: t.h * cosT * S };
  });
  // each tree is also kept as its own little picture, so one standing nearer than the rider
  // can be painted again over them
  for (const t of treeScreen.slice().sort((a, b) => b.w - a.w)) {
    if (t.y > H + t.h || t.y < -10 || t.x < -t.h * 0.5 || t.x > W + t.h * 0.5) continue;
    const cw = Math.ceil(t.h * 0.85) + 8, ch = Math.ceil(t.h * 1.08) + 8, by = ch - 4 - Math.round(t.h * 0.05);
    const cv = document.createElement('canvas');
    cv.width = cw; cv.height = ch;
    drawTree(cv.getContext('2d'), cw / 2, by, t.h, tr);
    t.cv = cv; t.dx = Math.round(t.x - cw / 2); t.dy = Math.round(t.y - by);
    t.alpha = 1 - 0.42 * sstep(9, 34, t.w); // far trees thin into the snowfall
    tctx.fillStyle = INK_CSS; tctx.globalAlpha = 0.11 * t.alpha;
    tctx.beginPath(); tctx.ellipse(t.x + t.h * 0.1, t.y + t.h * 0.01, t.h * 0.21, t.h * 0.045, 0, 0, 6.2832); tctx.fill();
    tctx.globalAlpha = t.alpha;
    tctx.drawImage(cv, t.dx, t.dy);
  }
  tctx.globalAlpha = 1;

  function drawTree(ctx, bx, by, hp, rnd) {
    ctx.lineCap = 'round';
    ctx.strokeStyle = INK_CSS; ctx.fillStyle = INK_CSS;
    ctx.globalAlpha = 0.95;
    ctx.lineWidth = Math.max(1, hp * 0.035);
    const tipx = bx + (rnd() - 0.5) * hp * 0.04;
    ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(tipx, by - hp); ctx.stroke();
    const tiers = Math.max(7, Math.min(22, Math.round(hp / (11 * PR))));
    for (let i = 0; i < tiers; i++) {
      const t = i / (tiers - 1);
      const yy = by - hp * (0.95 - 0.8 * t);
      const cx = tipx + (bx - tipx) * (0.05 + 0.8 * t);
      const half = hp * (0.035 + 0.2 * Math.pow(t, 0.8)) * (0.75 + 0.5 * rnd());
      for (const sgn of [-1, 1]) {
        // a bough: a dark tapering dab that droops at the end
        const len = half * (0.7 + 0.6 * rnd());
        const droop = hp * (0.025 + 0.05 * rnd()) * (0.5 + t);
        const th = hp * (0.03 + 0.035 * t);
        ctx.globalAlpha = 0.86 + 0.14 * rnd();
        ctx.beginPath();
        ctx.moveTo(cx, yy - th);
        ctx.quadraticCurveTo(cx + sgn * len * 0.6, yy - th * 1.1, cx + sgn * len, yy + droop);
        ctx.quadraticCurveTo(cx + sgn * len * 0.5, yy + th * 0.9, cx, yy + th);
        ctx.closePath(); ctx.fill();
        // dry-brush needles under the bough
        ctx.lineWidth = Math.max(0.6, PR * 0.8);
        ctx.globalAlpha = 0.5;
        for (let k = 0; k < 3; k++) {
          const f = 0.3 + 0.6 * rnd();
          ctx.beginPath(); ctx.moveTo(cx + sgn * len * f, yy + droop * f);
          ctx.lineTo(cx + sgn * len * (f + 0.08), yy + droop * f + th * (1.2 + rnd())); ctx.stroke();
        }
        // snow loaded on top of it
        if (rnd() < 0.75) {
          ctx.fillStyle = WHITE_CSS; ctx.globalAlpha = 0.92;
          const f0 = 0.15 + 0.25 * rnd(), f1 = f0 + 0.3 + 0.35 * rnd();
          const x0 = cx + sgn * len * f0, x1 = cx + sgn * len * Math.min(1, f1);
          const y0 = yy - th * 0.9 + droop * f0 * f0, y1 = yy - th * 0.5 + droop * Math.min(1, f1) ** 2;
          ctx.beginPath();
          ctx.moveTo(x0, y0);
          ctx.quadraticCurveTo((x0 + x1) / 2, Math.min(y0, y1) - th * (1.1 + rnd()), x1, y1);
          ctx.quadraticCurveTo((x0 + x1) / 2, (y0 + y1) / 2 + th * 0.25, x0, y0);
          ctx.fill();
          ctx.fillStyle = INK_CSS;
        }
      }
    }
    ctx.globalAlpha = 1;
  }

  function worldAt(sx, sy) {
    const c = Math.round(sx), r = Math.round(sy);
    if (c < 0 || c >= W || r < 0 || r >= H) return null;
    const w = ybuf[r * W + c];
    if (w !== w) return null;
    const uu = (sx - W / 2) / S;
    return { x: Cx + uu * ux + w * ax, y: Cy + uu * uy + w * ay };
  }
  // is a point on the ground in view, or hidden behind nearer terrain?
  function isSky(sx, sy) {
    const c = Math.round(sx), r = Math.round(sy);
    if (c < 0 || c >= W || r < 0 || r >= H) return false;
    const w = ybuf[r * W + c];
    return w !== w;
  }
  function visible(p) {
    const c = Math.round(p[0]), r = Math.round(p[1]);
    if (c < 0 || c >= W || r < 0 || r >= H) return true;
    const w = ybuf[r * W + c];
    return w !== w ? false : w >= p[2] - 0.7;
  }
  function inFrame(x, y) {
    const p = project(x, y, Hf(x, y));
    const m = 40 * PR;
    return p[0] > -m && p[0] < W + m && p[1] < H + m && p[1] > -m;
  }

  return { W, H, PR, S, bg, treeCv, project, worldAt, visible, isSky, inFrame, treeScreen, cosT, sinT, right: [ux, uy] };
}
