"use strict";

function sampleWax(field, i, a, b, n, stride = 1) {
  const j = i + n * stride;
  return (
    (1 - b) * ((1 - a) * field[i] + a * field[i + stride]) +
    b * ((1 - a) * field[j] + a * field[j + stride])
  );
}

// The visible ellipse maps one unit of distance toward the camera to
// .52 screen units. Start the ray at this projected point on the pool,
// with the receding wick foot at the origin of the reflective plane.
function waxRay(out, x, y, rootY, slopeX, slopeY, wave) {
  const sine = 0.52,
    cosine = Math.sqrt(1 - sine * sine);
  const dot = sine - cosine * slopeY;
  const q = (2 * dot) / (1 + slopeX * slopeX + slopeY * slopeY);
  const back = cosine + q * slopeY;
  const across = (y - rootY + cosine * wave) / sine;
  out.dot = dot;
  if (across <= 0 || q <= sine || back <= 0) return false;
  const distance = across / back;
  out.x = x - q * slopeX * distance;
  out.y = rootY - cosine * (wave + distance * (q - sine));
  return true;
}

// The gas grid travels with the match. Drop the source to the plane
// of the liquid along the vertical, retaining the actual depth of the
// burning wood. XY on the image is measured from the wax center.
function matchPlane(cup, view, drop, X, Y, depth) {
  const size = cup.radius / 101;
  const lip = 6.5 + drop;
  const center = view.project(cup.y, cup.height) + lip * size;
  return {
    size,
    lip,
    center,
    x: (X - cup.x) / size,
    y: (Y - center) / size,
    foot: ((depth - cup.y) * view.sine) / size,
  };
}

function matchRay(out, plane, x, y, u, v, wave) {
  if (!waxRay(out, x, 0.52 * y, plane.foot, u, v, wave)) return false;
  // The path back to the flame must clear the inner edge of the lip.
  const lift = Math.sqrt(1 - 0.52 * 0.52) * wave;
  const reach = Math.min(1, (plane.lip - lift) / (plane.foot - out.y - lift));
  const edgeX = x + (out.x - x) * reach;
  const edgeY = y + (plane.foot / 0.52 - y) * reach;
  if (edgeX * edgeX + edgeY * edgeY > 97 * 97) return false;
  out.x = (out.x - plane.x) * plane.size;
  out.y = (out.y - plane.y) * plane.size;
  return true;
}

// A liquid dielectric reflects more at grazing angles. Use one
// approximate normal-incidence reflectance for both flame spectra.
function waxReflectance(dot, u, v) {
  const cosine = Math.min(1, Math.max(0, dot / Math.sqrt(1 + u * u + v * v)));
  return 0.036 + 0.964 * (1 - cosine) ** 5;
}

function sampleReturn(ray, rgb, light, x, y, u, v) {
  if (x < 0 || x >= W - 1 || y < 0 || y >= H - 1) return false;
  const j = Math.floor(x) + W * Math.floor(y),
    a = x % 1,
    b = y % 1;
  const red = sampleWax(rgb[0], j, a, b, W),
    green = sampleWax(rgb[1], j, a, b, W),
    blue = sampleWax(rgb[2], j, a, b, W);
  if (red + green + blue < 0.001) return false;
  // Attenuate in linear light, before the display shoulder.
  const gain = waxReflectance(ray.dot, u, v);
  ray.red = light.expose(gain * red);
  ray.green = light.expose(gain * green);
  ray.blue = light.expose(gain * blue);
  return ray.red + ray.green + ray.blue > 0;
}

