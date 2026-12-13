"use strict";

// Weight two adjacent radial samples for both depth directions.
// Light outside the top or bottom of the viewing window falls away.
function depositShell(volume, j, offset, row, a, b, u, v, front, z, span) {
  const r = row[a] * u + row[b] * v,
    g = row[a + 1] * u + row[b + 1] * v,
    blue = row[a + 2] * u + row[b + 2] * v;
  const lo = 3 * (j - offset),
    hi = 3 * (j + offset);
  if (lo >= 0) {
    volume[lo] += r;
    volume[lo + 1] += g;
    volume[lo + 2] += blue;
    if (front) front.layer(j - offset, -z, span, r, g, blue);
  }
  if (hi < volume.length) {
    volume[hi] += r;
    volume[hi + 1] += g;
    volume[hi + 2] += blue;
    if (front) front.layer(j + offset, z, span, r, g, blue);
  }
}

// Only rays that reach the match need a second light integral. Depth
// here runs toward the camera in horizontal gas cells, relative to the
// vertical plane of the candle or burner. Preserve a narrow border for
// filtering the result back onto the wood textures.
class FlameOcclusion {
  constructor(width, height) {
    this.width = width;
    this.height = height;
    const n = width * height;
    this.depth = new Float32Array(n);
    this.covered = new Uint8Array(width).fill(1);
    this.chord = new Float32Array(n);
    this.light = new Float32Array(n * 3);
  }

  trace(nodes, ground, sine, x0, y0, sx, sy, left, right) {
    const { width, height, depth } = this;
    const margin = 26;
    left = Math.max(0, left - 9);
    right = Math.min(width, right + 9);
    if (
      nodes[0].x - margin > x0 + right * sx ||
      nodes.at(-1).x + margin < x0 + left * sx
    )
      return false;
    const cosine = Math.sqrt(1 - sine * sine);
    let hit = false;
    depth.fill(Infinity);
    this.covered.fill(0);
    for (let k = 1; k < nodes.length; k++) {
      const a = nodes[k - 1],
        b = nodes[k];
      const x = b.x - a.x,
        y = b.screenY - a.screenY;
      const d2 = Math.max(1e-6, x * x + y * y);
      const pad = k === 1 ? margin : 14;
      const start = Math.max(
        left,
        Math.ceil((Math.min(a.x, b.x) - pad - x0) / sx),
      );
      const end = Math.min(
        right - 1,
        Math.floor((Math.max(a.x, b.x) + pad - x0) / sx),
      );
      if (start > end) continue;
      const top = Math.max(
        0,
        Math.ceil((Math.min(a.screenY, b.screenY) - pad - y0) / sy),
      );
      const bottom = Math.min(
        height - 1,
        Math.floor((Math.max(a.screenY, b.screenY) + pad - y0) / sy),
      );
      const stretch = Math.sqrt(
        1 + ((b.y - a.y) * cosine + (b.z - a.z) * sine) ** 2 / d2,
      );
      for (let j = top; j <= bottom; j++) {
        const v = y0 + j * sy - a.screenY;
        for (let i = start; i <= end; i++) {
          const u = x0 + i * sx - a.x;
          const along = u * x + v * y;
          const t = Math.max(0, Math.min(1, along / d2));
          const side2 = (u - t * x) ** 2 + (v - t * y) ** 2;
          let z = -Infinity;
          if (side2 < (b.radius + 5) ** 2) {
            const reach =
              Math.sqrt(Math.max(0, b.radius * b.radius - side2)) * stretch;
            z =
              a.y -
              ground +
              t * (b.y - a.y) +
              (v - t * y) * sine +
              cosine * reach;
          }
          if (k === 1) {
            // The dipped coating extends farther along the shaft.
            const r2 =
              u * u + v * v - ((1 - (13 / 19) ** 2) * along * along) / d2;
            if (r2 < (a.radius + 4) ** 2) {
              const reach = Math.sqrt(Math.max(0, a.radius * a.radius - r2));
              z = Math.max(z, a.y - ground + v * sine + cosine * reach);
            }
          }
          if (z === -Infinity) continue;
          this.covered[i] = 1;
          const index = j * width + i;
          if (depth[index] === Infinity || z > depth[index] * sx)
            depth[index] = z / sx;
          hit = true;
        }
      }
    }
    if (!hit) return false;
    this.x0 = x0;
    this.y0 = y0;
    this.sx = sx;
    this.sy = sy;
    this.left = left;
    this.right = right;
    this.light.fill(0);
    this.chord.fill(0);
    return true;
  }

