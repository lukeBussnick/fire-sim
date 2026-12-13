"use strict";

// The 40 mm splint spans about 325 scene units. Place the listener
// close to the table along the camera direction. Mirror the source in
// the wood and two side walls for the first returns to each ear.
function roomPaths(point) {
  const x = (point.x - 444) / 8125,
    y = (point.y - 650) / 8125,
    z = point.z / 8125;
  const paths = [];
  for (const [sx, sz, reflection, lowpass] of [
    [x, z, 1, 0],
    [x, -z, 0.26, 5200],
    [-1.65 - x, z, 0.52, 3300],
    [2.38 - x, z, 0.42, 2300],
  ]) {
    const dy = 0.188 - y,
      dz = 0.129 - sz;
    const side = sx / Math.max(0.001, Math.hypot(sx, dy, dz));
    for (const ear of [-1, 1]) {
      const distance = Math.hypot(sx - ear * 0.078, dy, dz);
      paths.push({
        delay: Math.min(0.029, distance / 343),
        level: (reflection * 0.162) / Math.max(0.125, distance),
        shade: -11 * Math.max(0, -ear * side),
        lowpass,
      });
    }
  }
  return paths;
}

// Expansion alone is nearly inaudible on this scale. Give brief changes
// in release and gusts a little breath, leaving room for the wood ticks.
function fireResponse(fire) {
  const { air } = fire;
  const intensity = (0.69 * air.release) / 19 + (0.31 * fire.power) / 0.52;
  const power = Math.sqrt(intensity / (1 + 0.08 * intensity));
  const wind = Math.min(1, fire.wind / 18);
  const flutter = Math.min(1, Math.abs(air.crosswind) / 2);
  const pulse = air.pulsation / (0.85 + air.pulsation);
  return {
    gain: power * (0.014 + 0.19 * pulse + 0.077 * wind + 0.036 * flutter),
    body: 345 + 190 * power + 180 * wind + 85 * flutter,
    hiss: 3600 + 950 * power + 540 * flutter,
  };
}

// The port can fall silent while gas above it is still reacting.
// Faster flow brightens the narrow jet. A larger combustion region
// brings out a lower, broader roar with a second audible midrange band.
function torchResponse(bowl) {
  const heat = bowl.active ? Math.max(0, bowl.air.release - 0.04) : 0;
  const size = bowl.column;
  const pulse = bowl.air.pulsation;
  const flutter = pulse / (0.18 + 0.17 * Math.sqrt(heat) + pulse);
  const shear = Math.min(1, Math.abs(bowl.air.crosswind) / 2);
  const momentum = bowl.momentum;
  const rush = Math.sqrt(heat / 27);
  return {
    roar: rush * (0.173 + 0.094 * size + 0.17 * flutter + 0.04 * shear),
    body: 323 - 96 * size + 61 * flutter + 39 * shear,
    jet:
      (0.04 * Math.sqrt((0.6 * momentum) / 43 + (0.4 * bowl.jetFlow) / 10)) /
      (1 + 0.2 * bowl.drive),
    hiss: 690 + 172 * bowl.jetSpeed + 90 * Math.sqrt(momentum / 43),
    thrust: size * rush * (0.048 + 0.055 * flutter + 0.015 * shear),
    throat: 780 - size * 119 + 130 * flutter,
  };
}

// One display frame can span several solver ticks. Preserve the mean
// power driving each band, with its pitch weighted by that same power.
// Include quiet ticks in the denominator, even for a short-lived flame.
class SoundBand {
  power = 0;
  moment = 0;
  upper = 0;
  add(level, hz, high = 0) {
    const energy = level * level;
    this.power += energy;
    this.moment += energy * hz;
    this.upper += energy * high;
  }
  level(ticks) {
    return Math.sqrt(this.power / ticks);
  }
  tone(rest) {
    return this.power ? this.moment / this.power : rest;
  }
  highTone(rest) {
    return this.power ? this.upper / this.power : rest;
  }
}

