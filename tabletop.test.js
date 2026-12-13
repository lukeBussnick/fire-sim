const { test } = require("node:test");
const assert = require("node:assert/strict");
const { TableSpace: T } = require("./tabletop");
const wick = { x: 155, y: 211, size: 1 };
const bowl = { x: 747, y: 226, width: 150 };
const room = T.create(wick, bowl);
const hit = (x, y) => T.surfaceAt(room, x, y);

function lamp(x, groundY, z = 68) {
  return { id: 0, x, y: T.depth(groundY), z, radius: 18 };
}
function near(a, b) {
  assert.ok(Math.abs(a - b) < 1e-6, `${a} should be near ${b}`);
}

test("the paper top meets the striker and its lower edge rests on the wood", () => {
  const top = hit(445, 415),
    front = hit(445, 566);
  assert.equal(top.id, room.box.id);
  assert.equal(front.id, room.box.id);
  assert.notEqual(top.kind, front.kind);
  near(top.z, room.box.height);
  near(front.y, room.box.front);
  near(T.project(front.y, front.z), 566);
  assert.ok(hit(445, 595).z < 2);
  assert.equal(hit(445, 597).id, 0);
  assert.equal(hit(445, 357).id, 0);
});

test("the metal follows each base on both wide and compact layouts", () => {
  const compact = T.create(
    { x: 217, y: 176, size: 0.82 },
    { x: 723, y: 226, width: 110 },
  );
  for (const scene of [room, compact]) {
    for (const part of [scene.foot, scene.cup]) {
      for (const q of [-0.6, 0, 0.6]) {
        const x = part.x + q * part.radius;
        const edge = T.project(part.y + Math.sqrt(1 - q * q) * part.radius, 0);
        const wall = T.surfaceAt(scene, x, edge - 1);
        assert.equal(wall.id, part.id);
        near(wall.nx, q);
        near(wall.z, 1 / T.cosine);
        assert.equal(T.surfaceAt(scene, x, edge + 1).id, 0);
      }
    }
    const { foot, bell } = scene;
    const shoulder = foot.x + 0.82 * bell.radius;
    assert.ok(shoulder > foot.x + foot.radius);
    const rim = T.project(bell.y, bell.height);
    assert.equal(T.surfaceAt(scene, shoulder, rim).id, bell.id);
    assert.equal(T.surfaceAt(scene, shoulder, T.project(foot.y, 0)).id, 0);
  }
});

test("a moving light swaps the bright side of the brass", () => {
  const a = hit(90, 292),
    b = hit(208, 292);
  const left = lamp(4, 332),
    right = lamp(294, 332);
  assert.ok(T.lightAt(room, a, left) > 4 * T.lightAt(room, b, left));
  assert.ok(T.lightAt(room, b, right) > 4 * T.lightAt(room, a, right));
  near(T.lightAt(room, a, left), T.lightAt(room, b, right));
});

test("the shallow brass dish and its two lips track both layouts and leave the opening dark", () => {
  const small = T.create(wick, { x: 723, y: 226, width: 110 });
  for (const { bell } of [room, small]) {
    assert.equal(T.brassPoint(bell, 0, 9.5), null);
    assert.equal(T.brassPoint(bell, 65.5, 0), null);
    const scale = bell.radius / 64.5;
    for (const [u, v] of [
      [61, 0],
      [12.85, 9.5],
      [-31, 0],
      [30, -19],
      [0, 21],
    ]) {
      const s = T.brassPoint(bell, u, v);
      near(Math.hypot(s.nx, s.ny, s.nz), 1);
      near(s.x, bell.x + u * scale);
      near(
        T.project(s.y, s.z),
        T.project(bell.y, bell.height) + (v + 1.5) * scale,
      );
      assert.ok(s.ny * T.cosine + s.nz * T.sine > 0);
    }
    const lip = T.brassPoint(bell, 61, 0),
      inner = T.brassPoint(bell, 30, 0);
    assert.ok(inner.z < lip.z && inner.nx < 0 && inner.polish < lip.polish);
  }
});

test("brass glints follow the reflected camera ray and respect a shadow across the bowl", () => {
  const s = T.brassPoint(room.bell, -36, -13);
  const dot = s.ny * T.cosine + s.nz * T.sine;
  const light = {
    x: s.x + 150 * (2 * dot * s.nx),
    y: s.y + 150 * (2 * dot * s.ny - T.cosine),
    z: s.z + 150 * (2 * dot * s.nz - T.sine),
    radius: 8,
  };
  const center = T.brassGlint(s, light);
  const mirror = T.brassPoint(room.bell, 36, -13);
  // At exact reflection, only the finish and distance reduce the peak.
  const peak = (1.6 * s.polish) / (1 + 150 ** 2 / 48000);
  assert.ok(Math.abs(center - peak) < 0.0001);
  assert.ok(center > T.brassGlint(mirror, light));
  near(
    T.brassGlint(mirror, { ...light, x: 2 * room.bell.x - light.x }),
    center,
  );
  const between = [-30, 30].map((dx) => ({
    x: dx + 0.5 * (s.x + light.x),
    y: 0.5 * (s.y + light.y),
    z: 0.5 * (s.z + light.z),
    radius: 8,
  }));
  light.shadow = T.shadowRays(between, light);
  assert.ok(T.brassGlint(s, light) < 0.1 * center);
});

test("a low lamp casts a shadow behind each solid and a raised lamp clears it", () => {
  for (const [sample, light, omit] of [
    [hit(20, 269), lamp(280, 269), "cup"],
    [hit(837, 299), lamp(660, 299), "bell"],
    [hit(445, 605), lamp(445, 407), "box"],
  ]) {
    const clear = {
      ...room,
      round: room.round.filter((o) => o.id !== room[omit].id),
    };
    if (omit === "box") clear.box = { ...room.box, height: 0 };
    const shaded = T.lightAt(room, sample, light);
    assert.ok(
      shaded > 0 && shaded < 0.4 * T.lightAt(clear, sample, light),
      omit,
    );
  }
  const sample = hit(312, 269),
    high = lamp(29, 269, 285);
  near(
    T.lightAt(room, sample, high),
    T.lightAt({ ...room, round: [] }, sample, high),
  );
});

test("shadow bounds preserve penumbrae on the floor, flutes, wax and matchbox", () => {
  let seed = 771;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (const scene of [
    room,
    T.create({ x: 217, y: 176, size: 0.82 }, { x: 723, y: 226, width: 110 }),
  ]) {
    const objects = [scene.box, ...scene.round];
    const sources = objects.flatMap((o) =>
      [-0.01, 0, 0.01, 35, 190].map((h) => ({
        x: o.x + 140 * (random() - 0.5),
        y: o.y + 140 * (random() - 0.5),
        z: o.height + h,
        radius: 18 + random() * 32,
        id: 0,
      })),
    );
    // Near the box corner, the center ray clears the wood but the
    // finite emitter is partially obscured along the clipped segment.
    const source = { x: 748.773, y: 533.929, z: 125.14, radius: 27.817, id: 3 };
    const corner = T.surfaceAt(scene, 700.5, 571.5);
    assert.ok(
      T.lightAt(scene, corner, source) <
        T.lightAt(
          { ...scene, box: { ...scene.box, height: 0 } },
          corner,
          source,
        ),
    );
    sources.push(source);
    for (const l of sources) {
      const bounds = T.shadowBounds(scene, l);
      const check = (s) =>
        assert.equal(T.lightAt(scene, s, l, bounds), T.lightAt(scene, s, l));
      check(corner);
      for (let i = 0; i < 2300; i++)
        check(T.surfaceAt(scene, 1000 * random() - 50, 680 * random()));
    }
  }
});

test("the overhang lets low light through outside the foot", () => {
  const noBell = { ...room, round: [room.cup, room.foot] };
  const edge = room.bell.x + 55;
  const wood = hit(edge, 356);
  const low = lamp(edge, 252, 18),
    high = lamp(edge, 252, 92);
  near(T.lightAt(room, wood, low), T.lightAt(noBell, wood, low));
  assert.ok(T.lightAt(room, wood, high) < 0.4 * T.lightAt(noBell, wood, high));
});

test("centroids track the flame in screen space and anchor to the fuel in depth", () => {
  for (const [id, x, y, body] of [
    [2, wick.x, wick.y, room.cup],
    [3, bowl.x, bowl.y, room.bell],
    [0, 345, 560, null],
  ]) {
    const l = T.emitter(room, id, x, y, x + 20, y - 38);
    near(l.x, x + 20);
    near(T.project(l.y, l.z), y - 38);
    near(l.y, body ? body.y : room.box.front);
    assert.ok(l.z > 0);
  }
});

const { Match, FireBowl, StrikingPaper } = require("./physics");
const CandleWax = require("./wax");
const { waxRay, matchRay, matchPlane, waxReflectance } = require("./candle");

test("a reflection follows the depth and height of the flame as the wax recedes", () => {
  const out = {};
  for (const cup of [
    room.cup,
    T.create({ x: 216, y: 170, size: 0.82 }, bowl).cup,
  ]) {
    const size = cup.radius / 101;
    const depth = cup.y - 18 * size;
    const h = cup.height + (11 * size) / T.cosine;
    const X = cup.x + 26 * size,
      Y = T.project(depth, h);
    let previous, previousDrop;
    for (const drop of [0, 6, 13]) {
      const plane = matchPlane(cup, T, drop, X, Y, depth);
      const y = T.project(depth, cup.height - ((6.5 + drop) * size) / T.cosine);
      const actual = 2 * y - (Y - 8);
      const local = (actual - plane.center) / (0.52 * size);
      if (previous) near(actual - previous, 2 * (drop - previousDrop) * size);
      previous = actual;
      previousDrop = drop;
      assert.ok(matchRay(out, plane, 26 + 4 / size, local, 0, 0, 0));
      near(out.x, 4);
      near(out.y, -8);
      assert.ok(matchRay(out, plane, 26 + 4 / size, local, 0.09, 0, 0));
      assert.ok(out.x < 4);
      assert.ok(matchRay(out, plane, 26 + 4 / size, local, 0, 0, 0.23));
      assert.ok(out.y < -8);
    }
  }
});

test("the far rim masks a low reflection and rays to a source in front miss the pool", () => {
  const out = {};
  const plane = { foot: -90, x: 0, y: -125, size: 1, lip: 6.5 };
  assert.ok(matchRay(out, plane, 0, -65, 0, 0, 0));
  assert.ok(!matchRay(out, plane, 0, -88, 0, 0, 0));
  assert.ok(!matchRay(out, { ...plane, lip: 38 }, 0, -65, 0, 0, 0));
  assert.ok(!matchRay(out, { ...plane, foot: 10 }, 0, 0, 0, 0, 0));
});

test("a flame's return grows at grazing angles and uses a unit normal", () => {
  near(waxReflectance(1, 0, 0), 0.036);
  near(waxReflectance(0, 0, 0), 1);
  near(
    waxReflectance(0.5, 0, 0),
    waxReflectance(0.5 * Math.sqrt(1.25), 0.3, -0.4),
  );
  assert.ok(waxReflectance(0.1, 0, 0) > 5 * waxReflectance(0.52, 0, 0));
});

