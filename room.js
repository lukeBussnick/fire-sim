"use strict";

// The artwork supplies surface detail for one camera. Coordinates and
// occlusion come from the solids in tabletop.js, shared by all lights.
class Room {
  constructor(geometry, view, step = 3) {
    this.space = geometry;
    this.step = step;
    this.cols = 912 / step;
    this.rows = 720 / step;
    this.view = view;
    // Offscreen reflection and light maps are in table coordinates.
    // Shrinking the final canvas alone never reduces these passes.
    this.mapScale = view?.phone ? 0.5 : 1;
    this.lamps = new WeakMap();
    this.pixels = new ImageData(this.cols, this.rows);
    // Cache camera intersections for the occupied part of the table.
    // Everywhere else the camera ray hits bare wood.
    this.samples = [];
    this.firstRow = Math.floor(130 / this.step);
    const endRow = Math.ceil(
      (geometry.box.front * TableSpace.sine) / this.step,
    );
    const endColumn = Math.ceil(
      (geometry.bell.x + geometry.bell.radius) / this.step,
    );
    for (let j = this.firstRow; j < endRow; j++) {
      const row = [];
      for (let i = 0; i < endColumn; i++)
        row.push(
          TableSpace.surfaceAt(
            geometry,
            (i + 0.5) * this.step,
            (j + 0.5) * this.step,
          ),
        );
      this.samples.push(row);
    }
    this.wood = TableSpace.surfaceAt(geometry, 0, 0);
  }
  // Rough varnish. Reflect narrow strips about the *local* tangent at
  // the base. A single horizontal flip would lift the sides of a round cup.
  reflection(g, obj, paint) {
    const box = obj === this.space.box;
    const r = box ? obj.rx : obj.radius;
    const front = (box ? obj.front : obj.y) * TableSpace.sine;
    const high = obj === this.space.foot ? 51 : obj.height * TableSpace.cosine;
    const x0 = Math.floor(obj.x - r - 8),
      y0 = Math.floor(front - (box ? 0 : 5));
    const w = Math.ceil(2 * r + 18),
      h = Math.ceil(high + (box ? 0 : r * TableSpace.sine) + 21);
    const art = surface(w, 222);
    art.translate(-x0, 145 - front);
    paint(art);
    const reflection = surface(w, h);
    for (let i = 0; i < w; i++) {
      const x = (i + x0 - obj.x) / r;
      if (Math.abs(x) > 1) continue;
      const base = box
        ? front
        : front + TableSpace.sine * r * Math.sqrt(1 - x * x);
      reflection.save();
      reflection.translate(0, base - y0);
      reflection.scale(1, -1);
      reflection.drawImage(
        art.canvas,
        i,
        145 + base - front - high,
        1,
        high,
        i,
        -high,
        1,
        high,
      );
      reflection.restore();
    }
    reflection.globalCompositeOperation = "destination-in";
    const start = box ? 10 : r * TableSpace.sine;
    rect(
      reflection,
      0,
      0,
      w,
      h,
      ramp(
        reflection,
        start,
        high + 5,
        "#fff",
        "#ffffff92",
        "#ffffff25",
        "#fff0",
      ),
    );
    // The coating loses definition as the virtual image recedes.
    // Modulate the blurred color with the real grain in the varnish map.
    const rough = surface(w, h);
    rect(rough, 0, 0, w, h, "#000");
    drawSoft(rough, reflection.canvas, 3.7);
    rough.globalCompositeOperation = "multiply";
    rough.globalAlpha = 0.71;
    const grain = [
      -ox / scale - x0,
      -oy / scale - y0,
      innerWidth / scale,
      innerHeight / scale,
    ];
    if (canvasFilters) {
      rough.filter = "brightness(215%)";
      rough.drawImage(varnish.canvas, ...grain);
    } else {
      const patch = surface(w, h);
      patch.drawImage(varnish.canvas, ...grain);
      drawPlate(rough, patch.canvas, [0, 0, w, h], 215);
    }
    g.save();
    g.globalCompositeOperation = "screen";
    g.globalAlpha = box ? 0.35 : 0.66;
    g.drawImage(rough.canvas, x0, y0);
    g.restore();
  }