class SoundFrame {
  ticks = 0;
  air = new SoundBand();
  flare = new SoundBand();
  jet = new SoundBand();
  roar = new SoundBand();
  thrust = new SoundBand();
  fires = new Map();

  sample(match, speed, bowl) {
    this.ticks++;
    if (speed) {
      const draft = Math.min(1, speed / 24);
      this.air.add(draft ** 2, 260 + draft * 490);
    }
    this.sampleMatch(match);
    if (bowl.active) {
      const { roar, body, jet, hiss, thrust, throat } = torchResponse(bowl);
      this.roar.add(roar, body);
      this.jet.add(jet, hiss);
      this.thrust.add(thrust, throat);
    }
  }
  sampleMatch(match) {
    if (match.state === "lit") {
      const f = match.flare;
      this.flare.add(f, 235 + 200 * f, 2800 + 1900 * f);
      for (const fire of match.fires) {
        let band = this.fires.get(fire);
        if (!band) {
          band = new SoundBand();
          this.fires.set(fire, band);
        }
        const { gain, body, hiss } = fireResponse(fire);
        band.add(gain, body, hiss);
      }
    }
  }
}

// One packet can contain an entire stroke. Play the crossed grains in
// order, preserving their interval ratios within the available latency.
function scrapeResponse(passes) {
  let length = 0,
    friction = 0,
    wear = 0,
    duration = 0,
    energy = 0;
  const hits = [];
  const start = passes[0].startMs;
  for (const pass of passes) {
    const speed = Math.min(1, pass.speed / 1100);
    const begin = Math.max(0, (pass.startMs - start) * 0.001);
    duration = Math.max(duration, begin + pass.length / pass.speed);
    length += pass.length;
    friction += pass.length * pass.grip;
    wear += pass.length * pass.worn;
    energy += speed * pass.gripSquared;
    if (!pass.impacts) continue;
    for (const p of pass.impacts) {
      const bite = 1 - 0.46 * p.worn;
      hits.push({
        time: begin + p.distance / pass.speed,
        level:
          Math.sqrt(speed) * p.grip * bite * (0.12 + 0.38 * (p.relief - 0.45)),
        hz: (3420 + 1920 * p.chip) * bite,
      });
    }
  }
  const span = Math.min(0.022, duration);
  // Dense contacts in a late packet add in power. Prevent a very
  // long delayed stroke from producing a loud simultaneous impact.
  const scale = Math.min(
    1,
    Math.sqrt((2 + span * 480) / Math.max(1, hits.length)),
  );
  for (const p of hits) {
    p.time *= span / duration;
    p.level *= scale;
  }
  return {
    hits,
    span,
    force: Math.sqrt(energy / length),
    grip: friction / length,
    bite: 1 - (0.46 * wear) / length,
  };
}

// Keep audio variation separate from the random draws that drive
// material, air and smoke. A mute toggle must never change the fire.
function soundNoise(seed) {
  let state = seed || 0x23ac75e1;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 4294967296;
  };
}

// One mono input per physical source. Keep the short delay lines alive
// across gestures so their tails stay put as other objects move.
class CloseSource {
  constructor(ctx, stereo) {
    this.ctx = ctx;
    this.input = ctx.createGain();
    this.input.channelCount = 1;
    this.input.channelCountMode = "explicit";
    this.paths = roomPaths({ x: 444, y: 650, z: 0 }).map(({ lowpass }, i) => {
      const delay = ctx.createDelay(0.03),
        tone = ctx.createBiquadFilter(),
        gain = ctx.createGain();
      tone.type = lowpass ? "lowpass" : "highshelf";
      tone.frequency.value = lowpass || 1900;
      tone.Q.value = -3;
      gain.gain.value = 0;
      this.input
        .connect(delay)
        .connect(tone)
        .connect(gain)
        .connect(stereo, 0, i % 2);
      return {
        time: delay.delayTime,
        level: gain.gain,
        shelf: lowpass ? null : tone.gain,
      };
    });
  }
  place(point) {
    const old = this.point;
    if (
      old &&
      Math.abs(old.x - point.x) +
        Math.abs(old.y - point.y) +
        Math.abs(old.z - point.z) <
        0.6
    )
      return;
    const now = this.ctx.currentTime;
    const set = (param, value) =>
      old
        ? param.setTargetAtTime(value, now, 0.016)
        : param.setValueAtTime(value, now);
    this.point = point;
    const paths = roomPaths(point);
    for (let i = 0; i < paths.length; i++) {
      const p = paths[i],
        v = this.paths[i];
      set(v.time, p.delay);
      set(v.level, p.level);
      if (v.shelf) set(v.shelf, p.shade);
    }
  }
}

