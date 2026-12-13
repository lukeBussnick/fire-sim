"use strict";
// Grid coordinates in cells. One tick is 1/60 second. Positive y points down.
const W = 144,
  H = 180,
  N = W * H,
  CELL = 2,
  CX = 64,
  CY = 147;
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const field = () => new Float32Array(N);
function bilinear(q, j, a, b) {
  return (
    (1 - b) * (q[j] * (1 - a) + q[j + 1] * a) +
    b * (q[j + W] * (1 - a) + q[j + W + 1] * a)
  );
}
const pressureSweeps =
  typeof module === "undefined"
    ? RoomAir.solvePressure
    : require("./air").solvePressure;
function solvePressure(p, div) {
  pressureSweeps(p, div, W, H, 7);
}

// The eight main fields and optional fuel and light tracers
// share a trajectory. Walk two channels together while this row's
// departure points and the neighboring source rows are in cache.
function transportRow(current, next, y, cell, fx, fy, lo, hi) {
  for (let m = 0; m < current.length; m += 2) {
    const a = current[m],
      b = current[m + 1],
      outA = next[m],
      outB = next[m + 1];
    for (let x = lo, i = y * W + lo; x < hi; x++, i++) {
      const j = cell[x],
        f = fx[x],
        g = fy[x];
      outA[i] = bilinear(a, j, f, g);
      outB[i] = bilinear(b, j, f, g);
    }
  }
}

// Time integral of a parabolic source passing over one gas cell.
// t runs from the current center (0) back to its old position (1).
// Clip the interval to the disc, then integrate the quadratic kernel
// times a linear release rate with two Gauss points.
function sweptWeight(x, y, dx, dy, length2, r2, bias) {
  const cross = x * dy - y * dx;
  const gap = r2 - (cross * cross) / length2;
  if (gap <= 0) return 0;
  const center = -(x * dx + y * dy) / length2;
  const reach = Math.sqrt(gap / length2);
  const lo = Math.max(0, center - reach);
  const hi = Math.min(1, center + reach);
  if (hi <= lo) return 0;
  const mid = 0.5 * (lo + hi),
    half = 0.5 * (hi - lo);
  const a = mid - half / Math.sqrt(3),
    b = mid + half / Math.sqrt(3);
  const p = gap - length2 * (a - center) ** 2;
  const q = gap - length2 * (b - center) ** 2;
  return (
    (half * (p * (1 + bias * (1 - 2 * a)) + q * (1 + bias * (1 - 2 * b)))) / r2
  );
}

// Reduced plume for touch devices that cannot sustain the pressure solve.
// Advect fuel supply and the centerline of each rising slice. Reconstruct
// transverse profiles in the original grid so ignition, draft, smoke,
// radiant heating and the image all sample the same moving gas.
class FlameColumn {
  constructor(air) {
    this.feed = new Float32Array(H);
    this.offset = new Float32Array(H);
    this.radius = new Float32Array(H);
    this.phase = 0;
    this.eddy = 0;
    // Preserve the hot length and lean when switching mid-burn.
    for (let y = 1; y <= CY; y++) {
      this.feed[y] = air.strength[y];
      this.offset[y] = air.axis[y] / CELL;
    }
  }
  step(air, dx, dy, supply, wick, drive) {
    const jet = air.jet, high = Math.max(0, drive - 1);
    const speed = jet ? 4.4 + 1.9 * drive + 0.4 * high : wick ? 1.65 : 2.35;
    const [u, v, heat, , debt, , soot, burn, , blue] = air.a;
    for (const a of air.a) a.fill(0);
    air.expansion.fill(0);
    air.strength.fill(0);
    air.peakHeat = 0;
    this.eddy = this.eddy * 0.88 + 0.12 * (Math.random() - 0.5);
    this.phase += (jet ? 0.46 : 0.18) + this.eddy * 0.35;
    let release = 0;
    this.left = W;
    this.right = 0;
    // Top first: every departure point lies below the destination.
    for (let y = 1; y <= CY + 2; y++) {
      const h = Math.max(0, CY - y), slip = clamp(h / 16);
      const rise = clamp(speed + slip * dy - air.rise[y], 0.6, 12);
      const from = y + rise, i = Math.floor(from), f = from - i;
      const root = from >= CY;
      const amount = root ? supply : this.feed[i] + f * (this.feed[i + 1] - this.feed[i]);
      this.feed[y] = amount;
      if (amount < 0.006) {
        this.offset[y] = air.axis[y] = this.radius[y] = 0;
        continue;
      }
      const wave = Math.sin(this.phase - h * (jet ? 0.13 : 0.11));
      const fine = Math.sin(h * 0.29 - this.phase * 1.63);
      const old = root ? 0 : this.offset[i] + f * (this.offset[i + 1] - this.offset[i]);
      const wind = air.inflow[y] + slip * (this.eddy + wave * (jet ? 0.24 : 0.12) - dx);
      const bend = this.offset[y] = clamp(old * 0.958 + wind, -54, 68);
      air.axis[y] = bend * CELL;
      const size = Math.sqrt(amount);
      const length = jet ? 79 + 24 * drive + 10 * high : (wick ? 58 : 82) * size;
      const z = h / length;
      const taper = clamp(1 - z);
      const spread = jet
        ? 3.3 + drive + Math.min(1, h / 22) * (3.6 + 2.5 * drive + 16 * high)
        : (wick ? 6 : 11) * size * (0.69 + 0.4 * clamp(h / 8));
      const radius = this.radius[y] = spread * Math.sqrt(taper) *
        (1 + (wave * 0.19 + fine * 0.1) * (0.26 + z + high * 0.12));
      const peak = (jet ? 0.93 : 1.08) * clamp(size * 1.5) *
        clamp(1.65 - 1.48 * z + 0.06 * fine) * clamp(taper * 9) *
        clamp((CY + 3 - y) / 3);
      if (peak < 0.01) continue;
      const center = CX + bend;
      const left = Math.max(1, Math.floor(center - radius));
      const right = Math.min(W - 1, Math.ceil(center + radius));
      this.left = Math.min(this.left, left);
      this.right = Math.max(this.right, right + 1);
      air.strength[y] = clamp(radius * (peak - 0.18) * 0.39);
      air.peakHeat = Math.max(air.peakHeat, peak);
      const width = Math.max(1, radius);
      for (let x = left, k = y * W + left; x <= right; x++, k++) {
        const d = (x - center) / width;
        const t = peak * Math.max(0, 1 - d * d);
        heat[k] = t;
        v[k] = -speed * t;
        u[k] = wind * t;
        if (jet) blue[k] = 0.04 * t;
        else {
          debt[k] = 0.46 * t;
          soot[k] = t * (wick ? 0.056 : 0.095);
        }
        const q = burn[k] = 0.064 * t * t;
        air.expansion[k] = q * 0.36;
        release += q;
      }
    }
    release *= jet ? 0.43 : 0.66;
    air.crosswind = air.inflow[CY - 20];
    air.inflow.fill(0);
    air.rise.fill(0);
    air.pulsation += 0.38 * (Math.abs(release - air.release) - air.pulsation);
    air.release = release;
  }
}


class Plume {
  reduce() {
    if (!this.column) this.column = new FlameColumn(this);
  }
  // Sample heat, suspended carbon and oxygen depletion at one surface
  // point in scene units. Keep the caller's scratch buffer between cells.
  surfaceGas(dx, dy, out) {
    const x = CX + dx / CELL,
      y = CY + dy / CELL;
    if (x < 1 || y < 1 || x >= W - 1 || y >= H - 1) return false;
    const k = Math.floor(y) * W + Math.floor(x);
    const h = bilinear(this.a[2], k, x % 1, y % 1);
    if (h < 0.16) return false;
    out.heat = h;
    out.soot = bilinear(this.a[6], k, x % 1, y % 1);
    out.debt = bilinear(this.a[4], k, x % 1, y % 1);
    return true;
  }
  constructor(trackMixture = false) {
    this.jet = trackMixture;
    const length = trackMixture ? 10 : 8;
    this.a = Array.from({ length }, field);
    this.b = Array.from({ length }, field);
    // A departure index fits in 16 bits on the 144 × 180 grid.
    // Retain double precision for both interpolation coordinates.
    this.cell = new Uint16Array(W);
    this.fx = new Float64Array(W);
    this.fy = new Float64Array(W);
    this.peakHeat = 0;
    this.lo = new Uint8Array(H).fill(1);
    this.hi = new Uint8Array(H).fill(W - 1);
    this.west = new Uint8Array(Math.ceil(H / 4) + 3);
    this.east = new Uint8Array(this.west.length);
    this.compact = false;
    this.p = field();
    this.div = field();
    this.curl = field();
    this.expansion = field();
    this.reverseMix = false;
    this.release = 0;
    this.pulsation = 0;
    this.inflow = new Float32Array(H);
    this.rise = new Float32Array(H);
    this.crosswind = 0;
    this.rootWind = this.rootVertical = 0;
    this.axis = new Float32Array(H);
    this.strength = new Float32Array(H);
  }

  // Estimate the radiant source nearest a horizontal receiver. Integrate
  // the actual reactions in the lower flame, including lateral lean.
  lowerFlame() {
    let power = 0,
      x = 0,
      up = 0;
    for (let j = CY - 38; j <= CY + 10; j++) {
      let row = 0;
      for (let i = CX - 36; i <= CX + 36; i++) {
        const q = this.expansion[j * W + i];
        row += q;
        x += q * (i - CX);
      }
      power += row;
      up += row * (CY - j);
    }
    if (power < 0.06) return null;
    return { power, x: (x * CELL) / power, up: (up * CELL) / power };
  }

  // Exchange heat with a small patch of wood. Use the same four weights
  // for sampling and cooling the gas. Each contact exchanges at most a
  // fraction of the available temperature difference in one tick.
  contactHeat(x, y, surface, exposure) {
    if (x < 1 || x >= W - 1 || y < 1 || y >= H - 1) return 0;
    const heat = this.a[2];
    const j = (x | 0) + W * (y | 0),
      a = x % 1,
      b = y % 1;
    let transfer = 0;
    for (let row = 0; row < 2; row++)
      for (let col = 0; col < 2; col++) {
        const i = j + row * W + col;
        const weight = (row ? b : 1 - b) * (col ? a : 1 - a);
        const gain = Math.max(0, heat[i] - surface) * weight * exposure;
        heat[i] -= gain * 0.18;
        transfer += gain;
      }
    return transfer;
  }

  // Average just above the fuel. A hot parcel passing through the base
  // contributes less support than gas actively burning there. Reference
  // values are typical means over this patch in a still, established burn.
  rootActivity() {
    const [, , heat, , , , , reaction] = this.a;
    let hot = 0,
      reacting = 0;
    for (let y = CY - 11; y <= CY; y++)
      for (let i = y * W + CX - 9; i <= y * W + CX + 9; i++) {
        hot += heat[i];
        reacting += reaction[i];
      }
    const area = 19 * 12;
    return Math.sqrt(
      clamp(hot / (area * 0.58)) * clamp(reacting / (area * 0.07)),
    );
  }

  // Momentum exchange with the moving solid. The gas right against the
  // wood follows it more closely than the tip in the surrounding air.
  // Apply before pressure projection so the flow can turn around the head.
  dragRoot(dx, dy, attachment) {
    if (this.column) return;
    const [u, v, heat] = this.a;
    if (!dx && !dy) return;
    const speed = Math.hypot(dx, dy);
    const gain = (0.54 * attachment) / (1 + (speed / 6) ** 2);
    for (let y = CY - 27; y <= CY + 13; y++)
      for (let x = CX - 25; x <= CX + 25; x++) {
        const i = y * W + x;
        const r = (x - CX) ** 2 / 625 + (y - CY + 7) ** 2 / 400;
        if (r >= 1) continue;
        const k = gain * (1 - r) ** 2;
        // Only carry gas lagging the hand. Leave the buoyant part of
        // the upflow free, even during a very slow vertical movement.
        const rise = clamp((CY - y) / 12) * clamp(heat[i] * 2) * 2.2;
        const slip = clamp(
          1 - (u[i] * dx + (v[i] + rise) * dy) / (speed * speed),
          0,
          1.6,
        );
        u[i] += k * slip * dx;
        v[i] += k * slip * dy;
      }
  }

  // Entrain cool air where the moving source stretches the plume.
  // The attached layer is sheltered. After separation, air also flushes
  // the base. Dilute the oxygen deficit along with heat and products.
  mixWake(wind, blowoff) {
    if (this.column) return;
    const shear = 0.17 * clamp(wind / 10) ** 2;
    if (shear < 0.001 && !blowoff) return;
    const [, , t, f, d, s, soot, reaction] = this.a;
    for (let y = 1; y < H - 1; y++) {
      const h2 = (y - CY) ** 2;
      for (let x = this.lo[y], i = y * W + x; x < this.hi[y]; x++, i++) {
        const distance2 = h2 + (x - CX) ** 2;
        const exposed = clamp((distance2 - 20 ** 2) / (65 ** 2 - 20 ** 2));
        const keep = 1 - 0.42 * blowoff - shear * exposed;
        t[i] *= keep;
        f[i] *= keep;
        d[i] *= keep;
        s[i] *= keep;
        soot[i] *= keep;
        reaction[i] *= keep;
        if (this.a[8]) {
          this.a[8][i] *= keep;
          this.a[9][i] *= keep;
        }
      }
    }
  }
  // Reconstruct the local depth of a connected interval of hot gas.
  // A continuous stream of premix can join the two reacting faces.
  // Across a circular slice the half chord squared is the product of
  // the distances to its edges. Taper contact to zero at that boundary.
  contactWeight(i, gap) {
    if (!gap) return 1;
    const heat = this.a[2],
      premix = this.jet ? this.a[8] : null;
    if (heat[i] < 0.29 && !(premix && premix[i] > 0.04)) return 0;
    const row = i - (i % W);
    let a = i,
      b = i;
    while (a > row && (heat[a - 1] >= 0.29 || (premix && premix[a - 1] > 0.04)))
      a--;
    while (
      b < row + W - 1 &&
      (heat[b + 1] >= 0.29 || (premix && premix[b + 1] > 0.04))
    )
      b++;
    while (a <= b && heat[a] < 0.29) a++;
    while (b >= a && heat[b] < 0.29) b--;
    if (i < a || i > b) return 0;
    const reach2 = (i - a + 0.5) * (b - i + 0.5);
    return Math.max(0, 1 - (gap * gap) / reach2);
  }

  // The same flame can touch a run of bent fibres. Resolve each gas
  // cell against one continuous surface, even at a joint or at the cap.
  // Distances and velocity components share the visible donor scale.
  deflect(match, x, y, sx, sy, first, last, depth) {
    const parts = [];
    for (
      let i = Math.max(match.firstIntact, first - 1);
      i <= Math.min(SPLINT_MM, last + 1);
      i++
    ) {
      const wood = match.wood[i],
        d = SPLINT_STEP * i + wood.shrink;
      const gap = depth ? depth.gap(i) : 0;
      parts.push({
        x: x + match.offsetX(d, wood.lift),
        y: y + match.offsetY(d, wood.lift) - (depth ? gap * depth.sine : 0),
        gap: gap / (CELL * sx),
        radius: 7 - 1.7 * clamp((0.945 - wood.fuel) * 1.62),
        heat: wood.heat,
      });
    }
    this.flowAround(parts, sx, sy, first <= 1 ? match.headRadius : 0, 14);
  }

  deflectWick(wax, dx, dy, size, distance = 0) {
    const parts = wax.braid.map((p) => ({
      x: (p.x - wax.tip.x) * size - dx,
      y: (p.y - wax.tip.y) * size - dy,
      radius: p.radius * size,
      gap: Math.max(0, Math.abs(distance) - p.radius * size) / CELL,
      heat: p.heat,
    }));
    this.flowAround(parts, 1, 1, 0, 6 * size);
  }

