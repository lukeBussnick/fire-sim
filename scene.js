"use strict";
const canvas = document.querySelector("canvas"),
  c = canvas.getContext("2d");
const statusText = document.querySelector("footer span"),
  sound = document.querySelector("#sound");
// Keep long presses on the game from starting a text range. Leave
// pointer events, native button activation and keyboard focus intact.
document.addEventListener("selectstart", (event) => event.preventDefault());
const canvasFilters = typeof c.filter === "string";
function surface(w, h) {
  let el = document.createElement("canvas");
  el.width = w;
  el.height = h;
  return el.getContext("2d");
}
// Some WebKit builds silently accept assignments to ctx.filter but draw
// the original art. Match the same exposure on the static layers once at
// layout time, without reading pixels (local file canvases can be tainted).
function drawPlate(
  g,
  image,
  box,
  brightness,
  saturation = 100,
  contrast = 100,
) {
  if (canvasFilters) {
    g.save();
    g.filter =
      (saturation === 0 ? "grayscale(1) " : "") +
      `brightness(${brightness}%)` +
      (saturation > 0 && saturation < 100
        ? ` saturate(${saturation}%)`
        : "") +
      (contrast !== 100 ? ` contrast(${contrast}%)` : "");
    g.drawImage(image, ...box);
    g.restore();
    return;
  }
  const [, , w, h] = box;
  const transform = g.getTransform();
  const width = Math.max(1, Math.ceil(w * Math.abs(transform.a)));
  const height = Math.max(1, Math.ceil(h * Math.abs(transform.d)));
  // Clip cover-sized table art to the viewport on narrow phones.
  const tableTop = image === table;
  const layer = surface(
    tableTop ? g.canvas.width : width,
    tableTop ? g.canvas.height : height,
  );
  const canvas = layer.canvas;
  const fill = (op, color, amount) => {
    layer.globalCompositeOperation = op;
    layer.globalAlpha = amount;
    rect(layer, 0, 0, canvas.width, canvas.height, color);
  };
  if (tableTop) {
    layer.setTransform(transform);
    layer.drawImage(image, ...box);
    layer.resetTransform();
  } else layer.drawImage(image, 0, 0, width, height);
  if (brightness < 100) fill("source-atop", "#000", 1 - brightness / 100);
  if (saturation < 100) {
    fill("saturation", "#888", 1 - saturation / 100);
    if (!tableTop) {
      layer.globalCompositeOperation = "destination-in";
      layer.globalAlpha = 1;
      layer.drawImage(image, 0, 0, width, height);
    }
  }
  // Subtract the contrast pivot before applying gain so highlights
  // in the opaque walnut map can still reach white without clipping early.
  let gain = (brightness * contrast) / 10000;
  if (contrast > 100) {
    fill("difference", "#fff", 1);
    fill("lighter", "#fff", (contrast - 100) / (200 * gain));
    fill("difference", "#fff", 1);
  }
  layer.globalCompositeOperation = "lighter";
  while (gain > 1) {
    layer.globalAlpha = Math.min(1, gain - 1);
    layer.drawImage(canvas, 0, 0);
    gain /= 2;
  }
  if (tableTop) {
    g.save();
    g.resetTransform();
    g.drawImage(canvas, 0, 0);
    g.restore();
  } else g.drawImage(canvas, ...box);
  canvas.width = canvas.height = 1;
}
function drawSoft(g, image, radius) {
  g.save();
  if (canvasFilters) {
    g.filter = "blur(" + radius + "px)";
    g.drawImage(image, 0, 0);
  } else {
    // Spread the color as well as the alpha of reflected surfaces.
    const small = surface(
      Math.ceil(image.width / radius),
      Math.ceil(image.height / radius),
    ).canvas;
    small.getContext("2d").drawImage(image, 0, 0, small.width, small.height);
    g.drawImage(small, 0, 0, image.width, image.height);
    small.width = small.height = 1;
  }
  g.restore();
}
function rect(g, x, y, w, h, color) {
  g.fillStyle = color;
  g.fillRect(x, y, w, h);
}
function oval(g, x, y, w, h, color) {
  g.fillStyle = color;
  g.beginPath();
  g.ellipse(x, y, w, h, 0, 0, Math.PI * 2);
  g.fill();
}
function ramp(g, y, h, ...colors) {
  let grad = g.createLinearGradient(0, y, 0, y + h);
  colors.forEach((col, i) => grad.addColorStop(i / (colors.length - 1), col));
  return grad;
}
// The static exposure is separate from the materials that catch match light.
// Keep the small lighting buffer in scene units even on high-DPI displays.
const table = new Image(),
  carton = new Image();
const bg = surface(1, 1),
  material = surface(1, 1),
  varnish = surface(1, 1);
let lighting;
const phone =
  Math.min(innerWidth, innerHeight) <= 600 &&
  (navigator.maxTouchPoints > 0 || matchMedia("(pointer: coarse)").matches);
let budget = new FrameBudget(phone);
const boxFrame = [178, 335, 533, 284];
let scale, ox, oy;
let candle = new Candle();
let bowl = new FireBowl();
let collar = turnedBrass();
let dial = new TorchDial();
const brass = new Image();
const torchButton = document.querySelector("#torch");
function layoutBowl() {
  const right = (innerWidth - ox) / scale;
  bowl.width = clamp((right - 645) * 0.81, 110, 150);
  bowl.x = Math.min(747, right - bowl.width / 2 - 12);
  bowl.baseY = 237;
  bowl.y = bowl.baseY - (57 * bowl.width) / 150;
  const w = bowl.width * scale;
  Object.assign(torchButton.style, {
    left: ox + bowl.x * scale - w / 2 + "px",
    top: oy + bowl.y * scale - w * 0.14 + "px",
    width: w + "px",
    height: w * 1.18 + "px",
  });
}
function placeBowl(g, base, shiny) {
  if (!brass.naturalWidth) return;
  g.save();
  g.translate(bowl.x, bowl.baseY);
  g.scale(bowl.width, bowl.width);
  drawPlate(
    g,
    brass,
    [-0.485, -0.33, 1, 1],
    base ? 86 : shiny ? 0 : 87,
    base ? 83 : 100,
  );
  g.scale(1 / 150, 1 / 150);
  drawPlate(
    g,
    collar,
    [-67.5, -78.5, 135, 115],
    base ? 86 : shiny ? 0 : 87,
    base ? 83 : 100,
  );
  g.restore();
}
function overBowl(a, b) {
  return (
    (Math.abs(a - bowl.x) < bowl.width * 0.25 &&
      b >= bowl.y - bowl.width * 0.14 &&
      b < bowl.baseY) ||
    Math.hypot(a - bowl.x, b - bowl.baseY - bowl.width * 0.16) <
      bowl.width * 0.53 ||
    (bowl.level &&
      Math.abs(a - bowl.x) < 42 &&
      b < bowl.y &&
      b > bowl.y - (116 + 49 * bowl.level) * torchStretch())
  );
}
function changeTorch(level = (bowl.level + 1) % 4) {
  unlock();
  const previous = bowl.level;
  bowl.setLevel(level);
  if (previous !== bowl.level) {
    dial.travel = 4;
    listen()?.valve(previous, bowl.level, torchSite());
  }
  torchHintUntil = performance.now() + 3800;
  torchButton.setAttribute(
    "aria-label",
    [
      "Light small torch",
      "Turn up to a larger jet",
      "Turn up to full flame",
      "Extinguish torch",
    ][bowl.level],
  );
}
function torchSite() {
  return TableSpace.emitter(lighting.space, 3, bowl.x, bowl.y, bowl.x, bowl.y);
}
torchButton.onclick = () => changeTorch();
torchButton.onkeydown = (e) => {
  if (e.key === "ArrowUp" || e.key === "ArrowDown") {
    e.preventDefault();
    changeTorch(bowl.level + (e.key === "ArrowUp" ? 1 : -1));
  }
};
const wick = { x: 0, y: 0, size: 1 };
const wickButton = document.querySelector("#wick");
const strikeButton = document.querySelector("#strike");
const lightButton = document.querySelector("#light");
const cup = new Image();
let dim = 0,
  dark = false;
let guiding = false,
  gesture = null,
  followSmoke = false;
let lastActivity = performance.now(),
  hintUntil = 0;
function wakeControls() {
  lastActivity = performance.now();
  document.body.classList.remove("quiet");
}
for (const type of ["pointerdown", "pointermove", "keydown", "focusin"])
  window.addEventListener(type, wakeControls);

function layoutCandle() {
  const left = -ox / scale;
  const narrow = clamp((left - 25) / 85);
  wick.size = 1 - 0.18 * narrow;
  wick.x = Math.max(155, left + 116 * wick.size + 12);
  wick.y = 211 - 35 * narrow;
  const width = 204 * wick.size * scale;
  Object.assign(wickButton.style, {
    left: ox + wick.x * scale - width * 0.53 + "px",
    top: oy + wick.y * scale - width * 0.23 + "px",
    width: width + "px",
    height: width * 0.78 + "px",
  });
}
function placeCandle(g, base, shiny) {
  if (!cup.naturalWidth) return;
  g.save();
  g.translate(wick.x, wick.y);
  g.scale(wick.size, wick.size);
  drawPlate(
    g,
    cup,
    [-128, -48, 246, 164],
    base ? 81 : shiny ? 0 : 64,
    base ? 84 : 100,
  );
  if (g === material) {
    // The match can light the wax from above. Remove the photograph's
    // fixed wick from its reflectance map as the live braid moves.
    g.filter = "none";
    const wax = g.createRadialGradient(-6, 12, 21, -6, 12, 37);
    wax.addColorStop(0, "#92805d");
    wax.addColorStop(1, "#92805d00");
    oval(g, -6, 12, 37, 37, wax);
  }
  g.restore();
}

function makeCandleSurface() {
  if (budget.efficient) {
    candle.smoke.coarse = candle.wax.coarse = true;
    candle.air.reduce();
    return new CandleSurface(candle.wax, 0.5);
  }
  return new CandleSurface(candle.wax, phone ? 1 : 2);
}
let candleSurface = makeCandleSurface();
function tipX() {
  return wick.x + candle.wax.tip.x * wick.size;
}
function tipY() {
  return wick.y + (candle.wax.tip.y + candle.wax.recession) * wick.size;
}
lightButton.onclick = () => {
  unlock();
  dark = !dark;
  lightButton.setAttribute("aria-pressed", String(dark));
  lightButton.title = dark ? "Restore room light" : "Dim room";
};
function overCup(a, b) {
  if (
    (candle.lit || candle.cool < 150) &&
    Math.abs(a - wick.x) < 56 &&
    b > wick.y - 115 &&
    b <= wick.y
  )
    return true;
  return (
    Math.hypot(
      (a - wick.x) / wick.size,
      ((b - wick.y - 26) / wick.size) * 1.26,
    ) < 105
  );
}

function wickSite() {
  return TableSpace.emitter(lighting.space, 2, tipX(), tipY(), tipX(), tipY());
}
function wickSound(lit, strength) {
  listen()?.wickSound(lit, wickSite(), strength);
}

function candleAction() {
  if (drag !== null || stroke) return;
  if (!candle.lit && !candle.wax.supply.spent && model.state !== "lit") {
    const burning = matches.stack.findLast((r) => r.model.state === "lit");
    if (burning) {
      syncHeld();
      focusMatch(burning);
    }
  }
  if (borrowing) lift = true;
  borrowing = null;
  unlock();
  if (candle.wax.supply.spent) {
    // The old wick leaves the scene. Its airborne smoke stays where it was.
    for (const puff of candle.smoke.puffs) {
      puff.x += tipX();
      puff.y += tipY();
      room.puffs.push(puff);
    }
    candle = new Candle();
    candleSurface = makeCandleSurface();
    idleView = null;
    guiding = false;
  } else if (candle.lit) {
    // A tap stands in for one short puff across the wick.
    candle.gust.swipe(-65, -32, 50, -37, 105);
    candle.snuff();
    flow.sweep(tipX() - 65, tipY() - 32, tipX() + 50, tipY() - 37, 52, 0.13);
    wickSound(false);
  } else if (model.state === "lit") {
    guiding = true;
    followSmoke = candle.cool < 116;
    lift = false;
  } else {
    hintUntil = performance.now() + 2200;
  }
}
wickButton.onclick = candleAction;
function tendCandle(fields) {
  const mx = px + model.frontX - tipX(),
    my = py + model.frontY - tipY();
  const lit = candle.lit;
  const contact = model.hotGas
    ? TableSpace.wickContact(
        supports(matches.current),
        candle.wax,
        model,
        px,
        py,
        placement.height,
      )
    : null;
  TableSpace.heatWax(
    supports(matches.current),
    candle.wax,
    model,
    px,
    py,
    placement.height,
    contact,
  );
  candle.tick(model, mx, my, flow, tipX(), tipY(), fields, wick.size, contact);
  if (lit && candle.lit && candle.wax.newChar) listen()?.wickTick(wickSite());
  // Time the sound to separation. Running out of wax makes no gust.
  if (lit && !candle.lit && candle.blowoff)
    wickSound(false, clamp(candle.wind / 19, 0.35, 1));
  if (!lit && candle.lit) {
    wickSound(true);
    if (guiding) lift = true;
    guiding = false;
  }
  if (guiding && model.state !== "lit") {
    guiding = false;
    lift = true;
  }
}