// The brass stays in the room lighting pass. Reconstruct the wax in the
// plane of the cup, then draw the cotton and the actual reflected plume.
class CandleSurface {
  constructor(wax, density = 2) {
    this.wax = wax;
    // Match material samples to the projected cup. The thermal grid,
    // melt history and wick simulation are independent of the texture.
    const width = 192 * density,
      height = 100 * density;
    this.surface = surface(width, height);
    if (density <= 1) {
      this.fibres = surface(96, 112);
      this.fibres.setTransform(2, 0, 0, 2, 48, 40);
    }
    this.color = this.surface.createImageData(width, height);
    this.image = this.surface.createImageData(width, height);
    this.samples = [];
    this.wetSamples = [];
    this.shade = new Float32Array(48 * 48);
    this.glow = new Float32Array(48 * 48);
    this.waveX = new Float32Array(wax.liquid.length);
    this.waveY = new Float32Array(wax.liquid.length);
    this.slopeX = new Float32Array(wax.liquid.length);
    this.slopeY = new Float32Array(wax.liquid.length);
    this.front = new Float32Array(wax.liquid.length);
    this.day = new Float32Array(wax.liquid.length);
    this.cotton = new Float32Array(wax.braid.length);
    const { pitch, side } = wax;
    for (let j = 0; j < height; j++)
      for (let i = 0; i < width; i++) {
        const x = (i + 0.5) / density - 96,
          y = ((j + 0.5) / density - 50) / 0.52;
        const r = Math.sqrt(x * x + y * y) / 95;
        if (r >= 1) continue;
        const k = 4 * (i + width * j);
        const gx = x / pitch + 40,
          gy = y / pitch + 40;
        const index = Math.floor(gx) + side * Math.floor(gy);
        const a = gx % 1,
          b = gy % 1;
        const grain = (Math.random() + Math.random() - 1) * 11;
        const cloudy =
          1.5 * Math.sin(x * 0.21 + y * 0.29) * Math.sin(y * 0.31) +
          1.4 * Math.sin(y * 0.47 - x * 0.58);
        const rho = Math.hypot(x - wax.rootX, y - wax.rootY);
        // A thin film climbs the cotton. Its slope falls away rapidly.
        const climb = -0.047 / (1 + (rho / 5) ** 2) ** 2;
        this.color.data[k + 3] = 255 * clamp((1 - r) / 0.22);
        this.samples.push({
          k,
          index,
          a,
          b,
          texture: grain + cloudy,
          x,
          y,
          wet: 0,
          u: 0,
          v: 0,
          wave: 0,
          visibility: 1,
          dx: 0,
          dy: 0,
          cottonX: (x - wax.rootX) * climb,
          cottonY: (y - wax.rootY) * climb,
          contact: 1 / (1 + (rho / 8) ** 3),
          light: 1 / (1 + (rho / 49) ** 2),
          ambient:
            193 -
            36 * r ** 2 +
            0.29 * y -
            0.126 * x -
            25 * Math.exp(-(((rho - 13) / 8) ** 2)) +
            29 * Math.exp(-(((x + 22) / 9) ** 2 + ((y - 2) / 11) ** 2)),
          // An uneven rim catches a narrow strip of window light at the
          // rear left, and the amber flame on the far side of the pool.
          rim: (0.56 * y + 0.5 * x) / (rho + 3) + 0.07 * cloudy + 0.019 * grain,
          shimmer: 0.5 + 0.5 * Math.cos(0.11 * x + 0.21 * y + cloudy * 0.3),
        });
      }
  }
  daylight(cup, nodes) {
    // Skip match updates far to the right or in front of the cup.
    // The window is behind and to the left of both objects.
    const near =
      nodes.some((p) => p.x < cup.x + cup.radius + 30) &&
      nodes.some((p) => p.y < cup.y + cup.radius + 30);
    const match = near ? nodes : null;
    const { tip, recession } = this.wax;
    if (
      this.cup === cup &&
      this.match === match &&
      Math.abs(this.tipX - tip.x) < 0.2 &&
      Math.abs(this.tipY - tip.y) < 0.2 &&
      Math.abs(this.drop - recession) < 0.25
    )
      return;
    this.match = match;
    this.cup = cup;
    this.tipX = tip.x;
    this.tipY = tip.y;
    this.drop = recession;
    TableSpace.waxDaylight(cup, this.wax, match, this.day, this.cotton);
    this.revision = undefined;
    this.cordLight = undefined;
  }