  // Each gas cell meets the nearest section once. Spread its cooling
  // across the projected area of one millimetre of the heated material.
  flowAround(parts, sx, sy, cap, width) {
    const [u, v, heat] = this.a;
    // A short viewport compresses the jet. Keep the solid's thickness
    // in gas cells while resolving impulses along the visible normal.
    const thickness = this.jet ? Math.min(1, sy) : 1;
    const cells = (SPLINT_STEP * width * thickness) / (CELL * CELL * sx * sy);
    let left = W,
      right = 0,
      top = H,
      bottom = 0;
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      const extent = 1.5 * Math.max(p.radius, i === 0 ? cap : 0);
      left = Math.min(left, CX + (p.x - extent) / (CELL * sx));
      right = Math.max(right, CX + (p.x + extent) / (CELL * sx));
      top = Math.min(top, CY + (p.y - extent) / (CELL * sy));
      bottom = Math.max(bottom, CY + (p.y + extent) / (CELL * sy));
      const b = parts[i + 1];
      if (b) {
        p.dx = b.x - p.x;
        p.dy = b.y - p.y;
        p.inv = 1 / Math.max(1e-10, p.dx * p.dx + p.dy * p.dy);
      }
    }
    for (
      let j = Math.max(1, Math.ceil(top));
      j <= Math.min(H - 2, bottom);
      j++
    ) {
      for (
        let i = Math.max(1, Math.ceil(left));
        i <= Math.min(W - 2, right);
        i++
      ) {
        const k = j * W + i;
        if (heat[k] < 0.04) continue;
        const X = (i - CX) * CELL * sx,
          Y = (j - CY) * CELL * sy;
        let gap = 0;
        let distance2 = 2.25,
          nx = 0,
          ny = 0,
          surface = 0;
        if (cap) {
          const p = parts[0],
            ax = (X - p.x) / cap,
            ay = (Y - p.y) / cap;
          distance2 = ax * ax + ay * ay;
          nx = ax;
          ny = ay;
          surface = p.heat;
          gap = p.gap;
        }
        for (let n = 0; n < parts.length - 1; n++) {
          const a = parts[n],
            b = parts[n + 1];
          const rx = X - a.x,
            ry = Y - a.y;
          const f = clamp((rx * a.dx + ry * a.dy) * a.inv);
          const r = a.radius + f * (b.radius - a.radius);
          const ax = (rx - f * a.dx) / r,
            ay = (ry - f * a.dy) / r;
          const q = ax * ax + ay * ay;
          if (q >= distance2) continue;
          distance2 = q;
          nx = ax;
          ny = ay;
          surface = a.heat + f * (b.heat - a.heat);
          if (a.gap !== undefined) gap = a.gap + f * (b.gap - a.gap);
        }
        if (distance2 >= 2.25 * thickness * thickness) continue;
        // Remove only inward normal momentum. Keep tangential motion
        // and allow gas to slip in front of or behind the surface.
        const contact =
          clamp((2.25 - distance2 / (thickness * thickness)) / 1.55) *
          this.contactWeight(k, gap);
        const incoming = Math.max(0, -(u[k] * sx * nx + v[k] * sy * ny));
        const impulse = (0.49 * contact * incoming) / Math.max(0.3, distance2);
        u[k] += (impulse * nx) / sx;
        v[k] += (impulse * ny) / sy;
        heat[k] -=
          (0.18 / cells) *
          contact *
          Math.max(0, heat[k] - (0.12 + 0.55 * surface));
      }
    }
  }

  // With several live sources, project only bands containing hot gas
  // or reactants. Keep a pressure halo around each band and room for
  // a buoyant parcel to travel up two bands in a tick. The independent
  // room current and detached smoke still span the entire viewport.
  focus(compact) {
    if (this.column) return;
    const { lo, hi, west, east, p } = this;
    if (!compact) {
      if (this.compact) {
        lo.fill(1);
        hi.fill(W - 1);
      }
      this.compact = false;
      return;
    }
    this.compact = true;
    const [, , heat, fuel, , , soot] = this.a;
    west.fill(W);
    east.fill(0);
    for (let y = 1; y < H - 1; y++) {
      const b = 1 + ((y - 1) >> 2);
      let l = W,
        r = 0;
      for (let x = 1, i = y * W + 1; x < W - 1; x++, i++) {
        if (heat[i] < 0.036 && fuel[i] < 0.002 && soot[i] < 0.002) continue;
        if (x < l) l = x;
        r = x;
      }
      if (l < west[b]) west[b] = l;
      if (r > east[b]) east[b] = r;
    }
    for (let y = 1, b = 1; y < H - 1; y += 4, b++) {
      const start = Math.min(west[b - 1], west[b], west[b + 1], west[b + 2]);
      const end = Math.max(east[b - 1], east[b], east[b + 1], east[b + 2]);
      const l = end ? Math.max(1, start - 8) : 1;
      const r = end ? Math.min(W - 1, end + 9) : 1;
      for (let j = y; j < Math.min(y + 4, H - 1); j++) {
        const base = j * W;
        if (lo[j] < l) p.fill(0, base + lo[j], base + l);
        if (hi[j] > r) p.fill(0, base + r, base + hi[j]);
        lo[j] = l;
        hi[j] = r;
      }
    }
  }

  // Locate the rising column of hot gas in each horizontal slice.
  // Draw only on the existing heat field, without duplicating fuel.
  profile() {
    if (this.column) return;
    const heat = this.a[2];
    for (let row = 1; row < H - 1; row++) {
      let mass = 0,
        moment = 0;
      for (let x = this.lo[row], i = row * W + x; x < this.hi[row]; x++, i++) {
        const t = Math.max(0, heat[i] - 0.18);
        mass += t;
        moment += t * (x - CX);
      }
      this.strength[row] = clamp(mass / 3.4);
      this.axis[row] = mass > 0 ? (CELL * moment) / mass : 0;
    }
  }

  // Couple the grids in two phases. All flames add buoyancy before
  // the room advances, then read back the same resulting current.
  warmRoom(room, x, y, sx = 1, sy = 1) {
    this.profile();
    for (let r = CY - 4; r > 0; r -= 5) {
      const heat = this.strength[r];
      if (heat > 0)
        room.deposit(
          x + this.axis[r] * sx,
          y + (r - CY) * CELL * sy,
          24,
          0,
          0,
          0.21 * heat * sy,
        );
    }
  }
  sampleRoot(room, x, y) {
    this.rootWind = room.sample(room.u, x, y - 12);
    this.rootVertical = room.sample(room.v, x, y - 12);
  }
  sampleRoom(room, x, y, sx = 1, sy = 1, response = 1) {
    this.sampleRoot(room, x, y);
    for (let r = 1; r < H - 1; r++) {
      const h = (CY - r) * CELL * sy;
      // A jet leaving the fuel is harder to bend than its free end.
      const slip = response * (0.14 + 0.86 * clamp(h / 44));
      const X = x + this.axis[r] * sx;
      this.inflow[r] += (slip * room.sample(room.u, X, y - h)) / (CELL * sx);
      this.rise[r] =
        (slip * room.sample(room.v, X, y - h) * 0.52) / (CELL * sy);
    }
  }

  // Entrainment between two neighboring fires. dx,dy locate the second
  // source in the first one's coordinates. The blue jet is foreshortened.
  // Apply the pull to both fields before either takes its next step.
  meet(other, dx, dy, sx = 1, sy = 1, profiled = false) {
    if (Math.abs(dx) > 145 || Math.abs(dy) > 155) return;
    if (!profiled) {
      this.profile();
      other.profile();
    }
    this.pull(other, dx, dy, 1, 1, sx, sy);
    other.pull(this, -dx, -dy, sx, sy, 1, 1);
  }
  // Both grids see the same pre-reaction state. Collect the other
  // column's oxygen deficit and demand without transferring fuel or
  // writing its deficit back into this grid's transported fields.
  shareAir(other, dx, dy, scaleX, scaleY, sx, sy, reach) {
    if (!reach) return;
    const [, , heat, fuel, debt, , soot] = other.a;
    const premix = other.jet ? other.a[8] : null;
    const localFuel = this.a[3],
      localSoot = this.a[6];
    if (!this.neighbors) this.neighbors = new Float32Array(4 * N);
    const overlap = this.neighbors;
    if (!this.shared) {
      overlap.fill(0);
      this.shared = true;
    }
    // For equal scales the horizontal interpolation weights are the
    // same for every cell. This is the common match-to-match case.
    const shift = -dx / (CELL * sx);
    const whole = Math.floor(shift),
      fraction = shift - whole;
    const aligned = scaleX === sx;
    for (let y = 1; y < H - 1; y++) {
      const gy = CY + ((y - CY) * scaleY - dy / CELL) / sy;
      if (gy < 0 || gy >= H - 1) continue;
      const row = (gy | 0) * W,
        b = gy - (gy | 0);
      const left = aligned ? Math.max(this.lo[y], -whole) : this.lo[y];
      const right = aligned ? Math.min(this.hi[y], W - 1 - whole) : this.hi[y];
      for (let x = left, i = y * W + x; x < right; x++, i++) {
        if (localFuel[i] < 1e-7 && localSoot[i] < 1e-7) continue;
        let j = row + x + whole,
          a = fraction;
        if (!aligned) {
          const gx = CX + ((x - CX) * scaleX - dx / CELL) / sx;
          if (gx < 0 || gx >= W - 1) continue;
          j = row + (gx | 0);
          a = gx - (gx | 0);
        }
        const deficit = bilinear(debt, j, a, b);
        const temp = bilinear(heat, j, a, b);
        if (deficit < 1e-7 && temp < 1e-7) continue;
        const k = 4 * i;
        overlap[k] += reach * deficit;
        overlap[k + 3] = Math.max(overlap[k + 3], reach * temp);
        if (temp > 0.12) {
          const gas =
            bilinear(fuel, j, a, b) - (premix ? bilinear(premix, j, a, b) : 0);
          overlap[k + 1] += reach * Math.max(0, gas) * clamp((temp - 0.12) * 5);
        }
        overlap[k + 2] += reach * bilinear(soot, j, a, b) * clamp(temp);
      }
    }
  }
  pull(other, dx, dy, scaleX, scaleY, sx, sy) {
    const reach =
      clamp((145 - Math.abs(dx)) / 65) * clamp((155 - Math.abs(dy)) / 85);
    if (!this.column) this.shareAir(other, dx, dy, scaleX, scaleY, sx, sy, reach);
    for (let row = 1; row < CY; row++) {
      const height = (CY - row) * CELL * scaleY;
      const j = Math.round(CY - (height + dy) / (CELL * sy));
      if (j < 1 || j >= H - 1 || !other.strength[j]) continue;
      const gap = dx + other.axis[j] * sx - this.axis[row] * scaleX;
      const slip = clamp(height / 30);
      this.inflow[row] +=
        (reach *
          slip *
          other.strength[j] *
          gap *
          0.041 *
          Math.exp((-gap * gap) / 2730)) /
        scaleX;
    }
  }

  // A rising column draws in surrounding air. The near field already
  // mixes at the reaction sheet. Farther up, account for the air a
  // narrow, fast column entrains from in front of and behind this slice.
  mixColumn() {
    const fields = this.a,
      v = fields[1],
      heat = fields[2],
      smoke = fields[5];
    for (let y = 1; y < CY - 34; y++) {
      const h = clamp((CY - 34 - y) / 76);
      const rate = 0.011 * h * h * (3 - 2 * h);
      for (let i = y * W + this.lo[y]; i < y * W + this.hi[y]; i++) {
        if (v[i] >= 0 || (heat[i] < 0.001 && smoke[i] < 0.001)) continue;
        const keep = 1 / (1 - rate * v[i]);
        // This added mass has ambient composition and no local jet
        // momentum. Apply the same dilution to all transported fields.
        for (let k = 0; k < fields.length; k++) fields[k][i] *= keep;
      }
    }
  }

  // Exchange heat in the fresh premix before reaction. Each face is
  // visited once. At most 4 * 0.19 of a cell's heat can leave it in
  // one tick. Use the idle divergence grid to avoid directional bias.
  preheatJet() {
    const heat = this.a[2],
      fresh = this.a[8],
      flux = this.div;
    flux.fill(0);
    const exchange = (i, j) => {
      if (fresh[j] < 1e-5) return;
      const weight = Math.min(1, Math.min(fresh[i], fresh[j]) * 28);
      const q = 0.19 * weight * (heat[j] - heat[i]);
      flux[i] += q;
      flux[j] -= q;
    };
    for (let y = 1; y < H - 1; y++) {
      for (let x = 1, i = y * W + 1; x < W - 1; x++, i++) {
        if (fresh[i] < 1e-5) continue;
        if (x < W - 2) exchange(i, i + 1);
        if (y < H - 2) exchange(i, i + W);
      }
    }
    for (let i = W + 1; i < N - W - 1; i++) heat[i] += flux[i];
  }
  step(dx, dy, supply = 0, wick = false, drive = 0) {
    if (this.column) return this.column.step(this, dx, dy, supply, wick, drive);
    if (this.compact && Math.abs(dx) + Math.abs(dy) > 2) this.focus(false);
    if (this.jet) this.preheatJet();
    // An optional pair marks fuel and its short-lived products. Only
    // the burner has premixed gas. Coating vapor still needs room air.
    const [u, v, t, f, d, s, soot, reaction, tagged, products] = this.a;
    const premix = this.jet ? tagged : null;
    let tracePeak = 0;
    const overlap = this.shared ? this.neighbors : null;
    this.shared = false;
    let release = 0,
      peak = 0;
    let { p, div, curl } = this;
    for (let y = 1; y < H - 1; y++)
      for (let i = y * W + this.lo[y]; i < y * W + this.hi[y]; i++) {
        // Even completely fresh air retains momentum and participates
        // in pressure projection. Clear any expansion from last tick.
        if (
          t[i] === 0 &&
          f[i] === 0 &&
          d[i] === 0 &&
          s[i] === 0 &&
          soot[i] === 0 &&
          reaction[i] === 0 &&
          (!tagged || (tagged[i] === 0 && products[i] === 0))
        ) {
          this.expansion[i] = 0;
          u[i] *= 0.984;
          v[i] *= 0.984;
          continue;
        }
        // A fuel-rich parcel needs time to entrain oxygen. Limit both
        // reactants, and carry incandescent carbon with the moving gas.
        // The bowl can release gas already carrying its share of air.
        // Only the remaining vapor competes for ambient oxygen and
        // forms soot. Each reaction travels with its own parcel.
        const ready = premix ? Math.min(f[i], premix[i]) : 0;
        const activation = clamp((t[i] - 0.12) * 5);
        const clean = ready * 0.33 * activation;
        const vapor = f[i] - ready;
        let deficit = d[i],
          gasShare = 1,
          sootShare = 1,
          shelter = 0;
        if (overlap && (vapor > 0 || soot[i] > 0)) {
          const k = 4 * i;
          deficit = Math.min(1, deficit + overlap[k]);
          // Adjacent hot gas replaces some of the cold room air that
          // would otherwise cool this parcel. Cooling always stays positive.
          shelter = 0.022 * clamp(1.4 * overlap[k + 3]);
          // Divide each local reaction limit by the demand of the hot
          // reactants. An empty neighbor takes no share.
          if (overlap[k + 1] > 0) {
            const demand = vapor * activation;
            gasShare = demand / (demand + overlap[k + 1]);
          }
          if (overlap[k + 2] > 0) {
            const demand = soot[i] * clamp(t[i]);
            sootShare = demand / (demand + overlap[k + 2]);
          }
        }
        const oxygen = 1 - deficit;
        const burn =
          Math.min(vapor * 0.33, oxygen * 0.23 * gasShare) * activation;
        const rich = clamp(deficit + 0.8 * vapor);
        const oxidized = Math.min(
          soot[i] * oxygen * clamp(t[i]) * 0.067,
          oxygen * 0.4 * sootShare,
        );
        if (premix) {
          premix[i] = ready - clean;
          // Blue light follows the thin reacting layer closely. Hot
          // products can rise much farther than their visible emission.
          products[i] = products[i] * 0.25 + clean;
        } else if (tagged) {
          // Consume the same proportion of marked and ordinary fuel.
          // Fading the optical marker never consumes additional fuel.
          const marked = Math.min(tagged[i], vapor);
          const converted = vapor > 0 ? burn * (marked / vapor) : 0;
          tagged[i] = (marked - converted) * (0.92 + 0.08 * activation);
          products[i] = products[i] * (0.37 + 0.36 * activation) + converted;
          tracePeak = Math.max(tracePeak, tagged[i], products[i]);
        }
        soot[i] += burn * (0.12 + rich * 0.88) - oxidized;
        this.expansion[i] = (burn + clean) * 0.64 + oxidized * 0.23;
        release += this.expansion[i];
        reaction[i] = reaction[i] * 0.48 + burn * oxygen;
        f[i] -= burn + clean;
        d[i] = d[i] * 0.938 + burn * 0.93 + oxidized * 0.35;
        t[i] = Math.min(
          1.6,
          t[i] * (0.947 - 0.019 * t[i] + shelter) +
            // The cool jet gets most of its heat as its fuel reacts.
            burn * 1.22 +
            clean * 2.75 +
            oxidized * 0.38,
        );
        if (t[i] > peak) peak = t[i];
        s[i] = s[i] * 0.989 + burn * 0.21;
        v[i] = v[i] * 0.984 - 0.183 * t[i] - 0.12 * s[i];
        u[i] *= 0.984;
      }
    if (tagged && !premix && tracePeak < 1e-5) {
      this.a.length = this.b.length = 8;
    }
    // Interpolation, front exchange and dilution can only lower this
    // bound. Use it to skip cold grids, never as a contact temperature.
    this.peakHeat = peak;
    // Capture changes in the rate of expansion at the solver rate.
    // A steady flame can release heat without making appreciable sound.
    this.pulsation +=
      0.38 * (Math.abs(release - this.release) - this.pulsation);
    this.release = release;
    if (this.compact) curl.fill(0);
    // Compute curl only after all velocities have been updated.
    for (let y = 1; y < H - 1; y++)
      for (let i = y * W + this.lo[y]; i < y * W + this.hi[y]; i++) {
        curl[i] = 0.5 * (v[i + 1] - v[i - 1] - u[i + W] + u[i - W]);
      }
    for (let y = 2; y < H - 2; y++)
      for (
        let i = y * W + Math.max(2, this.lo[y]);
        i < y * W + Math.min(W - 2, this.hi[y]);
        i++
      ) {
        let x = Math.abs(curl[i + 1]) - Math.abs(curl[i - 1]);
        let z = Math.abs(curl[i + W]) - Math.abs(curl[i - W]);
        let k = (0.12 * curl[i]) / Math.sqrt(x * x + z * z + 0.00001);
        // Confinement restores lost swirls in free air. Amplifying the
        // port's shear layer the same way breaks a coherent jet into
        // candle-like eddies. Recover the full effect as the gas dilutes.
        if (premix)
          k *= 1 - 0.98 * clamp(38 * premix[i] + 75 * products[i] + t[i]);
        u[i] += z * k;
        v[i] -= x * k;
      }
    // Discard pressure history when the window moves a cell or more.
    const carry = Math.abs(dx) + Math.abs(dy) < 1 ? 0.7 : 0;
    for (let y = 1; y < H - 1; y++)
      for (let i = y * W + this.lo[y]; i < y * W + this.hi[y]; i++) {
        div[i] =
          0.5 * (u[i + 1] - u[i - 1] + v[i + W] - v[i - W]) - this.expansion[i];
        p[i] *= carry;
      }
    // Approximate pressure projection with warm-started Gauss-Seidel sweeps.
    pressureSweeps(p, div, W, H, this.compact ? 5 : 7, this.lo, this.hi);
    for (let y = 1; y < H - 1; y++)
      for (let i = y * W + this.lo[y]; i < y * W + this.hi[y]; i++) {
        u[i] -= 0.5 * (p[i + 1] - p[i - 1]);
        v[i] -= 0.5 * (p[i + W] - p[i - W]);
      }
    this.transport(dx, dy);
    if (premix) this.disperseJet();
    this.mixFront();
    // Complete dilution before the next tick samples nearby fires.
    this.mixColumn();
  }
  // At high flow adjacent parcels can travel several rows per tick.
  // Exchange a little of the same gas across that unresolved range,
  // avoiding regular bright and dark bands at multiples of the step.
  disperseJet() {
    const fields = this.a;
    const v = fields[1],
      fresh = fields[8],
      light = fields[9];
    for (let i = 4 * W; i < CY * W; i++) {
      if (v[i] >= -4.4 || fresh[i] + light[i] < 0.0001) continue;
      const j = i - (v[i] < -6.6 ? 3 : 2) * W;
      const mix = 0.22 * clamp((-v[i] - 4.4) / 2.2);
      for (const q of fields) {
        const flux = mix * (q[i] - q[j]);
        q[i] -= flux;
        q[j] += flux;
      }
    }
  }
  // A fast front can cross several cells in one step. Backtracing
  // point samples alone leaves a sharp seam between hot gas and the
  // cooler air ahead. Exchange a bounded fraction across each face at
  // steep thermal gradients, increasing it for converging velocities.
  mixFront() {
    const [u, v, heat] = this.a;
    const step = this.reverseMix ? -1 : 1;
    const stop = step > 0 ? H - 1 : 0;
    for (let row = step > 0 ? 1 : H - 2; row !== stop; row += step) {
      const base = row * W,
        end = step > 0 ? this.hi[row] : this.lo[row] - 1;
      for (
        let x = step > 0 ? this.lo[row] : this.hi[row] - 1;
        x !== end;
        x += step
      ) {
        const i = base + x;
        if (heat[i] + heat[i + 1] + heat[i + W] < 0.005) continue;
        if (step < 0 && row < H - 2) this.exchange(i, i + W, v);
        if (x < W - 2) this.exchange(i, i + 1, u);
        if (step > 0 && row < H - 2) this.exchange(i, i + W, v);
      }
    }
    // Alternate the sweep to avoid favoring one direction of travel.
    this.reverseMix = !this.reverseMix;
  }
  exchange(i, j, normal) {
    const fields = this.a;
    const difference = Math.abs(fields[2][j] - fields[2][i]);
    const compression = normal[i] - normal[j];
    // Do not stir slow or separating gas. Diffusing every thermal
    // gradient quenches the sheltered fuel layer against the wood.
    if (difference <= 0.025 || compression <= 0.1) return;
    const f =
      0.42 *
      Math.min(1, (difference - 0.025) * 2.1) *
      Math.min(1, (compression - 0.1) * 3.2);
    // The same parcels exchange momentum, heat, vapor, oxygen deficit
    // and products. Equal opposite fluxes keep each pair's total intact.
    for (let k = 0; k < fields.length; k++) {
      const q = fields[k],
        flux = f * (q[j] - q[i]);
      q[i] += flux;
      q[j] -= flux;
    }
  }
  transport(dx, dy) {
    const current = this.a,
      next = this.b;
    const [u, v] = current;
    const { cell, fx: rowX, fy: rowY } = this;
    if (this.compact) for (const channel of next) channel.fill(0);
    // Semi-Lagrangian transport in a translating window.
    for (let y = 1; y < H - 1; y++) {
      // A local cross flow entrains the free end of a flame more readily
      // than the gas just emerging from the wick.
      const sx = dx - this.inflow[y],
        sy = dy - this.rise[y];
      const ox = Math.round(sx),
        previousRow = W * clamp(y + Math.round(sy), 0, H - 1);
      for (let x = this.lo[y], i = y * W + x; x < this.hi[y]; x++, i++) {
        // Sample the flow where this cell was in the previous window.
        // Midpoint tracing reduces overshoot in tight turns.
        const k = clamp(x + ox, 0, W - 1) + previousRow;
        const mx = clamp(x + sx - u[k] * 0.5, 0, W - 1.001);
        const my = clamp(y + sy - v[k] * 0.5, 0, H - 1.001);
        const mid = (mx | 0) + W * (my | 0),
          fx = mx - (mx | 0),
          fy = my - (my | 0);
        const X = clamp(x + sx - bilinear(u, mid, fx, fy), 0, W - 1.001);
        const Y = clamp(y + sy - bilinear(v, mid, fx, fy), 0, H - 1.001);
        cell[x] = (X | 0) + W * (Y | 0);
        rowX[x] = X - (X | 0);
        rowY[x] = Y - (Y | 0);
      }
      transportRow(current, next, y, cell, rowX, rowY, this.lo[y], this.hi[y]);
    }
    this.crosswind = this.inflow[CY - 20];
    this.inflow.fill(0);
    this.rise.fill(0);
    this.a = next;
    this.b = current;
  }
  // Apply the same supply and velocity coupling once per gas cell,
  // even where the distributions of adjacent fibers overlap.
  emitWick(wax, size, radius, heat, gas, smoke, drift) {
    if (this.column) return;
    const density = (this.wickDensity ??= field());
    const r2 = radius * radius;
    let first = N,
      last = -1,
      total = 0;
    for (const p of wax.braid) {
      if (!p.flux) continue;
      const x = CX + ((p.x - wax.tip.x) * size) / CELL;
      const y = CY + ((p.y - wax.tip.y) * size) / CELL - (gas > 0 ? 1 : 0);
      const left = Math.max(1, Math.ceil(x - radius)),
        right = Math.min(W - 2, Math.floor(x + radius));
      for (
        let row = Math.max(1, Math.ceil(y - radius));
        row <= Math.min(H - 2, y + radius);
        row++
      ) {
        const base = row * W,
          span = r2 - (row - y) ** 2;
        first = Math.min(first, base + left);
        last = Math.max(last, base + right);
        for (let col = left; col <= right; col++) {
          const weight = p.flux * Math.max(0, span - (col - x) ** 2);
          density[base + col] += weight;
          total += weight;
        }
      }
    }
    // Integral of the radial source 1 - d²/R² over its disk. Preserve
    // that amount through bends and subcell shifts of the braid.
    if (!total) return;
    const scale = (0.5 * Math.PI * r2) / total;
    for (let i = first; i <= last; i++) {
      const k = density[i] * scale;
      if (!k) continue;
      this.deposit(i, k, heat, gas, smoke, drift, 0, 0, 0);
      density[i] = 0;
    }
  }
  deposit(i, k, heat, gas, smoke, drift, dragX, dragY, share, coupling = 1) {
    const [u, v, t, f, , s] = this.a;
    t[i] = Math.max(t[i], heat * k);
    if (t[i] > this.peakHeat) this.peakHeat = t[i];
    const added = Math.min(1.8 - f[i], gas * k);
    f[i] += added;
    if (share) this.a[8][i] += added * share;
    s[i] += smoke * k;
    if (this.jet && share) {
      // At the open port the incoming stream sets the velocity on axis.
      // The rim and a partially opened valve entrain some existing flow.
      // The jet already carries momentum, so skip the vapor lift below.
      u[i] += (drift - u[i]) * k;
      v[i] += (dragY - v[i]) * k;
      return;
    }
    // Near the moving surface, released vapor inherits some momentum.
    u[i] += (drift + (dragX - u[i]) * 0.16 * coupling) * k;
    v[i] += (dragY - v[i]) * 0.16 * coupling * k;
    v[i] -= (1.35 * gas + smoke * 4) * k;
  }
  emit(
    x,
    y,
    r,
    heat,
    gas,
    smoke,
    drift,
    dragX = 0,
    dragY = 0,
    {
      premixed = 0,
      coating = false,
      dx = 0,
      dy = 0,
      bias = 0,
      coupling = 1,
    } = {},
  ) {
    if (this.column) return;
    // Pay for these two grids only while a coating pulse is present.
    if (coating && !this.a[8]) {
      this.a.push(field(), field());
      this.b.push(field(), field());
    }
    const share = this.jet ? premixed : Number(coating);
    const length2 = dx * dx + dy * dy;
    const r2 = r * r;
    const bottom = Math.min(H - 2, Math.max(y, y - dy) + r);
    const right = Math.min(W - 2, Math.max(x, x - dx) + r);
    for (
      let j = Math.max(1, Math.ceil(Math.min(y, y - dy) - r));
      j <= bottom;
      j++
    )
      for (
        let l = Math.max(1, Math.ceil(Math.min(x, x - dx) - r));
        l <= right;
        l++
      ) {
        const k =
          length2 > 1e-8
            ? sweptWeight(l - x, j - y, dx, dy, length2, r2, bias)
            : 1 - ((l - x) ** 2 + (j - y) ** 2) / r2;
        if (k <= 0) continue;
        this.deposit(
          j * W + l,
          k,
          heat,
          gas,
          smoke,
          drift,
          dragX,
          dragY,
          share,
          coupling,
        );
      }
  }
}
// Clip the swept red tip against the striker. A pointer sample can cross
// both edges in one event. Count only the travel along the strip, at the
// speed of that interval, including strokes going right to left.
const strip = { left: 190, right: 685, top: 534, bottom: 591 };
const contactRadius = 11;
function onStrip(x, y, X, Y, ms) {
  const dx = X - x,
    dy = Y - y;
  if (!dx) return null;
  const a = (strip.left - x) / dx,
    b = (strip.right - x) / dx;
  let start = Math.max(0, Math.min(a, b)),
    end = Math.min(1, Math.max(a, b));
  const top = strip.top - contactRadius,
    bottom = strip.bottom + contactRadius;
  if (dy) {
    const u = (top - y) / dy,
      v = (bottom - y) / dy;
    start = Math.max(start, Math.min(u, v));
    end = Math.min(end, Math.max(u, v));
  } else if (y < top || y > bottom) return null;
  if (start >= end) return null;
  const point = (t) => ({
    x: clamp(x + dx * t, strip.left, strip.right),
    y: clamp(y + dy * t, strip.top, strip.bottom),
  });
  return {
    from: point(start),
    to: point(end),
    length: (end - start) * Math.abs(dx),
    speed: (1000 * Math.abs(dx)) / Math.max(1, ms),
  };
}

