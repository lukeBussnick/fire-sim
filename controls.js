"use strict";

// The heat history belongs to the wood. Keep it when a resize changes
// the physical width of the strip, or the player replaces the match.
const saturate = (x) => Math.max(0, Math.min(1, x));

class ButtonWood {
  constructor(count, seed) {
    this.strips = Array.from({ length: count }, (_, i) => ({
      heat: 0,
      char: 0,
      ash: 0,
      burn: 0,
      glow: 0,
      contact: 0,
      grain:
        1 + 0.14 * Math.sin(i * 3.13 + seed) + 0.12 * Math.sin(i * 0.81 + seed),
    }));
    this.heat = this.char = this.burn = this.glow = 0;
  }
  step(impact, offset, width, local = null) {
    const n = this.strips.length;
    let heat = 0,
      glow = 0,
      burn = 0,
      char = 0;
    this.ash = 0;
    this.crack = false;
    for (let i = 0; i < n; i++) {
      const s = this.strips[i];
      // Gas spreads along the lower lip. The far edge warms later.
      const dx = Math.abs(offset + width * ((i + 0.5) / n - 0.5));
      const transfer = local ? local[i] : impact * Math.exp(-dx / 168);
      s.contact += (transfer - s.contact) * (0.32 / (1 + dx / 72));
      if (s.contact < 0.001) s.contact = 0;
      const left = this.strips[i - 1]?.heat ?? s.heat;
      const right = this.strips[i + 1]?.heat ?? s.heat;
      let input = 0.069 * s.contact * s.grain + 0.042 * s.burn;
      if (local) {
        // The thinner notice can carry a fire along the grain. Exposed
        // char continues oxidising until its carbon has been spent.
        for (const j of [i - 5, i - 2, i - 1, i + 1, i + 2, i + 5])
          input += 0.017 * (this.strips[j]?.burn ?? 0);
        input +=
          0.032 *
          saturate(6 * (s.char - 0.76)) *
          saturate((s.heat - 0.48) * 6) *
          saturate((1.7 - s.ash) * 4);
      }
      s.next = saturate(
        s.heat +
          input * (1 - s.heat) -
          0.009 * s.heat +
          0.12 * (left + right - 2 * s.heat),
      );
    }
    for (const s of this.strips) {
      s.heat = s.next < 0.003 ? 0 : s.next;
      // Pyrolysis can sustain a flame after the incident jet stops.
      // A spent strip can glow again but cannot supply fresh fuel.
      const supply = saturate((1 - s.char) * 5);
      const flame = supply * saturate((s.heat - 0.48) * 6);
      s.burn += (flame - s.burn) * 0.24;
      if (s.burn < 0.001) s.burn = 0;
      const before = s.char;
      s.char = saturate(
        s.char +
          (local ? 0.009 : 0.006) * s.burn * s.grain +
          0.0016 * saturate((s.heat - 0.26) * 3),
      );
      if (before < 0.65 && s.char >= 0.65) this.crack = true;
      // Oxidation lags the volatile flame. A cooled crust stops eroding,
      // but reheating resumes at the exposed carbon.
      s.ash = Math.min(
        1.7,
        s.ash +
          0.0046 *
            saturate((s.char - 0.84) * 7) *
            saturate((s.heat - 0.62) * 4) *
            (local ? 2.2 : 0.36 + 0.64 * Math.sqrt(s.contact)) *
            s.grain,
      );
      this.ash += s.ash / n;
      const ember = saturate((s.heat - 0.35) * 1.9) * saturate(s.char * 4);
      s.glow += (ember + (1 - ember) * s.contact - s.glow) * 0.12;
      if (s.glow < 0.001) s.glow = 0;
      heat += s.heat;
      glow += s.glow;
      char += s.char;
      burn += s.burn;
    }
    this.heat = heat / n;
    this.char = char / n;
    this.glow = glow / n;
    this.burn = burn / n;
  }
}

