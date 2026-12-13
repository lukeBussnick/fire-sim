"use strict";

// A stroke leaves a little dry compound in the paper. Keep this texture
// in box coordinates, independent of the moving match and the light maps.
class Striker {
  constructor() {
    this.paper = new StrikingPaper();
    this.scuffs = surface(
      2 * (strip.right - strip.left),
      2 * (strip.bottom - strip.top),
    );
    this.track = this.scuffs.createImageData(
      this.scuffs.canvas.width,
      this.scuffs.canvas.height,
    );
    this.start = strip.right - strip.left;
    this.end = 0;
    this.grains = [];
    this.heat = 0;
  }
  contact(pass) {
    const { from, to, speed } = pass;
    this.start = Math.min(
      this.start,
      Math.max(0, Math.floor(Math.min(from.x, to.x) - strip.left) - 8),
    );
    this.end = Math.max(
      this.end,
      Math.min(
        strip.right - strip.left,
        Math.ceil(Math.max(from.x, to.x) - strip.left) + 8,
      ),
    );
    this.marked = true;
    if (pass.catch) {
      // The catching patch is independent of how the browser split the stroke.
      const grit = clamp(speed / 830, 0.22, 1) * clamp(pass.catchGrip);
      this.heat = 1;
      this.last = pass.catch;
      const side = Math.sign(to.x - from.x);
      const count = 2 + Math.floor(5 * grit * (1 - 0.55 * pass.catchWear));
      for (let i = 0; i < count; i++)
        this.spark(pass.catch.x, pass.catch.y, side, grit, true);
    }
  }
  spark(x, y, side, energy, struck, dx = 0, dy = 0) {
    const size = 0.55 + Math.random() * 0.72;
    const vx =
      side *
      (Math.random() - (struck ? 0.68 : 0.5)) *
      (struck ? 470 : 320) *
      energy;
    const vy = -(65 + Math.random() * 285) * energy;
    this.grains.push(new HotGrain(x, y, vx + dx, vy + dy, size, energy));
  }
  step(m, x, y, sound, dx, dy, du, dv) {
    this.heat *= 0.81;
    if (this.heat < 0.008) this.heat = 0;
    this.flecks(m, x, y, sound, dx, dy, du, dv);
  }
  flecks(m, x, y, sound, dx, dy, du, dv) {
    // The same small ejections drive the audible ticks and visible flecks.
    if (m.state === "lit" && m.headAge < 33 && Math.random() < 0.32 * m.flare) {
      const energy = 0.45 + Math.random() * 0.65;
      const site = m.coating.site(m);
      this.spark(
        x + site.x,
        y + site.y - 7,
        m.strikeSide,
        energy,
        false,
        dx + site.u * du + site.lift * dv,
        dy + site.u * dv - site.lift * du,
      );
      if (sound) sound.snap(sound.ctx.currentTime, energy * 0.135);
    }
  }
  transport(fields, flow) {
    if (this.grains.length)
      this.grains = this.grains.filter((p) => p.step(fields, flow));
  }
  // Repaint only columns reached since the last frame. The same wear
  // that changes the grip flattens high grains and exposes lighter fibres.
  // A fixed grain pattern keeps the track still across drags and resizes.
  abrade() {
    const { width, height, data } = this.track;
    if (this.start >= this.end) return;
    for (let col = this.start; col < this.end; col++) {
      const x = strip.left + col;
      for (let j = 0; j < height; j++) {
        const row = (j + 0.5) / 8;
        const worn = this.paper.wearAt(x, row);
        if (!worn) continue;
        // Pressure falls off at the ends of a stroke. Sample along the
        // surface without leaving a mark outside the rubbed columns.
        let weight = 0;
        for (let d = -8; d <= 8; d += 2) {
          if (x + d >= strip.left && x + d < strip.right)
            weight += Math.min(worn, this.paper.wearAt(x + d, row));
        }
        const level =
          (worn / (worn + 0.17)) * clamp((1.9 * weight) / (9 * worn) - 0.82);
        const grain = this.paper.grain(x, row) - 1;
        const phase = (2 * col + j * 37) / 29;
        const left = Math.floor(phase);
        const line =
          gritNoise(left, j) * (1 - (phase - left)) +
          gritNoise(left + 1, j) * (phase - left);
        for (let k = 0; k < 2; k++) {
          const i = 2 * col + k;
          const chip = gritNoise(i, j + 239);
          const light = 0.55 * line + 0.51 * chip + 1.2 * grain;
          const a = (j * width + i) * 4;
          data[a] = 85 + 190 * light;
          data[a + 1] = 58 + 185 * light;
          data[a + 2] = 41 + 160 * light;
          data[a + 3] = 255 * level * (0.53 + 0.45 * Math.abs(line));
        }
      }
    }
    this.scuffs.putImageData(
      this.track,
      0,
      0,
      this.start * 2,
      0,
      (this.end - this.start) * 2,
      height,
    );
    this.start = width / 2;
    this.end = 0;
  }
  draw(g) {
    const { left, top, right, bottom } = strip;
    this.abrade();
    if (this.marked) {
      // Change the reflectance of the lit paper. A scrape in complete
      // darkness contributes no light, including on the palest fibres.
      g.save();
      g.globalCompositeOperation = "overlay";
      g.drawImage(this.scuffs.canvas, left, top, right - left, bottom - top);
      g.restore();
    }
    if (this.heat > 0) {
      g.save();
      g.globalCompositeOperation = "lighter";
      g.globalAlpha = this.heat;
      glow(this.last.x, this.last.y, 43, "#ff7813a1");
      g.restore();
    }
  }
  sparks(g, light) {
    if (!this.grains.length) return;
    g.save();
    g.globalCompositeOperation = "lighter";
    g.lineCap = "round";
    for (const p of this.grains) {
      const i = Math.min(1600, Math.round(p.heat * 1000));
      const r = light.expose(light.red[i]),
        green = light.expose(light.green[i]),
        b = light.expose(light.blue[i]);
      const color =
        "#" +
        [r, green, b]
          .map((c) => Math.round(c).toString(16).padStart(2, "0"))
          .join("");
      const speed = Math.hypot(p.x - p.tailX, p.y - p.tailY);
      g.globalAlpha = 0.94 / (1 + 0.16 * speed);
      g.lineWidth = p.size;
      g.strokeStyle = color;
      g.beginPath();
      g.moveTo(p.tailX, p.tailY);
      g.lineTo(p.x, p.y);
      g.stroke();
      g.globalAlpha *= 0.42;
      glow(p.x, p.y, p.size * 5, color);
    }
    g.restore();
  }
}
