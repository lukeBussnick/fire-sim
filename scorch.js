"use strict";

// Only keep surface samples near actual contact. Coordinates are in the
// room's projection, independent of canvas resolution and frame budget.
class ScorchMap {
  constructor(geometry) {
    this.geometry = geometry;
    this.tiles = new Map();
    this.warm = new Set();
  }

  // The tile stores temporary warmth separately from irreversible damage.
  // Stable fibre variation affects both heat uptake and the char boundary.
  tile(left, top, paper) {
    const key = left + "," + top + "," + paper;
    let t = this.tiles.get(key);
    if (!t) {
      t = {
        left,
        top,
        paper,
        heat: null,
        damage: new Float32Array(4096),
        grain: new Float32Array(4096),
        warp: new Float32Array(4096),
        dirty: false,
        marked: false,
      };
      const noise = (x, y) => {
        let k = Math.imul(x, 1597334677) ^ Math.imul(y, 3812015801);
        k = Math.imul(k ^ (k >>> 16), 2246822507);
        return ((k ^ (k >>> 13)) >>> 0) / 4294967296 - 0.5;
      };
      for (let i = 0; i < 4096; i++) {
        const x = left * 2 + (i % 64),
          y = top * 2 + (i >> 6);
        const u = x / (paper ? 3 : 13),
          v = y + (paper ? 0 : Math.floor(1.6 * Math.sin(x * 0.055)));
        const a = Math.floor(u);
        const fibre = noise(a, v) * (1 - (u - a)) + noise(a + 1, v) * (u - a);
        // Broad uneven patches in the finish and paper sizing distort
        // the perimeter without changing shape from frame to frame.
        const X = x / (paper ? 7 : 13),
          Y = y / (paper ? 6 : 4);
        const ix = Math.floor(X),
          iy = Math.floor(Y),
          fx = X - ix,
          fy = Y - iy;
        t.warp[i] =
          (1 - fy) * ((1 - fx) * noise(ix, iy) + fx * noise(ix + 1, iy)) +
          fy * ((1 - fx) * noise(ix, iy + 1) + fx * noise(ix + 1, iy + 1));
        t.grain[i] =
          fibre * 0.72 +
          noise(x, y) * 0.42 +
          noise(Math.floor(x / 5), Math.floor(y / 4)) * 0.32;
      }
      this.tiles.set(key, t);
    }
    return t;
  }

  contact(space, cell, z, energy) {
    const g = this.geometry,
      paper = z === space.box.height;
    if (!energy || (!paper && z !== 0) || cell.heat < 0.22) return;
    // Overhanging sections and the far side of a ledge don't conduct.
    if (g.fragmentFloor(space, cell.x, cell.ground) !== z) return;
    const x = cell.x,
      y = g.project(cell.ground, z);
    const radius = cell.radius + Math.min(6, 7 * Math.cbrt(cell.mass));
    const rx = radius * (paper ? 1.61 : 2.14),
      ry = radius * g.sine * 1.74;
    // Spread along the grain on walnut. Thin card heats more readily.
    const input =
      energy * (paper ? 185 : 147) * (0.52 / Math.max(0.04, cell.mass)) ** 0.31;
    for (let top = 32 * Math.floor((y - ry) / 32); top < y + ry; top += 32) {
      for (
        let left = 32 * Math.floor((x - rx) / 32);
        left < x + rx;
        left += 32
      ) {
        const t = this.tile(left, top, paper);
        t.heat ??= new Float32Array(4096);
        this.warm.add(t);
        const first = Math.max(0, Math.floor((x - rx - left) * 2)),
          last = Math.min(64, Math.ceil((x + rx - left) * 2));
        for (
          let j = Math.max(0, Math.floor((y - ry - top) * 2));
          j < 64 && top + j * 0.5 < y + ry;
          j++
        ) {
          const dy = (top + j * 0.5 + 0.25 - y) / ry;
          for (let i = first; i < last; i++) {
            const dx = (left + i * 0.5 + 0.25 - x) / rx;
            const k = j * 64 + i;
            const grain = t.grain[k],
              warp = t.warp[k];
            const q =
              1 -
              (dx * dx + dy * dy) *
                Math.max(1, 1.67 + 0.98 * warp + 0.55 * grain);
            if (q <= 0) continue;
            const gain =
              input * q * q * Math.max(0.18, 1 + 0.86 * grain + 0.55 * warp);
            t.heat[k] += gain * Math.max(0, 1 - t.heat[k] / cell.heat);
          }
        }
      }
    }
  }

