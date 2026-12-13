"use strict";

// Press the face of a spring-loaded rotary selector. Carry angular
// momentum into the detent, even if the next press arrives mid-turn.
class TorchDial {
  position = 0;
  speed = 0;
  press = 0;
  travel = 0;
  held = false;
  step(level, reduced) {
    const goal = this.held || this.travel > 0 ? 1 : 0;
    if (this.travel) this.travel--;
    this.press += (goal - this.press) * (goal ? 0.6 : 0.34);
    this.speed = (this.speed + 0.24 * (level - this.position)) * 0.57;
    this.position += this.speed;
    if (
      reduced ||
      (Math.abs(this.speed) < 0.001 && Math.abs(level - this.position) < 0.002)
    ) {
      this.position = level;
      this.speed = 0;
    }
    if (reduced || Math.abs(this.press - goal) < 0.003) this.press = goal;
  }
}

// A lathed brass cap over the dark ribbed reservoir. Each horizontal
// ring follows the same foreshortening as the case. Bake the fine
// tool marks, tarnish and window reflections once at high resolution.
function turnedBrass() {
  const g = surface(540, 460);
  g.setTransform(4, 0, 0, 4, 270, 86);
  const rand = soundNoise(43095);
  const metal = [
    "#180f0b",
    "#644025",
    "#e6b976",
    "#8a5c31",
    "#412b1e",
    "#23170f",
    "#79512c",
    "#ffdf94",
    "#4c311b",
  ];
  function across(r, colors) {
    const l = g.createLinearGradient(-r, 0, r, 0);
    colors.forEach((col, i) => l.addColorStop(i / (colors.length - 1), col));
    return l;
  }
  function ring(y, r, h, colors = metal) {
    const surface = across(r, colors);
    for (let i = h; i >= 0; i -= 0.25) oval(g, 0, y + i, r, r * 0.56, surface);
    oval(
      g,
      0,
      y,
      r,
      r * 0.56,
      across(r, ["#5c3819", "#ffdc8e", "#855320", "#452a16", "#c29961"]),
    );
    oval(g, 0, y + 0.35, r - 0.85, r * 0.56 - 0.48, across(r, colors));
  }
  const dark = [
    "#0c0a0a",
    "#483527",
    "#806445",
    "#513420",
    "#221610",
    "#0f0d0b",
    "#463421",
    "#896236",
    "#26170d",
  ];
  oval(g, 0, 49, 60, 34, "#100908e6");
  ring(45, 57, 3, dark);
  ring(42, 54, 2);
  oval(g, 0, 42, 52, 29, across(50, dark));
  for (let j = 0; j < 95; j++) {
    const r = 52 - j * 0.23;
    oval(
      g,
      0,
      42 - j * 0.118,
      r,
      r * 0.56,
      across(r, j % 13 === 1 ? dark : metal),
    );
  }
  ring(32, 37, 2, dark);
  ring(29, 35, 3);
  ring(27, 30, 2, dark);
  ring(10, 26, 17);
  for (let i = -5; i <= 5; i++) {
    const angle = i * 0.276,
      x = 26 * Math.sin(angle),
      y = 13 + 14.55 * Math.cos(angle);
    const w = 3.9 * Math.cos(angle);
    for (const [offset, color] of [
      [0.9, "#d8a663"],
      [0, "#0f0b0b"],
    ]) {
      g.fillStyle = color;
      g.beginPath();
      g.roundRect(x - w / 2, y + offset, w, 10, 1.7);
      g.fill();
    }
  }
  ring(7, 30, 4, dark);
  ring(5, 30, 2);
  ring(2, 31, 3, dark);
  ring(0, 31.5, 2);
  oval(g, 0, 0, 28, 15.68, "#26190e");
  oval(
    g,
    0,
    0.5,
    27,
    14.8,
    across(27, ["#1d1610", "#231813", "#151314", "#725336", "#19110e"]),
  );
  for (let i = 0; i < 28; i++) {
    const a = (i * Math.PI) / 14,
      x = 22 * Math.sin(a),
      y = 12.32 * Math.cos(a);
    oval(g, x, y + 0.38, 1.9, 1.22, "#b89866");
    oval(g, x, y, 1.85, 1.02, "#080709");
  }
  ring(-1, 17, 2, dark);
  oval(g, 0, -1, 14.5, 8.12, across(15, metal));
  oval(g, 0, -1, 12.8, 7.17, "#0c090a");
  oval(g, 0, 1, 11, 4.6, "#030305");
  const img = g.getImageData(0, 0, 540, 460);
  for (let k = 0; k < img.data.length; k += 4) {
    const noise = 1 + 0.23 * (rand() - 0.5) - (rand() < 0.018 ? 0.32 : 0);
    for (let c = 0; c < 3; c++) img.data[k + c] *= noise;
  }
  g.putImageData(img, 0, 0);
  return g.canvas;
}

