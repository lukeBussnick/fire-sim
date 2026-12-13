"use strict";

// Potential splits follow the grain. Only wood that has actually yielded
// char can expose one. Growing the split and making its sound use the same
// event, even if the display skips a tick or audio is disabled.
class GrainSplits {
  constructor(rand = Math.random) {
    this.map = new Float32Array(650 * 32);
    this.paths = [];
    for (let i = 3; i < 650; i += 6 + Math.floor(rand() * 24)) {
      let k = i,
        dir = rand() - 0.5;
      const len = 6 + rand() * 24;
      const pixels = [];
      for (let j = 1; j < len; j++) {
        k += dir + (rand() - 0.5) * 2.3;
        if (k < 1 || k >= 649) break;
        pixels.push({
          slot: j * 650 + Math.floor(k),
          depth: 0.55 + rand() * 0.45,
        });
      }
      if (pixels.length < 3) continue;
      const center = pixels[pixels.length >> 1].slot % 650;
      // The dipped head has a separate shell and its own ejections.
      if (center < 32) continue;
      this.paths.push({
        index: Math.min(40, Math.round(center / 16)),
        threshold: 0.024 + 0.13 * (pixels[0].depth - 0.55),
        pixels,
        opened: 0,
      });
    }
  }
  advance(wood) {
    let strongest = null;
    for (const path of this.paths) {
      const { index, pixels, opened } = path;
      if (opened === pixels.length) continue;
      if (!opened) {
        const w = wood[index];
        // Include both the char left in place and the part already lost
        // to oxidation. Melting the wax primer cannot open a split.
        if (!w.rate || w.carbon + w.oxidized < path.threshold) continue;
        const size = pixels.length / 29;
        const energy = size ** 2 * w.rate * w.heat;
        if (energy > 0.14 && (!strongest || energy > strongest.energy))
          strongest = { index, size, energy };
      }
      const end = Math.min(pixels.length, opened + 8);
      for (let j = opened; j < end; j++) {
        const { slot, depth } = pixels[j];
        this.map[slot] = Math.max(this.map[slot], depth);
      }
      path.opened = end;
    }
    return strongest;
  }
}

// Keep pale grain visible when window light and firelight coincide.
// The emissive part of a hot coal is added after this shoulder.
function reflectWood(value) {
  return value <= 215 ? value : 255 - 1600 / (value - 175);
}