  // Project the outlines onto the wood in the direction of the window
  // light. Higher parts project further and have a wider penumbra.
  windowShadow(g, obj) {
    const box = obj === this.space.box;
    const rise = obj.height * TableSpace.cosine;
    const unit = g.getTransform().a;
    g.save();
    g.fillStyle = "#0c0705";
    const shift = g.canvas.width + 1024 * unit;
    g.translate(-shift / unit, 0);
    g.beginPath();
    if (box) this.boxBase(g);
    else
      g.ellipse(
        obj.x,
        obj.y * TableSpace.sine,
        obj.radius,
        obj.radius * TableSpace.sine,
        0,
        0,
        Math.PI * 2,
      );
    // Draw the blurred shadow only. The opaque source lies off screen.
    for (const [t, opacity, spread] of [
      [1, 0.63, 0.52],
      [0.66, 0.49, 0.38],
      [0.34, 0.46, 0.24],
    ]) {
      g.shadowColor = "rgba(5,3,4," + opacity + ")";
      g.shadowOffsetX = shift + unit * rise * t * 1.22;
      g.shadowOffsetY = unit * rise * t * 0.44;
      g.shadowBlur = unit * (rise * t * spread + 6);
      g.fill();
    }
    g.restore();
  }
  boxBase(g) {
    const { x, rx, back, ry } = this.space.box;
    g.roundRect(
      x - rx,
      back * TableSpace.sine,
      2 * rx,
      2 * ry * TableSpace.sine,
      8,
    );
  }
  contact(g, obj) {
    g.save();
    if (obj === this.space.box) {
      // The flat base blocks the last sliver of ambient light directly
      // underneath it. Let the grain show through the wider shadow.
      g.fillStyle = "#0a0503";
      const unit = g.getTransform().a;
      for (const [spread, strength] of [
        [38, 0.58],
        [15, 0.78],
        [4.5, 0.96],
        [1.4, 0.92],
      ]) {
        g.shadowColor = "rgba(3,1,1," + strength + ")";
        g.shadowBlur = unit * spread;
        g.shadowOffsetY = unit * 1.2;
        g.beginPath();
        this.boxBase(g);
        g.fill();
      }
    } else {
      g.translate(obj.x, obj.y * TableSpace.sine);
      g.scale(1, TableSpace.sine);
      const r = obj.radius;
      const shade = g.createRadialGradient(0, 0, r - 3, 0, 0, r + 60);
      for (const [d, color] of [
        [0, "#050201"],
        [4, "#040201fc"],
        [9, "#070302c2"],
        [19, "#0d06056c"],
        [36, "#190d091b"],
        [63, "#15080300"],
      ])
        shade.addColorStop(d / 63, color);
      oval(g, 0, 0, r + 60, r + 60, shade);
    }
    g.restore();
  }
  ground(g) {
    // A broad rake of window light across the varnish lifts the ridges
    // in the grain. Lay the objects' cast shadows over this light.
    const band = g.createLinearGradient(470, 20, 320, 680);
    band.addColorStop(0, "#fff0");
    band.addColorStop(0.23, "#fff1");
    band.addColorStop(0.37, "#ffe7ce3d");
    band.addColorStop(0.56, "#ffe5c414");
    band.addColorStop(1, "#fff0");
    const light = surface(varnish.canvas.width, varnish.canvas.height);
    light.drawImage(varnish.canvas, 0, 0);
    light.globalCompositeOperation = "destination-in";
    light.setTransform(varnish.getTransform());
    rect(
      light,
      -ox / scale,
      -oy / scale,
      innerWidth / scale,
      innerHeight / scale,
      band,
    );
    g.save();
    g.globalCompositeOperation = "screen";
    g.drawImage(
      light.canvas,
      -ox / scale,
      -oy / scale,
      innerWidth / scale,
      innerHeight / scale,
    );
    g.restore();
    const { box, bell } = this.space;
    if (carton.naturalWidth) this.windowShadow(g, box);
    if (cup.naturalWidth) this.windowShadow(g, this.space.cup);
    if (brass.naturalWidth) this.windowShadow(g, bell);
  }
  reflectedBodies(g) {
    const { cup, foot, box } = this.space;
    this.reflection(g, cup, (ctx) => placeCandle(ctx, true, false));
    this.reflection(g, foot, (ctx) => placeBowl(ctx, true, false));
    this.reflection(g, box, placeBox);
  }
  atBases(g) {
    if (cup.naturalWidth) this.contact(g, this.space.cup);
    if (brass.naturalWidth) this.contact(g, this.space.foot);
    if (carton.naturalWidth) this.contact(g, this.space.box);
  }