const catchHeat = 77,
  coolingPerMs = 0.0016;

// A rough paper patch and its polished tracks use one material map
// for friction, the visible chips and the short impacts in a scrape.
function gritNoise(i, j) {
  let v = Math.imul(i, 0x1f123bb5) ^ Math.imul(j, 0x54d37263);
  v = Math.imul(v ^ (v >>> 16), 0x7feb352d);
  v = Math.imul(v ^ (v >>> 15), 0x846ca68b);
  return (v ^ (v >>> 16)) / 2147483648;
}

// Wear belongs to the box. Each column is one scene unit of travel,
// with a soft footprint across the grain. A polished lane retains some
// bite so a long session never makes the box unusable.
class StrikingPaper {
  constructor() {
    this.rows = 1 + Math.ceil((strip.bottom - strip.top) / 4);
    this.wear = new Float32Array((strip.right - strip.left) * this.rows);
  }
  // One column per scene unit and one row per four units. Share this
  // interpolation and surface relief with the visible impression.
  wearAt(col, row) {
    const base = (col - strip.left) * this.rows;
    const n = Math.floor(row);
    return (
      this.wear[base + n] * (1 - (row - n)) +
      this.wear[base + n + 1] * (row - n)
    );
  }
  grain(col, row) {
    return (
      1 +
      0.052 * Math.sin(col * 1.4 + row * 2.2) +
      0.044 * Math.sin(col * 0.23 - row)
    );
  }
  rub(pass, yAt, heat, pressure) {
    const { from, to, speed } = pass;
    const side = Math.sign(to.x - from.x);
    const loss = (1000 * coolingPerMs) / speed;
    const efficiency = clamp((speed - 65) / 300);
    let x = from.x,
      friction = 0,
      gripSquared = 0,
      polish = 0;
    while ((to.x - x) * side > 1e-9) {
      // Sample at fixed material coordinates, even on a diagonal stroke
      // split into arbitrarily small pointer events.
      const col = side > 0 ? Math.floor(x) : Math.ceil(x) - 1;
      const next = side > 0 ? Math.min(to.x, col + 1) : Math.max(to.x, col);
      const y = yAt(col + 0.5);
      const cy = clamp(y, strip.top, strip.bottom);
      const contact =
        Math.sqrt(clamp(1 - ((y - cy) / contactRadius) ** 2)) * pressure;
      const row = (cy - strip.top) / 4;
      const base = (col - strip.left) * this.rows;
      const n = Math.floor(row);
      const worn = this.wearAt(col, row);
      const grain = this.grain(col, row);
      const grip = contact * grain * (1 - 0.35 * worn);
      // Exact exponential cooling under constant frictional input in
      // this cell. Stop scoring the paper at the instant of ignition.
      let dx = Math.abs(next - x);
      const rate = efficiency * grip;
      const gain = rate - heat * loss;
      const after = heat + gain * (-Math.expm1(-loss * dx) / loss);
      if (after >= catchHeat) {
        dx = Math.min(
          dx,
          -Math.log1p((-loss * (catchHeat - heat)) / gain) / loss,
        );
        const cx = x + side * dx;
        pass.catch = { x: cx, y: clamp(yAt(cx), strip.top, strip.bottom) };
        pass.catchGrip = grip;
        pass.catchWear = worn;
        pass.to = pass.catch;
        pass.length = Math.abs(cx - from.x);
      }
      // Count each high spot at its center, exactly once in either
      // direction. Wear and pressure are sampled before the impression.
      const offset = (col + 0.5 - x) * side;
      if (grip > 0 && offset >= 0 && offset < dx) {
        const chip = gritNoise(
          2 * (col - strip.left) + 1,
          Math.floor(row * 8) + 239,
        );
        const relief = (grain - 1) * 4.9 + 0.56 * chip;
        if (relief > 0.45) {
          (pass.impacts ??= []).push({
            col,
            distance: Math.abs(col + 0.5 - from.x),
            grip,
            worn,
            relief,
            chip,
          });
        }
      }
      friction += dx * grip;
      gripSquared += dx * grip * grip;
      polish += dx * worn;
      heat = pass.catch ? catchHeat : after;
      if (pass.catch) break;
      // Each crossed column gets one impression, regardless of the
      // number of samples that landed inside it.
      if (Number.isInteger(next)) {
        for (
          let i = Math.max(0, n - 2);
          i <= Math.min(this.rows - 1, n + 3);
          i++
        ) {
          const weight = clamp(1 - ((i - row) / 2.6) ** 2);
          this.wear[base + i] +=
            (1 - this.wear[base + i]) * 0.065 * weight ** 2 * contact;
        }
      }
      x = next;
    }
    pass.grip = friction / pass.length;
    pass.gripSquared = gripSquared;
    pass.worn = polish / pass.length;
    return heat;
  }
}

// Integrate the same wind filter at pointer time, including samples
// coalesced between renders. A delayed event must not deliver an entire
// slow movement as a one-tick gust.
class HandMotion {
  constructor() {
    this.wind = 0;
    this.peak = this.peakX = this.peakY = 0;
  }
  sample(dx, dy, ms, stroke = false) {
    const ticks = Math.max(stroke ? 1e-8 : 0.01, ms * 0.06);
    // A stationary pointer sends no events. Allow for idle time in a
    // long gap, except during the continuous stroke that just caught.
    const interval = stroke ? ticks : Math.min(ticks, 3);
    const distance = Math.hypot(dx, dy);
    this.wind =
      this.wind * 0.68 ** ticks +
      (distance * (1 - 0.68 ** interval)) / interval;
    // Remember the direction of peak speed, even if the hand returns
    // to its starting point before the next simulation step.
    if (distance && this.wind > this.peak) {
      this.peak = this.wind;
      this.peakX = (dx * this.wind) / distance;
      this.peakY = (dy * this.wind) / distance;
    }
  }
  take() {
    const value = this.peak;
    this.peak = 0;
    return value || undefined;
  }
}

// The drawing's original resting slope is also its length calibration.
// A unit along the shaft always spans the same distance on screen.
// Nominal 40 mm splint, one station per millimetre including both ends.
const SPLINT_MM = 40;
const SPLINT_STEP = 8; // Local scene units per millimetre before projection.
const REST_ANGLE = -Math.atan(0.18);
const SHAFT_SCALE = Math.hypot(1, 0.18);
const MAX_TILT = Math.PI / 3;

// The hand leaves a broad wake in the room grid. This local impulse
// resolves faster motion through the base of either kind of flame.
class FlameGust {
  constructor() {
    this.pulseX = this.pulseY = 0;
  }
  swipe(x, y, X, Y, ms) {
    const dx = X - x,
      dy = Y - y;
    const distance = Math.hypot(dx, dy);
    const speed = distance / Math.max(1, ms);
    const n = Math.min(128, Math.ceil(distance / 5));
    if (!n) return;
    let distanceWeight = 0;
    for (let j = 0; j < n; j++) {
      const t = (j + 0.5) / n;
      const r2 = ((x + dx * t) / 68) ** 2 + ((y + dy * t + 37) / 63) ** 2;
      if (r2 < 1) distanceWeight += (1 - r2) ** 2;
    }
    const impulse = (0.46 * clamp(speed / 1.65) ** 2 * distanceWeight) / n;
    this.pulseX += dx * impulse;
    this.pulseY += dy * impulse;
  }
  // Push the gas and the remaining hot pocket in the direction of the
  // pass. The stirred room continues transporting it after the pulse.
  advect(air) {
    if (!this.pulseX && !this.pulseY) return;
    for (let y = CY - 56; y < CY + 16; y++) {
      const q = 1 - ((y - CY + 20) / 36) ** 2;
      const weight = (q * q * 0.36) / CELL;
      air.inflow[y] += weight * this.pulseX;
      air.rise[y] += weight * this.pulseY;
    }
    this.pulseX *= 0.68;
    this.pulseY *= 0.68;
    if (Math.hypot(this.pulseX, this.pulseY) < 0.04)
      this.pulseX = this.pulseY = 0;
  }
}

// The hot gas follows each group of burning fibres. Keep the local
// window on the actual bent wood, not midway between separate flames.
class BurnZone {
  constructor(m, index) {
    this.air = new Plume();
    this.power = 0;
    this.brightness = 0;
    this.motion = new HandMotion();
    this.wind = this.filtered = 0;
    this.attachment = 1;
    this.blowoff = 0;
    this.gust = new FlameGust();
    this.move(m, index);
    this.first = 0;
    this.last = m.wood.length - 1;
  }
  swipe(x, y, X, Y, ms) {
    this.gust.swipe(x - this.x, y - this.y, X - this.x, Y - this.y, ms);
  }