// A tap follows the same path as a hand-held match. The donor keeps
// burning independently, and a draft can still delay the catch.
let borrowing = null,
  pickup = null;
let torchHintUntil = 0;
function donor() {
  return candle.lit ? candle : bowl.level ? bowl : null;
}
function borrow() {
  const source = donor();
  if (!source || model.receivingEnd < 0 || drag !== null || stroke) return;
  unlock();
  guiding = false;
  lift = false;
  hintUntil = 0;
  borrowing = { source, age: 0 };
}
window.addEventListener("keydown", (e) => {
  if (document.getElementById("opening")?.open) return;
  if (e.altKey || e.ctrlKey || e.metaKey) return;
  if (
    (e.key === "ArrowUp" || e.key === "ArrowDown") &&
    e.target !== torchButton &&
    model.state === "lit" &&
    drag === null &&
    !guiding &&
    !borrowing
  ) {
    e.preventDefault();
    hand.choose(model);
    keyboardTilt = true;
    const step = ((e.key === "ArrowUp" ? -1 : 1) * Math.PI) / 12;
    targetAngle = clamp(targetAngle + step, -MAX_TILT, MAX_TILT);
  }
  if (e.key.toLowerCase() === "m" && !e.repeat) borrow();
});

function releaseTilt() {
  if (keyboardTilt) placement.releaseForce = 0;
  keyboardTilt = false;
}
window.addEventListener("keyup", (e) => {
  if (e.key === "ArrowUp" || e.key === "ArrowDown") releaseTilt();
});
window.addEventListener("blur", releaseTilt);

function torchStretch() {
  // Keep the small jets clear of the controls. On tall portrait screens
  // the last setting uses more of the available headroom. Projection,
  // heat transfer, refraction and contact all share this mapping.
  const gap = (oy + bowl.y * scale - controlEdge) / scale;
  const low = clamp(gap / 200, 0.28, 1.02) * (0.78 + 0.13 * clamp(bowl.column));
  const full = Math.max(low, (gap + 14 / scale) / 172);
  return low + (full - low) * clamp(bowl.column - 1);
}
function approach() {
  const { source } = borrowing;
  const i = model.receivingEnd;
  if (!(source.lit || source.level) || i < 0 || ++borrowing.age > 240) {
    borrowing = null;
    lift = true;
    return;
  }
  const w = model.wood[i];
  const tx =
    (source === candle ? tipX() + candle.wax.vaporX * wick.size : bowl.x) -
    model.offsetX(8 * i + w.shrink, w.lift);
  const cup = lighting.space.cup;
  // Reach into the plume above the rim as the candle burns down.
  // Keep the head below the controls even at full flow.
  const ty =
    (source === candle
      ? Math.min(
          tipY() + candle.wax.vaporY * wick.size - 23,
          TableSpace.project(cup.y, cup.height) - 19,
        )
      : bowl.y - Math.min(142, 80 + 45 * bowl.column) * torchStretch()) -
    model.offsetY(8 * i + w.shrink, w.lift);
  const speed = Math.min(7.4, 0.6 + borrowing.age * 0.55);
  const ratio = Math.min(0.17, speed / Math.max(1, Math.hypot(tx - x, ty - y)));
  x += (tx - x) * ratio;
  y += (ty - y) * ratio;
}

function drawAway() {
  const reach = Math.hypot(
    x - matches.current.home.x,
    y - matches.current.home.y,
  );
  lift = {
    x,
    y,
    t: 0,
    duration: Math.max(80, Math.ceil(reach / 4.6)),
    swing: 0,
    arch: 29,
  };
}

function exchangeFire() {
  const cx = px - tipX(),
    cy = py - tipY(),
    bx = px - bowl.x,
    by = py - bowl.y;
  const stretch = bowl.active ? torchStretch() : 1;
  const alreadyLit = model.state === "lit";
  const assisted = !!borrowing;
  const space = supports(matches.current);
  const wood = TableSpace.splint(space, model, px, py, placement.height);
  const wickCatch =
    candle.hotGas &&
    model.receive(
      candle,
      cx,
      cy,
      1,
      1,
      TableSpace.contactDepth(wood, space.cup),
    );
  const jetCatch =
    bowl.hotGas &&
    model.receive(
      bowl,
      bx,
      by,
      1.08,
      stretch,
      TableSpace.contactDepth(wood, space.bell),
    );
  if (model.state === "out" && model.warming > 0) tail = 0;
  if (wickCatch || jetCatch) {
    tail = 0;
    borrowing = null;
    listen()?.catchFlame(model.headAge !== 0);
    if (!alreadyLit && assisted) drawAway();
  }
}

function placeBox(g) {
  if (carton.naturalWidth) g.drawImage(carton, ...boxFrame);
}
function buildScene() {
  const d = budget.density(innerWidth, innerHeight, devicePixelRatio, 0),
    w = Math.ceil(innerWidth * d),
    h = Math.ceil(innerHeight * d);
  const ratio = table.naturalWidth
    ? Math.max(w / table.naturalWidth, h / table.naturalHeight)
    : 1;
  const tw = table.naturalWidth * ratio,
    th = table.naturalHeight * ratio;
  // Cache the light response at the source resolution where possible.
  const unit = Math.min(1.5, scale * d, (2048 / Math.max(w, h)) * scale * d);
  const W = Math.ceil((innerWidth / scale) * unit),
    H = Math.ceil((innerHeight / scale) * unit);
  lighting.lamps = new WeakMap();
  lighting.coarse = null;
  lighting.low = null;
  for (const r of matches.stack) {
    r.match = null;
    r.painted = false;
  }
  for (const g of [varnish, material, bg]) {
    const base = g === bg;
    g.canvas.width = base ? w : W;
    g.canvas.height = base ? h : H;
    const sx = g.canvas.width / w,
      sy = g.canvas.height / h;
    g.setTransform(sx, 0, 0, sy, 0, 0);
    rect(g, 0, 0, w, h, "#20150e");
    if (table.naturalWidth) {
      const area = [(w - tw) * 0.5, (h - th) * 0.52, tw, th];
      if (g === varnish) drawPlate(g, table, area, 280, 0, 145);
      if (base) drawPlate(g, table, area, 112);
      if (g === material) drawPlate(g, table, area, 189, 65);
    }
    if (base) {
      // Soft sky fill from the left. Leave the surface grain in the shadows.
      rect(g, 0, 0, w, h, "#0c101c43");
      const edge = g.createRadialGradient(
        w * 0.48,
        h * 0.47,
        0,
        w * 0.48,
        h * 0.47,
        Math.hypot(w, h) * 0.54,
      );
      edge.addColorStop(0, "#11090b00");
      edge.addColorStop(0.55, "#0c060c19");
      edge.addColorStop(1, "#030204ac");
      rect(g, 0, 0, w, h, edge);
      rect(
        g,
        0,
        0,
        w,
        h,
        ramp(g, 0, h, "#05040982", "#05040900", "#00000000", "#03010394"),
      );
    }
    g.transform(scale * d, 0, 0, scale * d, ox * d, oy * d);
    if (base) lighting.ground(g);
    if (g !== varnish) {
      lighting.reflectedBodies(g);
      lighting.atBases(g);
    }
    if (carton.naturalWidth) {
      drawPlate(
        g,
        carton,
        boxFrame,
        base ? 92 : g === varnish ? 0 : 81,
        base ? 90 : 100,
      );
    }
    placeCandle(g, base, g === varnish);
    placeBowl(g, base, g === varnish);
    if (g !== varnish) lighting.rimShade(g);
    if (base) lighting.daylight(g);
  }
  idleView = null;
}

const controlButtons = [lightButton, sound, document.querySelector("#reset")];
const repairNote = document.querySelector("#repair");
let controls = new ControlFire(
  document.querySelector("#controls"),
  controlButtons,
);
let controlEdge;
function resize() {
  budget.last = 0;
  scale = Math.min(innerWidth / 680, innerHeight / 730, 1.65);
  ox = innerWidth / 2 - 450 * scale;
  oy = innerHeight / 2 - 373 * scale;
  flow = new RoomAir(
    innerWidth / scale,
    innerHeight / scale,
    budget.efficient ? 30 : 9,
  );
  layoutCandle();
  layoutBowl();
  Object.assign(strikeButton.style, {
    left: ox + strip.left * scale + "px",
    top: oy + strip.top * scale + "px",
    width: (strip.right - strip.left) * scale + "px",
    height: (strip.bottom - strip.top) * scale + "px",
  });
  document
    .querySelector("header")
    .style.setProperty("--jet-x", ox + bowl.x * scale + "px");
  controlEdge = lightButton.getBoundingClientRect().bottom;
  controls.layout();
  const view = {
    left: -ox / scale,
    top: -oy / scale,
    right: (innerWidth - ox) / scale,
    bottom: (innerHeight - oy) / scale,
    scale,
    phone,
  };
  lighting = new Room(TableSpace.create(wick, bowl), view, phone ? 6 : 3);
  buildScene();
}

function initRoom() {
  // A GPU reset discards cached pixels and also resets the header's
  // device transform. Restorations can arrive in separate events.
  // Repaint from the live models, preserving the fires and ash fractures.
  let restoring = false;
  function restoreSurfaces() {
    if (restoring) return;
    restoring = true;
    requestAnimationFrame(() => {
      restoring = false;
      collar = turnedBrass();
      collar.addEventListener("contextrestored", restoreSurfaces);
      controls.layout();
      striker.scuffs.putImageData(striker.track, 0, 0);
      buildScene();
    });
  }
  for (const el of [
    canvas,
    bg.canvas,
    material.canvas,
    varnish.canvas,
    collar,
    controls.canvas,
  ])
    el.addEventListener("contextrestored", restoreSurfaces);
  // Build the lighting layers once all four surfaces are available.
  const plates = [brass, cup, table, carton];
  let remaining = plates.length;
  for (const plate of plates) {
    plate.onerror = showLoadError;
    plate.onload = () => {
      if (--remaining) return;
      resize();
      window.onresize = resize;
      window.removeEventListener("error", showLoadError, true);
      document.getElementById("startup").remove();
      if (phone || matchMedia("(pointer: coarse)").matches) openTable();
      last = performance.now();
      requestAnimationFrame(frame);
    };
  }
  brass.src = "assets/sunburst.webp";
  cup.src = "assets/tealight.webp";
  table.src = "assets/walnut.webp";
  carton.src = "assets/north-woods.webp";
}

function plumeLamp(X, Y, lx, ly, source) {
  const id = source === bowl ? 3 : source === candle ? 2 : 0;
  const height = id
    ? undefined
    : TableSpace.fuelHeight(source.nodes ?? lighting.match, source.front);
  return TableSpace.emitter(lighting.space, id, X, Y, lx, ly, height);
}
const woodLamps = [];
function illuminate(X, Y, lx, ly, spectrum, source, layer) {
  const lamp = plumeLamp(X, Y, lx, ly, source);
  // Overlapping pools of diffuse light can share coarser surface
  // samples. Keep the specular reflection and flame at full resolution.
  const grid = lighting.diffuse;
  const active = lighting.match;
  grid.match = source.nodes ?? lighting.match;
  const pass = grid.illuminate(lamp, spectrum, source);
  lighting.match = active;
  woodLamps.push({ lamp, spectrum });
  // Reflect the actual blurred flame field across z = 0. Use the same
  // visibility map as diffuse light so the glint cannot pierce a base.
  const { glint, sheen, mirror } = layer;
  const gx = X - glint.canvas.width / 2;
  const gy = 2 * lamp.y * TableSpace.sine - Y - 58;
  glint.globalCompositeOperation = "copy";
  glint.drawImage(
    varnish.canvas,
    -ox / scale - gx,
    -oy / scale - gy,
    innerWidth / scale,
    innerHeight / scale,
  );
  glint.globalCompositeOperation = "multiply";
  glint.drawImage(
    pass.mask.canvas,
    pass.x0 - gx,
    pass.y0 - gy,
    grid.cols * grid.step,
    grid.rows * grid.step,
  );
  // A rough clear coat spreads the reflection around a sharper core.
  // Both follow the plume's center of light, including wind and lean.
  sheen.clearRect(0, 0, sheen.canvas.width, sheen.canvas.height);
  sheen.save();
  sheen.translate(X - gx, 58);
  sheen.scale(
    CELL * (source === bowl ? 1.08 : 1),
    -CELL * 0.86 * (source === bowl ? torchStretch() : 1),
  );
  sheen.drawImage(mirror.canvas, -CX, -CY);
  sheen.restore();
  sheen.save();
  sheen.translate(lx - gx, 58 + (Y - ly) * 0.86);
  sheen.scale(1, 1.36);
  const spread = sheen.createRadialGradient(0, 0, 0, 0, 0, 92);
  spread.addColorStop(0, "#ffffff8c");
  spread.addColorStop(0.4, "#ffffff35");
  spread.addColorStop(1, "#fff0");
  oval(sheen, 0, 0, 92, 92, spread);
  sheen.restore();
  glint.globalCompositeOperation = "destination-in";
  glint.drawImage(sheen.canvas, 0, 0);
  c.save();
  c.globalCompositeOperation = "lighter";
  c.globalAlpha = spectrum.gloss;
  c.drawImage(glint.canvas, gx, gy);
  c.restore();
  return lamp;
}
let audio;
let enabled = true;
try {
  enabled = localStorage.getItem("fire.sound") !== "off";
} catch {}
let striker = new Striker();
let matchWood;
let room = new RoomSmoke();
let flow;
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