  daylight(g) {
    // Keep one falloff across the paper, the rims and the tabletop.
    const side = g.createLinearGradient(148, 153, 768, 410);
    side.addColorStop(0, "#fff");
    side.addColorStop(0.35, "#fcfbfd");
    side.addColorStop(1, "#d6d9e4");
    g.save();
    g.globalCompositeOperation = "multiply";
    rect(
      g,
      -ox / scale,
      -oy / scale,
      innerWidth / scale,
      innerHeight / scale,
      side,
    );
    g.restore();
  }
  rimShade(g) {
    const { foot, bell } = this.space;
    // The rolled metal edges turn away from the key light. A narrow
    // undercut grades the side into its contact with the finish.
    for (const obj of [this.space.cup, foot, bell]) {
      if (!(obj === this.space.cup ? cup : brass).naturalWidth) continue;
      const x = obj.x,
        y = TableSpace.project(obj.y, obj.bottom);
      const r = obj.radius,
        s = TableSpace.sine;
      g.save();
      // Successive contours are at constant heights on the cylinder.
      // Fade the band toward its silhouette instead of clipping at a row.
      const ry = r * s;
      for (const [height, opacity] of [
        [0.33, 0.045],
        [0.24, 0.065],
        [0.19, 0.07],
        [0.13, 0.088],
        [0.09, 0.11],
        [0.057, 0.13],
        [0.031, 0.28],
        [0.015, 0.42],
      ]) {
        g.globalAlpha = opacity;
        g.fillStyle = "#120700";
        g.beginPath();
        g.ellipse(x, y, r, ry, 0, 0, Math.PI);
        g.ellipse(x, y, r, ry - height * r, 0, Math.PI, 0, true);
        g.fill();
      }
      g.restore();
    }
    if (!carton.naturalWidth) return;
    const box = this.space.box,
      front = TableSpace.project(box.front, box.height);
    const h = box.height * TableSpace.cosine;
    rect(
      g,
      box.x - box.rx,
      front,
      2 * box.rx,
      h,
      ramp(
        g,
        front,
        h,
        "#1d0b042d",
        "#1a070414",
        "#0e05041a",
        "#10050232",
        "#0c040396",
      ),
    );
  }

  // The window shadow belongs on the daylight image, before firelight
  // is added. Cache subpixel motion just as we do for the lamp buffers.
  matchShadow(nodes, cache = this) {
    if (this.moved(nodes, cache.match, 0.95)) {
      cache.match = nodes;
      this.shadeWindow(nodes, cache);
    }
    c.drawImage(
      cache.dayMask.canvas,
      cache.dayX,
      cache.dayY,
      this.cols * this.step,
      this.rows * this.step,
    );
  }
  moved(nodes, previous, tolerance) {
    if (nodes === previous) return false;
    if (!previous) return true;
    for (let i = 0; i < nodes.length; i++) {
      const p = nodes[i],
        q = previous[i];
      if (
        Math.abs(p.x - q.x) > tolerance ||
        Math.abs(p.screenY - q.screenY) > tolerance ||
        Math.abs(p.z - q.z) > tolerance ||
        Math.abs(p.radius - q.radius) > 0.25
      )
        return true;
    }
    return false;
  }
  shadeWindow(nodes, cache) {
    const { step, cols, rows, pixels } = this;
    cache.dayMask ??= surface(cols, rows);
    // Same direction as the window projected across the fixed objects.
    const light = TableSpace.windowLight;
    const shadow = TableSpace.shadowRays(nodes, light);
    let x0 = Infinity,
      y0 = Infinity,
      x1 = -Infinity,
      y1 = -Infinity;
    for (const p of nodes) {
      const h = p.z * TableSpace.cosine;
      x0 = Math.min(x0, p.x - 28);
      y0 = Math.min(y0, p.screenY - 28);
      x1 = Math.max(x1, p.x + 2.1 * h + 28);
      y1 = Math.max(y1, p.screenY + 2.3 * h + 28);
    }
    const left = Math.floor(x0 / step),
      top = Math.floor(y0 / step);
    cache.dayX = left * step;
    cache.dayY = top * step;
    const w = Math.min(cols, Math.ceil(x1 / step) - left),
      h = Math.min(rows, Math.ceil(y1 / step) - top);
    const data = pixels.data;
    data.fill(0);
    for (let j = 0; j < h; j++) {
      const row = this.samples[top + j - this.firstRow];
      this.wood.y = TableSpace.depth((top + j + 0.5) * step);
      for (let i = 0; i < w; i++) {
        const column = left + i;
        this.wood.x = (column + 0.5) * step;
        const s =
          row && column >= 0 && column < row.length ? row[column] : this.wood;
        const x = s.x - light.x,
          y = s.y - light.y,
          z = s.z - light.z;
        const opacity = TableSpace.blocked(
          shadow,
          x,
          y,
          z,
          x * x + y * y + z * z,
        );
        const contact = TableSpace.contactShade(shadow, x, y, z);
        data[(i + j * cols) * 4 + 3] =
          202 * opacity + (1 - opacity) * 185 * contact;
      }
    }
    cache.dayMask.putImageData(pixels, 0, 0);
  }