  normals(field, u, v, gain) {
    const n = this.wax.side;
    for (let i = n + 1; i < field.length - n - 1; i++) {
      u[i] = gain * (field[i + 1] - field[i - 1]);
      v[i] = gain * (field[i + n] - field[i - n]);
    }
  }

  // Solid wax scatters light. Liquid wax reveals the darker cup and
  // reflects it at the sloping meniscus. Freeze a thin satin skin over
  // areas that have already run, instead of restoring virgin wax.
  material(intensity, dim) {
    const { liquid: phase, history, side: n, revision } = this.wax;
    const room = 1 - 0.715 * dim;
    // The moving specular reflection still samples the flame every
    // frame. Rebuild the slower-changing diffuse wax about ten times
    // per second on the small raster, or immediately on a light change.
    if (
      (this.revision === revision ||
        (this.wax.coarse && this.wax.ticks - this.materialTick < 6)) &&
      this.dim === dim &&
      Math.abs(this.lastLight - intensity) < 0.08
    )
      return;
    this.revision = revision;
    this.materialTick = this.wax.ticks;
    this.dim = dim;
    this.lastLight = intensity;
    const data = this.color.data;
    this.wetSamples.length = 0;
    const light = intensity * (1.83 + 1.06 * dim);
    // Smooth across a few cells at the surface, while the underlying
    // thermal front can advance sharply from one cell to its neighbor.
    const liquid = this.front;
    for (let i = n + 1; i < phase.length - n - 1; i++)
      liquid[i] =
        (phase[i] * 4 +
          2 * (phase[i - 1] + phase[i + 1] + phase[i - n] + phase[i + n]) +
          phase[i - n - 1] +
          phase[i - n + 1] +
          phase[i + n - 1] +
          phase[i + n + 1]) /
        16;
    // The surface climbs the solid edge of the pool. Let the
    // depression deepen gradually as the wax warms.
    this.normals(
      liquid,
      this.slopeX,
      this.slopeY,
      -(0.155 + 0.082 * this.wax.pool),
    );
    for (const s of this.samples) {
      const { index: i, a, b, k } = s;
      const f = sampleWax(liquid, i, a, b, n);
      const peak = sampleWax(history, i, a, b, n);
      const q = clamp((f - 0.18) * 1.62);
      const wet = q * q * (3 - 2 * q);
      const rim = 4 * wet * (1 - wet);
      const inside = clamp((f - 0.48) * 6) * clamp((1 - f) * 3.2);
      const warm = s.light * light;
      const set = peak * (1 - wet);
      const base =
        s.ambient +
        (0.68 - 0.61 * wet) * s.texture -
        13 * set -
        54 * wet -
        28 * s.contact;
      const shadow = (13 + 13 * s.rim) * inside + (-3 + 8 * s.rim) * rim;
      const sparkle = clamp(-s.rim * 2 - 0.52) ** 3 * (0.28 + 0.72 * s.shimmer);
      const visibility = (s.visibility = sampleWax(this.day, i, a, b, n));
      const ambient = visibility * room * (base - shadow);
      const specular =
        visibility * room * (set * 8 * s.shimmer + rim * sparkle * 56) +
        light * rim * (sparkle * 43 + 5 * s.shimmer);
      const scatter =
        warm * (1 - 0.33 * wet - 0.16 * s.contact - 0.19 * inside);
      data[k] = ambient + specular + scatter * 194 + warm * 12 * rim;
      data[k + 1] =
        ambient * (0.88 - 0.1 * wet) + specular + scatter * 104 + dim * 3;
      data[k + 2] =
        ambient * (0.675 - 0.17 * wet) +
        specular * 1.12 +
        scatter * 31 +
        dim * 10;
      if (wet) {
        s.wet = wet;
        s.dx = sampleWax(this.slopeX, i, a, b, n) + s.cottonX;
        s.dy = sampleWax(this.slopeY, i, a, b, n) + s.cottonY;
        this.wetSamples.push(s);
      }
    }
    this.image.data.set(data);
    if (!this.wetSamples.length) this.surface.putImageData(this.image, 0, 0);
  }

