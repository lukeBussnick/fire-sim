const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
  Match,
  MatchHand,
  HandMotion,
  onStrip,
  StrikingPaper,
  solvePressure,
  FireBowl,
  HotGrain,
} = require("./physics");
const RoomAir = require("./air");
const FrameBudget = require("./quality");

test("phone starts light, limits touch backlog and restores detail on spare time", () => {
  const b = new FrameBudget(true);
  assert.equal(b.level, 3);
  assert.equal(b.steps(6), 2);
  assert.equal(b.steps(0), 0);
  assert.equal(b.density(440, 790, 3), 1);
  assert.equal(b.density(440, 790, 3, 0), 2);
  for (let i = 1; i <= 500; i++) b.observe(i * 16.67, 1, 3, 6);
  assert.equal(b.level, 0);
  assert.equal(b.density(790, 440, 3), 2);
});

test("only sustained phone overload switches plume models", () => {
  const phone = new FrameBudget(true);
  const desktop = new FrameBudget();
  for (const budget of [phone, desktop]) {
    budget.observe(90, 1, 62, 21);
    budget.observe(107, 1, 5, 6);
    budget.observe(5107, 1, 5, 6);
    assert.equal(budget.efficient, false);
    for (let i = 1; i <= 8; i++) budget.observe(5107 + 110 * i, 1, 82, 26);
  }
  assert.equal(desktop.efficient, false);
  assert.equal(phone.efficient, true);
  assert.equal(phone.steps(12), 4);
  assert.equal(phone.steps(2), 2);
  assert.equal(phone.level, 3);
});

test("quality responds to sustained work, recovers gradually and ignores pauses", () => {
  const b = new FrameBudget();
  let now = 0;
  function run(n, interval, tick, paint) {
    for (let i = 0; i < n; i++) {
      const count = b.steps(Math.round(interval / 16.67));
      b.observe((now += interval), count, tick * count, paint);
    }
  }
  run(150, 16.67, 3, 5);
  assert.equal(b.level, 0);
  run(1, 95, 25, 64);
  run(120, 16.67, 3, 5);
  assert.equal(b.level, 0);
  run(60, 50, 16, 30);
  assert.equal(b.level, 3);
  assert.equal(b.steps(6), 1);
  assert.equal(b.steps(0), 0);
  run(100, 16.67, 3, 6);
  assert.equal(b.level, 3);
  now += 60000;
  run(1, 16.67, 3, 6);
  assert.equal(b.level, 3);
  run(150, 16.67, 3, 6);
  assert.equal(b.level, 2);
  run(320, 16.67, 3, 6);
  assert.equal(b.level, 0);
  assert.equal(b.steps(2), 2);
});

test("minimum detail recovers on steady headroom without repeated failed upgrades", () => {
  const b = new FrameBudget();
  let now = 0;
  function run(n, interval, tick, paint) {
    for (let i = 0; i < n; i++) b.observe((now += interval), 1, tick, paint);
  }
  run(90, 46, 16, 26);
  assert.equal(b.level, 3);
  run(260, 30, 6, 13);
  assert.equal(b.level, 3);
  assert.equal(b.density(390, 844, 2), 1);
  run(175, 21, 6, 13);
  assert.equal(b.level, 3);
  assert.equal(b.density(390, 844, 2), 1.35);
  assert.ok(b.density(1920, 1080, 2) ** 2 * 1920 * 1080 <= 1600001);
  run(42, 45, 12, 24);
  assert.equal(b.density(390, 844, 2), 1);
  run(500, 21, 6, 13);
  assert.equal(b.density(390, 844, 2), 1);
  run(500, 17, 3, 7);
  assert.equal(b.level, 0);
});

test("slow presentation alone can reduce detail and bounds keep large displays affordable", () => {
  const b = new FrameBudget();
  assert.equal(b.density(800, 600, 2), 2);
  assert.equal(b.density(800, 600, 1), 1);
  for (let i = 1; i <= 60; i++) b.observe(50 * i, 2, 4, 7);
  assert.equal(b.level, 3);
  assert.equal(b.density(800, 600, 2), 1);
  assert.ok(b.density(3840, 2160, 2) ** 2 * 3840 * 2160 <= 1600001);
  const slow = new FrameBudget();
  for (let i = 1; i <= 30; i++) slow.observe(310 * i, 1, 140, 155);
  assert.equal(slow.level, 3);
});

test("active match bands follow off-axis fuel without reusing old gas", () => {
  const a = new Match().air;
  const index = 144 * 92 + 120;
  a.a[2][index] = 0.97;
  a.a[3][index] = 0.45;
  for (const q of a.b) q.fill(0.7);
  a.focus(true);
  assert.ok(a.lo[92] < 120 && a.hi[92] > 120);
  assert.equal(a.lo[45], a.hi[45]);
  a.step(0, 0);
  assert.ok(a.release > 0 && a.a[2][index] > 0.4);
  for (const q of a.a) assert.equal(q[144 * 45 + 100], 0);
  a.focus(true);
  a.step(5, 0);
  assert.ok(!a.compact && a.a[2][index - 5] > 0.2);
  a.focus(true);
  a.focus(false);
  assert.ok(a.lo.every((x) => x === 1) && a.hi.every((x) => x === 143));
});

test("shared row trajectories reproduce each interpolated field at every cell", () => {
  const w = 144,
    h = 180;
  let seed = 1173;
  const value = () =>
    ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 6;
  const clip = (x, max) => Math.max(0, Math.min(max, x));
  // Independent backtrace at each destination, including edge clamps.
  const interpolate = (field, x, y) => {
    const j = Math.floor(x) + w * Math.floor(y);
    const a = x % 1,
      b = y % 1;
    return (
      (1 - b) * ((1 - a) * field[j] + a * field[j + 1]) +
      b * ((1 - a) * field[j + w] + a * field[j + w + 1])
    );
  };
  for (const air of [new Match().air, new FireBowl().air]) {
    for (const field of air.a)
      for (let i = 0; i < field.length; i++) field[i] = value();
    for (const [dx, dy] of [
      [0, 0],
      [3.81, -5.29],
      [-23.6, 14.2],
    ]) {
      const src = air.a,
        [u, v] = src;
      const expected = air.b.map((field) => field.slice());
      for (let y = 1; y < h - 1; y++) {
        air.inflow[y] = value();
        air.rise[y] = value();
        const sx = dx - air.inflow[y],
          sy = dy - air.rise[y];
        for (let x = 1; x < w - 1; x++) {
          const k =
            clip(Math.round(x + sx), w - 1) +
            w * clip(Math.round(y + sy), h - 1);
          const mx = clip(x + sx - u[k] / 2, w - 1.001),
            my = clip(y + sy - v[k] / 2, h - 1.001);
          const X = clip(x + sx - interpolate(u, mx, my), w - 1.001),
            Y = clip(y + sy - interpolate(v, mx, my), h - 1.001);
          for (let m = 0; m < src.length; m++)
            expected[m][y * w + x] = interpolate(src[m], X, Y);
        }
      }
      air.transport(dx, dy);
      assert.deepEqual(air.a, expected);
      assert.ok(
        air.inflow.every((x) => x === 0) && air.rise.every((x) => x === 0),
      );
    }
  }
});

test("air without reactants still carries momentum and clears previous expansion", () => {
  const air = new FireBowl().air;
  const i = 144 * 88 + 52;
  air.a[0][i] = 0.4;
  air.a[1][i] = -0.8;
  air.expansion.fill(1);
  air.step(0, 0);
  assert.equal(air.release, 0);
  assert.equal(air.expansion[i], 0);
  assert.ok(air.a[0][i] > 0 && air.a[1][i] < 0);
  for (const q of air.a.slice(2)) assert.ok(q.every((v) => v === 0));
});

test("staggered pressure sweeps match the row-by-row solver including boundaries", () => {
  let seed = 127;
  const value = () =>
    ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 1.7;
  const room = new RoomAir();
  // Include each possible tail length after a four-row group.
  for (const [w, h, steps] of [
    [144, 180, 7],
    [room.width, room.height, 6],
    [117, 126, 6],
    [128, 127, 6],
    [153, 128, 6],
    [171, 129, 6],
  ]) {
    const div = Float32Array.from({ length: w * h }, value);
    const p = Float32Array.from({ length: w * h }, value);
    const reference = p.slice();
    for (let round = 0; round < 3; round++) {
      if (steps === 7) solvePressure(p, div);
      else RoomAir.solvePressure(p, div, w, h, steps);
      for (let n = 0; n < steps; n++)
        for (let y = 1; y < h - 1; y++)
          for (let x = 1; x < w - 1; x++) {
            const i = y * w + x;
            reference[i] =
              0.25 *
              (reference[i - 1] +
                reference[i + 1] +
                reference[i - w] +
                reference[i + w] -
                div[i]);
          }
      assert.deepEqual(p, reference);
    }
  }
});

test("a swept tip catches at the same point with sparse or dense input", () => {
  for (const direction of [1, -1]) {
    let expected;
    for (const steps of [1, 3, 10, 50]) {
      const m = new Match();
      const x = (t) => 430 + direction * 240 * (t - 0.5),
        y = (t) => 494 + 134 * t;
      let caught;
      for (let i = 0; i < steps; i++) {
        const a = i / steps,
          b = (i + 1) / steps;
        const trace = m.slide(x(a), y(a), x(b), y(b), 240 / steps);
        if (trace?.catch) caught = trace.catch;
      }
      assert.equal(m.state, "lit");
      assert.equal(m.strikeSide, direction);
      expected ??= caught;
      assert.ok(
        Math.hypot(caught.x - expected.x, caught.y - expected.y) < 1e-6,
      );
      assert.ok(caught.y >= 534 && caught.y <= 591);
    }
  }
});
test("the box keeps local wear across matches and leaves untouched paper past ignition", () => {
  const paper = new StrikingPaper();
  const swipe = (x, y) => new Match(paper).slide(x, y, x + 180, y, 180);
  const first = swipe(260, 560);
  assert.deepEqual(first.to, first.catch);
  assert.equal(first.worn, 0);
  assert.equal(swipe(360, 560).worn, 0);
  for (let i = 0; i < 20; i++) swipe(260, 560);
  const worn = swipe(260, 560);
  assert.ok(worn.catch && worn.length > first.length * 1.22);
  assert.ok(worn.grip < first.grip && worn.worn > 0.5);
  const other = swipe(260, 582);
  assert.equal(other.worn, 0);
  assert.ok(Math.abs(other.length - first.length) < 1);
  assert.ok(new Match(paper).slide(350, 560, 232, 560, 118).worn > 0.45);
});

test("a glancing tip or light pen pressure deposits less heat", () => {
  const swipe = (y, p = 1) => new Match().slide(280, y, 385, y, 100, 100, p);
  const normal = swipe(560);
  assert.ok(normal.catch);
  for (const y of [524, 601]) {
    const edge = swipe(y);
    assert.ok(!edge.catch && edge.grip > 0 && edge.grip < normal.grip / 2);
  }
  assert.equal(swipe(523).grip, 0);
  assert.equal(swipe(560, 0.65).catch, undefined);
  assert.ok(swipe(560, 1.35).length < normal.length);
  const slow = new Match();
  slow.slide(280, 560, 555, 560, 6500);
  assert.equal(slow.rub, 0);
  assert.ok(slow.paper.wear.some((w) => w > 0));
});

test("a cooling pause affects a reversal once, independently of render timing", () => {
  const trace = (gap, frames) => {
    const m = new Match();
    m.slide(270, 564, 330, 564, 60, 240);
    for (let i = 0; i < frames; i++) m.tick();
    const pass = m.slide(330, 564, 275, 564, 55, 295 + gap);
    return [pass.catch?.x, m.rub, m.strikeSide];
  };
  assert.deepEqual(trace(80, 0), trace(80, 8));
  assert.deepEqual(trace(1500, 0), trace(1500, 24));
  assert.equal(trace(80, 0)[2], -1);
  assert.equal(trace(1500, 0)[0], undefined);
});

test("diagonal wear, flare and ignition agree at different pointer sample rates", () => {
  const trace = (steps) => {
    const paper = new StrikingPaper();
    let catchX, force;
    for (let i = 0; i < 7; i++) {
      const m = new Match(paper);
      const x = (t) => 100 + 460 * t,
        y = (t) => 510 + 112 * t;
      for (let j = 0; j < steps; j++) {
        const a = j / steps,
          b = (j + 1) / steps;
        const pass = m.slide(x(a), y(a), x(b), y(b), 460 / steps, 460 * b);
        if (pass?.catch) {
          catchX = pass.catch.x;
          force = m.force;
          break;
        }
      }
      assert.equal(m.state, "lit");
    }
    return { catchX, force, wear: paper.wear };
  };
  const a = trace(1),
    b = trace(337);
  assert.ok(Math.abs(a.catchX - b.catchX) < 1e-6);
  assert.ok(Math.abs(a.force - b.force) < 1e-6);
  assert.ok(a.wear.every((w, i) => Math.abs(w - b.wear[i]) < 1e-6));
});

test("the strike cue follows the same contact patch as the friction calculation", () => {
  const m = new Match();
  for (const y of [522, 523, 524, 532, 549, 588, 600, 601, 602, 603]) {
    const pass = m.slide(275, y, 276, y, 28);
    assert.equal(m.touchingStrip(275, y), !!pass?.grip);
  }
  assert.ok(!m.touchingStrip(185, 558));
  m.wood[0].shrink = 12;
  m.wood[0].lift = 6;
  assert.ok(m.touchingStrip(185, 558));
  assert.ok(!m.touchingStrip(680, 558));
  assert.equal(m.touchingStrip(267, 527), false);
});

test("wear on the visible paper and the next stroke use the same local impression", () => {
  const m = new Match();
  const paper = m.paper;
  const row = (557 - 534) / 4;
  assert.equal(paper.wearAt(301, row), 0);
  m.slide(264, 557, 317, 557, 1800);
  const worn = paper.wearAt(301, row);
  assert.ok(worn > 0 && worn < 1);
  const pass = new Match(paper).slide(301, 557, 302, 557, 10);
  assert.equal(pass.worn, worn);
  assert.ok(
    Math.abs(pass.grip - paper.grain(301, row) * (1 - 0.35 * worn)) < 1e-8,
  );
  assert.equal(paper.wearAt(317, row), 0);
  assert.equal(paper.wearAt(301, row + 4), 0);
});

test("only motion along the actual strip counts", () => {
  assert.equal(onStrip(210, 519, 644, 520, 50), null);
  assert.equal(onStrip(288, 514, 288, 665, 80), null);
  assert.equal(onStrip(688, 532, 750, 577, 50), null);
  const m = new Match();
  const pass = m.slide(750, 560, 625, 560, 65);
  assert.equal(pass.length, 60);
  assert.equal(m.state, "fresh");
  assert.ok(m.slide(625, 560, 595, 560, 30).catch);
  assert.equal(m.slide(595, 560, 282, 560, 100), null);
});
test("the remainder of a strike delivers the same displacement and wind across input rates", (t) => {
  t.mock.method(Math, "random", () => 0.5);
  for (const sign of [1, -1])
    for (const ms of [85, 205]) {
      const start = sign === 1 ? 280 : 580;
      let expected;
      for (const n of [1, 2, 6, 24]) {
        const m = new Match();
        m.beginMotion();
        let x = start,
          y = 555,
          dx = 0,
          dy = 0,
          time = 0;
        for (let i = 1; i <= n; i++) {
          const X = start + (sign * 155 * i) / n,
            Y = 555 + (7 * i) / n;
          if (m.state === "lit") {
            m.sampleMotion(X - x, Y - y, 0, 0, ms / n);
            dx += X - x;
            dy += Y - y;
            time += ms / n;
          } else {
            const trace = m.slide(x, y, X, Y, ms / n, (i * ms) / n);
            if (trace?.catch) ({ dx, dy, ms: time } = trace.follow);
          }
          x = X;
          y = Y;
        }
        assert.ok(dx * sign > 65 && dy > 2 && time > 0);
        assert.ok(Math.abs((dx * sign) / 155 - time / ms) < 1e-9);
        m.tick(dx, dy);
        const f = m.fires[0];
        assert.ok(f.wind > 7 && f.motion.peakX * sign > 7);
        const row = [dx, dy, time, f.wind, ...f.air.a[3]];
        if (expected)
          assert.ok(row.every((q, i) => Math.abs(q - expected[i]) < 1e-7));
        else expected = row;
      }
    }
});

test("continuous emission agrees with a dense path integral in a turn and through a boundary", () => {
  for (const [dx, dy, bias] of [
    [32, -19, 0.8],
    [-74, 40, -0.6],
    [64, 0, 0],
    [0.1, -0.43, 0.27],
  ]) {
    const air = new Match().air;
    const x = 59.75,
      y = 82.25,
      r = 5.75;
    air.emit(x, y, r, 0.8, 0.22, 0.16, 0, 0, 0, { dx, dy, bias });
    const samples = 4096,
      ref = new Float64Array(144 * 180);
    for (let k = 0; k < samples; k++) {
      const t = (k + 0.5) / samples;
      const X = x - dx * t,
        Y = y - dy * t;
      for (
        let j = Math.max(1, Math.ceil(Y - r));
        j <= Math.min(178, Y + r);
        j++
      )
        for (
          let i = Math.max(1, Math.ceil(X - r));
          i <= Math.min(142, X + r);
          i++
        ) {
          const w = Math.max(0, 1 - ((i - X) ** 2 + (j - Y) ** 2) / r ** 2);
          ref[144 * j + i] += (w * (1 + bias * (1 - 2 * t))) / samples;
        }
    }
    for (const [field, gain] of [
      [2, 0.8],
      [3, 0.22],
      [5, 0.16],
    ]) {
      let error = 0;
      for (let i = 0; i < ref.length; i++)
        error = Math.max(error, Math.abs(air.a[field][i] / gain - ref[i]));
      assert.ok(error < 5e-7, String(error));
    }
  }
});

test("a slow recording frame cannot turn the end of a strike into a flick", (t) => {
  // Isolate the sampling effect, then check the range of coating loads.
  t.mock.method(Math, "random", () => 0.5);
  for (const load of [0.94, 1, 1.06]) {
    const motion = new HandMotion();
    const m = new Match();
    m.wood[0].fuel = load;
    m.strike(100, 630);
    for (let i = 0; i < 18; i++) m.tick();
    // Sparse pointer samples from a full-speed browser recording.
    for (const [dx, ms] of [
      [26, 141],
      [28, 139],
      [30, 33],
      [31, 47],
    ]) {
      motion.sample(dx, 0, ms);
      m.tick(dx, 0, motion.take());
      assert.equal(m.state, "lit");
    }
    assert.equal(motion.take(), undefined);
    motion.sample(-125, 0, 34);
    m.tick(-125, 0, motion.take());
    if (load <= 1) assert.equal(m.state, "out");
    // The strongest coating can briefly sustain a small pilot during
    // follow-through, but cannot withstand the rest of the flick.
    assert.ok(m.attachment < 0.25);
    motion.sample(-75, 0, 22);
    m.tick(-75, 0, motion.take());
    assert.equal(m.state, "out");
  }
});
test("gust strength is stable across pointer sample rates", () => {
  const gust = (n) => {
    const motion = new HandMotion();
    for (let i = 0; i < n; i++) motion.sample(96 / n, 18 / n, 100 / n);
    return motion.take();
  };
  assert.ok(Math.abs(gust(3) - gust(25)) < 1e-6);
});
test("venting leaves a lighter porous head and preserves a quenched charge", (t) => {
  t.mock.method(Math, "random", () => 0.5);
  function burn(ticks) {
    const m = new Match();
    assert.equal(m.coatingLoad, 3);
    assert.equal(m.headRadius, 13);
    m.strike(122, 730);
    let last = 3,
      peak = 0;
    for (let i = 0; i < ticks; i++) {
      m.tick();
      const shell = m.coating;
      const spent = shell.spent.reduce((a, b) => a + b, 0) / shell.spent.length;
      assert.ok(Math.abs(shell.reacted - spent) < 1e-7);
      assert.ok(m.coatingLoad <= last && m.coatingLoad > 0);
      last = m.coatingLoad;
      peak = Math.max(peak, m.headRadius);
    }
    assert.ok(peak > 13.25 && peak < 14);
    for (let i = 0; i < 7; i++) m.tick(0, 0, 45);
    assert.equal(m.state, "out");
    const load = m.coatingLoad,
      radius = m.headRadius;
    for (let i = 0; i < 106; i++) m.tick();
    assert.equal(m.coatingLoad, load);
    assert.equal(m.coating.gas, 0);
    assert.ok(m.headRadius <= radius && m.headRadius < 13);
    return m;
  }
  const quenched = burn(22),
    spent = burn(85);
  assert.ok(quenched.coatingLoad > spent.coatingLoad + 0.4);
  assert.ok(quenched.headRadius > spent.headRadius + 0.7);
  assert.ok(spent.headRadius > 6.4);
  const charge = quenched.coatingLoad;
  quenched.igniteAt(25, true);
  quenched.tick();
  assert.equal(quenched.coatingLoad, charge);
  assert.equal(quenched.flare, 0);
});

test("the crust stores heat behind the rim and cools in a gust without consuming charge", (t) => {
  t.mock.method(Math, "random", () => 0.5);
  function quench(wind) {
    const m = new Match();
    m.strike(150, 1625);
    const c = m.coating;
    for (let i = 0; i < 4; i++) m.tick();
    assert.ok(c.heat[0] > 0.5 && c.heat.at(-1) === 0);
    for (let i = 0; i < 11; i++) m.tick();
    assert.ok(c.light[0] < c.light.at(-1));
    const hot = c.meanLight;
    for (let i = 0; i < 5; i++) m.tick(0, 0, 60);
    assert.equal(m.state, "out");
    assert.ok(c.flux.every((v) => v === 0));
    assert.ok(c.meanLight > 0.1 && c.meanLight < hot);
    assert.ok(c.light[0] < c.light.at(-1));
    const mass = c.mass;
    for (let i = 0; i < 5; i++) {
      const before = c.meanLight;
      m.tick(0, 0, wind);
      assert.ok(c.meanLight < before);
    }
    const after = c.meanLight;
    for (let i = 0; i < 88; i++) m.tick();
    assert.equal(c.meanLight, 0);
    assert.equal(c.mass, mass);
    assert.equal(m.flare, 0);
    assert.equal(m.state, "out");
    return after;
  }
  assert.ok(quench(45) < 0.6 * quench(0));
});

