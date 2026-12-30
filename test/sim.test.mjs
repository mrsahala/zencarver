import test from 'node:test';
import assert from 'node:assert/strict';
import { makeTerrain } from '../public/js/terrain.js';
import { buildPath, createRun } from '../public/js/sim.js';

function ride(terrain, raw) {
  const run = createRun(terrain, buildPath(raw));
  const ev = [];
  let guard = 0;
  while (run.s.mode !== 'done' && guard++ < 120 * 120) run.step(1 / 120, ev);
  return { s: run.s, ev };
}
const sine = (amp, wl, x0 = 0) => {
  const pts = [];
  for (let y = 2; y <= 23; y += 0.25) pts.push({ x: x0 + amp * Math.sin((y * 2 * Math.PI) / wl), y });
  return pts;
};
const zigzag = (amp, wl) => {
  const pts = [];
  for (let y = 4; y <= 23; y += 0.25) {
    const u = ((y / wl + 0.25) % 1 + 1) % 1;
    pts.push({ x: amp * (u < 0.5 ? 4 * u - 1 : 3 - 4 * u), y });
  }
  return pts;
};
const summary = (r) => {
  const st = r.s.stats;
  return `${r.s.endReason} t=${r.s.t.toFixed(1)}s dist=${st.dist.toFixed(0)} clean=${(100 * st.clean / (st.clean + st.slash)).toFixed(0)}% ` +
    `top=${st.top.toFixed(1)} hops=${st.hops} slashes=${st.slashes} drops=${st.drops} trees=${st.trees}`;
};

test('smooth arcs beat a zigzag', () => {
  for (const seed of [7, 11, 23]) {
    const t = makeTerrain(seed);
    const smooth = ride(t, sine(1.8, 11));
    const wide = ride(t, sine(3, 14));
    const zz = ride(t, zigzag(2, 6));
    const straight = ride(t, sine(0, 11));
    console.log(`seed ${seed}\n  smooth   ${summary(smooth)}\n  wide     ${summary(wide)}\n  zigzag   ${summary(zz)}\n  straight ${summary(straight)}`);
    assert.equal(smooth.s.endReason, 'finish');
    assert.ok(zz.s.stats.hops > smooth.s.stats.hops, 'zigzag needs more jump turns');
    assert.ok(smooth.s.t < zz.s.t, 'smooth line is quicker');
    assert.ok(straight.s.stats.top > 9, 'the fall line is fast');
  }
});

test('a flat traverse bogs down', () => {
  const t = makeTerrain(7);
  const pts = [];
  for (let x = -8; x <= 8; x += 0.25) pts.push({ x, y: 14 });
  const r = ride(t, pts);
  console.log('  traverse ' + summary(r));
  assert.equal(r.s.endReason, 'bogged');
});


test('every kind of scene can be ridden', () => {
  for (const seed of [8, 9, 10, 12, 13, 14]) {
    const t = makeTerrain(seed);
    const smooth = ride(t, sine(1.8, 11));
    const straight = ride(t, sine(0, 11));
    console.log(`seed ${seed} ${t.kind} trees=${t.trees.length}\n  smooth   ${summary(smooth)}\n  straight ${summary(straight)}`);
    assert.ok(Number.isFinite(smooth.s.v) && Number.isFinite(smooth.s.z));
    assert.ok(straight.s.stats.dist > 12, 'a straight line gets down the hill');
  }
});