test("wax integrates the position, height and duration of each passing flame", () => {
  const w = new CandleWax();
  w.absorption.fill(1);
  const right = 40 * w.side + 58,
    left = right - 36;
  w.irradiate(45, 0, 110, 8, 22);
  const far = w.incoming[right];
  assert.ok(far > 0);
  w.incoming.fill(0);
  w.irradiate(45, 0, 53, 8, 22);
  const near = w.incoming[right];
  assert.ok(near > 3 * far && near > 5 * w.incoming[left]);
  w.step(false, 0);
  w.irradiate(45, 0, 53, 8, 22);
  w.step(false, 0);
  w.step(false, 0);
  assert.ok(Math.abs(w.energy[right] - (near * 2 - 0.0025)) < 1e-7);
  assert.ok(!w.pool && w.incoming.every((q) => q === 0));
  for (let n = 0; n < 210; n++) {
    w.irradiate(45, 0, 53, 8, 22);
    w.step(false, 0);
  }
  assert.equal(w.liquid[right], 1);
  assert.equal(w.liquid[left], 0);
  assert.equal(w.rootMelt, 0);
  for (let i = 0; i < 600; i++) w.step(false, 0);
  assert.equal(w.history[right], 1);
  assert.equal(w.pool, 0);
  assert.equal(w.warm, false);
});

test("the rim shields wax from low sources beyond the brass wall", () => {
  const w = new CandleWax();
  w.irradiate(-112, 0, 19, 25, 22);
  w.irradiate(0, 0, -14, 25, 22);
  w.irradiate(310, 0, 50, 25, 22);
  assert.equal(w.warm, false);
  w.irradiate(-112, 0, 54, 25, 22);
  assert.equal(w.incoming[40 * w.side + 4], 0);
  assert.ok(w.incoming[40 * w.side + 40] > 0);
  assert.equal(w.incoming[15 * w.side + 10], 0);
});

test("the heat footprint follows a leaning reaction at the burning wood in both layouts", () => {
  const m = new Match();
  m.strike(133, 730);
  m.front = 14;
  assert.equal(m.air.lowerFlame(), null);
  m.air.expansion[(147 - 10) * 144 + 64 + 6] = 18;
  m.air.expansion[(147 - 10) * 144 + 64 + 2] = 6;
  m.air.expansion[28 * 144 + 64] = 80;
  assert.deepEqual(m.air.lowerFlame(), { power: 24, x: 10, up: 20 });
  for (const layout of [room, T.create({ x: 217, y: 176, size: 0.82 }, bowl)]) {
    const w = new CandleWax(),
      cup = layout.cup,
      scale = cup.radius / 101;
    const x = cup.x + 35 * scale - 10 - m.frontX;
    const y = T.project(cup.y, 65 / T.cosine) - m.frontY;
    T.heatWax(layout, w, m, x, y, 1);
    const i = w.incoming.indexOf(Math.max(...w.incoming));
    assert.equal(i % 81, 54);
    // At the resting angle the shaft is level. The grain above the
    // center of the cup fixes its depth. The burning section farther
    // along the shaft projects toward the far side of the wax.
    const along = (35 * scale - 10) / m.ux;
    const row = 40 + (m.uy * along) / (0.52 * scale * w.pitch);
    assert.equal(Math.floor(i / 81), Math.round(row));
    assert.ok(w.warm);
    w.incoming.fill(0);
    w.supply.reserve = 0;
    w.supply.sections.fill(0);
    T.heatWax(layout, w, m, x, y, 1);
    assert.ok(w.incoming.every((q) => !q));
  }
});

test("the braid takes up liquid across the same footprint that presses on the pool", () => {
  const w = new CandleWax();
  const at = (x, y) => y * w.side + x;
  const r = w.braid[0];
  assert.ok(Math.abs(r.x + 6 - w.rootX) < 1e-8);
  assert.ok(Math.abs((r.y - 18.5) / 0.52 - w.rootY) < 1e-8);
  assert.equal(w.footprint.indexOf(Math.max(...w.footprint)), at(38, 42));
  w.liquid[at(36, 40)] = 1;
  assert.equal(w.rootMelt, 0);
  w.liquid[at(38, 42)] = 1;
  assert.ok(
    Math.abs(w.rootMelt - w.pitch ** 2 / (Math.PI * 3.25 ** 2)) < 0.002,
  );
  w.liquid.fill(0);
  for (let j = 41; j <= 43; j++)
    for (let i = 37; i <= 39; i++) w.liquid[at(i, j)] = 1;
  assert.equal(w.rootMelt, 1);
  w.depth = 3.2;
  w.shape(1);
  assert.equal(w.rootMelt, 1);
  assert.ok(Math.abs(r.y - 21.1 - w.depth) < 1e-8);
});

test("the pool mirrors the braid about its current foot and tilts the reflected ray with the surface", () => {
  const out = {};
  for (const depth of [0, 1.3, 3.4]) {
    const root = 21.1 + depth;
    for (const lift of [-0.4, 0, 0.47]) {
      assert.ok(waxRay(out, 7, root + 13, root, 0, 0, lift));
      assert.equal(out.x, 7);
      assert.ok(
        Math.abs(out.y - (root - 13 - 2 * Math.sqrt(1 - 0.52 ** 2) * lift)) <
          1e-9,
      );
    }
    assert.ok(!waxRay(out, 0, root - 1, root, 0, 0, 0));
    assert.ok(!waxRay(out, 0, root + 13, root, 0, 1, 0));
    for (const sign of [1, -1]) {
      assert.ok(waxRay(out, 0, root + 13, root, sign * 0.14, 0.05, 0));
      assert.ok(out.x * sign < 0 && out.y > root - 13);
    }
  }
});

function daylight(cup, wax, match) {
  const field = new Float32Array(wax.side ** 2);
  const cotton = new Float32Array(wax.braid.length);
  T.waxDaylight(cup, wax, match, field, cotton);
  assert.ok(field.every((v) => v > 0 && v <= 1));
  assert.ok(cotton.every((v) => v > 0 && v <= 1));
  return { field, cotton };
}

test("a cropped light map retains a filter margin on every visible edge", () => {
  const Room = require("./room");
  const l = Object.assign(Object.create(Room.prototype), {
    cols: 304,
    rows: 240,
    step: 3,
  });
  assert.deepEqual(l.visible(-80, -30), { x0: 0, y0: 0, x1: 304, y1: 240 });
  let skipped = 0;
  for (const [w, h] of [
    [390, 844],
    [844, 390],
    [1220, 830],
    [2190, 940],
  ]) {
    const scale = Math.min(w / 680, h / 730, 1.65);
    const left = 450 - w / (2 * scale),
      top = 373 - h / (2 * scale);
    const right = 900 - left,
      bottom = 746 - top;
    l.view = { left, top, right, bottom, scale };
    const pad = 3 + 2 / scale;
    for (const [x, y] of [
      [-140, 17],
      [-55, -104],
      [70, -17],
      [162, 84],
      [260, 177],
    ]) {
      const { x0, x1, y0, y1 } = l.visible(x, y);
      for (let i = 0; i < l.cols; i++) {
        const X = (x + i + 0.5) * 3;
        if (X > left - pad && X < right + pad) assert.ok(i >= x0 && i < x1);
        else if (i < x0 || i >= x1) skipped++;
      }
      for (let j = 0; j < l.rows; j++) {
        const Y = (y + j + 0.5) * 3;
        if (Y > top - pad && Y < bottom + pad) assert.ok(j >= y0 && j < y1);
      }
    }
  }
  assert.ok(skipped > 500);
});

test("lighting follows individual plumes through color, movement and replacement", () => {
  const Room = require("./room");
  // Isolate the visibility decisions from the browser's Canvas backend.
  let shadows = 0,
    tints = 0;
  const lighting = Object.assign(Object.create(Room.prototype), {
    step: 3,
    cols: 2,
    rows: 1,
    lamps: new WeakMap(),
    match: [{ x: 9, screenY: 2, z: 5, radius: 13 }],
    shade(pass, lamp) {
      pass.response[0] = lamp.x;
      shadows++;
    },
    tint(pass, spectrum) {
      pass.red = spectrum.red;
      tints++;
    },
  });
  const m = new Match();
  m.strike(127, 810);
  m.igniteAt(40, true);
  const [a, b] = m.fires;
  const first = lamp(105, 290),
    second = lamp(421, 247);
  const color = { red: 245, green: 195, blue: 82, diffuse: 0.53 };
  const one = lighting.lightMap(first, color, a);
  const two = lighting.lightMap(second, color, b);
  assert.notEqual(one, two);
  assert.equal(lighting.lightMap(first, { ...color, diffuse: 0.77 }, a), one);
  assert.equal(shadows, 2);
  assert.equal(tints, 2);
  lighting.lightMap(first, { ...color, red: 247 }, a);
  assert.equal(shadows, 2);
  assert.equal(tints, 3);
  assert.equal(one.red, 247);
  assert.equal(two.red, 245);
  assert.equal(one.response[0], 105);
  assert.equal(two.response[0], 421);
  lighting.lightMap({ ...second, x: 425 }, color, b);
  assert.equal(shadows, 3);
  assert.equal(two.response[0], 425);
  lighting.match = [{ ...lighting.match[0], radius: 12.4 }];
  lighting.lightMap(first, color, a);
  assert.equal(shadows, 4);
  const fresh = new Match();
  assert.notEqual(lighting.lightMap(first, color, fresh.fires[0]), one);
  assert.equal(shadows, 5);
});

test("window light on wax follows the match and softens as the wax recedes", () => {
  const m = new Match();
  for (const size of [1, 0.82]) {
    const scene = T.create({ ...wick, size }, bowl);
    const wax = new CandleWax();
    const mask = (...pt) =>
      daylight(scene.cup, wax, pt.length ? T.splint(scene, m, ...pt, 1) : null);
    const clear = mask();
    assert.deepEqual(mask(410, 325), clear);
    const shade = () => {
      const base = mask();
      const { field, cotton } = mask(140, 197);
      let max = 0,
        sum = 0,
        y = 0;
      for (let i = 0; i < field.length; i++) {
        const d = base.field[i] - field[i];
        assert.ok(d >= 0);
        max = Math.max(max, d);
        sum += d;
        y += d * Math.floor(i / wax.side);
      }
      return { max, y: y / sum, light: Math.min(...cotton) };
    };
    const high = shade();
    assert.deepEqual(mask(67, 233).cotton, clear.cotton);
    wax.supply.evaporated = 8000;
    const low = shade();
    // The shadow passes beyond the shorter wick but still crosses the wax.
    assert.ok(high.light < 0.55 && low.light > 0.95);
    const lowered = T.splint(scene, m, 140, 197, 0.25);
    assert.ok(Math.min(...daylight(scene.cup, wax, lowered).cotton) < 0.85);
    assert.ok(high.max > low.max && low.max > 0.1);
    assert.ok(low.y > high.y + 5);
  }
});