test("surface conduction redistributes heat without a source at either pole", () => {
  const m = new Match();
  m.strike(125, 740);
  const shell = m.coating;
  for (const i of [0, 64, 127]) {
    shell.heat.fill(0);
    shell.heat[i] = 1;
    shell.heatSurface(false, 0);
    const total = shell.heat.reduce((a, b) => a + b, 0);
    assert.ok(Math.abs(total - (1 - 0.115 - 0.05)) < 1e-6);
    assert.ok(shell.heat.every((v) => v >= 0));
    assert.ok(shell.heat[i] < total);
    assert.equal(shell.heat[(i + 64) % 128], 0);
  }
});

test("the reaction starts at the struck rim and sweeps once across the coating", (t) => {
  t.mock.method(Math, "random", () => 0.5);
  for (const side of [-1, 1]) {
    const m = new Match();
    m.strike(120, 770, side);
    const shell = m.coating;
    const leading = shell.band(side, 0, 0),
      far = shell.band(-side, 0, 0);
    const last = shell.spent.slice();
    for (let i = 1; i <= 70; i++) {
      m.tick();
      if (i === 3) {
        assert.ok(shell.site(m).x * side > 7);
        assert.ok(shell.flux[leading] > 0.6);
        assert.equal(shell.flux[far], 0);
        assert.equal(shell.spent[far], 0);
      }
      if (i === 10) {
        assert.ok(shell.flux[far] > 0.9);
        assert.ok(shell.spent[leading] > shell.spent[far]);
        assert.ok(Math.abs(shell.site(m).x) < 1);
      }
      if (i < 68) {
        const mean = shell.flux.reduce((a, b) => a + b, 0) / shell.flux.length;
        assert.ok(Math.abs(mean - m.flare) < 1e-6);
      }
      assert.ok(shell.spent.every((v, j) => v >= last[j] && v <= 1));
      last.set(shell.spent);
    }
    assert.equal(m.flare, 0);
    assert.ok(last.every((v) => v > 0.97));
  }
});

test("the coating follows a donor's contact patch and turns with the wood", () => {
  for (const side of [-1, 1]) {
    const m = new Match(),
      c = new Candle();
    c.lit = true;
    for (let y = 131; y < 142; y++)
      c.air.a[2].fill(
        1,
        y * 144 + 64 + (side < 0 ? -9 : 1),
        y * 144 + 64 + (side < 0 ? 0 : 10),
      );
    for (let i = 0; i < 52 && !m.headUsed; i++) m.receive(c, 0, -23);
    const shell = m.coating;
    assert.ok(m.headUsed && shell.preheat > 0.95);
    const p = shell.site(m);
    assert.ok(side * p.x > 9);
    const a = m.angle;
    m.setAngle(a + 0.73);
    const q = shell.site(m);
    assert.ok(
      Math.abs(q.x - p.x * Math.cos(0.73) + p.y * Math.sin(0.73)) < 1e-6,
    );
    assert.ok(
      Math.abs(q.y - p.y * Math.cos(0.73) - p.x * Math.sin(0.73)) < 1e-6,
    );
  }
});

test("a match catches at the surface before feeding an expanding gas flame", (t) => {
  t.mock.method(Math, "random", () => 0.5);
  for (const donor of [false, true]) {
    const m = new Match();
    if (donor) {
      const c = new Candle();
      c.lit = true;
      c.air.a[2].fill(1);
      for (let n = 0; n < 60 && !m.headUsed; n++) m.receive(c, 0, -23);
    } else m.strike(124, 830);
    assert.ok(
      m.headUsed && m.coating.coverage > 0 && m.coating.coverage < 0.03,
    );
    const gas = () => m.air.a[3].reduce((a, v) => a + v);
    assert.equal(gas(), 0);
    assert.ok(m.coating.flux[0] > 0);
    let prev = 0;
    for (let tick = 1; tick <= 12; tick++) {
      m.tick();
      const shell = m.coating;
      const bands = shell.flux.filter((v) => v > 0).length / shell.flux.length;
      assert.ok(Math.abs(bands - shell.coverage) < 1 / shell.flux.length);
      if (tick === 1) {
        assert.ok(gas() > 0 && gas() < 2 && m.wood[0].rate < 0.1);
        assert.equal(m.air.release, 0);
      }
      if (tick <= 6) assert.ok(m.air.release >= prev);
      prev = m.air.release;
    }
    assert.ok(m.air.release > 8 && m.wood[0].rate > 0.95);
    assert.equal(m.coating.coverage, 1);
  }
});

test("the head pulse peaks early, responds to the stroke and dies back", () => {
  const peak = (speed) => {
    const m = new Match();
    m.strike(400, speed);
    assert.equal(m.state, "lit");
    for (let i = 0; i < 8; i++) m.tick();
    const peak = m.flare;
    assert.ok(peak > 0.75 && m.air.a[2].some((t) => t > 0.5));
    for (let i = 0; i < 63; i++) m.tick();
    assert.equal(m.flare, 0);
    assert.equal(m.state, "lit");
    assert.equal(m.wood[12].lift, 0);
    assert.equal(m.wood[12].shrink, 0);
    return peak;
  };
  assert.ok(peak(1100) > peak(230));
});

test("a fast follow-through can weaken the coating flame without losing the catch", (t) => {
  t.mock.method(Math, "random", () => 0.5);
  const m = new Match();
  m.strike(130, 680);
  for (let i = 0; i < 5; i++) m.tick(40);
  assert.equal(m.state, "lit");
  assert.ok(m.attachment > 0 && m.attachment < 0.95);
  for (let i = 0; i < 150; i++) m.tick();
  assert.ok(m.attachment > 0.99 && m.front > 0);
  for (let i = 0; i < 5; i++) m.tick(40);
  assert.equal(m.state, "out");
});

test("the same sweep can bend, recover or blow out depending on duration", (t) => {
  t.mock.method(Math, "random", () => 0.5);
  for (const direction of [-1, 1]) {
    const m = hotMatch();
    while (m.age < 155) m.tick();
    for (let i = 0; i < 5; i++) m.tick(14 * direction);
    assert.equal(m.state, "lit");
    assert.ok(m.attachment > 0 && m.attachment < 0.8);
    for (let i = 0; i < 40; i++) m.tick();
    assert.ok(m.attachment > 0.98 && m.air.rootActivity() > 0.6);
    for (let i = 0; i < 18; i++) m.tick(14 * direction);
    assert.equal(m.state, "out");
    assert.equal(m.attachment, 0);
    assert.ok(m.wood.some((w) => w.heat > 0.4));
  }
});

test("reaction near the wood helps a flame survive a gust even at equal initial heat", (t) => {
  t.mock.method(Math, "random", () => 0.5);
  const intact = hotMatch(),
    weak = hotMatch();
  for (const m of [intact, weak]) {
    while (m.age < 155) m.tick();
  }
  // Change only the local reaction signal, leaving the hot tip intact.
  const reaction = weak.air.a[7];
  for (let y = 136; y <= 147; y++) reaction.fill(0, y * 144 + 55, y * 144 + 74);
  for (const m of [intact, weak]) m.tick(16, 0, 16);
  assert.equal(intact.state, "lit");
  assert.equal(weak.state, "out");
});

test("a detached flame loses heat and reaction light while smoke continues", (t) => {
  t.mock.method(Math, "random", () => 0.5);
  const m = hotMatch();
  while (m.age < 155) m.tick();
  const sum = (q) => q.reduce((a, b) => a + b, 0);
  const reaction = sum(m.air.a[7]);
  for (let i = 0; i < 4; i++) m.tick(21);
  assert.equal(m.state, "out");
  assert.ok(sum(m.air.a[7]) > 0);
  for (let i = 0; i < 6; i++) m.tick();
  assert.ok(sum(m.air.a[7]) < reaction * 0.05);
  assert.ok(Math.max(...m.air.a[2]) < 0.39);
  assert.ok(sum(m.air.a[5]) > 0);
  assert.ok(m.air.a[4].every((d) => d >= 0 && d <= 1));
});

test("slow vertical motion leaves buoyant upflow intact", () => {
  const air = new Match().air;
  const i = 137 * 144 + 64;
  air.a[1][i] = -1.8;
  air.a[2][i] = 0.8;
  air.dragRoot(0, -0.02, 1);
  assert.ok(Math.abs(air.a[1][i] + 1.8) < 0.03);
  air.dragRoot(2, 0, 1);
  assert.ok(air.a[0][i] > 0.5);
  assert.equal(air.a[0][i - 35 * 144], 0);
});

test("a slow rub or short strike fails, sustained fast contact lights", () => {
  const m = new Match();
  m.strike(350, 35);
  m.strike(10, 500);
  assert.equal(m.state, "fresh");
  for (let n = 0; n < 10; n++) m.strike(10, 480);
  assert.equal(m.state, "lit");
});
test("gentle motion preserves combustion, flick extinguishes, smoke rises and fades", () => {
  const m = new Match();
  m.strike(110, 500);
  for (let n = 0; n < 70; n++) m.tick(1, 0);
  assert.equal(m.state, "lit");
  for (let n = 0; n < 4; n++) m.tick(27, 0);
  assert.equal(m.state, "out");
  m.strike(150, 500);
  assert.equal(m.state, "out");
  for (let n = 0; n < 60; n++) m.tick();
  const density = () => m.air.a[5].reduce((a, b) => a + b, 0);
  let peak = density();
  assert.ok(m.air.a[5].slice(0, 120 * 144).some((x) => x > 0.001));
  for (let n = 0; n < 230; n++) m.tick();
  assert.ok(density() < peak * 0.2);
});
test("stationary flame progresses along wood and consumes finite fuel", () => {
  const m = new Match();
  m.strike(110, 500);
  while (m.state === "lit" && m.age < 3000) m.tick();
  assert.equal(m.state, "out");
  assert.ok(m.front > 39 && m.age > 1000);
  assert.ok(m.wood.every((w) => w.fuel >= 0 && w.fuel < 0.1));
  assert.ok(m.air.a.every((q) => q.every(Number.isFinite)));
  assert.ok(m.wood[0].lift > 20 && m.wood[0].lift < 87);
  assert.ok(m.wood[0].shrink > 8);
  for (let i = 1; i < m.wood.length; i++) {
    const a = m.wood[i - 1],
      b = m.wood[i];
    assert.ok(a.lift >= b.lift);
    const length = Math.hypot(8 + b.shrink - a.shrink, a.lift - b.lift);
    assert.ok(length > 7.69 && length <= 8.00001);
  }
});

test("spent ends contract independently toward the held wood without a jump on regrip", () => {
  const m = new Match();
  for (const i of [0, 1, 2, 3, 4, 5, 6, 7, 8]) {
    for (const w of [m.wood[i], m.wood[40 - i]]) {
      w.fuel = 0.01;
      w.curl = 0.045;
    }
  }
  m.bendWood(20);
  const head = m.wood[0],
    tail = m.wood[40];
  assert.ok(head.lift > 0 && head.shrink > 0 && head.bend === 0.29);
  assert.equal(tail.lift, head.lift);
  assert.equal(tail.shrink, -head.shrink);
  assert.equal(tail.bend, -head.bend);
  for (let i = 9; i <= 31; i++)
    assert.deepEqual(m.fiber(i), { u: 8 * i, lift: 0 });
  const original = m.wood.map((w) => ({ ...w }));
  for (const grip of [0, 36, 4, 40, 20]) {
    m.bendWood(grip);
    for (let i = 0; i <= 40; i++) {
      const w = m.wood[i];
      for (const k of ["lift", "shrink", "turn", "bend"])
        assert.ok(Math.abs(w[k] - original[i][k]) < 1e-10);
      const index = i ? i - 0.35 : 0;
      assert.ok(Math.abs(m.station(m.fiber(index).u) - index) < 1e-10);
    }
  }
});

test("heating opposite faces leaves opposite permanent bends", () => {
  for (const face of [1, -1]) {
    const m = new Match();
    m.setAngle(0);
    const zone = m.fires[0];
    zone.move(m, 12);
    zone.first = zone.last = 12;
    const w = m.wood[12];
    w.rate = 1;
    w.fuel = 0.01;
    for (let i = 0; i < 70; i++) {
      zone.air.a[2][64 + 144 * (147 - face * 3)] = 1.4;
      m.heatWood();
    }
    m.bendWood(34);
    assert.ok(w.curl * face > 0 && m.wood[0].lift * face > 0);
    assert.equal(m.wood[34].lift, 0);
  }
});

test("a fire traveling in from the plain end leaves the intact red end in place", (t) => {
  t.mock.method(Math, "random", () => 0.5);
  const m = new Match();
  m.igniteAt(40, true);
  for (let i = 0; i < 501; i++) m.tick(0, 0, undefined, 0, 0, 8);
  assert.equal(m.state, "lit");
  assert.ok(m.front < 35 && m.front > 25 && !m.headUsed);
  assert.ok(m.wood[40].lift > 0.25 && m.wood[40].shrink < -1);
  assert.deepEqual(m.fiber(0), { u: 0, lift: 0 });
  assert.deepEqual(m.fiber(8), { u: 64, lift: 0 });
  const f = m.fires[0],
    { u, lift } = m.fiber(f.front);
  assert.equal(f.x, m.offsetX(u, lift));
  assert.equal(f.y, m.offsetY(u, lift));
});

const { RoomSmoke } = require("./physics");

test("only wood intersecting the hot stream absorbs heat from it", () => {
  for (const sign of [-1, 1]) {
    const m = new Match();
    m.setAngle((sign * Math.PI) / 4);
    const heat = m.air.a[2];
    // Put a narrow hot stream above and to the right of the head.
    for (let y = 130; y < 144; y++) heat.fill(0.88, y * 144 + 69, y * 144 + 82);
    const total = () => heat.reduce((a, b) => a + b, 0);
    const before = total();
    m.heatWood();
    const absorbed = m.wood.reduce((s, w) => s + w.heat, 0);
    assert.equal(absorbed > 0, sign < 0);
    assert.ok(Math.abs((before - total()) / 0.18 - absorbed / 0.0095) < 0.0001);
    assert.ok(heat.every((v) => v >= 0));
  }
});

test("the projected vapor source turns with the face that absorbed the heat", () => {
  for (const side of [-1, 1]) {
    const m = new Match();
    m.setAngle(0);
    const zone = m.fires[0];
    zone.target = zone.first = zone.last = 12;
    zone.move(m, 12);
    const w = m.wood[12];
    for (let i = 0; i < 20; i++) {
      zone.air.a[2][64 + 144 * (147 - side * 3)] = 1;
      m.heatWood();
    }
    assert.ok(w.face * side > 0.7);
    zone.air.a[2].fill(0);
    m.setAngle(-0.72);
    w.bend = -0.12;
    w.rate = 1;
    let packet;
    zone.air.emit = (...q) => (packet = q);
    m.stepZone(zone, true, 0, 0, 0, 0);
    const theta = m.angle + w.bend;
    const dx = packet[0] - 64,
      dy = packet[1] - 146;
    assert.ok(side * (dx * Math.sin(theta) - dy * Math.cos(theta)) > 1.6);
    assert.ok(Math.abs(dx * Math.cos(theta) + dy * Math.sin(theta)) < 1e-6);
    for (let i = 0; i < 60; i++) m.heatWood();
    assert.ok(Math.abs(w.face) < 0.001);
  }
});

test("vapor follows opposite arcs across a pivot and each station contributes once", () => {
  const m = new Match();
  const zone = m.fires[0];
  zone.target = 14;
  zone.first = 10;
  zone.last = 18;
  zone.move(m, 14);
  for (let i of [10, 14, 18]) {
    const w = m.wood[i];
    w.heat = 0.55;
    w.rate = 1;
    w.lift = 0.7 * (i - 14);
    w.shrink = (14 - i) * 0.17;
  }
  const ux = m.ux,
    uy = m.uy;
  m.setAngle(m.angle + 0.16);
  const du = m.ux - ux,
    dv = m.uy - uy;
  const packets = [];
  zone.air.emit = (...q) => packets.push(q);
  m.stepZone(zone, true, -zone.u * du, -zone.u * dv, du, dv);
  assert.equal(packets.length, 3);
  let k = 0;
  for (const i of [10, 14, 18]) {
    const w = m.wood[i],
      u = 8 * i + w.shrink - zone.u;
    const dx = (u * du + w.lift * dv) / 2,
      dy = (u * dv - w.lift * du) / 2;
    const x = 64 + m.offsetX(u, w.lift) / 2,
      y = 146 + m.offsetY(u, w.lift) / 2;
    const q = packets[k++];
    assert.ok(Math.abs(q[7] - dx) < 1e-6 && Math.abs(q[8] - dy) < 1e-6);
    assert.ok(Math.abs(q[0] - x) < 1e-6 && Math.abs(q[1] - y) < 1e-6);
    // One continuous path per station, with both endpoints and all of
    // its share of the available vapor.
    assert.ok(Math.abs(q[9].dx - dx) < 1e-6 && Math.abs(q[9].dy - dy) < 1e-6);
    assert.ok(Math.abs(q[4] - 0.156 * 0.429) < 1e-6);
  }
});

test("raising the handle speeds the burn and lowering it leaves more wood", (t) => {
  t.mock.method(Math, "random", () => 0.5);
  const burn = (angle) => {
    const m = hotMatch();
    for (let i = 0; i < 80; i++) m.tick();
    m.setAngle(angle);
    let output = 0;
    for (let i = 0; i < 300; i++) {
      m.tick();
      output += m.power;
    }
    assert.equal(m.state, "lit");
    assert.ok(m.air.a.every((q) => q.every(Number.isFinite)));
    return {
      front: m.front,
      fuel: m.wood.reduce((s, w) => s + w.fuel, 0),
      output,
    };
  };
  const raised = burn(-Math.PI / 4),
    flat = burn(0),
    lowered = burn(Math.PI / 4);
  assert.ok(raised.front > flat.front && flat.front > lowered.front);
  assert.ok(raised.fuel < flat.fuel && flat.fuel < lowered.fuel);
  assert.ok(raised.output > flat.output && flat.output > lowered.output);
});

test("the dipped region helps the flame catch once and shares its fuel budget", (t) => {
  t.mock.method(Math, "random", () => 0.5);
  const m = new Match();
  assert.ok(m.wood[1].paraffin > m.wood[6].paraffin && m.wood[6].paraffin > 0);
  assert.ok(m.wood.slice(7).every((w) => w.paraffin === 0));
  const starter = m.wood[2],
    bare = m.wood[16];
  for (const w of [starter, bare]) {
    w.heat = 0.28;
    w.burning = true;
  }
  const wax = starter.paraffin;
  m.spread(true);
  assert.ok(starter.rate > 0 && bare.rate === 0);
  assert.ok(Math.abs(wax - starter.paraffin - (1 - starter.fuel)) < 1e-10);
  for (let i = 0; i < 48; i++) m.spread(true);
  assert.equal(starter.paraffin, 0);
  assert.ok(starter.fuel > 0.4);
  starter.heat = 0.28;
  m.spread(true);
  assert.equal(starter.rate, 0);
});

test("heat conducted into char leaves the hot wood by the same amount", () => {
  const m = new Match();
  m.wood[20].heat = 0.8;
  m.wood[19].fuel = 0;
  m.spread(false);
  const recovered = m.wood.reduce((s, w) => s + w.heat, 0);
  assert.ok(Math.abs(recovered - 0.8 * (1 - 0.019)) < 1e-10);
  assert.ok(m.wood[19].heat > 0 && m.wood[19].heat < m.wood[21].heat / 4);
});

test("radiant preheating follows the hot plume across the wood without contact", () => {
  const side = (dx, hot) => {
    const m = new Match();
    m.setAngle(0);
    m.front = 20;
    const [, , heat, , , , soot] = m.air.a;
    for (let y = 125; y <= 131; y++)
      for (let x = 60 + dx; x <= 68 + dx; x++) {
        heat[y * 144 + x] = hot ? 1 : 0.1;
        soot[y * 144 + x] = 0.3;
      }
    m.heatWood();
    assert.ok(m.wood.every((w) => w.heat === 0));
    m.warmByRadiation(m.fires[0]);
    return m.wood[24].heat;
  };
  assert.equal(side(16, false), 0);
  assert.ok(side(16, true) > side(-16, true) * 2);
});

test("a level 40 mm splint burns on the scale of tens of seconds", (t) => {
  t.mock.method(Math, "random", () => 0.5);
  const m = new Match();
  m.setAngle(0);
  m.strike(120, 700);
  let arrival = 0;
  while (m.state === "lit" && m.age <= 30 * 60) {
    m.tick();
    if (!arrival && m.wood[20].burning) arrival = m.age;
  }
  assert.ok(arrival > 8 * 60 && arrival < 15 * 60);
  assert.equal(m.state, "out");
  assert.ok(m.age >= 20 * 60 && m.age <= 30 * 60);
  assert.ok(m.wood.every((w) => w.fuel < 0.03 && w.paraffin === 0));
});

test("a weakening flame can recover on a turn, or die above intact wood without a gust", (t) => {
  t.mock.method(Math, "random", () => 0.5);
  const run = (rescue) => {
    const m = new Match();
    m.strike(120, 700);
    // Pivot about the flame, with the same gentle motion in each run.
    function turn(degrees, until) {
      const a = m.angle,
        start = m.age;
      while (m.state === "lit" && m.age < until) {
        const u = Math.min(1, (m.age - start + 1) / 42),
          x = m.ux,
          y = m.uy;
        m.setAngle(a + ((degrees * Math.PI) / 180 - a) * u * u * (3 - 2 * u));
        const du = m.ux - x,
          dv = m.uy - y,
          r = m.front * 8;
        m.tick(-r * du, -r * dv, 0, du, dv);
      }
    }
    while (m.age < 170) m.tick();
    const high = m.power;
    turn(60, 290);
    assert.ok(m.power > 0 && m.power < high * 0.5);
    const low = m.power;
    turn(rescue ? -26 : 60, 510);
    if (rescue) {
      assert.equal(m.state, "lit");
      assert.ok(m.power > low * 2 && m.front > 12);
    } else {
      // The last faint vapor can persist a few ticks after useful
      // heat release has fallen away. No further wood should catch.
      assert.ok(m.power < 0.01);
      turn(60, 516);
      assert.equal(m.state, "out");
      assert.equal(m.blowoff, 0);
      assert.ok(m.wood.slice(10).every((w) => w.fuel === 1));
    }
  };
  run(false);
  run(true);
});