// Two independent loops, one sample apart in length, run entirely on
// the audio clock. Average them and fold the result through two triangle
// periods. With either input fixed the other spans one complete period,
// so the output stays uniform and neither short loop dominates the mix.
function noisePair(ctx, random) {
  const count = Math.round(ctx.sampleRate * 5);
  return [count, count - 1].map((length) => {
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = random() * 2 - 1;
    return buffer;
  });
}

const noiseFold = new Float32Array([0, 1, 0, -1, 0, 1, 0, -1, 0]);

// Use the low-frequency fluctuations of the stream to break its
// excitation into irregular pressure pulses. Run on the audio clock,
// including between simulation ticks. The following resonator selects
// the part heard at the port or in the larger flame.
function jetExcitation(ctx, stream, port) {
  const ripple = ctx.createBiquadFilter();
  ripple.type = "bandpass";
  ripple.frequency.value = port ? 126 : 68;
  ripple.Q.value = port ? 2.3 : 1.1;
  const depth = ctx.createGain();
  depth.gain.value = (port ? 12 : 9) * Math.sqrt(ctx.sampleRate / 48000);
  const pulses = ctx.createGain();
  stream.connect(ripple).connect(depth).connect(pulses.gain);
  stream.connect(pulses);
  return pulses;
}

// Close perspective. All times are AudioContext seconds. The noise buffer
// supplies excitation only. Envelopes and resonances follow the interaction.
class MatchAudio {
  constructor(ctx, seed = crypto.getRandomValues(new Uint32Array(1))[0]) {
    this.random = soundNoise(seed);
    this.ctx = ctx;
    [this.noise, this.variation] = noisePair(ctx, this.random);
    const data = this.noise.getChannelData(0);

    // Randomly spaced impacts give the strip its own surface texture.
    this.strip = ctx.createBuffer(1, data.length, ctx.sampleRate);
    const grains = this.strip.getChannelData(0);
    let envelope = 0;
    const decay = Math.exp(-1 / (0.0012 * ctx.sampleRate));
    for (let i = 0; i < data.length; i++) {
      envelope *= decay;
      if (this.random() < 310 / ctx.sampleRate)
        envelope = 0.4 + this.random() * 0.6;
      grains[i] = data[i] * (0.16 + envelope);
    }

    const stereo = ctx.createChannelMerger(2);
    this.stereo = stereo;
    this.lanes = [];
    this.match = new CloseSource(ctx, stereo);
    this.wood = new CloseSource(ctx, stereo);
    this.contact = new CloseSource(ctx, stereo);
    this.paper = new CloseSource(ctx, stereo);
    this.wick = new CloseSource(ctx, stereo);
    this.bowl = new CloseSource(ctx, stereo);
    this.puff = new CloseSource(ctx, stereo);
    this.bus = this.match.input;
    this.master = ctx.createGain();
    this.master.gain.value = 0.78;
    stereo.connect(this.master);
    const guard = ctx.createDynamicsCompressor();
    guard.threshold.value = -10;
    guard.knee.value = 5;
    guard.ratio.value = 8;
    guard.attack.value = 0.002;
    guard.release.value = 0.09;
    this.master.connect(guard).connect(ctx.destination);
    this.output = guard;
    this.sources = new Map();
    this.beds = {};
    this.reset();
  }

