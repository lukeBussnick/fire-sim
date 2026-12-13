"use strict";

function relax(p, div, width, i) {
  p[i] = 0.25 * (p[i - 1] + p[i + 1] + p[i - width] + p[i + width] - div[i]);
}

// One low-resolution flow in table coordinates, shared by the finer
// combustion grids. Velocities are scene units per 1/60 s tick.
class RoomAir {
  constructor(width = 1000, height = 730, pitch = 9) {
    // Leave space outside the camera for recirculation. Cap work on
    // ultrawide displays without clipping the interactive part of the table.
    // A wider cell permits a longer advection step. Keep accumulating
    // hand impulses and heat on every intervening simulation tick.
    this.period = pitch >= 30 ? 3 : 1;
    this.pending = 0;
    this.cell = Math.max(pitch, width / 160, height / 160);
    this.width = Math.ceil(width / this.cell) + 22;
    this.height = Math.ceil(height / this.cell) + 22;
    this.left = 450 - this.cell * (this.width - 1) * 0.5;
    this.top = 373 - this.cell * (this.height - 1) * 0.5;
    const field = () => new Float32Array(this.width * this.height);
    this.u = field();
    this.v = field();
    this.nextU = field();
    this.nextV = field();
    this.div = field();
    this.pressure = field();
    this.lift = field();
    this.nextLift = field();
  }

  // A compact smooth footprint integrates displacement along the path.
  // Several short inputs in a tick approximate the same swept integral
  // as a single coalesced event. Cooling gas only contributes buoyancy.
  deposit(x, y, radius, dx, dy, heat = 0) {
    const { width: w, height: h, cell } = this;
    const gx = (x - this.left) / cell,
      gy = (y - this.top) / cell;
    const r = radius / cell;
    for (
      let j = Math.max(1, Math.ceil(gy - r));
      j <= Math.min(h - 2, gy + r);
      j++
    ) {
      const q = 1 - ((j - gy) / r) ** 2;
      for (
        let i = Math.max(1, Math.ceil(gx - r));
        i <= Math.min(w - 2, gx + r);
        i++
      ) {
        const k = q - ((i - gx) / r) ** 2;
        if (k <= 0) continue;
        const f = k * k,
          index = j * w + i;
        this.u[index] += dx * f;
        this.v[index] += dy * f;
        if (heat) this.lift[index] += (1 - this.lift[index]) * heat * f;
      }
    }
  }