  // Relative velocity at this point of the rotating shaft. Pointer
  // samples can contain a sharp reversal between two simulation ticks.
  sampleWind(vx, vy, handWind) {
    // A speed-only impulse with no displacement carries no direction.
    // Average its squared strain over all bearings. Pointer input below
    // always has a measured direction, including at zero net displacement.
    if (handWind && !vx && !vy) {
      const { rootWind, rootVertical } = this.air;
      this.filtered = Math.hypot(handWind, rootWind, rootVertical);
      this.wind = Math.hypot(
        handWind,
        rootWind + this.gust.pulseX,
        rootVertical + this.gust.pulseY,
      );
      return;
    }
    const peak = handWind ?? this.motion.take();
    if (handWind != null) {
      const scale = handWind / (Math.hypot(vx, vy) || 1);
      vx *= scale;
      vy *= scale;
    } else if (peak !== undefined) {
      vx = this.motion.peakX;
      vy = this.motion.peakY;
    }
    const dx = vx - this.air.rootWind,
      dy = vy - this.air.rootVertical;
    const relative = Math.hypot(dx, dy);
    this.filtered =
      peak === undefined ? 0.68 * this.filtered + 0.32 * relative : relative;
    const direction = this.filtered / (relative || 1);
    const { pulseX, pulseY } = this.gust;
    this.wind =
      pulseX || pulseY
        ? Math.hypot(direction * dx - pulseX, direction * dy - pulseY)
        : this.filtered;
  }

  // Fraction of flame still anchored to the vapor source. Competing
  // rates of reattachment and stripping are integrated over one tick.
  // The head's initial reaction supplies extra heat even in a fast stroke.
  holdFlame(match) {
    const activity = this.air.rootActivity();
    const feed = clamp(this.power / 0.48);
    const support = 0.66 * activity + 0.34 * feed;
    // The rapidly reacting coating can still supply a hot ignition site
    // during follow-through. This contribution falls with consumption
    // of the head, and is absent when rekindling charred wood.
    const tip = match.wood[0];
    const head =
      this.first === 0 && tip.burning && match.headUsed && !match.relit;
    const flare = head ? match.flare : 0;
    // A partly consumed coating offers less protection in a gust,
    // even if plenty of the slower-burning wood remains underneath.
    const pilot = !head
      ? 0
      : tip.heat * clamp(tip.fuel) ** 5 * Math.sqrt(1 - match.coating.reacted);
    const strain = this.wind / (8 + 5 * support + 10 * flare);
    const refill = 0.025 + 0.22 * support + 0.4 * flare;
    const loss = 0.32 * strain ** 4;
    const total = refill + loss;
    const equilibrium = (refill + loss * pilot) / total;
    this.attachment += (equilibrium - this.attachment) * (1 - Math.exp(-total));
    if (this.attachment < 0.19) {
      this.attachment = 0;
      // A sharp flick mixes the detached pocket faster than a gradual
      // loss of attachment in a sustained draft.
      this.blowoff = clamp(this.wind / 18);
    }
  }
  move(m, index) {
    this.front = index;
    const fiber = m.fiber(index);
    this.u = fiber.u;
    this.lift = fiber.lift;
    this.x = m.offsetX(this.u, this.lift);
    this.y = m.offsetY(this.u, this.lift);
  }
}

// A damped mode at the 60 Hz simulation rate. Random impulses excite
// the motion without imposing a repeating animation. Normalize the
// innovation so rms is the steady displacement in scene units.
class HandMode {
  constructor(hz, decay, rms) {
    this.a = 2 * decay * Math.cos((2 * Math.PI * hz) / 60);
    this.b = decay * decay;
    this.drive =
      rms * Math.sqrt((1 - this.b ** 2) * (1 - (this.a / (1 + this.b)) ** 2));
    this.value = this.previous = 0;
  }
  step() {
    const next =
      this.a * this.value -
      this.b * this.previous +
      this.drive * Math.sqrt(12) * (Math.random() - 0.5);
    this.previous = this.value;
    this.value = next;
    return next;
  }
}

// The virtual fingers hold a point on the wood. A small angular
// displacement moves a distant ember more than the wood at the grip.
class MatchHand {
  constructor() {
    this.index = 34;
    this.side = new HandMode(0.52, 0.93, 0.92);
    this.rise = new HandMode(0.69, 0.94, 1.18);
    this.roll = new HandMode(0.86, 0.94, 0.004);
    this.tremor = new HandMode(7.8, 0.87, 0.00155);
    this.x = this.y = this.twist = this.speed = 0;
  }
  // Use the last handle position when possible. If the tail has caught,
  // prefer an intact stretch away from the active burn.
  choose(m, preferred = this.index) {
    let best = Infinity;
    for (let i = m.firstIntact + 4; i <= 36; i++) {
      let cost = Math.abs(i - preferred);
      for (let j = i - 4; j <= i + 4; j++) {
        const w = m.wood[j];
        cost +=
          (1 - Math.abs(i - j) / 5) *
          (w.burning ? 100 : (1 - clamp(w.fuel / 0.9)) * 12 + w.heat * 24);
      }
      if (cost < best) {
        best = cost;
        this.index = i;
      }
    }
  }
  step(m, target, free) {
    const x = free ? 3 * Math.tanh(this.side.step() / 3) : 0,
      y = free ? 4 * Math.tanh(this.rise.step() / 4) : 0,
      twist = free
        ? 0.012 * Math.tanh((this.roll.step() + this.tremor.step()) / 0.012)
        : 0;
    // Ease into a turn so the gas feels the tip accelerate and settle.
    const base = m.angle - this.twist;
    const error = target - base;
    const acceleration = clamp(
      0.115 * error - 0.51 * this.speed,
      -0.007,
      0.007,
    );
    this.speed = clamp(this.speed + acceleration, -0.025, 0.025);
    const turn =
      Math.abs(error) < 0.00005 || Math.abs(this.speed) > Math.abs(error)
        ? error
        : this.speed;
    if (turn === error) this.speed = 0;
    const angle = turn === error ? target : base + turn;
    const next = clamp(angle + twist, -MAX_TILT, MAX_TILT);
    const pivot = m.fiber(this.index);
    const dx = x - this.x + m.offsetX(pivot.u, pivot.lift),
      dy = y - this.y + m.offsetY(pivot.u, pivot.lift);
    if (m.angle !== next) m.setAngle(next);
    this.x = x;
    this.y = y;
    this.twist = next - angle;
    return [
      dx - m.offsetX(pivot.u, pivot.lift),
      dy - m.offsetY(pivot.u, pivot.lift),
    ];
  }
}

// Resolve the coating in equal-area bands on a sphere around the point
// of first contact. The artwork stretches that sphere into a dipped tip.
// A band at angular distance theta ignites after the front has travelled
// that arc. The two decays model activation and depletion of one charge.
const bands = 128;
const arrival = Float32Array.from(
  { length: bands },
  (_, i) => (0.9 * Math.acos(1 - (2 * i + 1) / bands)) / Math.PI,
);
class HeadCoating {
  constructor(u, v, z) {
    const r = Math.hypot(u, v, z);
    this.u = u / r;
    this.v = v / r;
    this.z = z / r;
    this.flux = new Float32Array(bands);
    this.heat = new Float32Array(bands);
    this.light = new Float32Array(bands);
    this.meanLight = 0;
    this.spent = new Float32Array(bands);
    this.reacted = 0;
    this.gas = 0;
    this.center = 1;
    this.preheat = 0;
    this.coverage = 0;
  }
  // Dot product with the ignition axis selects the same material even
  // when the hand turns or the head curls up with the grain.
  band(u, v, z, roughness = 0) {
    const dot = this.u * u + this.v * v + this.z * z;
    return Math.min(
      bands - 1,
      Math.floor(bands * clamp(0.5 - 0.5 * dot + roughness)),
    );
  }
  // Equal-area bands let their mean conversion stand in for the
  // reacted volume. A fraction remains as porous solid. The extra
  // volume from hot gas vents even if the flame goes out early.
  get mass() {
    return 1 - 0.69 * this.reacted;
  }
  get scale() {
    return Math.cbrt(this.mass + 0.12 * this.reacted + 1.32 * this.gas);
  }
  vent() {
    this.gas *= 0.89;
    if (this.gas < 0.00001) this.gas = 0;
  }
  // Separate light from the surface reaction from the incandescence
  // of the hot grains it leaves behind. This heat estimate controls
  // appearance only. It cannot spend the charge twice or restart it.
  heatSurface(reacting, wind) {
    if (!reacting) this.flux.fill(0);
    const cooling = 0.115 + (0.09 * wind) / (wind + 12);
    let incoming = 0,
      sum = 0;
    for (let i = 0; i < bands; i++) {
      // Equal-area rings get narrower near the equator. Along a sphere
      // their common conductance scales with sin(theta) squared.
      const mu = 1 - (2 * (i + 1)) / bands;
      const h = this.heat[i],
        rate = this.flux[i];
      const outgoing =
        i + 1 < bands ? 0.18 * (1 - mu * mu) * (h - this.heat[i + 1]) : 0;
      const hot =
        h + incoming - outgoing + 0.21 * rate - h * (cooling + 0.05 * h * h);
      incoming = outgoing;
      this.heat[i] = hot;
      // The visible part of the cooling glow falls faster than heat.
      this.light[i] = 0.52 * rate + 0.48 * hot * hot;
      sum += this.light[i];
    }
    this.meanLight = sum / bands;
    if (!reacting && this.meanLight < 1e-8) {
      this.heat.fill(0);
      this.light.fill(0);
      this.meanLight = 0;
    }
  }
  advance(age, transferred, force) {
    const t = (age + 1.6) / (transferred ? 11 : 8);
    const strength = 1.66 * (transferred ? 0.57 : 0.8 + 0.34 * force);
    let total = 0,
      moment = 0,
      used = 0;
    for (let i = 0; i < bands; i++) {
      const a = Math.max(0, t - arrival[i]);
      const slow = Math.exp(-0.56 * a),
        fast = slow * Math.exp(-3.3 * a);
      const release = strength * (slow - fast);
      this.flux[i] = release;
      this.spent[i] = clamp(1 - slow - (0.56 * (slow - fast)) / 3.3);
      used += this.spent[i];
      total += release;
      moment += release * (1 - (2 * i + 1) / bands);
    }
    // Area of the spherical cap behind the advancing rim. Some of
    // this surface is still reacting, some has already burnt out.
    this.coverage = 0.5 - 0.5 * Math.cos(Math.PI * clamp(t / 0.9));
    const reacted = used / bands;
    this.gas += reacted - this.reacted;
    this.reacted = reacted;
    this.center = total ? moment / total : 0;
    const previous = this.output ?? 0;
    this.output = total / bands;
    this.bias = (this.output - previous) / (this.output + previous || 1);
    return this.output;
  }
  site(m) {
    const w = m.wood[0],
      cos = Math.cos(w.bend),
      sin = Math.sin(w.bend);
    const distance = this.center * this.scale;
    const a = 17 * this.u * distance,
      b = 11 * this.v * distance;
    const u = w.shrink + a * cos - b * sin,
      lift = w.lift - a * sin - b * cos;
    return { x: m.offsetX(u, lift), y: m.offsetY(u, lift), u, lift };
  }
}

function surfaceCell(x, y) {
  x = Math.round(x);
  y = Math.round(y);
  return x > 0 && x < W - 1 && y > 0 && y < H - 1 ? x + W * y : -1;
}

class Match {
  constructor(paper = new StrikingPaper()) {
    this.paper = paper;
    this.firstIntact = 0;
    this.setAngle(REST_ANGLE);
    this.state = "fresh";
    this.power = 0;
    this.age = 0;
    this.headUsed = false;
    this.headAge = Infinity;
    this.drift = 0;
    this.strikeSide = 1;
    this.rub = 0;
    this.flare = 0;
    this.force = 0;
    this.warming = 0;
    this.hotSide = this.hotY = 0;
    this.relit = false;
    this.transferred = false;
    this.cooling = [];
    // A partial dip primes the first few millimetres of the splint.
    // Paraffin is a share of the local fuel, never a second full load.
    this.wood = Array.from({ length: SPLINT_MM + 1 }, (_, i) => ({
      paraffin: i ? 0.19 * clamp((7 - i) / 3) : 0,
      heat: 0,
      dose: 0,
      rate: 0,
      face: 0,
      burning: false,
      smoldering: false,
      carbon: 0,
      oxidized: 0,
      residue: 0,
      fume: 0,
      ember: 0,
      airX: 0,
      airY: 0,
      fuel: 0.94 + 0.12 * Math.random(),
      curl: 0,
      turn: 0,
      bend: 0,
      lift: 0,
      shrink: 0,
    }));
    this.fires = [new BurnZone(this, 0)];
  }
  // A fractional station identifies the same fibres before and after
  // shrinkage. The grip and the combustion grid use the same geometry.
  fiber(index) {
    const i = Math.min(index | 0, this.wood.length - 2),
      a = this.wood[i],
      b = this.wood[i + 1],
      f = index - i;
    return {
      u: index * SPLINT_STEP + a.shrink + f * (b.shrink - a.shrink),
      lift: a.lift + f * (b.lift - a.lift),
    };
  }
  // Invert the shaft's projection along the local axis.
  station(u) {
    let i = 0;
    while (
      i < SPLINT_MM - 1 &&
      u > SPLINT_STEP * (i + 1) + this.wood[i + 1].shrink
    )
      i++;
    const a = this.wood[i].shrink,
      b = this.wood[i + 1].shrink;
    return Math.max(
      this.firstIntact,
      i + clamp((u - SPLINT_STEP * i - a) / (SPLINT_STEP + b - a)),
    );
  }
  setAngle(angle) {
    this.angle = clamp(angle, -MAX_TILT, MAX_TILT);
    this.ux = SHAFT_SCALE * Math.cos(this.angle);
    this.uy = SHAFT_SCALE * Math.sin(this.angle);
    // Pointer and keyboard pivots need the new positions before the
    // next gas tick, even when the wood is already bent.
    if (this.fires) for (const f of this.plumes) f.move(this, f.front);
  }
  // The leading flame guides handoffs. Cooling grids no longer
  // provide fuel or guide the match, but still carry heat and smoke.
  get plumes() {
    return this.cooling.length ? this.fires.concat(this.cooling) : this.fires;
  }
  get hotGas() {
    return (
      this.state === "lit" ||
      (this.state === "out" && this.plumes.some((f) => f.air.peakHeat > 0.2))
    );
  }
  get wind() {
    return this.fires[0].wind;
  }
  get attachment() {
    return this.fires[0].attachment;
  }
  get blowoff() {
    return this.fires[0].blowoff;
  }
  beginMotion() {
    for (const f of this.fires) f.motion = new HandMotion();
  }
  sampleMotion(dx, dy, du, dv, ms) {
    for (const f of this.fires)
      f.motion.sample(
        dx + f.u * du + f.lift * dv,
        dy + f.u * dv - f.lift * du,
        ms,
        this.headAge === 0 && !this.transferred,
      );
  }
  swipe(x, y, X, Y, ms) {
    if (this.state === "lit")
      for (const f of this.fires) f.swipe(x, y, X, Y, ms);
  }
  get air() {
    return this.fires[0].air;
  }
  get front() {
    return this.fires[0].front;
  }
  set front(i) {
    this.fires[0].move(this, i);
  }
  get frontX() {
    return this.fires[0].x;
  }
  get frontY() {
    return this.fires[0].y;
  }
  get headRadius() {
    return 13 * (this.coating?.scale ?? 1);
  }
  get coatingLoad() {
    // Nominal load in units of a fresh millimetre of splint.
    return this.firstIntact
      ? 0
      : 3 * (this.coating?.mass ?? (this.headUsed ? 0 : 1));
  }
  get canStrike() {
    return this.state !== "lit" && !this.headUsed && this.wood[0].fuel > 0.2;
  }
  // Stereo position follows emitted power, even with fires at both ends.
  get soundX() {
    let sum = 0;
    for (const f of this.fires) sum += f.x * f.power;
    return this.power > 0 ? sum / this.power : this.frontX;
  }
  // Local distance along the shaft and lift of the cooled, curled end.
  offsetX(u, lift = 0) {
    return this.ux * u + this.uy * lift;
  }
  offsetY(u, lift = 0) {
    return this.uy * u - this.ux * lift;
  }
  touchingStrip(x, y) {
    const head = this.wood[0];
    x += this.offsetX(head.shrink, head.lift);
    y += this.offsetY(head.shrink, head.lift);
    return (
      x >= strip.left &&
      x <= strip.right &&
      y > strip.top - contactRadius &&
      y < strip.bottom + contactRadius
    );
  }
  slide(x, y, X, Y, ms, at, pressure = 1) {
    if (!this.canStrike) return null;
    const head = this.wood[0];
    const dx = this.offsetX(head.shrink, head.lift),
      dy = this.offsetY(head.shrink, head.lift);
    x += dx;
    X += dx;
    y += dy;
    Y += dy;
    // Use pointer time when available. Render ticks between two events
    // must not cool the same interval twice or change the catch point.
    const prev = this.lastRub;
    const timed = Number.isFinite(at);
    const dt = Math.max(0, ms);
    const heat =
      timed && prev
        ? prev.heat * Math.exp(-coolingPerMs * Math.max(0, at - dt - prev.at))
        : this.rub;
    const pass = onStrip(x, y, X, Y, ms);
    if (!pass) {
      this.rub = heat * Math.exp(-coolingPerMs * dt);
    } else {
      const entry = (pass.from.x - x) / (X - x);
      pass.startMs = timed ? at - dt * (1 - entry) : 0;
      const yAt = (cx) => y + ((Y - y) * (cx - x)) / (X - x);
      this.rub = this.paper.rub(
        pass,
        yAt,
        heat * Math.exp(-coolingPerMs * dt * entry),
        clamp(pressure, 0.55, 1.35),
      );
      if (pass.catch) {
        this.catchHead(pass.speed, X - x, pass.catchGrip);
        // The head can leave the strip in the same sample in which it
        // caught. Preserve the remaining time and the unclipped motion.
        const remaining = clamp((X - pass.catch.x) / (X - x));
        const follow = (pass.follow = {
          dx: X - pass.catch.x,
          dy: (Y - y) * remaining,
          ms: dt * remaining,
        });
        if (remaining > 0)
          this.sampleMotion(follow.dx, follow.dy, 0, 0, follow.ms);
      } else
        this.rub *= Math.exp(-coolingPerMs * dt * ((X - pass.to.x) / (X - x)));
    }
    this.lastRub = timed ? { heat: this.rub, at } : null;
    return pass;
  }
  // Direct excitation for an ideal strip, used in isolated burn tests.
  strike(length, speed, direction = 1) {
    if (!this.canStrike) return;
    this.rub += length * clamp((speed - 65) / 300);
    if (this.rub >= catchHeat) this.catchHead(speed, direction, 1);
  }
  catchHead(speed, direction, grip) {
    this.strikeSide = Math.sign(direction);
    this.force = clamp((speed - 125) / 1250) * clamp(grip);
    // Only the contact patch has ignited. It supplies vapor as the
    // surface reaction spreads on subsequent ticks.
    this.igniteAt(0, false);
  }
  // Prefer the untouched coating, then the surviving fuel nearest the
  // last flame. This is only a target for the assisted handoff.
  get receivingEnd() {
    if (this.state === "lit") return -1;
    if (this.canStrike) return 0;
    let distance = Infinity,
      best = -1;
    for (let i = 0; i < this.wood.length; i++) {
      if (this.wood[i].fuel <= 0.2) continue;
      const d = Math.abs(this.front - i);
      if (d < distance) {
        distance = d;
        best = i;
      }
    }
    return best;
  }