test("the hand turns about the same fibres as the fire travels, including on a curved shaft", () => {
  const m = new Match(),
    hand = new MatchHand();
  for (let i = 0; i < 28; i++) {
    m.wood[i].curl = 0.014;
    m.wood[i].fuel = 0.02;
  }
  m.bendWood();
  hand.index = 13;
  const { u, lift } = m.fiber(hand.index);
  assert.ok(lift > 0 && u > 104);
  for (let station = 0; station <= 40; station += 0.25)
    assert.ok(Math.abs(m.station(m.fiber(station).u) - station) < 1e-10);
  const originX = m.offsetX(u, lift),
    originY = m.offsetY(u, lift);
  let x = 0,
    y = 0,
    peak = 0;
  for (let i = 0; i < 90; i++) {
    m.front = i * 0.4;
    const [dx, dy] = hand.step(m, 0.7, false);
    x += dx;
    y += dy;
    assert.ok(Math.abs(x + m.offsetX(u, lift) - originX) < 1e-9);
    assert.ok(Math.abs(y + m.offsetY(u, lift) - originY) < 1e-9);
    if (i === 0) assert.ok(hand.speed > 0 && hand.speed < 0.01);
    peak = Math.max(peak, hand.speed);
  }
  assert.ok(peak > 0.02 && peak <= 0.025);
  assert.equal(m.angle, 0.7);
  assert.ok(Math.hypot(x, y) > 75);
});

test("the grip favors cool wood when the usual handle catches", () => {
  const m = new Match(),
    hand = new MatchHand();
  hand.choose(m);
  assert.equal(hand.index, 34);
  for (let i = 30; i <= 40; i++) m.wood[i].burning = true;
  hand.choose(m);
  assert.ok(hand.index <= 25);
  const still = hand.index;
  m.front = 3;
  hand.choose(m);
  assert.equal(hand.index, still);
});

test("hand motion is bounded, larger at the head and settles without drift", (t) => {
  let seed = 8639;
  t.mock.method(
    Math,
    "random",
    () => (seed = (seed * 16807) % 2147483647) / 2147483647,
  );
  const m = new Match(),
    hand = new MatchHand(),
    target = m.angle;
  let x = 0,
    y = 0,
    head = 0,
    grip = 0,
    peak = 0;
  for (let i = 0; i < 3600; i++) {
    const [dx, dy] = hand.step(m, target, true);
    peak = Math.max(peak, Math.hypot(dx, dy));
    x += dx;
    y += dy;
    head += x * x + y * y;
    grip += hand.x ** 2 + hand.y ** 2;
  }
  assert.ok(head > grip * 1.15 && head / 3600 < 6);
  assert.ok(peak < 2 && peak > 0.45);
  const [dx, dy] = hand.step(m, target, false);
  assert.ok(Math.hypot(x + dx, y + dy) < 1e-8);
  assert.equal(m.angle, target);
  assert.deepEqual(hand.step(m, target, false), [0, 0]);
});

test("the wake originates on the curled splint and follows local rotation", () => {
  const flow = new RoomAir(),
    m = new Match();
  const calls = [];
  flow.sweep = (...args) => calls.push(args);
  m.wood[0].lift = 46;
  m.wood[0].shrink = 13;
  flow.moveMatch(m, 200, 260, 2, 4, 0.01, 0.02);
  const [x, y, X, Y] = calls[0];
  assert.equal(X, 200 + m.offsetX(13, 46));
  assert.equal(Y, 260 + m.offsetY(13, 46));
  assert.ok(Math.abs(X - x - (2 + 0.13 + 0.92)) < 1e-10);
  assert.ok(Math.abs(Y - y - (4 + 0.26 - 0.46)) < 1e-10);
});

test("only consumed splint supplies carbon and trapped smoke, with no new gas flame", (t) => {
  t.mock.method(Math, "random", () => 0.5);
  const m = new Match();
  const w = m.wood[14];
  w.burning = true;
  w.heat = 1;
  for (let i = 0; i < 60; i++) m.spread(true);
  assert.ok(Math.abs(0.15 * (1 - w.fuel) - w.carbon) < 1e-10);
  const carbon = w.carbon,
    residue = w.residue;
  assert.ok(residue > 0 && residue < 0.12 * (1 - w.fuel));
  m.state = "out";
  const cold = m.wood[26];
  cold.heat = w.heat;
  let released = 0;
  for (let i = 0; i < 180; i++) {
    m.spread(false);
    m.afterglow(false, 0, 0, 0, 0);
    if (i === 0) assert.ok(w.ember > 0 && w.fume > 0);
    assert.equal(cold.ember, 0);
    assert.equal(cold.fume, 0);
    assert.ok(!w.burning && w.residue >= 0 && w.carbon >= 0);
    released += w.fume;
  }
  assert.equal(w.ember, 0);
  assert.equal(w.fume, 0);
  assert.ok(w.oxidized > 0 && Math.abs(w.oxidized + w.carbon - carbon) < 1e-10);
  assert.ok(released > 0 && Math.abs(w.residue + released - residue) < 1e-10);
});

test("the passing flame leaves a moving band of embers without creating extra fuel", (t) => {
  t.mock.method(Math, "random", () => 0.5);
  const m = new Match(),
    smoke = new RoomSmoke();
  const originalWood = m.wood[5].fuel - m.wood[5].paraffin;
  m.strike(160, 710);
  let first, last, spent;
  for (let n = 0; n < 530; n++) {
    m.tick();
    const w = m.wood[5];
    const woodSpent = originalWood - (w.fuel - w.paraffin);
    assert.ok(Math.abs(0.15 * woodSpent - w.carbon - w.oxidized) < 1e-10);
    assert.equal(m.state, "lit");
    if (w.ember > 0.01) {
      if (!first) first = n;
      last = n;
    }
    if (w.smoldering && !spent) {
      assert.ok(w.fume > 0 && w.ember > 0);
      spent = w.fuel;
      smoke.step(m, 0, 0, 0, 0);
      assert.ok(smoke.puffs.some((p) => p.lit));
      assert.ok(
        smoke.puffs.some(
          (p) => !p.lit && Math.abs(p.x - m.offsetX(40 + w.shrink, w.lift)) < 1,
        ),
      );
    }
  }
  assert.ok(first > 0 && last > first && last < 520);
  assert.equal(m.wood[5].fuel, spent);
  assert.equal(m.wood[5].ember, 0);
  assert.ok(m.wood.slice(10).some((w) => w.ember > 0.1));
});

test("a tilted coal draws only the oxygen available at each face before a turn", () => {
  const trial = (supply) => {
    const m = new Match(),
      w = m.wood[10];
    m.front = 10;
    m.setAngle(Math.PI / 4);
    w.heat = 0.95;
    w.carbon = 0.11;
    const d = m.air.a[4];
    d.fill(1);
    const top = 67 + 144 * 144,
      bottom = 61 + 150 * 144;
    d[top] = 1 - supply;
    d[bottom] = 0;
    const ux = m.ux,
      uy = m.uy;
    m.setAngle(0.43);
    const du = m.ux - ux,
      dv = m.uy - uy;
    m.afterglow(true, -80 * du, -80 * dv, du, dv);
    assert.ok(d[bottom] > 0);
    assert.ok(Math.abs(d[top] - (1 - supply) - supply * d[bottom]) < 1e-6);
    assert.ok(
      Math.abs(d[top] - (1 - supply) + d[bottom] - 16 * w.oxidized) < 1e-6,
    );
    assert.ok(m.air.a.every((field) => field.every(Number.isFinite)));
    return w.oxidized;
  };
  const one = trial(0);
  assert.ok(Math.abs(trial(1) - 2 * one) < 1e-9);
  assert.ok(Math.abs(trial(0.5) - 1.5 * one) < 1e-9);
});

test("oxygen starvation suppresses the ember while hot residue still vents", () => {
  const m = new Match();
  const w = m.wood[3];
  w.heat = 0.9;
  w.carbon = 0.1;
  w.residue = 0.035;
  m.air.a[4].fill(1);
  m.afterglow(false, 0, 0, 0, 0);
  assert.ok(w.ember === 0 && w.oxidized === 0 && w.fume > 0);
  m.air.a[4].fill(0);
  m.afterglow(false, 0, 0, 0, 0);
  assert.ok(w.ember > 0 && w.oxidized > 0);
  assert.ok(m.air.a[4].some((v) => v > 0));
});

test("moving air briefly fans a coal, then stronger airflow cools it faster", () => {
  function trial(speed, dx = 0) {
    const m = new Match(),
      flow = new RoomAir();
    flow.u.fill(speed);
    const w = m.wood[4];
    w.heat = 1;
    w.carbon = 0.13;
    w.residue = 0.02;
    let first,
      last = 0;
    for (let i = 0; i < 180; i++) {
      m.sampleDraft(flow, 310, 310);
      m.spread(false);
      m.afterglow(false, dx, 0, 0, 0);
      if (i === 0) first = w.ember;
      if (w.ember > 0) last = i;
    }
    return { first, last };
  }
  const calm = trial(0),
    breeze = trial(3.6),
    draft = trial(18);
  assert.ok(breeze.first > 1.5 * calm.first && breeze.last > calm.last);
  assert.ok(draft.last < calm.last && draft.last > 0 && breeze.last < 180);
  const carried = trial(3.6, 3.6);
  assert.equal(carried.last, calm.last);
  assert.ok(Math.abs(carried.first - calm.first) < 1e-6);
  assert.deepEqual(trial(-18), draft);
});

test("a preheated section that never burned cannot keep making smoke", () => {
  const m = new Match(),
    smoke = new RoomSmoke();
  m.state = "out";
  m.wood[3].heat = 0.66;
  m.wood[3].dose = 0.45;
  m.tick();
  smoke.step(m, 210, 310, 0, 0);
  assert.equal(smoke.puffs.length, 0);
  assert.equal(
    m.air.a[5].some((v) => v > 0),
    false,
  );
});

test("an angled match emits smoke from the curled wood and its wake follows the grip", (t) => {
  t.mock.method(Math, "random", () => 0.5);
  const m = new Match(),
    room = new RoomSmoke();
  m.state = "out";
  m.front = 16;
  m.setAngle(-Math.PI / 4);
  m.wood[4].heat = 1;
  m.wood[4].shrink = 2;
  m.wood[4].lift = 9;
  m.wood[4].residue = 0.025;
  m.afterglow(false, 0, 0, 0, 0);
  const r = Math.SQRT1_2 * Math.hypot(1, 0.18);
  room.step(m, 200, 300, 0, 0);
  assert.ok(room.puffs.length > 0);
  const p = room.puffs[0];
  assert.ok(Math.abs(p.x - (200 + (34 - 9) * r)) < 1e-6);
  assert.ok(Math.abs(p.y - (300 - (34 + 9) * r - 2.5)) < 1e-6);
  const flow = new RoomAir();
  flow.moveMatch(m, 200, 300, 0, 0, 0.02, 0.02);
  flow.step();
  assert.ok(flow.sample(flow.u, 304, 196) > 0);
  assert.ok(flow.sample(flow.v, 304, 196) > 0);
});

function tracer(x, y) {
  return { x, y, u: 0, v: 0, age: 0, heat: 1, life: 400, mass: 0.1 };
}
const SmokeLayer = require("./smoke");
test("cooling makes a visible trail that heat can evaporate without consuming it", () => {
  const room = new RoomSmoke(),
    air = new Candle().air;
  const hot = { air, x: 0, y: 0 };
  air.a[2].fill(0.93);
  air.a[4].fill(1); // Isolate reversible evaporation from oxidation.
  const a = { ...tracer(0, 0), condensed: 0, temperature: 1 };
  const b = { ...a, x: 200 };
  room.puffs = [a, b];
  const fog = new SmokeLayer(80, 80);
  const depth = (p) => {
    fog.clear();
    fog.deposit([p], 80 - p.x, 80 - p.y);
    return fog.depth.reduce((s, x) => s + x, 0);
  };
  const run = (fields, n) => {
    for (let i = 0; i < n; i++) {
      room.transport(fields);
      for (const p of [a, b]) assert.ok(p.condensed >= 0 && p.condensed <= 1);
    }
  };
  assert.equal(depth(a), 0);
  run([hot], 18);
  assert.equal(a.age, b.age);
  assert.equal(depth(a), 0);
  assert.ok(depth(b) > 0.8);
  run([], 18);
  assert.ok(a.condensed > 0.96);
  const visible = depth(a);
  run([hot], 10);
  assert.ok(depth(a) < visible * 0.02 && depth(b) > visible * 0.8);
  assert.equal(a.mass, b.mass);
  run([], 18);
  assert.ok(a.condensed > 0.96 && a.mass === 0.1);
  air.a[4].fill(0);
  run([hot], 3);
  assert.ok(a.mass < 0.6 * b.mass);
});

test("droplet fraction scales optical depth without changing dark soot", () => {
  const fog = new SmokeLayer(40, 40);
  const depth = (condensed, lit = false) => {
    fog.clear();
    fog.deposit(
      [
        {
          ...tracer(42, 41),
          age: 55,
          stretch: 0.6,
          shear: 0.3,
          condensed,
          lit,
        },
      ],
      0,
      0,
    );
    return fog.depth.reduce((a, b) => a + b, 0);
  };
  assert.equal(depth(0), 0);
  assert.ok(depth(1) > 0.6);
  assert.equal(depth(1), 4 * depth(0.25));
  assert.equal(depth(0, true), depth(1, true));
});

test("a uniform current translates a wisp, shear stretches it and still air relaxes it", () => {
  const room = new RoomSmoke(),
    flow = new RoomAir();
  const p = tracer(400, 300);
  room.puffs.push(p);
  flow.u.fill(1.4);
  room.transport([], flow);
  assert.ok(Math.abs(p.x - 401.4) < 0.001);
  assert.equal(p.stretch, 0);
  assert.equal(p.shear, 0);
  for (let j = 0; j < flow.height; j++)
    flow.u.fill(
      (flow.top + flow.cell * j - 300) * 0.13,
      j * flow.width,
      (j + 1) * flow.width,
    );
  for (let i = 0; i < 24; i++) room.transport([], flow);
  assert.ok(p.stretch > 0.2 && p.shear > 0);
  assert.ok(Math.hypot(p.stretch, p.shear) <= 1.60001);
  flow.u.fill(0);
  for (let i = 0; i < 70; i++) room.transport([], flow);
  assert.ok(Math.hypot(p.stretch, p.shear) < 0.02);
});
test("stretching a smoke column redistributes its density and preserves integrated depth", () => {
  const fog = new SmokeLayer(60, 60);
  function moment(stretch) {
    fog.clear();
    fog.deposit([{ ...tracer(60, 60), age: 95, stretch }], 0, 0);
    let mass = 0,
      x = 0,
      y = 0;
    fog.depth.forEach((d, i) => {
      mass += d;
      x += d * ((i % 60) - 30) ** 2;
      y += d * (Math.floor(i / 60) - 30) ** 2;
    });
    return { mass, x, y };
  }
  const a = moment(0),
    b = moment(1.3);
  assert.ok(Math.abs(a.x - a.y) < 1e-5 && b.x > 6 * b.y);
  assert.ok(Math.abs(b.mass / a.mass - 1) < 0.01);
});
test("smoke transmission multiplies through layers while scattered color follows the light", () => {
  const fog = new SmokeLayer(32, 32),
    data = new Uint8ClampedArray(32 * 32 * 4);
  const p = { ...tracer(32, 32), mass: 1, age: 60 };
  const render = (dim, blue, dist = 0) => {
    fog.shade(
      data,
      dim,
      blue === undefined ? [] : [{ x: 32 + dist, y: 32, power: 0.9, blue }],
    );
    const start = (16 * 32 + 16) * 4;
    return Array.from(data.slice(start, start + 4));
  };
  fog.deposit([p], 0, 0);
  const day = render(0),
    dark = render(1),
    warm = render(1, 0),
    far = render(1, 0, 300),
    jet = render(1, 1);
  assert.ok(day[0] > dark[0] && warm[0] > warm[2] && jet[2] > jet[0]);
  assert.ok(warm[0] > far[0] && far[0] > dark[0]);
  assert.equal(day[3], jet[3]);
  fog.deposit([p], 0, 0);
  const pair = render(1);
  assert.ok(Math.abs(1 - pair[3] / 255 - (1 - dark[3] / 255) ** 2) < 0.005);
  fog.clear();
  fog.deposit([{ ...p, lit: true }], 0, 0);
  const soot = render(1);
  assert.ok(soot[1] < dark[1] && soot[3] === dark[3]);
  fog.clear();
  assert.equal(render(1)[3], 0);
});

test("cropped smoke matches the full layer across two drifting trails and all edges", () => {
  const fog = new SmokeLayer(90, 120, 3);
  const lamp = [{ x: 90, y: 80, power: 0.7, blue: 0.2 }];
  for (const x of [-15, 15, 75, 150, 240, 272]) {
    fog.clear();
    assert.equal(fog.bounds, null);
    fog.deposit([{ ...tracer(x, 69), age: 74, stretch: 1.2, shear: 1 }], 0, 0);
    fog.deposit([tracer(0, 0)], 100, x < 100 ? 3 : 358);
    const all = new Uint8ClampedArray(90 * 120 * 4);
    const cropped = all.slice();
    fog.shade(all, 0.4, lamp);
    fog.shade(cropped, 0.4, lamp, fog.bounds);
    assert.deepEqual(cropped, all);
    assert.ok(fog.bounds.right - fog.bounds.left < 90);
  }
});

test("detached smoke survives both grid edges, rises, then disperses", () => {
  const m = new Match(),
    room = new RoomSmoke();
  const p = tracer(200, 180);
  room.puffs.push(p);
  for (let i = 0; i < 180; i++) {
    const dx = i < 40 ? 8 : i < 120 ? -8 : 0;
    room.step(
      m,
      i < 40 ? 200 + 8 * (i + 1) : Math.max(-120, 520 - 8 * (i - 39)),
      350,
      dx,
      0,
    );
  }
  assert.equal(room.puffs[0], p);
  assert.equal(p.x, 200);
  assert.ok(p.y < 120);
  for (let i = 0; i < 221; i++) room.step(m, -120, 350, 0, 0);
  assert.equal(room.puffs.length, 0);
});
test("a cold turn at the box keeps its full path across simulation ticks", () => {
  const flow = new RoomAir(),
    m = new Match();
  const points = [
    { x: 300, y: 540, ms: 20 },
    { x: 390, y: 540, ms: 30 },
    { x: 300, y: 540, ms: 10 },
    { x: 300, y: 510, ms: 0 },
  ];
  const segments = [];
  flow.moveMatch = (_, x, y, dx, dy) => segments.push([x, y, dx, dy]);
  let p = { x: 300, y: 400 };
  const ends = [];
  for (let left = 3; left; left--) {
    p = flow.approach(m, p.x, p.y, points, left);
    ends.push(p);
  }
  assert.deepEqual(ends, [
    { x: 300, y: 540 },
    { x: 360, y: 540 },
    { x: 300, y: 510 },
  ]);
  assert.deepEqual(segments, [
    [300, 540, 0, 140],
    [360, 540, 60, 0],
    [390, 540, 30, 0],
    [300, 540, -90, 0],
    [300, 510, 0, -30],
  ]);
  assert.deepEqual(points, []);
});

test("an unlit swipe leaves the same wake at the catch even with subpixel samples", () => {
  const m = new Match();
  const trace = (count) => {
    const flow = new RoomAir();
    const path = Array.from({ length: count }, (_, i) => ({
      x: 280 + (112 * (i + 1)) / count,
      y: 555 + (7 * (i + 1)) / count,
      ms: 50 / count,
    }));
    const end = flow.approach(m, 280, 555, path);
    assert.deepEqual(end, { x: 392, y: 562 });
    flow.step();
    assert.ok(flow.sample(flow.u, 338, 558) > 2);
    assert.ok(flow.lift.every((v) => v === 0));
    const catchWind = flow.sample(flow.u, 401, 562);
    assert.ok(catchWind > 1);
    return catchWind;
  };
  const single = trace(1);
  for (const n of [2, 6, 24, 480])
    assert.ok(Math.abs(trace(n) - single) < 0.003);
});

test("the wake is directional, speed dependent, local and transient", () => {
  const m = new Match();
  function impulse(dx, distance = 0) {
    const room = new RoomSmoke(),
      flow = new RoomAir();
    const p = tracer(200, 300 + distance);
    room.puffs.push(p);
    flow.moveMatch(m, 200 + dx / 2, 300, dx, 0, 0, 0);
    flow.step();
    room.step(m, 200 + dx / 2, 300, dx, 0, 0, 0, flow);
    const initial = p.x - 200;
    for (let i = 0; i < 100; i++) flow.step();
    assert.ok(Math.abs(flow.sample(flow.u, 200, 300)) < 0.025);
    return initial;
  }
  assert.equal(impulse(0), 0);
  assert.ok(impulse(10) > impulse(2));
  assert.ok(impulse(-10) < 0);
  assert.ok(Math.abs(impulse(10, 200)) < 1e-6);
});

test("a hand sweep produces a local return flow and decays, even with sparse input", () => {
  function replay(n) {
    const f = new RoomAir();
    for (let i = 0; i < n; i++) {
      const x = 340 + (220 * i) / n;
      f.stir(x, 300, x + 220 / n, 300, 200 / n, false);
    }
    for (let i = 0; i < 7; i++) f.step();
    const current = f.sample(f.u, 450, 300);
    assert.ok(current > 1 && f.sample(f.u, 450, 360) < 0);
    for (let i = 0; i < 195; i++) f.step();
    assert.ok(Math.abs(f.sample(f.u, 450, 300)) < 0.03);
    return current;
  }
  assert.ok(Math.abs(replay(1) - replay(36)) < 0.04);
});