  // Project the braid into a small optical mask in the plane of the
  // burning gas. Keep the returning ember separate from the dark fibers.
  wickImage() {
    const { braid } = this.wax,
      shade = this.shade,
      glow = this.glow;
    shade.fill(0);
    glow.fill(0);
    for (const p of braid) {
      const x = p.x + 24,
        y = p.y + 12;
      const ember = p.char * p.heat * p.heat * clamp((p.t - 0.54) * 2.2);
      for (let v = Math.floor(y) - 5; v <= y + 5; v++)
        for (let u = Math.floor(x) - 5; u <= x + 5; u++) {
          const j = u + 48 * v,
            d2 = (x - u) ** 2 + (y - v) ** 2;
          // Match the thick base, fine charred tip and softened outline.
          const radius = p.radius;
          const w = clamp((radius * radius + 4 - d2) / 8);
          shade[j] = Math.max(shade[j], w * w * (0.64 + 0.36 * p.char));
          glow[j] = Math.max(glow[j], w * ember);
        }
    }
  }

  // Reflect the view vector about the local normal and intersect it
  // with the vertical plane through the cotton. Coordinates in the cup
  // run right, toward the viewer and up. The ellipse projects depth by .52.
  reflect(rgb, light, intensity, dim, size = 1) {
    const { tip, braid, height, side: n, pitch, moving } = this.wax;
    const base = this.color.data,
      data = this.image.data;
    const room = 1 - 0.715 * dim;
    const root = braid[0];
    const ray = {};
    this.wickImage();
    if (moving) this.normals(height, this.waveX, this.waveY, 1 / (2 * pitch));
    for (const s of this.wetSamples) {
      const { k, index: i, a, b, wet } = s;
      let u = s.dx,
        v = s.dy;
      if (moving) {
        u += sampleWax(this.waveX, i, a, b, n);
        v += sampleWax(this.waveY, i, a, b, n);
      }
      const wave = moving ? sampleWax(height, i, a, b, n) : 0;
      s.u = u;
      s.v = v;
      s.wave = wave;
      const visible = waxRay(
        ray,
        s.x - 6,
        18.5 + 0.52 * s.y,
        root.y,
        u,
        v,
        wave,
      );
      // The meniscus reflects a soft window broken up by local slope.
      const sx = (s.x + 40 + 122 * u + 0.2 * s.y) / 20;
      const sy = (s.y + 23 - 0.005 * s.x * s.x + 142 * v) / 9;
      const window = 1 / (1 + sx * sx + sy * sy);
      const fresnel = clamp(0.5 - ray.dot + 0.21);
      const sky = s.visibility * room * (48 + 92 * fresnel) * window * window;
      const amber = intensity * clamp(-v * 6) * clamp(1 - Math.abs(u) * 5) * 66;
      let r = sky + amber,
        g = sky + 0.62 * amber,
        blue = sky * 1.1 + 0.27 * amber;
      let dark = 0;
      if (visible) {
        const { x, y } = ray;
        const X = x + 24,
          Y = y + 12;
        if (X >= 0 && X < 47 && Y >= 0 && Y < 47) {
          const j = Math.floor(X) + 48 * Math.floor(Y);
          dark = sampleWax(this.shade, j, X % 1, Y % 1, 48) * 0.39;
          const hot = sampleWax(this.glow, j, X % 1, Y % 1, 48);
          r += hot * 91;
          g += hot * 19;
          blue += hot * 5;
        }
        if (intensity) {
          // The cup is smaller on narrow screens, while gas cells
          // retain their size in room coordinates.
          const gx = CX + ((x - tip.x) * size) / CELL,
            gy = CY + ((y - tip.y) * size) / CELL;
          if (sampleReturn(ray, rgb, light, gx, gy, u, v)) {
            r += (1 - dark) * ray.red;
            g += (1 - dark) * ray.green;
            blue += (1 - dark) * ray.blue;
          }
        }
      }
      const transmission = 1 - wet * dark;
      data[k] = base[k] * transmission + r * wet;
      data[k + 1] = base[k + 1] * transmission + g * wet;
      data[k + 2] = base[k + 2] * transmission + blue * wet;
    }
  }

