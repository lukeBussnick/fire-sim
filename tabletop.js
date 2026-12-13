"use strict";

// Orthographic tabletop camera. X runs along the box, Y on the wood
// increases towards the viewer and Z rises off the finish. The ellipse of
// the cup gives the camera elevation. All distances are in scene units.
const TableSpace = (() => {
  const sine = 0.56,
    cosine = Math.sqrt(1 - sine * sine);
  const limit = (x) => Math.max(0, Math.min(1, x));
  function smooth(x) {
    x = limit(x);
    return x * x * (3 - 2 * x);
  }
  const project = (y, z) => sine * y - cosine * z;
  const depth = (screenY, z = 0) => (screenY + cosine * z) / sine;
  const floor = 0,
    paper = 1,
    striker = 2,
    metal = 3,
    wax = 4,
    dish = 5;

  function cylinder(id, x, y, r, lower, upper, top) {
    return {
      id,
      x,
      y: depth(y),
      radius: r,
      bottom: lower / cosine,
      height: upper / cosine,
      top,
    };
  }

  // Visible surface at a camera ray. Resolve a round object's front wall
  // and top separately, including the deep undercut on the torch.
  function surfaceAt(room, x, sy) {
    let z = 0,
      kind = floor,
      nx = 0,
      ny = 0,
      id = 0,
      edge = 1;
    const box = room.box;
    if (sy >= box.back * sine - box.height * cosine && sy <= box.front * sine) {
      const front = box.front * sine - box.height * cosine;
      const reach =
        sy >= front ? 261 - 0.11 * (sy - front) : 261 - (front - sy) * 0.071;
      if (Math.abs(x - box.x) < reach) {
        id = box.id;
        if (sy < front) {
          kind = paper;
          z = box.height;
        } else {
          kind = striker;
          z = (box.front * sine - sy) / cosine;
          ny = 1;
          edge = 0.34 + 0.66 * smooth(z / 19);
        }
      }
    }
    for (const obj of room.round) {
      const q = (x - obj.x) / obj.radius;
      if (Math.abs(q) >= 1) continue;
      const n = Math.sqrt(1 - q * q);
      const radiusY = sine * n * obj.radius;
      const topY = project(obj.y, obj.height);
      if (sy < topY - radiusY || sy > project(obj.y, obj.bottom) + radiusY)
        continue;
      if (sy < topY + radiusY) {
        kind = obj.top;
        z = obj.height;
        nx = ny = 0;
      } else {
        kind = metal;
        z = (obj.y * sine + radiusY - sy) / cosine;
        nx = q;
        ny = n;
        edge = 0.24 + 0.76 * smooth(z / 18);
      }
      id = obj.id;
    }
    return { x, y: depth(sy, z), z, kind, nx, ny, id, edge };
  }

  // From an elevated source a solid can cast a shadow only as far
  // as the ray grazing its top reaches the table. A higher receiver
  // further shortens that reach. Include the penumbra at both ends.
  function shadowBounds(room, light) {
    function bounds(o) {
      const x = o.radius ?? o.rx,
        y = o.radius ?? o.ry;
      const reach =
        light.z > o.height ? o.height / (light.z - o.height) : Infinity;
      const edge = (lo, offset) => (offset <= 0 ? lo : lo - offset * reach);
      // The box uses a separating-axis test across a clipped segment.
      // Its penumbra can cover a corner even at the near end of the ray.
      const pad = o === room.box ? light.radius : 1.501;
      const spread = o === room.box ? 0 : light.radius;
      const left = o.x - x - pad,
        right = o.x + x + pad;
      const back = o.y - y - pad,
        front = o.y + y + pad;
      return {
        left: edge(left, light.x + spread - left),
        right: -edge(-right, right + spread - light.x),
        back: edge(back, light.y + spread - back),
        front: -edge(-front, front + spread - light.y),
      };
    }
    return { box: bounds(room.box), round: room.round.map(bounds) };
  }
  function withinShadow(s, b) {
    return s.x >= b.left && s.x <= b.right && s.y >= b.back && s.y <= b.front;
  }

  // Clip a shadow ray to the height interval of a solid, then find the
  // separation in the table plane. A finite emitter produces a penumbra
  // that widens with the distance from the object to the receiver.
  function transmission(room, s, light, dx, dy, dz, bounds) {
    const box = room.box;
    let visibility = 1;
    if (
      s.id !== box.id &&
      Math.min(s.z, light.z) < box.height &&
      (!bounds || withinShadow(s, bounds.box))
    ) {
      const u = dz > 0 ? Math.min(1, (box.height - s.z) / dz) : 1;
      const v = dz < 0 ? Math.max(0, (box.height - s.z) / dz) : 0;
      const cx = s.x + (u + v) * dx * 0.5 - box.x;
      const cy = s.y + (u + v) * dy * 0.5 - box.y;
      const ex = dx * (u - v) * 0.5,
        ey = dy * (u - v) * 0.5;
      const sx = Math.abs(cx) - box.rx - Math.abs(ex);
      const sy = Math.abs(cy) - box.ry - Math.abs(ey);
      if (sx < light.radius && sy < light.radius) {
        const across =
          (Math.abs(cx * dy - cy * dx) -
            box.rx * Math.abs(dy) -
            box.ry * Math.abs(dx)) /
          Math.sqrt(dx * dx + dy * dy + 1);
        const dist = Math.max(sx, sy, across);
        const t = limit(
          ((box.x - s.x) * dx + (box.y - s.y) * dy) / (1 + dx * dx + dy * dy),
        );
        visibility = smooth(
          0.5 + dist / (3 + light.radius * 2 * Math.min(u, t)),
        );
      }
    }
    const inv = 1 / (0.001 + dx * dx + dy * dy);
    for (let i = 0; i < room.round.length && visibility > 0; i++) {
      const o = room.round[i];
      if (
        s.id === o.id ||
        (bounds && !withinShadow(s, bounds.round[i])) ||
        Math.min(s.z, light.z) >= o.height ||
        Math.max(s.z, light.z) <= o.bottom
      )
        continue;
      const a = dz === 0 ? 0 : (o.bottom - s.z) / dz,
        b = dz === 0 ? 1 : (o.height - s.z) / dz;
      const start = Math.max(0, Math.min(a, b)),
        stop = Math.min(1, Math.max(a, b));
      const x = s.x - o.x,
        y = s.y - o.y;
      const t = Math.max(start, Math.min(stop, -(x * dx + y * dy) * inv));
      const distance =
        Math.sqrt((x + dx * t) ** 2 + (y + dy * t) ** 2) - o.radius;
      visibility = Math.min(
        visibility,
        smooth(0.5 + distance / (3 + 2 * t * light.radius)),
      );
    }
    return visibility;
  }

  // Only settled sticks below this one in draw order can carry its load.
  // Sample the projected upper arc of the nearest section at a crossing.
  function onWood(nodes, X, Y, radius, point) {
    if (X < nodes[0].x - 14 || X > nodes.at(-1).x + 7) return point;
    let k = 1;
    while (k < nodes.length - 1 && nodes[k].x < X) k++;
    const a = nodes[k - 1],
      b = nodes[k];
    const f = limit((X - a.x) / Math.max(0.001, b.x - a.x));
    const r = a.radius + (b.radius - a.radius) * f;
    const dx = X - a.x - f * (b.x - a.x);
    const dy = Y + radius * cosine - a.screenY - f * (b.screenY - a.screenY);
    const gap2 = dx * dx + dy * dy;
    if (gap2 >= r * r) return point;
    const z = a.z + f * (b.z - a.z) + Math.sqrt(r * r - gap2);
    if (z <= point.z) return point;
    return {
      x: X,
      y: depth(Y + radius * cosine, z),
      z,
      kind: 6,
      ny: 0,
      nx: 0,
      id: 4,
      edge: 1,
    };
  }

  // In the fixed camera view each section sets a lower bound on the
  // shaft's height. Find the lowest straight line above all of them at
  // the center of mass. Its contacts straddle the load, so an overhang
  // tips until the wood on the other side of the fulcrum touches down.
  function balance(room, m, x, y, cs = 1, sn = 0, pressHead = false) {
    const hull = [];
    let mass = 0,
      moment = 0;
    for (let i = m.firstIntact; i < m.wood.length; i++) {
      const w = m.wood[i],
        { u, lift } = m.fiber(i);
      // Allow a little mass for the ash and the unspent coating.
      const load =
        0.045 +
        0.955 * limit(w.fuel + w.carbon) +
        (i === 0 ? m.coatingLoad : 0);
      mass += load;
      moment += u * load;
      const dx = m.offsetX(u, lift),
        dy = m.offsetY(u, lift);
      const X = x + cs * dx - sn * dy,
        Y = y + sn * dx + cs * dy;
      const radius = i ? 6.4 : m.headRadius;
      let point = surfaceAt(room, X, Y + radius * cosine);
      // A narrow lip may touch between the projected underside and
      // the center of the stick, or catch one edge of the wood.
      for (let j = -1; j <= 1; j++) {
        const p = surfaceAt(room, X + j * radius * 0.68, Y);
        if (p.z > point.z) point = p;
      }
      if (room.resting)
        for (const stick of room.resting)
          point = onWood(stick, X, Y, radius, point);
      point.station = i;
      const z = point.z + radius;
      // Maintain the upper convex hull in material order.
      while (hull.length > 1) {
        const a = hull.at(-2),
          b = hull.at(-1);
        if ((b.z - a.z) * (u - b.u) > (z - b.z) * (b.u - a.u)) break;
        hull.pop();
      }
      hull.push({ u, lift, z, point });
    }
    // With the far end in the hand, the head can touch down even
    // when a raised support under the shaft would tip a free stick.
    if (pressHead) {
      const slope = Math.max(
        0,
        Math.min(1.6, (hull[1].z - hull[0].z) / (hull[1].u - hull[0].u)),
      );
      let base = 0;
      for (const p of hull) base = Math.max(base, p.z - slope * p.u);
      return { base, slope };
    }
    const center = moment / mass;
    let k = 1;
    while (hull[k].u < center) k++;
    const a = hull[k - 1],
      b = hull[k];
    const slope = (b.z - a.z) / (b.u - a.u);
    const left = (b.u - center) / (b.u - a.u);
    return {
      base: a.z - slope * a.u,
      slope,
      pivot: a.z > b.z ? a : b,
      center,
      contact: left >= 0.5 ? a.point : b.point,
    };
  }

  // Give part of the fall a visible turn about the upper contact.
  // Test the projected turn first. Moving the free end across another
  // silhouette can change the supports or even reverse the torque.
  function pivotFall(room, m, x, y, rest, space, travel) {
    if (
      Math.abs(rest.slope) < 0.07 ||
      travel < 8 ||
      space <= 0 ||
      rest.pivot.point.ny !== 0
    )
      return null;
    const { u, lift } = rest.pivot;
    const dx = m.offsetX(u, lift),
      dy = m.offsetY(u, lift);
    let turn =
      Math.max(-0.135, Math.min(0.135, -rest.slope * 0.36)) *
      smooth(travel / 60);
    while (Math.abs(turn) > 0.018) {
      const cs = Math.cos(turn),
        sn = Math.sin(turn);
      const X = x + dx - (cs * dx - sn * dy),
        Y = y + dy - (sn * dx + cs * dy);
      const landed = balance(room, m, X, Y, cs, sn);
      if (
        Y - y <= space &&
        Math.abs(landed.slope - rest.slope) < 0.045 &&
        landed.pivot.point.id === rest.pivot.point.id &&
        Math.abs(landed.pivot.u - u) < 12
      )
        return { u, lift, turn, angle: m.angle, contact: landed.contact };
      turn *= 0.5;
    }
    return null;
  }

  // Lifting through a flame follows its vertical axis. Solve for the
  // common lift at the piece of wood crossing that axis, interpolating
  // between samples. Outside the shaft, follow the nearer end.
  function liftAt(nodes, axis, carry) {
    let k = 1;
    while (k < nodes.length - 1 && nodes[k].x < axis.x) k++;
    const a = nodes[k - 1],
      b = nodes[k];
    const f = limit((axis.x - a.x) / Math.max(1e-6, b.x - a.x));
    const sy = a.screenY + f * (b.screenY - a.screenY);
    const dx = Math.abs(a.x + f * (b.x - a.x) - axis.x);
    const target = axis.y * sine - sy - (a.delta + f * (b.delta - a.delta));
    // A high tail can reach a low flame by lowering the other end.
    // Ease back to the usual carrying height away from the rim.
    const near =
      smooth(1 - dx / 80) *
      smooth(1 + (project(axis.y, axis.height) - sy) / 42);
    return target + Math.max(0, carry - target) * (1 - near);
  }

  // When a flame is brought to the cotton, the hand can tip the
  // burning end into the open cup. Keep one straight support line
  // through the grip, with a lower bound at every sampled section.
  function reachWick(cup, nodes, m, x, y, rise) {
    const wax = cup.wax;
    const scale = cup.radius / 101;
    const tx = cup.x + (wax.tip.x + 6) * scale;
    const ty = cup.y * sine + (wax.tip.y + wax.recession - 58) * scale;
    let weight = 0,
      fire;
    for (const f of m.fires) {
      const dx = Math.abs(x + f.x - tx),
        dy = y + f.y - ty;
      const w =
        smooth((55 - dx) / 42) *
        smooth((dy + 36) / 28) *
        smooth((50 - dy) / 32);
      if (w > weight) {
        weight = w;
        fire = f;
      }
    }
    if (!weight) return rise;
    const top = cup.height * cosine;
    const surface = top - (6.5 + wax.recession) * scale;
    const z = wickDepth(cup, wax) * sine - (y + fire.y);
    const coord = nodeCoordinate(nodes, fire.front);
    const k = Math.min(9, Math.floor(coord));
    const delta =
      nodes[k].delta + (coord - k) * (nodes[k + 1].delta - nodes[k].delta);
    let base = z - delta;
    const limit = 0.44;
    for (const p of nodes) {
      const across = p.x - cup.x;
      const pad = p.radius * cosine;
      const chord2 = (94 * scale - p.radius) ** 2 - across * across;
      let min = p.support;
      if (chord2 > 0) {
        // A ray can enter through the opening only if it clears
        // the front lip on the way down. Respect the rear wall too.
        const edge = Math.sqrt(chord2) * sine;
        const middle = cup.y * sine - p.screenY;
        const open = smooth((middle + edge - top - pad) / 10);
        const inner = Math.max(surface + pad, middle - edge);
        min -= open * Math.max(0, min - inner);
      }
      p.bound = min - p.delta;
      p.arm = p.u - fire.u;
      base = Math.max(base, p.bound - limit * Math.abs(p.arm));
    }
    // If both ends touch the rim, the line joining those contacts
    // limits the descent even with room below the burning section.
    for (const a of nodes)
      if (a.arm < 0)
        for (const b of nodes)
          if (b.arm > 0)
            base = Math.max(
              base,
              (a.bound * b.arm - b.bound * a.arm) / (b.arm - a.arm),
            );
    let lo = -limit,
      hi = limit;
    for (const p of nodes) {
      if (p.arm > 0) lo = Math.max(lo, (p.bound - base) / p.arm);
      if (p.arm < 0) hi = Math.min(hi, (p.bound - base) / p.arm);
    }
    const slope = Math.max(lo, Math.min(hi, 0));
    for (const p of nodes) p.delta += weight * slope * p.arm;
    return rise + weight * (base - rise);
  }

  // Blend a resting pose into the grasp while keeping the projected
  // wood and the point under the finger stationary.
  function splint(room, m, x, y, held) {
    const box = room.box;
    const front = box.front * sine;
    const gap = Math.max(
      0,
      Math.abs(x - box.x) - box.rx,
      front - 66 - y,
      y - front,
    );
    const contact = smooth(1 - gap / 58);
    // A hand bringing a fresh head to an ember lowers the stick toward
    // its actual supports. A ledge can still keep the two apart.
    let press = 0;
    const lowering = m.canStrike
      ? 1
      : m.emberPickup
        ? smooth(1 - m.headAge / 15)
        : 0;
    if (held && room.hot && lowering) {
      for (const cell of room.hot) {
        const distance = Math.hypot(x - cell.x, y - cell.y);
        press = Math.max(
          press,
          smooth((45 - distance) / 28) * smooth((cell.heat - 0.46) / 0.12),
        );
      }
    }
    press *= lowering;
    const rest = held < 1 ? balance(room, m, x, y) : null;
    const low = press ? balance(room, m, x, y, 1, 0, true) : null;
    const nodes = [];
    const carry = 65 + (Math.max(11, front + 8 - y) - 65) * contact;
    let rise = 0;
    for (let j = 0; j <= 10; j++) {
      const i = m.firstIntact + ((40 - m.firstIntact) * j) / 10;
      const { u, lift } = m.fiber(i);
      const X = x + m.offsetX(u, lift),
        Y = y + m.offsetY(u, lift);
      const tilt = (y - Y - 0.18 * u) * cosine ** 2;
      const delta = tilt * (1 - contact) + (y - Y) * contact;
      const radius = i ? 6.4 : m.headRadius;
      const pad = i ? 6 : (11 / 13) * radius;
      // Ease upward just before crossing a silhouette, then follow the
      // front face down. Keep one rigid support height along the shaft.
      const cover =
        smooth(1 + (box.rx + 10 - Math.abs(X - box.x)) / 45) *
        smooth(1 + (Y - project(box.back, box.height) + 8) / 40);
      let support =
        cover * Math.max(0, Math.min(box.height * cosine, front - Y));
      for (const o of room.round) {
        const q = Math.max(0, Math.abs(X - o.x) - 10) / o.radius;
        const r = o.radius * sine * Math.sqrt(Math.max(0, 1 - q * q));
        const end = project(o.y, o.bottom) + r;
        const w =
          smooth(1 + ((1 - q) * o.radius) / 35) *
          smooth(1 + (Y - project(o.y, o.height) + r) / 32);
        support = Math.max(
          support,
          w *
            Math.max(
              0,
              Math.min(o.height * cosine, end - Y + o.bottom * cosine),
            ),
        );
      }
      // The fingers can lift over the label as well as over bare wood.
      // Bring the head down to meet the strip as it crosses the lip.
      const above = 30 * (1 - contact) * cover * smooth((front - Y - 66) / 42);
      const minimum = support + pad + above;
      rise = Math.max(rise, minimum - delta);
      nodes.push({
        x: X,
        screenY: Y,
        delta,
        u,
        radius,
        support: minimum,
        station: i,
      });
    }
    if (held && contact < 1) {
      // Carry at a continuous depth between the vessels, even when
      // neither is lit. The striker and all solid supports take priority.
      const left = Math.max(0, nodes[0].x - room.cup.x);
      const right = Math.max(0, room.bell.x - nodes.at(-1).x);
      const mix = smooth(left / Math.max(1, left + right));
      const target =
        (1 - mix) * liftAt(nodes, room.cup, carry) +
        mix * liftAt(nodes, room.bell, carry);
      rise = Math.max(rise, carry + (1 - contact) * (target - carry));
    } else rise = Math.max(rise, carry);
    if (held && !contact && room.cup.wax && m.state === "lit")
      rise = reachWick(room.cup, nodes, m, x, y, rise);
    for (const p of nodes) {
      let high = (rise + p.delta) / cosine;
      if (low) high += press * (low.base + low.slope * p.u - high);
      p.z = rest
        ? (1 - held) * (rest.base + rest.slope * p.u) + held * high
        : high;
      p.y = depth(p.screenY, p.z);
    }
    return nodes;
  }

  // The fingers lower the wood most of the way. Once they open, integrate
  // the last couple of millimetres under gravity. Resolve the instant of
  // impact within the tick so short falls don't all land at the same speed.
  const gravity = (9.81 * 8125) / (60 * 60);
  function fragmentFloor(room, x, y) {
    const b = room.box;
    let floor =
      Math.abs(x - b.x) <= b.rx && y >= b.back && y <= b.front ? b.height : 0;
    for (const obj of room.round)
      if ((x - obj.x) ** 2 + (y - obj.y) ** 2 <= obj.radius ** 2)
        floor = Math.max(floor, obj.height);
    return floor;
  }

  class Placement {
    constructor() {
      this.grip = this.height = this.travel = 0;
      this.fall = this.impact = this.turn = null;
      this.tilted = false;
      this.releaseForce = null;
    }
    pickUp(time) {
      this.travel = this.pace = 0;
      this.releaseForce = null;
      this.moved = time;
    }
    carry(distance, time) {
      this.travel += distance;
      const dt = Math.max(1, time - this.moved);
      // Average over the last few finger samples. A final subpixel
      // correction should neither simulate a throw nor erase one.
      const retain = Math.exp(-dt / 70);
      this.pace =
        this.pace * retain + Math.min((distance / dt) * (1 - retain), 1);
      this.moved = time;
    }
    release(time) {
      const speed =
        Math.min(this.pace, 1) * Math.exp(-Math.max(0, time - this.moved) / 95);
      this.releaseForce = smooth((speed - 0.06) / 0.33);
      // A quick flick may start and end between two display frames.
      if (!this.height && this.travel > 8) {
        this.grip = limit(this.travel / 40);
        this.height = smooth(this.grip);
      }
    }

    step(room, m, x, y, raised, space = Infinity) {
      this.impact = this.turn = null;
      if (raised) {
        this.fall = null;
        this.grip = limit(this.grip + 1 / 7);
        this.height = smooth(this.grip);
        return 0;
      }
      if (!this.height && !this.fall) {
        this.travel = 0;
        return 0;
      }
      if (!this.fall) {
        const rest = balance(room, m, x, y);
        const high = splint(room, m, x, y, this.height);
        const gap =
          fuelHeight(high, m.station(rest.center)) -
          (rest.base + rest.center * rest.slope);
        // The head may already be pressed to the striker.
        if (gap < 0.5) {
          this.grip = this.height = this.travel = 0;
          return 0;
        }
        // A tap returns to the same spot. After carrying the match,
        // part of the descent is visible along the camera's vertical.
        const force = this.releaseForce ?? 1;
        const travel = this.releaseForce === null ? this.travel : 60 * force;
        let drop =
          Math.max(
            0,
            Math.min(space, gap * cosine, this.releaseForce === null ? 18 : 32),
          ) * smooth(travel / 60);
        // Near a lip, lower along the camera ray. A vertical screen
        // offset there could move the wood onto another level.
        const pivot = this.tilted
          ? null
          : pivotFall(room, m, x, y, rest, space, travel);
        if (pivot) drop = 0;
        else if (drop) {
          const next = balance(room, m, x, y + drop);
          if (
            Math.abs(next.base - rest.base) > 0.5 ||
            Math.abs(next.slope - rest.slope) > 0.002
          )
            drop = 0;
        }
        this.fall = {
          pivot,
          start: gap,
          z: gap,
          speed: 0,
          grip: this.grip,
          force,
          drop,
          bounced: false,
        };
        this.travel = 0;
        this.releaseForce = null;
      }
      const f = this.fall;
      const before = f.z;
      let dt = 1;
      // A supported descent, then free flight and at most one small rebound.
      while (dt > 0) {
        const guided = f.z > 18 && !f.bounced;
        const target = guided ? 18 : 0;
        const a = gravity * (guided ? 0.065 : 1) * (0.24 + 0.76 * f.force);
        const speed = Math.sqrt(f.speed ** 2 + 2 * a * (f.z - target));
        const time = (speed - f.speed) / a;
        if (time > dt) {
          f.z -= dt * (f.speed + 0.5 * a * dt);
          f.speed += dt * a;
          break;
        }
        f.z = target;
        f.speed = speed;
        dt -= time;
        if (guided) continue;
        if (f.bounced) {
          this.fall = null;
          break;
        }
        const landing = y + (f.drop * before) / f.start;
        const rest = balance(room, m, x, landing);
        const point = f.pivot?.contact ?? rest.contact;
        // A vertical face limits how far back the wood may sit,
        // but cannot produce an upward landing impulse.
        if (point.ny !== 0) {
          this.fall = null;
          break;
        }
        let mass = m.coatingLoad;
        for (const w of m.wood) mass += limit(w.fuel + w.carbon);
        const card = point.kind === paper || point.kind === striker;
        // The fingers absorb the last impulse of a deliberate set-down.
        const rebound = (card ? 0.13 : 0.3) * f.force;
        f.speed *= 0.13 + 0.87 * f.force;
        this.impact = {
          point,
          card,
          // A narrow fulcrum concentrates the bending load, even if
          // the other end is where most of the weight comes to rest.
          fulcrum:
            f.pivot || Math.abs(rest.slope) > 0.045 || point.id === 4
              ? rest.pivot.point
              : null,
          speed: f.speed,
          rebound,
          delay: (2 * f.speed * rebound) / (gravity * 60),
          mass: mass / (m.wood.length + 3),
        };
        f.bounced = true;
        f.speed *= -rebound;
      }
      const fraction = limit(f.z / f.start);
      if (f.pivot) {
        const { u, lift, turn, angle } = f.pivot;
        this.turn = { u, lift, angle: angle + turn * (1 - fraction) };
        this.tilted = true;
      }
      this.grip = f.grip * Math.sqrt(fraction);
      this.height = smooth(f.grip) * fraction;
      return (f.drop * (before - f.z)) / f.start;
    }
  }

  // Signed gap from the nearest face of each piece of wood to a
  // vertical slice through the gas. The head is wider than the shaft.
  function nodeCoordinate(nodes, index) {
    const start = nodes[0].station ?? 0;
    return (Math.max(0, index - start) * 10) / (40 - start);
  }
  function contactDepth(nodes, vessel) {
    return {
      sine,
      gap(index) {
        const coord = nodeCoordinate(nodes, index);
        const k = Math.min(nodes.length - 2, Math.floor(coord));
        const a = nodes[k],
          b = nodes[k + 1];
        const d = a.y + (b.y - a.y) * (coord - k) - vessel.y;
        const r = index ? b.radius : a.radius;
        return Math.sign(d) * Math.max(0, Math.abs(d) - r);
      },
    };
  }

  function fuelHeight(nodes, index) {
    const coord = nodeCoordinate(nodes, index);
    const a = Math.min(9, coord | 0);
    return nodes[a].z + (coord - a) * (nodes[a + 1].z - nodes[a].z);
  }

  // Use the same support heights as the lights. Each fire and puff
  // keeps its own position. The sound of motion uses the whole match.
  function burnSite(nodes, x, y, match, site) {
    const point = site ?? match.fires[0];
    let dx = point.x,
      dy = point.y,
      z = fuelHeight(nodes, point.front);
    if (!site && match.power > 0) {
      dx = match.soundX;
      dy = 0;
      z = 0;
      for (const f of match.fires) {
        const share = f.power / match.power;
        dy += f.y * share;
        z += fuelHeight(nodes, f.front) * share;
      }
    }
    return { x: x + dx, y: depth(y + dy, z), z };
  }

  // Shadow rays run from the luminous centroid to the actual receiver.
  // A straight stick needs one capsule. Subdivide at bends far enough
  // from the chord to matter on the three-unit lighting grid.
  function shadowRays(nodes, light) {
    const rays = [];
    function add(start, end) {
      const a = nodes[start],
        b = nodes[end];
      const dx = b.x - a.x,
        dy = b.y - a.y,
        dz = b.z - a.z;
      const length = Math.hypot(dx, dy, dz);
      const u = dx / length,
        v = dy / length,
        w = dz / length;
      let error = 2.3 ** 2,
        split;
      for (let i = start + 1; i < end; i++) {
        const x = nodes[i].x - a.x,
          y = nodes[i].y - a.y,
          z = nodes[i].z - a.z;
        const dist = x * x + y * y + z * z - (x * u + y * v + z * w) ** 2;
        if (dist > error) {
          error = dist;
          split = i;
        }
      }
      if (split !== undefined) {
        add(start, split);
        add(split, end);
        return;
      }
      const x = a.x - light.x,
        y = a.y - light.y,
        z = a.z - light.z;
      rays.push({
        x,
        y,
        z,
        u,
        v,
        w,
        length,
        along: x * u + y * v + z * w,
        radius: b.radius,
      });
    }
    add(0, nodes.length - 1);
    // A separating axis rules out rays on the far side of the light
    // before testing the individual capsules. Include the full source.
    const bounds = (axis) => {
      let first = Infinity,
        last = -Infinity;
      for (const p of nodes) {
        first = Math.min(first, p[axis] - 15);
        last = Math.max(last, p[axis] + 15);
      }
      return [
        first > light[axis] + light.radius ? first : -Infinity,
        last < light[axis] - light.radius ? last : Infinity,
      ];
    };
    const [left, right] = bounds("x"),
      [back, front] = bounds("y"),
      [bottom, top] = bounds("z");
    return {
      rays,
      head: nodes[0].radius,
      width: light.radius,
      left,
      right,
      back,
      front,
      bottom,
      top,
    };
  }

  // Integrate a smooth approximation to the covered strip across the
  // emitter. Distant receivers see light around both edges of the wood.
  function cover(distance2, r, blur) {
    if (distance2 >= (r + blur) ** 2) return 0;
    const d = Math.sqrt(Math.max(0, distance2));
    return (
      smooth(0.5 + (r - d) / (2 * blur)) - smooth(0.5 - (r + d) / (2 * blur))
    );
  }
  // Nearby wood also occludes diffuse skylight. This matters on the
  // front of the striker, which faces away from the window itself.
  function contactShade(shadow, x, y, z) {
    let shade = 0;
    for (let i = 0; i < shadow.rays.length; i++) {
      const p = shadow.rays[i];
      const a = x - p.x,
        b = y - p.y,
        c = z - p.z;
      const k = Math.min(p.length, Math.max(0, a * p.u + b * p.v + c * p.w));
      const d2 = (a - k * p.u) ** 2 + (b - k * p.v) ** 2 + (c - k * p.w) ** 2;
      if (d2 < 27 * 27)
        shade = Math.max(
          shade,
          limit((p.radius ** 2 + 8) / (d2 + 8)) * smooth(1 - d2 / 729),
        );
      if (!i) {
        const h2 = a * a + b * b + c * c;
        if (h2 < 27 * 27)
          shade = Math.max(
            shade,
            limit(shadow.head ** 2 / (h2 + 1)) * smooth(1 - h2 / 729),
          );
      }
    }
    return shade;
  }
  function blocked(shadow, x, y, z, d2) {
    if (d2 < 1) return 0;
    const inv = 1 / d2;
    let opacity = 0;
    for (let i = 0; i < shadow.rays.length; i++) {
      const p = shadow.rays[i];
      const dot = p.x * x + p.y * y + p.z * z;
      const slope = p.u * x + p.v * y + p.w * z;
      const t = (dot - p.along * slope) / Math.max(0.001, d2 - slope * slope);
      const k = Math.min(p.length, Math.max(0, t * slope - p.along));
      const depth = (dot + k * slope) * inv;
      if (depth > 0 && depth < 1) {
        const a = p.x + p.u * k - depth * x,
          b = p.y + p.v * k - depth * y,
          c = p.z + p.w * k - depth * z;
        opacity = Math.max(
          opacity,
          cover(
            a * a + b * b + c * c,
            p.radius,
            1.8 + shadow.width * (1 - depth),
          ),
        );
      }
      // The dipped head is round and blocks a smaller fraction of a
      // large light than a long strip of the same width.
      if (!i && dot > 0 && dot < d2) {
        const blur = 1.8 + shadow.width * (1 - dot * inv);
        const radial = p.x * p.x + p.y * p.y + p.z * p.z - dot * dot * inv;
        opacity = Math.max(
          opacity,
          cover(radial, shadow.head, blur) * Math.min(1, shadow.head / blur),
        );
      }
    }
    return opacity;
  }

  // The upper and camera-facing facets share an edge along the local
  // tangent. Resolve light into this moving frame on the curved splint.
  const windowLight = {
    x: 450 - 12200,
    y: depth(360 - 4400),
    z: 10000 / cosine,
    radius: 6100,
  };
  // The projected gap to the cup can be small even with the burning
  // section well in front of the wax. Use the same depth as its light.
  function wickDepth(cup, wax) {
    return cup.y + ((wax.braid[0].y - 18.5) * cup.radius) / (101 * sine);
  }

  function wickContact(room, wax, m, x, y, held) {
    let nodes;
    const ground = wickDepth(room.cup, wax);
    return {
      sine,
      aim: held >= 0.95 && wax.tip.y + wax.recession < 8,
      wood() {
        return (nodes ??= splint(room, m, x, y, held));
      },
      distance(f) {
        return depth(y + f.y, fuelHeight(this.wood(), f.front)) - ground;
      },
    };
  }

  function heatWax(room, wax, m, x, y, held, contact) {
    if (m.state !== "lit" || wax.supply.spent) return;
    const cup = room.cup,
      scale = cup.radius / 101;
    const lip = ((6.5 + wax.recession) * scale) / cosine;
    let nodes;
    for (const f of m.fires) {
      if (
        Math.abs(x + f.x - cup.x) > 270 ||
        Math.abs(y + f.y - project(cup.y, cup.height)) > 270
      )
        continue;
      nodes ??= contact?.wood() ?? splint(room, m, x, y, held);
      const site = burnSite(nodes, x, y, m, f);
      if (Math.abs(site.y - cup.y) > 190) continue;
      const light = f.air.lowerFlame();
      if (!light) continue;
      wax.irradiate(
        (site.x + light.x - cup.x) / scale,
        ((site.y - cup.y) * sine) / (0.52 * scale),
        (site.z + light.up / cosine - cup.height + lip) / scale,
        lip / scale,
        light.power / (scale * scale),
      );
    }
  }

  // The wax sits below the lip, so it receives a different shadow
  // from the one on the rim. Project the cotton and splint onto the
  // thermal mesh at the current fill level. Leave some sky fill to
  // approximate light scattered through the translucent surface.
  function waxDaylight(cup, wax, nodes, field, cotton) {
    const { side, pitch, braid, recession } = wax;
    const scale = cup.radius / 101;
    const light = windowLight;
    const z = cup.height - ((6.5 + recession) * scale) / cosine;
    const base = braid[0];
    const splint = nodes && shadowRays(nodes, light);
    const fibers = braid.map((p, i) => {
      const pt = {
        x: cup.x + (p.x + 6) * scale,
        y: wickDepth(cup, wax),
        z: z + ((base.y - p.y) * scale) / cosine,
        radius: (3 - 0.28 * p.char) * scale,
      };
      cotton[i] = 1;
      if (splint) {
        const dx = pt.x - light.x,
          dy = pt.y - light.y,
          dz = pt.z - light.z;
        cotton[i] -=
          0.68 * blocked(splint, dx, dy, dz, dx * dx + dy * dy + dz * dz);
      }
      return pt;
    });
    const cord = shadowRays(fibers, light);
    const center = (side - 1) / 2;
    const dz = z - light.z;
    for (let j = 0, k = 0; j < side; j++) {
      const dy = cup.y + ((j - center) * pitch * scale * 0.52) / sine - light.y;
      for (let i = 0; i < side; i++, k++) {
        const dx = cup.x + (i - center) * pitch * scale - light.x;
        const d2 = dx * dx + dy * dy + dz * dz;
        let shade = blocked(cord, dx, dy, dz, d2);
        let close = 0;
        if (splint) {
          shade = Math.max(shade, blocked(splint, dx, dy, dz, d2));
          close = contactShade(splint, dx, dy, dz);
        }
        field[k] = 1 - 0.59 * shade - 0.52 * (1 - shade) * close;
      }
    }
  }

  function splintLight(room, nodes, lamps) {
    const faces = [],
      head = [];
    for (let i = 0; i <= 40; i++) {
      const coord = nodeCoordinate(nodes, i);
      const k = Math.min(9, coord | 0),
        f = coord - k;
      const a = nodes[k],
        b = nodes[k + 1];
      const p = {
        x: a.x + (b.x - a.x) * f,
        y: a.y + (b.y - a.y) * f,
        z: a.z + (b.z - a.z) * f,
      };
      const dx = b.x - a.x,
        dy = b.y - a.y,
        dz = b.z - a.z;
      const length = Math.hypot(dx, dy, dz);
      const horizontal = dx / length,
        vertical = (dz * cosine - dy * sine) / length;
      const toward = (dy * cosine + dz * sine) / length;
      const along = Math.hypot(horizontal, vertical);
      const right = horizontal / along,
        up = vertical / along;
      // A soft source lights even a grazing surface along one edge.
      const sample = (lamp, power) => {
        const x = lamp.x - p.x,
          y = lamp.y - p.y,
          z = lamp.z - p.z;
        const d2 = x * x + y * y + z * z;
        if (power && d2 > 540 * 540) return;
        const d = Math.sqrt(d2 + Math.max(1, lamp.radius * lamp.radius));
        const ax = (x * right + (z * cosine - y * sine) * up) / d;
        const ay = ((z * cosine - y * sine) * right - x * up) / d;
        const az = (y * cosine + z * sine) / d;
        const front = az * along - ax * toward;
        const spread = lamp.radius / d;
        const incidence = (dot) =>
          0.5 * (dot + Math.sqrt(dot * dot + spread * spread));
        const top = incidence(0.904 * ay + 0.427 * front);
        const side = incidence(0.904 * front - 0.427 * ay);
        if (!power) {
          face.skyTop = 0.64 + 0.47 * top;
          face.skySide = 0.55 + 0.4 * side;
          if (!i) head.push({ x: ax, y: -ay, z: az });
          return;
        }
        const visible = transmission(room, p, lamp, x, y, z);
        const strength =
          (power.diffuse * smooth((540 - Math.sqrt(d2)) / 193)) /
          (1 + d2 / 17300);
        const gain = visible * strength * 1.13;
        const t = 0.115 * strength + gain * top,
          s = 0.115 * strength + gain * side;
        face.tr += t * power.red;
        face.tg += t * power.green;
        face.tb += t * power.blue;
        face.sr += s * power.red;
        face.sg += s * power.green;
        face.sb += s * power.blue;
        if (!i)
          head.push({
            x: ax,
            y: -ay,
            z: az,
            spread,
            half: 1 / Math.sqrt(2 + 2 * az),
            r: power.red * gain,
            g: power.green * gain,
            b: power.blue * gain,
          });
      };
      const face = {
        tr: 0,
        tg: 0,
        tb: 0,
        sr: 0,
        sg: 0,
        sb: 0,
        skyTop: 0,
        skySide: 0,
      };
      sample(windowLight);
      for (const l of lamps) sample(l.lamp, l.spectrum);
      faces.push(face);
    }
    return { faces, head };
  }

  // Resolve the reflective surfaces inside the bell. The camera sees
  // two rounded lips around a shallow paraboloid. Intersect in artwork
  // units before rescaling the hit to the current tabletop layout.
  function brassPoint(bell, u, v) {
    const r = Math.hypot(u, v / sine);
    if (r >= 65) return null;
    const throat = Math.hypot(u, (v - 9.5) / sine);
    if (throat < 10.4) return null;
    const lip = throat < 15.3 || r > 57;
    let y,
      nx,
      ny,
      nz,
      polish,
      spread = 0;
    if (lip) {
      const outer = r > 57;
      const distance = outer ? r : throat;
      const slope = outer ? (r - 61) / 4 : (throat - 12.85) / 2.45;
      const a = (outer ? v : v - 9.5) / sine;
      nx = (slope * u) / distance;
      ny = (slope * a) / distance;
      nz = Math.sqrt(Math.max(0, 1 - slope * slope));
      y = a;
      polish = 1;
      // The rolled edge can turn through a large angle within one
      // projected sample. Approximate the variance of its normal.
      const step = 0.625 / (outer ? 4 : 2.45);
      const radial =
        1 + ((1 / (sine * sine) - 1) * (a * a)) / (distance * distance);
      spread = Math.min(0.12, (step * step * radial) / (12 * (nz * nz + 0.06)));
    } else {
      // v = sin(elevation) y + sag (1 - (u² + y²)/radius²).
      const sag = 9.5,
        k = sag / (57 * 57);
      const b = v - sag + k * u * u;
      y = (2 * b) / (sine + Math.sqrt(sine * sine - 4 * k * b));
      const slope = (2 * k) / cosine;
      nz = 1 / Math.hypot(1, u * slope, y * slope);
      nx = -u * slope * nz;
      ny = -y * slope * nz;
      polish = 0.48;
    }
    if (ny * cosine + nz * sine <= 0) return null;
    const scale = bell.radius / 64.5;
    return {
      x: bell.x + u * scale,
      y: bell.y + y * scale,
      z: bell.height + ((y * sine - v - 1.5) * scale) / cosine,
      nx,
      ny,
      nz,
      polish,
      spread,
    };
  }

  // A finite source broadens the highlight. Use the half-vector of
  // the incoming light and the direction back toward the camera.
  function brassGlint(s, light) {
    const x = light.x - s.x,
      y = light.y - s.y,
      z = light.z - s.z;
    const d2 = x * x + y * y + z * z;
    const d = Math.sqrt(d2 + 0.01);
    const facing = s.nx * x + s.ny * y + s.nz * z;
    if (facing <= 0) return 0;
    const hy = y + d * cosine,
      hz = z + d * sine;
    const half =
      (s.nx * x + s.ny * hy + s.nz * hz) /
      Math.sqrt(x * x + hy * hy + hz * hz + 0.01);
    if (half <= 0) return 0;
    const width =
      0.012 / s.polish + 0.06 * limit((light.radius * light.radius) / (d2 + 1));
    const blurred = width + s.spread;
    const lobe = blurred / (blurred + 1 - half);
    const gain = Math.sqrt(width / blurred);
    const shine =
      (1.6 * gain * s.polish * lobe * lobe * smooth((6 * facing) / d)) /
      (1 + d2 / 48000);
    if (shine < 0.001) return 0;
    const sh = light.shadow;
    return sh &&
      s.x >= sh.left &&
      s.x <= sh.right &&
      s.y >= sh.back &&
      s.y <= sh.front &&
      s.z >= sh.bottom &&
      s.z <= sh.top
      ? shine * (1 - blocked(sh, -x, -y, -z, d2))
      : shine;
  }

  function lightAt(room, s, l, bounds) {
    const x = l.x - s.x,
      y = l.y - s.y,
      z = l.z - s.z;
    const d2 = x * x + y * y + z * z;
    if (d2 > 540 * 540) return 0;
    const d = Math.sqrt(d2 + 16);
    const falloff = smooth((540 - d) / 193) / (1 + d2 / 56000);
    let visible = transmission(room, s, l, x, y, z, bounds);
    const sh = l.shadow;
    if (
      visible &&
      sh &&
      s.x >= sh.left &&
      s.x <= sh.right &&
      s.y >= sh.back &&
      s.y <= sh.front &&
      s.z >= sh.bottom &&
      s.z <= sh.top
    )
      visible *= 1 - blocked(sh, -x, -y, -z, d2);
    const direct = 0.085 + 0.915 * visible;
    if (s.kind === metal || s.kind === striker) {
      const facing = (x * s.nx + y * s.ny) / d;
      const diffuse = Math.max(0, facing);
      if (s.kind === striker)
        return falloff * direct * s.edge * (0.08 + 1.85 * diffuse);
      // Vertical brushing broadens the specular response in elevation.
      // The horizontal half-vector follows the moving flame around the cup.
      const hy = y + cosine * d;
      const half = Math.max(
        0,
        (s.nx * x + s.ny * hy) / Math.sqrt(x * x + hy * hy + 1),
      );
      const m = half * half,
        m4 = m * m * m * m;
      const spec = m4 * m4 * m4 * m4 * smooth(3 * facing + 0.35);
      const bounce = s.id === l.id ? 0.62 : 0.15;
      return (
        falloff * s.edge * direct * (bounce + 0.97 * diffuse + 1.95 * spec)
      );
    }
    const incidence = Math.max(0, z / d);
    const diffuse = 0.12 + incidence * 1.37;
    if (s.kind === paper) return falloff * direct * (0.25 + diffuse);
    if (s.kind === wax || s.kind === dish)
      return falloff * direct * diffuse * 0.83;
    const indirect = l.id === 0 ? 0.065 : 0.27;
    return falloff * (indirect + direct * (0.26 + 1.48 * incidence));
  }

  function create(wick, bowl) {
    const a = wick.size,
      b = bowl.width / 150;
    const cup = cylinder(
      2,
      wick.x - 6 * a,
      wick.y + 58 * a,
      101 * a,
      0,
      46 * a,
      wax,
    );
    const foot = cylinder(
      3,
      bowl.x + 1.5 * b,
      (bowl.baseY ?? bowl.y) + 73 * b,
      46 * b,
      0,
      26 * b,
      dish,
    );
    const bell = cylinder(
      3,
      foot.x,
      foot.y * sine,
      64.5 * b,
      26 * b,
      84 * b,
      dish,
    );
    const front = depth(596),
      back = depth(425);
    const box = {
      id: 1,
      x: 444,
      y: (front + back) / 2,
      rx: 253,
      ry: (front - back) / 2,
      front,
      back,
      height: 66 / cosine,
    };
    const round = [cup, foot, bell];
    const nozzle =
      bowl.baseY === undefined
        ? null
        : cylinder(
            3,
            bowl.x,
            foot.y * sine,
            31 * b,
            84 * b,
            foot.y * sine - bowl.y,
            dish,
          );
    if (nozzle) round.push(nozzle);
    return { box, cup, foot, bell, nozzle, round };
  }

  function emitter(room, id, x, y, lx, ly, height) {
    const body = id === 2 ? room.cup : id === 3 ? room.bell : null;
    // The luminous centroid can lean away from the fuel. In depth,
    // anchor it to the solid, including the actual height of the grip.
    const ground = body ? body.y : depth(y, height ?? surfaceAt(room, x, y).z);
    return {
      id,
      x: lx,
      y: ground,
      z: Math.max(5, (ground * sine - ly) / cosine),
      radius: Math.min(50, 18 + Math.abs(y - ly) * 0.32),
    };
  }
  return {
    sine,
    cosine,
    project,
    depth,
    create,
    surfaceAt,
    lightAt,
    brassPoint,
    brassGlint,
    splintLight,
    windowLight,
    waxDaylight,
    heatWax,
    wickContact,
    emitter,
    splint,
    Placement,
    gravity,
    fragmentFloor,
    fuelHeight,
    contactDepth,
    burnSite,
    shadowRays,
    shadowBounds,
    blocked,
    contactShade,
  };
})();
if (typeof module !== "undefined") module.exports = { TableSpace };