test("hot gas draws surrounding air inward and leaves an updraft after extinction", (t) => {
  t.mock.method(Math, "random", () => 0.5);
  const f = new RoomAir(),
    m = hotMatch();
  assert.equal(f.sample(f.v, 450, 260), 0);
  for (let i = 0; i < 120; i++) {
    m.tick();
    m.air.warmRoom(f, 450, 310);
    f.step();
    m.air.sampleRoom(f, 450, 310);
  }
  assert.ok(f.sample(f.u, 410, 310) > 0.1 && f.sample(f.u, 490, 310) < -0.1);
  const hot = f.sample(f.v, 450, 260);
  assert.ok(hot < -0.5);
  // Stop adding heat and allow the air to coast.
  for (let i = 0; i < 15; i++) f.step();
  assert.ok(f.sample(f.v, 450, 260) < -0.1);
  for (let i = 0; i < 240; i++) f.step();
  assert.ok(Math.abs(f.sample(f.v, 450, 260)) < 0.05);
});

test("replacing the match leaves airborne smoke with its momentum", () => {
  const room = new RoomSmoke(),
    flow = new RoomAir();
  const p = { ...tracer(300, 230), u: 2, v: -3 };
  room.puffs.push(p);
  room.transport([], flow);
  assert.equal(room.puffs[0], p);
  assert.ok(p.u > 1.95 && p.v < -2.9 && p.age === 1);
});

test("match smoke and wick smoke at the same point follow the same air, even when cold", () => {
  const f = new RoomAir(),
    c = new Candle(),
    m = new Match(),
    room = new RoomSmoke();
  const a = { ...tracer(412, 307), heat: 0, age: 189 },
    b = { ...a, x: 12, y: -93 };
  room.puffs.push(a);
  c.smoke.puffs.push(b);
  f.stir(341, 307, 471, 307, 240, false);
  for (let i = 0; i < 20; i++) {
    f.step();
    room.transport([{ air: m.air, x: 400, y: 400, owner: room }], f);
    c.tick(m, 250, 250, f, 400, 400);
    assert.ok(Math.hypot(a.x - 400 - b.x, a.y - 400 - b.y) < 1e-6);
  }
  assert.ok(a.x > 435);
});

test("the curling wick leaves airborne fuel, smoke and the relight trail in room coordinates", (t) => {
  t.mock.method(Math, "random", () => 0.5);
  for (const size of [1, 0.82]) {
    const c = new Candle(),
      w = c.wax,
      m = new Match();
    c.heat = c.retained = 0.8;
    c.cool = 34;
    w.supply.warmth = 0.85;
    w.supply.vapor = 0.15;
    // Mark cold gas where buoyancy cannot move it. Also follow a
    // cold puff and a warm parcel with known rise and zero crosswind.
    c.air.a[3][144 * 95 + 35] = 1;
    const puff = { ...tracer(-52, -83), age: 100, heat: 0 };
    c.smoke.puffs.push(puff);
    const parcel = { x: 0.25, y: -4, charge: 0.04, remaining: 1 };
    c.path.push(parcel);
    const field = { air: c.air, x: 234, y: 134, owner: c.smoke };
    const other = { air: m.air, x: 810, y: 540 };
    c.warmWax = () => {
      for (const p of w.braid) {
        p.x += 1.21;
        p.y -= 0.31;
      }
    };
    c.tick(m, 500, 400, undefined, 234, 134, [field, other], size);
    const dx = field.x - 234,
      dy = field.y - 134;
    const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-7);
    close(dx, 1.21 * size);
    close(dy, (w.recession - 0.31) * size);
    assert.equal(other.x, 810);
    assert.equal(other.y, 540);
    assert.equal(c.path.at(-1), parcel);
    close(puff.x + dx, -52);
    close(puff.y + dy, -83);
    close(parcel.x + dx, 0.25);
    close(parcel.y + dy, -4.5);
    let total = 0,
      x = 0,
      y = 0;
    const gas = c.air.a[3];
    for (let i = 0; i < gas.length; i++) {
      total += gas[i];
      x += gas[i] * ((i % 144) - 35);
      y += gas[i] * (Math.floor(i / 144) - 95);
    }
    close(total, 1);
    close((2 * x) / total + dx, 0);
    close((2 * y) / total + dy, 0);
  }
});

test("the returning flash moves once as the wick changes position", (t) => {
  t.mock.method(Math, "random", () => 0.5);
  function spark(shift) {
    const c = new Candle(),
      m = new Match();
    c.heat = c.retained = 0.8;
    c.cool = 35;
    c.wax.supply.vapor = 0.08;
    c.wax.supply.warmth = 0.9;
    for (let i = 1; i <= 9; i++)
      c.path.push({ x: 0, y: -5 * i, charge: 0.05, remaining: 1 });
    c.flash = c.path.at(-1);
    const positions = [];
    c.air.emit = (x, y, r, h, fuel) => positions.push([x, y, fuel]);
    c.warmWax = () => {
      c.wax.tip.x += shift;
      c.wax.tip.y -= shift * 0.5;
    };
    c.tick(m, 400, 0);
    assert.ok(c.flash && positions.length >= 2);
    return positions.map(([x, y, q]) => [
      2 * x + shift,
      2 * y - shift * 0.5,
      q,
    ]);
  }
  const still = spark(0),
    moved = spark(1.5);
  assert.equal(still.length, moved.length);
  for (const [i, p] of still.entries())
    for (const [j, v] of p.entries())
      assert.ok(Math.abs(v - moved[i][j]) < 1e-9);
});

test("an old wisp can rise through another flame and lose material only in oxygenated hot gas", () => {
  const room = new RoomSmoke(),
    c = new Candle();
  const field = { air: c.air, x: 124, y: 245, owner: c.smoke };
  c.air.a[1].fill(-2);
  const pass = (heat, deficit, lit = false, x = 124) => {
    const p = { ...tracer(x, 195), mass: 1, age: 164, heat: 0, lit };
    room.puffs = [p];
    c.air.a[2].fill(heat);
    c.air.a[4].fill(deficit);
    room.transport([field]);
    return p;
  };
  const cold = pass(0, 0),
    depleted = pass(1, 1),
    hot = pass(1, 0),
    soot = pass(1, 0, true);
  assert.equal(cold.mass, 1);
  assert.equal(cold.y, 195);
  assert.ok(hot.y < 194.3 && hot.y === depleted.y);
  assert.equal(depleted.mass, 1);
  assert.ok(hot.mass < soot.mass && soot.mass < 1);
  const rim = pass(1, 0, false, 124 - 2 * 62.99);
  assert.ok(rim.mass > 0.999 && rim.heat < 0.001 && rim.y > 194.999);
  assert.deepEqual(pass(1, 0, false, 400), { ...cold, x: 400 });
});

test("projected plumes share smoke without doubling the pull or the oxidation", () => {
  const room = new RoomSmoke(),
    candle = new Candle(),
    jet = new FireBowl();
  const a = { air: candle.air, x: 20, y: 30 },
    b = { air: jet.air, x: 20, y: 30, sx: 1.08, sy: 0.65 };
  for (const f of [a, b]) {
    f.air.a[2].fill(1);
    for (let j = 0; j < 180; j++) {
      const s = (j - 147) * 0.02;
      f.air.a[0].fill(s, 144 * j, 144 * (j + 1));
      f.air.a[1].fill(-2, 144 * j, 144 * (j + 1));
    }
  }
  const pass = (fields, ox = 0, oy = 0) => {
    const p = { ...tracer(20 - ox, 4 - oy), heat: 0, stretch: 0.6, shear: 0.2 };
    room.puffs = [p];
    room.transport(fields, null, ox, oy);
    return { ...p, x: p.x + ox, y: p.y + oy };
  };
  const single = pass([a]),
    twice = pass([a, a]),
    jetOnly = pass([b]),
    both = pass([a, b]);
  for (const k of ["u", "v", "mass", "stretch", "shear", "x", "y"]) {
    assert.ok(Math.abs(single[k] - twice[k]) < 1e-10);
    assert.ok(Math.abs(both[k] - pass([b, a], 20, 30)[k]) < 1e-10);
    assert.ok(Math.abs(both[k] - 0.5 * (single[k] + jetOnly[k])) < 1e-10);
  }
  assert.ok(Math.abs(jetOnly.v / single.v - 0.65) < 1e-6);
  assert.ok(Math.abs(jetOnly.u / single.u - 1.08 / 0.65) < 1e-6);
  assert.ok(jetOnly.shear > single.shear);
});

test("one sweep reaches the nearer flame first and then bends both", (t) => {
  t.mock.method(Math, "random", () => 0.5);
  const f = new RoomAir(),
    m = hotMatch(),
    c = new Candle();
  c.heat = 1;
  c.lit = true;
  function tick() {
    c.air.warmRoom(f, 300, 340);
    m.air.warmRoom(f, 475, 340);
    f.step();
    c.air.sampleRoom(f, 300, 340);
    m.air.sampleRoom(f, 475, 340);
    c.tick(m, 175, 0, f, 300, 340);
    m.tick();
  }
  for (let i = 0; i < 90; i++) tick();
  for (let i = 0; i < 40; i++) {
    const x = 207.5 + i * 9;
    f.stir(x, 282, x + 9, 282, 16, false);
    tick();
    if (i === 7)
      assert.ok(c.air.crosswind > 0.4 && Math.abs(m.air.crosswind) < 0.15);
  }
  assert.ok(m.air.crosswind > 0.5 && c.air.crosswind > 0);
  for (const a of [m.air, c.air]) {
    a.profile();
    assert.ok(a.axis[117] > 6 && a.strength[117] > 0);
  }
  assert.ok(c.lit && m.state === "lit");
});

test("the same hand speed strains a match more against a draft than with it", (t) => {
  t.mock.method(Math, "random", () => 0.5);
  const f = new RoomAir(),
    a = hotMatch(),
    b = hotMatch();
  f.stir(310, 288, 500, 288, 200, true);
  f.step();
  for (const m of [a, b]) m.air.sampleRoom(f, 400, 300);
  a.tick(7, 0, 7);
  b.tick(-7, 0, 7);
  assert.ok(a.wind < 7 && b.wind > 7);
  assert.ok(a.attachment > b.attachment);
});

test("motion follows the draft in both axes even through a reversal between ticks", (t) => {
  t.mock.method(Math, "random", () => 0.5);
  const room = new RoomAir(),
    m = hotMatch(),
    fire = m.fires[0];
  room.u.fill(3);
  room.v.fill(-4);
  fire.air.sampleRoom(room, 450, 370);
  fire.sampleWind(3, -4, 5);
  assert.equal(fire.wind, 0);
  fire.sampleWind(-3, 4, 5);
  assert.equal(fire.wind, 10);
  // A fast excursion and a slower return. The endpoint is identical.
  for (const side of [1, -1]) {
    m.beginMotion();
    m.sampleMotion(15 * side, -20 * side, 0, 0, 1000 / 60);
    m.sampleMotion(-15 * side, 20 * side, 0, 0, 100);
    fire.sampleWind(0, 0);
    assert.ok(Math.abs(fire.wind - (8 - side * 5)) < 1e-8);
    assert.equal(fire.motion.take(), undefined);
  }
});

test("vertical room flow adds to or counters the swipe at the wick and wax", (t) => {
  t.mock.method(Math, "random", () => 0.5);
  const room = new RoomAir(),
    c = burningCandle();
  for (let i = 0; i < 600; i++) c.wax.step(true, 1);
  const initial = c.attachment;
  room.v.fill(-6);
  c.air.sampleRoom(room, 360, 388);
  c.gust.pulseY = 6;
  c.holdFlame();
  c.warmWax();
  assert.equal(c.wind, 0);
  assert.equal(c.wax.moving, false);
  c.gust.pulseY = 0;
  c.holdFlame();
  const up = c.wind;
  room.v.fill(6);
  c.air.sampleRoom(room, 360, 388);
  c.holdFlame();
  assert.ok(up > 0 && c.wind > up);
  c.gust.pulseY = 6;
  c.holdFlame();
  c.warmWax();
  assert.ok(c.wind > 9 && c.attachment < initial && c.wax.moving);
});

test("hot fuel reacts with available oxygen and leaves transported soot", () => {
  const air = new Match().air;
  const [, , heat, vapor, deficit] = air.a;
  heat.fill(0.8);
  vapor.fill(0.5);
  deficit.fill(1);
  const center = 144 * 90 + 72;
  air.step(0, 0);
  // Oxygen-starved gas loses no fuel to chemistry. Rising into fresh
  // air dilutes the remaining fuel only after that reaction step.
  assert.equal(air.b[3][center], 0.5);
  assert.equal(air.a[7][center], 0);
  const diluted = air.a[3][center];
  assert.ok(diluted < 0.5 && diluted > 0.49);
  air.a[4].fill(0);
  air.step(0, 0);
  assert.ok(air.b[3][center] < diluted && air.a[3][center] < diluted);
  assert.ok(air.a[6][center] > 0 && air.a[7][center] > 0);
  air.a[3].fill(0);
  const carbon = air.a[6][center];
  air.step(0, 0);
  assert.ok(air.b[6][center] < carbon);
  assert.ok(air.a[6][center] > 0 && air.a[6][center] < carbon);
});

test("front mixing conserves heat, motion and composition across the hot and cold gas", () => {
  const air = new FireBowl().air;
  const k = 144 * 100 + 64;
  const values = [-2, -3, 0.98, 0.76, 0.68, 0.3, 0.1, 0.15, 0.44, 0.14];
  values.forEach((v, i) => {
    air.a[i][k] = v;
  });
  const sum = (q) => q.reduce((a, b) => a + b, 0);
  const before = air.a.map(sum);
  for (let step = 0; step < 2; step++) {
    air.mixFront();
    const heat = air.a[2][k];
    assert.ok(heat < 0.93 && heat > 0);
    for (const [i, q] of air.a.entries()) {
      assert.ok(Math.abs(sum(q) - before[i]) < 0.00001);
      assert.ok(Math.abs(q[k] / values[i] - heat / values[2]) < 0.00001);
      assert.ok(
        q.every(
          (v) => v >= Math.min(0, before[i]) && v <= Math.max(0, before[i]),
        ),
      );
    }
    assert.ok(air.a[8].every((v, i) => v <= air.a[3][i]));
  }
});

test("a compressed thermal front exchanges more gas than a separating one", () => {
  const a = new Match().air;
  const [u, , h] = a.a,
    i = 144 * 100 + 64;
  const after = (speed, heat) => {
    u[i] = speed;
    u[i + 1] = 0;
    h[i] = heat;
    h[i + 1] = 0.45;
    a.exchange(i, i + 1, u);
    return h[i + 1];
  };
  const compressed = after(3, 0.85);
  assert.ok(compressed > after(-3, 0.85));
  assert.ok(compressed < 0.65);

  assert.equal(after(4, 0.45), Math.fround(0.45));
  assert.equal(u[i], 4);
});

test("fast rising gas entrains more air away from the base and retains its material ratios", () => {
  const a = new FireBowl().air;
  function place(y, speed) {
    const k = 144 * y + 64;
    const values = [0.5, -speed, 1.1, 0.5, 0.65, 0.4, 0.1, 0.2, 0.35, 0.05];
    values.forEach((v, i) => (a.a[i][k] = v));
    return k;
  }
  const low = place(136, 5),
    mid = place(80, 5),
    high = place(17, 5),
    slow = place(18, 1),
    still = place(19, 0),
    down = place(20, -5);
  const values = a.a.map((q) => q[high]);
  a.mixColumn();
  const heat = a.a[2];
  assert.ok(heat[high] < heat[mid] && heat[mid] < heat[low]);
  assert.ok(heat[high] < heat[slow] && heat[slow] < heat[low]);
  assert.equal(heat[still], heat[low]);
  assert.equal(heat[down], heat[low]);
  const dilution = heat[high] / values[2];
  assert.ok(dilution > 0.85 && dilution < 1);
  for (let i = 0; i < a.a.length; i++) {
    assert.equal(a.a[i][low], values[i]);
    assert.ok(Math.abs(a.a[i][high] / values[i] - dilution) < 1e-6);
  }
});

test("three overlapping fires share one oxygen limit independent of stepping order", () => {
  const center = 90 * 144 + 64;
  const sample = (reverse) => {
    const sources = [new Match().air, new Match().air, new Match().air];
    for (const [j, a] of sources.entries()) {
      a.a[2].fill(0.85);
      a.a[3].fill(1);
      a.a[4].fill([0.05, 0.18, 0.17][j]);
      for (let i = 0; i < j; i++) a.meet(sources[i], 0, 0);
    }
    for (const a of reverse ? sources.slice().reverse() : sources) a.step(0, 0);
    // Inspect the reaction buffer before transport and entrainment.
    // Dilution of moving vapor is separate from the amount burned.
    const losses = sources.map((a) => 1 - a.b[3][center]);
    for (const loss of losses)
      assert.ok(Math.abs(loss - (0.23 * 0.6) / 3) < 1e-6);
    const a = sources[0];
    const available = 1 - a.a[4][center],
      initial = a.a[3][center];
    a.step(0, 0);
    assert.ok(Math.abs(initial - a.b[3][center] - 0.23 * available) < 1e-6);
    return losses;
  };
  assert.deepEqual(sample(true), sample(false));
});

test("oxygen competition follows fractional offsets, vertical scaling and separation", () => {
  const center = 144 * 127 + 64;
  const run = (dx, dy) => {
    const a = new Match().air,
      b = new FireBowl().air;
    a.a[2][center] = 0.9;
    a.a[3][center] = 1;
    // 40 scene units above the first source. With a second source
    // 10 units higher and a half-height grid, sample row 117.
    b.a[4][144 * 117 + 62] = 1;
    a.meet(b, dx, dy, 1.1, 0.5);
    a.step(0, 0);
    // After transport the old buffer contains local reaction before it moved.
    return 1 - a.b[3][center];
  };
  assert.ok(Math.abs(run(4.4, -10)) < 1e-6);
  assert.ok(Math.abs(run(3.3, -10) - 0.115) < 1e-6);
  assert.ok(Math.abs(run(4.4, 10) - 0.23) < 1e-6);
  assert.ok(Math.abs(run(165, -10) - 0.23) < 1e-6);
});

test("a premixed jet burns in depleted gas without competing for ambient oxygen", () => {
  const i = 144 * 125 + 64;
  const a = new Match().air,
    b = new FireBowl().air;
  for (const z of [a, b]) {
    z.a[2][i] = 0.9;
    z.a[3][i] = 0.65;
  }
  b.a[8][i] = 0.65;
  a.a[4][i] = 1;
  b.a[6][i] = 0.8;
  a.meet(b, 0, 0);
  b.step(0, 0);
  a.step(0, 0);
  assert.ok(Math.abs(b.b[9][i] - 0.65 * 0.33) < 1e-6);
  assert.equal(b.b[7][i], 0);
  assert.ok(Math.abs(b.b[6][i] - 0.8) < 1e-6);
  assert.equal(b.b[4][i], 0);
  assert.equal(a.b[7][i], 0);
});

test("a neighboring hot column slows cooling without creating energy or fresh oxygen", () => {
  function trial(heat) {
    const a = new Match().air,
      b = new Match().air;
    const k = 144 * 121 + 64;
    a.a[2][k] = 0.75;
    a.a[3][k] = 0.1;
    a.a[4][k] = 1;
    b.a[2][k] = heat;
    a.meet(b, 0, 0);
    a.step(0, 0);
    assert.equal(a.b[7][k], 0);
    return a.b[2][k];
  }
  const cold = trial(0),
    warm = trial(0.44),
    hot = trial(1.6);
  assert.ok(cold < warm && warm < hot && hot < 0.75);
});

test("two equal overlapping sources retain more vapor and soot than separated sources", () => {
  const trial = (gap) => {
    const a = new Match().air,
      b = new Match().air;
    for (let i = 0; i < 75; i++) {
      a.meet(b, gap, 0);
      for (const f of [a, b]) {
        f.step(0, 0);
        f.emit(64, 146, 7.6, 0.51, 0.129, 0, 0);
      }
    }
    const sum = (k) => a.a[k].reduce((s, v) => s + v, 0);
    return {
      vapor: sum(3),
      soot: sum(6),
      reaction: sum(7),
      peak: Math.max(...a.a[4]),
    };
  };
  const together = trial(0),
    apart = trial(180);
  assert.ok(together.peak <= 0.5 && apart.peak > 0.5);
  assert.ok(together.vapor > apart.vapor * 1.3);
  assert.ok(together.soot > apart.soot * 1.1);
  assert.ok(together.reaction > 0 && together.reaction < apart.reaction);
});

test("sweeping a lit match leaves hot gas behind in either direction", () => {
  for (const sign of [-1, 1]) {
    const m = new Match();
    m.strike(160, 550, sign);
    for (let i = 0; i < 80; i++) m.tick();
    for (let i = 0; i < 22; i++) m.tick(sign * 7);
    assert.equal(m.state, "lit");
    const thermalMoment = m.air.a[2].reduce(
      (sum, h, i) => sum + h * ((i % 144) - 64),
      0,
    );
    assert.ok(sign * thermalMoment < 0);
    assert.ok(m.air.a[4].every((d) => d >= 0 && d <= 1));
    assert.ok(m.air.a[6].every((s) => s >= 0 && Number.isFinite(s)));
  }
});

const { Candle } = require("./physics");

test("a reduced plume heats the wick and clears after snuffing", (t) => {
  t.mock.method(Math, "random", () => 0.5);
  const match = new Match(), cold = new Match(), wick = new Candle();
  match.strike(160, 980);
  match.air.reduce();
  wick.air.reduce();
  for (let i = 0; i < 36; i++) match.tick();
  for (let i = 0; i < 48; i++) wick.tick(match, 0, 13);
  assert.ok(wick.lit && wick.air.release > 0);
  const air = wick.air;
  // A draft first arrests the existing lean, then carries it across.
  const initial = air.axis[127];
  for (let i = 0; i < 4; i++) {
    air.inflow.fill(0.65);
    wick.tick(cold, 0, 0);
  }
  assert.ok(air.axis[127] > initial + 2 && air.axis[127] > 0);
  wick.snuff();
  for (let i = 0; i < 160; i++) wick.tick(cold, 0, 0);
  assert.equal(air.peakHeat, 0);
  assert.ok(air.a[2].every((value) => value === 0));
  assert.ok(wick.smoke.puffs.length);
});

