"use strict";

// A simulation tick is always 1/60 s.
// Estimate the work for two ticks plus one presentation
// to tell whether the device can sustain a real-time burn at 30 fps.
class FrameBudget {
  constructor(phone = false) {
    // Start small touch screens at the sustainable end. The normal
    // headroom probe can raise quality once a flame has actually run.
    this.phone = phone;
    this.level = phone ? 3 : 0;
    this.tick = 5;
    this.paint = 10;
    this.last = 0;
    this.busy = this.spare = 0;
    this.frames = 0;
    this.interval = 16;
    this.efficient = false;
    this.strain = 0;
    this.sharpen = false;
    this.requireSpare = false;
  }
  steps(due) {
    if (due < 2) return due;
    if (this.efficient) return Math.min(4, due);
    return Math.min(
      due,
      this.phone ? 2 : 6,
      Math.max(1, Math.floor((38 - this.paint) / Math.max(1, this.tick))),
    );
  }
  observe(now, steps, simulation, paint) {
    if (!steps) return;
    const elapsed = now - this.last;
    this.last = now;
    if (elapsed <= 0 || (elapsed > 250 && simulation + paint < 100)) {
      this.busy = this.spare = 0;
      return;
    }
    // Require repeated overruns. Stay on the same transport model
    // for the session, even when the last flame goes out.
    if (this.phone) {
      if (this.efficient) return;
      this.strain = simulation + paint > 34 || elapsed > 41
        ? this.strain + 1 : Math.max(0, this.strain - 1);
      if (this.strain >= 4) {
        this.efficient = true;
        this.level = 3;
        this.sharpen = false;
        return;
      }
    }
    const dt = Math.min(elapsed, 100);
    const weight = 1 - Math.exp(-Math.min(dt, 60) / 160);
    this.tick += weight * (Math.min(45, simulation / steps) - this.tick);
    this.paint += weight * (Math.min(70, paint) - this.paint);
    this.interval += weight * (Math.min(80, dt) - this.interval);
    const load = this.tick * 2 + this.paint;
    const slow = load > 32 || this.interval > 39;
    const free = load < 22 && this.interval < 35;
    // On small high-DPI screens the display can recover sharpness
    // before we can afford a denser lighting grid. Keep the same
    // pixel ceiling. A failed attempt must wait for full headroom.
    const probe =
      this.level === 3 &&
      !this.sharpen &&
      !this.requireSpare &&
      load < 27 &&
      this.interval < 25;
    this.busy = slow ? this.busy + dt : 0;
    if (free || probe) this.spare += dt;
    else if (slow) this.spare = 0;
    else this.spare = Math.max(0, this.spare - 2 * dt);
    // Shed detail quickly. Require a much longer quiet interval before
    // restoring it so a spark, window resize or GC cannot flicker levels.
    this.frames++;
    if (this.frames < 8) return;
    if (this.busy > 380 && (this.level < 3 || this.sharpen)) {
      this.requireSpare = this.sharpen;
      this.sharpen = false;
      if (this.level < 3) this.level++;
    } else if (this.spare > 2200 && this.level > 0 && free) {
      this.sharpen = false;
      this.requireSpare = false;
      this.level--;
    } else if (this.spare > 2200 && probe) this.sharpen = true;
    else return;
    this.frames = this.busy = this.spare = 0;
  }
  density(width, height, dpr, level = this.level) {
    const limit = [2, 1.75, 1.35, this.sharpen ? 1.35 : 1][level];
    const pixels = [12e6, 6e6, 3e6, 1.6e6][level];
    return Math.min(
      dpr,
      limit,
      Math.sqrt(pixels / (width * height)),
      8192 / Math.max(width, height),
    );
  }
}
if (typeof module !== "undefined") module.exports = FrameBudget;