  // A new match replaces only the sounds coming from that match.
  // Muting and hiding the tab still release every active voice.
  reset(matchOnly = false) {
    const t = this.ctx.currentTime;
    for (const [src, v] of this.sources) {
      if (matchOnly && (v.bus === this.bowl.input || v.bus === this.wick.input))
        continue;
      if (v.level.cancelAndHoldAtTime) v.level.cancelAndHoldAtTime(t);
      else v.level.cancelScheduledValues(t);
      v.level.setTargetAtTime(0, t, 0.003);
      v.stop(t + 0.02);
      this.sources.delete(src);
    }
    for (const [name, v] of Object.entries(this.beds))
      if (!this.sources.has(v.src)) delete this.beds[name];
    for (const lane of this.lanes) lane.fire = null;
    this.lastStroke = -1;
  }

  voice(freq, q, t, layer = null, buffer = this.noise, bus = this.bus) {
    const loop = Boolean(layer);
    const burner = layer === "roar" || layer === "jet" || layer === "thrust";
    const src = this.ctx.createBufferSource();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();
    src.buffer = buffer;
    src.loop = loop;
    filter.type = "bandpass";
    filter.frequency.value = freq;
    filter.Q.value = q;
    gain.gain.value = 0;
    let other;
    if (loop && buffer === this.noise) {
      const average = this.ctx.createGain();
      average.gain.value = 0.5;
      const fold = this.ctx.createWaveShaper();
      fold.curve = noiseFold;
      other = this.ctx.createBufferSource();
      other.buffer = this.variation;
      other.loop = true;
      src.connect(average);
      other.connect(average);
      average.connect(fold);
      const drive = burner
        ? jetExcitation(this.ctx, fold, layer === "jet")
        : fold;
      drive.connect(filter);
      other.start(t, this.random() * this.variation.duration);
    } else src.connect(filter);
    if (burner) {
      // Roll off the high-frequency skirt of both resonances.
      const body = this.ctx.createBiquadFilter();
      body.type = "lowpass";
      body.frequency.value = layer === "jet" ? 2250 : 790;
      body.Q.value = -3;
      filter.connect(body).connect(gain);
    } else filter.connect(gain);
    gain.connect(bus);
    const voice = {
      src,
      freq: filter.frequency,
      level: gain.gain,
      bus,
      stop(time) {
        src.stop(time);
        other?.stop(time);
      },
    };
    this.sources.set(src, voice);
    src.onended = () => this.sources.delete(src);
    src.start(t, this.random() * 3);
    return voice;
  }

  burst(t, hz, endHz, q, level, attack, duration, bus = this.bus) {
    const v = this.voice(hz, q, t, null, this.noise, bus);
    v.freq.setValueAtTime(hz, t);
    v.freq.exponentialRampToValueAtTime(endHz, t + duration);
    v.level.setValueAtTime(0, t);
    v.level.linearRampToValueAtTime(level, t + attack);
    v.level.exponentialRampToValueAtTime(level * 0.002, t + duration);
    v.stop(t + duration + 0.005);
  }

  // Reuse a single voice per sustained layer regardless of pointer event rate.
  bed(name, hz, q, level, release = 0.045, bus = this.bus) {
    const t = this.ctx.currentTime;
    let v = this.beds[name];
    if (!v) {
      if (level < 0.0001) return;
      v = this.beds[name] = this.voice(
        hz,
        q,
        t,
        name,
        name === "grit" ? this.strip : this.noise,
        bus,
      );
    }
    if (level === 0) {
      if (v.quiet === undefined) v.quiet = t;
      if (t - v.quiet > 0.32) {
        v.stop(t);
        delete this.beds[name];
        return;
      }
    } else v.quiet = undefined;
    if (name === "grit")
      v.src.playbackRate.setTargetAtTime(hz / 3200, t, 0.012);
    v.freq.setTargetAtTime(hz, t, 0.023);
    v.level.setTargetAtTime(level, t, release);
  }