// Texture coordinates follow the fibres as the stick shrinks. One texel
// spans half a scene unit along the stem and a third across the head.
class MatchWood {
  constructor() {
    this.full = this.raster(1);
    this.grain = new Float32Array(650 * 32);
    this.fleck = new Float32Array(650 * 32);
    this.edge = new Float32Array(650);
    this.cut = new Float32Array(32);
    this.pores = new Float32Array(132 * 96);
    this.ash = new Float32Array(132 * 96);
  }
  raster(stride) {
    const shaft = surface(650 / stride, 220 / stride);
    const head = surface(132 / stride, 96 / stride);
    return {
      stride,
      shaft,
      head,
      frame: shaft.createImageData(650 / stride, 220 / stride),
      cap: head.createImageData(132 / stride, 96 / stride),
    };
  }
  prepare() {
    const rand = Math.random;
    // Split timber has long pores, wandering bundles and a much finer
    // nap. Bake these once in material coordinates, including the saw cut.
    const field = (dx, dy) => {
      const pitch = 2 + Math.ceil(650 / dx);
      const lattice = Float32Array.from(
        { length: pitch * (2 + Math.ceil(44 / dy)) },
        () => rand() - 0.5,
      );
      return (x, y) => {
        const a = x / dx,
          b = (y + 6) / dy;
        const k = Math.floor(a) + Math.floor(b) * pitch,
          f = a % 1,
          g = b % 1;
        return (
          (1 - g) * (lattice[k] * (1 - f) + lattice[k + 1] * f) +
          g * (lattice[k + pitch] * (1 - f) + lattice[k + pitch + 1] * f)
        );
      };
    };
    const drift = field(137, 18),
      bundle = field(85, 4),
      fiber = field(23, 1),
      pore = field(7, 1),
      scale = field(10, 6),
      dust = field(3, 2);
    this.roll = 0.26 + 0.19 * rand();
    this.taper = 0.2 + 0.18 * rand();
    for (let i = 0; i < 650; i++) {
      this.edge[i] =
        drift(i, 0) * 1.2 + pore(i, 0) * 0.48 + 0.24 * (rand() - 0.5);
      for (let j = 0; j < 32; j++) {
        const k = j * 650 + i,
          v = j + drift(i, j) * 4 + scale(i, j) * 0.36;
        const pit = clamp((-pore(i, v) - 0.24) * 6);
        this.grain[k] =
          0.6 * bundle(i, v) +
          0.79 * fiber(i, v) +
          0.18 * (rand() - 0.5) -
          0.52 * pit;
        this.fleck[k] = scale(i, j) + 0.72 * dust(i, j) + 0.32 * (rand() - 0.5);
      }
    }
    for (let j = 0; j < 32; j++) this.cut[j] = rand() - 0.5;
    this.splits = new GrainSplits(rand);
    // Graded aggregates at several scales break up the outer shell.
    this.pores.fill(0);
    this.ash.fill(0);
    for (const [size, weight] of [
      [1, 0.34],
      [2, 0.49],
      [5, 0.41],
      [13, 0.38],
    ]) {
      const map = Float32Array.from({ length: 132 * 96 }, () => rand() - 0.5);
      for (let j = 0; j < 96; j++)
        for (let i = 0; i < 132; i++) {
          const u = i / size,
            v = j / size;
          const a = u % 1,
            b = v % 1,
            k = (v | 0) * 132 + (u | 0);
          const n =
            size === 1
              ? map[k]
              : (1 - b) * (map[k] * (1 - a) + map[k + 1] * a) +
                b * (map[k + 132] * (1 - a) + map[k + 133] * a);
          const slot = j * 132 + i;
          this.pores[slot] += n * weight;
          if (size > 1) this.ash[slot] += n;
        }
    }
  }
  // Rasterise the bent centreline by inverting the piecewise-linear
  // projection. Adjacent sections always share a boundary, even at a kink.
  stem(
    m,
    faces,
    fronts,
    x,
    y,
    darkness = dim,
    firstIndex = m.firstIntact,
    snapshot = false,
    raster = this.full,
  ) {
    const { frame, shaft, stride } = raster;
    const data = frame.data;
    data.fill(0);
    const first = m.wood[firstIndex],
      tail = m.wood.at(-1);
    // The centreline can now curve to either side of the straight shaft.
    // Slide the texture origin so the full outline fits in one buffer.
    let low = 0;
    for (const w of m.wood) low = Math.min(low, w.lift);
    // Even at the bend limit the total rise fits in 184 texels.
    this.baseline = 201 + Math.floor(2 * low);
    this.start =
      Math.ceil(first.shrink * 2) + 16 * firstIndex - (firstIndex ? 6 : 0);
    const end = Math.ceil(650 + 2 * tail.shrink) - this.start;
    let k = 0;
    for (let i = 0; i < end; i += stride) {
      const u = (i + this.start) * 0.5;
      while (k < 39 && u > 8 * (k + 1) + m.wood[k + 1].shrink) k++;
      const a = m.wood[k],
        b = m.wood[k + 1];
      const f = clamp((u - (8 * k + a.shrink)) / (8 + b.shrink - a.shrink));
      const heat = snapshot ? 0 : a.heat * (1 - f) + b.heat * f;
      const oxidation = snapshot ? 0 : a.ember * (1 - f) + b.ember * f;
      const notch = snapshot
        ? 0
        : (a.chipped || 0) * (1 - f) + (b.chipped || 0) * f;
      const mineral = clamp((a.oxidized * (1 - f) + b.oxidized * f) * 12);
      const loss = 1 - (a.fuel * (1 - f) + b.fuel * f);
      const dose = a.dose * (1 - f) + b.dose * f;
      const char = clamp((loss - 0.055) * 1.62);
      const scorch = clamp(
        heat * heat + loss * 1.5 - 0.12 + dose * dose * 0.62,
      );
      // Continue the last half millimetre of grain beyond the last sample.
      const extra = Math.max(0, u - 320 - tail.shrink);
      const lift = a.lift * (1 - f) + b.lift * f - extra * Math.tan(tail.bend);
      const center = this.baseline - 2 * lift;
      const index = clamp(Math.round((k + f) * 16 + 2 * extra), 0, 649);
      const l0 = faces[k],
        l1 = faces[k + 1];
      const skyTop = (1 - f) * l0.skyTop + f * l1.skyTop;
      const skySide = (1 - f) * l0.skySide + f * l1.skySide;
      const tr = l0.tr + (l1.tr - l0.tr) * f,
        tg = l0.tg + (l1.tg - l0.tg) * f,
        tb = l0.tb + (l1.tb - l0.tb) * f;
      const sr = l0.sr + (l1.sr - l0.sr) * f,
        sg = l0.sg + (l1.sg - l0.sg) * f,
        sb = l0.sb + (l1.sb - l0.sb) * f;
      const wobble = this.edge[index];
      const width = 13.75 + wobble - char * (3.65 + this.fleck[index] * 2.8);
      const neck = clamp((57 - index) / 28) * (1 - char);
      const ridge = this.roll + 0.04 * wobble;
      const startRow = Math.floor((center - 15) / stride) * stride;
      for (let row = startRow; row <= center + 15; row += stride) {
        const z = (row - center) / width;
        if (Math.abs(z) > 1.18) continue;
        const j = clamp(Math.floor(z * 13.5 + 16), 0, 31);
        const l = j * 650 + index;
        const grain = this.grain[l],
          flake = this.fleck[l],
          crack = this.splits.map[l];
        const idx = ((row * frame.width + i) / stride) * 4;
        const rim =
          (1 - Math.abs(z)) * width +
          0.5 +
          grain * 0.62 +
          char * (flake * 2.6 - 1.9 * crack) -
          notch * width * clamp(1 + z + flake * 0.3) * 1.8;
        // The far end exposes a darker porous transverse face.
        const cut =
          end -
          i -
          1.1 -
          3 * Math.abs(z + ridge) +
          this.cut[j] * (1 + char * 5);
        const endgrain = clamp(4.2 - cut - 1.5 * z + grain);
        const snap = firstIndex
          ? i - 6 + 4 * flake + 7 * this.cut[j] - z * 3
          : 1;
        data[idx + 3] = 255 * clamp(Math.min(rim, cut, snap));
        const seam = z + ridge + grain * 0.065 + char * flake * 0.35;
        const top = clamp(0.5 - seam * 12),
          edge = clamp((z - 0.78) * 6);
        const bevel = clamp(1 - Math.abs(seam) * 9);
        const bark = clamp(
          char + char * (1 - char) * (grain * 2 + flake * 1.55 - 0.6 * z),
        );
        const occlusion = (1 - 0.44 * neck * neck) * (1 - 0.36 * endgrain);
        const lit =
          (1 - darkness * 0.63) *
          occlusion *
          (skySide +
            0.025 +
            (skyTop - skySide - 0.11) * top -
            0.105 * z +
            0.34 * grain +
            0.055 * flake -
            0.2 * edge +
            0.19 * bevel +
            0.1 * clamp(1 - Math.abs(rim - 1)) +
            0.2 * endgrain * this.cut[j]);
        const diffuse =
          (0.94 - 0.74 * bark) *
          (1 - 0.65 * crack) *
          occlusion *
          (0.95 + grain * 0.31 - 0.21 * edge + 0.24 * bevel);
        const red = (sr + (tr - sr) * top) * diffuse;
        const green = (sg + (tg - sg) * top) * diffuse;
        const blue = (sb + (tb - sb) * top) * diffuse;
        const ash =
          (20 -
            11 * z +
            16 * top +
            25 * grain +
            15 * flake +
            14 * bevel +
            mineral * (8 + 74 * clamp((flake + 0.27 * grain - 0.05) * 2.4))) *
          (1 - crack * 0.86) *
          (firstIndex && snap < 3 ? 0.45 : 1) *
          (1 - darkness * 0.52) *
          (0.72 + 0.28 * (skySide + (skyTop - skySide) * top));
        // Deep splits hold heat after the outer face turns to pale ash.
        const hot = clamp(
          (heat + crack * 0.23 + grain * 0.07 + flake * 0.18 - 0.35) * 1.5,
        );
        const fissure = clamp(0.14 + crack + flake + 0.37 * grain + 0.19 * top);
        // The exposed carbon just inside fissures glows most strongly.
        // As its supply runs down a cooler, lighter ash remains.
        const ember =
          hot *
            hot *
            scorch *
            (0.23 + 0.31 * top + crack * 1.68 + flake * 0.53) *
            (1 - 0.57 * clamp(oxidation)) +
          oxidation * (0.14 + 0.82 * fissure ** 2);
        data[idx] =
          reflectWood(
            lit * (1 - bark) * (249 - 88 * scorch) +
              bark * ash * 1.12 +
              red * (1 - 0.37 * scorch) * (0.98 - 0.63 * lit),
          ) +
          ember * 258;
        data[idx + 1] =
          reflectWood(
            lit * (1 - bark) * (209 - 143 * scorch) +
              bark * ash +
              green * (0.82 - 0.54 * scorch) * (1 - 0.45 * lit),
          ) +
          ember * ember * 56;
        data[idx + 2] =
          lit * (1 - bark) * (152 - 132 * scorch) +
          bark * ash * 0.96 +
          blue * (0.66 - 0.44 * scorch) * (1 - 0.29 * lit) +
          ember * ember * 7;
        if (fronts.length) {
          const v = (row + 0.5 - this.baseline) * 0.5;
          const X = x + m.ux * (u + 0.25) - m.uy * v;
          const Y = y + m.uy * (u + 0.25) + m.ux * v;
          for (const front of fronts) front.paint(data, idx, X, Y);
        }
      }
    }
    shaft.putImageData(frame, 0, 0);
  }

