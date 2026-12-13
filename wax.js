"use strict";

// A small pre-waxed braid can start before the cup melts. Four porous
// sections carry liquid toward the evaporating end. Masses are in mg.
// The pore capacity and transport coefficients are effective estimates.
class WickSupply {
  constructor() {
    this.capacity = 0.8;
    this.sections = new Float64Array(4).fill(this.capacity);
    this.initial = 12000;
    this.reserve = this.initial - this.sections.length * this.capacity;
    this.evaporated = 0;
    this.warmth = 0;
    this.vapor = 0;
  }
  get spent() {
    // A trace of wax remains bound in the cotton even when evaporation
    // is too weak to maintain the flame.
    return this.reserve <= 0 && this.wetMass < 0.4;
  }
  get wetMass() {
    return this.sections.reduce((total, mass) => total + mass, 0);
  }
  step(lit, heat, melt, irradiance) {
    const wet = this.sections,
      cap = this.capacity;
    // Heat retained in the exposed cotton outlasts the flame. A warm
    // relight has a different vapor supply from the very first ignition.
    const target = lit ? Math.min(1.08, 0.76 + 0.24 * irradiance) : 0;
    this.warmth += (target - this.warmth) * (lit ? 0.026 : 0.011);
    if (this.warmth < 0.0001) this.warmth = 0;
    // Uptake needs liquid at the foot of the braid. Only a fraction of
    // the saturation difference can move one section in a single tick.
    let incoming = Math.min(this.reserve, 0.39 * melt * (cap - wet[0]));
    this.reserve -= incoming;
    const mobility = 0.36 * Math.min(1, 0.04 + this.warmth * 2.4 + melt);
    for (let i = 0; i < wet.length; i++) {
      const out = i + 1 < wet.length ? mobility * (wet[i] - wet[i + 1]) : 0;
      wet[i] += incoming - out;
      incoming = out;
    }
    // Nominal full burn of 3 g/hour, on the 60 Hz simulation clock.
    const rate = 3000 / (3600 * 60);
    const demand = lit
      ? 0.31 + 0.69 * this.warmth
      : 0.18 * heat ** 1.5 * (0.16 + 0.84 * this.warmth);
    const tip = wet.length - 1;
    const evaporating = demand * Math.min(1, wet[tip] / (0.55 * cap)) * rate;
    const used = Math.min(wet[tip], evaporating);
    wet[tip] -= used;
    this.evaporated += used;
    this.vapor = used / rate;
    return this.vapor;
  }
}

// Local plan view, before foreshortening by the tabletop camera. The heat
// and time scales are tuned for a short session. One thermal step per 3 ticks.
class CandleWax {
  constructor() {
    this.supply = new WickSupply();
    this.side = 81;
    this.pitch = 2.5;
    this.revision = 0;
    this.ticks = 0;
    this.depth = 0;
    // In the plane of the wax, relative to the center of the cup.
    this.rootX = -4.5;
    this.rootY = 5;
    this.pickup = [];
    this.pickupArea = 0;
    this.bulkHeat = 0;
    this.pool = 0;
    this.warm = false;
    const field = () => new Float32Array(this.side ** 2);
    this.energy = field();
    this.incoming = field();
    this.temperature = field();
    this.liquid = field();
    this.height = field();
    this.speed = field();
    this.head = field();
    this.wet = new Uint16Array(this.liquid.length);
    this.footprint = field();
    this.moving = false;
    this.history = field();
    this.loss = field();
    this.absorption = field();
    const phase = Math.random() * 6.28;
    for (let i = 0; i < this.energy.length; i++) {
      const x = ((i % this.side) - 40) * this.pitch,
        y = (Math.floor(i / this.side) - 40) * this.pitch;
      const r2 = Math.min(1, (x * x + y * y) / (94 * 94));
      const distance2 = (x - this.rootX) ** 2 + (y - this.rootY) ** 2;
      this.footprint[i] = 1 / (1 + distance2 / 256) ** 2;
      // Integrate pickup over the width of the cotton. Weight cells by
      // how much of their surface lies under the braid's circular foot.
      if (distance2 < 25) {
        let area = 0;
        for (let a = 0; a < 8; a++)
          for (let b = 0; b < 8; b++) {
            const u = x - this.rootX + ((a - 3.5) * this.pitch) / 8;
            const v = y - this.rootY + ((b - 3.5) * this.pitch) / 8;
            if (u * u + v * v <= 3.25 ** 2) area++;
          }
        if (area) this.pickup.push({ i, area });
        this.pickupArea += area;
      }
      // Faster heat loss to the brass. Small, spatially correlated
      // variations keep the solidification front from being perfectly round.
      this.loss[i] = 0.004 + 0.036 * r2 ** 5;
      this.absorption[i] =
        1 +
        0.065 * Math.sin(x * 0.23 + phase) * Math.sin(y * 0.16) +
        0.055 * Math.cos(x * 0.11 - y * 0.14 + phase) +
        0.05 * (Math.random() - 0.5);
    }
    // Cotton runs from the wax surface to the free end. A different
    // thermal history at each point changes the length and bend of the braid.
    this.braid = Array.from({ length: 21 }, (_, i) => ({
      t: i / 20,
      contact: 0,
      dose: 0,
      heat: 0,
      char: 0,
    }));
    this.tip = this.braid.at(-1);
    this.shape(0);
  }