// The tiny flame lives in header coordinates. A passing finger bends
// its tip without waking the table solver or consuming its random draws.
const flicker = (() => {
  const mark = document.querySelector("#wordmark");
  const flame = mark.querySelector("#flame");
  const heart = mark.querySelector("#heart");
  const glow = mark.querySelector("#firelight");
  let gust = 0,
    lastFrame = 0,
    bounds,
    previous;
  window.addEventListener("resize", () => {
    bounds = null;
  });
  canvas.addEventListener("pointermove", (e) => {
    const start = previous;
    previous = { id: e.pointerId, x: e.clientX, time: e.timeStamp };
    if (
      reducedMotion.matches ||
      !start ||
      start.id !== e.pointerId ||
      e.timeStamp - start.time > 120 ||
      e.clientY > innerHeight * 0.05 + 100
    )
      return;
    bounds ??= mark.getBoundingClientRect();
    const distance = Math.hypot(
      e.clientX - bounds.x - (bounds.width * 43) / 110,
      e.clientY - bounds.y - bounds.height / 3,
    );
    gust = clamp(
      gust + 0.24 * (e.clientX - start.x) * clamp(1 - distance / 64),
      -10,
      10,
    );
  });
  let center = 43;
  function contact(X, Y, m) {
    if (
      X * scale + ox > innerWidth * 0.05 + 96 ||
      document.body.classList.contains("quiet")
    )
      return;
    bounds ??= mark.getBoundingClientRect();
    const dx = (bounds.left + (center * bounds.width) / 110 - ox) / scale - X;
    const dy = (bounds.top + (22 * bounds.height) / 60 - oy) / scale - Y;
    if (
      m.receivePoint(
        dx,
        dy,
        (0.068 * bounds.width) / scale,
        (0.21 * bounds.height) / scale,
      )
    ) {
      tail = 0;
      pickup = null;
      listen()?.catchFlame(m.headAge !== 0);
    }
    if (m.warming && m.state === "out") tail = 0;
  }
  function animate(now) {
    if (
      reducedMotion.matches ||
      now - lastFrame < 33 ||
      document.body.classList.contains("quiet")
    )
      return;
    gust *= Math.exp(-(now - lastFrame) / 180);
    lastFrame = now;
    const t = now / 1000;
    const sway = Math.sin(5.3 * t) + 0.53 * Math.sin(12.1 * t + 1.2);
    const flutter = Math.sin(14 * t + sway) + 0.46 * Math.sin(24.7 * t);
    const tip = 42 + 2.9 * sway + 1.6 * flutter + gust;
    const top = 5 + 2.1 * flutter + 0.45 * Math.abs(gust);
    const belly = 43 + 1.35 * Math.sin(5.3 * t + 1) + 0.33 * gust;
    center = belly;
    flame.setAttribute(
      "d",
      `M43 33 C30 30 ${belly - 1} 17 ${tip} ${top} C${belly + 6} 18 55 29 43 33`,
    );
    heart.setAttribute(
      "d",
      `M40 30 Q36 27 ${belly} ${14 + flutter} Q50 28 46 30 Q43 27 40 30`,
    );
    glow.setAttribute("opacity", 0.83 - 0.1 * flutter);
  }
  return { animate, contact };
})();
let hand,
  pin,
  keyboardTilt = false;
// Interior samples since the last simulation tick. A corner just
// before the head catches should leave a wake along both legs.
const approachPath = [];
let lift = false,
  placement,
  grip = null,
  pointerAngle = null,
  targetAngle = REST_ANGLE,
  model,
  x,
  y,
  px,
  py,
  drag,
  offsetX,
  offsetY,
  lastMove,
  tail = 0;
let matches = new MatchTable();
let fragments = new CharFragments();
let scars = new ScorchMap(TableSpace);

function supports(row) {
  const hot = fragments.hot.length ? fragments.hot : null;
  if (matches.stack.length === 1 && !hot) return lighting.space;
  const resting = [];
  for (const r of matches.stack) {
    if (r === row) break;
    if (!r.placement.height && r.nodes) resting.push(r.nodes);
  }
  return resting.length || hot
    ? { ...lighting.space, resting, hot }
    : lighting.space;
}

function impact(row) {
  const hit = row.placement.impact;
  if (!hit) return;
  listen()?.land(hit);
  const m = row.model;
  const space = supports(row);
  const nodes = TableSpace.splint(space, m, row.x, row.y, 0);
  const head = row.end.hit(m, row.matchWood.splits, hit);
  const flake = row.end.flake(m, hit);
  const snap = flake ?? head;
  if (!snap) return;
  if (head) fragments.scatter(row, head, nodes);
  if (flake) fragments.scatter(row, flake, nodes);
  row.painted = false;
  const p = m.fiber(snap.cut);
  const site = TableSpace.burnSite(nodes, row.x, row.y, m, {
    front: snap.cut,
    x: m.offsetX(p.u, p.lift),
    y: m.offsetY(p.u, p.lift),
  });
  listen()?.split(site, {
    size: Math.min(1, (snap.cut - snap.start) / 10),
    energy: clamp(snap.load * 0.7),
  });
}
function syncHeld() {
  const r = matches.current;
  if (r) Object.assign(r, { x, y, tail });
  return r;
}
function focusMatch(row) {
  stroke = null;
  keyboardTilt = false;
  matches.select(row);
  approachPath.length = 0;
  borrowing = null;
  pickup = null;
  hintUntil = 0;
  guiding = false;
  gesture = null;
  lift = false;
  grip = null;
  pointerAngle = null;
  targetAngle = REST_ANGLE;
  ({ model, placement, matchWood, hand, x, y, tail } = row);
  targetAngle = model.angle;
  pin = null;
  px = x;
  py = y;
  drag = null;
  idleView = null;
}
function newMatch() {
  if (matches.full || drag != null || gesture || stroke) return;
  syncHeld();
  const row = matches.add(new Match(striker.paper));
  row.placement = new TableSpace.Placement();
  row.end = new BrittleEnd();
  row.hand = new MatchHand();
  row.matchWood = new MatchWood();
  row.matchWood.prepare();
  focusMatch(row);
}
document.querySelector("#reset").onclick = () => {
  unlock();
  newMatch();
};
document.querySelector("#restart").onclick = () => {
  audio?.reset();
  if (!budget.efficient) budget = new FrameBudget(phone);
  if (drag != null && canvas.hasPointerCapture(drag))
    canvas.releasePointerCapture(drag);
  drag = null;
  gesture = null;
  stroke = null;
  matches = new MatchTable();
  fragments = new CharFragments();
  scars = new ScorchMap(TableSpace);
  striker = new Striker();
  candle = new Candle();
  candleSurface = makeCandleSurface();
  bowl = new FireBowl();
  dial = new TorchDial();
  room = new RoomSmoke();
  controls = new ControlFire(
    document.querySelector("#controls"),
    controlButtons,
  );
  showSound();
  repairNote.hidden = true;
  torchButton.setAttribute("aria-label", "Light small torch");
  lightButton.setAttribute("aria-pressed", "false");
  lightButton.title = "Dim room";
  dark = followSmoke = false;
  dim = settling = torchHintUntil = acc = 0;
  hover = null;
  wakeControls();
  newMatch();
  resize();
};
function showSound() {
  if (!window.AudioContext) {
    enabled = false;
    sound.disabled = true;
    sound.setAttribute("aria-label", "Sound unavailable in this browser");
  }
  sound.setAttribute("aria-pressed", String(enabled));
  sound.title = !window.AudioContext
    ? "Sound unavailable in this browser"
    : enabled
      ? "Mute sound"
      : "Enable sound";
}
// Use a native tap before the first long drag on touch screens. The
// header's living flame travels with its lettering into the scene.
function openTable() {
  const panel = document.getElementById("opening");
  if (!panel.showModal) return;
  const mark = document.getElementById("wordmark");
  const slot = mark.cloneNode(false);
  slot.removeAttribute("id");
  slot.classList.add("mark-space");
  mark.replaceWith(slot);
  const walnut = table.cloneNode();
  walnut.alt = "";
  panel.prepend(walnut, mark);
  const start = document.getElementById("begin");
  function finish() {
    slot.replaceWith(mark);
    panel.close();
    panel.remove();
    wakeControls();
  }
  panel.oncancel = (event) => {
    event.preventDefault();
    start.click();
  };
  start.onclick = () => {
    start.onclick = null;
    unlock();
    if (enabled && audio) {
      const until = performance.now() + 300;
      const kindle = () => {
        if (performance.now() >= until || !listen()) return;
        audio.match.place({ x: 444, y: 650, z: 0 });
        audio.catchFlame(false);
      };
      if (listen()) kindle();
      else audio.ctx.addEventListener("statechange", kindle, { once: true });
    }
    if (reducedMotion.matches || !panel.animate) return finish();
    const from = mark.getBoundingClientRect();
    const to = slot.getBoundingClientRect();
    const dx = to.left - from.left;
    const dy = to.top - from.top;
    mark.style.transformOrigin = "top left";
    const transform = `translate(${dx}px,${dy}px) scale(${to.width / from.width})`;
    mark.animate([{ transform: "none" }, { transform }], {
      duration: 560, easing: "cubic-bezier(.55,0,.16,1)", fill: "forwards",
    });
    start.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 150, fill: "forwards" });
    const fade = panel.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: 560, easing: "ease-in", fill: "forwards",
    });
    fade.onfinish = fade.oncancel = () => {
      for (const effect of mark.getAnimations()) effect.cancel();
      mark.style.transformOrigin = "";
      finish();
    };
  };
  panel.showModal();
}
function unlock() {
  if (!enabled || !window.AudioContext) return;
  try {
    const ctx = audio?.ctx ?? new AudioContext({ latencyHint: "interactive" });
    // Request playback inside the gesture before building the sound bank.
    if (ctx.state !== "running") ctx.resume().catch(() => {});
    if (!audio) audio = new MatchAudio(ctx);
  } catch {
    enabled = false;
    showSound();
  }
}
function listen() {
  // A suspended audio clock would queue an entire drag at the same time.
  return enabled && !document.hidden && audio?.ctx.state === "running"
    ? audio
    : null;
}
function soundPickup(point) {
  if (!audio || !enabled) return;
  const held = pin;
  const until = performance.now() + 140;
  // The audio clock can start a frame or two after the grab. Never
  // replay the lift on a later tap or after the wood has been released.
  function play() {
    if (pin !== held || !enabled || document.hidden || performance.now() > until)
      return;
    if (listen()) audio.pickUp(point);
    else requestAnimationFrame(play);
  }
  play();
}
showSound();
sound.onclick = () => {
  enabled = !enabled;
  if (enabled) {
    unlock();
  } else audio?.reset();
  showSound();
  try {
    localStorage.setItem("fire.sound", enabled ? "on" : "off");
  } catch {}
};
document.addEventListener("visibilitychange", () => {
  if (document.hidden) audio?.reset();
  else {
    last = performance.now();
    budget.last = acc = 0;
  }
});
function point(e) {
  return [(e.clientX - ox) / scale, (e.clientY - oy) / scale];
}
function alongMatch(a, b) {
  return ((a - x) * model.ux + (b - y) * model.uy) / SHAFT_SCALE ** 2;
}
let hover = null;
canvas.onpointerleave = () => {
  hover = null;
};
canvas.onpointerdown = (e) => {
  hover = null;
  let [a, b] = point(e);
  if (drag !== null || gesture || e.button !== 0) return;
  unlock();
  syncHeld();
  const picked = matches.pick(a, b);
  if (!picked) {
    if (overBowl(a, b)) {
      dial.held = true;
      canvas.setPointerCapture(e.pointerId);
      gesture = { id: e.pointerId, a, b, torch: true };
      return;
    }
    const strike = model.canStrike && model.touchingStrip(a, b);
    if (!strike && !movingAir() && !fragments.pieces.length && !overCup(a, b))
      return;
    canvas.setPointerCapture(e.pointerId);
    gesture = {
      id: e.pointerId,
      a,
      b,
      time: e.timeStamp,
      length: 0,
      cup: overCup(a, b),
      strike,
    };
    return;
  }
  if (picked !== matches.current) focusMatch(picked);
  stroke = null;
  guiding = false;
  hintUntil = 0;
  lift = false;
  canvas.setPointerCapture(e.pointerId);
  borrowing = null;
  pickup = donor() && model.receivingEnd >= 0 ? { a, b } : null;
  drag = e.pointerId;
  placement.pickUp(e.timeStamp);
  model.beginMotion();
  // Hold a material point, even if the wood has shortened or curled.
  // The far third also controls inclination. Its leverage is independent
  // of where the flame is burning or how many flames there are.
  const station = model.station(alongMatch(a, b));
  pin = { station, ...model.fiber(station) };
  if (!placement.height && !placement.fall)
    soundPickup(TableSpace.surfaceAt(lighting.space, a, b));
  hand = matches.current.hand = new MatchHand();
  hand.choose(model, pin.u >= 205 ? Math.round(station) : 34);
  grip =
    model.state === "lit" && pin.u >= 205
      ? { y: b, slope: Math.sin(model.angle), arm: 0.91 * pin.u * SHAFT_SCALE }
      : null;
  pointerAngle = null;
  targetAngle = model.angle;
  offsetX = x + model.offsetX(pin.u, pin.lift) - a;
  offsetY = y + model.offsetY(pin.u, pin.lift) - b;
  lastMove = e.timeStamp;
};
canvas.onpointermove = (e) => {
  let [a, b] = point(e);
  const picked = drag === null && matches.pick(a, b);
  canvas.style.cursor =
    drag !== null
      ? "grabbing"
      : picked
        ? picked === matches.current &&
          model.state === "lit" &&
          alongMatch(a, b) >= 205
          ? "ns-resize"
          : "grab"
        : (model.canStrike && model.touchingStrip(a, b)) ||
            overBowl(a, b) ||
            (overCup(a, b) &&
              (matches.stack.some((r) => r.model.state === "lit") ||
                candle.lit))
          ? "pointer"
          : "default";
  if (e.pointerId === drag) dragMatch(e);
  else if (e.pointerId === gesture?.id) {
    if (!gesture.torch) visitMotion(e, stirAir);
  } else if (
    drag === null &&
    !gesture &&
    !e.buttons &&
    e.pointerType !== "touch"
  )
    visitMotion(e, stirAir);
};