  // Split the projected layers at the surface. A partial depth
  // interval contributes only its visible part.
  layer(i, z, span, r, g, b) {
    const t = Math.min(1, 0.5 + (z - this.depth[i]) / span);
    if (t <= 0) return;
    const p = 3 * i,
      light = this.light;
    light[p] += r * t;
    light[p + 1] += g * t;
    light[p + 2] += b * t;
  }

  // The unrotated slice estimates the rest of the light along a
  // uniform chord. Only the wood receives this second integral.
  slice(i, r, g, b) {
    this.layer(i, 0, Math.max(1, 2 * this.chord[i]), r, g, b);
  }

  expose(camera, i, r, g, b) {
    const k = 3 * i,
      light = this.light;
    const halo = Math.min(1, Math.max(0, 0.5 - this.depth[i] / 28));
    light[k] = camera.expose(light[k] + r * halo);
    light[k + 1] = camera.expose(light[k + 1] + g * halo);
    light[k + 2] = camera.expose(light[k + 2] + b * halo);
  }

  paint(data, index, x, y) {
    const u = (x - this.x0) / this.sx;
    if (u < this.left || u >= this.right - 1) return;
    const v = (y - this.y0) / this.sy;
    if (v < 0 || v >= this.height - 1) return;
    const i = u | 0,
      j = v | 0;
    const a = u - i,
      b = v - j;
    const p = 3 * (j * this.width + i),
      q = p + this.width * 3,
      L = this.light;
    for (let k = 0; k < 3; k++) {
      const color =
        (1 - b) * ((1 - a) * L[p + k] + a * L[p + 3 + k]) +
        b * ((1 - a) * L[q + k] + a * L[q + 3 + k]);
      data[index + k] += (1 - data[index + k] / 255) * color;
    }
  }
}

