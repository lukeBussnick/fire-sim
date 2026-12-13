"use strict";

// A single screen-space layer integrates the scattered light and extinction
// of all smoke trails. The sample pitch only affects the image. Droplet
// positions, growth and extinction remain in the same physical coordinates.
class SmokeLayer {
  constructor(width, height, pitch = 2) {
    this.pitch = pitch;
    this.width = width;
    this.height = height;
    this.depth = new Float32Array(width * height);
    this.soot = new Float32Array(width * height);
    this.bounds = null;
  }
  clear() {
    this.depth.fill(0);
    this.soot.fill(0);
    this.bounds = null;
  }
  deposit(puffs, offsetX, offsetY) {
    const w = this.width,
      h = this.height,
      pitch = this.pitch,
      area = 4 / (pitch * pitch);
    for (const p of puffs) {
      const x = (offsetX + p.x) / pitch,
        y = (offsetY + p.y) / pitch;
      const age = p.age;
      // Dark soot leaves the luminous gas progressively. Only condensed
      // droplets scatter light in the pale trail from a hot solid.
      const visible = p.lit
        ? Math.max(0, Math.min(1, (age - 15) / 20))
        : (p.condensed ?? 1);
      if (!visible) continue;
      // Add variances for the initial cross section, diffusion and a
      // small unresolved spread in velocity. Normalize by area below.
      const variance = 2.3 ** 2 + 0.155 * age + 0.0016 * age * age;
      const rr = variance * area;
      const radius = Math.sqrt(rr);
      const mass =
        (p.mass * 12.5 * visible * (1 - age / p.life) ** 1.6) / variance;
      // The two principal radii can change while the ellipse keeps the
      // same area. The determinant of this symmetric matrix is one.
      const a = p.stretch ?? 0,
        b = p.shear ?? 0,
        base = Math.sqrt(1 + a * a + b * b);
      const rx = radius * Math.sqrt(base + a),
        ry = radius * Math.sqrt(base - a);
      const start = Math.max(0, Math.ceil(x - rx)),
        end = Math.min(w - 1, x + rx);
      if (start > end || y + ry < 0 || y - ry >= h) continue;
      // Bound the union of *all* projected trails, even detached
      // wisps. Keep a transparent texel for bilinear filtering.
      const box = (this.bounds ??= { left: w, top: h, right: 0, bottom: 0 });
      box.left = Math.min(box.left, Math.max(0, start - 1));
      box.right = Math.max(box.right, Math.min(w, Math.floor(end) + 2));
      box.top = Math.min(box.top, Math.max(0, Math.ceil(y - ry) - 1));
      box.bottom = Math.max(box.bottom, Math.min(h, Math.floor(y + ry) + 2));
      for (
        let j = Math.max(0, Math.ceil(y - ry));
        j <= Math.min(h - 1, y + ry);
        j++
      ) {
        const dy = j - y,
          row = rr - (base + a) * dy * dy;
        for (let i = start; i <= end; i++) {
          const dx = i - x;
          const q = (row + dx * (2 * b * dy - (base - a) * dx)) / rr;
          if (q <= 0) continue;
          const k = j * w + i,
            amount = q * q * q * mass;
          this.depth[k] += amount;
          if (p.lit) this.soot[k] += amount;
        }
      }
    }
  }
  shade(data, dim, lamps, box = null) {
    // Only shade pixels containing smoke. Ambient and flame light add
    // in linear units before applying a soft highlight roll-off.
    const ambient = 1 - 0.76 * dim;
    const w = this.width;
    const left = box?.left ?? 0,
      right = box?.right ?? w;
    const end = (box?.bottom ?? this.height) * w;
    for (let row = (box?.top ?? 0) * w; row < end; row += w)
      for (let i = row + left; i < row + right; i++) {
        const tau = this.depth[i];
        const j = 4 * i;
        if (tau < 0.0018) {
          data[j + 3] = 0;
          continue;
        }
        const x = this.pitch * (i % w),
          y = this.pitch * Math.floor(i / w);
        let warm = 0,
          blue = 0;
        for (const lamp of lamps) {
          const r2 = (lamp.x - x) ** 2 + (lamp.y - y) ** 2;
          const r = lamp.radius ?? 102;
          const light = lamp.power / (1 + r2 / (r * r));
          warm += light * (1 - lamp.blue);
          blue += light * lamp.blue;
        }
        // Absorbing smoke shades what lies behind it while the paler
        // aerosol scatters more light back to the viewer.
        const scatter = 1 - (0.83 * this.soot[i]) / tau;
        const red = scatter * (0.8 * ambient + 4.8 * warm + 0.2 * blue);
        const green = scatter * (1.04 * ambient + 1.2 * warm + 1.7 * blue);
        const b = scatter * (1.44 * ambient + 0.24 * warm + 4.8 * blue);
        data[j] = 255 * Math.sqrt(red / (1 + red));
        data[j + 1] = 255 * Math.sqrt(green / (1 + green));
        data[j + 2] = 255 * Math.sqrt(b / (1 + b));
        data[j + 3] = -255 * Math.expm1(-tau);
      }
  }
}
if (typeof module !== "undefined") module.exports = SmokeLayer;