test("the curling wick casts a shorter shadow toward the front right", () => {
  const wax = new CandleWax();
  function moments() {
    const { field } = daylight(room.cup, wax);
    let sum = 0,
      x = 0,
      y = 0;
    for (let i = 0; i < field.length; i++) {
      const shade = 1 - field[i];
      sum += shade;
      x += shade * ((i % wax.side) - 40);
      y += shade * (Math.floor(i / wax.side) - 40);
    }
    return { x: x / sum, y: y / sum };
  }
  const fresh = moments();
  for (const p of wax.braid) p.char = 1;
  wax.shape(0);
  const curled = moments();
  assert.ok(fresh.x > curled.x && curled.x > 0);
  assert.ok(fresh.y > curled.y && curled.y > 0);
});
const {
  roomPaths,
  fireResponse,
  torchResponse,
  scrapeResponse,
  soundNoise,
  noiseFold,
  noisePair,
  SoundFrame,
} = require("./audio");
const { GrainSplits } = require("./wood");

test("sustained noise keeps its power without repeating at either buffer length", () => {
  for (const sampleRate of [44100, 48000]) {
    const ctx = {
      sampleRate,
      createBuffer(channels, length, rate) {
        assert.equal(rate, sampleRate);
        assert.equal(channels, 1);
        const data = new Float32Array(length);
        return { getChannelData: () => data };
      },
    };
    const [a, b] = noisePair(ctx, soundNoise(2183)).map((buf) =>
      buf.getChannelData(0),
    );
    assert.equal(a.length, 5 * sampleRate);
    assert.equal(b.length, a.length - 1);
    // Web Audio interpolates linearly between successive curve points.
    const value = (i) => {
      const average = (a[i % a.length] + b[i % b.length]) / 2;
      const index = (average + 1) * 0.5 * (noiseFold.length - 1);
      const j = Math.min(Math.floor(index), noiseFold.length - 2);
      return noiseFold[j] + (index - j) * (noiseFold[j + 1] - noiseFold[j]);
    };
    let mean = 0,
      energy = 0;
    const lags = [1, b.length, a.length, 2 * a.length];
    const products = lags.map(() => 0);
    for (let i = 0; i < a.length; i++) {
      const x = value(i);
      mean += x;
      energy += x * x;
      for (let j = 0; j < lags.length; j++)
        products[j] += x * value(i + lags[j]);
    }
    assert.ok(Math.abs(mean / a.length) < 0.006);
    assert.ok(Math.abs(energy / a.length - 1 / 3) < 0.006);
    for (const cross of products) assert.ok(Math.abs(cross / energy) < 0.012);
  }
});

test("a brief sweep and a lost flame contribute only while moving or burning", () => {
  const m = new Match(),
    b = new FireBowl(),
    frame = new SoundFrame();
  m.strike(130, 700);
  const first = m.fires[0],
    other = new Match().fires[0];
  first.power = 0.8;
  other.power = 0.2;
  m.flare = 0.9;
  frame.sample(m, 0, b);
  m.flare = 0;
  m.fires = [other, first];
  frame.sample(m, 24, b);
  m.fires = [other];
  frame.sample(m, 0, b);
  m.state = "out";
  for (let i = 0; i < 3; i++) frame.sample(m, 0, b);
  assert.equal(frame.ticks, 6);
  near(frame.air.level(6), 1 / Math.sqrt(6));
  near(frame.air.tone(260), 750);
  near(frame.flare.level(6), 0.9 / Math.sqrt(6));
  near(frame.flare.highTone(2800), 4510);
  assert.equal(frame.fires.size, 2);
  for (const fire of [first, other]) {
    const zone = frame.fires.get(fire);
    const out = fireResponse(fire);
    near(zone.level(6), out.gain / Math.sqrt(3));
    near(zone.tone(345), out.body);
    near(zone.highTone(3600), out.hiss);
  }
  assert.equal(frame.jet.level(6), 0);
  assert.equal(frame.roar.tone(158), 158);
});

test("sound power and frequency moments survive batching through the flare and burner transitions", (t) => {
  t.mock.method(Math, "random", () => 0.5);
  const b = new FireBowl(),
    m = new Match();
  m.strike(120, 710);
  const bands = ["air", "jet", "roar", "thrust", "flare", "wood"];
  for (const setting of [1, 2, 3, 0]) {
    b.setLevel(setting);
    const frame = new SoundFrame();
    let powers = bands.map(() => 0),
      moments = bands.map(() => 0);
    for (let i = 0; i < 6; i++) {
      m.tick();
      b.tick();
      const speed = [0, 6, 18, 25, 9, 0][i];
      frame.sample(m, speed, b);
      const wind = Math.min(1, speed / 24);
      const sound = torchResponse(b);
      const fire = fireResponse(m.fires[0]);
      const values = [
        [wind ** 2, 260 + 490 * wind],
        [sound.jet, sound.hiss],
        [sound.roar, sound.body],
        [sound.thrust, sound.throat],
        [m.flare, 235 + 200 * m.flare],
        [fire.gain, fire.body],
      ];
      for (const [j, [gain, hz]] of values.entries()) {
        powers[j] += gain ** 2;
        moments[j] += gain ** 2 * hz;
      }
    }
    for (const [j, name] of bands.entries()) {
      const band = name === "wood" ? frame.fires.get(m.fires[0]) : frame[name];
      near(band.level(6) ** 2, powers[j] / 6);
      near(band.tone(0) * band.power, moments[j]);
    }
    if (!setting) assert.ok(frame.jet.power > 0 && b.jetFlow === 0);
  }
});

test("the same rough spots sound in the same order across coalesced pointer samples", () => {
  const swipe = (n, dir) => {
    const m = new Match(),
      passes = [];
    const x = (i) => (dir > 0 ? 280 : 580) + (dir * 155 * i) / n;
    const y = (i) => 555 + (7 * i) / n;
    for (let i = 0; i < n; i++) {
      const p = m.slide(
        x(i),
        y(i),
        x(i + 1),
        y(i + 1),
        85 / n,
        270 + (85 * (i + 1)) / n,
      );
      if (p?.grip) passes.push(p);
    }
    const last = passes.at(-1);
    assert.ok(last.catch);
    const hits = passes.flatMap((p) => p.impacts ?? []);
    assert.ok(hits.length >= 5);
    assert.ok(hits.every((h) => (last.catch.x - h.col - 0.5) * dir >= 0));
    const sound = scrapeResponse(passes);
    assert.ok(sound.span <= 0.022 && sound.hits.at(-1).time < sound.span);
    assert.ok(
      sound.hits.every((p, i) => !i || p.time > sound.hits[i - 1].time),
    );
    return JSON.stringify([hits.map((h) => h.col), sound], (_, v) =>
      typeof v === "number" ? Number(v.toFixed(8)) : v,
    );
  };
  for (const dir of [-1, 1]) {
    const original = swipe(1, dir);
    for (const n of [2, 6, 24, 70]) assert.equal(swipe(n, dir), original);
  }
});

test("paper impacts follow local wear, pressure, direction and speed", () => {
  const paper = new StrikingPaper();
  function stroke(
    reverse = false,
    ms = 80,
    pen = 1,
    lane = 559,
    stock = new StrikingPaper(),
  ) {
    const a = reverse ? 340 : 280,
      b = reverse ? 280 : 340;
    const pass = new Match(stock).slide(a, lane, b, lane, ms, ms, pen);
    assert.ok(!pass.catch);
    const sound = scrapeResponse([pass]);
    return { cols: pass.impacts.map((h) => h.col), ...sound };
  }
  const fresh = stroke(false, 80, 1, 559, paper);
  const reverse = stroke(true);
  assert.deepEqual(fresh.cols, reverse.cols.reverse());
  const weak = stroke(false, 80, 0.7),
    slow = stroke(false, 210);
  for (let i = 0; i < 18; i++) stroke(false, 80, 1, 559, paper);
  const worn = stroke(false, 80, 1, 559, paper);
  assert.deepEqual(fresh.cols, worn.cols);
  for (const [i, hit] of fresh.hits.entries()) {
    const other = reverse.hits.at(-1 - i);
    assert.ok(Math.abs(hit.time + other.time - fresh.span) < 1e-8);
    assert.equal(hit.hz, other.hz);
    assert.ok(worn.hits[i].hz < hit.hz && worn.hits[i].level < hit.level);
    assert.ok(weak.hits[i].level < hit.level && slow.hits[i].level < hit.level);
  }
  const next = stroke(false, 80, 1, 581, paper);
  assert.notDeepEqual(next.cols, worn.cols);
  assert.deepEqual(next, stroke(false, 80, 1, 581));
});

test("audio excitation has a private sequence independent of simulation draws", (t) => {
  t.mock.method(Math, "random", () =>
    assert.fail("audio advanced the fire sequence"),
  );
  const first = soundNoise(184),
    replay = soundNoise(184),
    other = soundNoise(185);
  assert.notEqual(other(), soundNoise(184)());
  for (let i = 0; i < 8192; i++) {
    const q = first();
    assert.ok(q >= 0 && q < 1);
    assert.equal(q, replay());
  }
});

test("a split opens once in changing wood and remains after cooling and relighting", () => {
  const m = new Match();
  const grain = new GrainSplits(() => 0.5);
  const path = grain.paths[0],
    w = m.wood[path.index];
  w.heat = w.rate = 1;
  w.paraffin = 0;
  assert.equal(grain.advance(m.wood), null);
  assert.equal(grain.map.some(Boolean), false);
  w.carbon = path.threshold * 0.8;
  w.oxidized = path.threshold * 0.21;
  w.rate = 0;
  assert.equal(grain.advance(m.wood), null);
  w.rate = 1;
  const sound = grain.advance(m.wood);
  assert.equal(sound.index, path.index);
  assert.ok(sound.energy > 0 && sound.energy <= 1);
  assert.ok(path.opened > 0 && path.opened < path.pixels.length);
  w.rate = w.heat = 0;
  for (let t = 0; t < 4; t++) assert.equal(grain.advance(m.wood), null);
  assert.equal(path.opened, path.pixels.length);
  assert.ok(path.pixels.every((p) => grain.map[p.slot] > 0));
  const set = grain.map.slice();
  w.rate = w.heat = 1;
  assert.equal(grain.advance(m.wood), null);
  assert.deepEqual(grain.map, set);
  assert.ok(grain.paths.slice(1).every((p) => !p.opened));
});

test("small splits remain visible and the loudest new split wins a busy tick", () => {
  const m = new Match(),
    grain = new GrainSplits(() => 0.5);
  const [left, right] = grain.paths;
  const a = m.wood[left.index],
    b = m.wood[right.index];
  for (const w of [a, b]) {
    w.carbon = 0.11;
    w.rate = 1;
    w.heat = 1;
  }
  a.rate = 0.75;
  assert.equal(grain.advance(m.wood).index, right.index);
  assert.ok(left.opened && right.opened);
  const next = grain.paths[2];
  const c = m.wood[next.index];
  c.carbon = 0.11;
  c.heat = 0.5;
  c.rate = 0.1;
  assert.equal(grain.advance(m.wood), null);
  assert.ok(next.opened);
});