// A curved pass can arrive as a single event. Follow every timed sample
// and include the endpoint once, even when only the release reports it.
function visitMotion(event, visit) {
  const samples = event.getCoalescedEvents?.();
  if (samples?.length) {
    for (const sample of samples) visit(sample);
    const last = samples[samples.length - 1];
    if (last.clientX === event.clientX && last.clientY === event.clientY)
      return;
  }
  visit(event);
}

function stirAir(e) {
  const [a, b] = point(e);
  const origin = gesture || hover;
  if (!origin || origin.id !== e.pointerId) {
    hover = { a, b, time: e.timeStamp, id: e.pointerId };
    return;
  }
  const length = Math.hypot(a - origin.a, b - origin.b);
  if (!length) return;
  const dt = Math.max(1, e.timeStamp - origin.time);
  // Ignore hover jumps after leaving the canvas or returning to an idle tab.
  if (gesture || (movingAir() && (dt < 180 || length < 24)))
    flow.stir(origin.a, origin.b, a, b, dt, !!gesture);
  if (gesture) {
    fragments.sweep(origin.a, origin.b, a, b, dt);
    model.swipe(origin.a - px, origin.b - py, a - px, b - py, dt);
    for (const r of matches.stack)
      if (r !== matches.current && r.model.state === "lit")
        r.model.swipe(origin.a - r.x, origin.b - r.y, a - r.x, b - r.y, dt);
    const tx = tipX(),
      ty = tipY();
    candle.swipe(origin.a - tx, origin.b - ty, a - tx, b - ty, dt);
    gesture.length += length;
  }
  origin.a = a;
  origin.b = b;
  origin.time = e.timeStamp;
}
function dragMatch(e) {
  const passes = [];
  visitMotion(e, (sample) => moveMatch(sample, passes));
  playPasses(passes);
}
function playPasses(passes) {
  const sound = listen();
  if (!sound || !passes.length) return;
  const last = passes.at(-1);
  const point = TableSpace.surfaceAt(lighting.space, last.to.x, last.to.y);
  sound.paper.place(point);
  const span = sound.scrape(passes);
  if (last.catch) {
    sound.match.place(point);
    sound.ignite(model.force, span);
  }
}
function moveMatch(e, passes) {
  const [a, b] = point(e);
  if (pickup && Math.hypot(a - pickup.a, b - pickup.b) > 7) pickup = null;
  const previous = targetAngle;
  if (grip) {
    const slope = grip.slope + (b - grip.y) / grip.arm;
    pointerAngle = targetAngle = Math.asin(
      clamp(slope, -Math.sin(MAX_TILT), Math.sin(MAX_TILT)),
    );
  }
  const ux = SHAFT_SCALE * Math.cos(targetAngle),
    uy = SHAFT_SCALE * Math.sin(targetAngle);
  const X = clamp(
    a + offsetX - pin.u * ux - pin.lift * uy,
    // Allow the head past the left edge so the tail can reach the
    // candle on narrow screens. Keep a grabbable length in view.
    55 - ox / scale - 325 * SHAFT_SCALE * Math.cos(targetAngle),
    (innerWidth - ox) / scale - 20,
  );
  const Y = clamp(
    b + offsetY - pin.u * uy + pin.lift * ux,
    (16 - oy) / scale,
    (innerHeight - oy) / scale - 20,
  );
  if (Math.hypot(X - x, Y - y) < 1e-7 && previous === targetAngle) return;
  if (model.state === "lit") {
    model.sampleMotion(
      X - x,
      Y - y,
      SHAFT_SCALE * (Math.cos(targetAngle) - Math.cos(previous)),
      SHAFT_SCALE * (Math.sin(targetAngle) - Math.sin(previous)),
      e.timeStamp - lastMove,
    );
  }
  const pressure =
    e.pointerType === "pen" && e.pressure > 0 ? 0.65 + 0.7 * e.pressure : 1;
  slideHead(X, Y, e.timeStamp, e.timeStamp - lastMove, pressure, passes);
  lastMove = e.timeStamp;
}
function slideHead(X, Y, time, elapsed, pressure, passes) {
  const pass = model.slide(x, y, X, Y, elapsed, time, pressure);
  if (model.canStrike || pass?.catch) {
    // The gas grid starts at the catch. The surrounding room also
    // keeps the momentum of the unlit part of the stroke.
    const after = pass?.follow;
    approachPath.push({
      x: X - (after?.dx ?? 0),
      y: Y - (after?.dy ?? 0),
      ms: Math.max(0, elapsed - (after?.ms ?? 0)),
    });
  }
  if (pass?.grip > 0) {
    striker.contact(pass);
    passes.push(pass);
    if (pass.catch) {
      tail = 0;
      ({ x: px, y: py } = flow.approach(model, px, py, approachPath));
    }
  }
  placement.carry(Math.hypot(X - x, Y - y), time);
  x = X;
  y = Y;
}
// A tap on the paper or keyboard activation guides the hand. The same
// friction, wear, airflow and ignition tests run as for a manual stroke.
let stroke = null;
function strikeMatch() {
  if (!model.canStrike || drag !== null || stroke || borrowing || guiding)
    return;
  unlock();
  lift = false;
  model.beginMotion();
  const start = performance.now();
  placement.pickUp(start);
  stroke = { x, y, start, tick: 0 };
}
strikeButton.onclick = strikeMatch;
function guideStrike() {
  if (model.canStrike) {
    const tick = ++stroke.tick;
    const line = (strip.top + strip.bottom) / 2;
    if (tick <= 30) {
      const t = tick / 30;
      const ease = t * t * (3 - 2 * t);
      x = stroke.x + (275 - stroke.x) * ease;
      y = stroke.y + (line - stroke.y) * ease;
      return;
    }
    const passes = [];
    const dt = 1000 / 60;
    slideHead(x + 32, line, stroke.start + tick * dt, dt, 1, passes);
    playPasses(passes);
    if (model.canStrike && tick < 38) return;
  }
  stroke = null;
  drawAway();
}
// A drag may produce no click. Give the first strike a chance to start
// audio on the native touch events as well as the pointer events.
function resumeTouchAudio(event) {
  if (!enabled || audio?.ctx.state === "running") return;
  unlock();
  const ctx = audio?.ctx;
  if (!ctx || ctx.state === "running" || event.type === "click") return;
  // WebKit also checks for activation when a source starts. Prime the
  // output on the native gesture without queuing an audible effect.
  const source = ctx.createBufferSource();
  source.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
  source.connect(ctx.destination);
  source.start();
}
canvas.addEventListener("touchstart", resumeTouchAudio, { passive: true });
canvas.addEventListener("touchend", resumeTouchAudio, { passive: true });
canvas.addEventListener("click", resumeTouchAudio);
canvas.onpointerup = (e) => {
  if (e.pointerId === drag) {
    dragMatch(e);
    if (pickup) pickup.released = true;
  }
  if (gesture?.id === e.pointerId) {
    if (gesture.torch) {
      dial.held = false;
      const [a, b] = point(e);
      if (Math.abs(b - gesture.b) > 34)
        changeTorch(bowl.level + Math.sign(gesture.b - b));
      else if (overBowl(a, b)) changeTorch();
    } else {
      visitMotion(e, stirAir);
      if (
        gesture.strike &&
        gesture.length < 7 &&
        model.touchingStrip(...point(e))
      )
        strikeMatch();
      if (gesture.cup && gesture.length < 7 && overCup(...point(e)))
        candleAction();
    }
    gesture = null;
  }
  if (audio && audio.ctx.state !== "running") unlock();
};
canvas.onlostpointercapture = (e) => {
  if (gesture?.torch && gesture.id === e.pointerId) dial.held = false;
  if (gesture?.id === e.pointerId) gesture = null;
  if (e.pointerId === drag) {
    drag = null;
    pin = null;
    grip = null;
    const tap = pickup?.released;
    pickup = null;
    if (tap && model.state !== "lit") {
      borrow();
      return;
    }
    placement.release(e.timeStamp);
    lift = false;
  }
};
function glow(x, y, r, color) {
  let g = c.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, color);
  g.addColorStop(0.28, color.slice(0, 7) + "21");
  g.addColorStop(1, color.slice(0, 7) + "00");
  rect(c, x - r, y - r, 2 * r, 2 * r, g);
}
const mist = surface(1, 1);
let smokeLayer, mistPixels;
const smokeLamps = [];
function renderSmoke(flameX, flameY) {
  if (!room.puffs.length && !candle.smoke.puffs.length) return;
  const pitch = Math.max(
    budget.efficient ? 5 : budget.level === 3 ? 3 : 2,
    innerWidth / (scale * 2048),
    innerHeight / (scale * 2048),
  );
  const w = Math.ceil(innerWidth / scale / pitch),
    h = Math.ceil(innerHeight / scale / pitch);
  if (
    smokeLayer?.pitch !== pitch ||
    mist.canvas.width !== w ||
    mist.canvas.height !== h
  ) {
    mist.canvas.width = w;
    mist.canvas.height = h;
    smokeLayer = new SmokeLayer(w, h, pitch);
    mistPixels = mist.createImageData(w, h);
  } else smokeLayer.clear();
  const left = ox / scale,
    top = oy / scale;
  smokeLayer.deposit(room.puffs, left, top);
  smokeLayer.deposit(candle.smoke.puffs, flameX + left, flameY + top);
  const bounds = smokeLayer.bounds;
  if (!bounds) return;
  const x = bounds.left,
    y = bounds.top;
  const width = bounds.right - x,
    height = bounds.bottom - y;
  smokeLayer.shade(mistPixels.data, dim, smokeLamps, bounds);
  mist.putImageData(mistPixels, 0, 0, x, y, width, height);
  c.drawImage(
    mist.canvas,
    x,
    y,
    width,
    height,
    x * pitch - left,
    y * pitch - top,
    width * pitch,
    height * pitch,
  );
}
// Canvas uploads and draws can be deferred. Keep both the uploaded bytes
// and the surfaces being sampled independent until the frame is complete.
// Key by burn zone, since even one stick can have multiple flames.
const flameLayers = new WeakMap();
function flameLayer(source) {
  let layer = flameLayers.get(source);
  if (!layer) {
    const gas = surface(W, H);
    const mirror = surface(W, H);
    const glint = surface(240, 374);
    layer = {
      gas,
      pixels: gas.createImageData(W, H),
      mirror,
      reflectionPixels: mirror.createImageData(W, H),
      glint,
      sheen: surface(glint.canvas.width, glint.canvas.height),
    };
    flameLayers.set(source, layer);
  }
  return layer;
}
// Opaque black adds no light in screen blending mode.
const unlit = new Uint8ClampedArray(4 * N);
for (let k = 3; k < unlit.length; k += 4) unlit[k] = 255;
const light = field(),
  scratch = field(),
  halo = field(),
  columnSums = new Float64Array(W);

