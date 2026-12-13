"use strict";

// Creation order determines retirement. Drawing order determines which
// stick is picked up at a crossing. Picking up a stick never renews it.
class MatchTable {
  constructor(limit = 4) {
    this.limit = limit;
    this.order = [];
    this.stack = [];
  }
  get current() {
    return this.stack.at(-1);
  }
  get full() {
    return (
      this.order.length === this.limit &&
      this.order.every((r) => r.model.state === "lit")
    );
  }
  add(model) {
    if (this.full) return null;
    if (this.order.length === this.limit) {
      const old =
        this.order.find((r) => r.model.state === "out") ??
        this.order.find((r) => r.model.state === "fresh");
      this.order.splice(this.order.indexOf(old), 1);
      this.stack.splice(this.stack.indexOf(old), 1);
    }
    // Score a few places above the box against the actual curved shafts.
    const homes = [
      [295, 290],
      [309, 247],
      [296, 205],
      [307, 162],
      [290, 330],
      [320, 118],
    ];
    let best = -Infinity,
      hx,
      hy;
    for (const [x, y] of homes) {
      let score = 36;
      for (const r of this.order) {
        for (let i = 0; i <= 8; i++) {
          const p = r.model.fiber(Math.max(r.model.firstIntact, i * 5));
          const dx = r.x + r.model.offsetX(p.u, p.lift) - x;
          const dy = r.y + r.model.offsetY(p.u, p.lift) - y;
          const u = Math.max(
            0,
            Math.min(
              320,
              (dx * model.ux + dy * model.uy) / (model.ux ** 2 + model.uy ** 2),
            ),
          );
          score = Math.min(
            score,
            Math.hypot(dx - u * model.ux, dy - u * model.uy),
          );
        }
        if (r.home.x === x && r.home.y === y) score -= 3;
      }
      if (score > best) {
        best = score;
        hx = x;
        hy = y;
      }
    }
    const row = { model, x: hx, y: hy, home: { x: hx, y: hy }, tail: 0 };
    this.stack.push(row);
    this.order.push(row);
    return row;
  }
  select(row) {
    this.stack.splice(this.stack.indexOf(row), 1);
    this.stack.push(row);
  }
  pick(x, y) {
    let best,
      distance = 34;
    for (let i = this.stack.length - 1; i >= 0; i--) {
      const r = this.stack[i],
        m = r.model;
      const dx = x - r.x,
        dy = y - r.y;
      const u = (dx * m.ux + dy * m.uy) / (m.ux * m.ux + m.uy * m.uy);
      const p = m.fiber(m.station(u));
      const d = Math.hypot(
        dx - m.offsetX(p.u, p.lift),
        dy - m.offsetY(p.u, p.lift),
      );
      if (d < distance) {
        best = r;
        distance = d;
      }
      if (d < 8) break;
    }
    return best;
  }
}
// An exhausted length can snap along an existing check. Keep the
// original material indices so combustion, grip and the surviving grain
// stay registered even after several drops.
class BrittleEnd {
  constructor(rand = Math.random) {
    this.strength = 0.58 + 0.7 * rand();
    this.fatigue = 0;
  }
  // On a long burn the last glowing edge is often at the far end,
  // well away from the cold head. A side flake leaves a notch there.
  flake(m, { speed, card, fulcrum }) {
    if (m.state !== "out" || speed < 19 || m.wood[40].chipped) return null;
    const load = (speed / 32) ** 2 * (fulcrum ? 1.46 : card ? 0.68 : 1);
    const tip = m.wood[40];
    if (
      load < 0.43 * this.strength ||
      tip.heat < 0.38 ||
      tip.carbon < 0.035 ||
      tip.fuel > 0.06
    )
      return null;
    let start = 40;
    while (start > 38 && m.wood[start - 1].fuel < 0.06) start--;
    const cells = [];
    for (let i = start; i <= 40; i++) {
      const w = m.wood[i],
        share = 0.52 - (40 - i) * 0.14;
      cells.push(m.takeChar(i, share));
      w.chipped = share;
    }
    return { start, cut: 40, load, cells, flake: true };
  }
  hit(m, splits, { speed, card, point, fulcrum }) {
    if (!m.headUsed || speed < 12) return null;
    const start = m.firstIntact;
    const contact = (fulcrum ?? point).station;
    const load = (speed / 32) ** 2 * (fulcrum ? 1.46 : card ? 0.68 : 1);
    let end = start;
    for (; end < Math.min(22, start + 15); end++) {
      const w = m.wood[end];
      if (w.fuel > 0.06 || w.burning || w.carbon + w.oxidized < 0.025) break;
    }
    if (end - start < 3) return null;
    let score = 0,
      cut;
    for (const path of splits.paths) {
      const i = path.index;
      if (!path.opened || i < start + 3 || i > end) continue;
      // An exhausted end can snap while fire is advancing farther up the
      // shaft, but never remove the supporting fibres of a live root.
      if (m.state === "lit" && m.fires.some((f) => f.front < i + 2)) continue;
      const support = 1 / (1 + Math.abs(contact - i) * 0.36);
      const flaw = 0.44 + path.opened / 40 + m.wood[i - 1].oxidized * 2;
      const stress = flaw * (0.88 + support * (fulcrum ? 1.42 : 0.56));
      if (stress > score) {
        score = stress;
        cut = i;
      }
    }
    if (!cut) return null;
    this.fatigue += load * 0.21;
    if (load * score + this.fatigue < this.strength) return null;
    this.fatigue = 0;
    this.strength *= 1.24;
    const cells = [];
    m.firstIntact = cut;
    for (let i = start; i < cut; i++) {
      cells.push(m.takeChar(i, 1));
      Object.assign(m.wood[i], {
        fuel: 0,
        carbon: 0,
        residue: 0,
        paraffin: 0,
        heat: 0,
        ember: 0,
        dose: 0,
        fume: 0,
        smoldering: false,
      });
    }
    return { start, cut, load, cells };
  }
}
if (typeof module !== "undefined") module.exports = { MatchTable, BrittleEnd };