test("cracks track actual charring with no leftover pulses after a flick", (t) => {
  t.mock.method(Math, "random", () => 0.5);
  const m = new Match(),
    grain = new GrainSplits();
  m.strike(120, 600);
  let count = 0;
  for (let i = 0; i < 260; i++) {
    m.tick();
    const e = grain.advance(m.wood);
    if (!e) continue;
    count++;
    const w = m.wood[e.index];
    assert.ok(w.burning && w.carbon > 0 && w.paraffin === 0);
  }
  assert.ok(count >= 2 && count < 12);
  for (let i = 0; i < 4; i++) {
    m.tick(32, 0);
    grain.advance(m.wood);
  }
  assert.equal(m.state, "out");
  for (let i = 0; i < 45; i++) {
    m.tick();
    assert.equal(grain.advance(m.wood), null);
  }
});

test("sound reaches the near ear first and shades high frequencies at the far ear", () => {
  const left = roomPaths({ x: 144, y: 620, z: 95 }),
    right = roomPaths({ x: 744, y: 620, z: 95 });
  const center = roomPaths({ x: 444, y: 620, z: 95 });
  near(center[0].delay, center[1].delay);
  near(center[0].level, center[1].level);
  assert.ok(left[0].delay < left[1].delay && left[0].level > left[1].level);
  assert.ok(left[1].shade < left[0].shade);
  for (const i of [0, 1, 2, 3]) {
    near(left[i].delay, right[i ^ 1].delay);
    near(left[i].level, right[i ^ 1].level);
  }
});

test("a raised source separates from the table return and recedes toward the far edge", () => {
  const floor = roomPaths({ x: 332, y: 1060, z: 0 });
  const lifted = roomPaths({ x: 332, y: 1060, z: 280 });
  const far = roomPaths({ x: 332, y: 100, z: 280 });
  for (let i = 0; i < 2; i++) {
    near(floor[i].delay, floor[i + 2].delay);
    assert.ok(lifted[i].delay < lifted[i + 2].delay);
    assert.ok(lifted[i].level > far[i].level && lifted[i].delay < far[i].delay);
    near(lifted[i].level * lifted[i].delay, far[i].level * far[i].delay);
    for (const j of [2, 4, 6]) {
      assert.ok(far[i + j].lowpass > 0 && far[i + j].level < far[i].level);
      assert.ok(far[i + j].delay > far[i].delay && far[i + j].delay < 0.03);
    }
    assert.ok(lifted[i + 4].delay < lifted[i + 6].delay);
  }
});

test("constant heat release stays quiet and a change excites a brief breath", () => {
  const f = new Match().fires[0];
  f.power = 0.52;
  f.air.release = 19;
  const stable = fireResponse(f);
  assert.ok(stable.gain > 0 && stable.gain < 0.02);
  // A step with no incoming fuel abruptly stops the previous release.
  f.air.step(0, 0);
  const changing = fireResponse(f);
  assert.ok(changing.gain > 5 * stable.gain);
  for (let i = 0; i < 20; i++) f.air.step(0, 0);
  assert.ok(fireResponse(f).gain < stable.gain);
  f.power = 0;
  assert.equal(fireResponse(f).gain, 0);
});

test("a section of cotton can trigger a tick only on first charring", () => {
  const wax = new CandleWax();
  assert.equal(wax.newChar, false);
  wax.tip.heat = 1;
  wax.tip.char = 0.999;
  wax.shape(1);
  assert.equal(wax.newChar, true);
  assert.equal(wax.tip.char, 1);
  for (const heat of [1, 0, 0, 1]) {
    wax.shape(heat);
    assert.equal(wax.newChar, false);
  }
});

test("each burning region drives its own sound with local gas expansion", (t) => {
  t.mock.method(Math, "random", () => 0.5);
  const m = new Match();
  assert.equal(fireResponse(m.fires[0]).gain, 0);
  m.strike(130, 700);
  m.igniteAt(40, true);
  for (let i = 0; i < 110; i++) m.tick();
  const [head, tail] = m.fires;
  const nodes = T.splint(room, m, 295, 290, 1);
  for (const f of [head, tail]) {
    near(
      f.air.release,
      f.air.expansion.reduce((sum, q) => sum + q, 0),
    );
    assert.ok(f.air.release > 0);
    const point = T.burnSite(nodes, 295, 290, m, f);
    near(point.x, 295 + f.x);
    near(point.z, T.fuelHeight(nodes, f.front));
    near(T.project(point.y, point.z), 290 + f.y);
  }
  const a = fireResponse(head),
    b = fireResponse(tail);
  assert.ok(a.gain > b.gain && b.gain > 0);
  assert.ok(a.body > b.body);
  tail.wind = 12;
  tail.air.crosswind = -1;
  const blown = fireResponse(tail);
  assert.ok(blown.gain > b.gain && blown.body > b.body && blown.hiss > b.hiss);
  assert.deepEqual(fireResponse(head), a);
  tail.air.release = 0;
  assert.ok(fireResponse(tail).gain < blown.gain);
  m.fires = [head];
  m.power = head.power;
  assert.deepEqual(fireResponse(head), a);
});

test("the inlet brightens immediately and the roar deepens with the growing jet", (t) => {
  t.mock.method(Math, "random", () => 0.5);
  const b = new FireBowl();
  const advance = (n) => {
    for (let i = 0; i < n; i++) b.tick();
    return torchResponse(b);
  };
  assert.equal(advance(0).jet, 0);
  b.setLevel(1);
  const inlet = advance(1);
  assert.ok(inlet.jet > 0 && inlet.roar === 0);
  const blue = advance(100);
  assert.ok(blue.roar > 0 && blue.jet > inlet.jet && blue.hiss > inlet.hiss);
  b.setLevel(2);
  const opening = advance(1),
    surge = advance(9),
    mid = advance(100);
  assert.ok(opening.hiss > blue.hiss && opening.hiss < mid.hiss);
  assert.ok(opening.jet > blue.jet && opening.jet < mid.jet);
  assert.ok(Math.abs(opening.body - blue.body) < 4);
  assert.ok(opening.body > surge.body && surge.body > mid.body);
  b.setLevel(3);
  const high = advance(100);
  assert.ok(high.hiss > mid.hiss && high.jet > mid.jet);
  assert.ok(
    high.body < mid.body && high.roar > mid.roar && mid.roar > blue.roar,
  );
  assert.ok(high.thrust > mid.thrust && mid.thrust > 0 && blue.thrust === 0);
  b.air.crosswind = 1.4;
  const bent = torchResponse(b);
  assert.ok(
    bent.roar > high.roar && bent.body > high.body && bent.jet === high.jet,
  );
  b.setLevel(1);
  const closing = advance(1);
  assert.ok(
    closing.hiss > blue.hiss &&
      closing.hiss < high.hiss &&
      closing.body < blue.body * 0.6,
  );
  const narrowed = advance(16);
  assert.ok(narrowed.body > closing.body && narrowed.hiss === blue.hiss);
  assert.ok(Math.abs(advance(92).body - blue.body) < 5);
});

test("the inlet closes before the last sound of combustion and both fall silent", (t) => {
  t.mock.method(Math, "random", () => 0.5);
  for (const level of [1, 2, 3]) {
    const b = new FireBowl();
    b.setLevel(level);
    for (let i = 0; i < 90; i++) b.tick();
    const before = torchResponse(b);
    b.setLevel(0);
    b.tick();
    const closing = torchResponse(b);
    assert.ok(closing.jet > 0 && closing.jet < before.jet);
    b.tick();
    assert.equal(torchResponse(b).jet, 0);
    assert.ok(torchResponse(b).roar > 0);
    for (let i = 0; i < 120; i++) b.tick();
    assert.equal(torchResponse(b).roar, 0);
    assert.equal(torchResponse(b).jet, 0);
    assert.equal(torchResponse(b).thrust, 0);
  }
});

const { ButtonWood, AshCrust, PlateSurface } = require("./controls");

test("a local flame starts a travelling burn in a thin strip but a glancing pass cools", () => {
  for (const duration of [3, 60]) {
    const wood = new ButtonWood(80, 4),
      flux = new Float32Array(80);
    flux.fill(0.94, 34, 42);
    for (let t = 0; t < 1000; t++) {
      if (t === duration) flux.fill(0);
      wood.step(0, 0, 240, flux);
      if (t === 45) assert.equal(wood.strips[0].char, 0);
    }
    if (duration === 3) assert.equal(wood.char, 0);
    else assert.ok(wood.ash > 1.4);
  }
});

test("carbon sticks to cool metal locally, clean hot gas clears it and the temper film stays", () => {
  const plate = new PlateSurface();
  const sample = { heat: 1, soot: 1, debt: 0.8 };
  const patch = [
    {
      x: 0,
      y: 0,
      air: {
        surfaceGas(x, y, out) {
          if (x > 20) return false;
          Object.assign(out, sample);
          return true;
        },
      },
    },
  ];
  for (let i = 0; i < 100; i++) plate.step(true, patch, 160, 44);
  const dirty = plate.carbon[0];
  assert.ok(dirty > 0.6 && plate.carbon[70] === 0 && plate.tint[0] > 0.25);
  sample.soot = sample.debt = 0;
  for (let i = 0; i < 100; i++) plate.step(true, patch, 160, 44);
  assert.ok(plate.carbon[0] < dirty * 0.2);
  const color = plate.tint[0];
  for (let i = 0; i < 650; i++) plate.step(true, [], 160, 44);
  assert.ok(!plate.hot && plate.tint[0] >= color && plate.tint[70] === 0);
});
const { TorchDial } = require("./burner");
const { MatchTable } = require("./matches");

test("a pressed selector compresses and settles at the chosen detent through reversal", () => {
  const dial = new TorchDial();
  dial.held = true;
  for (let i = 0; i < 6; i++) dial.step(0, false);
  assert.ok(dial.press > 0.98 && dial.position === 0);
  dial.held = false;
  dial.step(1, false);
  assert.ok(dial.press < 0.98 && dial.position > 0 && dial.position < 1);
  for (let i = 0; i < 5; i++) dial.step(3, false);
  assert.ok(dial.position > 1);
  for (let i = 0; i < 42; i++) dial.step(0, false);
  assert.deepEqual(dial, new TorchDial());
  dial.step(3, true);
  assert.equal(dial.position, 3);
});

test("the raised metal burner meets the visible port on desktop and phone", () => {
  for (const width of [110, 150]) {
    const bowl = { x: 715, width, baseY: 237, y: 237 - (57 * width) / 150 };
    const scene = T.create({ x: 160, y: 210, size: 1 }, bowl);
    const n = scene.nozzle;
    near(T.project(n.y, n.height), bowl.y);
    near(n.bottom, scene.bell.height);
    near(T.surfaceAt(scene, n.x, bowl.y).z, n.height);
  }
});