test("reduced jets reach the controls on high and stop heating on shutoff", () => {
  const bowl = new FireBowl();
  bowl.air.reduce();
  let previous = 0;
  for (const level of [1, 2, 3]) {
    bowl.setLevel(level);
    for (let i = 0; i < 75; i++) bowl.tick(82);
    assert.ok(bowl.air.release > previous);
    assert.equal(bowl.impact > 0.5, level === 3);
    previous = bowl.air.release;
  }
  bowl.setLevel(0);
  for (let i = 0; i < 75; i++) bowl.tick(82);
  assert.equal(bowl.impact, 0);
  assert.equal(bowl.air.release, 0);
  assert.equal(bowl.air.peakHeat, 0);
});

test("coarse smoke combines nearby emissions without losing mass or mixing trails", () => {
  const room = new RoomSmoke();
  room.coarse = true;
  for (let i = 0; i < 20; i++) room.release(i % 2, 0, 0, 0, 0.7, 0, 0.02, true);
  room.release(0, 0, 0, 0, 0.7, 0, 0.05, false);
  room.release(80, 0, 0, 0, 0.7, 0, 0.1, true);
  assert.equal(room.puffs.length, 3);
  assert.ok(Math.abs(room.puffs[0].mass - 0.4) < 1e-6);
});

function hotMatch() {
  const match = new Match();
  match.strike(130, 520);
  for (let n = 0; n < 36; n++) match.tick();
  return match;
}

test("heat just above the tip cannot light the braid, sustained contact can", (t) => {
  t.mock.method(Math, "random", () => 0.5);
  const m = new Match();
  m.strike(120, 730);
  const heat = m.air.a[2];
  const strip = (y) => {
    heat.fill(0);
    for (let j = 144; j < 163; j++)
      if (Math.abs(2 * (j - 147) - y) < 2.5)
        heat.fill(1, 144 * j + 60, 144 * j + 69);
  };
  const run = (c, y, n) => {
    strip(y);
    for (let i = 0; i < n; i++) c.tick(m, 0, 0);
  };
  const miss = new Candle(),
    continuous = new Candle(),
    split = new Candle(),
    foot = new Candle();
  run(miss, -8, 32);
  assert.ok(!miss.lit && miss.heat === 0);
  run(foot, 24, 32);
  assert.ok(!foot.lit && foot.heat > 0.2);
  assert.equal(foot.wax.tip.contact, 0);
  // Only a small conducted contribution reaches the free end.
  assert.ok(foot.wax.tip.dose > 0 && foot.wax.tip.dose < 1e-6);
  run(continuous, 0, 6);
  run(split, 0, 6);
  assert.ok(!continuous.lit && continuous.wax.tip.dose > 0.45);
  assert.equal(continuous.wax.braid[0].dose, 0);
  run(continuous, 0, 6);
  run(split, 10, 6);
  assert.ok(continuous.lit && !split.lit);
  assert.ok(
    split.wax.tip.dose > 0.2 && split.wax.tip.dose < split.wax.braid[12].dose,
  );
  run(split, -8, 95);
  assert.ok(!split.lit && split.heat < 0.01);
});

test("heat sampling follows the curl and scale of the cotton, and vapor contact follows the gas", () => {
  const m = new Match(),
    c = new Candle();
  m.strike(140, 780);
  for (const p of c.wax.braid) p.char = 1;
  c.wax.shape(0);
  const heat = m.air.a[2];
  for (const size of [1, 0.82]) {
    const p = c.wax.braid[11],
      tip = c.wax.tip;
    const x = (p.x - tip.x) * size,
      y = (p.y - tip.y) * size;
    heat.fill(0);
    for (let j = 145; j <= 149; j++) heat.fill(1, j * 144 + 62, j * 144 + 67);
    assert.ok(c.exposure(m, x, y, size) > 0.8 && p.contact > 0.8);
    assert.equal(tip.contact, 0);
    assert.ok(!c.vaporContact(m, x, y));
    assert.ok(c.vaporContact(m, 0, 0));
    assert.equal(c.exposure(m, -x, y, size), 0);
  }
});

test("one wax supply follows the hot surface on fresh and curled cotton at both cup scales", () => {
  const c = new Candle(),
    w = c.wax,
    air = c.air;
  for (const ticks of [1, 180]) {
    for (let t = 0; t < ticks; t++) w.step(true, 1);
    const x = w.vaporX,
      y = w.vaporY;
    assert.ok(
      Math.abs(w.braid.reduce((sum, p) => sum + p.flux, 0) - 1) < 1e-10,
    );
    assert.ok(w.tip.flux < 0.3);
    if (ticks === 1) assert.ok(x > -2.5 && x < 0 && y > 4);
    else assert.ok(x < -4 && y < 1.5);
    for (const size of [0.82, 1])
      for (const lit of [true, false]) {
        const r = lit ? 7.6 : 3,
          rate = lit ? 0.129 : 0.05;
        air.a.forEach((q) => q.fill(0));
        air.emitWick(w, size, r, 0.51, lit ? rate : 0, lit ? 0 : rate, 0);
        const source = air.a[lit ? 3 : 5];
        let total = 0,
          mx = 0,
          my = 0;
        for (let i = 0; i < source.length; i++) {
          total += source[i];
          mx += source[i] * 2 * ((i % 144) - 64);
          my += source[i] * 2 * (Math.floor(i / 144) - 147);
        }
        assert.ok(Math.abs(total - 0.5 * Math.PI * r * r * rate) < 1e-5);
        assert.ok(Math.abs(mx / total - size * x) < 0.025);
        assert.ok(Math.abs(my / total - size * y + (lit ? 2 : 0)) < 0.025);
        assert.ok(air.a[2].every((q) => q <= 0.51));
      }
  }
});

test("a hot patch lower on the braid shifts evaporation and the origin of a relight", () => {
  const c = new Candle(),
    w = c.wax,
    m = new Match();
  const p = w.braid[13];
  p.heat = 0.9;
  w.vaporSource();
  assert.equal(p.flux, 1);
  const x = 0.82 * (p.x - w.tip.x),
    y = 0.82 * (p.y - w.tip.y);
  c.heat = 0.8;
  c.cool = 38;
  w.supply.vapor = 0.06;
  c.traceVapor(m, 0, 0, 0.82);
  assert.equal(c.path.length, 1);
  assert.ok(Math.abs(c.path[0].x - x) < 1e-8);
  assert.ok(Math.abs(c.path[0].y - y + 0.5) < 1e-8);
  w.tip.heat = 0.9;
  w.vaporSource();
  const fresh = w.tip.flux;
  w.tip.char = 1;
  w.vaporSource();
  assert.ok(w.tip.flux > 0 && w.tip.flux < fresh);
});

test("a cold wick needs sustained heat and burns independently of the match", () => {
  const wick = new Candle(),
    match = new Match();
  for (let n = 0; n < 20; n++) wick.tick(match, 0, 0);
  assert.equal(wick.heat, 0);
  const source = hotMatch();
  for (let n = 0; n < 5; n++) wick.tick(source, 0, 13);
  assert.ok(wick.heat > 0 && !wick.lit);
  for (let n = 0; n < 24; n++) wick.tick(source, 0, 13);
  assert.ok(wick.lit);
  const pool = wick.pool;
  for (let n = 0; n < 100; n++) wick.tick(match, 0, 0);
  assert.ok(wick.lit && wick.pool > pool);
  assert.ok(wick.air.a[7].some((r) => r > 0.01));
  wick.swipe(-90, -44, 90, -44, 2000);
  wick.tick(match, 0, 0);
  assert.ok(wick.lit && wick.wind > 0);
  wick.swipe(90, -44, -90, -44, 80);
  for (let i = 0; i < 5; i++) wick.tick(match, 0, 0);
  assert.ok(!wick.lit && wick.air.crosswind < 0);
  for (let n = 0; n < 50; n++) wick.tick(match, 0, 0);
  assert.ok(wick.smoke.puffs.length > 0 && wick.heat < 1);
  assert.equal(wick.wind, 0);
  for (let n = 0; n < 610; n++) wick.tick(match, 0, 0);
  assert.equal(wick.active, false);
});

test("warm vapor carries ignition down to a snuffed wick and the opportunity expires", () => {
  const wick = new Candle(),
    m = hotMatch();
  for (let n = 0; n < 64; n++) wick.tick(m, 0, 12);
  assert.ok(wick.lit);
  wick.snuff();
  for (let n = 0; n < 32; n++) wick.tick(m, 0, 12);
  assert.ok(!wick.lit, "the same resting match must leave before relighting");
  for (let n = 0; n < 45; n++) wick.tick(m, 200, 0);
  const vapor = wick.path.find((p) => p.y < -42);
  assert.ok(vapor);
  wick.tick(m, vapor.x, vapor.y);
  assert.ok(wick.flash && !wick.lit);
  for (let n = 0; n < 30; n++) wick.tick(m, 200, 0);
  assert.ok(wick.lit);
  wick.snuff();
  for (let n = 0; n < 192; n++) wick.tick(m, 200, 0);
  assert.equal(wick.path.length, 0);
  for (let n = 0; n < 20; n++) wick.tick(m, vapor.x, vapor.y);
  assert.ok(!wick.lit && !wick.flash);
});

test("a flash travels with the rising vapor and dies if a gust breaks the connection", (t) => {
  t.mock.method(Math, "random", () => 0.5);
  function run(ms, side) {
    // Each trial needs the same incoming plume. Contact with the
    // cotton cools the gas and would otherwise bias later gusts.
    const m = hotMatch();
    const c = new Candle(),
      room = new RoomAir();
    const tx = () => 320 + c.wax.tip.x,
      ty = () => 340 + c.wax.tip.y + c.wax.recession;
    const tick = (x = 310, y = 0) => {
      c.air.warmRoom(room, tx(), ty());
      room.step();
      c.air.sampleRoom(room, tx(), ty());
      c.tick(m, x, y, room, tx(), ty());
    };
    for (let i = 0; i < 224; i++) tick(0, 12);
    c.snuff();
    for (let i = 0; i < 54; i++) tick();
    const aim = c.path.find((p) => p.y < -66);
    // Put the hot gas at the marker as in the assisted handoff. The
    // surface of the wood itself can be too cool to ignite vapor.
    assert.ok(c.vaporContact(m, 0, 9));
    tick(aim.x, aim.y + 9);
    assert.ok(c.flash && c.flash.y > -67 && !c.lit);
    tick();
    tick();
    assert.equal(c.flash, c.path.at(-1));
    const a = 90 * side;
    if (side) {
      room.stir(tx() - a, ty() - 37, tx() + a, ty() - 37, ms, true);
      c.swipe(-a, -37, a, -37, ms);
    }
    tick();
    assert.ok(c.air.release > 0);
    if (ms < 100) {
      assert.ok(!c.flash && !c.lit && !c.path.length);
      for (let i = 0; i < 36; i++) tick();
      assert.ok(!c.lit && c.path.length && c.smoke.puffs.length);
      return;
    }
    let lateral = 0,
      ticks = 0;
    while (c.flash && ++ticks < 30) {
      lateral = Math.max(lateral, c.flash.x * side);
      assert.equal(c.flash, c.path.at(-1));
      tick();
    }
    assert.ok(c.lit && !c.flash && !c.path.length);
    if (side) assert.ok(lateral > 5);
    return ticks;
  }
  const still = run(300, 0);
  for (const side of [-1, 1]) {
    assert.ok(run(280, side) > still);
    run(61, side);
  }
});

test("the wick uses its own charge before liquid reaches the foot and cannot refill from solid wax", () => {
  const wax = new Candle().wax,
    feed = wax.supply;
  const reserve = feed.reserve;
  for (let i = 0; i < 120; i++) feed.step(true, 1, 0, 1);
  assert.equal(feed.reserve, reserve);
  assert.ok(feed.wetMass < 2);
  const tip = feed.sections[3];
  for (let i = 0; i < 90; i++) feed.step(true, 1, 1, 1);
  assert.ok(feed.reserve < reserve && feed.sections[3] > tip);
  assert.ok(feed.sections[0] > feed.sections[3] && feed.vapor > 0.97);
  const drawn = feed.reserve;
  for (let i = 0; i < 700; i++) feed.step(true, 1, 0, 1);
  assert.ok(feed.vapor < 0.04 && feed.reserve === drawn);
  assert.ok(
    Math.abs(feed.reserve + feed.wetMass + feed.evaporated - feed.initial) <
      1e-7,
  );
});

test("a hot wick supplies more vapor on relight and more smoke when snuffed", (t) => {
  t.mock.method(Math, "random", () => 0.5);
  const m = hotMatch(),
    blank = new Match();
  function trial(duration) {
    const c = new Candle();
    for (let i = 0; i < 60 && !c.lit; i++) c.tick(m, 0, 13);
    assert.ok(c.lit);
    for (let i = 0; i < duration; i++) c.tick(blank, 400, 100);
    c.snuff();
    for (let i = 0; i < 38; i++) c.tick(blank, 400, 100);
    const smoke = c.smoke.puffs.reduce((s, p) => s + p.mass, 0);
    for (let i = 0; i < 60 && !c.lit; i++) c.tick(m, 0, 13);
    assert.ok(c.lit);
    const feed = c.wax.supply;
    return { smoke, vapor: feed.vapor };
  }
  const brief = trial(10),
    established = trial(215);
  assert.ok(established.smoke > 2 * brief.smoke);
  assert.ok(established.vapor > 1.35 * brief.vapor);
});

test("a full wax budget conserves mass through a nominal four-hour supply cycle", () => {
  const w = new Candle().wax,
    feed = w.supply;
  // Advance the transport model alone with a prescribed steady plume.
  let n = 0;
  for (; n < 900000 && !feed.spent; n++) {
    feed.step(true, 1, n > 80 ? 1 : 0, 1);
    if (n % 2000 === 0) {
      assert.ok(feed.sections.every((s) => s >= 0 && s <= feed.capacity));
      assert.ok(feed.reserve >= 0);
    }
  }
  assert.ok(feed.spent && Math.abs(n / 216000 - 4) < 0.01);
  assert.ok(
    Math.abs(feed.reserve + feed.wetMass + feed.evaporated - feed.initial) <
      0.00001,
  );
  assert.ok(w.recession > 33.9 && w.recession <= 34);
});

test("the last wick charge dwindles and an empty cup cannot re-ignite", (t) => {
  t.mock.method(Math, "random", () => 0.5);
  const c = burningCandle(),
    m = new Match(),
    s = c.wax.supply;
  s.reserve = 0;
  s.evaporated = s.initial - s.wetMass;
  const start = s.vapor;
  for (let i = 0; i < 180; i++) c.tick(m, 300, 0);
  assert.ok(c.lit && s.vapor < start * 0.7);
  for (let i = 0; i < 240; i++) c.tick(m, 300, 0);
  assert.ok(!c.lit && s.spent);
  const hot = hotMatch();
  for (let i = 0; i < 90; i++) c.tick(hot, 0, 13);
  assert.ok(!c.lit && !c.flash);
});

test("liquid advances out from the braid, freezes inward, and leaves a curled, charred tip", () => {
  const { wax } = new Candle();
  const { tip, braid, side: n } = wax;
  const start = { ...tip };
  const center = 41 * n + 40,
    outside = center + 21;
  const burn = (ticks) => {
    for (let i = 0; i < ticks; i++) wax.step(true, 1);
  };
  const cool = (ticks) => {
    for (let i = 0; i < ticks; i++) wax.step(false, 0);
  };
  burn(24);
  assert.equal(wax.pool, 0);
  assert.ok(tip.char > braid[10].char);
  burn(126);
  assert.equal(wax.liquid[center], 1);
  assert.equal(wax.liquid[outside], 0);
  assert.ok(tip.x > start.x + 3 && tip.y > start.y + 4);
  burn(1200);
  assert.equal(wax.liquid[outside], 1);
  assert.ok(tip.angle > Math.PI / 2 && tip.char === 1 && braid[0].char === 0);
  const full = wax.pool;
  cool(16);
  assert.ok(tip.heat > 0.45 && wax.pool > full * 0.9);
  cool(225);
  assert.ok(wax.liquid[outside] < 0.45 && wax.liquid[center] > 0.72);
  assert.ok(wax.pool > 0 && wax.pool < full);
  cool(1500);
  assert.equal(wax.pool, 0);
  assert.equal(wax.warm, false);
  assert.equal(wax.history[outside], 1);
  assert.ok(tip.char === 1 && tip.heat < 0.001 && tip.angle > Math.PI / 2);
  burn(140);
  assert.ok(tip.char === 1 && wax.pool > 0 && wax.pool < full);
});

test("a passing draft only moves liquid and the pool settles without a permanent tilt", (t) => {
  t.mock.method(Math, "random", () => 0.5);
  const wax = new Candle().wax;
  wax.disturb(19, 12);
  assert.ok(!wax.moving && wax.height.every((v) => v === 0));
  for (let i = 0; i < 600; i++) wax.step(true, 1);
  const energy = wax.energy.slice(),
    wet = wax.liquid.slice();
  assert.ok(!wax.moving);
  const at = (x, y = 42) => y * wax.side + x;
  let peak = 0;
  for (let i = 0; i < 210; i++) {
    wax.disturb(18 * 0.68 ** i, 0);
    let total = 0;
    for (let j = 0; j < wax.height.length; j++) {
      const z = wax.height[j];
      total += z;
      peak = Math.max(peak, Math.abs(z));
      if (wet[j] <= 0.5) assert.equal(z, 0);
    }
    assert.ok(Math.abs(total) < 0.0001);
    if (i === 4)
      assert.ok(wax.height[at(42)] > 0.12 && wax.height[at(34)] < -0.12);
    if (i === 20) assert.ok(wax.moving);
  }
  assert.ok(peak > 0.15 && peak < 0.5);
  assert.ok(!wax.moving && wax.height.every((v) => v === 0));
  assert.deepEqual(energy, wax.energy);
  assert.deepEqual(wet, wax.liquid);
  for (let i = 0; i < 5; i++) wax.disturb(-18 * 0.68 ** i, 0);
  assert.ok(wax.height[at(42)] < -0.12 && wax.height[at(34)] > 0.12);
  for (let i = 0; i < 800; i++) wax.step(false, 0, 0, 0, 10, 8);
  assert.ok(!wax.pool && !wax.moving);
});

test("a gust reaches the melt even as the flame leaves the wick", (t) => {
  t.mock.method(Math, "random", () => 0.5);
  const c = burningCandle(),
    m = new Match();
  for (let i = 0; i < 410; i++) c.wax.step(true, 1);
  c.swipe(-55, -37, 55, -37, 40);
  for (let i = 0; i < 6; i++) c.tick(m, 300, 0);
  assert.ok(!c.lit && c.wax.moving && Math.max(...c.wax.height) > 0.09);
  assert.ok(c.wax.pool > 0);
});

test("the melt footprint follows heat to either side of the wick", () => {
  const a = new Candle().wax,
    b = new Candle().wax;
  for (let i = 0; i < 330; i++) {
    a.step(true, 1, -14);
    b.step(true, 1, 14);
  }
  const centroid = (w) =>
    w.liquid.reduce((sum, f, i) => sum + f * (i % w.side), 0) /
    w.liquid.reduce((sum, f) => sum + f, 0);
  assert.ok(centroid(b) - centroid(a) > 5);
});

test("a tiny hover deflects rising heat, then dissipates without snuffing", (t) => {
  t.mock.method(Math, "random", () => 0.5);
  const m = new Match();
  const sweep = (direction) => {
    const c = new Candle(),
      flow = new RoomAir();
    c.lit = true;
    c.heat = 1;
    const tick = (n) => {
      for (let i = 0; i < n; i++) {
        flow.step();
        c.air.sampleRoom(flow, 300, 300);
        c.tick(m, 300, 250, flow, 300, 300);
      }
    };
    tick(120);
    flow.stir(600, 245, 650, 238, 50, false);
    flow.step();
    assert.ok(Math.abs(flow.sample(flow.u, 300, 258)) < 1e-6);
    flow.stir(300, 258, 300 + 4 * direction, 256, 50, false);
    tick(4);
    c.air.sampleRoom(flow, 300, 300);
    assert.ok(
      c.air.rise[126] < 0 &&
        Math.abs(c.air.inflow[126]) > Math.abs(c.air.inflow[147]),
    );
    c.tick(m, 300, 250, flow, 300, 300);
    tick(12);
    let heat = 0,
      moment = 0;
    for (let i = 0; i < 129 * 144; i++) {
      const t = c.air.a[2][i];
      heat += t;
      moment += t * ((i % 144) - 64);
    }
    assert.ok(heat > 0);
    tick(160);
    assert.ok(Math.abs(c.air.crosswind) < 0.001);
    flow.stir(175, 258, 425, 258, 10, false);
    tick(12);
    assert.ok(c.lit);
    return (2 * moment) / heat;
  };
  assert.ok(sweep(1) - sweep(-1) > 1);
});

test("a pressed swipe separates the flame over several ticks, while slow or high passes leave it lit", (t) => {
  t.mock.method(Math, "random", () => 0.5);
  const m = new Match();
  for (const samples of [1, 5, 40]) {
    for (const [duration, height] of [
      [100, 44],
      [2000, 44],
      [100, 112],
    ]) {
      const c = burningCandle();
      const step = 180 / samples;
      for (let i = 0; i < samples; i++)
        c.swipe(
          -90 + i * step,
          -height,
          -90 + (i + 1) * step,
          -height,
          duration / samples,
        );
      c.tick(m, 450, 30);
      assert.ok(c.lit);
      const energetic = duration === 100 && height === 44;
      if (energetic) assert.ok(c.attachment < 0.55 && c.air.crosswind > 3);
      for (let j = 0; j < 6; j++) c.tick(m, 450, 30);
      assert.equal(c.lit, !energetic);
      if (energetic) assert.ok(c.smoke.puffs.some((p) => p.u > 0.15));
    }
  }
});