  igniteAt(i, transferred) {
    this.support ??= i > SPLINT_MM / 2 ? 0 : SPLINT_MM;
    const head = !this.headUsed && i === 0;
    const w = this.wood[i];
    let zone;
    if (this.state !== "lit") {
      // Never drag residual gas from a spent patch to a new ignition.
      zone = this.state === "fresh" ? this.fires[0] : new BurnZone(this, i);
      zone.move(this, i);
      this.fires = [zone];
      this.state = "lit";
      this.age = 0;
      this.relit = !head;
      this.transferred = transferred;
    } else {
      zone = this.fires.find((f) => Math.abs(f.front - i) < 5);
      if (!zone) {
        zone = new BurnZone(this, i);
        this.fires.push(zone);
        this.fires.sort((a, b) => a.front - b.front);
        this.partition();
      }
    }
    if (head) {
      this.headUsed = true;
      this.headAge = 0;
      this.relit = false;
      this.transferred = transferred;
      // The striker touches the leading lower rim. Heat from another
      // flame arrives at the measured center of its contact patch.
      const a = transferred ? this.hotSide : this.strikeSide * 0.78;
      const b = transferred ? this.hotY + 0.23 : 0.58;
      const angle = this.angle + w.bend;
      this.coating = new HeadCoating(
        a * Math.cos(angle) + b * Math.sin(angle),
        b * Math.cos(angle) - a * Math.sin(angle),
        transferred ? 0.14 : -0.26,
      );
      this.coating.preheat = w.dose;
      this.flare = this.coating.advance(-1, transferred, this.force);
    }
    w.burning = true;
    w.smoldering = false;
    w.heat = 1;
    w.dose = 0;
    this.warming = 0;
    return zone;
  }

  warmHead(exposure, side, vertical, jet = 0) {
    const w = this.wood[0];
    this.hotSide += 0.21 * (side - this.hotSide);
    this.hotY += 0.21 * (vertical - this.hotY);
    w.dose = clamp(w.dose + exposure * (0.075 + 0.061 * jet));
    w.heat = Math.max(w.heat, w.dose * 0.74);
    this.warming = Math.max(this.warming, w.dose);
    return w.dose >= 1;
  }
  transferHead(exposure) {
    this.igniteAt(0, true);
    this.force = 0.32 * exposure;
    this.strikeSide = this.hotSide < 0 ? -1 : 1;
    return true;
  }
  warmWood(w, exposure, jet = 0) {
    w.dose = clamp(
      w.dose + exposure * (0.031 + 0.03 * jet) * (1 + w.heat * 0.58),
    );
    w.heat = Math.max(w.heat, w.dose * 0.51);
    this.warming = Math.max(this.warming, w.dose);
  }
  // A compact source without a gas grid. Project the heated patch onto
  // the real curved fibres and keep the same dose history as plume contact.
  receivePoint(dx, dy, rx, ry) {
    let best = 0,
      target = -1,
      side = 0;
    for (let i = this.firstIntact; i < this.wood.length; i++) {
      const w = this.wood[i];
      if (w.burning) continue;
      const u = i * SPLINT_STEP + w.shrink;
      const radius = i ? 6 : this.headRadius;
      const a = (dx - this.offsetX(u, w.lift)) / (rx + radius);
      const b = (dy - this.offsetY(u, w.lift)) / (ry + 0.74 * radius);
      const power = clamp((1 - a * a - b * b) * 1.32);
      if (!power) continue;
      if (w.fuel <= 0.025) {
        w.heat = clamp(w.heat + 0.04 * power * (1 - w.heat));
        this.warming = Math.max(this.warming, w.heat);
        continue;
      }
      if (i === 0 && !this.headUsed) this.warmHead(power, a, b);
      else this.warmWood(w, power);
      if (w.dose >= 1 && power > best) {
        target = i;
        best = power;
        side = a;
      }
    }
    return this.catchPatch(target, best, side);
  }
  // Sample the donor in its own coordinates, including the projected
  // blue jet. Contact time is stored on each piece of wood, so sweeping
  // across the shaft cannot pool many fleeting contacts into one catch.
  receive(source, x, y, sx = 1, sy = 1, depth = null) {
    // Fuel can stop before the final pocket of hot gas clears the wood.
    if (!source.hotGas) return false;
    const [, , field, , , , , reaction, , blue] = source.air.a;
    let target = -1,
      strongest = 0,
      side = 0,
      first = Infinity,
      last = -1;
    for (let i = this.firstIntact; i < this.wood.length; i++) {
      const w = this.wood[i];
      const d = i * SPLINT_STEP + w.shrink;
      // Compare height at the same table depth. A distant section of
      // wood may cross the plume on screen while lying on the table.
      const gap = depth ? depth.gap(i) : 0;
      const rx = x + this.offsetX(d, w.lift),
        ry = y + this.offsetY(d, w.lift) - (depth ? gap * depth.sine : 0);
      if (Math.abs(rx) > 154 * sx + 14 || ry > 19 || ry < -278 * sy) continue;
      const head = i === 0 && !this.headUsed;
      const size = i === 0 ? 5 * (this.headRadius / 13) : 2.5;
      // The same surface temperature used to cool the passing gas
      // limits heat uptake as the wood warms and the plume cools.
      const threshold = Math.max(0.32, 0.12 + 0.55 * w.heat);
      let sum = 0,
        moment = 0,
        vertical = 0,
        reacting = 0,
        peak = 0;
      for (let j = -2; j <= 2; j++)
        for (let k = -3; k <= 3; k++) {
          const gx = CX + (rx + size * k) / (CELL * sx),
            gy =
              CY +
              (ry + size * j * (source.air.jet ? Math.min(1, sy) : 1)) /
                (CELL * sy);
          if (gx < 1 || gy < 1 || gx >= W - 1 || gy >= H - 1) continue;
          const idx = (gx | 0) + (gy | 0) * W;
          const h = bilinear(field, idx, gx % 1, gy % 1);
          if (h <= threshold) continue;
          const contact = gap
            ? source.air.contactWeight(
                Math.round(gx) + Math.round(gy) * W,
                gap / (CELL * sx),
              )
            : 1;
          const t = clamp((h - threshold) * 1.7) * contact;
          if (t && source.air.jet)
            reacting +=
              t *
              (bilinear(reaction, idx, gx % 1, gy % 1) +
                bilinear(blue, idx, gx % 1, gy % 1));
          sum += t;
          moment += k * t;
          vertical += j * t;
          peak = Math.max(peak, t);
        }
      if (sum < 0.15) continue;
      first = Math.min(first, i);
      last = i;
      if (w.burning) continue;
      const exposure = clamp(0.38 * peak + (0.62 * sum) / 14);
      if (w.fuel <= 0.025) {
        // Spent char can still glow, but no longer feeds a gas flame.
        w.heat = clamp(w.heat + 0.04 * exposure * (1 - w.heat));
        this.warming = Math.max(this.warming, w.heat);
        continue;
      }
      if (i) {
        // Project the donor's hot patch onto the local face of the wood.
        const angle = this.angle + w.bend;
        const bias =
          (Math.sin(angle) * moment - Math.cos(angle) * vertical) / (2 * sum);
        w.face += 0.21 * (clamp(bias, -1, 1) - w.face);
      }
      // The jet's extra heating depends on the reacting part of
      // the stream at this station. Hot products still warm the wood
      // after combustion ends, even if the valve is already shut.
      const jet = clamp(reacting / (0.12 * sum));
      if (head) {
        this.warmHead(exposure, moment / (3 * sum), vertical / (2 * sum), jet);
      } else {
        this.warmWood(w, exposure, jet);
      }
      if (w.dose >= 1 && exposure > strongest) {
        target = i;
        strongest = exposure;
        side = moment / (3 * sum);
      }
    }
    if (last >= 0) source.air.deflect(this, x, y, sx, sy, first, last, depth);
    return this.catchPatch(target, strongest, side);
  }
  catchPatch(target, strongest, side) {
    if (target < 0) return false;
    if (target === 0 && !this.headUsed) return this.transferHead(strongest);
    const zone = this.igniteAt(target, true);
    const wood = this.wood[target],
      u = SPLINT_STEP * target + wood.shrink;
    zone.air.emit(
      CX + (this.offsetX(u, wood.lift) - zone.x) / CELL + side * 4,
      CY + (this.offsetY(u, wood.lift) - zone.y) / CELL - 2,
      4,
      0.81,
      0.12,
      0,
      0,
    );
    // Nearby fibres catching together are one audible event.
    return zone.power === 0;
  }

  // Integrate the contracted lengths and permanent curvature outward
  // from the held fibres. Retain the tangent at the grip, even after a
  // change of hands. Either end can now shorten without moving the other.
  bendWood(grip = this.support ?? SPLINT_MM) {
    const anchor = clamp(Math.round(grip), this.firstIntact, SPLINT_MM);
    const pivot = this.wood[anchor];
    for (const direction of [-1, 1]) {
      let previous = pivot;
      let spent = clamp((0.27 - pivot.fuel) / 0.26);
      for (
        let i = anchor + direction;
        i >= this.firstIntact && i <= SPLINT_MM;
        i += direction
      ) {
        const w = this.wood[i];
        const loss = clamp((0.27 - w.fuel) / 0.26);
        const curvature = 0.5 * (spent * previous.curl + loss * w.curl);
        w.turn = previous.turn - direction * curvature;
        w.bend = clamp(w.turn, -0.29, 0.29);
        const angle = 0.5 * (previous.bend + w.bend);
        const length = SPLINT_STEP - 0.135 * (spent + loss);
        w.lift = previous.lift - direction * length * Math.sin(angle);
        w.shrink =
          previous.shrink -
          direction * (SPLINT_STEP - length * Math.cos(angle));
        previous = w;
        spent = loss;
      }
    }
  }
  // Sample both faces in the room's upright gas field. The hot stream
  // can reach cold wood ahead of the burn, including when a draft bends
  // it back over the stick. Sample before injecting this tick's vapor.
  heatWood(f = this.fires[0]) {
    for (let i = Math.max(f.first, this.firstIntact); i <= f.last; i++) {
      const w = this.wood[i];
      const d = SPLINT_STEP * i + w.shrink - f.u;
      const x = CX + this.offsetX(d, w.lift - f.lift) / CELL;
      const y = CY + this.offsetY(d, w.lift - f.lift) / CELL;
      const surface = 0.12 + 0.55 * w.heat;
      const exposure = 1 / (1 + (d / 22) ** 2);
      // The normal follows the local bend, including a turned-up tail.
      const cos = Math.cos(w.bend),
        sin = Math.sin(w.bend);
      const nx = 3 * (this.uy * cos + this.ux * sin),
        ny = 3 * (this.ux * cos - this.uy * sin);
      const upper = f.air.contactHeat(x + nx, y - ny, surface, exposure);
      const lower = f.air.contactHeat(x - nx, y + ny, surface, exposure);
      // Wood has a larger effective heat capacity than a gas cell.
      w.heat = clamp(w.heat + 0.0095 * (upper + lower));
      // Heat diffuses around the splint. The difference between the two
      // sides persists briefly after a turn, even in the sheltered wake.
      const bias = (upper - lower) / (0.06 + upper + lower);
      w.face += 0.12 * (bias - w.face);
      // Buoyant heating usually favors the upper face, but sustained
      // exposure on the underside can overcome that bias.
      if (w.rate > 0)
        w.curl += w.rate * (0.000048 + 0.00024 * clamp(upper - lower, -1, 1));
    }
  }
  // Reduce the hot lower plume to a few emitting patches, near to far.
  // Measuring gas in room coordinates lets a bent flame heat the shaft
  // differently from an upright flame at the same position on the wood.
  warmByRadiation(f) {
    const [, , heat, , , , soot, reaction] = f.air.a;
    let edge = CY + 6;
    for (const depth of [6, 18, 48]) {
      // Relative emission in solver units, independent of display exposure.
      let emission = 0,
        sx = 0,
        sy = 0;
      for (let y = CY - depth; y < edge; y += 2) {
        for (let x = CX - 40; x <= CX + 40; x += 2) {
          const k = y * W + x;
          if (heat[k] < 0.28) continue;
          const t = Math.min(1.2, heat[k]);
          const q =
            (0.62 * clamp(soot[k] * 4) + 0.38 * clamp(reaction[k] * 15)) *
            t ** 4;
          emission += q;
          sx += x * q;
          sy += y * q;
        }
      }
      edge = CY - depth;
      if (emission < 0.0001) continue;
      const sourceX = (sx / emission - CX) * CELL,
        sourceY = (sy / emission - CY) * CELL;
      // Limit feedback as more soot fills the same projected patch.
      const coupling = (0.04 * emission) / (emission + 14);
      for (let i = Math.max(f.first, this.firstIntact); i <= f.last; i++) {
        const w = this.wood[i];
        const d = SPLINT_STEP * i + w.shrink - f.u,
          lift = w.lift - f.lift;
        const a = sourceX - this.offsetX(d, lift),
          b = sourceY - this.offsetY(d, lift);
        // Project the face toward the source. A finite emitter radius
        // keeps the inverse-square term bounded inside a flame.
        const rr = a * a + b * b + (1.125 * SPLINT_STEP) ** 2;
        const cosine =
          Math.abs(this.ux * b - this.uy * a) / (SHAFT_SCALE * Math.sqrt(rr));
        w.heat = clamp(
          w.heat +
            (coupling * cosine * (1 - w.heat) * (1.5 * SPLINT_STEP) ** 2) / rr,
        );
      }
    }
  }
  // Only adjacent flaming fibres can propagate a surface flame.
  // Conductivity drops in spent char. Separate sources can still
  // ignite intact wood on its far side by direct contact.
  spread(lit) {
    let region = 0;
    let incoming = 0,
      previousBurning = false,
      sum = 0;
    for (let i = this.firstIntact; i < this.wood.length; i++) {
      const w = this.wood[i],
        next = this.wood[i + 1];
      const h = w.heat,
        wasBurning = w.burning;
      // Exchange heat once per interface, using the less conductive
      // side. At 60 Hz and 1 mm spacing, the effective axial diffusivity
      // for fresh wood here is 0.27 mm²/s.
      const outgoing = next
        ? (0.27 / 60) *
          clamp(0.12 + 4 * Math.min(w.fuel, next.fuel)) *
          (h - next.heat)
        : 0;
      const flux = incoming - outgoing;
      incoming = outgoing;
      while (i > this.fires[region].last) region++;
      const attachment = this.fires[region].attachment;
      const connected = wasBurning || previousBurning || next?.burning;
      previousBurning = wasBurning;
      // The dip gives off combustible vapor before the wood is hot enough.
      const primer = clamp(w.paraffin * 20);
      // The contact patch feeds the pilot. The wood under the dip
      // starts venting over a larger area as the reaction passes.
      const exposed =
        i || !this.coating || this.relit
          ? 1
          : 0.065 + 0.935 * this.coating.coverage;
      const rate =
        lit && attachment > 0 && connected && w.fuel > 0.015
          ? clamp((h - (0.31 - 0.07 * primer)) * 3.5) *
            exposed *
            Math.min(w.fuel / 0.305, 1) *
            (0.55 + 0.45 * attachment)
          : 0;
      const spent = rate * (i ? 0.009 : 0.016);
      // Divide the consumed mass between volatile products and a
      // carbonaceous residue. The wax primer supplies no solid char.
      const wax = Math.min(w.paraffin, spent);
      w.paraffin -= wax;
      w.carbon += (spent - wax) * (i ? 0.15 : 0.04);
      w.residue += (spent - wax) * 0.12 + wax * 0.055;
      // Products venting through an attached flame burn off. When local
      // vapor production stops, hot residue can smolder independently,
      // even as a neighbouring section continues to feed the flame.
      if (rate) w.residue *= 1 - 0.021 * h * h;
      w.fuel = Math.max(0, w.fuel - spent);
      w.smoldering = !rate && h >= 0.01 && (w.residue > 0 || w.carbon > 0);
      w.heat = clamp(
        h + flux + rate * 0.036 - h * (lit && !w.smoldering ? 0.0078 : 0.019),
      );
      w.rate = rate;
      w.burning = rate > 0;
      if (w.burning) w.dose = 0;
      sum += rate;
    }
    if (this.wood[0].burning && !this.headUsed) {
      // A backwards burn first reaches the coating where it meets the wood.
      this.coating = new HeadCoating(1, 0, 0);
      this.headUsed = true;
      this.headAge = 0;
      this.transferred = true;
      this.relit = false;
    }
    return sum;
  }

  takeChar(index, share) {
    const w = this.wood[index];
    const cell = new CharCell(
      w,
      share,
      8 * index + w.shrink,
      -w.lift,
      share < 1 ? 3 : index ? 5 : 9,
    );
    w.carbon -= cell.carbon;
    w.residue -= cell.residue;
    w.oxidized -= cell.oxidized;
    w.ember *= 1 - share;
    return cell;
  }
  // The gas flame and the solid char are separate reactions. A little
  // oxygen can sustain a brief glow in the porous surface. A strong
  // draft both renews the air and takes heat away from the splint.
  static coolSurface(w, oxygen, speed, exposed = 1, mass = 1) {
    const h = w.heat;
    const ventilation = clamp(speed / 3.6);
    const cooling = 0.023 * clamp(speed / 16) ** 1.5;
    const reactive = clamp((h - 0.39) * 1.72) ** 1.55;
    const oxidized = Math.min(
      w.carbon,
      0.00205 *
        mass *
        clamp(w.carbon / (mass * 0.064)) *
        reactive *
        exposed *
        oxygen *
        (1 + 0.85 * ventilation),
    );
    w.carbon -= oxidized;
    w.oxidized += oxidized;
    // The surface loses its visible glow well before the wood is cold.
    const heat = clamp(h + (oxidized * 5.2) / mass - exposed * cooling * h);
    w.ember = clamp((heat - 0.37) * 2) * (oxidized / (mass * 0.00205));
    if (w.burning) {
      w.heat = heat;
      return oxidized;
    }
    // Trapped volatile products escape as the match cools. A preheated
    // but unburned station has no such store to supply a trail.
    const release =
      w.residue * (0.025 + 0.009 * ventilation) * clamp((heat - 0.135) * 1.65);
    w.residue -= release;
    w.fume = release;
    w.heat = clamp(heat - (0.54 * release) / mass);
    return oxidized;
  }