// Approximate a hot soot continuum with three broad camera channels.
// Heat in the solver is dimensionless. The mapping to color temperature
// and the exposure are display assumptions, not a gas thermometer.
class FlameEmission {
  constructor() {
    this.red = new Float32Array(1601);
    this.green = new Float32Array(1601);
    this.blue = new Float32Array(1601);
    this.opacity = new Float32Array(2049);
    this.display = new Float32Array(8193);
    const radiance = (nm, K) => 1 / (nm ** 5 * Math.expm1(14387769 / (nm * K)));
    const reference = radiance(620, 1900);
    for (let i = 0; i < this.red.length; i++) {
      const T = 865 + 1.06 * Math.min(i, 1200);
      const gain = (12 * Math.min(1, Math.max(0, (i - 330) / 170))) / reference;
      this.red[i] = gain * radiance(620, T);
      this.green[i] = gain * 0.72 * radiance(540, T);
      this.blue[i] = gain * 0.65 * radiance(455, T);
    }
    // Beer-Lambert absorptance approximates the emitting column.
    for (let i = 0; i < this.opacity.length; i++)
      this.opacity[i] = -Math.expm1(-i / 256);
    for (let i = 0; i < this.display.length; i++) {
      const x = i / 512;
      this.display[i] = (255 * x) / Math.sqrt((x + 0.068) * (1 + x));
    }
  }
  depth(soot, fuel, deficit = 0) {
    // A vapor-rich core still contains carbon, but little of it is
    // incandescent. Estimate the entrained-air fraction of the column.
    const excess = fuel / (1 - 0.55 * deficit);
    const squared = excess * excess;
    const tau =
      (3.55 * soot) / (1 + 47 * fuel * fuel + 650 * squared * squared);
    if (tau < 0.04) return tau * (1 - 0.5 * tau);
    const x = Math.min(2048, tau * 256),
      k = Math.min(2047, x | 0);
    return this.opacity[k] + (x - k) * (this.opacity[k + 1] - this.opacity[k]);
  }
  // A thin incandescent layer can cross part of a cell between ticks.
  // Reconstruct gas inside each quadrant before converting to light.
  // A pair of points on each diagonal keeps the two Gauss abscissae
  // along either axis without paying for a full 4 by 4 integration.
  thermal(i, width, heat, soot, fuel, deficit, level = 0) {
    if (level === 3) {
      // One midpoint per cell. Keep the same soot law and spectrum.
      const k = Math.min(1600, Math.max(0, Math.round(heat[i] * 1000)));
      const depth = this.depth(soot[i], fuel[i], deficit[i]);
      this.cellRed = this.red[k] * depth;
      this.cellGreen = this.green[k] * depth;
      this.cellBlue = this.blue[k] * depth;
      return;
    }
    let r = 0,
      g = 0,
      b = 0;
    for (let y = -width; y <= width; y += 2 * width) {
      for (let x = -1; x <= 1; x += 2) {
        const j = i + x,
          k = i + y,
          h = j + y;
        for (let sign = level === 2 ? 0 : -1; sign <= 1; sign += 2) {
          const d = 0.25 + sign * (0.25 / Math.sqrt(3));
          const a = (1 - d) * (1 - d),
            m = d * (1 - d),
            c = d * d;
          const t = a * heat[i] + m * (heat[j] + heat[k]) + c * heat[h];
          if (t < 0.33) continue;
          const index = Math.min(1600, Math.round(t * 1000));
          const depth = this.depth(
            a * soot[i] + m * (soot[j] + soot[k]) + c * soot[h],
            a * fuel[i] + m * (fuel[j] + fuel[k]) + c * fuel[h],
            a * deficit[i] + m * (deficit[j] + deficit[k]) + c * deficit[h],
          );
          r += this.red[index] * depth;
          g += this.green[index] * depth;
          b += this.blue[index] * depth;
        }
      }
    }
    const norm = level === 2 ? 0.25 : 0.125;
    this.cellRed = r * norm;
    this.cellGreen = g * norm;
    this.cellBlue = b * norm;
  }
  sheath(reaction, fuel, deficit) {
    // Fresh reactants coincide around the edge of the vapor pocket.
    const excited = Math.min(1, reaction * 10);
    const rich = fuel * 4.4;
    const squared = rich * rich;
    return (excited ** 2 * (1 - deficit)) / (1 + squared * squared);
  }
  coating(vapor, products, heat) {
    // Hot particles leave the shell with the vapor. The reaction also
    // produces a short orange return as the luminous products rise.
    const hot = Math.min(1, Math.max(0, (heat - 0.39) * 1.43));
    return hot * Math.min(1.1, 2.1 * vapor + 4.2 * products);
  }
  jet(blue, fuel, heat) {
    // Keep the integrated yield for a uniformly hot pulse as the
    // marker retention per tick drops from 0.48 to 0.25.
    const yieldPerTick = (9.5 * 0.75) / 0.52;
    const squared = (fuel / 0.205) ** 2;
    // An optically thin, dilute trail goes dark well before it cools.
    const density = Math.min(1, blue * 54);
    return (
      (yieldPerTick *
        blue *
        density *
        Math.min(1, Math.max(0, (heat - 0.16) * 2.2))) /
      (1 + squared * squared)
    );
  }
  // A camera sees the near and far faces of a luminous shell even when
  // a cut through the middle contains only vapor. Estimate that path by
  // rotating each connected hot interval about its own axis. Keep the
  // original slice near the edges and where the vapor pocket disappears.
  // For an elevated camera a slice of gas projects above and below
  // its center. Each radial segment ends either at a sample in the
  // slice or at a projected row boundary. The first depth moment gives
  // its exact split between the two receiving rows.
  project(
    rgb,
    heat,
    fuel,
    width,
    elevation = 0,
    from = 0,
    to = width,
    premix = null,
    front = null,
    fast = false,
  ) {
    if (this.row?.length !== 3 * width) this.row = new Float32Array(3 * width);
    if (this.volume?.length !== 3 * heat.length)
      this.volume = new Float32Array(3 * heat.length);
    const [red, green, blue] = rgb;
    const row = this.row,
      volume = this.volume;
    volume.fill(0);
    const spacing = elevation > 0 ? 1 / elevation : Infinity;
    for (let start = 0; start < heat.length; start += width) {
      const end = start + width;
      let i = start + from;
      while (i < start + to) {
        if (!(heat[i] >= 0.29)) {
          i++;
          continue;
        }
        const a = i;
        let maximum = 0;
        while (i < end && heat[i] >= 0.29) {
          maximum = Math.max(maximum, fuel[i++]);
          // A cold stream bounded by two hot faces is the inside
          // of one shell. Leave gaps of open air between flames.
          if (premix && i < end && heat[i] < 0.29 && premix[i] > 0.04) {
            let next = i;
            while (next < end && heat[next] < 0.29 && premix[next] > 0.04)
              next++;
            if (next < end && heat[next] >= 0.29)
              while (i < next) maximum = Math.max(maximum, fuel[i++]);
          }
        }
        if (!front && (i - a < 3 || maximum <= 0.04)) continue;
        const b = i - 1;
        const left =
          a - (a === start ? 0 : (heat[a] - 0.29) / (heat[a] - heat[a - 1]));
        const right =
          b + (b + 1 === end ? 0 : (heat[b] - 0.29) / (heat[b] - heat[b + 1]));
        const center = (left + right) / 2,
          radius = (right - left) / 2;
        if (front) {
          for (let j = a; j <= b; j++)
            front.chord[j] = Math.sqrt(
              Math.max(0, radius * radius - (j - center) ** 2),
            );
          if (i - a < 3 || maximum <= 0.04) continue;
        }
        const axis = center - a,
          last = b - a;
        for (let j = a, k = 0; j <= b; j++) {
          row[k++] = red[j];
          row[k++] = green[j];
          row[k++] = blue[j];
        }
        for (let j = a; j <= b; j++) {
          // A thin premixed sheet has a shorter path through the center
          // than through either tangent. Keep those bright edges distinct.
          const mix = Math.min(
            premix && premix[j] > 0.04 ? 0.53 : 0.76,
            (fuel[j] - 0.04) * 4,
          );
          if (mix <= 0) continue;
          const x = j - center,
            near = Math.abs(x);
          red[j] *= 1 - mix;
          green[j] *= 1 - mix;
          blue[j] *= 1 - mix;
          // Half the integrated light travels through each side of
          // the shell. Preserve the exposure of a uniform column.
          const gain = (3 * mix) / (4.3 * radius);
          // Depth only moves light vertically in the camera image.
          // An overlap at the edge of a halo should not force a second
          // depth integral through every ray of a wide flame.
          const occluder = front && front.covered[j - start] ? front : null;
          if (fast && elevation > 0) {
            // Integrate a slab per projected row. Wider intervals can
            // introduce bands in the jet. Keep both radial samples, clipping
            // the first and last slab to preserve the total chord length.
            const chord = Math.sqrt(Math.max(0, radius * radius - x * x));
            for (let z = 0, offset = 0; z < chord; offset++) {
              const end = Math.min(chord, (offset + 0.5) * spacing);
              const mid = 0.5 * (z + end),
                r = Math.sqrt(x * x + mid * mid);
              const l = Math.max(0, axis - r),
                h = Math.min(last, axis + r);
              const a = 3 * (l | 0),
                b = 3 * (h | 0);
              const a1 = Math.min(a + 3, 3 * last),
                b1 = Math.min(b + 3, 3 * last);
              const weight = gain * (end - z) * 0.5;
              const lw = weight * (1 - x / r),
                rw = weight * (1 + x / r);
              const u = lw * (l - (l | 0)),
                v = rw * (h - (h | 0));
              const lo = 3 * (j - offset * width),
                hi = 3 * (j + offset * width);
              const back =
                occluder && lo >= 0 && occluder.depth[lo / 3] !== Infinity;
              const near =
                occluder &&
                hi < volume.length &&
                occluder.depth[hi / 3] !== Infinity;
              let rr, gg;
              for (let k = 0; k < 3; k++) {
                const q =
                  row[a + k] * (lw - u) +
                  row[a1 + k] * u +
                  row[b + k] * (rw - v) +
                  row[b1 + k] * v;
                if (lo >= 0) volume[lo + k] += q;
                if (hi < volume.length) volume[hi + k] += q;
                if (back || near) {
                  if (k === 0) rr = q;
                  else if (k === 1) gg = q;
                  else {
                    const span = Math.max(1, end - z);
                    if (back) occluder.layer(lo / 3, -mid, span, rr, gg, q);
                    if (near) occluder.layer(hi / 3, mid, span, rr, gg, q);
                  }
                }
              }
              z = end;
            }
            continue;
          }
          // Radius r² = x² + z². The two sides of the profile have
          // weights (1 ± x/r)/2. Integrate the constant and linear
          // terms once per segment and use the weights for all colors.
          for (let sign = -1; sign <= 1; sign += 2) {
            let r = near,
              z = 0,
              offset = 0,
              edge = spacing;
            const start = axis + sign * r;
            let k = sign < 0 ? Math.ceil(start) : Math.floor(start);
            while (r < radius) {
              const next = k + sign;
              let end = Math.min(radius, sign * (next - axis));
              let depth = Math.sqrt(Math.max(0, end * end - x * x));
              const split = depth > edge;
              if (split) {
                depth = edge;
                end = Math.sqrt(x * x + depth * depth);
              }
              const dz = depth - z;
              // Integral of x/r. On the axis the contribution is zero.
              const arc = x === 0 ? 0 : x * Math.log((end + depth) / (r + z));
              const area = 0.5 * (dz + sign * arc);
              const moment =
                0.25 * (depth * end - z * r + x * arc) + 0.5 * sign * x * dz;
              const r0 = sign * (k - axis);
              const w = moment - r0 * area;
              const a0 = 3 * Math.max(0, Math.min(last, k));
              const a1 = 3 * Math.max(0, Math.min(last, next));
              // With z dz = r dr, the first moments are polynomials.
              const dr = end - r;
              const za = dr * ((end + r) * 0.25 + sign * x * 0.5);
              const zm =
                dr *
                ((end * end + end * r + r * r) / 6 +
                  sign * x * (end + r) * 0.25);
              const far = elevation * za - offset * area;
              const fw = elevation * (zm - r0 * za) - offset * w;
              const delta = offset * width;
              depositShell(
                volume,
                j,
                delta,
                row,
                a0,
                a1,
                gain * (area - w - far + fw),
                gain * (w - fw),
                occluder,
                (z + depth) / 2,
                Math.max(1, dz),
              );
              if (far > 0)
                depositShell(
                  volume,
                  j,
                  delta + width,
                  row,
                  a0,
                  a1,
                  gain * (far - fw),
                  gain * fw,
                  occluder,
                  (z + depth) / 2,
                  Math.max(1, dz),
                );
              r = end;
              z = depth;
              if (!split) k = next;
              if (depth >= edge) {
                offset++;
                edge = (offset + 1) * spacing;
              }
            }
          }
        }
      }
    }
    for (let start = from; start < heat.length; start += width)
      for (let i = start, k = 3 * start; i < start + to - from; i++) {
        if (front && front.depth[i] !== Infinity)
          front.slice(i, red[i], green[i], blue[i]);
        red[i] += volume[k++];
        green[i] += volume[k++];
        blue[i] += volume[k++];
      }
  }
  // Integrate direct radiance before the display curve or bloom. A
  // bright core can still brighten the room after its image looks white.
  // The weights and exposure describe the virtual camera, in solver units.
  lamp(red, green, blue, dim) {
    const peak = Math.max(red, green, blue, 1e-9);
    const power = (0.64 * red + 1.55 * green + 0.16 * blue) * (1 + 0.65 * dim);
    const response = (x) => x / Math.sqrt((x + 65) * (x + 885));
    return {
      red: 255 * Math.sqrt(red / peak),
      green: 255 * Math.sqrt(green / peak),
      blue: 255 * Math.sqrt(blue / peak),
      diffuse: response(power),
      gloss: response(power * 1.32),
    };
  }
  expose(linear) {
    return this.display[Math.min(8192, Math.round(linear * 512))];
  }
}