// Thermal strips drive a ragged front through the thickness of the face.
// Keep the grain, fracture surfaces and fasteners fixed through resizes.
class AshCrust {
  constructor(wide, rand, notice = false) {
    this.grid = [];
    const nx = (this.columns = notice ? 32 : wide ? 20 : 7),
      ny = (this.rows = 7);
    // A denser band can remain sound while a dry seam fails alongside it.
    const patch = rand(),
      depth = 0.78 * rand() ** 1.35;
    this.cohesion = 0.22 + 0.58 * rand();
    const seam = 0.25 + 0.46 * rand(),
      weakness = rand();
    const slope = (rand() - 0.5) * 0.42;
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        const u = (i + 0.17 + 0.66 * rand()) / nx,
          v = (j + 0.17 + 0.66 * rand()) / ny;
        const grain = rand();
        const across = v - slope * (u - 0.5);
        const dense =
          depth *
          Math.exp(
            -(
              ((u - patch) * (wide ? 4 : 2.4)) ** 2 +
              ((across - 0.36) * 1.75) ** 2
            ),
          );
        const split = weakness * Math.exp(-(((across - seam) * 9) ** 2));
        this.grid.push({
          u,
          v,
          grain,
          area: 0,
          pad: 0,
          neighbors: [],
          rate: Math.max(0.3, 0.93 + 0.14 * v + 0.12 * (grain - 0.5) - dense),
          limit: 0.84 + 0.51 * rand() - 0.49 * split,
          gone: false,
          ash: 0,
          char: 0,
        });
      }
    // Sample the same Voronoi boundaries as the renderer. A diagonal
    // near miss or a cell outside a rounded corner cannot carry load.
    const w = notice ? 220 : wide ? 132 : 44,
      previous = [];
    this.area = this.pad = 0;
    for (let y = 0; y < 44; y++) {
      let left;
      for (let x = 0; x < w; x++) {
        const dx = Math.max(21.5 - x, x + 22.5 - w, 0),
          dy = y - 21.5;
        if (dx * dx + dy * dy > 22 * 22) continue;
        const cell = this.at((x + 0.5) / w, (y + 0.5) / 44);
        cell.area++;
        this.area++;
        if (Math.abs(x + 0.5 - w / 2) < w * 0.27 && Math.abs(dy) < 10) {
          cell.pad++;
          this.pad++;
        }
        for (const other of [left, previous[x]]) {
          if (!other || other === cell || cell.neighbors.includes(other))
            continue;
          cell.neighbors.push(other);
          other.neighbors.push(cell);
        }
        previous[x] = left = cell;
      }
    }
    this.cells = this.grid.filter((p) => p.area);
    for (const p of this.grid) if (!p.area) p.gone = true;
    this.pins = wide
      ? [
          [0.064, 0.5],
          [0.936, 0.5],
        ]
      : [[0.5, 7.8 / 44]];
    this.anchors = this.pins.map(([u, v]) => this.at(u, v));
    // Metal initially shelters the attachment. Once the seat oxidises,
    // the screw pulls through instead of holding the whole block up.
    for (const p of this.anchors) {
      p.rate = Math.max(0.92, p.rate);
      p.limit = 0.7 + 0.62 * rand();
    }
    this.remaining = this.area;
    this.pressable = true;
  }
  step(wood, release, drop) {
    if (!this.remaining) return;
    let fractured = false;
    for (const p of this.cells) {
      if (p.gone) continue;
      const s = wood.strips[Math.floor(p.u * wood.strips.length)];
      const depth = (s.char + s.ash) * p.rate;
      p.char = saturate(depth);
      p.ash = Math.max(0, depth - 1);
      if (p.ash < 0.24 || s.heat < 0.55) continue;
      let free = 0;
      for (const q of p.neighbors) if (q.gone) free++;
      if (p.ash + 0.075 * free < p.limit) continue;
      p.gone = true;
      this.remaining -= p.area;
      fractured = true;
      release(p, s);
    }
    if (fractured) this.detach(release, drop);
    return fractured;
  }
  detach(release, drop) {
    // Follow connected wood outward from every live screw, then separate
    // the unsupported islands. Each island leaves as one rigid body.
    const seen = new Set();
    const visit = (start) => {
      const group = [start];
      seen.add(start);
      for (const p of group)
        for (const q of p.neighbors) {
          if (q.gone || seen.has(q)) continue;
          seen.add(q);
          group.push(q);
        }
      return group;
    };
    for (const pin of this.anchors) if (!pin.gone && !seen.has(pin)) visit(pin);
    // An unloaded bridge of powder cannot bind two splinters together.
    // Shed it first, then group the remaining sound fibres.
    let pad = 0;
    for (const p of this.cells) {
      if (p.gone) continue;
      if (seen.has(p)) {
        pad += p.pad;
        continue;
      }
      if (p.ash >= this.cohesion) {
        p.gone = true;
        this.remaining -= p.area;
        release(p);
      }
    }
    for (const p of this.cells) {
      if (p.gone || seen.has(p)) continue;
      const group = visit(p);
      for (const q of group) {
        q.gone = true;
        this.remaining -= q.area;
      }
      if (drop) drop(group);
      else for (const q of group) release(q);
    }
    this.pressable = this.remaining > 0.36 * this.area && pad > 0.48 * this.pad;
  }
  at(u, v) {
    const n = this.columns,
      m = this.rows;
    let best,
      dist = Infinity;
    for (
      let y = Math.max(0, Math.floor(v * m) - 1);
      y <= Math.min(m - 1, Math.floor(v * m) + 1);
      y++
    )
      for (
        let x = Math.max(0, Math.floor(u * n) - 1);
        x <= Math.min(n - 1, Math.floor(u * n) + 1);
        x++
      ) {
        const p = this.grid[x + n * y],
          r = ((p.u - u) * n) ** 2 + ((p.v - v) * m) ** 2;
        if (r < dist) {
          best = p;
          dist = r;
        }
      }
    return best;
  }
}