  sweep(x, y, X, Y, radius, strength) {
    const dx = X - x,
      dy = Y - y;
    const n = Math.min(160, Math.ceil(Math.hypot(dx, dy) / (radius * 0.2)));
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      this.deposit(
        x + dx * t,
        y + dy * t,
        radius,
        (dx * strength) / n,
        (dy * strength) / n,
      );
    }
  }

  stir(x, y, X, Y, ms, pressed) {
    const speed = Math.hypot(X - x, Y - y) / Math.max(1, ms);
    const drag =
      (pressed ? 0.14 : 0.12) +
      (pressed ? 0.04 : 0.01) * Math.min(1, speed / 0.82);
    this.sweep(x, y, X, Y, pressed ? 62 : 53, drag);
  }

  // Spend one tick of the recorded approach. A bend can fall inside
  // a tick, or a long segment can span several ticks on a slow frame.
  // Consume all the way to the contact point if ignition came first.
  approach(m, x, y, path, steps = 1) {
    let time =
      steps > 1 ? path.reduce((sum, p) => sum + p.ms, 0) / steps : Infinity;
    let used = 0;
    for (const p of path) {
      const partial = time < p.ms;
      const X = partial ? x + ((p.x - x) * time) / p.ms : p.x;
      const Y = partial ? y + ((p.y - y) * time) / p.ms : p.y;
      if (X !== x || Y !== y) this.moveMatch(m, X, Y, X - x, Y - y);
      x = X;
      y = Y;
      if (partial) {
        p.ms -= time;
        break;
      }
      time -= p.ms;
      used++;
    }
    path.splice(0, used);
    return { x, y };
  }

  // Account for motion of the whole shaft, even an unlit one. Sliding
  // lengthwise displaces less air than sweeping across its long axis.
  moveMatch(m, x, y, dx, dy, du = 0, dv = 0) {
    // Include the displacement of a curled section when the hand turns.
    for (let i = m.firstIntact; i < m.wood.length; i += i === 0 ? 3 : 4) {
      const { u, lift } = m.fiber(i);
      const vx = dx + u * du + lift * dv,
        vy = dy + u * dv - lift * du;
      const normal = (vy * m.ux - vx * m.uy) / (m.ux * m.ux + m.uy * m.uy);
      const X = x + m.offsetX(u, lift),
        Y = y + m.offsetY(u, lift);
      this.sweep(
        X - vx,
        Y - vy,
        X,
        Y,
        i ? 34 : 32,
        i ? (0.043 * Math.abs(normal)) / (Math.hypot(vx, vy) || 1) : 0.065,
      );
    }
  }

  // Semi-Lagrangian advection. Bilinear sampling is continuous across
  // cells, including where a tracer leaves a finer combustion window.
  sample(field, x, y) {
    const a = (x - this.left) / this.cell,
      b = (y - this.top) / this.cell;
    if (a < 0 || b < 0 || a >= this.width - 1 || b >= this.height - 1) return 0;
    return this.interpolate(field, a, b);
  }
  interpolate(field, a, b) {
    const i = (a | 0) + this.width * (b | 0);
    const fx = a - (a | 0),
      fy = b - (b | 0);
    return (
      (1 - fy) * (field[i] * (1 - fx) + field[i + 1] * fx) +
      fy * (field[i + this.width] * (1 - fx) + field[i + this.width + 1] * fx)
    );
  }

  // Gauss-Seidel sweeps on the room and plume grids. A cell needs this
  // sweep's north and west values and the old south and east values.
  // Stagger four adjacent rows by one column to preserve that ordering.
  // Optional plume bounds are identical across each group of four
  // rows. Nonempty bands include a halo wider than the stagger.
  static solvePressure(p, div, width, height, iterations, lo, hi) {
    const stride = width - 1;
    for (let n = 0; n < iterations; n++) {
      let y = 1;
      for (; y + 3 < height - 1; y += 4) {
        const start = y * width + (lo ? lo[y] : 1),
          end = y * width + (hi ? hi[y] : width - 1);
        if (start === end) continue;
        for (let row = 0; row < 3; row++)
          for (let i = 0; i < 3 - row; i++)
            relax(p, div, width, start + row * width + i);
        for (let i = start + 3; i < end; i++) {
          relax(p, div, width, i);
          relax(p, div, width, i + stride);
          relax(p, div, width, i + 2 * stride);
          relax(p, div, width, i + 3 * stride);
        }
        for (let row = 1; row <= 3; row++)
          for (let i = 0; i < row; i++)
            relax(p, div, width, end + row * stride + i);
      }
      // Finish any rows left over at the lower boundary.
      for (; y < height - 1; y++)
        for (
          let i = y * width + (lo ? lo[y] : 1);
          i < y * width + (hi ? hi[y] : width - 1);
          i++
        )
          relax(p, div, width, i);
    }
  }

  step() {
    const dt = this.period;
    if (++this.pending < dt) return;
    this.pending = 0;
    const cooling = 0.963 ** dt, drag = 0.973 ** dt;
    const {
      width: w,
      height: h,
      u,
      v,
      nextU: U,
      nextV: V,
      lift,
      nextLift: L,
      div,
      pressure: p,
    } = this;
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1, i = y * w + 1; x < w - 1; x++, i++) {
        const a = Math.max(0, Math.min(w - 1.001, x - dt * u[i] / this.cell));
        const b = Math.max(0, Math.min(h - 1.001, y - dt * v[i] / this.cell));
        L[i] = this.interpolate(lift, a, b) * cooling;
        U[i] = Math.max(-8, Math.min(8, this.interpolate(u, a, b) * drag));
        V[i] = Math.max(
          -8,
          Math.min(8, this.interpolate(v, a, b) * drag - 0.077 * dt * L[i]),
        );
      }
    }
    // Project out divergence. The returning flow around a push or
    // rising column comes from pressure gradients in the same field.
    for (let y = 1; y < h - 1; y++)
      for (let i = y * w + 1; i < (y + 1) * w - 1; i++)
        div[i] = 0.5 * (U[i + 1] - U[i - 1] + V[i + w] - V[i - w]);
    RoomAir.solvePressure(p, div, w, h, 6);
    for (let y = 1; y < h - 1; y++)
      for (let i = y * w + 1; i < (y + 1) * w - 1; i++) {
        U[i] -= 0.5 * (p[i + 1] - p[i - 1]);
        V[i] -= 0.5 * (p[i + w] - p[i - w]);
      }
    this.u = U;
    this.v = V;
    this.lift = L;
    this.nextU = u;
    this.nextV = v;
    this.nextLift = lift;
  }
}
if (typeof module !== "undefined") module.exports = RoomAir;