test("a gust that separates a young flame can leave a warm candle recovering", (t) => {
  t.mock.method(Math, "random", () => 0.5);
  const m = new Match();
  for (const duration of [9, 135]) {
    const c = new Candle();
    c.heat = 1;
    c.lit = true;
    const tick = () => c.tick(m, 300, 200);
    for (let i = 0; i < duration; i++) tick();
    c.swipe(-90, -44, 90, -44, 140);
    tick();
    assert.ok(c.lit && c.attachment < 0.5);
    for (let i = 0; i < 40; i++) tick();
    if (duration === 9) assert.ok(!c.lit && c.smoke.puffs.length > 0);
    else assert.ok(c.lit && c.attachment > 0.99 && !c.smoke.puffs.length);
  }
});

test("a sustained current at the wick separates the flame, a short one recovers", (t) => {
  t.mock.method(Math, "random", () => 0.5);
  const m = new Match();
  for (const duration of [1, 12]) {
    const c = burningCandle();
    for (let i = 0; i < 32; i++) {
      c.air.rootWind = i < duration ? 15 : 0;
      c.tick(m, 300, 200);
    }
    assert.equal(c.lit, duration === 1);
    if (c.lit) assert.ok(c.attachment > 0.99);
  }
});

test("fanning in opposite directions displaces hot gas and smoke in opposite directions", (t) => {
  t.mock.method(Math, "random", () => 0.5);
  const m = new Match();
  for (const side of [-1, 1]) {
    const c = burningCandle();
    c.swipe(-90 * side, -37, 90 * side, -37, 75);
    c.tick(m, 300, 200);
    assert.ok(c.air.crosswind * side > 3);
    for (let i = 0; i < 4; i++) c.tick(m, 300, 200);
    assert.ok(!c.lit && c.smoke.puffs[0].u * side > 0);
  }
});

test("the moving flame heats the match head locally, and a brief pass cools without catching", (t) => {
  t.mock.method(Math, "random", () => 0.5);
  const m = new Match(),
    c = new Candle();
  c.lit = true;
  c.heat = 1;
  for (let i = 0; i < 70; i++) c.tick(m, 200, 100);
  const hold = (rx, ry, n) => {
    for (let tick = 0; tick < n; tick++) {
      const caught = m.receive(c, rx, ry);
      m.tick();
      c.tick(m, rx, ry);
      if (caught) return tick + 1;
    }
    return 0;
  };
  assert.equal(hold(50, -23, 10), 0);
  assert.equal(m.warming, 0);
  assert.equal(hold(8, -23, 6), 0);
  assert.ok(m.warming > 0.15 && m.hotSide < 0 && m.state === "fresh");
  for (let i = 0; i < 240; i++) m.tick();
  assert.equal(m.warming, 0);
  assert.equal(m.wood[0].heat, 0);
  assert.ok(hold(0, -23, 70) > 10);
  assert.equal(m.state, "lit");
  assert.ok(m.transferred && !m.relit && m.flare > 0 && c.lit);
  assert.equal(m.rub, 0);
  for (let i = 0; i < 54; i++) m.tick(2, 1);
  assert.ok(m.state === "lit" && m.wood[0].fuel < 0.5);
  c.snuff();
  const fresh = new Match();
  let peak = 0;
  // A fixed grid would present the same hot pocket ninety times.
  // Follow it away from the wick and test ignition separately from heat.
  for (let i = 0; i < 90; i++) {
    assert.equal(fresh.receive(c, 0, -23), false);
    fresh.tick();
    c.tick(fresh, 0, -23);
    peak = Math.max(peak, fresh.warming);
  }
  assert.ok(peak > 0.05 && peak < 1);
  assert.ok(fresh.warming < peak * 0.2);
  assert.equal(fresh.state, "fresh");
  assert.equal(c.hotGas, false);
  // The slower wood dose retains 0.985 per tick. Even a full
  // charge must fall below the 0.001 cutoff in 460 ticks.
  for (let i = 0; i < 460 && fresh.warming; i++) {
    const previous = fresh.warming;
    fresh.tick();
    assert.ok(fresh.warming < previous);
  }
  assert.equal(fresh.warming, 0);
});

test("the last hot gas can finish heating a primed head while a cold head stays unlit", (t) => {
  t.mock.method(Math, "random", () => 0.5);
  for (const level of [0, 1, 2, 3]) {
    const run = (preheat, away = false, y = [-23, -80, -125, -160][level]) => {
      const m = new Match();
      const source = level ? new FireBowl() : new Candle();
      if (level) source.setLevel(level);
      else {
        source.lit = true;
        source.heat = 1;
      }
      const advance = () => (level ? source.tick() : source.tick(m, 0, y));
      const contact = (x) => {
        const lit = m.receive(source, x, y, level ? 1.08 : 1, 1);
        m.tick();
        advance();
        return lit;
      };
      for (let i = 0; i < 100; i++) advance();
      for (let i = 0; i < preheat; i++) assert.equal(contact(0), false);
      if (level) source.setLevel(0);
      else source.snuff();
      const initial = m.wood[0].dose;
      let peak = initial;
      for (let i = 1; i <= 40; i++) {
        if (contact(away ? 120 : 0)) {
          assert.ok(level ? source.opening === 0 : !source.lit);
          assert.ok(m.headUsed && m.transferred);
          return { caught: i, initial, peak };
        }
        peak = Math.max(peak, m.wood[0].dose);
      }
      assert.equal(source.hotGas, false);
      assert.equal(m.state, "fresh");
      return { caught: 0, initial, peak };
    };
    // The fast jet has a longer, cooler core. A brief pass at the old
    // height no longer primes a head enough for the residual gas.
    if (level === 1) {
      const low = run(5, false, -32);
      assert.ok(!low.caught && low.peak > low.initial);
    }
    const n = [15, 15, 8, 10][level];
    const cold = run(0),
      warm = run(n),
      clear = run(n, true);
    assert.ok(!cold.caught && cold.peak > 0.15 && cold.peak < 1);
    assert.ok(warm.caught > 2 && warm.caught < 20 && warm.peak > warm.initial);
    assert.ok(!clear.caught && clear.peak === clear.initial);
  }
});

test("detached hot match gas crosses a wick and fades without a fresh fuel supply", (t) => {
  t.mock.method(Math, "random", () => 0.5);
  const m = new Match(),
    c = new Candle();
  m.strike(130, 720);
  for (let i = 0; i < 145; i++) m.tick();
  m.tick(0, 0, 21);
  assert.equal(m.state, "out");
  assert.ok(m.hotGas && c.vaporContact(m, 0, 25));
  c.tick(m, 0, 25);
  assert.ok(c.heat > 0.05 && !c.lit);
  const early = c.heat;
  for (let i = 0; i < 30; i++) {
    m.tick();
    c.tick(m, 0, 25);
  }
  assert.ok(!m.hotGas && !c.lit && c.heat < early && !c.vaporContact(m, 0, 25));
});

test("a flicked match rekindles at surviving fuel, without restoring the head", () => {
  const m = hotMatch();
  for (let i = 0; i < 155; i++) m.tick();
  m.tick(0, 0, 21);
  assert.equal(m.state, "out");
  const end = m.receivingEnd;
  assert.ok(end > 0);
  const fuel = m.wood.map((w) => w.fuel);
  const c = new Candle();
  c.lit = true;
  const hot = c.air.a[2];
  for (let j = 128; j < 144; j++) hot.fill(1, 144 * j + 57, 144 * j + 72);
  for (let i = 0; i < 75 && m.state === "out"; i++) {
    m.receive(c, -8 * end, -24 + 1.44 * end);
    m.tick();
  }
  assert.ok(m.relit && m.state === "lit");
  assert.equal(m.attachment, 1);
  assert.equal(m.blowoff, 0);
  for (let i = 0; i < 55; i++) {
    m.tick();
    assert.equal(m.flare, 0);
  }
  assert.ok(m.wood.every((w, i) => w.fuel <= fuel[i]));
  assert.ok(m.wood[end].fuel < fuel[end]);
  m.state = "out";
  for (const w of m.wood) w.fuel = 0;
  assert.equal(m.receivingEnd, -1);
  for (let i = 0; i < 120; i++)
    assert.equal(m.receive(c, -8 * end, -24 + 1.44 * end), false);
});

test("coating grains lose launch speed within a tick and settle by size", () => {
  const dust = new HotGrain(0, 0, 140, -200, 0.58, 0.9);
  const chip = new HotGrain(0, 0, 140, -200, 1.2, 0.9);
  for (const p of [dust, chip]) {
    assert.ok(p.step([]));
    assert.ok(p.x > 0 && p.x < 30 && p.vx < 1);
    assert.ok(p.tailX < p.x && p.tailY < 0 && p.y < 0);
    // Independently integrate the turn from rising to falling.
    const g = (9.81 * 8125 * Math.sqrt(1 - 0.56 ** 2)) / 3600;
    const tau = 0.115 * p.size ** 2;
    let vy = -200,
      y = 0;
    const n = 50000;
    for (let i = 1; i <= n; i++) {
      y += vy / n;
      vy += (g - vy / tau) / n;
      if (i === n / 2) assert.ok(Math.abs(y - p.tailY) < 0.001);
    }
    assert.ok(Math.abs(y - p.y) < 0.001);
  }
  assert.ok(dust.tailY < dust.y && chip.tailY > chip.y);
  assert.ok(chip.x > 3 * dust.x);
  assert.ok(chip.heat > dust.heat && chip.vy > dust.vy);
  let small = 1,
    large = 1;
  while (dust.step([]) && small < 80) small++;
  while (chip.step([]) && large < 80) large++;
  assert.ok(small < large && large < 40);
  assert.ok(chip.charge >= 0 && chip.charge < 0.000001);
});

test("a hot fleck samples projected gas, oxygen and the room without doubling flow", () => {
  const make = () => new HotGrain(0, 0, 0, 0, 1, 0.84);
  const air = new FireBowl().air;
  air.a[0].fill(1);
  air.a[1].fill(-4);
  air.a[2].fill(1.05);
  const field = { air, x: 0, y: 0, sx: 1.08, sy: 0.62 };
  const flow = new RoomAir();
  flow.u.fill(-1);
  const hot = make(),
    cool = make(),
    both = make(),
    rich = make();
  hot.step([field], flow);
  both.step([field, field], flow);
  cool.step([], flow);
  air.a[4].fill(0.98);
  rich.step([field], flow);
  assert.deepEqual(both, hot);
  assert.ok(hot.x > 0 && cool.x < 0);
  assert.ok(Math.abs(hot.vx - 1.16) < 0.001);
  assert.ok(hot.vy < 0 && cool.vy > 0);
  assert.ok(hot.heat > rich.heat && rich.heat > cool.heat);
  assert.ok(hot.charge < rich.charge);
  const outside = make();
  outside.step([{ ...field, y: -300 }], flow);
  assert.deepEqual(outside, cool);
  air.a[2].fill(0.11);
  const edge = make(),
    overlap = make();
  edge.step([field], flow);
  overlap.step([field, field], flow);
  assert.deepEqual(overlap, edge);
  air.a[2].fill(1.05);
  hot.heat = 0.45;
  assert.ok(hot.step([field], flow) && hot.heat > 0.45);
});

test("each jet gets faster and releases more heat without switching to sooty combustion", (t) => {
  let seed = 345;
  t.mock.method(
    Math,
    "random",
    () => (seed = (seed * 16807) % 2147483647) / 2147483647,
  );
  const bowl = new FireBowl();
  const heat = () => bowl.air.a[2].reduce((a, x) => a + x, 0);
  assert.ok(!bowl.active);
  let speed = 0,
    release = 0,
    amount = 0,
    reach = 0;
  for (const level of [1, 2, 3]) {
    bowl.setLevel(level);
    for (let i = 0; i < 100; i++) bowl.tick();
    const [, v, , , , smoke, soot, , , light] = bowl.air.a;
    const column = light.findIndex((q) => q > 0.01);
    const length = 147 - Math.floor(column / 144);
    assert.ok(column > 0 && length > reach + 10);
    assert.ok(
      -v[147 * 144 + 64] > speed &&
        bowl.air.release > release &&
        heat() > amount,
    );
    assert.ok(!soot.some(Boolean) && !smoke.some(Boolean));
    speed = bowl.jetSpeed;
    release = bowl.air.release;
    amount = heat();
    reach = length;
  }
  bowl.setLevel(0);
  for (let i = 0; i < 120; i++) bowl.tick();
  assert.ok(!bowl.active && heat() < amount * 0.1);
});

test("phone air bands preserve the high jet, impact on wood and shutoff", (t) => {
  let seed = 347;
  t.mock.method(Math, "random", () => (seed = (seed * 16807) % 2147483647) / 2147483647);
  const b = new FireBowl();
  const step = () => {
    b.air.focus(true);
    b.tick(80);
  };
  let last = 0;
  for (const level of [1, 2, 3]) {
    b.setLevel(level);
    for (let i = 0; i < 95; i++) step();
    let power = 0;
    let impacts = 0;
    for (let i = 0; i < 50; i++) {
      step();
      power += b.air.release;
      if (b.impact > 0.4) impacts++;
      if (level === 3) assert.ok(b.air.a[1][113 * 144 + 64] < -5);
    }
    assert.ok(power > last * 1.5);
    if (level === 3) assert.ok(impacts > 40);
    last = power;
  }
  b.setLevel(0);
  for (let i = 0; i < 85; i++) step();
  assert.ok(!b.active && !b.hotGas && !b.impact);
});

test("a full jet has a rolling outer flame and a fast coherent center", (t) => {
  let seed = 347;
  t.mock.method(
    Math,
    "random",
    () => (seed = (seed * 16807) % 2147483647) / 2147483647,
  );
  const b = new FireBowl();
  let small = 0;
  for (const level of [2, 3]) {
    b.setLevel(level);
    let widths = [];
    for (let i = 0; i < 155; i++) {
      b.tick(80);
      if (i < 85) continue;
      const k = (147 - 34) * 144 + 64;
      const velocity = b.air.a[1],
        light = b.air.a[9];
      const width = light
        .subarray(k - 45, k + 46)
        .filter((v) => v > 0.008).length;
      widths.push(width);
      if (level === 3) assert.ok(velocity[k] < -5);
    }
    const avg = widths.reduce((a, b) => a + b, 0) / widths.length;
    if (level === 2) small = avg;
    else {
      assert.ok(avg > small * 1.8);
      assert.ok(Math.max(...widths) - Math.min(...widths) > 5);
    }
  }
});

test("short windows do not let a match head block the entire small jet", (t) => {
  t.mock.method(Math, "random", () => 0.5);
  for (const sy of [0.28, 0.38, 0.8]) {
    const b = new FireBowl(),
      m = new Match();
    b.setLevel(1);
    for (let i = 0; i < 75; i++) b.tick();
    for (let i = 0; i < 45 && m.state === "fresh"; i++) {
      m.receive(b, 0, -80 * sy, 1.08, sy);
      m.tick();
      b.tick();
    }
    assert.ok(m.headUsed && m.state === "lit");
  }
});

// Keep the live turbulence reproducible. In the second sequence the high
// jet wanders off the head before the coating has finished warming.
for (const seed of [345, 188])
  test(`all three jets transfer heat at the height shown on screen (seed ${seed})`, (t) => {
    let state = seed;
    t.mock.method(
      Math,
      "random",
      () => (state = (state * 16807) % 2147483647) / 2147483647,
    );
    for (const level of [1, 2, 3]) {
      const b = new FireBowl(),
        m = new Match();
      b.setLevel(level);
      for (let i = 0; i < 65; i++) b.tick();
      // Test projection against a known hot slice before using a live jet.
      const slice = new FireBowl();
      slice.setLevel(level);
      slice.air.emit(64, 97, 6, 1, 0, 0, 0);
      m.receive(slice, 0, -100, 1.08, 0.62);
      assert.equal(m.warming, 0);
      m.receive(slice, 0, -62, 1.08, 0.62);
      assert.ok(m.warming > 0);
      for (let i = 0; i < 180; i++) m.tick();
      const limit = seed === 188 && level === 3 ? 120 : 60;
      let warmed = false;
      for (let i = 0; i < limit && m.state === "fresh"; i++) {
        m.receive(b, 0, -(80 + 45 * (level - 1)) * 0.62, 1.08, 0.62);
        if (i < 60 && m.warming > 0) warmed = true;
        m.tick();
        b.tick();
      }
      assert.ok(warmed, `jet ${level} must heat the match in the first second`);
      assert.ok(m.state === "lit" && b.level === level, `jet ${level}`);
    }
  });

const FlameEmission = require("./emission");

test("wood separates near and far light without changing the plume or its reflected power", () => {
  const w = 29,
    h = 19,
    n = w * h;
  const camera = new FlameEmission();
  const hot = new Float32Array(n);
  const fuel = hot.slice(),
    r = hot.slice(),
    g = r.slice(),
    b = r.slice();
  const center = w * 9 + 14;
  for (let i = -9; i <= 9; i++) {
    hot[center + i] = 0.9;
    fuel[center + i] = 0.5;
    r[center + i] = Math.abs(i) > 5 ? 0.6 : 0.05;
    g[center + i] = i < 0 ? 0.23 : 0.01;
    b[center + i] = Math.abs(i) === 7 ? 1 : 0;
  }
  for (const level of [0, 1, 2, 3]) {
    const project = (map) => {
      const image = [r.slice(), g.slice(), b.slice()];
      camera.project(image, hot, fuel, w, 0.56, 0, w, null, map, level);
      return image;
    };
    const whole = project(null);
    let previous;
    for (const depth of [-14, -5, 0, 2, 6, 9, 14]) {
      const map = new FlameEmission.FlameOcclusion(w, h);
      map.depth.fill(depth);
      assert.deepEqual(project(map), whole);
      for (let i = 0; i < n; i++)
        for (let k = 0; k < 3; k++) {
          const value = map.light[3 * i + k];
          assert.ok(value >= 0 && value <= whole[k][i] + 1e-6);
          if (previous) assert.ok(value <= previous[3 * i + k] + 1e-6);
          if (depth === -14) assert.ok(Math.abs(value - whole[k][i]) < 1e-6);
          if (depth === 14) assert.equal(value, 0);
        }
      if (!depth && level === 0) {
        for (let k = 0; k < 3; k++) {
          const above = center - 4 * w,
            below = center + 4 * w;
          assert.ok(whole[k][above] > 0);
          assert.equal(map.light[3 * above + k], 0);
          assert.ok(
            Math.abs(map.light[3 * below + k] - whole[k][below]) < 1e-6,
          );
          assert.ok(
            Math.abs(map.light[3 * center + k] - 0.5 * whole[k][center]) < 1e-6,
          );
        }
      }
      previous = map.light;
    }
  }
});

test("smoke keeps its position and integrated density across sampling pitches", () => {
  const totals = [];
  for (const pitch of [2, 3]) {
    const fog = new SmokeLayer(180 / pitch, 180 / pitch, pitch);
    fog.deposit(
      [
        {
          x: 63,
          y: 69,
          lit: true,
          mass: 1,
          age: 100,
          life: 400,
          stretch: 0.35,
          shear: 0.18,
        },
      ],
      21,
      15,
    );
    let total = 0,
      center = 0;
    fog.depth.forEach((v, i) => {
      total += v;
      center += v * (i % fog.width) * pitch;
    });
    assert.ok(Math.abs(center / total - 84) < 0.03);
    totals.push(total * pitch * pitch);
  }
  assert.ok(Math.abs(totals[1] / totals[0] - 1) < 0.002);
});

test("a gas ray reaches the rounded head before the shaft and misses distant wood", () => {
  const map = new FlameEmission.FlameOcclusion(76, 42);
  const nodes = [
    { x: 30, screenY: 20, y: 99, z: 40, radius: 13 },
    { x: 130, screenY: 20, y: 99, z: 40, radius: 6.4 },
  ];
  assert.equal(map.trace(nodes, 99, 0.56, 300, 0, 2, 1, 0, 76), false);
  assert.equal(map.trace(nodes, 99, 0.56, 0, 0, 2, 1, 0, 76), true);
  const head = 20 * 76 + 15,
    shaft = 20 * 76 + 39;
  const cs = Math.sqrt(1 - 0.56 ** 2);
  assert.ok(Math.abs(map.depth[head] - (13 * cs) / 2) < 1e-6);
  assert.ok(Math.abs(map.depth[shaft] - (6.4 * cs) / 2) < 1e-6);
  assert.ok(map.depth[head - 7] < map.depth[head]);
  assert.ok(map.depth[shaft - 5 * 76] < map.depth[shaft + 5 * 76]);
  assert.equal(map.depth[39], Infinity);
  const camera = new FlameEmission();
  map.layer(head, 4, 1, 1, 1, 1);
  map.layer(shaft, 4, 1, 0.6, 0.3, 0.1);
  map.expose(camera, head, 0, 0, 0);
  map.expose(camera, shaft, 0, 0, 0);
  const color = new Uint8ClampedArray([30, 30, 30, 73]);
  map.paint(color, 0, 30, 20);
  assert.deepEqual([...color], [30, 30, 30, 73]);
  map.paint(color, 0, 78, 20);
  assert.ok(color[0] > color[1] && color[1] > color[2] && color[2] > 30);
  assert.equal(color[3], 73);
  map.trace(nodes, 99, 0.56, 0, 0, 2, 1, 0, 76);
  assert.ok(map.light.every((x) => x === 0));
});