// Procedural end grain, bevels and carbon fissures. Precompute the relief
// once per layout. The burning front then follows the individual fibres.
class WoodFace {
  constructor(button, seed, rand) {
    this.button = button;
    button.disabled = false;
    this.wood = new ButtonWood(seed === 4 ? 80 : seed === 3 ? 54 : 20, seed);
    this.seed = seed;
    this.crust = new AshCrust(seed >= 3, rand, seed === 4);
  }
  layout(left, top, dpr) {
    const box = this.button.getBoundingClientRect();
    this.x = box.left - left;
    this.y = box.top - top;
    this.width = box.width;
    this.height = box.height;
    const w = Math.round(box.width * dpr),
      h = Math.round(box.height * dpr);
    this.face = surface(w, h);
    this.image = this.face.createImageData(w, h);
    this.samples = [];
    const rand = soundNoise(52937 * this.seed);
    const ring = this.seed * 3.7;
    for (let j = 0; j < h; j++) {
      const y = (j + 0.5) / dpr;
      for (let i = 0; i < w; i++) {
        const x = (i + 0.5) / dpr;
        const dx = x - Math.min(this.width - 22, Math.max(22, x)),
          dy = y - 22;
        const r = Math.hypot(dx, dy),
          edge = 22 - r;
        if (edge < -0.5) continue;
        const normal = -(dy + dx * 0.36) / Math.max(1, r);
        const bevel =
          normal * (edge < 1.4 ? 66 : edge < 3 ? 24 : edge < 4 ? -18 : 0);
        const lip = edge < 0.8 ? 18 : edge > 3.6 && edge < 4.35 ? -36 : 0;
        const wave =
          y +
          0.038 * x +
          ring +
          1.2 * Math.sin(0.085 * x + 0.16 * y + ring) +
          0.4 * Math.sin(y * 0.5 + x * 0.07);
        const grain =
          6 * Math.sin(wave * 2.7) +
          4 * Math.sin(wave * 6.1) -
          16 * Math.max(0, Math.sin(wave * 0.87)) ** 6;
        const pore = rand() - 0.5;
        const wood =
          102 +
          grain +
          pore * 19 +
          lip +
          bevel -
          0.96 * y +
          7 * Math.sin(x / 11 + ring);
        const split = Math.abs(
          Math.sin(
            0.31 * x +
              ring +
              0.36 * Math.sin(y * 0.51) +
              0.09 * wave +
              pore * 0.3 +
              0.61 * Math.sin(x * 0.36 - y * 0.2),
          ),
        );
        const crack =
          1 -
          saturate(
            Math.min(
              split * 5,
              Math.abs(
                Math.sin(
                  0.26 * wave +
                    0.4 * Math.sin(x * 0.46) +
                    0.75 * Math.sin(0.24 * y + x * 0.11),
                ),
              ) * 7,
            ),
          );
        const coal =
          32 + bevel * 0.37 + lip * 0.5 + grain * 0.34 + pore * 18 - crack * 24;
        const front =
          1 -
          y / 44 +
          0.061 * Math.sin(x * 0.52 + ring) +
          pore * 0.09 +
          grain * 0.002;
        const strips = this.wood.strips;
        const q = Math.max(0, ((i + 0.5) / w) * strips.length - 0.5);
        this.samples.push({
          k: 4 * (i + w * j),
          wood,
          coal,
          front,
          crack,
          edge,
          part: this.crust.at(
            (x + pore * 1.6) / this.width,
            (y + pore * 2) / this.height,
          ),
          alpha: 255 * saturate(0.5 + edge * dpr),
          chalk: 214 + grain * 1.8 + pore * 47 + bevel * 0.52 - 38 * crack,
          // Index by the raster width. At fractional zoom the rounded
          // last pixel center can land exactly on the CSS right edge.
          s: strips[Math.round(q)],
          left: strips[Math.floor(q)],
          right: strips[Math.min(strips.length - 1, Math.ceil(q))],
          f: q % 1,
        });
      }
    }
    this.contour();
    this.paint();
  }
  // Trace the remaining top and bottom edges for flame emission. Use
  // the same runs to cut the lettering out where the wood is missing.
  contour() {
    const { button, crust, width, height } = this;
    const broken = this.seed === 4 ? !crust.remaining : !crust.pressable;
    button.classList.toggle("broken", broken);
    if (broken) button.disabled = true;
    this.edges = [];
    let path = "";
    if (crust.remaining < crust.area && crust.remaining) {
      for (let y = 0; y < height; y += 2) {
        let start = null;
        for (let i = 0; i <= Math.ceil(width / 1.5); i++) {
          const x = i * 1.5;
          const present =
            x < width &&
            !crust.at((x + 0.5) / width, (y + 1) / height).gone &&
            Math.hypot(Math.max(21.5 - x, x + 0.5 - width + 22, 0), y - 21) <=
              22;
          if (present) {
            if (start === null) start = x;
            const range = (this.edges[i] ??= [y, y + 2]);
            range[1] = y + 2;
          } else if (start !== null) {
            path += `M${start} ${y}H${x}v2H${start}Z`;
            start = null;
          }
        }
      }
    }
    button.style.clipPath = !broken && path ? `path("${path}")` : "";
  }
  // Copy just the pixels on the released side of the fracture, including
  // the original grain, bevel and the temperature pattern at separation.
  fragment(group) {
    const pixels = new Uint32Array(this.image.data.buffer);
    const parts = new Set(group);
    const w = this.image.width,
      h = this.image.height;
    let x0 = w,
      x1 = -1,
      y0 = h,
      y1 = -1;
    const indices = [];
    for (const { k, part } of this.samples) {
      if (!parts.has(part)) continue;
      const i = k / 4,
        x = i % w,
        y = Math.floor(i / w);
      indices.push(i);
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
    }
    if (!indices.length) return;
    const a = x1 - x0 + 1,
      b = y1 - y0 + 1;
    const g = surface(a, b),
      img = g.createImageData(a, b);
    const dst = new Uint32Array(img.data.buffer);
    for (const i of indices)
      dst[(i % w) - x0 + (Math.floor(i / w) - y0) * a] = pixels[i];
    g.putImageData(img, 0, 0);
    return {
      canvas: g.canvas,
      x: ((x0 + a / 2) * this.width) / w,
      y: ((y0 + b / 2) * this.height) / h,
      width: (a * this.width) / w,
      height: (b * this.height) / h,
    };
  }
  paint() {
    const p = this.image.data;
    for (const {
      k,
      wood,
      coal,
      front,
      crack,
      edge,
      s,
      alpha,
      chalk,
      part,
      left,
      right,
      f,
    } of this.samples) {
      p[k + 3] = part.gone ? 0 : alpha;
      if (part.gone) continue;
      const depth =
        (left.char +
          left.ash +
          (right.char + right.ash - left.char - left.ash) * f) *
        part.rate;
      const oxidation = Math.max(0, depth - 1);
      const ash = saturate(
        (oxidation - 0.05 - 0.28 * front - 0.19 * part.grain + 0.05 * crack) *
          1.9,
      );
      const char = saturate((depth * 1.42 + 0.22 * s.burn - front - 0.14) * 5);
      const dark = coal * char;
      const light = wood * (1 - char);
      const line = saturate(1 - Math.abs(depth * 1.4 - front - 0.09) * 10);
      const red =
        s.glow *
        (1 - 0.85 * ash) *
        (0.072 +
          0.63 * crack +
          0.65 * line +
          0.38 * saturate((2 - edge) * 0.6) +
          0.36 * saturate(0.5 - front));
      p[k] = light * 1.31 + dark * (1 - ash) + 213 * red + ash * chalk;
      p[k + 1] =
        light * 0.78 +
        dark * (0.92 - 0.92 * ash) +
        74 * red ** 2 +
        ash * chalk * 0.975;
      p[k + 2] =
        light * 0.38 +
        dark * (0.88 - 0.88 * ash) +
        18 * red ** 3 +
        ash * chalk * 0.93;
    }
    this.face.putImageData(this.image, 0, 0);
    const hot = saturate(this.wood.glow * 1.45);
    const cool = this.wood.char;
    this.button.style.color = `rgb(${255 - 21 * cool * (1 - hot)} ${231 - 5 * cool + 23 * hot} ${189 + 21 * cool + 12 * hot})`;
    this.button.style.setProperty("--heat", hot.toFixed(2));
  }
  hardware(g) {
    g.save();
    g.translate(this.x, this.y);
    for (const [u, v] of this.crust.pins) {
      const x = u * this.width,
        y = v * this.height;
      if (this.crust.at(u, v).gone) {
        oval(g, x, y + 1, 4.6, 4.5, "#10080696");
      }
      oval(g, x, y + 0.7, 2.85, 2.85, "#120c08ba");
      oval(
        g,
        x,
        y,
        2.25,
        2.25,
        ramp(g, y - 2, 4, "#fff2cb", "#ad854a", "#594533"),
      );
      g.save();
      g.translate(x, y);
      g.rotate(0.8 * this.seed + x);
      rect(g, -1.8, -0.46, 3.6, 0.92, "#231810");
      g.restore();
    }
    g.restore();
  }
}