// Two separable passes keep the halo attached to a bending flame.
function blurLight(input, output, radius, left, right) {
  const norm = 1 / (2 * radius + 1);
  for (let y = 0; y < H; y++) {
    const start = y * W;
    let sum = 0;
    for (let x = left - radius; x < right; x++) {
      if (x + radius < right) sum += input[start + x + radius];
      if (x > left + radius) sum -= input[start + x - radius - 1];
      if (x >= left) scratch[start + x] = sum * norm;
    }
  }
  // Traverse contiguous rows for the vertical pass too. Each column
  // retains the original order of operations and double precision.
  columnSums.fill(0, left, right);
  for (let y = -radius; y < H; y++) {
    const add = (y + radius) * W;
    const remove = (y - radius - 1) * W;
    if (add < N)
      for (let x = left; x < right; x++) columnSums[x] += scratch[add + x];
    if (remove >= 0)
      for (let x = left; x < right; x++) columnSums[x] -= scratch[remove + x];
    if (y >= 0)
      for (let x = left; x < right; x++)
        output[y * W + x] = columnSums[x] * norm;
  }
}
// Sample the scene before drawing the bright gas and foreground wood.
// The four copies share one mask upload. Work only inside the hot region
// and keep the background on the canvas without CPU pixel readback.
const haze = surface(W * CELL, 4 * H * CELL),
  densityMask = surface(W, 5 * H);
const optical = densityMask.createImageData(W, 5 * H);
const optics = new HeatOptics(W, H),
  reach = new Float32Array(H);
const offsets = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
];
function throughPlume(X, Y, source, lamp) {
  if (budget.level >= 2) return;
  const sx = source === bowl ? 1.08 : 1,
    sy = source === bowl ? torchStretch() : 1;
  const top = Y - (CY + 0.5) * CELL * sy,
    left = X - (CX + 0.5) * CELL * sx;
  // A surface very close to the gas has little apparent displacement.
  // Higher up, the same bend can move distant grain appreciably.
  const ground = lamp.y * TableSpace.sine;
  for (let row = 0; row < H; row++) {
    const screenY = Y + (row - CY) * CELL * sy;
    const background = TableSpace.surfaceAt(lighting.space, X, screenY);
    const gap = (ground - screenY) / TableSpace.cosine - background.z;
    reach[row] = 1.85 * clamp(gap / 230);
  }
  const a = optics.trace(source.air.a[2], source.air.a[6], reach, optical.data);
  if (!a) return;
  densityMask.putImageData(optical, 0, 0, a.x, a.y, a.w, 4 * H + a.h);
  const view = c.getTransform(),
    width = W * CELL,
    height = H * CELL;
  const x = a.x * CELL,
    y = a.y * CELL,
    w = a.w * CELL,
    h = a.h * CELL;
  const dstX = left + x * sx,
    dstY = top + y * sy;
  haze.save();
  haze.beginPath();
  haze.rect(x, y, w, 3 * height + h);
  haze.clip();
  haze.clearRect(x, y, w, 3 * height + h);
  for (let k = 0; k < 4; k++) {
    const [u, v] = offsets[k];
    haze.drawImage(
      canvas,
      view.e + view.a * (dstX + u * 1.35),
      view.f + view.d * (dstY + v * 1.35),
      view.a * w * sx,
      view.d * h * sy,
      x,
      y + k * height,
      w,
      h,
    );
  }
  haze.globalCompositeOperation = "destination-in";
  haze.drawImage(densityMask.canvas, 0, 0, width, 5 * height);
  haze.restore();
  for (let k = 0; k < 4; k++)
    c.drawImage(
      haze.canvas,
      x,
      y + k * height,
      w,
      h,
      dstX,
      dstY,
      w * sx,
      h * sy,
    );
  c.drawImage(
    densityMask.canvas,
    a.x,
    a.y + 4 * H,
    a.w,
    a.h,
    dstX,
    dstY,
    w * sx,
    h * sy,
  );
}

const emission = new FlameEmission();
const overlaps = [],
  depthMaps = [];
const radiant = [field(), field(), field()];
const columnHeat = new Float32Array(W);
const jetHalo = field();
// A fast jet moves several cells in the exposure interval. Integrate
// the passing reaction sheet, keeping the stationary rim sharply in focus.
function jetLight(i, height, fuel, products, heat) {
  const pilot =
    height < 10 && height >= 0
      ? (1 - height / 10) * fuel[i] * clamp((heat[i] - 0.12) * 5) * 0.33
      : 0;
  return emission.jet(
    products[i] * clamp(height / 12) + pilot,
    fuel[i],
    heat[i],
  );
}
function flameDepth(X, Y, source, left, right) {
  const burner = source === bowl;
  const body = burner ? lighting.space.bell : lighting.space.cup;
  const dx = CELL * (burner ? 1.08 : 1),
    dy = CELL * (burner ? torchStretch() : 1);
  const map = (depthMaps[overlaps.length] ??= new FlameOcclusion(W, H));
  if (
    map.trace(
      lighting.match,
      body.y,
      TableSpace.sine,
      X - CX * dx,
      Y - CY * dy,
      dx,
      dy,
      left,
      right,
    )
  ) {
    overlaps.push(map);
    return map;
  }
  return null;
}
// Cross-section of the advected column. Tabulate the camera response
// once, including the cool foot and the much bluer premixed jet.
const palettes = [];
function flamePalette(band) {
  if (palettes[band]) return palettes[band];
  const colors = new Float32Array(256 * 6);
  for (let i = 0; i < 256; i++) {
    const t = i / 230, q = t * t;
    const blue = band / 8;
    const r = q * (3.8 * (1 - blue) + 0.79 * blue * q);
    const g = q * (1.65 * t * (1 - blue) + 1.85 * blue * t);
    const b = q * (0.36 * q * q * (1 - blue) + 4.9 * blue);
    colors.set([r, g, b, emission.expose(r), emission.expose(g), emission.expose(b)], i * 6);
  }
  return palettes[band] = colors;
}
function shadeColumn(X, Y, source, layer) {
  const air = source.air, { radius, offset } = air.column;
  if (air.peakHeat < 0.05) return 0;
  const onMatch = source instanceof BurnZone;
  const front = onMatch ? null : flameDepth(X, Y, source, air.column.left, air.column.right);
  const p = layer.pixels.data, reflection = layer.reflectionPixels.data;
  p.set(unlit);
  reflection.fill(0);
  for (const channel of radiant) channel.fill(0);
  let energy = 0, mx = 0, my = 0, red = 0, green = 0, blue = 0;
  for (let y = 1; y <= CY + 2; y++) {
    const r = radius[y];
    if (r < 0.1) continue;
    const mid = CX + offset[y], h = CY - y;
    const band = air.jet ? 8 : Math.round(7 * clamp(1 - h / (onMatch ? 6 : 9)));
    const color = flamePalette(band);
    // In a premixed stream the fast inner cone remains luminous well
    // beyond the nozzle. The outer shear layer rolls up independently.
    const core = 2 + 2.4 * clamp(h / 30) + Math.sin(h * 0.085 - air.column.phase * 0.47);
    const corePower = clamp(1.1 - h / 97);
    const edge = 0.68 + 0.09 * Math.sin(h * 0.21 - air.column.phase);
    const mantle = clamp(h / 13) * clamp(1.65 - h / 29);
    const left = Math.max(0, Math.floor(mid - r)), right = Math.min(W - 1, mid + r);
    let row = 0;
    for (let x = left, i = y * W + x; x <= right; x++, i++) {
      const t = air.a[2][i];
      if (!t) continue;
      let brightness = t;
      if (air.jet) {
        const dx = Math.abs(x - mid);
        const cone = clamp(1 - Math.abs(dx - core) / 2.4);
        const rim = clamp(1 - Math.abs(dx / r - edge) * 3.8);
        brightness *= 0.48 + corePower * (0.22 + 0.62 * cone) + mantle * (0.39 + 1.24 * rim);
      }
      const idx = 6 * Math.min(255, Math.round(230 * brightness));
      red += radiant[0][i] = color[idx];
      green += radiant[1][i] = color[idx + 1];
      blue += radiant[2][i] = color[idx + 2];
      p[4 * i] = color[idx + 3];
      p[4 * i + 1] = color[idx + 4];
      p[4 * i + 2] = color[idx + 5];
      reflection[4 * i + 3] = 275 * t;
      if (front && front.depth[i] !== Infinity) {
        front.layer(i, 0, 2 * r, color[idx], color[idx + 1], color[idx + 2]);
        front.expose(emission, i, 0, 0, 0);
      }
      row += t * t;
    }
    energy += row;
    mx += row * mid;
    my += row * y;
  }
  if (energy < 0.1) return 0;
  return finishGas(X, Y, source, layer, onMatch, energy, mx, my, Number(air.jet), red, green, blue);
}