  tick() {
    for (const t of this.warm) {
      const threshold = t.paper ? 0.205 : 0.265;
      let peak = 0;
      for (let k = 0; k < t.heat.length; k++) {
        const h = t.heat[k];
        if (!h) continue;
        const excess = h - threshold;
        if (excess > 0 && t.damage[k] < 2) {
          t.damage[k] = Math.min(
            2,
            t.damage[k] + (t.paper ? 0.067 : 0.061) * excess * excess,
          );
          t.dirty = t.marked = true;
        }
        t.heat[k] = h < 0.01 ? 0 : h * 0.94;
        peak = Math.max(peak, t.heat[k]);
      }
      if (!peak) {
        this.warm.delete(t);
        t.heat = null;
        if (!t.marked) this.tiles.delete(t.left + "," + t.top + "," + t.paper);
      }
    }
  }

  // Composite over the illuminated finish, so deep char also suppresses
  // reflections. Leave the grain or printed ink visible through lighter burns.
  bake(t, space, dark) {
    if (!t.g) {
      t.g = surface(64, 64);
      t.frame = t.g.createImageData(64, 64);
      t.g.canvas.addEventListener("contextrestored", () => {
        t.dirty = true;
      });
    }
    const data = t.frame.data;
    data.fill(0);
    const light = 1 - 0.72 * dark;
    for (let k = 0; k < 4096; k++) {
      const dose = t.damage[k];
      if (dose < 0.001) continue;
      const x = t.left + (k % 64) * 0.5 + 0.25,
        y = t.top + (k >> 6) * 0.5 + 0.25;
      const face = this.geometry.surfaceAt(space, x, y);
      if (face.ny !== 0 || face.id !== (t.paper ? space.box.id : 0)) continue;
      const grain = t.grain[k];
      const toast = Math.min(1, Math.sqrt(dose * 3.9));
      const black = Math.min(
        1,
        Math.max(0, Math.sqrt(dose) * 0.81 - 0.1 - grain * 0.29),
      );
      const edge = 1 - black;
      const fleck = grain * (black * 32 + edge * 38) + t.warp[k] * 11;
      const red = t.paper ? 167 - 61 * toast : 149 - 69 * toast;
      const green = t.paper ? 91 - 41 * toast : 95 - 57 * toast;
      data[4 * k] = light * (edge * red + black * 14 + fleck);
      data[4 * k + 1] = light * (edge * green + black * 10 + fleck * 0.78);
      data[4 * k + 2] =
        light * (edge * (32 - 19 * toast) + black * 9 + fleck * 0.61);
      data[4 * k + 3] =
        255 *
        toast *
        ((t.paper ? 0.72 : 0.58) + black * (t.paper ? 0.25 : 0.39));
    }
    t.g.putImageData(t.frame, 0, 0);
    t.dark = dark;
    t.space = space;
    t.dirty = false;
  }

  draw(g, space, dim) {
    const dark = Math.round(dim * 12) / 12;
    for (const t of this.tiles.values()) {
      if (!t.marked) continue;
      if (t.dirty || dark !== t.dark || t.space !== space)
        this.bake(t, space, dark);
      g.drawImage(t.g.canvas, t.left, t.top, 32, 32);
    }
  }
}
if (typeof module !== "undefined") module.exports = { ScorchMap };