// A small rising flow just for the wood. Advect the luminous gas upward
// with lateral shear. Multiple hot strips feed the same curling tongues.
class EdgeFlames {
  constructor(width, height, pitch = 1.6) {
    this.pitch = pitch;
    this.w = Math.ceil(width / pitch);
    this.h = Math.ceil(height / pitch);
    this.g = surface(this.w, this.h);
    this.image = this.g.createImageData(this.w, this.h);
    this.a = new Float32Array(this.w * this.h);
    this.b = this.a.slice();
    this.smoke = this.a.slice();
    this.nextSmoke = this.a.slice();
    this.wind = new Float32Array(this.w);
    this.time = 0;
    this.random = soundNoise(902617);
  }
  step(faces) {
    const { a, b, w, h, wind, smoke, nextSmoke } = this;
    const t = (this.time += 1 / 60);
    for (let x = 0; x < w; x++)
      wind[x] =
        0.51 * Math.sin(x * 0.23 - t * 6) +
        0.39 * Math.sin(x * 0.52 + t * 9) +
        0.25 * Math.sin(x * 0.11 + t * 5.2);
    for (let y = 0; y < h - 5; y++) {
      const sway = 0.37 * Math.sin(0.27 * y + t * 11);
      for (let x = 2, i = y * w + x; x < w - 2; x++, i++) {
        const speed = 1.26 + 1.35 * Math.min(1, a[i]) + 0.42 * wind[x];
        const X = x + sway + wind[x] * Math.cos(0.09 * y + t * 3.2);
        const Y = y + speed;
        const u = X | 0,
          v = Y | 0,
          k = u + v * w,
          fx = X - u,
          fy = Y - v;
        const q =
          (1 - fy) * ((1 - fx) * a[k] + fx * a[k + 1]) +
          fy * ((1 - fx) * a[k + w] + fx * a[k + w + 1]);
        // Blend a fraction of the slower gas between successive parcels.
        b[i] = Math.max(0, (q * 0.79 + a[k] * 0.21) * 0.936 - 0.012);
        // The last hot wisps rise more slowly after the fuel is spent.
        const j = i + w;
        const draft = 0.4 * (wind[x] + sway);
        nextSmoke[i] =
          0.97 *
          ((1 - Math.abs(draft)) * smoke[j] +
            Math.abs(draft) * smoke[j + Math.sign(draft)]);
      }
    }
    for (const face of faces) {
      const { x, y, width, wood } = face;
      if (!face.crust.remaining) continue;
      for (let p = 0; p < width; p += 1.5) {
        const range = face.edges[p / 1.5];
        if (!range && face.crust.remaining < face.crust.area) continue;
        const s = wood.strips[Math.floor((p / width) * wood.strips.length)];
        const i = Math.round((x + p) / this.pitch);
        const r = Math.max(22 - p, p - width + 22, 0);
        const arc = Math.sqrt(484 - r * r);
        const pulse =
          0.5 +
          0.35 * Math.sin(i * 0.38 + t * 11 + wind[i] * 1.6) +
          0.25 * Math.sin(i * 0.73 - t * 8) +
          0.22 * Math.sin(i * 0.17 + t * 5.1) +
          0.34 * this.random();
        const top =
          i + w * Math.round((y + (range ? range[0] + 2 : 24 - arc)) / this.pitch);
        const base =
          i + w * Math.round((y + (range ? range[1] : 22 + arc)) / this.pitch);
        const solid = saturate((1 - s.ash) * 1.5);
        const flame =
          (s.burn * 1.38 + s.contact * 0.28 * s.char * solid) * pulse;
        b[top] = Math.max(b[top], flame);
        b[top + w] = Math.max(b[top + w], flame * 0.96);
        b[top + 2 * w] = Math.max(b[top + 2 * w], flame * 0.8);
        b[top + 3 * w] = Math.max(b[top + 3 * w], flame * 0.59);
        b[base] = Math.max(
          b[base],
          (s.burn * 0.86 + s.contact * 0.55 * solid) * pulse,
        );
        if (s.char > 0.83 && s.heat > 0.37 && s.contact < 0.1 && solid)
          nextSmoke[top] +=
            Math.max(0, pulse - 0.72) * (s.heat - 0.37) * (1 - s.burn);
      }
    }
    this.a = b;
    this.b = a;
    this.smoke = nextSmoke;
    this.nextSmoke = smoke;
  }
  draw(g) {
    const p = this.image.data;
    for (let i = 0, k = 0; i < this.a.length; i++, k += 4) {
      const f = this.a[i];
      const mist = this.smoke[i] * 0.65;
      const alpha = Math.min(1, f + mist);
      if (!alpha) {
        p[k + 3] = 0;
        continue;
      }
      p[k] = (255 * f + 170 * mist) / alpha;
      p[k + 1] = (120 * f * f + 189 * mist) / alpha;
      p[k + 2] = (27 * f * f * f + 206 * mist) / alpha;
      p[k + 3] = 255 * alpha;
    }
    this.g.putImageData(this.image, 0, 0);
    g.save();
    g.globalCompositeOperation = "screen";
    g.drawImage(this.g.canvas, 0, 0, this.w * this.pitch, this.h * this.pitch);
    g.restore();
  }
}