function shadeGas(X, Y, source, owner = model) {
  const layer = flameLayer(source);
  if (source.air.column) return shadeColumn(X, Y, source, layer);
  const { pixels, reflectionPixels } = layer;
  const [, , heat, fuel, deficit, , soot, reaction, tagged, products] =
      source.air.a,
    p = pixels.data;
  const clean = source.air.jet ? products : null;
  let blueEnergy = 0,
    left = W,
    right = 0;
  const onMatch = source instanceof BurnZone;
  const coating = onMatch && tagged;
  // A newly ignited plume has a thin advancing edge. Approximate its
  // optical depth with the hot column above, tapering into the steady burn.
  const growing =
    onMatch && source.first === 0 && !owner.relit
      ? clamp((64 - owner.headAge) / 23)
      : 0;
  if (growing) columnHeat.fill(0);
  if (clean) jetHalo.fill(0);
  for (const channel of radiant) channel.fill(0);
  light.fill(0);
  let energy = 0,
    mx = 0,
    my = 0;
  for (let y = 1; y < H - 1; y++)
    for (let x = 1, i = y * W + 1; x < W - 1; x++, i++) {
      const t = heat[i];
      if (t < 0.12 && reaction[i] < 0.001 && !(clean?.[i] > 0.001)) continue;
      left = Math.min(left, x);
      right = Math.max(right, x + 1);
      let edge = clamp(Math.min(x, W - 1 - x, H - 1 - y, y * 0.65) / 16);
      if (growing) {
        columnHeat[x] = 0.94 * columnHeat[x] + Math.max(0, t - 0.31);
        edge *=
          1 -
          (growing * clamp((CY - y - 8) / 22)) /
            (1 + columnHeat[x] ** 2 * 0.19);
      }
      // Estimate emitted light in linear space. Keep the blue reaction
      // sheet separate from the incandescent soot and head flash.
      emission.thermal(i, W, heat, soot, fuel, deficit, budget.level);
      const height = CY - y;
      const wick = source === candle ? clamp((height + 1.5) / 7) : 1;
      const column = edge * wick;
      const red = emission.cellRed * column;
      const glow = red / (1 + red);
      const fleck = coating
        ? edge * emission.coating(tagged[i], products[i], t)
        : 0;
      const blue =
        edge *
        emission.sheath(reaction[i], fuel[i], deficit[i]) *
        (1 - glow) *
        (0.23 + 0.77 * wick);
      let jet = 0;
      if (clean && height >= 0) {
        const wide = clamp(source.column - 1);
        const mask = clamp(
          (7 + 6 * wide + height * 0.59 - Math.abs(x - CX)) / 3,
        );
        let radiance = jetLight(i, height, tagged, clean, heat);
        if (height >= 2 && y >= 2) {
          const moving = clamp(-source.air.a[1][i] / 5);
          const adjacent =
            jetLight(i - W, height + 1, tagged, clean, heat) +
            jetLight(i + W, height - 1, tagged, clean, heat);
          const outer =
            jetLight(i - 2 * W, height + 2, tagged, clean, heat) +
            jetLight(i + 2 * W, height - 2, tagged, clean, heat);
          radiance +=
            moving * (0.23 * adjacent + 0.13 * outer - 0.72 * radiance);
        }
        // In the turbulent outer stream many folds of the thin reaction
        // sheet contribute to each line of sight, even at low density.
        const fringe =
          wide * clamp((Math.abs(x - CX) - 6) / 8) * clamp(height / 16);
        jet =
          mask *
          edge *
          (radiance +
            fringe * 2.45 * Math.sqrt(clean[i]) * clamp((t - 0.22) * 3));
      }
      // Concentrate the bright cyan light in the reacting sheet. The
      // dilute products downstream leave a deeper blue outer envelope.
      const core = jet ? jet * jet * clamp(tagged[i] * 17) : 0;
      radiant[0][i] =
        red + 0.021 * blue + 4.2 * fleck + jet * 0.1 + core * 0.84;
      radiant[1][i] =
        emission.cellGreen * column +
        0.22 * blue +
        1.1 * fleck +
        jet * 0.3 +
        core * 4.9;
      radiant[2][i] =
        emission.cellBlue * column +
        0.79 * blue +
        0.065 * fleck +
        jet * 7.2 +
        core * 3.7;
      const jetPower = jet * 0.52 + core * 0.45;
      const power = (light[i] = glow + blue * 0.13 + fleck * 0.72 + jetPower);
      if (clean) {
        jetHalo[i] = jetPower;
        blueEnergy += jetPower;
      }
      energy += power;
      mx += power * x;
      my += power * y;
    }
  // Residual hot gas still refracts the view after the light is gone.
  if (energy < 0.1) {
    throughPlume(X, Y, source, plumeLamp(X, Y, X, Y, source));
    return 0;
  }
  const cool = blueEnergy / energy;
  // Map depth in screen units back to the vertical grid. The
  // torch's visible height depends on the available screen space.
  const elevation =
    TableSpace.sine * (source === bowl ? 1.08 / torchStretch() : 1);
  const front = onMatch ? null : flameDepth(X, Y, source, left, right);
  emission.project(
    radiant,
    heat,
    fuel,
    W,
    elevation,
    left,
    right,
    clean ? tagged : null,
    front,
    budget.level > 0,
  );
  // Depth can send light into any row but not into a different column.
  // Leave room for both halo radii and clear the previous plume.
  left = Math.max(0, left - 9);
  right = Math.min(W, right + 9);
  p.set(unlit);
  reflectionPixels.data.fill(0);
  blurLight(light, halo, 4, left, right);
  blurLight(halo, halo, 5, left, right);
  // During a transition the cooler-colored halo rises with the old
  // reaction sheet, even as new yellow light appears below it.
  const mixed = cool > 0.002 && cool < 0.998;
  if (mixed) {
    blurLight(jetHalo, jetHalo, 4, left, right);
    blurLight(jetHalo, jetHalo, 5, left, right);
  }
  let red = 0,
    green = 0,
    blue = 0;
  for (let row = 0; row < N; row += W)
    for (let i = row + left; i < row + right; i++) {
      // The cleared pixel already represents zero radiance. Preserve
      // the depth pass even for dark cells behind foreground wood.
      if (
        !front &&
        !halo[i] &&
        !radiant[0][i] &&
        !radiant[1][i] &&
        !radiant[2][i]
      )
        continue;
      red += radiant[0][i];
      green += radiant[1][i];
      blue += radiant[2][i];
      const tint =
        mixed && halo[i] > 0.0001 ? clamp(jetHalo[i] / halo[i]) : cool;
      const h = halo[i] / (1 + 27 * fuel[i] * fuel[i]);
      reflectionPixels.data[4 * i + 3] = h * 390;
      const hr = h * (0.136 - 0.114 * tint),
        hg = h * (0.044 + 0.078 * tint),
        hb = h * (0.009 + 0.285 * tint);
      if (front && front.depth[i] !== Infinity)
        front.expose(emission, i, hr, hg, hb);
      // Bloom and direct light share a smooth highlight shoulder.
      p[4 * i] = emission.expose(radiant[0][i] + hr);
      p[4 * i + 1] = emission.expose(radiant[1][i] + hg);
      p[4 * i + 2] = emission.expose(radiant[2][i] + hb);
    }
  return finishGas(X, Y, source, layer, onMatch, energy, mx, my, cool, red, green, blue);
}
function finishGas(X, Y, source, layer, onMatch, energy, mx, my, cool, red, green, blue) {
  const { gas, pixels, mirror, reflectionPixels } = layer;
  gas.putImageData(pixels, 0, 0);
  mirror.putImageData(reflectionPixels, 0, 0);
  const intensity = energy / (energy + (source === candle ? 175 : 245));
  // Soft spill is weighted by the center of emitted light, not the pointer.
  c.save();
  c.globalCompositeOperation = "lighter";
  c.globalAlpha = intensity;
  const lx = X + (mx / energy - CX) * CELL * (source === bowl ? 1.08 : 1),
    ly = Y + (my / energy - CY) * CELL * (source === bowl ? torchStretch() : 1);
  if (room.puffs.length || candle.smoke.puffs.length)
    smokeLamps.push({
      x: lx + ox / scale,
      y: ly + oy / scale,
      power: intensity,
      blue: cool,
    });
  const lamp = illuminate(
    X,
    Y,
    lx,
    ly,
    emission.lamp(red, green, blue, dim),
    source,
    layer,
  );
  c.globalAlpha = intensity * (1 - cool);
  glow(lx, ly, 225, "#ff842b28");
  glow((X + lx) / 2, (Y + ly) / 2, 115, "#ff7a1942");
  if (cool) {
    c.globalAlpha = intensity * cool;
    glow(lx, ly, 162, "#1455e98a");
    glow(X, Y, 108, "#167dfda2");
    c.translate(X, Y + 36);
    c.scale(1, 0.61);
    glow(0, 0, 178, "#2660ff29");
  }
  c.restore();
  if (onMatch && cup.naturalWidth && candleSurface.wetSamples.length) {
    const cupBody = lighting.space.cup;
    candleSurface.reflectMatch(
      c,
      cupBody,
      matchPlane(cupBody, TableSpace, candle.wax.recession, X, Y, lamp.y),
      radiant,
      emission,
    );
  }
  throughPlume(X, Y, source, lamp);
  return intensity;
}
function renderGas(X, Y, source) {
  c.save();
  // Reserve headroom where luminous columns overlap in the 8-bit canvas.
  c.globalCompositeOperation = "screen";
  c.drawImage(
    flameLayers.get(source).gas.canvas,
    X - (CX + 0.5) * CELL,
    Y - (CY + 0.5) * CELL,
    W * CELL,
    H * CELL,
  );
  c.restore();
}
let last = performance.now(),
  acc = 0;
let idleView;
function guideMessage(hint) {
  if (stroke) return "Striking the match…";
  if (model.canStrike && document.activeElement === strikeButton)
    return "Press Enter or Space to strike the match";
  const canAdd = controls.faces[2].crust.pressable;
  const restore = "Use Reset all to start again with a fresh match";
  if (matches.full && drag === null)
    return canAdd
      ? "Four matches are burning. Put one out to make room."
      : "Flick a match to put it out";
  if (model.state === "lit" && model.fires.length > 1 && drag === null)
    return "Swipe quickly just above one flame to put it out";
  if (grip && model.state === "lit")
    return "Raise the handle to heat the wood ahead of the flame";
  if (candle.wax.supply.spent) return "Tap the empty cup for a fresh candle";
  if (hint) {
    if (model.state === "out" && !canAdd) return restore;
    return model.state === "out"
      ? "Choose New match to light the candle"
      : "Strike the match on the strip first";
  }
  if (drag !== null && model.canStrike && model.touchingStrip(x, y))
    return "Swipe left or right along the strip to strike";
  if (
    drag !== null &&
    !grip &&
    !borrowing &&
    model.state !== "fresh" &&
    !donor()
  )
    return "Pause to set it down gently, or let go while moving to drop it";
  if (borrowing)
    return model.state === "fresh"
      ? "Warming the match head…"
      : "Warming the wood beside the char…";
  if (
    donor() &&
    model.receivingEnd >= 0 &&
    (!bowl.level || drag !== null || performance.now() > torchHintUntil)
  ) {
    if (drag !== null) return "Hold the tip or any unburned wood in the flame";
    if (model.canStrike && model.state === "out")
      return "Strike the red tip or warm the remaining wood";
    if (model.state === "out")
      return "Tap the match to rekindle the remaining wood";
    return candle.lit
      ? "Tap to light the tip or draw the wood through the flame"
      : "Tap the match to light it from the torch";
  }
  if (bowl.level === 3)
    return "Tap the torch to shut it off or swipe down to lower it";
  if (bowl.level === 2)
    return "Tap the torch for full flame or swipe down for a smaller jet";
  if (bowl.level === 1)
    return "Tap the torch for a larger jet or swipe down to shut it off";
  if (
    model.state === "lit" &&
    model.age > 140 &&
    model.age < 490 &&
    !guiding &&
    drag === null
  )
    return "Drag the far end up or down to tilt the match";
  if (candle.lit)
    return candle.age < 315
      ? "Move gently above the wick to stir the flame"
      : "Tap the brass torch or tap the candle to snuff it";
  if (model.state === "fresh")
    return "Drag the red tip across the dark strip, or tap the strip";
  if (model.state === "out")
    return tail < 200 && room.puffs.length
      ? "Sweep through the smoke to stir it"
      : canAdd
        ? "Try another with New match"
        : restore;
  if (guiding) {
    return followSmoke && candle.cool < 135
      ? "Following the wisp…"
      : "Warming the wick…";
  }
  return candle.cool < 116
    ? "Touch the flame to the smoke or tap the wisp"
    : "Bring the flame to the wick or tap the candle";
}

// Keep either the supporting edge or the picked-up fiber fixed
// while changing the screen projection of the settled shaft.
function pivotMatch({ u, lift }, angle) {
  const X = model.offsetX(u, lift),
    Y = model.offsetY(u, lift);
  model.setAngle(angle);
  targetAngle = model.angle;
  const dx = X - model.offsetX(u, lift),
    dy = Y - model.offsetY(u, lift);
  x += dx;
  px += dx;
  y += dy;
  py += dy;
}

function rotateMatch(n) {
  if (drag === null && !guiding && !borrowing && !lift && !keyboardTilt) return;
  if (placement.tilted) {
    if (model.state === "lit" || guiding || borrowing || lift) {
      placement.tilted = false;
      targetAngle = REST_ANGLE;
    } else if (drag !== null) {
      const change = clamp(REST_ANGLE - model.angle, -0.024, 0.024);
      pivotMatch(pin, model.angle + change);
      if (Math.abs(REST_ANGLE - model.angle) < 1e-6) placement.tilted = false;
      return;
    } else return;
  }
  if (pointerAngle !== null) {
    model.setAngle(model.angle + (pointerAngle - model.angle) / n);
    if (n === 1) pointerAngle = null;
    return;
  }
  if (drag !== null) return;
  if (guiding || borrowing || model.state === "out") targetAngle = REST_ANGLE;
  if (
    model.state !== "lit" &&
    model.angle === targetAngle &&
    !hand.x &&
    !hand.y &&
    !hand.twist
  )
    return;
  const free =
    !reducedMotion.matches &&
    model.state === "lit" &&
    !guiding &&
    !borrowing &&
    !lift;
  if (model.state === "lit" && model.wood[hand.index].heat > 0.32)
    hand.choose(model);
  const [tx, ty] = hand.step(model, targetAngle, free);
  x += tx;
  y += ty;
  px += tx;
  py += ty;
}

function movingAir() {
  return (
    model.state === "lit" ||
    room.puffs.length ||
    matches.stack.some((r) => r.model.state === "lit") ||
    candle.lit ||
    candle.pool ||
    candle.smoke.puffs.length ||
    bowl.active
  );
}