test("heat bends the background toward cooler air on each side of a pocket", () => {
  const w = 41,
    h = 41,
    n = w * h;
  const lens = new FlameEmission.HeatOptics(w, h);
  const heat = new Float32Array(n),
    soot = new Float32Array(n),
    reach = new Float32Array(h).fill(1.6);
  const mask = new Uint8ClampedArray(20 * n);
  const read = (x, y, k) => mask[4 * (x + y * w + k * n) + 3];
  const trace = () => lens.trace(heat, soot, reach, mask);
  heat.fill(0.4);
  assert.equal(trace(), null);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      heat[x + y * w] = Math.exp(-((x - 20) ** 2 + (y - 20) ** 2) / 27);
    }
  const box = trace();
  assert.ok(box.x > 0 && box.y > 0 && box.w < w && box.h < h);
  for (let k = 0; k < 5; k++) assert.equal(read(20, 20, k), 0);
  const west = read(14, 20, 0);
  assert.ok(west > 10 && west === read(26, 20, 1));
  assert.equal(read(20, 14, 2), west);
  assert.equal(read(20, 26, 3), west);
  assert.ok(read(15, 15, 0) > 0 && read(15, 15, 2) > 0);
  assert.ok(
    Math.abs(read(15, 15, 0) * (1 - read(15, 15, 2) / 255) - read(15, 15, 2)) <
      1.5,
  );
  reach.fill(0.3);
  trace();
  assert.ok(read(14, 20, 0) > 0 && read(14, 20, 0) < west);
  heat.fill(0);
  assert.equal(trace(), null);
  assert.ok(mask.every((v) => v === 0));
});

test("a clear hot boundary can refract without soot, and particles can veil a uniform hot interior", () => {
  const w = 41,
    h = 41,
    n = w * h,
    lens = new FlameEmission.HeatOptics(w, h);
  const heat = new Float32Array(n),
    soot = new Float32Array(n),
    reach = new Float32Array(h).fill(1.8);
  const mask = new Uint8ClampedArray(20 * n);
  for (let y = 0; y < h; y++)
    for (let x = 0; x <= 20; x++) heat[x + y * w] = 0.6;
  lens.trace(heat, soot, reach, mask);
  const read = (y, k) => mask[4 * (20 + y * w + k * n) + 3];
  assert.equal(read(0, 1), 0);
  assert.ok(read(1, 1) > 0 && read(1, 1) < read(12, 1));
  assert.equal(read(12, 4), 0);
  heat.fill(0.6);
  soot.fill(0.7);
  lens.trace(heat, soot, reach, mask);
  assert.ok(read(20, 4) > 0 && mask.subarray(0, 16 * n).every((v) => v === 0));
  heat.fill(0.1);
  assert.equal(lens.trace(heat, soot, reach, mask), null);
});

test("burner setting changes preserve metered gas and momentum through a mid-turn reversal", (t) => {
  t.mock.method(Math, "random", () => 0.5);
  const b = new FireBowl();
  const sum = (field) => field.reduce((a, v) => a + v, 0);
  const read = () => {
    b.air.a[3].fill(0);
    b.air.a[8].fill(0);
    b.advanceInlet();
    const q = sum(b.air.a[3]),
      blue = sum(b.air.a[8]);
    assert.ok(Math.abs(q - b.jetFlow) < 0.005 * b.jetFlow);
    assert.equal(blue, q);
    const speed = -b.air.a[1][147 * 144 + 64];
    assert.ok(Math.abs(speed - b.jetSpeed) < 1e-6);
    assert.ok(b.momentum <= q * speed + 0.001 && b.momentum > 0);
    return [b.jetFlow, b.jetSpeed, b.momentum, b.draftResponse];
  };
  b.setLevel(1);
  for (let n = 0; n < 6; n++) b.advanceInlet();
  const low = read();
  b.setLevel(3);
  const rise = Array.from({ length: 14 }, read);
  let prev = low;
  for (const v of rise) {
    assert.ok(
      v[0] > prev[0] && v[1] > prev[1] && v[2] > prev[2] && v[3] < prev[3],
    );
    prev = v;
  }
  b.setLevel(1);
  for (let i = rise.length - 2; i >= 0; i--) assert.deepEqual(read(), rise[i]);
  assert.deepEqual(read(), low);
});

test("a repeated request at a burner limit cannot create a fresh surge or wake a cold grid", (t) => {
  t.mock.method(Math, "random", () => 0.5);
  const b = new FireBowl(),
    control = new FireBowl();
  b.setLevel(-1);
  assert.ok(!b.active);
  for (const level of [3, 2, 1, 0]) {
    control.setLevel(level);
    b.setLevel(level);
    for (let i = 0; i < 86; i++) {
      b.setLevel(level === 3 ? 4 : level);
      control.tick();
      b.tick();
      assert.equal(b.jetFlow, control.jetFlow);
      assert.equal(b.jetSpeed, control.jetSpeed);
      assert.equal(b.air.release, control.air.release);
    }
    assert.deepEqual(b.air.a, control.air.a);
  }
  assert.ok(!b.active);
});

test("a pressure change travels up the jet and only the strongest setting strikes the controls", (t) => {
  t.mock.method(Math, "random", () => 0.5);
  const b = new FireBowl();
  const speed = (h) => -b.air.a[1][(147 - h) * 144 + 64];
  for (const level of [1, 2, 3]) {
    const old = speed(48);
    b.setLevel(level);
    b.tick(80);
    assert.ok(speed(0) > speed(48));
    assert.ok(Math.abs(old - speed(48)) < 0.15);
    for (let i = 0; i < 100; i++) b.tick(80);
    assert.ok(speed(48) > old);
    if (level < 3) assert.equal(b.impact, 0);
    else assert.ok(b.impact > 0.7);
  }
  const blank = new FireBowl();
  blank.column = 2;
  blank.strikeSurface(80);
  assert.equal(blank.impact, 0);
  b.setLevel(2);
  for (let i = 0; i < 90; i++) b.tick(80);
  assert.equal(b.column, 1);
  assert.equal(b.impact, 0);
  b.setLevel(3);
  for (let i = 0; i < 90; i++) b.tick(80);
  assert.ok(b.impact > 0.7);
  b.setLevel(0);
  for (let i = 0; i < 50; i++) b.tick(80);
  assert.equal(b.impact, 0);
});

test("coating light travels with vapor and products without changing shared oxygen or gas dynamics", () => {
  function run(mark) {
    const a = new Match().air,
      b = new Match().air;
    for (let n = 0; n < 8; n++) {
      a.emit(64, 124, 7, 0.96, 1.3, 0, 0, 0, 0, { coating: mark && !(n % 2) });
      b.emit(65, 124, 6, 0.78, 1.2, 0, 0);
      a.mixWake(7, 0.4);
      a.meet(b, 0, 0);
      a.step(1, -0.4);
      b.step(0, 0);
      if (mark) {
        const [, , , fuel, , , , , tagged, products] = a.a;
        assert.ok(tagged.every((v, i) => v >= 0 && v <= fuel[i] + 1e-6));
        assert.ok(
          products.every((v) => v >= 0) && products.some((v) => v > 0.001),
        );
      }
    }
    return [a.a.slice(0, 8), b.a];
  }
  assert.deepEqual(run(true), run(false));
});

test("the hot coating pulse keeps rising and fades after the shell stops venting", (t) => {
  t.mock.method(Math, "random", () => 0.5);
  const m = new Match(),
    e = new FlameEmission();
  assert.equal(e.coating(0, 0, 1), 0);
  assert.equal(e.coating(1, 1, 0.3), 0);
  m.strike(150, 1625);
  const pulse = () => {
    const [, , heat, , , , , , vapor, products] = m.air.a;
    let total = 0,
      rise = 0;
    for (let i = 0; i < heat.length; i++) {
      const power = e.coating(vapor[i], products[i], heat[i]);
      total += power;
      rise += power * (147 - Math.floor(i / 144));
    }
    return { total, height: rise / total };
  };
  m.tick();
  assert.ok(m.flare > 0);
  while (m.flare && m.age < 120) m.tick();
  assert.equal(m.flare, 0);
  const start = pulse();
  assert.ok(start.total > 1);
  for (let i = 0; i < 8; i++) m.tick();
  const after = pulse();
  assert.ok(after.total > 0 && after.total < start.total * 0.5);
  assert.ok(after.height > start.height + 3);
  while (m.age < 135) m.tick();
  assert.equal(m.state, "lit");
  assert.equal(m.air.a.length, 8);
  assert.equal(m.air.b.length, 8);
});

test("the premixed fraction remains part of the fuel through saturation, transport and dilution", () => {
  const air = new FireBowl().air;
  for (let n = 0; n < 6; n++) {
    air.emit(64, 140, 5, 0.88, 1.3, 0, 0, 0, 0, { premixed: n % 2 === 0 });
    air.mixWake(8, 0.3);
    air.step(1, -0.4);
    const [, , heat, fuel, , , , , premix, blue] = air.a;
    assert.ok(premix.every((v, i) => v >= 0 && v <= fuel[i] + 1e-6));
    assert.ok(blue.every((v) => v >= 0 && Number.isFinite(v)));
    assert.ok(heat.some((v) => v > 0.25));
  }
});

test("table light and varnish respond to radiance throughout a match flare", () => {
  const e = new FlameEmission();
  for (const dim of [0, 0.25, 1]) {
    const dark = e.lamp(0, 0, 0, dim);
    assert.equal(dark.diffuse, 0);
    assert.equal(dark.gloss, 0);
    let previous = dark;
    // Cover the range from residual light to a flaring head. Include
    // sources with the same apparent color, but different output.
    for (const red of [0.1, 40, 90, 350, 1100, 2300, 3500, 5900, 15000]) {
      const light = e.lamp(red, red * 0.22, red * 0.05, dim);
      assert.ok(light.diffuse > previous.diffuse && light.diffuse < 1);
      assert.ok(light.gloss > previous.gloss && light.gloss < 1);
      assert.ok(
        light.red === 255 &&
          light.red > light.green &&
          light.green > light.blue,
      );
      previous = light;
    }
  }
  const warm = e.lamp(2300, 500, 115, 1),
    cool = e.lamp(10, 100, 425, 1);
  assert.ok(cool.blue > cool.green && cool.green > cool.red);
  assert.ok(warm.diffuse > e.lamp(2300, 500, 115, 0).diffuse);
  assert.ok(warm.diffuse > cool.diffuse);
  assert.ok(
    e.lamp(3500, 770, 175, 1).diffuse - e.lamp(1100, 242, 55, 1).diffuse > 0.1,
  );
});

test("the reacting edge brightens as air mixes in and pure blue light needs an active reaction", () => {
  const e = new FlameEmission();
  assert.ok(e.depth(0.6, 0.27, 0.7) < e.depth(0.6, 0.27, 0.1));
  assert.ok(e.sheath(0.08, 0.06, 0.15) > 10 * e.sheath(0.08, 0.48, 0.55));
  assert.equal(e.jet(0, 0, 1.3), 0);
  assert.ok(e.jet(0.13, 0.04, 0.8) > e.jet(0.13, 0.4, 0.8));
});

test("preheating redistributes heat through premix without moving or spending fuel", () => {
  const a = new FireBowl().air,
    i = 130 * 144 + 64;
  const heat = a.a[2],
    fuel = a.a[8];
  heat[i] = 1;
  fuel.fill(0.1);
  const copy = fuel.slice();
  a.preheatJet();
  assert.ok(Math.abs(heat.reduce((p, q) => p + q, 0) - 1) < 1e-6);
  assert.ok(heat[i] > 0 && heat[i] < 1);
  for (const k of [-144, -1, 1, 144])
    assert.ok(heat[i + k] > 0 && heat[i + k] === heat[i + 1]);
  assert.deepEqual(fuel, copy);
  heat.fill(0);
  heat[i] = 1;
  fuel[i] = 0;
  a.preheatJet();
  assert.equal(heat[i], 1);
});

test("the blue stream enters cold on axis and burns inward from the lip", (t) => {
  t.mock.method(Math, "random", () => 0.5);
  const b = new FireBowl(),
    i = 147 * 144 + 64;
  b.setLevel(1);
  for (let n = 0; n < 100; n++) b.tick();
  const [, , heat, , , , , , fresh, light] = b.air.a;
  for (const offset of [-4, 4]) {
    const j = i - 2 * 144;
    assert.ok(fresh[j] > fresh[j + offset] && fresh[j + offset] > 0.05);
    assert.ok(heat[j] < 0.1 && heat[j + offset] > 0.45);
    assert.ok(light[j] < 0.001 && light[j + offset] > 0.01);
  }
  // The fast core stays cold well past the port. Its burning edges
  // converge higher up, where the guided match now crosses the jet.
  const middle = i - 16 * 144,
    tip = i - 40 * 144;
  assert.ok(b.air.a[1][middle] < -3 && heat[middle] < 0.1);
  assert.ok(light[middle] < 0.001 && light[middle + 4] > 0.02);
  assert.ok(heat[tip] > 0.72 && light[tip] > 0.04);
  assert.ok(fresh[tip] < fresh[i - 2 * 144] * 0.6);
  const dose = (h) => {
    const m = new Match();
    m.setAngle(0);
    m.receive(b, -8 * 20, -2 * h, 1.08, 1);
    return m.wood[20].dose;
  };
  assert.ok(dose(40) > 3 * dose(2));
});

test("a cross draft bends the free jet while the inlet holds its direction", (t) => {
  t.mock.method(Math, "random", () => 0.5);
  const b = new FireBowl();
  b.setLevel(1);
  const blow = (u, ticks) => {
    const room = { u, v: 0, sample: (field) => field };
    for (let i = 0; i < ticks; i++) {
      b.air.sampleRoom(room, 0, 0, 1, 1, b.draftResponse);
      b.tick();
    }
  };
  const center = (height) => {
    let weight = 0,
      moment = 0;
    for (let x = -40; x <= 40; x++) {
      const light = b.air.a[9][64 + x + (147 - height) * 144];
      moment += x * light;
      weight += light;
    }
    assert.ok(weight > 0.02);
    return moment / weight;
  };
  blow(0, 101);
  assert.ok(Math.abs(center(40)) < 1);
  blow(2, 20);
  assert.ok(Math.abs(center(3)) < 0.25);
  assert.ok(center(40) > 2 && center(54) > center(40));
  blow(0, 40);
  assert.ok(Math.abs(center(40)) < 1);
});

test("a cold core shows light from its shell only across a continuous stream", () => {
  const e = new FlameEmission(),
    n = 21;
  const heat = new Float32Array(n),
    fuel = new Float32Array(n);
  for (let i = 2; i <= 18; i++) {
    if (i <= 6 || i >= 14) heat[i] = 0.8;
    fuel[i] = 0.35;
  }
  const project = (fresh) => {
    const b = new Float32Array(n);
    b[5] = b[15] = 1;
    e.project(
      [new Float32Array(n), new Float32Array(n), b],
      heat,
      fuel,
      n,
      0,
      0,
      n,
      fresh,
    );
    return b;
  };
  const joined = project(fuel);
  assert.ok(joined[10] > 0.08 && joined[10] < joined[5]);
  assert.equal(heat[10], 0);
  const separated = fuel.slice();
  separated[10] = 0;
  assert.equal(project(separated)[10], 0);
  assert.equal(project(null)[10], 0);
  heat.fill(0, 14);
  assert.equal(project(fuel)[10], 0);
});

test("the camera sees both sides of each flame without leaking light across a cold gap", () => {
  const e = new FlameEmission(),
    n = 27;
  const heat = new Float32Array(n),
    fuel = new Float32Array(n),
    r = new Float32Array(n);
  for (const center of [6, 20]) {
    for (let j = -5; j <= 5; j++) {
      heat[center + j] = 0.87;
      fuel[center + j] = 0.7;
    }
  }
  r[2] = r[10] = 2;
  const g = r.map((x) => x * 0.5),
    b = new Float32Array(n);
  e.project([r, g, b], heat, fuel, n);
  assert.ok(r[6] > 0.2 && r[6] < r[2]);
  assert.ok(r.every((v, i) => Number.isFinite(v) && v === 2 * g[i]));
  for (let i = 0; i < 6; i++) assert.ok(Math.abs(r[i] - r[12 - i]) < 1e-6);
  assert.ok(r.slice(12).every((v) => v === 0) && b.every((v) => v === 0));
  const copy = r.slice();
  fuel.fill(0);
  e.project([r, g, b], heat, fuel, n);
  assert.deepEqual(r, copy);
});

test("a thin luminous ring contributes along every central ray even between depth samples", () => {
  const e = new FlameEmission(),
    radius = 17,
    n = 2 * radius + 1;
  const heat = new Float32Array(n).fill(0.91);
  const fuel = new Float32Array(n).fill(0.5);
  for (let ring = 1; ring < radius; ring++) {
    const r = new Float32Array(n),
      g = new Float32Array(n),
      b = new Float32Array(n).fill(0.25);
    r[radius - ring] = r[radius + ring] = 1;
    g[radius + ring] = 1;
    e.project([r, g, b], heat, fuel, n);
    // A unit triangular shell has area one on the central half-ray.
    const expected = (0.76 * 6) / (4.3 * radius);
    assert.ok(Math.abs(r[radius] - expected) < 1e-6);
    assert.ok(Math.abs(g[radius] - 0.5 * expected) < 1e-6);
    assert.ok(g[radius + ring] > g[radius - ring]);
    for (let x = -radius; x <= radius; x++) {
      const depth = Math.sqrt(radius ** 2 - x * x);
      assert.ok(
        Math.abs(b[radius + x] - 0.25 * (0.24 + expected * depth)) < 1e-6,
      );
    }
  }
});

test("the multi-flame projection preserves light across a uniform column", () => {
  const w = 41,
    n = w * w,
    start = 20 * w;
  const heat = new Float32Array(n),
    fuel = new Float32Array(n);
  heat.fill(1, start, start + w);
  fuel.fill(0.5, start, start + w);
  const e = new FlameEmission();
  const project = (fast) => {
    const channels = [heat.slice(), heat.slice(), heat.slice()];
    e.project(channels, heat, fuel, w, 0.65, 0, w, null, null, fast);
    return channels[0];
  };
  const full = project(false),
    fast = project(true);
  for (let x = 0; x < w; x++) {
    let error = 0;
    for (let i = x; i < n; i += w) {
      assert.ok(fast[i] >= 0 && Math.abs(fast[i] - fast[n - 1 - i]) < 1e-6);
      error += fast[i] - full[i];
    }
    assert.ok(Math.abs(error) < 1e-5);
  }
});

test("oblique rays through an asymmetric plume agree with a fine depth integral", () => {
  const e = new FlameEmission(),
    n = 26;
  const heat = new Float32Array(n).fill(0.92),
    fuel = new Float32Array(n).fill(0.45);
  const r = Float32Array.from(
    { length: n },
    (_, j) => Math.exp(-((j - 3) ** 2)) + 0.35 * Math.exp(-((j - 19) ** 2) / 3),
  );
  const raw = r.slice(),
    g = r.slice(),
    b = r.slice();
  e.project([r, g, b], heat, fuel, n);
  const center = (n - 1) / 2;
  const sample = (x) => {
    const i = Math.min(n - 2, Math.floor(x));
    return raw[i] + (x - i) * (raw[i + 1] - raw[i]);
  };
  for (let j = 0; j < n; j++) {
    const x = j - center,
      length = Math.sqrt(center ** 2 - x * x);
    let sum = 0;
    for (let k = 0; k < 4096; k++) {
      const radius = Math.hypot(x, ((k + 0.5) * length) / 4096);
      const left = sample(center - radius),
        right = sample(center + radius);
      sum += 0.5 * (left + right + ((right - left) * x) / radius);
    }
    const expected =
      0.24 * raw[j] + (((0.76 * sum) / 4096) * length * 6) / (4.3 * center);
    assert.ok(Math.abs(r[j] - expected) < 1e-6);
  }
});

test("the elevated camera resolves the front and back of a narrow glowing ring", () => {
  const e = new FlameEmission(),
    w = 31,
    n = w * w;
  const field = () => new Float32Array(n);
  const heat = field(),
    fuel = field(),
    red = field(),
    green = field(),
    blue = field();
  const c = (n - 1) / 2;
  heat.fill(0.9, 15 * w, 16 * w);
  fuel.fill(0.55, 15 * w, 16 * w);
  red[c - 10] = red[c + 10] = 1;
  green[c - 4] = green[c + 4] = 1;
  const flat = [red.slice(), green.slice(), blue.slice()];
  e.project(flat, heat, fuel, w);
  e.project([red, green, blue], heat, fuel, w, 0.5);
  assert.ok(
    red[c + 5 * w] > red[c + 4 * w] && green[c + 2 * w] > green[c + 3 * w],
  );
  assert.equal(red[c] + green[c], 0);
  const sum = (q) => q.reduce((a, b) => a + b, 0);
  for (const [i, q] of [red, green, blue].entries()) {
    for (let j = 0; j < n; j++) assert.ok(Math.abs(q[j] - q[n - 1 - j]) < 1e-6);
    assert.ok(Math.abs(sum(q) - sum(flat[i])) < 1e-5);
    assert.ok(q.every((x) => x >= 0 && Number.isFinite(x)));
  }
});

test("light at an angle agrees with numerical integration of an uneven shell", () => {
  const e = new FlameEmission(),
    w = 24,
    rows = 29,
    n = w * rows;
  const center = (w - 1) / 2,
    base = 14 * w;
  const heat = new Float32Array(n),
    fuel = new Float32Array(n);
  heat.fill(0.92, base, base + w);
  fuel.fill(0.55, base, base + w);
  const q = new Float32Array(n);
  for (let i = 0; i < w; i++)
    q[base + i] =
      Math.exp(-((i - 4) ** 2)) + 0.35 * Math.exp(-((i - 20) ** 2) / 3);
  function sample(x) {
    const i = Math.min(w - 2, Math.floor(x));
    return q[base + i] * (i + 1 - x) + q[base + i + 1] * (x - i);
  }
  for (const slope of [0.56, 0.97]) {
    const image = q.slice(),
      reference = Float64Array.from(q, (d) => d * 0.24);
    e.project([image, q.slice(), q.slice()], heat, fuel, w, slope);
    for (let j = 0; j < w; j++) {
      const x = j - center,
        depth = Math.sqrt(center * center - x * x);
      const count = 8192;
      for (let i = 0; i < count; i++) {
        const z = (((i + 0.5) / count) * 2 - 1) * depth;
        const r = Math.hypot(x, z),
          l = sample(center - r),
          h = sample(center + r);
        const light =
          (0.5 * (l + h + ((h - l) * x) / r) * 0.76 * 6 * depth) /
          (count * 4.3 * center);
        const y = z * slope,
          offset = Math.floor(y),
          k = base + j + w * offset;
        reference[k] += light * (1 + offset - y);
        reference[k + w] += light * (y - offset);
      }
    }
    assert.ok(image.every((v, i) => Math.abs(v - reference[i]) < 1e-6));
  }
});