// Batch tiny flakes as images. Re-tessellating hundreds of tumbling
// polygons can stall the graphics driver when a large patch lets go.
function ashSheet() {
  const rand = soundNoise(672837);
  const g = surface(24 * 16, 24 * 12 * 4);
  for (let n = 0; n < 16; n++) {
    const edges = new Path2D(),
      shadow = new Path2D();
    shadow.moveTo(0, 0);
    for (let j = 0; j < 8; j++) {
      const a = (j * Math.PI) / 4,
        r = 3.1 + 7.6 * rand();
      const x = Math.cos(a) * r,
        y = Math.sin(a) * r;
      edges.lineTo(x, y);
      if (j < 4) shadow.lineTo(x, y);
    }
    for (let band = 0; band < 48; band++) {
      const v = 80 + 15 * (band % 12),
        hot = Math.floor(band / 12) / 3;
      g.setTransform(1, 0, 0, 1, n * 24 + 12, band * 24 + 12);
      g.fillStyle = `rgb(${v + hot * 120} ${v * 0.96} ${v * (0.9 - 0.67 * hot)})`;
      g.fill(edges);
      g.fillStyle = "#30221470";
      g.fill(shadow);
    }
  }
  return g.canvas;
}

// Material coordinates stay fixed when the notice moves or resizes.
// The thin wooden face collects heat along the grain. Metal conducts in
// both directions and keeps a distinct history of oxidation and soot.
class PlateSurface {
  constructor() {
    this.w = 80;
    this.h = 16;
    this.flux = new Float32Array(this.w);
    this.sample = {};
    const grid = () => new Float32Array(this.w * this.h);
    this.heat = grid();
    this.next = grid();
    this.tint = grid();
    this.carbon = grid();
    this.hot = false;
  }
  step(metal, sources, width, height) {
    const { w, h, heat, next, tint, carbon, sample, flux } = this;
    flux.fill(0);
    let hot = false;
    for (let y = 0, k = 0; y < h; y++)
      for (let x = 0; x < w; x++, k++) {
        let temp = 0,
          soot = 0,
          debt = 0;
        for (const f of sources) {
          if (
            f.air.surfaceGas(
              ((x + 0.5) * width) / w - f.x,
              ((y + 0.5) * height) / h - f.y,
              sample,
            ) &&
            sample.heat > temp
          ) {
            temp = sample.heat;
            soot = sample.soot;
            debt = sample.debt;
          }
        }
        const power = saturate((temp - 0.22) * 1.5);
        if (!metal) {
          flux[x] = Math.max(flux[x], power);
          continue;
        }
        const t = heat[k];
        const diffusion =
          (x ? heat[k - 1] - t : 0) +
          (x + 1 < w ? heat[k + 1] - t : 0) +
          (y ? heat[k - w] - t : 0) +
          (y + 1 < h ? heat[k + w] - t : 0);
        const value = saturate(
          t + 0.085 * diffusion + 0.047 * power * (1 - t) - 0.012 * t,
        );
        next[k] = value < 0.002 ? 0 : value;
        hot ||= next[k] > 0;
        tint[k] = saturate(
          tint[k] + 0.012 * saturate((value - 0.32) * 2.8) * (1 - tint[k]),
        );
        // A cool plate captures carbon from fuel-rich gas. Oxygen at the
        // hot outside of a flame can burn a deposit back off the surface.
        const deposit = 0.056 * soot * power * (1 - t) * saturate(debt * 1.65);
        const clean = 0.04 * power * t * saturate(1 - 1.65 * debt);
        carbon[k] = saturate(
          carbon[k] + deposit * (1 - carbon[k]) - clean * carbon[k],
        );
      }
    this.hot = hot;
    this.heat = next;
    this.next = heat;
  }
}