  // Resolve the turned rim at a finer pitch than the diffuse table.
  // Cache intersections for this layout. The flame position, angular
  // size, color and power can then change independently on every frame.
  brassReflection(light, spectrum) {
    const bell = this.space.bell;
    const scale = bell.radius / 64.5;
    const width = 208 * this.mapScale,
      height = 120 * this.mapScale;
    if (!this.brass) {
      const layer = surface(width, height);
      const hits = [];
      for (let j = 0; j < height; j++)
        for (let i = 0; i < width; i++) {
          const u = ((i + 0.5 - width / 2) * 0.625) / this.mapScale;
          const v = ((j + 0.5 - height / 2) * 0.625) / this.mapScale;
          // The raised burner covers the original bowl's inner lip.
          if (this.space.nozzle && Math.hypot(u, v / TableSpace.sine) < 57)
            continue;
          const sample = TableSpace.brassPoint(bell, u, v);
          if (!sample) continue;
          // The steep inner edge can reflect a line narrower than a
          // pixel. Integrate across it along the foreshortened axis.
          const farLip =
            v < 0 && Math.abs(Math.hypot(u, v / TableSpace.sine) - 57) < 2.5;
          const above = farLip
            ? TableSpace.brassPoint(bell, u, v - 0.21)
            : null;
          const below = farLip
            ? TableSpace.brassPoint(bell, u, v + 0.21)
            : null;
          hits.push({ sample, above, below, index: (j * width + i) * 4 });
        }
      this.brass = {
        layer,
        hits,
        pixels: layer.createImageData(width, height),
      };
    }
    const { layer, hits, pixels } = this.brass;
    const data = pixels.data;
    for (const { sample, above, below, index } of hits) {
      let response = TableSpace.brassGlint(sample, light);
      if (above && below)
        response =
          (response +
            TableSpace.brassGlint(above, light) +
            TableSpace.brassGlint(below, light)) /
          3;
      const power = response * spectrum.gloss;
      data[index] = power * spectrum.red;
      data[index + 1] = power * spectrum.green * 0.83;
      data[index + 2] = power * spectrum.blue * 0.57;
      data[index + 3] = 255;
    }
    layer.putImageData(pixels, 0, 0);
    c.globalAlpha = 1;
    c.drawImage(
      layer.canvas,
      bell.x - 65 * scale,
      TableSpace.project(bell.y, bell.height) - 36 * scale,
      130 * scale,
      75 * scale,
    );
  }