  // Brief dry brush as the shaft slides free of its support.
  pickUp(point) {
    const t = this.ctx.currentTime;
    const pitch = 0.93 + 0.14 * this.random();
    this.contact.place(point);
    const bus = this.contact.input;
    this.burst(t, 930 * pitch, 800, 5, 0.085, 0.002, 0.045, bus);
    this.burst(t, 1900 * pitch, 3100, 1.5, 0.045, 0.009, 0.074, bus);
  }

  // Excite the surface and a shorter, brighter mode of the splint at
  // contact. A rebound can be shorter than a single animation frame.
  land({ point, card, speed, rebound, delay, mass }) {
    const t = this.ctx.currentTime;
    this.contact.place(point);
    const level = clamp(speed / 34) * (0.22 + 0.78 * mass);
    const pitch = 0.96 + 0.08 * this.random();
    const tap = (when, gain) => {
      const bus = this.contact.input;
      const body = (card ? 620 : 910) * pitch;
      this.burst(
        when,
        body,
        body * 0.97,
        card ? 3 : 8,
        gain * 0.25,
        0.0007,
        card ? 0.045 : 0.074,
        bus,
      );
      this.burst(
        when,
        3400 * pitch,
        2150,
        2.1,
        gain * (card ? 0.048 : 0.092),
        0.0004,
        0.024,
        bus,
      );
    };
    tap(t, level);
    if (level * rebound > 0.06) tap(t + delay, level * rebound);
  }

  scrape(passes) {
    const t = this.ctx.currentTime;
    const scratch = (...args) => this.burst(...args, this.paper.input);
    const { hits, span, grip, force, bite } = scrapeResponse(passes);
    if (t - this.lastStroke > 0.09) {
      scratch(t, 850, 690, 5, 0.19 * grip, 0.001, 0.048);
      scratch(t, 3100 * bite, 2400, 2, 0.075 * grip * bite, 0.0006, 0.024);
      scratch(t, 1320, 740, 7, 0.35 * force, 0.001, 0.045);
    }
    this.lastStroke = t;
    this.bed(
      "grit",
      1200 + 3400 * force * bite,
      0.92,
      0.32 * force * bite,
      0.007,
      this.paper.input,
    );
    this.bed(
      "box",
      530 + force * 240,
      3.3,
      0.34 * force,
      0.009,
      this.paper.input,
    );
    for (const hit of hits) {
      scratch(t + hit.time, hit.hz, 1600 * bite, 1.6, hit.level, 0.0004, 0.012);
      if (hit.level > 0.19)
        scratch(
          t + hit.time + 0.0005,
          1100 + hit.hz * 0.16,
          820,
          4,
          hit.level * 0.85,
          0.0006,
          0.018,
        );
    }
    return span;
  }

  ignite(force = 0.6, contact = 0) {
    const t = this.ctx.currentTime + Math.max(0.009, contact);
    const pitch = 0.82 + 0.24 * force + 0.1 * this.random();
    this.burst(t, 920 + 470 * force, 390, 5, 0.28 + 0.15 * force, 0.001, 0.058);
    this.burst(t, 5100, 2400, 1.4, 0.26, 0.002, 0.095);
    this.burst(t + 0.008, 1600 * pitch, 360, 0.82, 0.37, 0.029, 0.21);
  }

  // No striker scrape here. A fresh coating fizzes and opens up,
  // while an ember returning to flame gives a softer, shorter puff.
  catchFlame(relit) {
    const t = this.ctx.currentTime + 0.008;
    this.burst(
      t,
      1350,
      380,
      0.86,
      relit ? 0.12 : 0.24,
      0.031,
      relit ? 0.19 : 0.38,
    );
    if (!relit) {
      this.burst(t + 0.012, 4300, 1650, 1.35, 0.083, 0.023, 0.24);
    }
  }