  // Return the live radiance of each passing match flame. The gas
  // buffer is shared, so finish one reflection before shading the next.
  reflectMatch(c, cup, plane, rgb, light) {
    const { size, foot, center } = plane;
    if (
      !this.wetSamples.length ||
      Math.abs(plane.x) > 270 ||
      foot > 53 ||
      foot < -365
    )
      return;
    const layer = (this.mirror ??= surface(
      this.image.width,
      this.image.height,
    ));
    const film = (this.returned ??= layer.createImageData(
      this.image.width,
      this.image.height,
    ));
    const dst = film.data;
    dst.fill(0);
    const ray = {};
    let lit = false;
    for (const s of this.wetSamples) {
      if (!matchRay(ray, plane, s.x, s.y, s.u, s.v, s.wave)) continue;
      const x = CX + ray.x / CELL,
        y = CY + ray.y / CELL;
      if (!sampleReturn(ray, rgb, light, x, y, s.u, s.v)) continue;
      const k = s.k;
      dst[k] = ray.red;
      dst[k + 1] = ray.green;
      dst[k + 2] = ray.blue;
      // Keep the actual braid in front of the return.
      let visible = s.wet;
      const X = s.x + 18,
        Y = 30.5 + 0.52 * s.y;
      if (X >= 0 && X < 47 && Y >= 0 && Y < 47)
        visible *=
          1 -
          sampleWax(
            this.shade,
            Math.floor(X) + 48 * Math.floor(Y),
            X % 1,
            Y % 1,
            48,
          );
      dst[k + 3] = 255 * visible;
      lit = true;
    }
    if (!lit) return;
    layer.putImageData(film, 0, 0);
    c.save();
    c.translate(cup.x, center);
    c.scale(size, size);
    c.beginPath();
    c.ellipse(0, -this.wax.recession, 95, 49.4, 0, 0, Math.PI * 2);
    c.clip();
    c.globalCompositeOperation = "screen";
    c.globalAlpha = clamp((34 - this.wax.recession) / 2.7);
    c.drawImage(layer.canvas, -96, -50, 192, 100);
    c.restore();
  }