test("wood cools to dark charcoal after a short burn, then erodes unevenly under sustained heat", () => {
  const wood = new ButtonWood(54, 3);
  const crust = new AshCrust(true, () => 0.5);
  const lost = new Set();
  const advance = (power, ticks) => {
    for (let n = 0; n < ticks; n++) {
      wood.step(power, 70, 140);
      crust.step(wood, (cell) => {
        assert.ok(!lost.has(cell));
        lost.add(cell);
      });
    }
  };
  advance(1, 90);
  advance(0, 720);
  assert.ok(wood.char > 0.95 && wood.ash < 0.14 && !lost.size);
  advance(1, 300);
  assert.ok(wood.ash > 0.65 && lost.size > 0 && lost.size < crust.cells.length);
  advance(0, 650);
  const stable = lost.size;
  advance(0, 200);
  assert.equal(lost.size, stable);
  advance(1, 850);
  assert.equal(lost.size, crust.cells.length);
  assert.equal(wood.burn, 0);
});

test("wood held by either screw survives a gap, while a cut-out middle drops intact", () => {
  const crust = new AshCrust(true, () => 0.5);
  const [left, right] = crust.anchors;
  const chips = [];
  function cut(column) {
    for (const p of crust.cells) {
      if (Math.floor(p.u * crust.columns) !== column) continue;
      p.gone = true;
      crust.remaining -= p.area;
    }
    crust.detach(
      () => assert.fail("solid wood became dust"),
      (group) => chips.push(group),
    );
  }
  cut(4);
  assert.equal(chips.length, 0);
  assert.ok(crust.pressable);
  cut(15);
  assert.equal(chips.length, 1);
  assert.ok(
    chips[0].length > 40 && chips[0].every((p) => p.char === 0 && p.gone),
  );
  assert.ok(!left.gone && !right.gone && !crust.pressable);
  assert.equal(
    crust.remaining,
    crust.cells.reduce((n, p) => n + (p.gone ? 0 : p.area), 0),
  );
});

test("a broken screw seat releases the block and powder cannot hold its halves together", () => {
  const crust = new AshCrust(false, () => 0.5);
  const pin = crust.anchors[0];
  pin.gone = true;
  crust.remaining -= pin.area;
  for (const p of crust.cells)
    if (Math.floor(p.v * crust.rows) === 3) p.ash = 1;
  const dust = [],
    chips = [];
  crust.detach(
    (p) => dust.push(p),
    (group) => chips.push(group),
  );
  assert.ok(dust.length > 0 && dust.every((p) => p.ash === 1));
  assert.equal(chips.length, 2);
  assert.equal(crust.remaining, 0);
  assert.equal(crust.pressable, false);
  assert.equal(1 + dust.length + chips.flat().length, crust.cells.length);
});