let settling = 0;
// All the sticks share one room clock. Read the previous gas fields
// before advancing any of the burning fronts.
function stepAir(dx, dy, du, dv, traced) {
  const moving = traced || dx || dy || du || dv;
  if (!traced && moving) flow.moveMatch(model, px, py, dx, dy, du, dv);
  const wickHot = candle.lit || candle.cool < 180;
  const jet = bowl.active;
  const hot = matches.stack.filter(
    (r) => r.model.state === "lit" || (r.model.state === "out" && r.tail < 90),
  );
  if (
    !moving &&
    !hot.length &&
    !wickHot &&
    !candle.pool &&
    !jet &&
    !room.puffs.length &&
    !candle.smoke.puffs.length
  ) {
    if (settling > 0) {
      flow.step();
      settling--;
    }
    return;
  }
  settling = 180;
  const tx = tipX(),
    ty = tipY(),
    stretch = jet ? torchStretch() : 1;
  if (wickHot) {
    if (phone) candle.air.focus(true);
    candle.air.warmRoom(flow, tx, ty);
  }
  if (jet) {
    if (phone) bowl.air.focus(true);
    bowl.air.warmRoom(flow, bowl.x, bowl.y, 1.08, stretch);
  }
  const prior = [];
  for (const r of hot) {
    const held = r === matches.current;
    for (const f of r.model.plumes) {
      const X = held
          ? px - dx + f.x - f.u * du - f.lift * dv
          : r.x + f.x - r.dx,
        Y = held ? py - dy + f.y - f.u * dv + f.lift * du : r.y + f.y - r.dy;
      if (budget.efficient) f.air.reduce();
      f.air.focus(phone || hot.length > 1 || jet || wickHot);
      f.air.warmRoom(flow, X, Y);
      if (wickHot) f.air.meet(candle.air, tx - X, ty - Y, 1, 1, true);
      if (jet)
        f.air.meet(bowl.air, bowl.x - X, bowl.y - Y, 1.08, stretch, true);
      for (const q of prior) f.air.meet(q.air, q.x - X, q.y - Y, 1, 1, true);
      prior.push({ air: f.air, x: X, y: Y });
    }
  }
  flow.step();
  for (const r of hot) {
    const X = r === matches.current ? px : r.x,
      Y = r === matches.current ? py : r.y;
    for (const f of r.model.plumes) f.air.sampleRoom(flow, X + f.x, Y + f.y);
    r.model.sampleDraft(flow, X, Y);
  }
  if (wickHot) candle.air.sampleRoom(flow, tx, ty);
  else if (candle.pool) candle.air.sampleRoot(flow, tx, ty);
  if (jet)
    bowl.air.sampleRoom(
      flow,
      bowl.x,
      bowl.y,
      1.08,
      stretch,
      bowl.draftResponse,
    );
}

// The hand is free to take another stick. Finish the descent and
// rebound of the one it just let go, including pivots on the box lip.
function settle(r) {
  const m = r.model,
    p = r.placement;
  const x = r.x,
    y = r.y,
    ux = m.ux,
    uy = m.uy;
  r.y += p.step(
    supports(r),
    m,
    x,
    y,
    false,
    reducedMotion.matches ? 0 : (innerHeight - oy) / scale - 20 - y,
  );
  if (p.turn) {
    const { u, lift, angle } = p.turn;
    m.setAngle(angle);
    r.x += (ux - m.ux) * u + (uy - m.uy) * lift;
    r.y += (uy - m.uy) * u - (ux - m.ux) * lift;
  }
  impact(r);
  r.dx = r.x - x;
  r.dy = r.y - y;
  r.du = m.ux - ux;
  r.dv = m.uy - uy;
  if (r.dx || r.dy || r.du || r.dv)
    flow.moveMatch(m, r.x, r.y, r.dx, r.dy, r.du, r.dv);
}

function exchangeEmbers() {
  if (!fragments.hot.length) return;
  for (const r of matches.stack) {
    const m = r.model;
    if (m.state === "lit" || m.receivingEnd < 0) continue;
    const nodes = TableSpace.splint(
      supports(r),
      m,
      r.x,
      r.y,
      r.placement.height,
    );
    for (const cell of fragments.hot) {
      if (!cell.touch(m, nodes)) continue;
      r.tail = 0;
      if (r === matches.current) {
        tail = 0;
        borrowing = pickup = null;
      }
      listen()?.catchFlame(m.headAge !== 0);
      break;
    }
  }
}

function exchangeSticks() {
  if (matches.stack.length === 1) return;
  const donors = [];
  for (const r of matches.stack) {
    const m = r.model;
    r.sx = r === matches.current ? px : r.x;
    r.sy = r === matches.current ? py : r.y;
    r.contact = null;
    if (!m.hotGas) continue;
    r.contact = TableSpace.splint(
      supports(r),
      m,
      r.sx,
      r.sy,
      r.placement.height,
    );
    for (const f of m.plumes) {
      if (m.state !== "lit" && f.air.peakHeat < 0.2) continue;
      const site = TableSpace.burnSite(r.contact, r.sx, r.sy, m, f);
      donors.push({
        r,
        site,
        air: f.air,
        hotGas: true,
        x: r.sx + f.x,
        y: r.sy + f.y,
      });
    }
  }
  for (const r of matches.stack) {
    const m = r.model;
    const receive = (source, X, Y, sx, sy, axis) => {
      r.contact ??= TableSpace.splint(
        supports(r),
        m,
        r.sx,
        r.sy,
        r.placement.height,
      );
      const caught = m.receive(
        source,
        r.sx - X,
        r.sy - Y,
        sx,
        sy,
        TableSpace.contactDepth(r.contact, axis),
      );
      if (caught) {
        r.tail = 0;
        if (m === model) {
          tail = 0;
          borrowing = null;
        }
        listen()?.catchFlame(m.headAge !== 0);
      }
      if (m.warming && m.state === "out") {
        r.tail = 0;
        if (m === model) tail = 0;
      }
    };
    if (r !== matches.current) {
      if (candle.hotGas)
        receive(candle, tipX(), tipY(), 1, 1, lighting.space.cup);
      if (bowl.hotGas)
        receive(
          bowl,
          bowl.x,
          bowl.y,
          1.08,
          torchStretch(),
          lighting.space.bell,
        );
    }
    for (const d of donors) if (d.r !== r) receive(d, d.x, d.y, 1, 1, d.site);
  }
}

function advanceResting(r, sounds) {
  const { model: m, x, y, dx, dy, du, dv, placement: p } = r;
  const lit = m.state === "lit";
  if (m.state === "out" && r.tail >= 300 && !m.warming) return;
  m.tick(dx, dy, undefined, du, dv);
  if (m.state === "fresh") return;
  striker.flecks(m, x, y, listen(), dx, dy, du, dv);
  const split = r.matchWood.splits.advance(m.wood);
  if (listen() && (split || (lit && (m.detached || m.state === "out")))) {
    const nodes = TableSpace.splint(supports(r), m, x, y, p.height);
    if (split) {
      const pos = m.fiber(split.index);
      audio.split(
        TableSpace.burnSite(nodes, x, y, m, {
          front: split.index,
          x: m.offsetX(pos.u, pos.lift),
          y: m.offsetY(pos.u, pos.lift),
        }),
        split,
      );
    }
    if (lit && (m.detached || m.state === "out")) {
      const lost = m.detached ?? m.fires[0];
      audio.extinguish(TableSpace.burnSite(nodes, x, y, m, lost), lost.wind);
    }
  }
  sounds?.sampleMatch(m);
  if (m.state === "out") r.tail++;
  if (m.state === "lit")
    TableSpace.heatWax(supports(r), candle.wax, m, x, y, p.height);
}