  afterglow(lit, dx, dy, du, dv) {
    const plumes = this.plumes;
    for (let i = 0; i < this.wood.length; i++) {
      const w = this.wood[i];
      w.ember = w.fume = 0;
      if (w.heat < 0.01 || !(w.residue || w.carbon)) continue;
      // The outward stream of vapor shields the surface from air. More
      // oxygen can reach the carbon as that stream dwindles.
      const exposed = lit ? clamp(1 - w.rate / 0.2) ** 2 : 1;
      if (!exposed) continue;
      const u = i * SPLINT_STEP + w.shrink;
      let f = plumes[0];
      for (let j = 1; j < plumes.length; j++) {
        if (Math.abs(plumes[j].u - u) < Math.abs(f.u - u)) f = plumes[j];
      }
      // Before advection the gas is still at the previous pose. Read
      // oxygen just outside each face, including on a bent or tilted stick.
      const along = u - f.u,
        lift = w.lift - f.lift;
      const x = CX + ((this.ux - du) * along + (this.uy - dv) * lift) / CELL;
      const y = CY + ((this.uy - dv) * along - (this.ux - du) * lift) / CELL;
      const angle = Math.atan2(this.uy - dv, this.ux - du) + w.bend;
      const nx = 4 * Math.sin(angle),
        ny = 4 * Math.cos(angle);
      const deficit = f.air.a[4];
      const top = surfaceCell(x + nx, y - ny),
        bottom = surfaceCell(x - nx, y + ny);
      const a = top < 0 ? 1 : clamp(1 - deficit[top]);
      const b = bottom < 0 ? 1 : clamp(1 - deficit[bottom]);
      const vx = dx + u * du + w.lift * dv - w.airX;
      const vy = dy + u * dv - w.lift * du - w.airY;
      const consumed = Match.coolSurface(
        w,
        (a + b) * 0.5,
        Math.hypot(vx, vy),
        exposed,
        1 - (w.chipped || 0),
      );
      if (consumed > 0) {
        const use = (16 * consumed) / (a + b);
        if (top >= 0) deficit[top] = clamp(deficit[top] + a * use);
        if (bottom >= 0) deficit[bottom] = clamp(deficit[bottom] + b * use);
      }
      // Deposit in just one grid, even where a detached plume overlaps
      // the one still burning. Tracers carry smoke beyond its boundary.
      if (w.fume && surfaceCell(x, y) >= 0)
        f.air.emit(x, y, 3, 0.19 * w.heat, 0, 140 * w.fume, this.drift * 1.8);
    }
  }
  sampleDraft(flow, x, y) {
    for (let i = 0; i < this.wood.length; i++) {
      const w = this.wood[i];
      if (w.heat < 0.01 || !(w.residue || w.carbon)) continue;
      const u = i * SPLINT_STEP + w.shrink;
      const sx = x + this.offsetX(u, w.lift),
        sy = y + this.offsetY(u, w.lift);
      w.airX = flow.sample(flow.u, sx, sy);
      w.airY = flow.sample(flow.v, sx, sy);
    }
  }

  // Split across a gap in gas production. Retain the closest existing
  // flow field on each side. Partition the wood once so no cell supplies
  // vapour twice, including when two approaching fronts meet.
  trackFires() {
    const next = [];
    let last = -Infinity,
      sum = 0,
      moment = 0;
    const finish = () => {
      if (!sum) return;
      const index = moment / sum;
      let zone,
        min = 9;
      for (const old of this.fires) {
        if (!old.attachment) continue;
        const d = Math.abs(index - old.front);
        if (d < min && !next.includes(old)) {
          zone = old;
          min = d;
        }
      }
      if (!zone) zone = new BurnZone(this, index);
      zone.target = index;
      next.push(zone);
      sum = moment = 0;
    };
    // A few hot fibres between two sources do not make them one jet.
    // Let existing roots keep feeding their own gas until their cores
    // overlap. A wider cold gap still divides a single flame as before.
    let region = 0;
    for (let i = 0; i < this.wood.length; i++) {
      const rate = this.wood[i].rate;
      if (!rate) continue;
      while (i > this.fires[region].last) {
        const left = this.fires[region++],
          right = this.fires[region];
        if (
          left.attachment &&
          right.attachment &&
          right.front - left.front > 3.5
        )
          finish();
      }
      if (i - last > 4) finish();
      sum += rate;
      moment += rate * i;
      last = i;
    }
    finish();
    // A change in the number of fuel sources cannot erase gas already
    // in flight. Keep each abandoned window at its old station while its
    // remaining vapor burns out and the hot products rise away.
    for (const old of this.fires) {
      if (next.includes(old)) continue;
      old.remaining = old.attachment ? 36 : 24;
      this.cooling.push(old);
    }
    this.fires = next;
    this.partition();
  }
  partition() {
    let prior;
    for (const f of this.fires) {
      if (prior) {
        prior.last = Math.floor(
          ((prior.target ?? prior.front) + (f.target ?? f.front)) / 2,
        );
        f.first = prior.last + 1;
      } else f.first = 0;
      f.last = this.wood.length - 1;
      prior = f;
    }
  }
  tick(dx = 0, dy = 0, handWind, du = 0, dv = 0, grip) {
    this.warming = 0;
    this.detached = null;
    for (let i = 0; i < this.wood.length; i++) {
      const w = this.wood[i];
      if (this.state !== "lit") w.face *= 0.88;
      if (!w.dose) continue;
      w.dose *= i === 0 ? 0.969 : 0.985;
      if (w.dose < 0.001) w.dose = 0;
      this.warming = Math.max(this.warming, w.dose);
      if (this.state === "fresh") w.heat = w.dose * (i === 0 ? 0.74 : 0.51);
    }
    if (!this.wood[0].dose && !this.headUsed) this.hotSide = this.hotY = 0;
    if (this.canStrike) this.rub *= Math.exp(-coolingPerMs * (1000 / 60));
    if (this.state === "fresh") return;
    for (const f of this.fires) {
      f.sampleWind(
        dx + f.u * du + f.lift * dv,
        dy + f.u * dv - f.lift * du,
        handWind,
      );
      if (this.state === "lit") {
        f.holdFlame(this);
        if (!f.attachment && (!this.detached || f.wind > this.detached.wind))
          this.detached = f;
      }
    }
    let lit = this.state === "lit";

    this.drift = 0.88 * this.drift + 0.13 * (Math.random() - 0.5);
    const sum = this.spread(lit);
    if (lit && sum < 0.02) {
      this.state = "out";
      lit = false;
    }
    if (lit) this.trackFires();
    this.afterglow(lit, dx, dy, du, dv);
    this.bendWood(grip);
    this.power = 0;
    // Advance the coating only once, even if several regions burn.
    this.coating?.vent();
    this.flare =
      lit &&
      this.wood[0].burning &&
      this.coating &&
      !this.relit &&
      this.headAge < 68
        ? this.coating.advance(this.headAge, this.transferred, this.force)
        : 0;
    if (this.coating && (this.flare || this.coating.meanLight)) {
      const head = this.wood[0],
        zone = this.fires[0];
      // A gust measured at the flame only acts here while the flame
      // is still at the head. A turn can move a distant end much faster.
      const speed =
        zone.front < 3
          ? zone.wind
          : Math.hypot(
              dx + head.shrink * du + head.lift * dv - head.airX,
              dy + head.shrink * dv - head.lift * du - head.airY,
            );
      this.coating.heatSurface(this.flare > 0, speed);
    }
    for (const f of this.plumes) {
      this.stepZone(f, lit && !f.remaining, dx, dy, du, dv);
      f.blowoff *= 0.81;
      if (f.blowoff < 0.01) f.blowoff = 0;
    }
    if (this.cooling.length)
      this.cooling = this.cooling.filter((f) => --f.remaining > 0);
    this.age++;
    this.headAge++;
  }
  stepZone(f, lit, headX, headY, du, dv) {
    const air = f.air;
    const oldU = f.u,
      oldLift = f.lift;
    const dx = headX + oldU * du + oldLift * dv;
    const dy = headY + oldU * dv - oldLift * du;
    f.move(this, lit ? f.target : f.front);
    if (lit) air.dragRoot(dx / CELL, dy / CELL, f.attachment);
    if (lit || f.blowoff) air.mixWake(f.wind, f.blowoff);
    f.gust.advect(air);
    air.step(
      (dx + this.offsetX(f.u - oldU, f.lift - oldLift)) / CELL,
      (dy + this.offsetY(f.u - oldU, f.lift - oldLift)) / CELL,
      lit ? clamp(f.power * 1.65 + (f.first === 0 ? this.flare : 0), 0, 1.65) * f.attachment : 0,
    );
    if (lit) {
      this.heatWood(f);
      this.warmByRadiation(f);
    }
    f.power = 0;
    if (!lit) return;
    // Keep the vapor on the reacting shell as the gas grid begins
    // tracking the wood behind it.
    if (f.first === 0 && this.flare > 0.01) {
      const site = this.coating.site(this);
      const pulse = this.flare;
      const vx = (headX + site.u * du + site.lift * dv) / CELL;
      const vy = (headY + site.u * dv - site.lift * du) / CELL;
      air.emit(
        CX + (site.x - f.x) / CELL,
        CY - 6 + (site.y - f.y) / CELL,
        6 + 4.5 * pulse,
        // Even a small patch can release hot gas. Let temperature
        // rise faster than the total vapor production at first.
        0.54 + 0.45 * Math.sqrt(pulse),
        0.19 * pulse,
        0.009 * pulse,
        this.drift + this.strikeSide * 0.08 * pulse,
        clamp(vx, -5, 5),
        clamp(vy, -5, 5) - (this.transferred ? 5 : 13) * pulse,
        { dx: vx, dy: vy, bias: this.coating.bias, coating: true },
      );
    }
    for (let i = Math.max(f.first, this.firstIntact); i <= f.last; i++) {
      const w = this.wood[i];
      const d = SPLINT_STEP * i + w.shrink - f.u;
      const x = CX + this.offsetX(d, w.lift - f.lift) / CELL;
      const y = CY + this.offsetY(d, w.lift - f.lift) / CELL;
      if (w.heat < 0.01 || x < 1 || x >= W - 1 || y < 1 || y >= H - 1) continue;
      const head = i === 0 && !this.relit;
      const strength =
        w.rate *
        (head
          ? 0.31 +
            (this.transferred ? 0.25 : 0.6) * Math.exp(-this.headAge / 13)
          : 0.156 + 0.07 * clamp(w.paraffin * 20));
      this.power += strength;
      f.power += strength;
      if (!strength) continue;
      // One projected source per cross section. Its centroid shifts
      // toward the hotter face, then rises a short distance in room air.
      const offset = i ? 3 * w.face : 0;
      const along = offset * Math.sin(w.bend);
      const across = offset * Math.cos(w.bend);
      const centerX = x + this.offsetX(along, across);
      const centerY = y + this.offsetY(along, across) - (i ? 1 : 5);
      // Follow the actual emitting fibres through a turn. The gas grid
      // tracks one point, but the two sides of a pivot move oppositely.
      const u = SPLINT_STEP * i + w.shrink + CELL * along;
      const lift = w.lift + CELL * across;
      const vx = headX + u * du + lift * dv;
      const vy = headY + u * dv - lift * du;
      const kick = head ? (this.transferred ? 0.33 : 1) : 0;
      air.emit(
        centerX + kick * this.strikeSide * 5 * Math.exp(-this.headAge / 12),
        centerY,
        !head ? 8 : 10 - 6 * Math.exp(-this.headAge / 10),
        0.49 * w.heat,
        strength * (i ? 0.429 : 0.47),
        0,
        this.drift +
          kick * this.strikeSide * 0.56 * Math.exp(-this.headAge / 15),
        clamp(vx / CELL, -5, 5),
        clamp(vy / CELL, -5, 5) - kick * 4.2 * Math.exp(-this.headAge / 52),
        { dx: vx / CELL, dy: vy / CELL },
      );
    }
  }
}

// Each detached section carries its own carbon and condensable products.
// Mass is in fractions of a millimetre of splint. Heat is intensive, so
// sharing a hot section divides its thermal capacity, not its temperature.
class CharCell {
  constructor(source, mass, dx, dy, radius) {
    this.mass = mass;
    this.dx = dx;
    this.dy = dy;
    this.radius = radius;
    this.heat = source.heat;
    this.ember = source.ember;
    this.carbon = source.carbon * mass;
    this.residue = source.residue * mass;
    this.oxidized = source.oxidized * mass;
    this.fume = 0;
    this.smoke = 0;
  }
  split(fraction) {
    const part = new CharCell(this, fraction, 0, 0, 1.5);
    part.mass = this.mass * fraction;
    this.mass -= part.mass;
    this.carbon -= part.carbon;
    this.residue -= part.residue;
    this.oxidized -= part.oxidized;
    return part;
  }
  step(speed, contact = 0) {
    // A small flake has more exposed area for its mass. Contact with
    // the table adds a heat sink and shelters part of the carbon.
    const area = Math.min(6, 1 / Math.cbrt(this.mass));
    const conduction = 0.0014 * contact * area;
    const deposited = this.mass * this.heat * conduction;
    this.heat *= 1 - 0.0028 * area - conduction;
    this.ember = this.fume = 0;
    if (this.heat < 0.02) {
      this.heat = 0;
      return deposited;
    }
    Match.coolSurface(this, 1 - 0.15 * contact, speed, 1, this.mass);
    // Pool sub-pixel releases until the room can transport a tracer.
    this.smoke += 515 * this.fume;
    return deposited;
  }
  // Select a single receiving patch for this cell. A projected crossing
  // at the wrong height or a brief touch cannot flash the whole match.
  touch(m, nodes) {
    if (m.state === "lit" || this.heat <= 0.46 || this.carbon < 0.001)
      return false;
    let best = 0,
      station = -1,
      side = 0,
      vertical = 0;
    for (let i = m.firstIntact; i < m.wood.length; i++) {
      const w = m.wood[i];
      if (w.fuel <= 0.2) continue;
      const head = i === 0 && !m.headUsed;
      // The dipped coating projects beyond the sides of the shaft.
      const reach = this.radius + (head ? m.headRadius + 2.8 : 6.4);
      const t = ((i - m.firstIntact) * 10) / (40 - m.firstIntact),
        k = Math.min(9, Math.floor(t));
      const a = nodes[k],
        b = nodes[k + 1],
        f = t - k;
      const dx = this.x - a.x - (b.x - a.x) * f;
      if (Math.abs(dx) > reach + 2) continue;
      const dy = this.ground - a.y - (b.y - a.y) * f;
      const dz = this.z - a.z - (b.z - a.z) * f;
      const distance = Math.hypot(dx, dy, dz);
      const contact = clamp((reach + 2 - distance) / 4);
      const score = contact * (head ? 1.5 : 1);
      if (score > best) {
        best = score;
        station = i;
        side = dx / reach;
        vertical = (this.y - a.screenY - (b.screenY - a.screenY) * f) / reach;
      }
    }
    if (station < 0) return false;
    const head = !station && !m.headUsed,
      w = m.wood[station];
    const intensity =
      clamp((this.heat - 0.46) * 3.2) *
      clamp(this.carbon / 0.005) *
      clamp(this.mass / 0.32);
    const exposure = clamp(best) * intensity;
    const previous = w.dose;
    let caught = false;
    if (head) {
      if (m.warmHead(exposure, side, vertical)) {
        caught = m.transferHead(exposure);
        m.emberPickup = true;
      }
    } else {
      w.dose = clamp(w.dose + 0.024 * exposure);
      w.heat = Math.max(w.heat, w.dose * 0.51);
      m.warming = Math.max(m.warming, w.dose);
      if (w.dose >= 1) {
        m.igniteAt(station, true);
        caught = true;
      }
    }
    this.heat = Math.max(
      0,
      this.heat - (0.048 * ((caught ? 1 : w.dose) - previous)) / this.mass,
    );
    return caught;
  }
}

// Positions are in scene units, velocities in scene units per 60 Hz tick.
// Tracers follow the hot grid near the match and carry momentum beyond it.
class RoomSmoke {
  constructor() {
    this.puffs = [];
  }