  snap(t, level) {
    const pitch = 2700 + this.random() * 4400;
    this.burst(
      t,
      pitch,
      pitch * 0.75,
      2.1,
      level,
      0.0003,
      0.006 + this.random() * 0.012,
    );
    this.burst(t + 0.001, 1350, 1040, 4, level * 0.75, 0.0007, 0.022);
  }

  // A short dry edge and a softer resonance in the wood. Longer
  // fissures excite a lower, slightly longer response.
  split(point, { size, energy }) {
    this.wood.place(point);
    const t = this.ctx.currentTime;
    const pitch = 6500 - size * 3200;
    const level = 0.025 + 0.098 * energy;
    this.burst(
      t,
      pitch,
      pitch * 0.68,
      1.8,
      level,
      0.0003,
      0.005 + 0.007 * size,
      this.wood.input,
    );
    this.burst(
      t + 0.0007,
      1860 - 880 * size,
      790,
      3.5,
      level * (0.5 + 0.5 * size),
      0.0006,
      0.011 + 0.016 * size,
      this.wood.input,
    );
  }

  // Only some freshly charred sections of cotton give a tiny tick.
  // A settled wick makes no continuous sound, even after a relight.
  wickTick(point) {
    if (this.random() > 0.32) return;
    this.wick.place(point);
    const t = this.ctx.currentTime;
    const hz = 3200 + this.random() * 1400;
    const level = 0.009 + 0.012 * this.random();
    this.burst(t, hz, hz * 0.61, 2.7, level, 0.0003, 0.009, this.wick.input);
  }

  wickSound(lit, point, strength = 0.84) {
    this.wick.place(point);
    const t = this.ctx.currentTime;
    if (lit) {
      this.burst(t, 2200, 760, 1.5, 0.022, 0.02, 0.14, this.wick.input);
      this.burst(
        t + 0.042,
        3600,
        2300,
        2,
        0.043,
        0.0004,
        0.015,
        this.wick.input,
      );
    } else {
      const attack = 0.042 - 0.025 * strength;
      this.burst(
        t,
        540 + 400 * strength,
        290,
        0.94,
        0.19 * strength,
        attack,
        0.32,
        this.wick.input,
      );
      this.burst(
        t,
        3100,
        1700,
        1,
        0.058 * strength ** 2,
        attack * 0.6,
        0.24,
        this.wick.input,
      );
    }
  }

  valve(previous, next, point) {
    this.bowl.place(point);
    const t = this.ctx.currentTime;
    const out = this.bowl.input;
    const pitch = 0.96 + 0.08 * this.random();
    // A short detent and the quieter ring of the brass. The catch only
    // occurs on opening from rest, never on unmute or a change of level.
    this.burst(t, 3450 * pitch, 2700, 3.8, 0.18, 0.0004, 0.013, out);
    this.burst(
      t + 0.006,
      1120 * pitch,
      1070 * pitch,
      14,
      0.27,
      0.0006,
      0.06,
      out,
    );
    if (!previous && next) {
      this.burst(t + 0.022, 4900, 2400, 2.3, 0.12, 0.0005, 0.018, out);
      this.burst(t + 0.036, 605, 182, 1.8, 0.32, 0.017, 0.23, out);
    } else if (next > previous) {
      this.burst(
        t + 0.024,
        420,
        next === 3 ? 118 : 208,
        2.3,
        0.11 * next,
        0.044,
        0.29,
        out,
      );
    }
  }

  // Sparse splits in the thin wood above the burner can still sound
  // after its valve closes. Use the same lateral position as the jet.
  charTick(point) {
    if (this.random() > 0.23) return;
    this.bowl.place(point);
    const t = this.ctx.currentTime;
    const pitch = 2800 + 2200 * this.random();
    this.burst(
      t,
      pitch,
      1750,
      2.3,
      0.08 + 0.05 * this.random(),
      0.0005,
      0.014,
      this.bowl.input,
    );
    this.burst(t + 0.001, 1150, 640, 4, 0.09, 0.001, 0.034, this.bowl.input);
  }