  // A dipped tip tapers into the wood. Shade its uneven shell from the
  // window, then expose an incandescent core through cooler fissures.
  tip(m, lamps, fronts, x, y, darkness = dim, raster = this.full) {
    const { cap, stride } = raster;
    const data = cap.data;
    const head = m.wood[0];
    const shell = m.coating;
    const burnt = shell?.reacted ?? 0;
    // Keep the warm patch already visible at the instant a donor
    // lights the coating. Hand it over to the travelling reaction.
    const warming = shell ? shell.preheat : head.dose;
    const preheat = shell ? clamp(1 - (m.headAge / 12) ** 2) : 1;
    const heat = clamp((head.heat - 0.27) * 1.25);
    const size = m.headRadius / 13;
    const roughness = burnt * clamp(burnt - (shell?.gas ?? 0));
    const roomLight = 1 - darkness * 0.63;
    const sky = lamps[0];
    const tx = x + m.offsetX(head.shrink, head.lift),
      ty = y + m.offsetY(head.shrink, head.lift);
    const cs = Math.cos(head.bend),
      sn = Math.sin(head.bend);
    const ux = (cs * m.ux - sn * m.uy) / 3,
      uy = (cs * m.uy + sn * m.ux) / 3;
    for (let j = 0; j < 96; j += stride)
      for (let i = 0; i < 132; i += stride) {
        const k = j * 132 + i;
        const pixel = ((j * cap.width + i) / stride) * 4;
        const grit = this.pores[k],
          ash = this.ash[k];
        const u = (i - 65) / (size * 57);
        const v =
          ((j - 48) / (size * 38)) * (1 + this.taper * u + 0.055 * u * u);
        // A rounded nose runs into a shallow skirt where the dip
        // clings to the square wood. The crust retracts as it reacts.
        const relief = roughness * ash;
        const r2 =
          (u * u * (0.87 + 0.13 * u * u) + v * v) *
          (1 - 0.15 * relief - 0.037 * ash);
        const edge = clamp(
          0.5 + 19 * (1 - r2) + grit * (0.86 + 1.88 * burnt) + ash * 1.08,
        );
        data[pixel + 3] = 255 * edge;
        if (edge <= 0) continue;
        const z = Math.sqrt(Math.max(0, 1 - r2));
        // Tilt the local normal with the slope of the granular binder.
        // Both the window and nearby moving flames see the same relief.
        const bump = 0.37 + 0.22 * roughness;
        const nx =
          0.83 * u +
          v * v * this.taper +
          bump * (this.pores[k - 1] - this.pores[k + 1]);
        const ny = v + bump * (this.pores[k - 132] - this.pores[k + 132]);
        const norm = 1 / Math.sqrt(nx * nx + ny * ny + z * z + 0.001);
        const side = (sky.x * nx + sky.y * ny) * norm,
          nz = z * norm;
        const diffuse = clamp(0.64 * nz + 0.83 * side);
        const half = clamp(0.86 * nz + 0.51 * side);
        const spec = half ** 12;
        const shade =
          roomLight *
          clamp(
            0.26 + 0.78 * diffuse + 0.15 * grit + 0.07 * ash - 0.07 * v,
            0.12,
            1.25,
          );
        const glint =
          roomLight * (spec * (33 + 38 * grit) + 105 * clamp(grit - 0.29));
        const band = shell?.band(u, v, z, 0.046 * ash + 0.025 * grit);
        const consumed = shell ? shell.spent[band] : 0;
        const pulse = shell ? shell.light[band] : 0;
        // Expose darker material behind the moving reaction. A quenched
        // patch keeps the ash it already made when the match cools.
        const char = clamp(
          1.7 * consumed +
            burnt * burnt * 0.73 +
            (0.26 * ash - 0.1 * u) * burnt,
        );
        const coal = clamp(
          (heat - 0.27 + 0.33 * grit + 0.15 * ash - 0.1 * v) * 1.5,
        );
        // Heat picks out individual pores on the side in the flame,
        // then spreads from the underside through the coating.
        const contact =
          warming *
          clamp(
            warming -
              0.31 +
              (0.46 + 0.53 * m.hotY) * v +
              u * m.hotSide * 0.75 +
              0.62 * grit +
              0.27 * ash,
          );
        const incandescence =
          contact * contact * 1.7 * preheat +
          pulse * (0.62 + 0.32 * z + 0.27 * ash) +
          char * coal ** 4 * (0.26 + 0.46 * clamp(ash + 0.3));
        const mineral = clamp(0.21 + relief + 0.32 * grit);
        const crust =
          (24 + 17 * grit + 17 * ash + 13 * z - 10 * v + mineral * 52) * shade;
        let red = 0,
          green = 0,
          blue = 0;
        for (let h = 1; h < lamps.length; h++) {
          const l = lamps[h];
          const dot = (l.x * nx + l.y * ny + l.z * z) * norm;
          const diffuse =
            0.5 * (dot + Math.sqrt(dot * dot + l.spread * l.spread));
          const h2 = clamp((dot + nz) * l.half) ** 2;
          const h4 = h2 * h2;
          const glint = h4 * h4 * h4;
          const reflect =
            (0.08 + diffuse * (0.86 + grit * 0.25)) * (1 - 0.77 * char);
          const gloss = glint * clamp(0.26 + 0.4 * grit - 0.15 * char);
          red += l.r * (0.79 * reflect + gloss);
          green += l.g * (0.24 * reflect + gloss);
          blue += l.b * (0.18 * reflect + gloss);
        }
        data[pixel] =
          (1 - char) * (shade * 174 + glint) +
          char * crust * 1.1 +
          incandescence * 265 +
          red;
        data[pixel + 1] =
          (1 - char) * (shade * 41 + glint) +
          char * crust +
          incandescence ** 2 * 103 +
          green;
        data[pixel + 2] =
          (1 - char) * (shade * 21 + glint) +
          char * crust * 0.87 +
          incandescence ** 3 * 24 +
          blue;
        if (fronts.length) {
          const X = tx + ux * (i - 65.5) - uy * (j - 47.5);
          const Y = ty + uy * (i - 65.5) + ux * (j - 47.5);
          for (const front of fronts) front.paint(data, pixel, X, Y);
        }
      }
    raster.head.putImageData(cap, 0, 0);
  }