function restingView(hint) {
  const idle =
    matches.stack.every(
      (r) =>
        (r.model.state === "fresh" || r.tail >= 300) &&
        !r.model.warming &&
        !r.placement.height,
    ) &&
    !room.puffs.length &&
    !controls.flakes.length &&
    !fragments.pieces.some((p) => p.moving || p.active) &&
    !scars.warm.size &&
    drag === null &&
    !model.warming &&
    !candle.active &&
    !bowl.active &&
    !dial.held &&
    !dial.press &&
    !dial.speed &&
    !striker.heat &&
    !striker.grains.length &&
    !stroke &&
    placement.height === 0 &&
    dim === Number(dark) &&
    !lift;
  return idle
    ? [
        model.state,
        x,
        y,
        dim,
        hint,
        document.activeElement === strikeButton,
        innerWidth,
        innerHeight,
        devicePixelRatio,
      ].join()
    : null;
}
// Never make a chemistry step larger to catch up. On slower devices
// bound the catch-up work instead of locking the pointer behind six
// expensive ticks every frame. Recover automatically as fires go out.
let texturePhase = 0;
function frame(now) {
  const started = performance.now();
  flicker.animate(now);
  acc += Math.min(budget.efficient ? 250 : 100, now - last);
  last = now;
  lighting.space.cup.wax = candle.wax;
  let steps = Math.max(0, Math.floor((acc + 0.25) / (1000 / 60)));
  acc -= (steps * 1000) / 60;
  // On high-refresh displays a second presentation of exactly the
  // same gas fields is wasted work. Still follow every pointer sample.
  if (!steps && drag === null && idleView === null)
    return requestAnimationFrame(frame);
  // A cold table can wait between gestures. Let drafts, cooling,
  // suspended particles and audio tails finish before sleeping.
  if (
    idleView !== null &&
    !settling &&
    !gesture &&
    !approachPath.length &&
    !controls.active &&
    !controls.cooling &&
    !controls.dirty &&
    !audio?.sources.size &&
    !fragments.pieces.length &&
    candle.cool === Infinity &&
    bowl.cool === Infinity &&
    matches.stack.every((r) => r.model.state === "fresh" && !r.model.rub) &&
    idleView === restingView(now < hintUntil)
  )
    return requestAnimationFrame(frame);
  if (budget.efficient && !controls.coarse) {
    if (flow.period === 1)
      flow = new RoomAir(innerWidth / scale, innerHeight / scale, 30);
    controls.coarse = true;
    controls.layout();
    room.coarse = true;
    bowl.air.reduce();
    if (!candle.wax.coarse) candleSurface = makeCandleSurface();
  }
  const due = steps;
  steps = budget.steps(steps);
  const presentControls = !budget.efficient || !controls.active ||
    controls.painted === undefined || now - controls.painted >= 48;
  const sounds = steps && listen() ? new SoundFrame() : null;
  for (let n = steps; n > 0; n--) {
    dial.step(bowl.level, reducedMotion.matches);
    dim += clamp(Number(dark) - dim, -0.035, 0.035);
    const ux = model.ux,
      uy = model.uy,
      oldX = px,
      oldY = py;
    rotateMatch(n);
    if (stroke) guideStrike();
    else if (borrowing) approach();
    else if (guiding) {
      // Tap assistance moves the real burning segment, never a cold head.
      // A second tap during the wisp aims above the wick, following
      // drifting wax vapor. Fall back to direct contact if it disperses.
      const vapor =
        followSmoke && candle.cool < 135
          ? candle.path.find((p) => p.y < -66)
          : null;
      const tx = tipX() - model.frontX + (vapor?.x ?? 0);
      const ty =
        tipY() -
        model.frontY +
        (followSmoke && candle.cool < 135
          ? (vapor?.y ?? -58) + 9
          : Math.min(10 * wick.size, wick.y + 8 * wick.size - tipY()));
      const ratio = Math.min(0.21, 7 / Math.max(1, Math.hypot(tx - x, ty - y)));
      x += (tx - x) * ratio;
      y += (ty - y) * ratio;
    } else if (lift && lift !== true) {
      const t = clamp(++lift.t / lift.duration);
      const eased = t * t * (3 - 2 * t);
      const arc = lift.swing * 8 * t * (1 - t) ** 3;
      x = lift.x + (matches.current.home.x - lift.x) * eased + arc;
      y =
        lift.y +
        (matches.current.home.y - lift.y) * eased -
        (lift.arch ?? 0) * Math.sin(t * Math.PI);
      if (t === 1) lift = false;
    } else if (lift) {
      x += clamp((matches.current.home.x - x) * 0.055, -5, 5);
      y += clamp((matches.current.home.y - y) * 0.055, -5, 5);
      if (
        Math.hypot(x - matches.current.home.x, y - matches.current.home.y) < 0.5
      )
        lift = false;
    }
    const raised =
      drag !== null || guiding || borrowing || lift || keyboardTilt || !!stroke;
    const drop = placement.step(
      supports(matches.current),
      model,
      x,
      y,
      raised,
      reducedMotion.matches ? 0 : (innerHeight - oy) / scale - 20 - y,
    );
    if (placement.turn) pivotMatch(placement.turn, placement.turn.angle);
    const du = model.ux - ux,
      dv = model.uy - uy;
    fragments.tick(lighting.space);
    y += drop;
    py += drop;
    // When the hand still controls this unlit stroke, move the wood
    // and its wake along the same timed path, including reversals.
    const end = approachPath.at(-1);
    const traced = end && end.x === x && end.y === y && !du && !dv && !drop;
    if (traced) {
      ({ x: px, y: py } = flow.approach(model, px, py, approachPath, n));
    } else {
      approachPath.length = 0;
      px += (x - px) / n;
      py += (y - py) / n;
    }
    const dx = px - oldX,
      dy = py - oldY;
    if (candle.hotGas || bowl.hotGas) exchangeFire();
    if (drag !== null) flicker.contact(px, py, model);
    impact(syncHeld());
    for (const r of matches.stack) if (r !== matches.current) settle(r);
    fragments.smolder(
      TableSpace,
      flow,
      room,
      SHAFT_SCALE,
      scars,
      lighting.space,
    );
    scars.tick();
    exchangeEmbers();
    exchangeSticks();
    // A fast reversal can finish at the starting position or arrive
    // with pointer release. Read its peak before the flame consumes it.
    let speed = 0;
    if (sounds) {
      for (const f of model.fires) {
        if (model.state === "lit") speed = Math.max(speed, f.motion.peak);
        if (drag !== null)
          speed = Math.max(
            speed,
            Math.hypot(
              dx + f.u * du + f.lift * dv,
              dy + f.u * dv - f.lift * du,
            ),
          );
      }
    }
    stepAir(dx, dy, du, dv, traced);
    for (const r of matches.stack)
      if (r !== matches.current) advanceResting(r, sounds);
    let lit = model.state === "lit";
    if (model.state !== "out" || tail < 300 || model.warming)
      model.tick(dx, dy, undefined, du, dv, pin?.station ?? hand.index);
    if (pin && model.state !== "fresh") {
      // Keep the selected fibres still under a stationary pointer. Feed
      // the small compensating motion back to the next transport step.
      const p = model.fiber(pin.station);
      x += model.offsetX(pin.u - p.u, pin.lift - p.lift);
      y += model.offsetY(pin.u - p.u, pin.lift - p.lift);
      pin.u = p.u;
      pin.lift = p.lift;
    }
    if (model.headAge === 1 && model.age > 1 && model.state === "lit")
      listen()?.catchFlame(false);
    striker.step(model, px, py, listen(), dx, dy, du, dv);
    if (model.state === "lit" || (model.state === "out" && tail < 4)) {
      const split = matchWood.splits.advance(model.wood);
      if (split && listen()) {
        const { u, lift } = model.fiber(split.index);
        const nodes = TableSpace.splint(
          supports(matches.current),
          model,
          px,
          py,
          placement.height,
        );
        const z = TableSpace.fuelHeight(nodes, split.index);
        audio.split(
          {
            x: px + model.offsetX(u, lift),
            y: TableSpace.depth(py + model.offsetY(u, lift), z),
            z,
          },
          split,
        );
      }
    }
    // Use the same projected velocity, heat and oxygen fields for both
    // trails. Advance each flame before carrying the smoke through it.
    const edgeHeight =
      (oy + bowl.y * scale - controlEdge) / (scale * CELL * torchStretch());
    bowl.tick(edgeHeight);
    const sign = controls.notice;
    const contact =
      sign && drag !== null && model.hotGas
        ? {
            match: model,
            x: px - (controls.left + sign.x - ox) / scale,
            y: py - (controls.top + sign.y - oy) / scale,
            width: sign.width / scale,
            height: sign.height / scale,
          }
        : null;
    // Keep thermal exposure on the fixed clock even if expensive gas
    // ticks are dropped. Draw the surface fire only on presentation.
    const point = ox + (bowl.x + bowl.impactX * CELL * 1.08) * scale;
    if (budget.efficient && n === steps && bowl.impact)
      for (let i = steps; i < due; i++)
        controls.step(bowl.impact, point, contact, false);
    if (
      controls.step(
        bowl.impact, point, contact,
        !budget.efficient || (presentControls && n === 1),
      )
    )
      listen()?.charTick(torchSite());
    sounds?.sample(model, speed, bowl);
    const fields = [];
    for (const r of matches.stack)
      if (r !== matches.current && r.model.state !== "fresh" && r.tail < 300)
        for (const f of r.model.plumes)
          fields.push({ air: f.air, x: r.x + f.x, y: r.y + f.y, owner: room });
    if (model.state !== "fresh" && tail < 300)
      for (const f of model.plumes)
        fields.push({ air: f.air, x: px + f.x, y: py + f.y, owner: room });
    if (bowl.active)
      fields.push({
        air: bowl.air,
        x: bowl.x,
        y: bowl.y,
        sx: 1.08,
        sy: torchStretch(),
      });
    if (candle.active)
      fields.push({
        air: candle.air,
        x: tipX(),
        y: tipY(),
        owner: candle.smoke,
      });
    tendCandle(fields);
    striker.transport(fields, flow);
    if (model.state !== "fresh" && tail < 300)
      room.step(model, px, py, dx, dy, du, dv, flow, fields);
    else if (room.puffs.length) room.transport(fields, flow);
    for (const r of matches.stack)
      if (r !== matches.current && r.model.state !== "fresh" && r.tail < 300)
        room.fromMatch(r.model, r.x, r.y, r.dx, r.dy, r.du, r.dv);
    if (model.state === "out") tail++;
    if (lit && (model.detached || model.state === "out")) {
      const lost = model.detached ?? model.fires[0];
      listen()?.extinguish(
        TableSpace.burnSite(
          TableSpace.splint(
            supports(matches.current),
            model,
            px,
            py,
            placement.height,
          ),
          px,
          py,
          model,
          lost,
        ),
        lost.wind,
      );
    }
  }
  const paintedAt = performance.now();
  syncHeld();
  let splint;
  if (sounds) {
    if (
      drag !== null ||
      sounds.fires.size ||
      sounds.air.power ||
      placement.height > 0
    ) {
      splint = TableSpace.splint(
        supports(matches.current),
        model,
        x,
        y,
        placement.height,
      );
      // The head's rush and flecks originate on the coating, even
      // when a second region is already burning at the far end.
      const site =
        model.flare && model.coating
          ? { front: 0, ...model.coating.site(model) }
          : null;
      audio.match.place(TableSpace.burnSite(splint, x, y, model, site));
    }
    audio.update(sounds, (fire) => {
      const owner = matches.stack.find((r) => r.model.plumes.includes(fire));
      if (!owner || owner === matches.current)
        return TableSpace.burnSite(splint, x, y, model, fire);
      const r = owner;
      return TableSpace.burnSite(
        TableSpace.splint(supports(r), r.model, r.x, r.y, r.placement.height),
        r.x,
        r.y,
        r.model,
        fire,
      );
    });
    audio.torch(sounds, torchSite());
  }
  if (controls.dirty && (presentControls || !controls.active)) {
    controls.draw();
    controls.painted = now;
  }
  if (controls.broken && repairNote.hidden) controls.reveal(repairNote);
  if (
    dark &&
    !controls.active &&
    bowl.level !== 3 &&
    (candle.lit || bowl.level) &&
    !matches.full &&
    !document.activeElement?.matches("button:focus-visible") &&
    drag === null &&
    !gesture &&
    now - lastActivity > 5200
  )
    document.body.classList.add("quiet");
  else if (
    !dark ||
    controls.active ||
    bowl.level === 3 ||
    matches.full ||
    !(candle.lit || bowl.level)
  )
    document.body.classList.remove("quiet");
  const hint = now < hintUntil;
  const view = restingView(hint);
  const idle = view !== null;
  if (idle && idleView === view) return requestAnimationFrame(frame);
  idleView = view;
  // Only resize the presentation surface. No change to the camera,
  // live air, smoke coordinates, static material maps or pointer space.
  const d = budget.density(
    innerWidth,
    innerHeight,
    devicePixelRatio,
    idle ? 0 : budget.level,
  );
  const width = Math.ceil(innerWidth * d),
    height = Math.ceil(innerHeight * d);
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  c.resetTransform();
  // Never accumulate additive firelight across frames, even if the
  // background bitmap is temporarily empty during context recovery.
  c.globalCompositeOperation = "copy";
  c.drawImage(bg.canvas, 0, 0, width, height);
  c.globalCompositeOperation = "source-over";
  if (dim) {
    c.globalAlpha = dim * 0.715;
    rect(c, 0, 0, canvas.width, canvas.height, "#02050f");
    c.globalAlpha = 1;
  }
  c.setTransform(scale * d, 0, 0, scale * d, ox * d, oy * d);
  for (const r of matches.stack) {
    r.nodes =
      (r === matches.current && splint) ||
      TableSpace.splint(supports(r), r.model, r.x, r.y, r.placement.height);
    lighting.matchShadow(r.nodes, r);
  }
  lighting.match = matches.current.nodes;
  const previousGrid = lighting.diffuse;
  lighting.diffuse =
    budget.level === 0
      ? lighting
      : budget.level === 3
        ? (lighting.low ??= new Room(lighting.space, lighting.view, 12))
        : (lighting.coarse ??= new Room(lighting.space, lighting.view, 6));
  // Let the old pool bitmaps go when the sampling grid changes.
  if (previousGrid && previousGrid !== lighting.diffuse)
    previousGrid.lamps = new WeakMap();
  smokeLamps.length = 0;
  woodLamps.length = 0;
  overlaps.length = 0;
  if (bowl.active) {
    const stretch = torchStretch();
    const power = shadeGas(bowl.x, bowl.y, bowl);
    c.save();
    c.globalCompositeOperation = "lighter";
    if (power) {
      c.translate(bowl.x, bowl.y);
      c.scale(bowl.width / 150, bowl.width / 260);
      c.globalAlpha = power;
      glow(0, 0, 76, "#62ccffda");
    }
    c.restore();
    if (power) {
      c.save();
      c.translate(bowl.x, bowl.y);
      c.scale(1.08, stretch);
      renderGas(0, 0, bowl);
      c.restore();
    }
  }
  drawSelector(c, bowl, dial, dim);
  const flameX = tipX(),
    flameY = tipY();
  const candleBrightness =
    candle.lit || candle.cool < 80 || candle.flash || candle.air.release > 0.001
      ? shadeGas(flameX, flameY, candle)
      : 0;
  if (cup.naturalWidth) {
    c.save();
    c.translate(wick.x, wick.y);
    c.scale(wick.size, wick.size);
    // Reuse the same subpixel tolerance as the window shadow.
    candleSurface.daylight(
      lighting.space.cup,
      phone ? matches.current.match : lighting.match,
    );
    candleSurface.draw(
      c,
      candleBrightness,
      dim,
      radiant,
      emission,
      candle.air.crosswind,
      wick.size,
    );
    c.restore();
  }
  if (candleBrightness) renderGas(flameX, flameY, candle);
  // Every flame contributes to the illumination before we shade any
  // wood. Draw the match flames over the wood once its lighting is ready.
  const visible = [];
  for (const r of matches.stack) {
    if (r.model.state === "fresh" || r.tail >= 90) continue;
    for (const f of r.model.plumes) {
      f.nodes = r.nodes;
      const X = r.x + f.x,
        Y = r.y + f.y;
      if (!shadeGas(X, Y, f, r.model)) continue;
      visible.push({ X, Y, source: f });
    }
  }
  scars.draw(c, lighting.space, dim);
  striker.draw(c);
  fragments.light();
  fragments.draw();
  for (const r of matches.stack) r.matchWood.emberLight(r.model, r.x, r.y);
  renderSmoke(flameX, flameY);
  // Stagger the expensive grain and pore shading of stationary wood
  // under load. Still move the sticks and render every flame every frame.
  texturePhase++;
  for (const [index, r] of matches.stack.entries()) {
    const period =
      r === matches.current ? (budget.level === 3 ? 2 : 1) : budget.level + 1;
    let refresh =
      !r.painted ||
      idle ||
      (index + texturePhase) % period === 0 ||
      (r === matches.current &&
        (drag !== null || overlaps.length || lift || guiding || borrowing)) ||
      r.dx ||
      r.dy ||
      r.du ||
      r.dv ||
      (r.model.state === "lit" && r.model.headAge < 25);
    if (
      budget.efficient && r.painted && !idle &&
      now - r.lastTexture < (overlaps.length && drag !== null ? 48 : 112)
    )
      refresh = false;
    if (refresh) r.lastTexture = now;
    r.matchWood.draw(
      r.model,
      refresh
        ? TableSpace.splintLight(lighting.space, r.nodes, woodLamps)
        : null,
      r === matches.current ? overlaps : [],
      r.x,
      r.y,
      phone && !idle && budget.level >= 2,
    );
    r.painted = true;
  }
  for (const { X, Y, source } of visible) renderGas(X, Y, source);
  striker.sparks(c, emission);
  controls.drawAsh(c, d);
  const action = candle.wax.supply.spent
    ? "Replace spent candle"
    : candle.lit
      ? "Snuff candle"
      : "Light candle with the burning match";
  if (wickButton.getAttribute("aria-label") !== action)
    wickButton.setAttribute("aria-label", action);
  const strikeUnavailable = !model.canStrike || !!stroke || !!borrowing;
  if (strikeButton.disabled !== strikeUnavailable)
    strikeButton.disabled = strikeUnavailable;
  const wickUnavailable =
    !candle.wax.supply.spent &&
    !candle.lit &&
    !matches.stack.some((r) => r.model.state === "lit");
  if (wickButton.disabled !== wickUnavailable)
    wickButton.disabled = wickUnavailable;
  const add = controlButtons[2];
  const unavailable =
    !!stroke || matches.full || !controls.faces[2].crust.pressable;
  if (add.disabled !== unavailable) add.disabled = unavailable;
  const msg = guideMessage(hint);
  if (statusText.textContent !== msg) statusText.textContent = msg;
  if (!idle)
    budget.observe(
      now,
      steps,
      paintedAt - started,
      performance.now() - paintedAt,
    );
  requestAnimationFrame(frame);
}
newMatch();
initRoom();