  get recession() {
    return (34 * this.supply.evaporated) / this.supply.initial;
  }
  get rootMelt() {
    let wet = 0;
    for (const { i, area } of this.pickup) wet += this.liquid[i] * area;
    return wet / this.pickupArea;
  }

  shape(heat) {
    let x = this.rootX - 6,
      y = 18.5 + 0.52 * this.rootY + this.depth;
    this.newChar = false;
    for (const p of this.braid) {
      const t = p.t;
      const hot = Math.max(p.dose, heat * Math.min(1, 1.35 * t));
      p.heat +=
        (hot - p.heat) * (hot > p.heat ? 0.19 : 0.034 + 0.035 * (1 - t));
      const previous = p.char;
      p.char = Math.min(
        1,
        p.char + Math.max(0, p.heat - 0.32) * (0.0018 + 0.019 * t ** 3),
      );
      if (previous < 1 && p.char === 1) this.newChar = true;
      p.radius = 3.25 - t * 0.37 - 0.28 * p.char;
      p.angle = 0.04 + 0.46 * t * t + p.char * (0.12 + 1.58 * t ** 3);
      p.length = t ? 1.28 - 0.12 * p.char : 0;
      x += Math.sin(p.angle) * p.length;
      y -= Math.cos(p.angle) * p.length;
      p.x = x;
      p.y = y;
    }
    this.vaporSource();
  }
  // Spread one supply of vapor across the heated, wetted surface.
  // Each ring represents its length of cotton and the end has a cap.
  // The hot porous char can still carry wax but less than fresh braid.
  vaporSource() {
    let total = 0,
      x = 0,
      y = 0;
    for (let i = 0; i < this.braid.length; i++) {
      const p = this.braid[i];
      const next = this.braid[i + 1];
      const area = 0.5 * p.radius * (p.length + (next?.length ?? p.radius));
      const weight = area * p.heat ** 4 * (1 - 0.65 * p.char);
      p.flux = weight;
      x += weight * (p.x - this.tip.x);
      y += weight * (p.y - this.tip.y);
      total += weight;
    }
    this.vaporX = total ? x / total : 0;
    this.vaporY = total ? y / total : 0;
    for (const p of this.braid)
      p.flux = total ? p.flux / total : Number(p === this.tip);
  }

  // Small departures from the resting meniscus, in scene units. The
  // potential combines hydrostatic head, surface curvature and pressure
  // from the passing air. Advance twice per tick on the thermal mesh.
  disturb(wind, down) {
    if (!this.pool && !this.moving) return;
    const { side: n, liquid, height, speed, head, footprint, pitch } = this;
    const drag = (wind * Math.abs(wind)) / (36 + wind * wind);
    const push = (down * Math.abs(down)) / (49 + down * down);
    if (!this.moving && Math.abs(drag) + Math.abs(push) < 0.0001) return;
    // Only molten cells exchange impulses. Build their index in the
    // first sweep, preserving row order and the pinned boundary.
    let count = 0, moving = false;
    const passes = this.coarse ? 1 : 2;
    for (let pass = 0; pass < passes; pass++) {
      for (let i = n + 1; i < liquid.length - n - 1; i++) {
        if (liquid[i] <= 0.5) {
          speed[i] = height[i] = head[i] = 0;
          continue;
        }
        if (!pass) this.wet[count++] = i;
        const h = height[i];
        const curvature =
          4 * h - height[i - 1] - height[i + 1] - height[i - n] - height[i + n];
        // Tangential drag piles liquid up on the downwind side. An
        // impinging gust presses down on the surface under the wick.
        const x = (((i % n) - 40) * pitch - this.rootX) / 16;
        head[i] =
          0.183 * h +
          0.021 * curvature +
          footprint[i] * (0.092 * push - 0.24 * drag * x);
      }
      // Each pair exchanges equal and opposite impulses. No flux
      // crosses the setting front. Pinned areas lose their motion.
      for (let k = 0; k < count; k++) {
        const i = this.wet[k];
        const a =
          Math.max(0, 2 * Math.min(liquid[i], liquid[i + 1]) - 1) *
          (head[i + 1] - head[i]);
        const b =
          Math.max(0, 2 * Math.min(liquid[i], liquid[i + n]) - 1) *
          (head[i + n] - head[i]);
        speed[i] += a + b;
        speed[i + 1] -= a;
        speed[i + n] -= b;
      }
      let peak = 0;
      for (let k = 0; k < count; k++) {
        const i = this.wet[k];
        const v = (speed[i] *= 0.934);
        height[i] += v;
        peak = Math.max(peak, Math.abs(v), Math.abs(height[i]));
      }
      moving = peak > 0.00001;
    }
    this.moving = moving;
    if (!moving) {
      height.fill(0);
      speed.fill(0);
    }
  }