  draw(c, intensity, dim, rgb, light, wind, size = 1) {
    this.material(intensity, dim);
    if (this.wetSamples.length) {
      this.reflect(rgb, light, intensity, dim, size);
      this.surface.putImageData(this.image, 0, 0);
    }
    // The cup and its rolled rim stay fixed while the exposed disc,
    // reflection and wick move down. Clip them against the near lip.
    const drop = this.wax.recession;
    c.save();
    if (drop > 0.12) {
      c.beginPath();
      c.ellipse(-6, 18.5, 95, 49.4, 0, 0, 2 * Math.PI);
      c.clip();
      const wall = c.createLinearGradient(-99, 0, 88, 0);
      const gain = 1 - 0.715 * dim + 0.95 * intensity;
      for (const [at, r] of [
        [0, 38],
        [0.17, 97],
        [0.31, 59],
        [0.56, 76],
        [0.71, 125],
        [0.88, 57],
        [1, 34],
      ]) {
        const v = r * gain;
        wall.addColorStop(at, `rgb(${v},${v * 0.64},${v * 0.34})`);
      }
      c.fillStyle = wall;
      c.fillRect(-102, -32, 192, 101);
    }
    c.translate(0, drop);
    // As the last film thins the dark brass base shows through.
    const film = clamp((34 - drop) / 2.7);
    const root = this.wax.braid[0];
    if (film < 1) {
      // A stamped wick holder at the bottom catches the last firelight.
      c.save();
      c.translate(root.x, root.y);
      c.scale(1, 0.52);
      const metal = c.createLinearGradient(-19, -8, 17, 8);
      metal.addColorStop(0, "#31211a");
      metal.addColorStop(0.31, "#958574");
      metal.addColorStop(0.55, "#514333");
      metal.addColorStop(0.86, "#c0a16b");
      metal.addColorStop(1, "#40392d");
      c.globalAlpha = clamp(0.9 - 0.54 * dim + 0.52 * intensity);
      oval(c, 0, 0, 23, 23, "#1b0e09");
      oval(c, 0, -1, 22, 22, metal);
      oval(c, 0, -1, 16, 16, "#130e0a66");
      oval(c, 0, -1, 14, 14, metal);
      for (let j = 0; j < 3; j++) {
        c.rotate((2 * Math.PI) / 3);
        oval(c, 0, 15, 2.7, 1.7, "#261810");
      }
      c.restore();
    }
    c.globalAlpha = film;
    c.drawImage(this.surface.canvas, -102, -31.5, 192, 100);
    c.globalAlpha = 1;
    const contact = c.createRadialGradient(0, 0, 0, 0, 0, 13);
    contact.addColorStop(0, "#210b00e3");
    contact.addColorStop(0.44, "#2f130462");
    contact.addColorStop(1, "#31130300");
    c.save();
    c.translate(root.x, root.y);
    c.scale(1, 0.52);
    oval(c, 0, 0, 13, 13, contact);
    c.restore();
    c.restore();
    if (intensity) {
      // Transmitted light under the surface, and a narrow return on the
      // rolled brass. Keep this part live between thermal steps.
      c.save();
      c.globalCompositeOperation = "lighter";
      c.globalAlpha = clamp(intensity * (1.06 + dim * 0.62));
      c.translate(-6, 20);
      c.scale(1, 0.54);
      glow(4 + wind * 6, 0, 109, "#ff963765");
      const y = (root.y + drop - 20) / 0.54;
      const mount = c.createRadialGradient(root.x + 6, y, 2, root.x + 6, y, 9);
      mount.addColorStop(0, "#ffb54b00");
      mount.addColorStop(0.34, "#ffc67755");
      mount.addColorStop(0.55, "#ffa14518");
      mount.addColorStop(1, "#ffa14500");
      c.globalAlpha *= clamp(this.wax.pool * 6);
      oval(c, root.x + 6, y, 10, 10, mount);
      c.restore();
      c.save();
      const rim = c.createLinearGradient(-105, 0, 95, 0);
      rim.addColorStop(0, "#ff902100");
      rim.addColorStop(0.29, "#ff933693");
      rim.addColorStop(0.52 + clamp(wind * 0.025, -0.1, 0.1), "#ffc471ef");
      rim.addColorStop(0.78, "#ff902177");
      rim.addColorStop(1, "#ff902100");
      c.strokeStyle = rim;
      c.globalCompositeOperation = "lighter";
      c.globalAlpha = clamp(intensity * (1 + 0.67 * dim));
      c.lineWidth = 1.3;
      c.beginPath();
      c.ellipse(-5, 12, 100, 57, 0, 0, Math.PI);
      c.stroke();
      c.restore();
    }
    c.save();
    c.translate(0, drop);
    // Hundreds of individual strands may project onto just a few
    // phone pixels. Reuse the braid between visible changes, keeping
    // the ember and the light on the surrounding wax live.
    if (this.fibres) {
      const tip = this.wax.tip;
      if (
        this.cordLight === undefined ||
        Math.abs(this.cordLight - intensity) > 0.045 ||
        Math.abs(this.cordHeat - tip.heat) > 0.035 ||
        Math.abs(this.cordChar - tip.char) > 0.02 ||
        this.cordDim !== dim ||
        this.cordRevision !== this.wax.revision
      ) {
        this.fibres.clearRect(-24, -20, 48, 56);
        this.cord(this.fibres, dim, intensity);
        this.cordLight = intensity;
        this.cordHeat = tip.heat;
        this.cordChar = tip.char;
        this.cordDim = dim;
        this.cordRevision = this.wax.revision;
      }
      c.drawImage(this.fibres.canvas, -24, -20, 48, 56);
    } else this.cord(c, dim, intensity);
    const tip = this.wax.tip;
    if (tip.heat > 0.02) {
      c.globalCompositeOperation = "lighter";
      c.globalAlpha = tip.heat;
      glow(tip.x, tip.y, 14, "#ff35009c");
    }
    c.restore();
  }