  step(match, x, y, dx, dy, du = 0, dv = 0, flow, fields) {
    fields ??= match.plumes.map((f) => ({
      air: f.air,
      x: x + f.x,
      y: y + f.y,
      owner: this,
    }));
    this.transport(fields, flow);
    this.fromMatch(match, x, y, dx, dy, du, dv);
  }
  // Multiple sticks contribute to a single cloud. Transport the room
  // once per tick, then deposit smoke along each moving piece of wood.
  fromMatch(match, x, y, dx, dy, du = 0, dv = 0) {
    for (let i = 0; i < match.wood.length; i++) {
      const w = match.wood[i];
      const d = SPLINT_STEP * i + w.shrink;
      const lit = match.state === "lit" && !w.smoldering;
      const mass = lit ? w.rate * 0.11 : 515 * w.fume;
      this.release(
        x + match.offsetX(d, w.lift),
        y + match.offsetY(d, w.lift),
        dx + d * du + w.lift * dv,
        dy + d * dv - w.lift * du,
        w.heat,
        match.drift,
        mass,
        lit,
      );
    }
  }
  // Evolve the cross-section in the local velocity gradient. A constant
  // breeze translates it unchanged, strain stretches it, and rotation
  // turns an already stretched wisp. Ignore divergence here since the
  // renderer handles expansion and dilution separately.
  deform(
    p,
    u,
    v,
    width,
    j,
    a,
    b,
    weight,
    aspect = 1,
    stretch = p.stretch,
    shear = p.shear,
  ) {
    const top = j + width;
    const ux = (1 - b) * (u[j + 1] - u[j]) + b * (u[top + 1] - u[top]);
    const uy = (1 - a) * (u[top] - u[j]) + a * (u[top + 1] - u[j + 1]);
    const vx = (1 - b) * (v[j + 1] - v[j]) + b * (v[top + 1] - v[top]);
    const vy = (1 - a) * (v[top] - v[j]) + a * (v[top + 1] - v[j + 1]);
    const spin = vx / aspect - uy * aspect;
    p.stretch += weight * (ux - vy - spin * shear);
    p.shear += weight * (uy * aspect + vx / aspect + spin * stretch);
  }
  // Sample all projected gas grids at the same room point. A fresh
  // trail starts in its own wake. Hot gas can entrain an older wisp
  // from any source, including a match that has since been replaced.
  nearFire(p, x, y, fields) {
    let weight = 0,
      mix = 0,
      u = 0,
      v = 0,
      loss = 0,
      ambient = 0;
    const stretch = p.stretch,
      shear = p.shear;
    for (const field of fields) {
      const { air, sx = 1, sy = 1 } = field;
      const gx = CX + (x - field.x) / (CELL * sx);
      if (gx <= 1 || gx >= W - 2) continue;
      const gy = CY + (y - field.y) / (CELL * sy);
      if (gy <= 1 || gy >= H - 2) continue;
      const edge = Math.min(gx, gy, W - 1 - gx, H - 1 - gy);
      const j = (gx | 0) + W * (gy | 0),
        a = gx - (gx | 0),
        b = gy - (gy | 0);
      const [vx, vy, heat, , deficit] = air.a;
      const fade = clamp((edge - 1) / 24);
      const temperature = bilinear(heat, j, a, b);
      const wake = field.owner === this ? clamp(1 - p.age / 115) : 0;
      const strength = fade * Math.max(wake, clamp(temperature * 2.5));
      if (strength <= 0) continue;
      // Cap momentum exchange at one plume's strength even where two
      // grids cover the same gas. Blend shear in the same coordinates.
      const w = strength * (0.08 + temperature);
      weight += w;
      mix = Math.max(mix, 0.22 * strength);
      u += w * sx * bilinear(vx, j, a, b);
      v += w * sy * bilinear(vy, j, a, b);
      this.deform(p, vx, vy, W, j, a, b, w, sx / sy, stretch, shear);
      ambient = Math.max(ambient, fade * temperature);
      // These tracers represent the visible fraction of the products.
      // Follow soot oxidation in the gas. Condensable vapor burns away
      // faster than soot. A depleted core leaves more of either intact.
      if (temperature > 0.25) {
        const oxygen = clamp(1 - bilinear(deficit, j, a, b));
        const rate = p.lit ? 0.067 : 0.26;
        loss = Math.max(
          loss,
          fade * rate * oxygen * clamp((temperature - 0.25) * 1.6),
        );
      }
    }
    if (!weight) return 0;
    p.heat = Math.max(p.heat, ambient);
    p.u += ((CELL * u) / weight - p.u) * mix;
    p.v += ((CELL * v) / weight - p.v) * mix;
    p.stretch = stretch + ((p.stretch - stretch) * mix) / weight;
    p.shear = shear + ((p.shear - shear) * mix) / weight;
    p.mass *= 1 - loss;
    return ambient;
  }
  // A hot carrier can keep rising after the fine droplets have cooled.
  // Keep this exchange separate from bulk buoyancy and from combustion,
  // which can actually remove material. A gust mixing in cold air or a
  // second flame passing through the trail changes the local equilibrium.
  condense(p, ambient) {
    const temperature = p.temperature ?? p.heat;
    const mixing =
      0.22 + 0.09 * Math.min(1, Math.abs(p.stretch) + Math.abs(p.shear));
    p.temperature = temperature + (ambient - temperature) * mixing;
    const cool = clamp((0.49 - p.temperature) / 0.32);
    const equilibrium = cool * cool * (3 - 2 * cool);
    const liquid = p.condensed ?? 0;
    p.condensed =
      liquid + (equilibrium - liquid) * (liquid < equilibrium ? 0.28 : 0.53);
  }
  transport(fields, flow, ox = 0, oy = 0) {
    let live = 0;
    for (const p of this.puffs) {
      p.age++;
      if (p.age >= p.life) continue;
      // Once the projected density falls below a display sample, the
      // oldest diluted parcels no longer need individual trajectories.
      if (this.coarse && p.age > 105) {
        const area = 6 + 0.155 * p.age + 0.0016 * p.age ** 2;
        if (p.mass * (1 - p.age / p.life) ** 1.6 < 0.0001 * area) continue;
      }
      p.stretch = 0.935 * (p.stretch ?? 0);
      p.shear = 0.935 * (p.shear ?? 0);
      p.heat *= 0.985;
      p.u *= 0.986;
      p.v = p.v * 0.985 - 0.042 * p.heat;
      const ambient = fields.length
        ? this.nearFire(p, p.x + ox, p.y + oy, fields)
        : 0;
      if (!p.lit) this.condense(p, ambient);
      if (p.mass < 0.00001) continue;
      this.puffs[live++] = p;
      // Local residual velocity decays. The surrounding air can still
      // carry a cool wisp, including after its match has been replaced.
      if (flow) {
        const x = p.x + ox,
          y = p.y + oy;
        const a = (x - flow.left) / flow.cell,
          b = (y - flow.top) / flow.cell;
        if (a >= 0 && b >= 0 && a < flow.width - 1 && b < flow.height - 1) {
          this.deform(
            p,
            flow.u,
            flow.v,
            flow.width,
            Math.floor(a) + Math.floor(b) * flow.width,
            a - (a | 0),
            b - (b | 0),
            1 / flow.cell,
          );
        }
        p.x += flow.sample(flow.u, x, y);
        p.y += flow.sample(flow.v, x, y);
      }
      // Cap the aspect ratio to keep a thin wisp resolved on the grid.
      const strain = p.stretch ** 2 + p.shear ** 2;
      if (strain > 1.6 ** 2) {
        const limit = 1.6 / Math.sqrt(strain);
        p.stretch *= limit;
        p.shear *= limit;
      }
      p.x += p.u;
      p.y += p.v;
    }
    this.puffs.length = live;
  }
  release(x, y, dx, dy, heat, drift, mass, lit) {
    if (mass < 0.003) return;
    // Combine co-located emissions while they are still young. Do not
    // merge separate trails, or mix dark soot with condensing vapor.
    if (this.coarse) {
      for (let i = this.puffs.length - 1; i >= 0; i--) {
        const p = this.puffs[i];
        if (p.age > (this.puffs.length > 200 ? 8 : 3)) break;
        if (p.lit !== lit || (p.x - x) ** 2 + (p.y - y) ** 2 > 19 ** 2) continue;
        const fraction = mass / (p.mass + mass);
        p.x += (x - p.x) * fraction;
        p.y += (y - p.y) * fraction;
        p.u += (clamp(dx * 0.15, -3, 3) + drift - p.u) * fraction;
        p.v += (clamp(dy * 0.15, -3, 3) - heat - p.v) * fraction;
        p.temperature += (heat - p.temperature) * fraction;
        p.heat += (heat - p.heat) * fraction;
        p.mass += mass;
        return;
      }
    }
    // Subdivide stronger sources and long strokes without increasing mass.
    const count = Math.min(
      this.coarse ? 1 : 30,
      Math.ceil(mass * 30 + (Math.min(1, mass * 12) * Math.hypot(dx, dy)) / 4),
    );
    for (let k = 0; k < count; k++) {
      const t = (k + Math.random()) / count;
      this.puffs.push({
        x: x - t * dx + (Math.random() - 0.5) * 6,
        y: y - t * dy - Math.random() * 5,
        u: clamp(dx * 0.15, -3, 3) + drift + (Math.random() - 0.5) * 0.4,
        v: clamp(dy * 0.15, -3, 3) - heat,
        age: 0,
        heat,
        temperature: heat,
        condensed: 0,
        stretch: 0,
        shear: 0,
        mass: mass / count,
        life: 330 + Math.random() * 120,
        lit,
      });
    }
  }
}

function gasSample(air, x, y, gap) {
  if (x < 1 || y < 1 || x >= W - 1 || y >= H - 1) return 0;
  const heat = bilinear(
    air.a[2],
    Math.floor(y) * W + Math.floor(x),
    x % 1,
    y % 1,
  );
  return gap && heat
    ? heat * air.contactWeight(Math.round(y) * W + Math.round(x), gap)
    : heat;
}

// Wick coordinates are relative to the curling tip. A separate plume
// lets the match leave without carrying the candle's hot gas away.
class Candle {
  constructor() {
    this.air = new Plume();
    this.smoke = new RoomSmoke();
    this.lit = false;
    this.heat = 0;
    const Wax = typeof module !== "undefined" ? require("./wax") : CandleWax;
    this.wax = new Wax();
    this.retained = 0;
    this.irradiance = 0;
    this.heatOffset = 0;
    this.drift = 0;
    this.wind = this.blowoff = 0;
    this.attachment = 1;
    this.gust = new FlameGust();
    this.age = 0;
    this.cool = Infinity;
    this.path = [];
    this.flashFuel = [];
    this.warming = false;
    this.flash = null;
    this.separated = true;
  }
  get pool() {
    return this.wax.pool;
  }
  get active() {
    return (
      this.lit || this.heat > 0 || this.wax.warm || this.smoke.puffs.length > 0
    );
  }
  get hotGas() {
    return this.lit || (this.cool < 240 && this.air.peakHeat > 0.32);
  }
  snuff() {
    if (!this.lit) return;
    this.lit = false;
    this.cool = 0;
    this.attachment = 0;
    this.separated = false;
    this.heat *= 0.56 + 0.44 * Math.min(1, this.wax.supply.warmth);
    this.retained = this.heat;
    this.path.length = 0;
    this.flash = null;
  }
  swipe(x, y, X, Y, ms) {
    if (this.lit || this.path.length) this.gust.swipe(x, y, X, Y, ms);
  }
  // The wick can recover if the gust passes before the reacting base
  // separates. A weak vapor supply leaves less margin for recovery.
  holdFlame() {
    const g = this.gust;
    // A downward push counters buoyancy more than an upward one.
    const down = this.air.rootVertical + g.pulseY;
    const vertical = down * (down > 0 ? 0.77 : 0.47);
    this.wind = Math.hypot(this.air.rootWind + g.pulseX, vertical);
    if (!this.lit) return;
    const support =
      0.5 * clamp(this.air.rootActivity() / 0.76) +
      0.5 * clamp(this.wax.supply.vapor);
    const strain = this.wind / (5.3 + 4.6 * support);
    const recovery = 0.032 + 0.19 * support;
    const loss = Math.min(1.15, 0.29 * strain ** 3.4);
    const total = recovery + loss;
    this.attachment +=
      (recovery / total - this.attachment) * (1 - Math.exp(-total));
    if (this.attachment < 0.2) {
      this.blowoff = clamp(this.wind / 19);
      this.snuff();
    }
  }

  // The match's hot gas is measured in scene units, the braid in cup
  // units. Sample across the actual bent cotton at each station.
  exposure(match, mx, my, size = 1, depth = null) {
    const { braid, tip } = this.wax;
    for (const p of braid) p.contact = p.incident = 0;
    this.warming = false;
    if (!match.hotGas) return 0;
    let peak = 0;
    for (const f of match.plumes) {
      // Compare each flame with the cotton at the same elevation.
      // With a pointer-held match, aiming a visible tongue at the free
      // wick selects the wick plane for that gas. The solid match must
      // still clear the lip. Never snap resting sticks or vapor trails.
      const reach = my + f.y - match.frontY;
      const aligned = depth?.aim && reach > 14 * size;
      const distance = aligned ? 0 : depth ? depth.distance(f) : 0;
      const dx = mx + f.x - match.frontX,
        dy = my + f.y - match.frontY - (depth ? distance * depth.sine : 0);
      if (
        Math.abs(dx) > 190 ||
        Math.abs(distance) > 155 ||
        dy < -75 ||
        dy > 330
      )
        continue;
      // Once the rim holds the match above a low wick, heat from the
      // lower flame can still evaporate wax. It cannot ignite it alone.
      const light =
        !this.lit &&
        depth &&
        Math.abs(distance) < 55 &&
        Math.abs(dx) < 55 &&
        dy < 12 &&
        dy > -55
          ? f.air.lowerFlame()
          : null;
      let touching = false;
      for (const p of braid) {
        const x = CX + ((p.x - tip.x) * size - dx) / CELL;
        const y = CY + ((p.y - tip.y) * size - dy) / CELL;
        if (light) {
          const z =
            ((p.y - tip.y) * size - dy + light.up) /
            Math.sqrt(1 - depth.sine ** 2);
          const range2 =
            (CELL * (x - CX) - light.x) ** 2 + distance ** 2 + z * z;
          const near = clamp((95 * 95 - range2) / (95 * 95 - 65 * 65));
          const flux =
            near * Math.min(1, light.power / 18) * clamp(z / 16) * p.t;
          const absorbed = (0.043 * flux) / (1 + range2 / 6400);
          p.incident = Math.max(p.incident, absorbed);
          if (absorbed > 0.0003) this.warming = true;
        }
        const radius = (p.radius * size) / CELL;
        const u = radius * Math.cos(p.angle),
          v = radius * Math.sin(p.angle);
        const gap = Math.max(0, Math.abs(distance) / CELL - radius);
        const across =
          0.4 *
            (gasSample(f.air, x + u, y + v, gap) +
              gasSample(f.air, x - u, y - v, gap)) +
          0.2 * gasSample(f.air, x, y, gap);
        // Heat at the foot drains into the pool. The free end can get
        // hot enough for ignition before the rest of the braid.
        // The exposed cotton draws heat from a flickering tip over a
        // smaller area. A passing wisp still has to overcome heat loss.
        const amount =
          (aligned
            ? clamp((across - 0.14) * 2.15)
            : clamp((across - 0.2) * 1.65)) * clamp(0.23 + p.t * 1.25);
        p.contact = Math.max(p.contact, amount);
        peak = Math.max(peak, p.contact);
        if (across > 0.04) touching = true;
      }
      // Sample the incoming gas everywhere before redirecting it.
      if (touching) f.air.deflectWick(this.wax, dx, dy, size, distance);
    }
    return peak;
  }

  heatBraid(exposure) {
    const { braid } = this.wax;
    const retain = this.cool < 180 ? 0.989 : 0.94;
    this.retained *= retain;
    if (exposure < 0.05) this.separated = true;
    const near = exposure > 0 && this.separated && this.cool > 17;
    let peak = 0,
      catchHeat = 0,
      incoming = 0;
    for (let i = 0; i < braid.length; i++) {
      const p = braid[i];
      // Exchange heat along the cotton once per interface. Each segment
      // remembers its own contact, even as the match moves across it.
      const outgoing =
        i + 1 < braid.length ? 0.11 * (p.dose - braid[i + 1].dose) : 0;
      p.dose = clamp(
        (p.dose + incoming - outgoing) * retain +
          Math.max(near ? 0.105 * p.contact : 0, this.warming ? p.incident : 0),
      );
      incoming = outgoing;
      peak = Math.max(peak, p.dose);
      if (p.contact > 0.05) catchHeat = Math.max(catchHeat, p.dose);
    }
    this.heat = clamp(this.retained + peak);
    if (this.heat < 0.003) this.heat = 0;
    return near && catchHeat > 0 && this.retained + catchHeat >= 0.86;
  }

  // A narrow strand of vapor has its own position and cross section.
  // The curved wick's extent is unrelated to this airborne contact.
  vaporContact(match, mx, my, depth = null) {
    for (const f of match.plumes) {
      const distance = depth ? depth.distance(f) : 0;
      const gap = Math.max(0, Math.abs(distance) / CELL - 2);
      const x = CX - (mx + f.x - match.frontX) / CELL;
      const y =
        CY -
        (my + f.y - match.frontY - (depth ? distance * depth.sine : 0)) / CELL;
      const heat =
        0.4 * gasSample(f.air, x, y, gap) +
        0.15 *
          (gasSample(f.air, x - 2, y, gap) +
            gasSample(f.air, x + 2, y, gap) +
            gasSample(f.air, x, y - 2, gap) +
            gasSample(f.air, x, y + 2, gap));
      if (heat > 0.51) return true;
    }
    return false;
  }