// A hot pocket at approximately constant pressure is less dense than the
// air around it. Its density gradient bends a ray toward the cooler side.
// Encode the displaced view as weights for four nearby samples, followed
// by a fifth mask for attenuation by incandescent particles.
class HeatOptics {
  constructor(width, height) {
    this.width = width;
    this.height = height;
    this.density = new Float32Array(width * height);
  }
  trace(heat, soot, reach, mask) {
    const w = this.width,
      h = this.height,
      n = w * h,
      plane = n * 4;
    const rho = this.density;
    for (let i = 0; i < n; i++) rho[i] = 1 / (1 + 4.2 * heat[i]);
    mask.fill(0);
    let left = w,
      right = -1,
      top = h,
      bottom = -1;
    for (let y = 1; y < h - 1; y++) {
      const depth = reach[y],
        fade = Math.min(1, y / 10, (h - 1 - y) / 10);
      for (let x = 1, i = y * w + 1; x < w - 1; x++, i++) {
        const dx = rho[i + 1] - rho[i - 1],
          dy = rho[i + w] - rho[i - w];
        const veil = soot[i] * Math.max(0, heat[i] - 0.22);
        const slope = Math.abs(dx) + Math.abs(dy);
        if (slope < 0.003 && veil < 0.005) continue;
        const edge = Math.min(fade, x / 10, (w - 1 - x) / 10);
        const gain = (edge * depth) / (1 + depth * slope);
        const ax = Math.abs(dx) * gain,
          ay = Math.abs(dy) * gain;
        const j = i * 4 + 3;
        // Horizontal samples are drawn first. The vertical pair covers
        // a fraction of those, so compensate to keep diagonal motion even.
        mask[j + (dx > 0 ? plane : 0)] = (255 * ax) / (1 - ay);
        mask[j + (dy > 0 ? 3 : 2) * plane] = 255 * ay;
        mask[j + 4 * plane] = 255 * edge * Math.min(0.42, veil * 0.39);
        left = Math.min(left, x);
        right = Math.max(right, x);
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);
      }
    }
    if (right < left) return null;
    return {
      x: left - 1,
      y: top - 1,
      w: right - left + 3,
      h: bottom - top + 3,
    };
  }
}
if (typeof module !== "undefined") {
  module.exports = FlameEmission;
  module.exports.HeatOptics = HeatOptics;
  module.exports.FlameOcclusion = FlameOcclusion;
}