class Notice extends WoodFace {
  constructor(el, rand) {
    super(el, 4, rand);
    this.surface = new PlateSurface();
    this.delay = 0;
    this.metal = false;
    el.classList.remove("metal");
  }
  replace() {
    this.metal = true;
    this.button.classList.remove("broken");
    this.button.classList.add("metal");
    this.button.style.color = "";
    this.button.style.clipPath = "";
    this.button.style.setProperty("--heat", "0");
  }
  contour() {
    if (!this.metal) super.contour();
  }
  paint() {
    if (!this.metal) return super.paint();
    const { w, h, heat, carbon, tint } = this.surface;
    const { data, width, height } = this.image;
    // Brushed steel, with a straw to violet to blue temper film beneath
    // a separate dull carbon layer. Light on the bevel survives cooling.
    for (const { k, alpha, coal, edge } of this.samples) {
      const x = (k / 4) % width,
        y = Math.floor(k / 4 / width);
      const u = Math.min(w - 1.001, Math.max(0, ((x + 0.5) * w) / width - 0.5));
      const v = Math.min(
        h - 1.001,
        Math.max(0, ((y + 0.5) * h) / height - 0.5),
      );
      const i = Math.floor(u) + w * Math.floor(v);
      const sample = (field) => {
        const a = field[i] + (field[i + 1] - field[i]) * (u % 1);
        const b = field[i + w] + (field[i + w + 1] - field[i + w]) * (u % 1);
        return a + (b - a) * (v % 1);
      };
      const oxide = sample(tint),
        t = sample(heat);
      const shine = 1 - 0.94 * saturate(sample(carbon) * 1.3);
      const base =
        76 +
        coal * 0.82 +
        7 * Math.sin(1.8 * y) +
        24 * Math.sin((12 * x) / width + (2 * y) / height) +
        31 * Math.cos((5 * y) / height) +
        (edge < 1.2 ? 45 : edge < 2.6 ? -35 : 0);
      const gold = saturate(oxide * 5) * saturate(2 - 4 * oxide);
      const blue = saturate((oxide - 0.54) * 3);
      const violet = saturate(1 - Math.abs(oxide - 0.53) * 4);
      data[k] =
        13 + shine * (base + 44 * gold - 53 * blue + 13 * violet) + 68 * t * t;
      data[k + 1] =
        12 + shine * (base + 5 + 6 * gold - 33 * violet - 13 * blue) + 13 * t;
      data[k + 2] =
        13 + shine * (base + 12 - 48 * gold + 41 * blue + 26 * violet);
      data[k + 3] = alpha;
    }
    this.face.putImageData(this.image, 0, 0);
  }
}