test("sustained jet exposure can leave only ash or free a partly unburnt splinter", () => {
  let powderOnly = false,
    solid = false;
  for (let seed = 1; seed <= 10; seed++) {
    let state = seed;
    const random = () =>
      (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296;
    const crust = new AshCrust(true, random),
      wood = new ButtonWood(54, 3);
    let chunks = 0;
    for (let i = 0; i < 900 && crust.remaining; i++) {
      wood.step(1, 55, 139);
      const working = crust.pressable;
      crust.step(
        wood,
        () => {},
        (group) => {
          chunks++;
          solid ||= group.length >= 5 && group.some((p) => p.char < 0.85);
        },
      );
      if (!working) assert.ok(!crust.pressable);
    }
    assert.equal(crust.remaining, 0);
    assert.ok(!crust.pressable);
    powderOnly ||= !chunks;
  }
  assert.ok(powderOnly && solid);
});

test("pickup changes drawing order while replacement preserves burning matches and shared paper", () => {
  const table = new MatchTable(),
    paper = new StrikingPaper();
  for (let i = 0; i < 4; i++) table.add(new Match(paper));
  const [a, b, c, d] = table.order;
  for (const r of table.stack) {
    assert.equal(table.pick(r.x, r.y), r);
    assert.equal(
      table.pick(r.x + r.model.offsetX(260), r.y + r.model.offsetY(260)),
      r,
    );
  }
  table.select(a);
  assert.equal(table.current, a);
  a.model.strike(140, 900);
  c.model.state = "out";
  const next = table.add(new Match(paper));
  assert.deepEqual(table.order, [a, b, d, next]);
  table.add(new Match(paper));
  assert.ok(!table.stack.includes(b) && table.stack.includes(a));
  for (const r of table.order) {
    assert.equal(r.model.paper, paper);
    if (r !== a) r.model.strike(140, 900);
  }
  assert.ok(table.full);
  assert.equal(table.add(new Match(paper)), null);
  assert.equal(table.stack.length, 4);
});

test("heat travels across the wooden controls and a short flash cannot ignite them", () => {
  const near = new ButtonWood(20, 1),
    far = new ButtonWood(20, 2);
  for (let i = 0; i < 8; i++) {
    near.step(1, 0, 44);
    far.step(1, 155, 44);
  }
  assert.ok(near.heat > far.heat && far.heat > 0);
  for (let i = 0; i < 120; i++) near.step(0, 0, 44);
  assert.ok(near.heat < 0.2 && near.burn === 0 && near.char < 0.04);
});

test("burning wood outlasts the jet, cools to char and cannot burn a second time", () => {
  const face = new ButtonWood(54, 3);
  for (let i = 0; i < 85; i++) face.step(1, -98, 139);
  assert.ok(face.burn > 0.85 && face.glow > 0.8 && face.char > 0.1);
  const before = face.char;
  for (let i = 0; i < 30; i++) face.step(0, 0, 139);
  assert.ok(face.burn > 0.8 && face.char > before);
  for (let i = 0; i < 950; i++) face.step(0, 0, 139);
  assert.equal(face.burn, 0);
  assert.equal(face.glow, 0);
  assert.equal(face.heat, 0);
  assert.equal(face.char, 1);
  for (let i = 0; i < 100; i++) face.step(1, 0, 139);
  assert.ok(face.glow > 0.8 && face.burn === 0);
});

test("the sound of motion follows the burn center in depth while a puff stays at its own end", () => {
  const m = new Match();
  m.setAngle(-0.76);
  const nodes = T.splint(room, m, 312, 298, 1);
  const head = { x: 0, y: 0, front: 0, power: 1 };
  const tail = { x: m.offsetX(320), y: m.offsetY(320), front: 40, power: 3 };
  m.fires = [head, tail];
  m.power = 4;
  const site = T.burnSite(nodes, 312, 298, m);
  near(site.x, 312 + tail.x * 0.75);
  near(site.z, nodes[0].z * 0.25 + nodes[10].z * 0.75);
  near(T.project(site.y, site.z), 298 + tail.y * 0.75);
  m.fires = [tail];
  m.power = 3;
  const puff = T.burnSite(nodes, 312, 298, m, head);
  near(puff.x, 312);
  near(puff.z, nodes[0].z);
  near(T.project(puff.y, puff.z), 298);
  assert.ok(puff.x < T.burnSite(nodes, 312, 298, m).x);
});

test("a projected overlap with a distant match cannot heat the wick or ignite airborne vapor", (t) => {
  t.mock.method(Math, "random", () => 0.5);
  const { Candle } = require("./physics");
  const m = new Match(),
    c = new Candle();
  m.strike(130, 710);
  for (let i = 0; i < 130; i++) m.tick(0, 0);
  const before = m.air.a[2].slice();
  for (const distance of [-86, 86]) {
    const depth = { sine: T.sine, distance: () => distance };
    assert.equal(c.exposure(m, 0, 10, 1, depth), 0);
    assert.equal(c.vaporContact(m, 0, 10, depth), false);
    assert.equal(c.warming, false);
    assert.deepEqual(m.air.a[2], before);
  }
  const depth = { sine: T.sine, distance: () => 0 };
  assert.ok(c.vaporContact(m, 0, 10, depth));
  assert.ok(c.exposure(m, 0, 10, 1, depth) > 0.8);
  assert.ok(m.air.a[2].some((v, i) => v < before[i]));
});

test("a held flame heats the cotton at its root, belly and visible tip, but not through a gap or beyond the plume", (t) => {
  t.mock.method(Math, "random", () => 0.5);
  const { Candle } = require("./physics");
  for (const [dx, dy, held, catchable] of [
    [0, 0, 1, true],
    [0, 45, 1, true],
    [0, 145, 1, true],
    [60, 70, 1, false],
    [0, 210, 1, false],
    [0, 85, 0, false],
  ]) {
    const m = new Match(),
      c = new Candle(),
      scene = T.create(wick, bowl);
    scene.cup.wax = c.wax;
    m.strike(140, 850);
    for (let n = 0; n < 130; n++) m.tick();
    for (let n = 0; n < 60 && !c.lit; n++) {
      const x = wick.x + c.wax.tip.x + dx - m.frontX;
      const y = wick.y + c.wax.tip.y + dy - m.frontY;
      const contact = T.wickContact(scene, c.wax, m, x, y, held);
      c.tick(m, dx, dy, null, 0, 0, undefined, 1, contact);
      m.tick();
    }
    assert.equal(c.lit, catchable, JSON.stringify({ dx, dy, held }));
  }
});

test("a recessed wick needs a continuous vapor path to reach a flame held above the rim", (t) => {
  t.mock.method(Math, "random", () => 0.5);
  const { Candle } = require("./physics");
  for (const size of [1, 0.82])
    for (const withdraw of [true, false]) {
      const m = new Match(),
        c = new Candle(),
        wax = c.wax;
      const scene = T.create({ ...wick, size }, bowl);
      scene.cup.wax = wax;
      wax.supply.evaporated = 11000;
      for (const p of wax.braid) p.char = 1;
      wax.shape(0);
      m.strike(130, 710);
      for (let i = 0; i < 140; i++) m.tick(0, 0);
      let bridge = false,
        flash = false;
      for (let n = 0; n < 150 && !c.lit; n++) {
        const dx = withdraw && n >= 36 ? 160 : 0,
          dy = (8 - wax.tip.y - wax.recession) * size;
        const x = wick.x + wax.tip.x * size + dx - m.frontX,
          y = wick.y + 8 * size - m.frontY;
        const depth = T.wickContact(scene, wax, m, x, y, 1);
        if (!n) assert.ok(Math.abs(depth.distance(m.fires[0])) < 6);
        c.tick(m, dx, dy, null, 0, 0, undefined, size, depth);
        if (c.path.length > 6) bridge = true;
        if (c.flash) flash = true;
        assert.ok(wax.braid.every((p) => !p.contact));
        m.tick(0, 0);
      }
      assert.ok(bridge);
      assert.equal(flash, !withdraw);
      assert.equal(c.lit, !withdraw);
      if (withdraw) assert.ok(c.heat < 0.01 && !c.path.length);
    }
});

test("the grip lowers the head to carry a tilted tail through a small candle flame", () => {
  const scene = T.create(
    { x: 217, y: 176, size: 0.82 },
    { ...bowl, x: 723, width: 110 },
  );
  const m = new Match();
  for (const angle of [-0.43, -0.445, -0.45]) {
    m.setAngle(angle);
    const wood = T.splint(
      scene,
      m,
      218 - m.offsetX(320),
      157 - m.offsetY(320),
      1,
    );
    const depth = T.contactDepth(wood, scene.cup);
    near(depth.gap(40), 0);
    assert.ok(depth.gap(0) > 100);
    assert.ok(wood[0].z >= m.headRadius && wood[0].z < 20);
  }
});

test("wood resting behind a flame neither ignites nor bends it until lifted", () => {
  for (const source of [room.cup, room.bell]) {
    const m = new Match();
    const fire = new FireBowl();
    fire.setLevel(2);
    const [, v, heat] = fire.air.a;
    for (let k = 70; k <= 146; k++) {
      heat.fill(0.9, 144 * k + 56, 144 * k + 73);
      v.fill(-2, 144 * k + 56, 144 * k + 73);
    }
    const rx = -m.offsetX(160),
      ry = -89 - m.offsetY(160);
    const X = source.x + rx,
      Y = T.project(source.y, source.height) + ry;
    const pose = (held) =>
      T.contactDepth(T.splint(room, m, X, Y, held), source);
    const low = pose(0),
      high = pose(1);
    assert.ok(low.gap(20) < -130);
    near(high.gap(20), 0);
    const before = heat.slice(),
      speed = v.slice();
    for (let n = 0; n < 96; n++)
      assert.equal(m.receive(fire, rx, ry, 1, 1, low), false);
    assert.deepEqual(heat, before);
    assert.deepEqual(v, speed);
    assert.ok(m.wood.every((w) => w.dose === 0));
    for (let n = 0; n < 64 && m.state !== "lit"; n++)
      m.receive(fire, rx, ry, 1, 1, high);
    assert.equal(m.state, "lit");
    assert.ok(Math.abs(m.front - 20) <= 2);
    assert.ok(heat.some((h, k) => h < before[k]));
    assert.ok(v.some((u, k) => u > speed[k]));
  }
});

test("a flame reaches farther in depth at its center and across continuous premix only", () => {
  const plume = new FireBowl().air,
    h = plume.a[2],
    mix = plume.a[8];
  const k = 64 + 120 * 144;
  h.fill(0.8, k - 9, k + 10);
  near(plume.contactWeight(k, 0), 1);
  const middle = plume.contactWeight(k, 5);
  assert.ok(middle > plume.contactWeight(k + 5, 5) && middle < 1);
  near(middle, plume.contactWeight(k, -5));
  near(plume.contactWeight(k, 10), 0);
  h.fill(0, k - 2, k + 3);
  near(plume.contactWeight(k - 4, 5), 0);
  mix.fill(0.5, k - 2, k + 3);
  assert.ok(plume.contactWeight(k - 4, 5) > 0);
  mix[k] = 0;
  near(plume.contactWeight(k - 4, 5), 0);
});

test("lifting the head, middle or tail through a flame keeps that wood at the source depth", () => {
  const m = new Match();
  const phone = T.create(
    { x: 217, y: 176, size: 0.82 },
    { ...bowl, x: 723, width: 110 },
  );
  for (const scene of [room, phone])
    for (const vessel of [scene.cup, scene.bell]) {
      for (const angle of [-0.25, 0, 0.24]) {
        m.setAngle(angle);
        for (const u of [0, 113, 160, 287, 320])
          for (const h of [70, 123]) {
            const sy = T.project(vessel.y, vessel.height) - h;
            const nodes = T.splint(
              scene,
              m,
              vessel.x - m.offsetX(u),
              sy - m.offsetY(u),
              1,
            );
            const z = T.fuelHeight(nodes, u / 8);
            near(z, vessel.height + h / T.cosine);
            near(T.depth(sy, z), vessel.y);
            near(
              T.emitter(scene, 0, vessel.x, sy, vessel.x, sy - 10, z).y,
              vessel.y,
            );
          }
      }
    }
});

test("carrying wood across the upper table changes depth continuously and lowers to rest", () => {
  const m = new Match();
  let previous;
  for (let x = 0; x < 860; x++) {
    const high = T.splint(room, m, x, 75, 1);
    if (previous) assert.ok(Math.abs(previous[0].z - high[0].z) < 1);
    previous = high;
    const low = T.splint(room, m, x, 75, 0);
    const half = T.splint(room, m, x, 75, 0.5);
    near(half[0].z, (low[0].z + high[0].z) / 2);
    near(low[0].z, m.headRadius);
    near(high[0].screenY, 75);
  }
});

test("the supported match projects back to its wood and clears the table, striker and cups", () => {
  const m = new Match();
  const low = T.splint(room, m, 295, 290, 0);
  const high = T.splint(room, m, 295, 290, 1);
  assert.ok(low[0].z > low.at(-1).z && low.at(-1).z < 9);
  assert.ok(high[0].z > low[0].z + 50);
  for (const angle of [-1, -0.18, 0.3, 1]) {
    m.setAngle(angle);
    for (let x = -100; x <= 800; x += 40)
      for (let y = 80; y <= 680; y += 25) {
        for (const held of [0, 1]) {
          const nodes = T.splint(room, m, x, y, held);
          for (const p of nodes) {
            near(T.project(p.y, p.z), p.screenY);
            assert.ok(p.z >= hit(p.x, p.screenY).z + p.radius - 0.1);
          }
        }
      }
  }
});

function placeMatch(
  y0,
  { travel = 75, ticks = 8, available = Infinity, model = new Match() } = {},
) {
  const p = new T.Placement();
  let y = y0;
  for (let i = 0; i < ticks; i++) {
    near(p.step(room, model, 295, y, true), 0);
    assert.equal(p.impact, null);
  }
  p.travel = travel;
  const path = [],
    hits = [];
  for (let i = 0; i < 32; i++) {
    y += p.step(room, model, 295, y, false, available);
    if (p.impact) hits.push({ tick: i, ...p.impact });
    path.push([y, p.height]);
    assert.ok(p.height >= 0 && p.height <= 1);
  }
  assert.equal(p.fall, null);
  near(p.height, 0);
  return { y, path, hits };
}

test("a carried match descends, lands once at the supporting surface and settles", () => {
  const wood = placeMatch(290),
    card = placeMatch(410),
    small = placeMatch(290, { ticks: 1 });
  assert.equal(wood.hits.length, 1);
  assert.equal(card.hits.length, 1);
  const a = wood.hits[0],
    b = card.hits[0];
  near(wood.y, 308);
  near(wood.path.at(-4)[0], wood.y);
  assert.ok(wood.path[3][0] - wood.path[2][0] > wood.path[0][0] - 290);
  assert.ok(a.tick > b.tick && b.tick > small.hits[0].tick);
  assert.ok(a.speed > b.speed && b.speed > small.hits[0].speed);
  assert.equal(a.point.id, 0);
  assert.equal(b.point.id, room.box.id);
  assert.ok(!a.card && b.card && a.delay > b.delay && a.delay < 0.02);
  assert.ok(wood.path[a.tick][1] < 0.04);
  assert.equal(placeMatch(590).hits.length, 0);
  // The projected underside remains on bare wood through y = 346.
  const clear = placeMatch(328);
  near(clear.y, 346);
  assert.equal(clear.hits.length, 1);
  assert.equal(clear.hits[0].point.id, 0);
});

test("release pace and a pause distinguish dropping from a supported landing", () => {
  for (const [dt, pause, hard] of [
    [16, 0, true],
    [16, 420, false],
    [340, 0, false],
  ]) {
    const m = new Match(),
      p = new T.Placement();
    p.pickUp(0);
    for (let i = 1; i <= 8; i++) {
      p.carry(14, i * dt);
      p.step(room, m, 295, 260, true);
    }
    p.release(8 * dt + pause);
    let y = 260,
      hits = 0;
    for (let i = 0; i < 32; i++) {
      y += p.step(room, m, 295, y, false);
      if (!p.impact) continue;
      hits++;
      assert.ok(hard ? p.impact.speed > 19 : p.impact.speed < 8);
      assert.equal(new BrittleEnd().hit(m, { paths: [] }, p.impact), null);
    }
    assert.equal(hits, 1);
    assert.equal(p.height, 0);
    assert.ok(hard ? y > 280 : y === 260);
  }
});

test("a tap, reduced motion, a raised edge and the screen boundary limit placement drift", () => {
  near(placeMatch(290, { travel: 0 }).y, 290);
  near(placeMatch(290, { available: 0 }).y, 290);
  near(placeMatch(290, { available: 4 }).y, 294);
  near(placeMatch(310).y, 328);
  // A drop here would put the underside of the head on the box.
  assert.equal(hit(295, 336 + 18 + 13 * T.cosine).id, room.box.id);
  near(placeMatch(336).y, 336);
  const m = new Match();
  for (const w of m.wood) {
    w.fuel = 0;
    w.carbon = 0.1;
  }
  // The coating is still present even if only a tenth of the wood remains.
  near(placeMatch(290, { model: m }).hits[0].mass, (4.1 + 3) / 44);
});

test("the spent head carries the same radius to the table and the shadow", (t) => {
  t.mock.method(Math, "random", () => 0.5);
  const m = new Match();
  m.strike(120, 710);
  for (let i = 0; i < 90; i++) m.tick();
  const nodes = T.splint(room, m, 295, 283, 0);
  assert.ok(nodes[0].radius < 11);
  near(nodes[0].z, m.headRadius);
  near(T.shadowRays(nodes, T.windowLight).head, m.headRadius);
  near(nodes.at(-1).z, 6.4);
  const wood = m.wood.reduce(
    (sum, w) => sum + Math.min(1, w.fuel + w.carbon),
    0,
  );
  const impact = placeMatch(290, { model: m }).hits[0];
  near(impact.mass, (wood + m.coatingLoad) / 44);
  assert.ok(impact.mass > wood / 44 && impact.mass < (wood + 3) / 44);
});

test("a free end settles onto the wood when only the opposite end rests on a ledge", () => {
  const m = new Match();
  const bowl = T.splint(room, m, 388, 246, 0);
  near(bowl[0].z, bowl[0].radius);
  assert.ok(bowl.at(-1).z >= room.bell.height + bowl.at(-1).radius - 0.01);
  for (const [x, y] of [
    [108, 206],
    [295, 375],
    [595, 465],
  ]) {
    const nodes = T.splint(room, m, x, y, 0);
    near(nodes.at(-1).z, nodes.at(-1).radius);
    const start = nodes[0].z;
    assert.ok(start > room.cup.height);
    // Also check the thinner sections between the shadow nodes.
    for (let i = 0; i <= 40; i++) {
      const { u, lift } = m.fiber(i);
      const q = hit(x + m.offsetX(u, lift), y + m.offsetY(u, lift));
      const z = T.fuelHeight(nodes, i);
      assert.ok(z >= q.z + (i ? 6.4 : 13) - 1e-6);
      near(z, start + ((nodes.at(-1).z - start) * i) / 40);
    }
  }
});

test("which way a splint tips depends on the wood left on each side of the support", () => {
  const m = new Match();
  const low = T.splint(room, m, 24, 446, 0);
  near(low[0].z, low[0].radius);
  assert.ok(low.at(-1).z > room.box.height + 50);
  m.headUsed = true;
  for (let i = 0; i < 22; i++) {
    m.wood[i].fuel = 0.03;
    m.wood[i].carbon = 0.04;
  }
  const high = T.splint(room, m, 24, 446, 0);
  near(high[0].z, room.box.height + 6.4);
  near(high.at(-1).z, room.box.height + 6.4);
});

test("the support stays fixed during the visible turn and reduced motion suppresses it", () => {
  for (const [X, Y, which] of [
    [388, 246, 0],
    [595, 465, 10],
  ])
    for (const reduced of [false, true]) {
      let x = X,
        y = Y;
      const m = new Match(),
        p = new T.Placement(),
        initial = m.angle;
      for (let i = 0; i < 8; i++) p.step(room, m, x, y, true);
      p.travel = 100;
      let pivot,
        hits = 0;
      for (let i = 0; i < 35; i++) {
        y += p.step(room, m, x, y, false, reduced ? 0 : Infinity);
        if (p.impact) hits++;
        if (p.turn) {
          const { u, lift, angle } = p.turn;
          const a = x + m.offsetX(u, lift),
            b = y + m.offsetY(u, lift);
          pivot ??= [a, b];
          near(pivot[0], a);
          near(pivot[1], b);
          m.setAngle(angle);
          x = a - m.offsetX(u, lift);
          y = b - m.offsetY(u, lift);
        }
      }
      assert.equal(p.tilted, !reduced);
      assert.equal(hits, 1);
      if (reduced) near(m.angle, initial);
      else assert.ok((m.angle - initial) * (which ? 1 : -1) > 0.07);
      const end = T.splint(room, m, x, y, p.height)[which];
      near(end.z, end.radius);
    }
});

test("a stationary match and one caught in midair make no impact", () => {
  const m = new Match(),
    p = new T.Placement();
  for (let i = 0; i < 60; i++) {
    near(p.step(room, m, 295, 290, (i >= 4 && i < 14) || i >= 18), 0);
    assert.equal(p.impact, null);
  }
  near(p.height, 1);
  assert.equal(p.fall, null);
});

test("daylight moves across the head and shaft when the match turns under the window", () => {
  const m = new Match();
  const lit = (angle) => {
    m.setAngle(angle);
    return T.splintLight(room, T.splint(room, m, 318, 315, 1), []);
  };
  const up = lit(-0.84),
    down = lit(0.84);
  assert.ok(up.faces[10].skyTop > down.faces[10].skyTop + 0.25);
  assert.ok(up.head[0].y < -0.8 && down.head[0].x < -0.8);
  for (const q of [up, down]) {
    assert.equal(q.faces.length, 41);
    for (const face of q.faces) assert.equal(face.tr + face.sg + face.tb, 0);
  }
});

test("a light moving from above to the front changes which wood face is lit", () => {
  const m = new Match();
  m.setAngle(0);
  const nodes = T.splint(room, m, 280, 300, 1),
    p = nodes[4];
  const source = (dz, dy, spectrum) => ({
    lamp: { id: 0, x: p.x, y: p.y + dy, z: p.z + dz, radius: 10 },
    spectrum,
  });
  const warm = source(90, 0, { red: 255, green: 110, blue: 32, diffuse: 0.8 });
  const cool = source(0, 90, { red: 21, green: 108, blue: 255, diffuse: 0.6 });
  const a = T.splintLight(room, nodes, [warm]),
    b = T.splintLight(room, nodes, [cool]);
  const c = T.splintLight(room, nodes, [warm, cool]);
  assert.ok(a.faces[16].tr > 3 * a.faces[16].sr);
  assert.ok(b.faces[16].sb > 5 * b.faces[16].tb);
  assert.ok(a.faces[16].tr > 3 * a.faces[40].tr);
  assert.equal(c.head.length, 3);
  for (let i = 0; i <= 40; i++) {
    for (const key of ["tr", "tg", "tb", "sr", "sg", "sb"])
      near(c.faces[i][key], a.faces[i][key] + b.faces[i][key]);
  }
  const d = T.splintLight(room, nodes, [
    { ...warm, spectrum: { ...warm.spectrum, diffuse: 0.4 } },
  ]);
  near(d.faces[16].tr, 0.5 * a.faces[16].tr);
  near(d.head[1].r, 0.5 * a.head[1].r);
});

test("the luminous source and the shadow share the tilted shaft's fuel height", () => {
  const m = new Match();
  m.setAngle(-0.74);
  const nodes = T.splint(room, m, 310, 298, 1);
  const z = T.fuelHeight(nodes, 13.5);
  near(z, nodes[3].z * 0.625 + nodes[4].z * 0.375);
  const p = nodes[4];
  const l = T.emitter(room, 0, p.x, p.screenY, p.x - 28, p.screenY - 34, p.z);
  near(l.y, p.y);
  near(T.project(l.y, l.z), p.screenY - 34);
});

test("the splint blocks a light behind it and leaves a light on the receiver's side alone", () => {
  const m = new Match();
  const nodes = T.splint(room, m, 295, 290, 0);
  const p = nodes[3];
  const source = { id: 2, x: p.x, y: p.y - 100, z: 91, radius: 15 };
  const t = p.z / (source.z - p.z);
  const q = hit(p.x, T.project(p.y + t * 100, 0));
  const ratio = (light) =>
    T.lightAt(room, q, { ...light, shadow: T.shadowRays(nodes, light) }) /
    T.lightAt(room, q, light);
  assert.ok(ratio(source) < 0.3);
  near(ratio({ ...source, y: p.y + 100 }), 1);
  near(ratio({ ...source, z: 2, radius: 1 }), 1);
  assert.ok(ratio({ ...source, radius: 80 }) > ratio(source));
});

test("occlusion follows bends and softens with distance from the surface", () => {
  const m = new Match();
  for (let i = 0; i < 30; i++) {
    m.wood[i].fuel = 0.01;
    m.wood[i].curl = 0.012;
  }
  m.bendWood();
  const nodes = T.splint(room, m, 315, 280, 1);
  const l = { x: 290, y: 305, z: 170, radius: 22 };
  const sh = T.shadowRays(nodes, l);
  assert.ok(sh.rays.length > 1);
  for (const p of nodes) {
    const x = p.x - l.x,
      y = p.y - l.y,
      z = p.z - l.z;
    const ray = (t) =>
      T.blocked(sh, x * t, y * t, z * t, (x * x + y * y + z * z) * t * t);
    near(ray(0.6), 0);
    assert.ok(ray(1.08) > 0.85);
    // At twice the distance the 13-unit head still covers the
    // 12.8-unit projected source. The narrower shaft lets light past.
    if (p === nodes[0]) near(ray(2), 1);
    else assert.ok(ray(1.08) > ray(2));
    assert.ok(ray(1.08) > ray(3));
    assert.ok(T.contactShade(sh, x, y, z) > 0.85);
    near(T.contactShade(sh, x, y, z - 55), 0);
  }
});
const { BrittleEnd } = require("./matches");
function brittleFixture() {
  const m = new Match();
  m.state = "out";
  m.headUsed = true;
  for (const w of m.wood)
    Object.assign(w, { fuel: 0.01, carbon: 0.08, oxidized: 0.06 });
  const end = new BrittleEnd(() => 0.8);
  const splits = {
    paths: [
      { index: 6, opened: 20 },
      { index: 11, opened: 20 },
      { index: 17, opened: 14 },
    ],
  };
  const drop = { speed: 31, point: { station: 40 }, card: false };
  return { m, end, splits, drop };
}
test("only a continuous run of spent wood can separate on impact", () => {
  for (const change of [
    (m) => (m.state = "lit"),
    (m) => (m.headUsed = false),
    (m) => (m.wood[2].burning = true),
    (m) => (m.wood[2].fuel = 0.5),
    (m) => (m.wood[2].carbon = m.wood[2].oxidized = 0),
  ]) {
    const { m, end, splits, drop } = brittleFixture();
    change(m);
    drop.speed = 65;
    assert.equal(end.hit(m, splits, drop), null);
    assert.equal(m.firstIntact, 0);
  }
});
test("an advancing fire leaves a brittle end that can break behind the live root", () => {
  const { m, end, splits, drop } = brittleFixture();
  m.igniteAt(20, true);
  const fracture = end.hit(m, splits, { ...drop, speed: 45 });
  assert.ok(fracture && m.firstIntact <= 18);
  assert.ok(m.wood[20].burning && m.fires[0].front === 20);
});

test("a small hot patch can rekindle intact wood, but cannot restore missing or exhausted fuel", () => {
  const { m } = brittleFixture();
  m.firstIntact = 6;
  const wood = m.wood[19];
  wood.fuel = 0.91;
  const touch = (i) =>
    m.receivePoint(m.offsetX(i * 8), m.offsetY(i * 8), 7, 11);
  for (let n = 0; n < 75; n++) {
    touch(2);
    touch(10);
    m.tick();
  }
  assert.equal(m.state, "out");
  assert.equal(m.wood[2].dose, 0);
  for (let n = 0; n < 60 && m.state === "out"; n++) {
    touch(19);
    m.tick();
  }
  assert.equal(m.state, "lit");
  assert.equal(m.firstIntact, 6);
  assert.ok(wood.burning);
});
test("repeated card landings fatigue char, while a lip loads the nearest open check", () => {
  const { m, end, splits, drop } = brittleFixture();
  assert.equal(end.hit(m, splits, { ...drop, speed: 4 }), null);
  assert.equal(end.fatigue, 0);
  drop.card = true;
  assert.equal(end.hit(m, splits, drop), null);
  for (let n = 0; n < 8 && !m.firstIntact; n++) end.hit(m, splits, drop);
  assert.ok(m.firstIntact > 0);
  for (const station of [6, 11]) {
    const { m, end, splits, drop } = brittleFixture();
    assert.equal(
      end.hit(m, splits, { ...drop, fulcrum: { station } }).cut,
      station,
    );
  }
});
test("a snapped end leaves the grip, support, flame and shadow geometry together", () => {
  const { m, end, splits, drop } = brittleFixture();
  const pile = new MatchTable(),
    r = pile.add(m);
  end.hit(m, splits, { ...drop, fulcrum: { station: 11 } });
  const x = r.x,
    y = r.y;
  const nodes = T.splint(room, m, x, y, 0);
  assert.equal(m.station(0), 11);
  assert.equal(pile.pick(x, y), undefined);
  assert.equal(pile.pick(nodes[0].x, nodes[0].screenY), r);
  near(nodes[0].x, x + m.ux * 88);
  near(T.fuelHeight(nodes, 11), nodes[0].z);
  near(T.fuelHeight(nodes, 40), nodes[10].z);
  near(T.shadowRays(nodes, T.windowLight).head, 6.4);
  assert.ok(
    T.splintLight(room, nodes, []).faces.every((f) =>
      Number.isFinite(f.skyTop),
    ),
  );
  assert.equal(m.coatingLoad, 0);
  assert.ok(m.wood.slice(0, 11).every((w) => w.carbon === 0 && w.fuel === 0));
  assert.equal(m.wood[11].carbon, 0.08);
  m.tick();
  assert.equal(m.receivingEnd, -1);
});
test("a lower settled match can support a crossing and removing it clears the contact", () => {
  const a = new Match(),
    b = new Match();
  b.setAngle(0.14);
  const lower = T.splint(room, a, 295, 290, 0);
  const bare = T.splint(room, b, 295, 235, 0);
  const top = T.splint({ ...room, resting: [lower] }, b, 295, 235, 0);
  assert.ok(top[5].z > bare[5].z + 6);
  near(T.splint(room, b, 295, 235, 0)[5].z, bare[5].z);
});
test("a fragment falls off a carton lip and comes to rest on the table", () => {
  const { CharFragments } = require("./wood");
  const fragments = new CharFragments();
  const p = {
    x: room.box.x + room.box.rx - 1,
    ground: room.box.y,
    z: room.box.height + 1,
    size: 2,
    vx: 3,
    vy: 0,
    vz: 0,
    spin: 0.2,
    angle: 0,
    age: 0,
    moving: true,
  };
  fragments.pieces.push(p);
  for (let i = 0; i < 70; i++) fragments.tick(room, T);
  assert.equal(p.moving, false);
  near(p.z, 1);
  assert.ok(p.x > room.box.x + room.box.rx);
});
test("real landings on the carton and candle load different fractures", () => {
  for (const [x, y, id] of [
    [595, 465, 1],
    [190, 220, 2],
  ]) {
    const { m, end, splits } = brittleFixture(),
      p = new T.Placement();
    for (let i = 0; i < 8; i++) p.step(room, m, x, y, true);
    p.travel = 130;
    let hit;
    for (let i = 0; i < 25; i++) {
      p.step(room, m, x, y, false);
      if (p.impact) hit = p.impact;
    }
    assert.equal(hit.fulcrum.id, id);
    assert.equal(end.hit(m, splits, hit).cut, id === 1 ? 11 : 6);
  }
});
test("a chip sliding into the carton wall stays on the table", () => {
  const { CharFragments } = require("./wood"),
    fragments = new CharFragments();
  const p = {
    x: room.box.x + room.box.rx + 1,
    ground: room.box.y,
    z: 1,
    size: 2,
    vx: -3,
    vy: 0,
    vz: 0,
    spin: 0.2,
    angle: 0,
    age: 0,
    moving: true,
  };
  fragments.pieces.push(p);
  for (let i = 0; i < 70; i++) fragments.tick(room, T);
  near(p.z, 1);
  assert.ok(p.x > room.box.x + room.box.rx);
});

const { CharCell, RoomSmoke } = require("./physics");
const { CharFragments } = require("./wood");
function hotFragment() {
  const q = new CharCell(
    { heat: 0.88, carbon: 0.109, residue: 0.012, oxidized: 0.03, ember: 0.74 },
    0.52,
    0,
    0,
    3,
  );
  return Object.assign(q, { x: 410, y: 258, ground: T.depth(258, 3), z: 3 });
}
test("a warm fracture transfers its carbon and vapors once and leaves no ghost source", () => {
  const { m, end, splits, drop } = brittleFixture();
  const w = m.wood[5];
  Object.assign(w, {
    heat: 0.85,
    ember: 0.5,
    residue: 0.03,
    fume: 0.001,
    smoldering: true,
  });
  const event = end.hit(m, splits, { ...drop, fulcrum: { station: 6 } });
  const a = event.cells.at(-1),
    b = a.split(0.025);
  near(a.heat, 0.85);
  near(a.ember, 0.5);
  near(a.mass + b.mass, 1);
  near(a.carbon + b.carbon, 0.08);
  near(a.residue + b.residue, 0.03);
  near(w.heat + w.fume + w.residue + w.carbon + w.ember, 0);
  assert.equal(w.smoldering, false);
  assert.ok(event.cells.slice(0, -1).every((p) => !p.heat));
});
test("the last glowing edge sheds only once and keeps its heat local", () => {
  const { m, end, drop } = brittleFixture();
  assert.equal(end.flake(m, drop), null);
  const w = m.wood[40];
  Object.assign(w, { heat: 0.92, ember: 0.81, carbon: 0.11, residue: 0.016 });
  const event = end.flake(m, drop);
  assert.equal(event.cells.length, 3);
  assert.ok(event.cells[2].heat > 0.91 && event.cells[0].heat === 0);
  near(w.carbon + event.cells[2].carbon, 0.11);
  near(w.residue + event.cells[2].residue, 0.016);
  assert.equal(end.flake(m, drop), null);
});
test("a landed fragment continues to emit smoke, exhausts finite stores and lets the room sleep", () => {
  const q = hotFragment(),
    smoke = new RoomSmoke(),
    chips = new CharFragments();
  const initial = q.carbon + q.oxidized,
    residue = q.residue;
  const p = {
    x: q.x,
    ground: q.ground,
    z: q.z,
    angle: 0,
    gap: 0,
    moving: false,
    cells: [q],
    active: true,
  };
  chips.pieces.push(p);
  const air = { sample: () => 0 };
  for (let n = 0; n < 20; n++) chips.smolder(T, air, smoke, 1);
  assert.ok(q.ember > 0 && q.residue < residue && q.oxidized > 0.02);
  assert.ok(smoke.puffs.length > 0 && chips.hot.includes(q));
  for (let n = 0; n < 900; n++) chips.smolder(T, air, smoke, 1);
  near(q.heat + q.ember, 0);
  near(q.carbon + q.oxidized, initial);
  near(
    smoke.puffs.reduce((sum, p) => sum + p.mass, 0) + q.smoke,
    (residue - q.residue) * 515,
  );
  assert.equal(chips.hot.length, 0);
  assert.equal(p.active, false);
});
test("tiny flakes and sustained drafts cool a chip faster", () => {
  const a = hotFragment(),
    b = hotFragment(),
    c = hotFragment().split(0.025);
  for (let n = 0; n < 65; n++) {
    a.step(0, true);
    b.step(16, true);
    c.step(0, true);
  }
  assert.ok(b.heat < a.heat && c.heat < a.heat);
});
test("only sustained close contact with hot carbon lights the red coating", () => {
  const m = new Match(),
    q = hotFragment(),
    over = T.splint(room, m, 410, 252, 1);
  for (let n = 0; n < 40; n++) assert.equal(q.touch(m, over), false);
  near(m.warming, 0);
  const nodes = T.splint({ ...room, hot: [q] }, m, 410, 252, 1);
  for (let n = 0; n < 4; n++) {
    q.step(0, true);
    q.touch(m, nodes);
    m.tick();
  }
  assert.ok(m.warming > 0 && m.state === "fresh");
  for (let i = 0; i < 300; i++) m.tick();
  near(m.warming, 0);
  for (let n = 0; n < 50 && m.state === "fresh"; n++) {
    q.step(0, true);
    q.touch(m, nodes);
    m.tick();
  }
  assert.equal(m.state, "lit");
  assert.ok(m.headUsed && m.transferred);
  assert.ok(q.heat < 0.88);
});
test("spent coals cannot warm a head even at the same location", () => {
  const m = new Match(),
    q = hotFragment(),
    nodes = T.splint(room, m, 410, 252, 0);
  for (let i = 0; i < 300; i++) q.step(0, true);
  for (let i = 0; i < 90; i++) {
    q.touch(m, nodes);
    m.tick();
  }
  near(m.warming, 0);
  assert.equal(m.state, "fresh");
});

const { ScorchMap } = require("./scorch");
function scorchTrial(heat, ticks, z = 0, x = 440, y = z ? 430 : 280) {
  const scars = new ScorchMap(T),
    q = hotFragment();
  Object.assign(q, { heat, x, ground: T.depth(y, z) });
  for (let i = 0; i < ticks; i++) {
    scars.contact(room, q, z, q.step(0, 1));
    scars.tick();
  }
  return scars;
}
function damage(scars) {
  let total = 0;
  for (const tile of scars.tiles.values())
    for (const dose of tile.damage) total += dose;
  return total;
}
test("scorch depends on contact time, heat and the receiving material", () => {
  const long = damage(scorchTrial(0.87, 80));
  const brief = damage(scorchTrial(0.87, 15));
  assert.ok(long > brief && brief > 0);
  assert.ok(damage(scorchTrial(0.87, 80, room.box.height)) > long);
  assert.ok(damage(scorchTrial(0.62, 80)) < long);
  assert.equal(damage(scorchTrial(0.19, 120)), 0);
  assert.equal(damage(scorchTrial(0.95, 1)), 0);
});
test("surface conduction is drawn from the ember, only during contact", () => {
  const a = hotFragment(),
    b = hotFragment(),
    c = hotFragment();
  for (const q of [a, b, c]) q.carbon = q.residue = 0;
  const full = a.step(0, 1),
    half = b.step(0, 0.5),
    air = c.step(0, 0);
  near(air, 0);
  near(half * 2, full);
  near(full, (c.heat - a.heat) * a.mass);
});
test("no scorch on wax, brass or an unsupported overhang", () => {
  for (const body of [room.cup, room.bell]) {
    assert.equal(
      damage(
        scorchTrial(
          0.94,
          100,
          body.height,
          body.x,
          T.project(body.y, body.height),
        ),
      ),
      0,
    );
  }
  assert.equal(
    damage(
      scorchTrial(
        0.94,
        120,
        room.box.height,
        room.box.x - room.box.rx - 8,
        462,
      ),
    ),
    0,
  );
  assert.equal(damage(scorchTrial(0.94, 120, 0, room.box.x, 495)), 0);
});
test("a swept chip exposes permanent damage and can cool in a second spot", () => {
  const chips = new CharFragments(),
    scars = new ScorchMap(T),
    q = hotFragment();
  const p = {
    x: q.x,
    ground: q.ground,
    z: 22,
    angle: 0,
    spin: 0,
    vx: 0,
    vy: 0,
    vz: 1,
    contact: 0,
    gap: 19,
    radius: 3,
    moving: true,
    cells: [q],
    active: true,
    age: 0,
  };
  chips.pieces.push(p);
  const air = { sample: () => 0 },
    smoke = new RoomSmoke();
  const step = () => {
    chips.tick(room, T);
    chips.smolder(T, air, smoke, 1, scars, room);
    scars.tick();
  };
  step();
  assert.equal(scars.tiles.size, 0);
  assert.ok(Number.isFinite(q.heat));
  for (let i = 0; i < 80; i++) step();
  const initial = damage(scars);
  assert.ok(initial > 0);
  const x = p.x,
    y = T.project(p.ground, p.z);
  chips.sweep(x - 30, y, x + 30, y, 40, T);
  for (let i = 0; i < 120; i++) step();
  assert.ok(p.x > x + 25);
  const cooled = damage(scars);
  assert.ok(cooled >= initial);
  chips.pieces.length = 0;
  for (let i = 0; i < 150; i++) step();
  const stain = damage(scars);
  assert.equal(scars.warm.size, 0);
  step();
  near(damage(scars), stain);
});