  // Each hot patch scatters a little light through smoke very close to
  // the surface. Two separated coals should not light the gap between them.
  emberLight(m, x, y) {
    let active = false;
    for (let i = 0; i < m.wood.length; i++) {
      const w = m.wood[i];
      if (w.ember < 0.04) continue;
      if (!active) {
        c.save();
        c.globalCompositeOperation = "lighter";
        active = true;
      }
      const p = m.fiber(i);
      const X = x + m.offsetX(p.u, p.lift),
        Y = y + m.offsetY(p.u, p.lift);
      c.globalAlpha = clamp(w.ember * 0.7) * (0.37 + 0.63 * dim);
      glow(X, Y, 23, "#ff370e11");
      smokeLamps.push({
        x: X + ox / scale,
        y: Y + oy / scale,
        power: w.ember * 0.038,
        blue: 0,
        radius: 16,
      });
    }
    if (active) c.restore();
  }

  draw(m, light, fronts, x, y, compact = false) {
    const w = m.wood[0];
    if (light) {
      // Sample the same fibres, pores and splits at screen scale.
      // A frame reusing old lighting must also reuse its raster.
      this.current = compact ? (this.small ??= this.raster(2)) : this.full;
      this.stem(
        m,
        light.faces,
        fronts,
        x,
        y,
        dim,
        m.firstIntact,
        false,
        this.current,
      );
      if (!m.firstIntact)
        this.tip(m, light.head, fronts, x, y, dim, this.current);
    }
    c.save();
    c.translate(x, y);
    c.transform(m.ux, m.uy, -m.uy, m.ux, 0, 0);
    c.drawImage(
      this.current.shaft.canvas,
      this.start / 2,
      -this.baseline / 2,
      325,
      110,
    );
    if (m.firstIntact) {
      c.restore();
      return;
    }
    c.translate(w.shrink, -w.lift);
    c.rotate(w.bend);
    c.drawImage(this.current.head.canvas, -22, -16, 44, 32);
    const shellLight = m.coating?.meanLight ?? 0;
    if (w.heat > 0.2 || shellLight || w.dose > 0) {
      c.globalCompositeOperation = "lighter";
      c.globalAlpha = !m.headUsed
        ? clamp(w.dose ** 2 * 0.61)
        : clamp(0.43 * shellLight + 0.21 * w.heat * clamp(m.headAge / 9));
      glow(0, -4, 34 + 20 * shellLight, "#ff561db3");
    }
    c.restore();
  }
}
// A fragment carries the actual crust and curved silhouette it
// had at impact. Its small shadow follows it off a ledge and onto the table.
class CharFragments {
  constructor() {
    this.pieces = [];
    this.hot = [];
  }
  scatter(r, event, nodes) {
    const { model: m, matchWood: wood } = r;
    const { start, cut, load, cells, flake } = event;
    // Bake neutral incident light once. The old texture may still
    // include a passing flame or be several chemistry ticks behind.
    const light = TableSpace.splintLight(lighting.space, nodes, []);
    wood.stem(
      m,
      light.faces,
      [],
      r.x,
      r.y,
      0,
      flake ? m.firstIntact : start,
      true,
    );
    if (!start) wood.tip(m, light.head, [], r.x, r.y, 0);
    const mid = (start + cut) / 2;
    const offset = flake ? 2.9 : 0;
    const center = m.fiber(mid);
    const half = (cut - start) * 4 + 27;
    const image = surface(4 * half, 144);
    image.scale(2, 2);
    image.translate(half - center.u, 36 + center.lift - offset);
    for (const cell of cells) {
      cell.dx -= center.u;
      cell.dy += center.lift;
    }
    const end = m.fiber(cut);
    image.beginPath();
    if (flake) {
      const left = m.fiber(start);
      image.moveTo(left.u - 3, -left.lift + 5);
      image.lineTo(left.u + 1, -left.lift + 3);
      image.lineTo(end.u - 4, -end.lift + 0.35);
      image.lineTo(end.u + 6, -end.lift - 0.6);
      image.lineTo(end.u + 6, -end.lift + 8);
    } else {
      image.moveTo(-25, -160);
      image.lineTo(end.u - 6, -160);
      for (let j = 0; j < 32; j++) {
        const z = (j - 16) / 13.5;
        image.lineTo(end.u - 3.5 * wood.cut[j] + 1.5 * z, -end.lift + z * 5);
      }
      image.lineTo(end.u - 6, 160);
      image.lineTo(-25, 160);
    }
    image.clip();
    image.drawImage(
      wood.full.shaft.canvas,
      wood.start / 2,
      -wood.baseline / 2,
      325,
      110,
    );
    if (!start) {
      const head = m.wood[0];
      image.translate(head.shrink, -head.lift);
      image.rotate(head.bend);
      image.drawImage(wood.full.head.canvas, -22, -16, 44, 32);
    }
    const rand = Math.random;
    const mask = surface(image.canvas.width, image.canvas.height);
    mask.drawImage(image.canvas, 0, 0);
    mask.globalCompositeOperation = "source-in";
    rect(mask, 0, 0, mask.canvas.width, mask.canvas.height, "#080506");
    const shadow = surface(mask.canvas.width, mask.canvas.height);
    drawSoft(shadow, mask.canvas, 5);
    const speed = Math.min(1.45, Math.sqrt(load));
    const sign = rand() > 0.5 ? 1 : -1;
    const count = flake ? 3 : 4 + Math.floor(speed * 6 * rand());
    const edge = cells.at(-1);
    const active = cells.some((cell) => cell.heat > 0.02);
    const embers = active
      ? surface(image.canvas.width, image.canvas.height)
      : null;
    for (let i = 0; i < count; i++) {
      const p = i ? end : { u: center.u, lift: center.lift - offset };
      const size = i ? 0.7 + rand() ** 2 * 3.2 : half;
      const x = r.x + m.offsetX(p.u, p.lift),
        y = r.y + m.offsetY(p.u, p.lift);
      const z = TableSpace.fuelHeight(nodes, i ? cut : mid);
      const vx =
        speed *
        (i
          ? (rand() - 0.55) * 9
          : flake
            ? -2 - rand() * 3
            : -1.4 - rand() * 2.6);
      const vy =
        speed *
        (i
          ? (rand() - 0.5) * 10
          : flake
            ? 7 + rand() * 3
            : sign * (1.9 + rand() * 3));
      this.pieces.push({
        x,
        ground: TableSpace.depth(y, z),
        z,
        vx,
        vy,
        vz: speed * (i ? 6 + rand() * 16 : 5 + rand() * 5),
        angle: m.angle,
        spin: i ? rand() - 0.5 : -sign * (0.04 + rand() * 0.12),
        size,
        cells: i ? [edge.split(0.025)] : cells,
        active: i ? edge.heat > 0.02 : active,
        embers: i ? null : embers,
        radius: i ? size * 0.5 : flake ? 2.7 : 5,
        image: i ? null : image.canvas,
        shadow: i ? null : shadow.canvas,
        mask: i ? null : mask.canvas,
        tint: rand() > 0.7 ? "#92877c" : "#312c29",
        moving: true,
        contact: 0,
        age: 0,
      });
    }
    if (this.pieces.length > 96) this.pieces.splice(0, this.pieces.length - 96);
  }
  // A deliberate sweep through the ash can uncover the surface below.
  // Project the stroke onto the tabletop and leave heavy pieces in place.
  sweep(ax, ay, bx, by, dt, geometry = TableSpace) {
    const dx = bx - ax,
      dy = by - ay,
      length = Math.hypot(dx, dy);
    if (!length || length / dt < 0.18) return;
    for (const p of this.pieces) {
      if (p.gap > 0 || p.radius > 3) continue;
      const x = p.x - ax,
        y = geometry.project(p.ground, p.z) - ay;
      const f = Math.max(0, Math.min(1, (x * dx + y * dy) / (length * length)));
      const near = 1 - Math.hypot(x - f * dx, y - f * dy) / 22;
      if (near <= 0) continue;
      const impulse = near * Math.min(10, length * 0.65, (length / dt) * 9);
      p.vx = Math.max(-13, Math.min(13, p.vx + (impulse * dx) / length));
      p.vy = Math.max(
        -21,
        Math.min(21, p.vy + (impulse * dy) / (length * geometry.sine)),
      );
      p.spin = ((dx * y - dy * x) / length) * 0.018;
      p.moving = true;
      p.age = 0;
    }
  }
  tick(space, geometry = TableSpace) {
    for (const p of this.pieces) {
      if (!p.moving) continue;
      p.x += p.vx;
      p.ground += p.vy;
      p.angle += p.spin;
      const radius = p.radius ?? p.size * 0.5;
      let floor = geometry.fragmentFloor(space, p.x, p.ground);
      // A sliding chip that meets a wall cannot jump onto the lid.
      if (floor > p.z + radius) {
        p.x -= p.vx;
        p.ground -= p.vy;
        p.vx *= -0.3;
        p.vy *= -0.3;
        floor = geometry.fragmentFloor(space, p.x, p.ground);
      }
      // Resolve the short flight in substeps. Heights and gravity use
      // the same scene scale as the falling match.
      p.contact = 0;
      p.floor = floor;
      for (let i = 0; i < 4; i++) {
        p.vz -= geometry.gravity / 4;
        p.z += p.vz * 0.25;
        if (p.z <= floor + radius) {
          p.z = floor + radius;
          p.contact += 0.25;
          p.vz = p.vz < -10 ? -p.vz * 0.26 : 0;
          p.vx *= 0.93;
          p.vy *= 0.93;
          p.spin *= 0.91;
        }
      }
      p.gap = Math.max(0, p.z - (floor + radius));
      if (++p.age > 65 || (!p.gap && Math.abs(p.vx) + Math.abs(p.vy) < 0.14))
        p.moving = false;
    }
  }
  // Place the glowing pores on the same rotating fragment as its
  // silhouette. Keep transporting fumes after the last bounce.
  smolder(geometry, flow, room, scale, scars, space) {
    this.hot.length = 0;
    for (const p of this.pieces) {
      if (!p.active) continue;
      p.active = false;
      const cs = Math.cos(p.angle) * scale,
        sn = Math.sin(p.angle) * scale;
      for (const cell of p.cells) {
        const x = p.x + cs * cell.dx - sn * cell.dy;
        const y = geometry.project(p.ground, p.z) + sn * cell.dx + cs * cell.dy;
        const dx = x - (cell.x ?? x),
          dy = y - (cell.y ?? y);
        cell.x = x;
        cell.y = y;
        cell.z = p.z;
        cell.ground = geometry.depth(y, p.z);
        const u = flow.sample(flow.u, x, y),
          v = flow.sample(flow.v, x, y);
        const deposited = cell.step(
          Math.hypot(dx - u, dy - v),
          p.moving ? p.contact : 1,
        );
        if (deposited && scars) scars.contact(space, cell, p.floor, deposited);
        if (cell.smoke >= 0.003) {
          room.release(x, y, dx, dy, cell.heat, 0, cell.smoke, false);
          cell.smoke = 0;
        }
        if (cell.heat > 0) p.active = true;
        if (cell.heat > 0.46 && cell.carbon > 0.001) this.hot.push(cell);
      }
    }
  }
  radiance(p) {
    const g = p.embers;
    g.clearRect(0, 0, g.canvas.width, g.canvas.height);
    g.save();
    g.scale(2, 2);
    g.translate(p.size, 36);
    for (const cell of p.cells) {
      const power = clamp(cell.ember + 0.35 * clamp((cell.heat - 0.48) * 2));
      if (power < 0.005) continue;
      const { dx: x, dy: y, radius: r } = cell;
      const color = g.createRadialGradient(x, y, 0, x, y, 1.7 * r);
      color.addColorStop(0, "#ff5011");
      color.addColorStop(0.42, "#f22e04");
      color.addColorStop(1, "#bf140000");
      g.globalAlpha = power * 0.86;
      g.fillStyle = color;
      g.fillRect(x - 2 * r, y - 2 * r, 4 * r, 4 * r);
      // Pores keep their location as the section tumbles and cools.
      g.globalAlpha = power;
      g.fillStyle = power > 0.68 ? "#ffb347" : "#ff4509";
      for (let i = 1; i < 14; i++) {
        const a = Math.sin(23 * i + x) * r,
          b = Math.cos(18 * i - y) * r * 0.75;
        g.fillRect(x + a, y + b, 0.65 + (i % 4) * 0.38, 0.75);
      }
    }
    g.restore();
    g.globalCompositeOperation = "destination-in";
    g.drawImage(p.mask, 0, 0);
    g.globalCompositeOperation = "source-over";
  }
  light() {
    c.save();
    c.globalCompositeOperation = "lighter";
    for (const p of this.pieces) {
      if (!p.active) continue;
      for (const cell of p.cells) {
        if (cell.ember < 0.02) continue;
        const power = clamp(cell.ember) * Math.sqrt(cell.mass);
        c.globalAlpha = power * (0.54 + dim * 0.46);
        glow(cell.x, cell.y, 14 + cell.radius * 3, "#ff420944");
        smokeLamps.push({
          x: cell.x + ox / scale,
          y: cell.y + oy / scale,
          power: power * 0.05,
          blue: 0,
          radius: 15,
        });
      }
    }
    c.restore();
  }
  draw() {
    for (const p of this.pieces) {
      c.save();
      c.translate(p.x, TableSpace.project(p.ground, p.z));
      const gap = p.gap || 0;
      if (p.image) {
        c.save();
        c.translate(2, p.radius + gap * TableSpace.cosine);
        c.rotate(p.angle);
        c.globalAlpha = 0.83 / (1 + gap * 0.09);
        c.drawImage(p.shadow, -p.size, -36, p.size * 2, 72);
        c.restore();
        c.rotate(p.angle);
        c.scale(SHAFT_SCALE, SHAFT_SCALE);
        c.drawImage(p.image, -p.size, -36, p.size * 2, 72);
        if (dim) {
          c.globalAlpha = 0.59 * dim;
          c.drawImage(p.mask, -p.size, -36, p.size * 2, 72);
        }
        if (p.active && p.cells.some((cell) => cell.heat > 0.37)) {
          this.radiance(p);
          c.globalAlpha = 1;
          c.globalCompositeOperation = "lighter";
          c.drawImage(p.embers.canvas, -p.size, -36, p.size * 2, 72);
        }
      } else {
        c.fillStyle = "rgba(7,3,2," + 0.55 / (1 + gap * 0.08) + ")";
        c.beginPath();
        c.ellipse(
          1,
          1 + gap * TableSpace.cosine,
          p.size,
          p.size * 0.45,
          p.angle,
          0,
          Math.PI * 2,
        );
        c.fill();
        c.rotate(p.angle);
        c.scale(p.size, p.size);
        c.fillStyle = p.tint;
        c.beginPath();
        c.moveTo(-1, -0.23);
        c.lineTo(0.34, -0.65);
        c.lineTo(1, 0.25);
        c.lineTo(-0.67, 0.45);
        c.fill();
        c.fillStyle = "#181513";
        c.fillRect(-0.72, 0, 1.41, 0.39);
        if (p.active) {
          c.globalCompositeOperation = "lighter";
          c.globalAlpha = clamp(p.cells[0].ember);
          c.fillStyle = "#ff6817";
          c.fillRect(-0.75, -0.28, 1.4, 0.53);
        }
      }
      c.restore();
    }
  }
}
if (typeof module !== "undefined")
  module.exports = { GrainSplits, CharFragments };