  // Integrate incident power on every tick, including brief sweeps
  // between thermal updates. A finite source softens the inverse square
  // law near the flame. Oblique incidence reduces the projected area.
  irradiate(x, y, height, lip, power) {
    if (height <= 0 || power <= 0) return;
    const range = Math.hypot(x, y);
    const near = Math.min(1, (184 - range) / 48);
    if (near <= 0) return;
    // The segment from a receiver to the flame must pass inside the
    // rolled rim. Below the rim, only sources inside the cup can enter.
    const through = Math.min(1, lip / height);
    const weight = (4 / 3) * power * height * near * near * (3 - 2 * near);
    const { side: n, pitch, incoming } = this;
    for (let row = 1; row < n - 1; row++) {
      const Y = (row - 40) * pitch,
        dy = y - Y;
      const edgeY = Y + through * dy;
      const wide = 95 ** 2 - Y * Y,
        clear = 97 ** 2 - edgeY * edgeY;
      if (wide < 0 || clear < 0) continue;
      const z2 = height * height + 15 ** 2 + dy * dy;
      for (let col = 1; col < n - 1; col++) {
        const X = (col - 40) * pitch,
          dx = x - X;
        if (X * X > wide || (X + through * dx) ** 2 > clear) continue;
        const r2 = z2 + dx * dx;
        incoming[row * n + col] += weight / (r2 * Math.sqrt(r2));
        this.warm = true;
      }
    }
  }

  step(lit, heat, offset = 0, irradiance = 1, wind = 0, down = 0) {
    this.shape(lit ? Math.min(1, 0.67 + 0.33 * irradiance) : heat * 0.22);
    if (++this.ticks % 3 === 0 && (this.warm || lit || heat))
      this.melt(lit, heat, offset, irradiance);
    this.disturb(wind, down);
  }

  melt(lit, heat, offset, irradiance) {
    const { side: n, pitch, energy, temperature, liquid, history } = this;
    const sourceX = (this.tip.x + 6) * 0.65 + 0.35 * this.rootX + offset * 0.64;
    const flux = lit ? 0.052 * (0.38 + 0.62 * irradiance) : 0.008 * heat * heat;
    // A deep, long-lived pool sits above warmer wax and sets more slowly.
    this.bulkHeat += (this.pool - this.bulkHeat) * 0.004;
    let mass = 0,
      peak = 0;
    // E includes sensible and latent heat. Within the melting interval,
    // added energy mostly changes phase, so neighboring temperatures can
    // equalize without diffusing the pool boundary itself.
    for (let row = 1; row < n - 1; row++) {
      const y = (row - 40) * pitch - this.rootY;
      for (let col = 1, i = row * n + 1; col < n - 1; col++, i++) {
        const x = (col - 40) * pitch - sourceX;
        const input =
          (flux / (1 + (x * x + y * y) / 295) + this.incoming[i]) *
          this.absorption[i];
        this.incoming[i] = 0;
        const temp = temperature[i];
        const conduction =
          (0.096 + 0.09 * liquid[i]) *
          (temperature[i - 1] +
            temperature[i + 1] +
            temperature[i - n] +
            temperature[i + n] -
            4 * temp);
        const loss =
          temp * (this.loss[i] + (lit ? 0 : 0.015 * (1 - 0.8 * this.bulkHeat)));
        const stored = lit
          ? 0
          : (0.0019 * this.bulkHeat) / (1 + (x * x + y * y) / 800);
        const e = (energy[i] = Math.max(
          0,
          Math.min(
            1.74,
            energy[i] + conduction + input + stored - loss - (lit ? 0 : 0.0025),
          ),
        ));
        peak = Math.max(peak, e);
      }
    }
    for (let i = n + 1; i < energy.length - n - 1; i++) {
      const f = (liquid[i] = Math.min(
        1,
        Math.max(0, (energy[i] - 0.48) / 0.44),
      ));
      temperature[i] = energy[i] - 0.38 * f;
      mass += f;
      history[i] = Math.max(history[i], f);
    }
    this.warm = peak > 0;
    if (!this.warm) this.bulkHeat = 0;
    this.pool = Math.min(1, (Math.sqrt(mass / Math.PI) * pitch) / 82);
    // A shallow, permanent depression. Limit recession for ambient play.
    if (lit) this.depth += (3.4 - this.depth) * 0.003 * this.pool;
    this.revision++;
  }
}

if (typeof module !== "undefined") module.exports = CandleWax;