  cord(c, dim, intensity) {
    const { braid } = this.wax;
    c.save();
    c.lineCap = "round";
    c.lineJoin = "round";
    c.beginPath();
    for (const p of braid) c.lineTo(p.x, p.y);
    c.lineWidth = 5.9;
    c.strokeStyle = "#331a0c";
    c.stroke();
    // Follow individual strands around the shrinking, curling cord.
    // Carbon deposits survive cooling. Only the hottest fibers glow.
    for (let i = 0; i < braid.length; i++) {
      const p = braid[i],
        q = braid[Math.max(0, i - 1)];
      const room = (1 - 0.715 * dim) * this.cotton[i];
      const r = p.radius;
      const nx = Math.cos(p.angle),
        ny = Math.sin(p.angle);
      const ember = p.char * p.heat ** 2 * clamp((p.t - 0.54) * 2.2);
      const fiber = (1 - p.char) ** 2.1;
      for (let j = -7; j <= 7; j++) {
        const phase = j / 7;
        const off = r * phase;
        const twist = 0.5 + 0.5 * Math.cos(i * 1.91 + phase * 4);
        const grain =
          0.5 + 0.5 * Math.sin(i * 13.573 + j * 27.78 + i * j * 3.47);
        const strand = 0.69 + 0.18 * twist + 0.25 * grain;
        const depth = 0.35 + 0.62 * (1 - phase * phase) - 0.18 * phase;
        const core =
          (22 + 181 * fiber) *
          strand *
          depth *
          (room + intensity * 0.65) *
          (0.72 + 0.28 * clamp(p.t * 5));
        const red = ember * (89 + 142 * grain) * strand;
        const glint = (18 * twist + 12 * grain) * depth * (room + intensity);
        c.strokeStyle = `rgb(${core + glint + red + intensity * 17},${core * 0.76 + glint + red * 0.25},${core * 0.48 + glint + red * 0.068})`;
        c.lineWidth = 0.8;
        c.beginPath();
        const end =
          i === braid.length - 1
            ? (1 - phase * phase) * (1.5 + 1.4 * grain)
            : 0.21;
        const base = i === 0 ? (1 - phase * phase) * (1.3 + 0.8 * grain) : 0;
        c.moveTo(
          q.x + off * Math.cos(q.angle),
          q.y + off * Math.sin(q.angle) + base,
        );
        c.lineTo(p.x + off * nx + ny * end, p.y + off * ny - nx * end);
        c.stroke();
        if (Math.abs(j) === 7 && grain > 0.43) {
          c.lineWidth = 0.22;
          c.lineTo(
            p.x + (off + phase * grain) * nx + 0.55 * twist,
            p.y + (off + phase * grain) * ny - 0.96 * twist,
          );
          c.stroke();
        }
      }
    }
    // Flyaway fibers and small knots of carbon break up the silhouette.
    for (let i = 0; i < 165; i++) {
      const index = (i * 17) % braid.length;
      const p = braid[index];
      const room = (1 - 0.715 * dim) * this.cotton[index];
      const d = Math.sin(i * 135.42) * 3.43,
        l = Math.cos(i * 49.8);
      const x = p.x + d * Math.cos(p.angle) + l,
        y = p.y + d * Math.sin(p.angle) - 0.6 * l;
      c.globalAlpha =
        (0.16 + 0.26 * Math.abs(l)) *
        clamp(room + intensity * 0.47 + p.heat * 0.35);
      const lit = p.heat * p.char * clamp((p.t - 0.58) * 2.5);
      oval(
        c,
        x,
        y,
        0.109 + 0.16 * Math.abs(l),
        0.18 + 0.14 * l,
        lit > 0.27 && l > 0.38
          ? "#ff983c"
          : l < 0.15
            ? "#1f1007"
            : p.char > 0.5
              ? "#786358"
              : "#e9c998",
      );
    }
    c.globalAlpha = 1;
    c.restore();
  }
}

if (typeof module !== "undefined")
  module.exports = { waxRay, matchRay, matchPlane, waxReflectance };