  // A small light buffer stores per-channel irradiance. Each pass is
  // additive, so a shadow from one lamp cannot erase another's light.
  illuminate(light, spectrum, source) {
    const pass = this.lightMap(light, spectrum, source);
    c.save();
    c.globalCompositeOperation = "lighter";
    c.globalAlpha = spectrum.diffuse;
    c.drawImage(
      pass.pool.canvas,
      pass.x0,
      pass.y0,
      this.cols * this.step,
      this.rows * this.step,
    );
    if (brass.naturalWidth)
      this.brassReflection({ ...light, shadow: pass.light.shadow }, spectrum);
    c.restore();
    return pass;
  }
  // A lamp's id describes the solid that supports it. Several
  // independent flames (including cooling ones) can share that solid.
  // Retain a map only for the lifetime of the individual source.
  lightMap(light, spectrum, source) {
    const { step, cols, rows } = this;
    let pass = this.lamps.get(source);
    if (!pass) {
      pass = { response: new Float64Array(cols * rows) };
      this.lamps.set(source, pass);
    }
    const prev = pass.light;
    const moved =
      !prev ||
      this.moved(this.match, pass.match, step * 0.8) ||
      Math.abs(prev.x - light.x) > step * 0.35 ||
      Math.abs(prev.y - light.y) > step * 0.68 ||
      Math.abs(prev.z - light.z) > step * 0.55 ||
      Math.abs(prev.radius - light.radius) > 0.65;
    if (moved) {
      this.shade(pass, light);
      pass.match = this.match;
      pass.light = light;
    }
    // Keep unrounded surface response through changes in flame color.
    // Overall intensity can change independently on every frame.
    const color = pass.spectrum;
    if (
      moved ||
      Math.abs(color.red - spectrum.red) > 0.75 ||
      Math.abs(color.green - spectrum.green) > 0.75 ||
      Math.abs(color.blue - spectrum.blue) > 0.75
    ) {
      this.tint(pass, spectrum);
      pass.spectrum = spectrum;
    }
    return pass;
  }
  // Lamp coordinates are snapped to the response grid. Keep an extra
  // border for interpolation through the mask, reflection and canvas.
  visible(left, top) {
    const { cols, rows, view, step } = this;
    if (!view) return { x0: 0, y0: 0, x1: cols, y1: rows };
    const border = 2 + Math.ceil(2 / (view.scale * step));
    return {
      x0: Math.max(0, Math.floor(view.left / step) - border - left),
      y0: Math.max(0, Math.floor(view.top / step) - border - top),
      x1: Math.min(cols, Math.ceil(view.right / step) + border - left),
      y1: Math.min(rows, Math.ceil(view.bottom / step) + border - top),
    };
  }
  shade(pass, light) {
    const { step, cols, rows, space } = this;
    const bounds = TableSpace.shadowBounds(space, light);
    if (this.match) light.shadow = TableSpace.shadowRays(this.match, light);
    const left = Math.round(light.x / step) - cols / 2;
    const top = Math.round((light.y * TableSpace.sine - 41) / step) - rows / 2;
    const { x0, y0, x1, y1 } = this.visible(left, top);
    if (x0 || y0 || x1 !== cols || y1 !== rows) pass.response.fill(0);
    for (let j = y0; j < y1; j++) {
      const index = top + j - this.firstRow;
      const row = this.samples[index];
      this.wood.y = TableSpace.depth((top + j + 0.5) * step);
      for (let i = x0, k = j * cols + x0; i < x1; i++) {
        const column = left + i;
        this.wood.x = (column + 0.5) * step;
        const s =
          row && column >= 0 && column < row.length ? row[column] : this.wood;
        const edge = Math.min(i, cols - i - 1, j, rows - j - 1);
        pass.response[k++] =
          TableSpace.lightAt(space, s, light, bounds) *
          Math.min(1, (edge * step) / 78);
      }
    }
    pass.x0 = left * step;
    pass.y0 = top * step;
  }
  tint(pass, spectrum) {
    const { step, cols, rows, pixels } = this;
    const { response, x0, y0 } = pass;
    const mask = (pass.mask ??= surface(cols, rows));
    const pool = (pass.pool ??= surface(
      cols * step * this.mapScale,
      rows * step * this.mapScale,
    ));
    const { red, green, blue } = spectrum;
    const data = pixels.data;
    for (let j = 0, k = 0; j < response.length; j++) {
      const value = response[j];
      data[k++] = value * red;
      data[k++] = value * green;
      data[k++] = value * blue;
      data[k++] = 255;
    }
    mask.putImageData(pixels, 0, 0);
    pool.setTransform(this.mapScale, 0, 0, this.mapScale, 0, 0);
    pool.globalCompositeOperation = "copy";
    pool.drawImage(mask.canvas, 0, 0, cols * step, rows * step);
    pool.globalCompositeOperation = "multiply";
    pool.drawImage(
      material.canvas,
      -ox / scale - x0,
      -oy / scale - y0,
      innerWidth / scale,
      innerHeight / scale,
    );
  }
}
if (typeof module !== "undefined") module.exports = Room;