  torch({ jet, roar, thrust, ticks }, point) {
    if (
      !jet.power &&
      !roar.power &&
      !this.beds.roar &&
      !this.beds.jet &&
      !this.beds.thrust
    )
      return;
    this.bowl.place(point);
    const out = this.bowl.input;
    this.bed("roar", roar.tone(140), 2.2, roar.level(ticks), 0.023, out);
    this.bed("jet", jet.tone(690), 4.7, jet.level(ticks), 0.011, out);
    this.bed("thrust", thrust.tone(540), 1.65, thrust.level(ticks), 0.032, out);
  }

  // The fading puff stays at the wood that just went out. The steady
  // burn can already be moving toward the opposite side of the match.
  extinguish(point, wind) {
    const t = this.ctx.currentTime;
    this.puff.place(point);
    const gust = clamp((wind - 5) / 14);
    if (gust > 0) {
      this.burst(t, 920, 225, 0.95, 0.24 * gust, 0.026, 0.255, this.puff.input);
      this.burst(t, 2900, 790, 0.9, 0.068 * gust, 0.008, 0.16, this.puff.input);
    }
    this.burst(t, 4600, 2700, 1.35, 0.022, 0.025, 0.39, this.puff.input);
  }

  // Track the identity of the burning region through splits, mergers
  // and the loss of either end. Reuse paths only after both voices have
  // faded out so the last sound stays where its flame disappeared.
  burns({ fires, ticks }, locate) {
    for (const [fire, band] of fires) {
      let lane = this.lanes.find((v) => v.fire === fire);
      if (!lane) {
        lane = this.lanes.find((v) => !v.fire);
        if (!lane) {
          const i = this.lanes.length;
          lane = {
            path: new CloseSource(this.ctx, this.stereo),
            body: "flame" + i,
            hiss: "fizz" + i,
          };
          this.lanes.push(lane);
        }
        lane.fire = fire;
        lane.path.point = null;
      }
      lane.path.place(locate(fire));
      const gain = band.level(ticks);
      const body = band.tone(345);
      const hiss = band.highTone(3600);
      this.bed(lane.body, body, 1.45, 0.044 * gain, 0.022, lane.path.input);
      this.bed(lane.hiss, hiss, 2.2, 0.013 * gain ** 2, 0.018, lane.path.input);
    }
    for (const lane of this.lanes) {
      if (!lane.fire || fires.has(lane.fire)) continue;
      this.bed(lane.body, 345, 0.85, 0, 0.045);
      this.bed(lane.hiss, 3600, 1.2, 0, 0.028);
      if (!this.beds[lane.body] && !this.beds[lane.hiss]) lane.fire = null;
    }
  }

  update(frame, locate) {
    const t = this.ctx.currentTime;
    if ((this.beds.grit || this.beds.box) && t - this.lastStroke > 0.03) {
      this.bed("grit", 1900, 1, 0, 0.012);
      this.bed("box", 540, 3, 0, 0.014);
      this.lastStroke = -1;
    }
    const { air, flare, ticks } = frame;
    this.bed("air", air.tone(260), 1.2, 0.065 * air.level(ticks), 0.032);
    this.burns(frame, locate);
    const rush = flare.level(ticks);
    this.bed("rush", flare.tone(235), 1.35, 0.17 * rush, 0.029);
    this.bed("coating", flare.highTone(2800), 1.4, 0.025 * rush, 0.021);
  }
}
if (typeof module !== "undefined")
  module.exports = {
    roomPaths,
    SoundFrame,
    fireResponse,
    torchResponse,
    scrapeResponse,
    soundNoise,
    noisePair,
    noiseFold,
  };