test("a moving incandescent edge follows the area of hot soot within a cell", () => {
  const e = new FlameEmission();
  const fields = Array.from({ length: 4 }, () => new Float32Array(9));
  const [heat, soot, fuel, deficit] = fields;
  const measure = () => {
    e.thermal(4, 3, heat, soot, fuel, deficit);
    return [e.cellRed, e.cellGreen, e.cellBlue];
  };
  const tables = [e.red, e.green, e.blue];
  for (const shift of [-0.55, -0.25, 0, 0.25, 0.55]) {
    for (let i = 0; i < 9; i++) {
      const d = (i % 3) - 1 + 0.3 * (((i / 3) | 0) - 1) - shift;
      heat[i] = 0.89 + 0.14 * d;
      soot[i] = 0.122 + 0.028 * d;
      fuel[i] = Math.max(0.018, 0.19 + 0.19 * d);
      deficit[i] = 0.2 + 0.1 * d;
    }
    const actual = measure();
    const reference = [0, 0, 0];
    const n = 96;
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const a = (x + 0.5) / n - 0.5,
          b = (y + 0.5) / n - 0.5;
        const fx = Math.abs(a),
          fy = Math.abs(b);
        const i = 4 + Math.sign(a),
          j = 4 + 3 * Math.sign(b);
        const sample = (q) =>
          (1 - fy) * ((1 - fx) * q[4] + fx * q[i]) +
          fy * ((1 - fx) * q[j] + fx * q[i + j - 4]);
        const t = Math.round(sample(heat) * 1000);
        const depth = e.depth(sample(soot), sample(fuel), sample(deficit));
        for (let k = 0; k < 3; k++)
          reference[k] += (tables[k][t] * depth) / (n * n);
      }
    for (let k = 0; k < 3; k++) {
      assert.ok(Math.abs(e.expose(actual[k]) - e.expose(reference[k])) < 2);
    }
    fields.forEach((q) => q.reverse());
    const opposite = measure();
    for (let k = 0; k < 3; k++)
      assert.ok(Math.abs(actual[k] - opposite[k]) < 1e-10);
  }
  soot.fill(0);
  assert.deepEqual(measure(), [0, 0, 0]);
});

test("hot soot brightens and whitens while thin vapor-rich regions stay darker", () => {
  const e = new FlameEmission();
  const thin = e.depth(0.05, 0.03),
    dense = e.depth(0.65, 0.03);
  assert.equal(e.depth(0, 0), 0);
  assert.ok(thin > 0 && dense > thin && dense < 1);
  assert.ok(e.depth(0.65, 0.76) < dense * 0.2);
  const rgb = (t) =>
    [e.red, e.green, e.blue].map((a) => e.expose(a[t] * dense));
  const low = rgb(670),
    high = rgb(1030);
  assert.ok(high.every((v, i) => v > low[i] && v < 255));
  assert.ok(high[0] > high[1] && high[1] > high[2]);
  assert.ok(high[2] / high[0] > low[2] / low[0]);
  assert.ok(e.expose(4) < e.expose(8) && e.expose(8) < e.expose(12));
  assert.ok(e.display.every(Number.isFinite));
});

function burningCandle() {
  const c = new Candle(),
    blank = new Match();
  c.lit = true;
  c.heat = 1;
  for (let i = 0; i < 85; i++) c.tick(blank, 400, 0);
  return c;
}

function touchWood(m, donor, i, n, sx = 1, sy = 1, aim = donor.wax) {
  const w = m.wood[i];
  for (let j = 0; j < n; j++) {
    const caught = m.receive(
      donor,
      (aim?.vaporX ?? 0) - m.offsetX(8 * i + w.shrink, w.lift),
      (aim?.vaporY ?? 0) - 25 * sy - m.offsetY(8 * i + w.shrink, w.lift),
      sx,
      sy,
    );
    m.tick();
    if (caught) return j + 1;
  }
  return 0;
}

test("gas turns along the braid once at a joint and loses more heat to cold cotton", () => {
  const c = new Candle(),
    m = new Match();
  m.strike(130, 750);
  const [u, v, h] = m.air.a,
    k = 64 + 147 * 144;
  for (let i = 0; i <= 20; i++) {
    const p = c.wax.braid[i];
    p.x = 0;
    p.y = 20 - i;
    p.angle = 0;
    p.radius = 3;
  }
  for (const hot of [false, true]) {
    for (const p of c.wax.braid) p.heat = hot ? 1 : 0;
    h.fill(1);
    v.fill(-2);
    u.fill(1);
    assert.equal(c.exposure(m, 0, 10), 1);
    for (let n = -4; n <= 4; n++) {
      const j = k + n * 144;
      assert.ok(Math.abs(u[j - 1] - 0.51) < 1e-6);
      assert.equal(v[j - 1], -2);
      assert.equal(u[j + 1], 1);
      assert.ok(Math.abs(h[j - 1] - (1 - 0.015 * (hot ? 0.33 : 0.88))) < 1e-6);
      assert.equal(h[j - 3], 1);
      assert.equal(h[j - 1], h[j + 1]);
    }
  }
});

test("the gas contact region shrinks with the cup and follows the charred turn", () => {
  const m = new Match(),
    c = new Candle();
  m.strike(145, 750);
  const [u, v, h] = m.air.a,
    k = 64 + 147 * 144;
  const run = (size) => {
    h.fill(0.9);
    v.fill(-1);
    u.fill(1);
    c.exposure(m, 0, 0, size);
    return h.reduce((count, t) => count + (t < 0.899), 0);
  };
  const edge = k - 7 + 4 * 144;
  run(1);
  assert.equal(h[edge], Math.fround(0.9));
  for (const p of c.wax.braid) p.char = 1;
  c.wax.shape(0);
  const full = run(1);
  assert.ok(h[edge] < 0.899 && u[edge] < 1);
  assert.ok(h[k + 144 * 11] > 0.899);
  const compact = run(0.82);
  assert.ok(compact > full * 0.5 && compact < full * 0.8);
  assert.ok(h[edge] > 0.899);
  h.fill(0);
  h.fill(0.9, k - 6, k + 6);
  const before = h.slice();
  c.exposure(m, 110, -20);
  assert.deepEqual(h, before);
});

test("a wide flame turns along the wood without multiple impacts at joints", (t) => {
  t.mock.method(Math, "random", () => 0.5); // Uniform shaft radius.
  const m = new Match(),
    c = new Candle();
  m.setAngle(0);
  c.lit = true;
  const [u, v, heat] = c.air.a;
  heat.fill(1);
  v.fill(-2);
  u.fill(0.45);
  m.receive(c, -m.offsetX(160), -50);
  const center = 64 + 144 * 122;
  const speed = v[center + 3 * 144];
  assert.ok(speed > -1.5 && speed < -1);
  for (let n = -49; n <= 49; n++) {
    const k = center + 3 * 144 + n;
    assert.ok(Math.abs(v[k] - speed) < 1e-6 && Math.abs(u[k] - 0.45) < 1e-6);
    assert.equal(v[k - 6 * 144], -2);
    assert.ok(heat[k] < 1 && heat[k] > 0.99);
    assert.equal(heat[k + 4 * 144], 1);
  }
});

test("contact follows the spent end as the shaft curves away from the fresh wood", () => {
  const m = new Match(),
    c = new Candle();
  m.setAngle(0);
  for (let i = 0; i < 14; i++) {
    m.wood[i].lift = Math.min(20, (14 - i) * 3);
    m.wood[i].fuel = 0;
  }
  c.lit = true;
  const [, v, heat] = c.air.a;
  heat.fill(0.9);
  v.fill(-1);
  m.receive(c, -m.offsetX(8 * 5), -50);
  const flat = 64 + 144 * 124;
  assert.equal(v[flat], -1);
  assert.ok(v[flat - 10 * 144] > -0.7);
  const other = flat + Math.round(m.offsetX(8 * 13) / 2);
  assert.ok(v[other] > -0.7);
  assert.equal(v[other - 10 * 144], -1);
});

test("only inward momentum is diverted on either slope of a match in a projected jet", () => {
  for (const [sx, sy] of [
    [1, 1],
    [1.08, 0.62],
  ])
    for (const side of [-1, 1]) {
      const m = new Match(),
        c = new FireBowl();
      c.setLevel(1);
      const a = (side * Math.PI) / 6;
      m.setAngle(a);
      const [u, v, heat] = c.air.a;
      heat.fill(0.87);
      v.fill(-2);
      m.receive(c, -m.offsetX(160), -50 * sy - m.offsetY(160), sx, sy);
      const k = 64 + 144 * 125;
      const dx = u[k] * sx,
        dy = (v[k] + 2) * sy;
      assert.ok(dx * side < -0.1 && dy > 0.1);
      assert.ok(Math.abs(dx * Math.cos(a) + dy * Math.sin(a)) < 1e-6);
      assert.ok(Math.hypot(dx, v[k] * sy) < 2 * sy);
      assert.equal(v[k - 6 * 144], -2);
      assert.equal(u[k - 6 * 144], 0);
    }
});

test("contact time belongs to the heated wood and follows the tilt", (t) => {
  t.mock.method(Math, "random", () => 0.5);
  const m = new Match(),
    c = burningCandle();
  m.setAngle(Math.PI / 4);
  assert.equal(touchWood(m, c, 17, 12), 0);
  assert.ok(m.wood[17].heat > 0 && m.wood[17].dose > 0);
  assert.equal(m.wood[0].heat, 0);
  assert.equal(touchWood(m, c, 39, 12), 0);
  assert.ok(m.wood[17].dose > 0 && m.wood[39].dose > 0);
  for (let i = 0; i < 510; i++) m.tick();
  assert.ok(m.wood.every((w) => w.heat === 0 && w.dose === 0 && !w.burning));
  assert.equal(m.state, "fresh");
  assert.ok(touchWood(m, c, 17, 100) > 12);
  assert.ok(Math.abs(m.front - 17) < 3 && !m.headUsed && m.flare === 0);
  m.setAngle(-Math.PI / 4);
  assert.ok(m.frontY < -65 && m.frontX > 65);
});

test("a candle can ignite the plain end while the match head burns independently", (t) => {
  t.mock.method(Math, "random", () => 0.5);
  const m = hotMatch(),
    c = burningCandle();
  const original = m.air;
  const middle = m.wood[20].fuel;
  assert.ok(touchWood(m, c, 40, 110) > 10);
  for (let i = 0; i < 100; i++) m.tick();
  assert.equal(m.fires.length, 2);
  assert.equal(m.air, original);
  const [head, tail] = m.fires;
  assert.ok(head.front < 10 && tail.front > 34);
  assert.ok(head.power > 0 && tail.power > 0 && tail.air.rootActivity() > 0);
  assert.ok(m.soundX > head.x && m.soundX < tail.x);
  assert.equal(m.wood[20].fuel, middle);
  assert.ok(m.wood[40].fuel < 0.3 && m.wood[37].heat > 0);
  assert.ok(Math.abs(m.power - head.power - tail.power) < 1e-6);
  assert.ok(c.exposure(m, head.x - tail.x, head.y - tail.y + 16) > 0.25);
  m.tick(80, 0, 35);
  assert.equal(m.state, "out");
  assert.ok(m.wood.every((w) => !w.burning));
});

function twoFlames() {
  const m = new Match();
  m.strike(130, 680);
  m.igniteAt(40, true);
  for (let i = 0; i < 90; i++) m.tick();
  assert.equal(m.fires.length, 2);
  return m;
}

test("rotating about either fire strips the other one, even for a coalesced turn", (t) => {
  t.mock.method(Math, "random", () => 0.5);
  for (const pivot of [0, 1]) {
    for (const pointer of [false, true]) {
      const m = twoFlames();
      const fixed = m.fires[pivot],
        moving = m.fires[1 - pivot];
      m.beginMotion();
      for (let n = 0; n < 3 && m.fires.length === 2; n++) {
        const ux = m.ux,
          uy = m.uy;
        m.setAngle(m.angle + 0.12);
        const du = m.ux - ux,
          dv = m.uy - uy,
          dx = -fixed.u * du - fixed.lift * dv,
          dy = -fixed.u * dv + fixed.lift * du;
        if (pointer)
          for (let i = 0; i < 4; i++)
            m.sampleMotion(dx / 4, dy / 4, du / 4, dv / 4, 1000 / 240);
        m.tick(dx, dy, undefined, du, dv);
      }
      assert.equal(m.state, "lit");
      assert.equal(m.fires.length, 1);
      assert.equal(m.fires[0], fixed);
      assert.equal(m.detached, moving);
      assert.equal(moving.attachment, 0);
      assert.ok(moving.blowoff > 0 && fixed.attachment > 0.99);
      assert.ok(Math.abs(m.soundX - fixed.x) < 1e-6);
      assert.equal(m.power, fixed.power);
      assert.equal(moving.power, 0);
    }
  }
});

test("the local draft depends on path, speed and distance from the base", (t) => {
  t.mock.method(Math, "random", () => 0.5);
  for (const [ms, height, steps, snuff] of [
    [75, 43, 1, true],
    [75, 43, 18, true],
    [420, 43, 18, false],
    [75, 112, 5, false],
  ]) {
    const m = twoFlames();
    const [near, far] = m.fires;
    const x = near.x - 85,
      y = near.y - height;
    let ticks = 0,
      weakest = 1;
    for (let i = 0; i < steps; i++) {
      m.swipe(
        x + (i * 170) / steps,
        y,
        x + ((i + 1) * 170) / steps,
        y,
        ms / steps,
      );
      while (ticks < Math.floor((ms * 0.06 * (i + 1)) / steps)) {
        m.tick();
        ticks++;
        weakest = Math.min(weakest, near.attachment);
      }
    }
    assert.equal(m.state, "lit");
    assert.ok(m.fires.includes(far));
    assert.equal(m.fires.includes(near), !snuff);
    if (ms > 400) assert.ok(weakest > 0.7 && weakest < 1);
    if (height > 100) assert.equal(weakest, 1);
  }
});

test("a narrow gap between well-separated roots does not cut off either gas supply", () => {
  const m = new Match();
  const a = m.igniteAt(0, true),
    b = m.igniteAt(16, true);
  a.move(m, 6);
  b.move(m, 17);
  m.partition();
  for (const i of [5, 6, 7, 8, 9, 13, 14, 15, 17, 18, 19]) m.wood[i].rate = 1;
  m.trackFires();
  assert.equal(m.fires.length, 2);
  assert.equal(m.fires[0], a);
  assert.equal(m.fires[1], b);
  assert.equal(a.last + 1, b.first);
  assert.ok(a.target < 10 && b.target > 14);
  assert.equal(m.cooling.length, 0);
});

test("when two burning ends meet, reaction stays in place and each fibre feeds just one flame", (t) => {
  t.mock.method(Math, "random", () => 0.5);
  const m = new Match();
  m.igniteAt(0, true);
  m.igniteAt(40, true);
  function reaction() {
    let mass = 0,
      moment = 0;
    for (const z of m.plumes) {
      const r = z.air.a[7];
      for (let i = 0; i < r.length; i++) {
        mass += r[i];
        moment += r[i] * (z.x + ((i % 144) - 64) * 2);
      }
    }
    return { mass, x: moment / mass };
  }
  let before, gap;
  while (m.fires.length === 2 && m.age < 1100) {
    const [a, b] = m.fires;
    gap = b.front - a.front;
    if (gap <= 3.5) before = reaction();
    a.air.meet(b.air, b.x - a.x, b.y - a.y);
    m.tick();
  }
  assert.ok(gap <= 3.5 && before.mass > 10);
  assert.equal(m.fires.length, 1);
  const old = m.cooling[0];
  const after = reaction();
  assert.ok(Math.abs(after.x - before.x) < 2);
  assert.ok(Math.abs(1 - after.mass / before.mass) < 0.05);
  assert.ok(old.air.a[7].some((z) => z > 0.001));
  assert.equal(old.power, 0);
  assert.equal(m.detached, null);
  assert.equal(m.power, m.fires[0].power);
  const vapor = () => old.air.a[3].reduce((s, v) => s + v, 0);
  const initial = vapor();
  for (let t = 0; t < 14; t++) m.tick();
  assert.ok(vapor() < initial * 0.4);
  for (let t = 0; t < 25; t++) m.tick();
  assert.ok(!m.plumes.includes(old));
});

test("a detached pocket fades over smoking wood while another flame keeps burning", (t) => {
  t.mock.method(Math, "random", () => 0.5);
  const m = twoFlames(),
    room = new RoomSmoke();
  const [a, b] = m.fires;
  const fuel = m.wood.map((w) => w.fuel);
  m.swipe(b.x - 84, b.y - 40, b.x + 84, b.y - 40, 65);
  m.tick();
  assert.equal(m.cooling[0], b);
  const reaction = () => b.air.a[7].reduce((s, v) => s + v, 0);
  const seed = reaction();
  assert.ok(seed > 0);
  for (let i = 0; i < 32; i++) {
    room.step(m, 0, 0, 0, 0);
    m.tick();
    if (i === 7) assert.ok(reaction() < 0.05 * seed);
  }
  assert.equal(m.cooling.length, 0);
  assert.ok(room.puffs.some((p) => !p.lit && p.x > 245));
  assert.ok(room.puffs.some((p) => p.lit && p.x < 110));
  assert.ok(
    m.wood.slice(32).every((w, i) => !w.burning && w.fuel === fuel[i + 32]),
  );
  assert.ok(m.wood.slice(0, 10).some((w, i) => w.fuel < fuel[i]));
  assert.equal(m.fires[0], a);
  assert.ok(m.state === "lit" && a.power > 0);
});

test("a mid-shaft fire divides, leaving a band that stops a later burn from the head", (t) => {
  t.mock.method(Math, "random", () => 0.5);
  // Aiming over the curled end puts the flame slightly nearer the head
  // than aiming over the source. Check the firebreak in both positions.
  for (const centered of [true, false]) {
    const c = burningCandle(),
      m = new Match();
    const initial = m.wood[0].fuel;
    assert.ok(touchWood(m, c, 15, 90, 1, 1, centered ? c.wax : null) > 0);
    if (centered) assert.ok(Math.abs(m.front - 15) < 0.2);
    else assert.ok(m.front < 14.7);
    for (let i = 0; i < 260; i++) m.tick();
    assert.ok(
      m.fires.length === 2 && m.fires[0].front < 13 && m.fires[1].front > 17,
    );
    assert.ok(m.wood.slice(13, 18).every((w) => w.fuel < 0.02 && !w.burning));
    assert.ok(!m.headUsed && m.wood[0].fuel === initial);
    if (centered) assert.ok(m.wood[0].heat < 0.01);
    m.tick(65, 0, 32);
    assert.ok(m.canStrike && m.state === "out");
    for (let i = 0; i < 85; i++) m.tick();
    const fuel = m.wood.map((w) => w.fuel);
    const pass = m.slide(260, 563, 420, 563, 126);
    assert.ok(pass.catch && m.headUsed && m.state === "lit");
    for (let i = 0; i < 1100 && m.state === "lit"; i++) m.tick();
    assert.equal(m.state, "out");
    assert.ok(m.wood[8].fuel < 0.1 && m.front < 15);
    assert.ok(m.wood.slice(18).every((w, i) => w.fuel === fuel[i + 18]));
    assert.ok(m.wood[35].fuel > 0.9 && !m.canStrike);
    assert.ok(touchWood(m, c, 34, 100) > 0 && m.front > 31);
  }
});

test("each projected jet can heat an isolated patch without spending the head", (t) => {
  t.mock.method(Math, "random", () => 0.5);
  const catchTime = (level, height) => {
    const m = new Match(),
      b = new FireBowl();
    b.setLevel(level);
    for (let i = 0; i < 90; i++) b.tick();
    // Replenish gas as the wood cools and diverts the stream.
    let tick = 0;
    for (; tick < 70; tick++) {
      const caught = m.receive(
        b,
        -m.offsetX(200),
        -height * 0.7 - m.offsetY(200),
        1.08,
        0.7,
      );
      m.tick();
      b.tick();
      if (caught) break;
    }
    assert.ok(tick < 70);
    assert.ok(
      Math.abs(m.front - 25) < 3 && m.wood[0].fuel === 1 && m.flare === 0,
    );
    return tick;
  };
  assert.ok(catchTime(1, 80) < catchTime(1, 25));
  catchTime(2, 125);
  catchTime(3, 170);
});

test("a reverse burn can light a previously untouched coating only once", (t) => {
  t.mock.method(Math, "random", () => 0.5);
  const m = new Match(),
    c = burningCandle();
  assert.ok(touchWood(m, c, 6, 90) > 0);
  assert.equal(m.headUsed, false);
  let pulses = 0;
  for (let i = 0; i < 510; i++) {
    m.tick();
    if (m.headAge === 1) {
      pulses++;
      assert.equal(m.coating.u, 1);
      assert.equal(m.coating.v, 0);
      assert.ok(m.coating.flux[0] > 0 && m.coating.flux.at(-1) === 0);
    }
  }
  assert.equal(pulses, 1);
  assert.ok(m.wood[0].fuel < 0.03 && !m.canStrike);
});

test("neighboring plumes draw together above their roots and release as they separate", () => {
  const a = new Match().air,
    b = new Match().air;
  for (const air of [a, b]) air.emit(64, 121, 6, 0.8, 0.06, 0, 0);
  a.meet(b, 240, 0);
  assert.equal(a.inflow[121], 0);
  a.meet(b, 43, 0);
  assert.ok(a.inflow[121] > 0.35 && b.inflow[121] < -0.35);
  assert.equal(a.inflow[147], 0);
  const center = (air) =>
    air.a[2].reduce((s, h, i) => s + h * ((i % 144) - 64), 0);
  a.step(0, 0);
  b.step(0, 0);
  assert.ok(center(a) > 0 && center(b) < 0);
  assert.ok(a.inflow.every((n) => n === 0) && b.inflow.every((n) => n === 0));
});