function drawSelector(g, torch, dial, dim) {
  const s = torch.width / 150;
  g.save();
  g.translate(torch.x, torch.baseY + 54 * s);
  g.scale(s, s * 0.86);
  const disc = (r, ...colors) => {
    const grad = g.createLinearGradient(-r, -r * 0.5, r, r * 0.5);
    colors.forEach((col, i) => grad.addColorStop(i / (colors.length - 1), col));
    oval(g, 0, 0, r, r, grad);
  };
  oval(g, 1, 5, 24, 23, "#10080599");
  g.globalAlpha = 1 - 0.64 * dim;
  disc(23, "#422716", "#f0bd74", "#38200f", "#8e6743");
  disc(21.7, "#413021", "#191513", "#0f0c0a");
  for (let i = 0; i < 4; i++) {
    g.save();
    g.rotate((i - 1.5) * 1.08);
    const selected = Math.abs(dial.position - i) < 0.48;
    if (!i) {
      g.lineWidth = 1.1;
      g.strokeStyle = selected ? "#ffe4aa" : "#967f5c";
      g.beginPath();
      g.arc(0, -18.4, 1.68, 0, Math.PI * 2);
      g.stroke();
    } else
      for (let j = 0; j < i; j++)
        rect(
          g,
          (j - (i - 1) / 2) * 2.45 - 0.74,
          -20,
          1.48,
          3.2,
          selected ? "#fff3bd" : "#b29b71",
        );
    g.restore();
  }
  const angle = (dial.position - 1.5) * 1.08;
  disc(15.8, "#211410", "#6e4222", "#231815");
  g.translate(0, 1.45 - 3.7 * (1 - dial.press));
  const r = 14.7 - dial.press * 0.65;
  disc(r, "#7e5024", "#ffe6a4", "#94602e", "#e4be7c", "#5c361c");
  for (let j = 0; j < 40; j++) {
    g.rotate(Math.PI / 20);
    rect(g, -0.36, -r, 0.72, 1.9, "#271606cc");
  }
  disc(r - 2.2, "#372216", "#774122", "#29150e");
  disc(r - 3.25, "#ffdb98", "#9d6128", "#60331a", "#935934", "#3e2116");
  for (let i = 0; i < 7; i++) {
    g.strokeStyle = "#24160c55";
    g.lineWidth = 0.36;
    g.beginPath();
    g.arc(0, 0, r - 4.2 - i * 1.06, 0, Math.PI * 2);
    g.stroke();
  }
  if (torch.opening) {
    const reflection = ramp(g, -r, r, "#8fcaff87", "#385ec244", "#28438600");
    oval(g, 0, 0, r, r, reflection);
  }
  g.rotate(angle);
  rect(g, -1.9, -r + 1.5, 3.8, 10, "#452110");
  rect(g, -1.15, -r + 1.9, 2.3, 9.2, "#fff1bc");
  oval(g, 0, 0, 3, 3, "#563019");
  oval(g, 0, 0, 2.1, 2.1, torch.level ? "#ff934a" : "#ae6938");
  g.restore();
}
if (typeof module !== "undefined") module.exports = { TorchDial };