  // Follow a connected stream of warm vapor, distinct from visible smoke.
  // Only the recent, undispersed part can carry a flash back to the wick.
  traceVapor(match, mx, my, size, depth = null) {
    const rootX = this.wax.vaporX * size,
      rootY = this.wax.vaporY * size;
    const heating = this.cool > 160 && this.warming;
    if (this.cool > 160 && !this.flash && !heating) {
      this.path.length = 0;
      return false;
    }
    const path = this.path;
    // Each marker carries a finite share of the wax evaporated on that
    // tick. The first tick still reports the previous lit supply.
    // A strong current mixes the emerging vapor with cold air before
    // it joins the column. A thin spot here can interrupt a flash.
    const charge = this.wax.supply.vapor / (1 + (this.wind / 6) ** 2);
    if (this.cool > 1 && this.heat > 0.15 && charge > 0.003)
      path.unshift({ x: rootX, y: rootY, charge, remaining: 1 });
    else path.length = 0;
    const [u, v] = this.air.a;
    let lastX = rootX,
      lastY = rootY;
    for (let i = 0; i < path.length; i++) {
      const p = path[i];
      const gx = CX + p.x / CELL,
        gy = CY + p.y / CELL;
      if (i > 90 || gx < 1 || gx >= W - 1 || gy < 1 || gy >= H - 1) {
        path.length = i;
        break;
      }
      const row = Math.floor(gy);
      const j = Math.floor(gx) + W * row;
      p.x += CELL * (bilinear(u, j, gx % 1, gy % 1) + this.air.inflow[row]);
      // Before a cold start there is no residual flame driving the
      // updraft. The heated braid supplies a small buoyant rise.
      const rise = heating ? 0.8 * this.heat : 0;
      p.y +=
        CELL * (bilinear(v, j, gx % 1, gy % 1) + this.air.rise[row]) -
        0.5 -
        rise;
      // Entrainment dilutes older vapor. Stretching the same parcel
      // along a longer segment further lowers its local concentration.
      const span = Math.hypot(p.x - lastX, p.y - lastY);
      p.charge *= 0.984;
      p.mix = p.charge * Math.min(1, 4 / Math.max(1, span));
      if (span > 13 || p.mix < 0.003) {
        path.length = i;
        break;
      }
      lastX = p.x;
      lastY = p.y;
    }
    if (this.flash && path.at(-1) !== this.flash) {
      // The burning front is no longer connected to the wick. Its
      // previously released gas remains free to burn and drift away.
      this.flash = null;
      return false;
    }
    if (!this.flash && this.separated && this.cool > 21 && match.hotGas) {
      // Contact can span a long section. The lowest point in contact
      // sends the first reaction back toward the wick.
      for (let i = 1; i < path.length; i++) {
        const p = path[i];
        if (
          p.y < (heating ? -5 : -33) &&
          this.vaporContact(match, mx - p.x, my - p.y, depth)
        ) {
          path.length = i + 1;
          this.flash = p;
          break;
        }
      }
    }
    if (!this.flash) return false;
    // Burn toward the wick relative to the moving vapor. A lean stretch
    // slows the front. Carry unfinished segments into the next tick.
    let time = 1;
    while (path.length && time > 0) {
      const p = path.at(-1),
        q = path.at(-2);
      const dx = (q?.x ?? rootX) - p.x,
        dy = (q?.y ?? rootY) - p.y;
      const distance = Math.max(0.001, Math.hypot(dx, dy));
      const strength = Math.sqrt(clamp((p.mix - 0.003) / 0.052));
      const speed = 3 + 9 * strength;
      const fraction = Math.min(1, (speed * time) / distance);
      const fuel = 0.25 * clamp(p.charge / 0.06) * p.remaining * fraction;
      this.flashFuel.push({
        x: CX + (p.x + 0.5 * dx * fraction) / CELL,
        y: CY + (p.y + 0.5 * dy * fraction) / CELL,
        heat: 0.62 + 0.29 * strength,
        fuel,
      });
      time -= distance / speed;
      if (fraction === 1) path.pop();
      else {
        p.x += dx * fraction;
        p.y += dy * fraction;
        p.remaining *= 1 - fraction;
      }
    }
    this.flash = path.at(-1) ?? null;
    return !this.flash;
  }
  // Estimate the strength and footprint of the hot lower plume over
  // the wax. Sample the simulation itself, independently of frame rate.
  warmWax() {
    if (this.lit && this.wax.ticks % 3 === 2) {
      const heat = this.air.a[2];
      let sum = 0,
        moment = 0;
      for (let row = CY - 37; row <= CY + 2; row++)
        for (let x = -44; x <= 44; x++) {
          const hot = Math.max(0, heat[row * W + CX + x] - 0.35);
          sum += hot;
          moment += hot * x;
        }
      this.heatOffset = sum > 0 ? (moment * CELL) / sum : 0;
      this.irradiance = clamp(sum / 100, 0, 1.28);
    }
    this.wax.step(
      this.lit,
      this.heat,
      this.heatOffset,
      this.irradiance,
      this.air.rootWind + this.gust.pulseX,
      this.air.rootVertical + this.gust.pulseY,
    );
  }
  tick(match, mx, my, flow, x = 0, y = 0, fields, size = 1, depth = null) {
    const supply = this.wax.supply;
    if (supply.spent) this.warming = false;
    const exposure = supply.spent
      ? 0
      : this.exposure(match, mx, my, size, depth);
    if (!this.active && !exposure && !this.warming) return;
    this.holdFlame();
    // Vapor and hot gas travel in the same transient current.
    this.gust.advect(this.air);
    this.drift = 0.93 * this.drift + (Math.random() - 0.5) * 0.046;
    if (!this.lit) {
      this.cool++;
      const direct = this.heatBraid(exposure);
      const caught =
        !supply.spent && this.traceVapor(match, mx, my, size, depth);
      if (!supply.spent && (caught || direct)) {
        this.retained = 0;
        for (const p of this.wax.braid) p.dose = 0;
        this.lit = true;
        this.cool = Infinity;
        this.attachment = 1;
        this.blowoff = 0;
        this.age = 0;
        this.heat = 1;
        this.path.length = 0;
        this.flash = null;
      }
    }
    const wax = this.wax;
    const oldX = wax.tip.x,
      oldY = wax.tip.y + wax.recession;
    this.warmWax();
    const vapor = supply.step(
      this.lit,
      this.heat,
      this.wax.rootMelt,
      this.irradiance,
    );
    if (this.lit && (supply.spent || vapor < 0.018)) this.snuff();
    // The window follows the curling tip and the receding wax. Keep
    // everything already in the room at its own physical position.
    const dx = (wax.tip.x - oldX) * size,
      dy = (wax.tip.y + wax.recession - oldY) * size;
    if (dx || dy) {
      x += dx;
      y += dy;
      for (const p of this.path) {
        p.x -= dx;
        p.y -= dy;
      }
      for (const p of this.smoke.puffs) {
        p.x -= dx;
        p.y -= dy;
      }
      // Match smoke and airborne flecks also sample this plume later
      // in the same tick. Give them the updated grid origin.
      if (fields)
        for (const field of fields) {
          if (field.air === this.air) {
            field.x = x;
            field.y = y;
          }
        }
    }
    if (
      this.lit ||
      this.cool < 240 ||
      this.flashFuel.length ||
      this.air.release > 0.001
    ) {
      if (this.lit || this.blowoff)
        this.air.mixWake(this.wind * 0.55, this.blowoff * 0.54);
      this.blowoff *= 0.76;
      if (this.blowoff < 0.01) this.blowoff = 0;
      this.air.step(dx / CELL, dy / CELL, this.lit ? vapor * this.attachment : 0, true);
      // The trail has already moved this tick. Introduce the reacting
      // vapor after gas transport so the current carries it only once.
      for (const p of this.flashFuel)
        this.air.emit(
          p.x - dx / CELL,
          p.y - dy / CELL,
          4,
          p.heat,
          p.fuel,
          0,
          0,
        );
      this.flashFuel.length = 0;
      if (this.lit) {
        this.age++;
        const feed = 0.129 * vapor * this.attachment;
        this.air.emitWick(
          this.wax,
          size,
          7.6,
          0.51 * this.attachment,
          feed,
          0,
          this.drift,
        );
      } else {
        this.air.emitWick(
          this.wax,
          size,
          3,
          0.175 * this.heat,
          0,
          0.84 * vapor,
          this.drift * 1.9,
        );
      }
    }
    if (!this.lit || this.smoke.puffs.length) {
      fields ??= [{ air: this.air, x, y, owner: this.smoke }];
      this.smoke.transport(fields, flow, x, y);
      if (!this.lit && this.cool < 170)
        this.smoke.release(
          this.wax.vaporX * size,
          this.wax.vaporY * size,
          0,
          0,
          this.heat,
          this.drift + 0.055 * this.gust.pulseX,
          2.3 * vapor,
          false,
        );
    }
  }
}
// Small fragments from the struck paper and reacting coating. Position and
// velocity live in table coordinates, even if the match is carried away.
class HotGrain {
  constructor(x, y, vx, vy, size, energy) {
    this.x = this.tailX = x;
    this.y = this.tailY = y;
    this.vx = vx;
    this.vy = vy;
    this.size = size;
    this.heat = 0.76 + 0.37 * energy;
    this.charge = 0.27 * energy;
  }

  step(fields, flow) {
    const { x, y, size } = this;
    let u = flow ? flow.sample(flow.u, x, y) : 0;
    let v = flow ? flow.sample(flow.v, x, y) : 0;
    let heat = 0,
      weight = 0,
      dx = 0,
      dy = 0,
      oxygen = 1;
    for (const { air, x: X, y: Y, sx = 1, sy = 1 } of fields) {
      const gx = CX + (x - X) / (CELL * sx);
      const gy = CY + (y - Y) / (CELL * sy);
      const edge = Math.min(gx, gy, W - 1 - gx, H - 1 - gy);
      if (edge <= 1) continue;
      const j = (gx | 0) + W * (gy | 0),
        a = gx % 1,
        b = gy % 1;
      const fade = clamp((edge - 1) / 16);
      const t = fade * bilinear(air.a[2], j, a, b);
      heat = Math.max(heat, t);
      oxygen = Math.min(oxygen, clamp(1 - fade * bilinear(air.a[4], j, a, b)));
      dx += t * sx * bilinear(air.a[0], j, a, b);
      dy += t * sy * bilinear(air.a[1], j, a, b);
      weight += t;
    }
    // Combine the room current with one local gas velocity, including
    // where the match flame overlaps a donor.
    const scale = weight ? (CELL * clamp(heat / 0.32)) / weight : 0;
    u += scale * dx;
    v += scale * dy;

    // Integrate linear drag exactly. Small grains can lose their launch
    // speed well within a tick. Follow their actual last half tick for
    // the exposure instead of drawing a long line at the initial speed.
    const tau = 0.115 * size * size;
    const gravity = (9.81 * 8125 * Math.sqrt(1 - 0.56 ** 2)) / (60 * 60);
    const fall = v + gravity * tau;
    const half = Math.exp(-0.5 / tau),
      decay = half * half;
    const du = this.vx - u,
      dv = this.vy - fall;
    this.tailX = x + 0.5 * u + du * tau * (1 - half);
    this.tailY = y + 0.5 * fall + dv * tau * (1 - half);
    this.x = x + u + du * tau * (1 - decay);
    this.y = y + fall + dv * tau * (1 - decay);
    this.vx = u + du * decay;
    this.vy = fall + dv * decay;

    // A finite residue can keep burning. Exchange heat with the gas
    // faster for small fragments and at high relative speed. Include
    // radiative loss even when the local air and grain are equally hot.
    const slip = Math.hypot(this.x - x - u, this.y - y - v);
    const loss = (0.085 + 0.012 * Math.sqrt(slip)) / size ** 1.45;
    const release = Math.min(
      this.charge,
      (0.045 * oxygen * clamp((this.heat - 0.4) * 3)) / size,
    );
    this.charge -= release;
    this.heat +=
      (Math.min(1.2, heat) - this.heat) * -Math.expm1(-loss) +
      release -
      (0.027 * this.heat ** 4) / size;
    return this.heat > 0.34;
  }
}

// The tabletop torch shares the moving gas grid with the other flames.
class FireBowl {
  constructor() {
    this.air = new Plume(true);
    this.level = 0;
    this.cool = Infinity;
    this.drift = 0;
    this.valve = this.selector = this.opening = this.drive = 0;
    this.column = 0;
    this.impact = 0;
    this.impactX = 0;
    this.jetSpeed = this.jetFlow = this.momentum = 0;
    this.eddies = [-1, 1].map((side) => ({
      side,
      sweep: 0,
      flicker: 0,
      phase: 0,
    }));
  }
  get active() {
    return this.level > 0 || this.cool < 80;
  }
  get hotGas() {
    return (
      this.level > 0 ||
      this.opening > 0 ||
      (this.active && this.air.peakHeat > 0.32)
    );
  }
  setLevel(level) {
    level = clamp(level, 0, 3);
    if (this.level === level) return;
    this.level = level;
    this.cool = 0;
  }
  get draftResponse() {
    // A narrow jet resists the surrounding air. When the flow stops,
    // the gas already in the room is free to follow the draft.
    return 0.75 - (0.53 + 0.055 * this.drive) * this.opening;
  }
  // The fresh stream enters just above the lip. Weight the speed
  // across its width, but normalize the discrete profile to the
  // metered amount. The flame is held at the slower outer edge.
  feedJet(radius, amount, opening, speed) {
    // Cover one full departure step even at maximum valve travel.
    const rows = Math.ceil(speed);
    const edge = Math.floor(radius);
    let total = 0;
    for (let x = -edge; x <= edge; x++) total += 1 - (x / radius) ** 2;
    const feed = amount / (opening * rows * total);
    const heat = this.air.a[2];
    for (let x = -edge; x <= edge; x++) {
      const r = (x / radius) ** 2;
      const k = (1 - r) * opening;
      // Fresh gas displaces the hot gas on axis. Represent the pilot
      // as a smooth ring tapering to zero at the rim and in the core.
      const core = 0.15 - 0.05 * clamp(this.drive - 1);
      const pilot =
        (0.66 * 4 * Math.max(0, r - core)) /
        ((1 - core) ** 2 * Math.sqrt(opening));
      for (let row = 0; row < rows; row++) {
        const i = (CY - row) * W + CX + x;
        heat[i] *= 1 - 0.85 * k;
        this.air.deposit(
          i,
          k,
          pilot,
          feed,
          0,
          this.drift * 0.14 + (x / radius) * 0.13 * this.drive ** 2,
          0,
          -this.jetSpeed,
          1,
        );
      }
    }
  }
  advanceInlet() {
    // The selector moves continuously even when the user reverses a
    // swipe. Closing the valve cuts flow before the hot column clears.
    this.valve = clamp(this.valve + (this.level ? 0.2 : -0.5));
    const target = Math.max(0, this.level - 1);
    if (this.level || !this.valve)
      this.selector += clamp(target - this.selector, -0.125, 0.125);
    const area = (x) => x * x * (3 - 2 * x);
    this.opening = area(this.valve);
    const medium = area(clamp(this.selector));
    const high = area(clamp(this.selector - 1));
    this.drive = medium + high;
    if (!this.opening) {
      this.jetSpeed = this.jetFlow = this.momentum = 0;
      this.cool++;
      return;
    }
    // Increase both the axial speed and the active width. All settings
    // keep the same premixed reaction, with no buoyant yellow crossover.
    const radius = 6.2 + 1.1 * medium + 0.8 * high;
    const speed = 4.4 + 1.9 * medium + 2.3 * high;
    this.jetSpeed = speed * this.opening;
    this.jetFlow =
      (0.36 + 0.041 * this.drive) *
      radius *
      this.jetSpeed *
      (0.966 + Math.random() * 0.068);
    this.momentum = this.jetFlow * this.jetSpeed;
    if (this.air.column) return;
    this.feedJet(radius, this.jetFlow, this.opening, speed);
    if (high) this.feedMantle(high * this.opening);
  }
  // Each side of the outer stream rolls up independently. Fluctuations
  // span several adjacent parcels and travel downstream with the gas.
  // Keep the fast central column coherent even at the widest setting.
  feedMantle(open) {
    const gas = this.air.a[3];
    for (const e of this.eddies) {
      const side = e.side;
      e.sweep = clamp(e.sweep * 0.83 + 0.82 * (Math.random() - 0.5), -1, 1);
      e.flicker = clamp(e.flicker * 0.68 + 1.1 * (Math.random() - 0.5), -1, 1);
      e.phase += 0.33 + 0.18 * e.flicker;
      for (let x = 6; x <= 17; x++) {
        const r = (x - 6) / 11;
        const roll = Math.sin(r * 9 - e.phase);
        const weight = open * (1 - ((x - 11.5) / 6.1) ** 2);
        const axial = this.jetSpeed * (0.84 + 0.055 * e.flicker);
        const outward = side * (0.9 + 2.65 * r + 1.6 * e.sweep + 0.88 * roll);
        for (let row = 0; row < 8; row++) {
          const i = (CY - row) * W + CX + x * side;
          const before = gas[i];
          this.air.deposit(
            i,
            weight,
            0.35 + 0.16 * roll,
            0.172 + 0.035 * e.flicker,
            0,
            outward,
            0,
            -axial,
            1,
          );
          const added = gas[i] - before;
          this.jetFlow += added;
          this.momentum += added * axial;
        }
      }
    }
  }
  // Entrain room air at the shear layer. Paired rotating disturbances
  // deflect the hot outer gas without translating the central jet.
  rollEdges() {
    const gain = clamp(this.column - 1);
    if (!gain) return;
    const [u, v, t] = this.air.a;
    for (const e of this.eddies) {
      for (let h = 8; h < 105; h++) {
        const radius = 12 + 0.22 * h;
        const phase = e.phase * 1.6 - 0.123 * h;
        const wave =
          Math.sin(phase) + 0.6 * Math.sin(phase * 1.73 + 0.2 * h * e.sweep);
        for (let x = 8; x <= 42; x++) {
          const k = (CY - h) * W + CX + e.side * x;
          const d = (x - radius) / 9;
          if (t[k] < 0.015 || Math.abs(d) > 1.6) continue;
          const a = gain * (1 - 0.39 * d * d) * clamp((h - 8) / 22);
          u[k] += e.side * a * (0.53 * wave + 0.22 * e.sweep);
          v[k] += a * 0.95 * d * Math.cos(phase);
        }
      }
    }
  }
  // The underside of the controls turns part of the incident jet into
  // lateral flow. Sample actual hot parcels before redirecting momentum.
  // Some gas can pass in front of the buttons and through the gaps.
  strikeSurface(height) {
    this.impact = this.impactX = 0;
    if (
      height === undefined ||
      height < 3 ||
      height > CY - 4 ||
      this.column <= 1
    )
      return;
    const [u, v, t, , , , , , , blue] = this.air.a;
    let flux = 0,
      moment = 0;
    for (let row = -3; row <= 19; row++) {
      const y = CY - Math.round(height) + row;
      const weight = clamp((20 - row) / 18) * clamp(this.column - 1);
      for (let x = -44; x <= 44; x++) {
        const i = y * W + CX + x;
        if (v[i] >= 0 || t[i] < 0.09) continue;
        if (row >= 0 && row < 5) {
          const q = -v[i] * (Math.max(0, t[i] - 0.31) + 4 * blue[i]);
          flux += q;
          moment += x * q;
        }
        const diverted = -v[i] * weight * weight * 0.28;
        u[i] += Math.tanh(x / 3) * diverted;
        v[i] += 0.65 * diverted;
      }
    }
    this.impact = clamp(flux / 38) * clamp(this.column - 1);
    if (flux) this.impactX = moment / flux;
  }
  tick(height) {
    if (!this.active) return;
    this.drift = 0.95 * this.drift + (Math.random() - 0.5) * 0.063;
    if (!this.air.column) this.rollEdges();
    this.strikeSurface(height);
    this.air.step(0, 0, this.opening, false, this.drive);
    // Let the last column travel out at its original scale on shutoff.
    if (this.opening || !this.hotGas) {
      this.column += 0.16 * (this.drive - this.column);
      if (Math.abs(this.column - this.drive) < 0.001) this.column = this.drive;
    }
    this.advanceInlet();
  }
}
if (typeof module !== "undefined")
  module.exports = {
    MatchHand,
    Match,
    CharCell,
    RoomSmoke,
    Candle,
    FireBowl,
    HotGrain,
    onStrip,
    StrikingPaper,
    solvePressure,
    HandMotion,
  };