class ControlFire {
  constructor(canvas, buttons) {
    this.canvas = canvas;
    this.g = canvas.getContext("2d");
    this.random = soundNoise(crypto.getRandomValues(new Uint32Array(1))[0]);
    this.faces = buttons.map(
      (button, i) => new WoodFace(button, i + 1, this.random),
    );
    this.flakes = [];
    this.broken = false;
    this.active = this.cooling = false;
    this.tail = 0;
  }
  reveal(el) {
    el.hidden = false;
    this.notice = new Notice(el, this.random);
    this.faces.push(this.notice);
    this.layout();
  }
  layout() {
    const a = this.faces[0].button.getBoundingClientRect();
    const b = this.faces[2].button.getBoundingClientRect();
    const label = this.notice?.button.getBoundingClientRect() ?? a;
    const left = Math.min(a.x, label.x) - 62,
      top = Math.min(a.y, label.y) - 108;
    this.width = Math.ceil(b.right - left + 62);
    this.height = 201 + Math.ceil(Math.abs(label.y - a.y));
    this.left = left;
    this.top = top;
    const d = this.coarse ? 1 : Math.min(devicePixelRatio, 2);
    Object.assign(this.canvas.style, {
      left: left + "px",
      top: top + "px",
      width: this.width + "px",
      height: this.height + "px",
    });
    this.canvas.width = this.width * d;
    this.canvas.height = this.height * d;
    this.g.setTransform(d, 0, 0, d, 0, 0);
    for (const face of this.faces) face.layout(left, top, d);
    this.flames = new EdgeFlames(this.width, this.height, this.coarse ? 3.2 : 1.6);
    this.ash = null;
    this.draw();
  }
  shed(f, part) {
    const s = f.wood.strips[Math.floor(part.u * f.wood.strips.length)];
    const rand = this.random;
    const x = (part.u - 0.5) * f.width,
      y = (part.v - 0.5) * 44;
    if (Math.hypot(Math.max(0, Math.abs(x) - f.width / 2 + 22), y) > 22) return;
    const size = 6.5;
    for (let i = 0; i < 4; i++) {
      const r = (i ? 0.125 : 0.5) * size * (0.38 + rand());
      this.flakes.push({
        x: this.left + f.x + f.width / 2 + x,
        y: this.top + f.y + 22 + y,
        size: r,
        hot: s.glow * rand(),
        vx: (rand() - 0.5) * 3,
        vy: rand() * 2 - 1.4,
        angle: rand() * 6,
        spin: (rand() - 0.5) * 0.43,
        light: 165 + rand() * 85,
        age: 0,
        shape: Math.floor(rand() * 16),
      });
    }
  }
  drop(f, group) {
    let area = 0,
      ash = 0;
    for (const p of group) {
      area += p.area;
      ash += p.ash * p.area;
    }
    // White, friable material breaks up as the load comes off. Denser
    // splinters keep their outline, mass and angular momentum.
    if (area < 19) {
      for (const p of group) this.shed(f, p);
      return false;
    }
    const chip = f.fragment(group);
    if (!chip) return false;
    const rand = this.random;
    const mass = Math.sqrt(area) * (1 - (0.5 * ash) / area);
    this.flakes.push({
      chip,
      x: this.left + f.x + chip.x,
      y: this.top + f.y + chip.y,
      size: mass,
      vx: (rand() - 0.5) * 2.1,
      vy: rand() * 0.55,
      hot: 0,
      age: 0,
      angle: 0,
      spin: ((rand() - 0.5) * 0.25) / (1 + mass * 0.025),
      tumble: (rand() - 0.5) * 0.2,
    });
    return true;
  }
  step(impact, point, held = null, present = true) {
    const note = this.notice;
    if (note) {
      if (note.delay && !--note.delay) {
        note.replace();
        this.dirty = true;
      }
      const layer = note.surface;
      const sources = [];
      if (held)
        for (const f of held.match.plumes) {
          const x = held.x + f.x,
            y = held.y + f.y;
          if (
            x >= -154 &&
            x <= held.width + 130 &&
            y >= -24 &&
            y <= held.height + 294
          )
            sources.push({ air: f.air, x, y });
        }
      if (sources.length || layer.hot) {
        layer.step(
          note.metal,
          sources,
          held?.width ?? note.width,
          held?.height ?? note.height,
        );
        this.dirty = true;
      } else layer.flux.fill(0);
    }
    if (
      !impact &&
      !this.active &&
      !this.cooling &&
      !this.flakes.length &&
      !this.dirty
    )
      return;
    for (const p of this.flakes) {
      const dx = p.x - point;
      const draft =
        impact *
        saturate(1 - Math.abs(dx) / 76) *
        saturate(1 - p.y / (innerHeight * 0.38));
      const drag = p.chip
        ? 0.006 + 0.03 / p.size
        : 0.024 + 0.047 / (0.35 + p.size);
      p.vx +=
        (0.8 * Math.sin(p.angle) + draft * Math.tanh(dx / 15) * 8 - p.vx) *
        drag;
      p.vy += 0.29 - (p.vy + draft * 13) * drag;
      p.x += p.vx;
      p.y += p.vy;
      p.angle += p.spin;
      p.hot *= 0.92;
      p.age++;
    }
    if (this.flakes.length)
      this.flakes = this.flakes.filter(
        (p) =>
          p.age < 130 &&
          p.y < innerHeight + (p.chip ? p.chip.width + p.chip.height : 10) &&
          p.y > -20,
      );
    this.cooling = false;
    let hot = false,
      crack = false;
    for (const f of this.faces) {
      if (!f.crust.remaining) continue;
      if (f === note) f.wood.step(0, 0, f.width, note.surface.flux);
      else f.wood.step(impact, this.left + f.x + f.width / 2 - point, f.width);
      if (
        f.crust.step(
          f.wood,
          (part) => {
            this.shed(f, part);
            // A few larger breaks sound through the roar. Dust stays silent.
            if (part.grain > 0.85) crack = true;
          },
          (group) => {
            if (this.drop(f, group)) crack = true;
          },
        )
      ) {
        f.contour();
        if (f === note && !f.crust.remaining) note.delay = 29;
        this.broken ||= !f.crust.pressable;
        this.dirty = true;
      }
      this.cooling ||= f.wood.heat > 0;
      hot ||= f.wood.burn > 0 || f.wood.glow > 0;
      crack ||= f.wood.crack;
    }
    // Once the last visible embers fade, retain the residual heat for
    // a warm restart without repainting the whole header each frame.
    if (!hot && !this.active) return crack;
    if (present) this.flames.step(this.faces);
    this.tail = hot ? 30 : Math.max(0, this.tail - 1);
    this.active = !!this.tail;
    this.dirty = true;
    return crack;
  }
  drawAsh(g, d) {
    if (!this.flakes.length) return;
    const sheet = (this.ash ??= ashSheet());
    g.save();
    for (const p of this.flakes) {
      if (p.chip) {
        const { width, height, canvas } = p.chip;
        const tilt = Math.cos(p.age * p.tumble);
        g.setTransform(d, 0, 0, d, p.x * d, p.y * d);
        g.rotate(p.angle);
        g.scale(1, Math.sign(tilt) * (0.14 + 0.86 * Math.abs(tilt)));
        g.globalAlpha = 0.94;
        g.drawImage(canvas, -width / 2, -height / 2 + 2, width, height);
        g.globalAlpha = 0.52 + 0.48 * Math.abs(tilt);
        g.drawImage(canvas, -width / 2, -height / 2, width, height);
        continue;
      }
      const r = (p.size * d) / 9;
      const aspect = 0.18 + 0.64 * Math.abs(Math.sin(p.angle * 0.75));
      const cs = r * Math.cos(p.angle),
        sn = r * Math.sin(p.angle);
      g.setTransform(cs, sn, -sn * aspect, cs * aspect, p.x * d, p.y * d);
      g.globalAlpha = saturate((125 - p.age) / 55);
      const v = p.light * (0.74 + 0.24 * Math.sin(p.angle));
      const band =
        Math.round((v - 80) / 15) + 12 * Math.round(saturate(p.hot) * 3);
      g.drawImage(sheet, 24 * p.shape, 24 * band, 24, 24, -12, -12, 24, 24);
    }
    g.restore();
  }
  draw() {
    const g = this.g;
    g.clearRect(0, 0, this.width, this.height);
    for (const f of this.faces) {
      if (this.dirty) f.paint();
      g.save();
      g.shadowColor = "#100500bc";
      g.shadowBlur = 7;
      g.shadowOffsetY = 4;
      g.drawImage(f.face.canvas, f.x, f.y, f.width, f.height);
      g.restore();
      f.hardware(g);
      if (f.wood.glow && f.crust.remaining) {
        const light = g.createRadialGradient(
          f.x + f.width / 2,
          f.y + 25,
          0,
          f.x + f.width / 2,
          f.y + 25,
          67,
        );
        light.addColorStop(0, "#ff5c0b69");
        light.addColorStop(1, "#e8380000");
        g.save();
        g.globalCompositeOperation = "screen";
        g.globalAlpha =
          (f.crust.remaining / f.crust.area) *
          f.wood.glow *
          (1 - 0.66 * saturate(f.wood.ash));
        g.fillStyle = light;
        g.fillRect(0, 0, this.width, this.height);
        g.restore();
      }
    }
    if (this.active) this.flames.draw(g);
    this.dirty = false;
  }
}
if (typeof module !== "undefined")
  module.exports = { ButtonWood, AshCrust, PlateSurface };
