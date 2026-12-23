import booth from '../local_host/booth.cjs';
// Cloudflare Worker + Per-Room Regional Durable Object low-latency server for SkyRally
// - Aerodynamic badminton physics engine (closed-form exponential drag + gravity ODE, zero stamina/fatigue)
// - Per-room regional DO + WebRTC P2P signaling relay & seamless fallback

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const mix = (a, b, u) => a + (b - a) * u;
const rand = (a, b) => a + (b - a) * Math.random();
const r2 = (v) => Math.round(v * 100) / 100;
const r3 = (v) => Math.round(v * 1000) / 1000;

const G = 12.6;
const NET_H = 1.66;
const SHOT_AERO = {
  smash:       { k: 3.15, baseT: 0.233, perM: 0.0211, netClear: 1.65, contactH: 1.38 },
  drop:        { k: 2.35, baseT: 0.34, perM: 0.030, netClear: 1.72, contactH: 1.48 },
  clear:       { k: 1.88, baseT: 0.68, perM: 0.042, netClear: 4.45, contactH: 1.68 },
  lunge:       { k: 2.02, baseT: 0.58, perM: 0.042, netClear: 3.25, contactH: 1.62 },
  serve:       { k: 1.82, baseT: 0.88, perM: 0.034, netClear: 3.85, contactH: 1.65 },
  serve_short: { k: 2.25, baseT: 0.36, perM: 0.032, netClear: 1.72, contactH: 1.46 }
};

const VALID_HINTS = new Set(['apac', 'wnam', 'enam', 'weur', 'eeur', 'oc', 'sam', 'afr', 'me']);

function pickLocationHint(cf, requested) {
  if (requested && VALID_HINTS.has(requested)) return requested;
  if (!cf) return 'apac';
  const c = cf.continent;
  if (c === 'AS') return 'apac';
  if (c === 'OC') return 'oc';
  if (c === 'EU' || c === 'AF') return Number(cf.longitude) > 15 ? 'eeur' : 'weur';
  if (c === 'NA') return Number(cf.longitude) < -95 ? 'wnam' : 'enam';
  if (c === 'SA') return 'sam';
  return 'apac';
}

function createSeries({ target, bestOf } = {}) {
  return {
    target: [7, 15, 21].includes(target) ? target : 7,
    bestOf: bestOf === 3 ? 3 : 1,
    wins: [0, 0],
    results: []
  };
}
function recordSeries(series, score) {
  const winner = score.indexOf(series.target);
  if (winner < 0) return false;
  series.results.push([...score]);
  series.wins[winner]++;
  return true;
}
function completeSeries(series) { return series.wins.some((n) => n * 2 > series.bestOf); }

function evalAtTime(f, t) {
  const k = f.k, em = (1 - Math.exp(-k * t)) / k, gOverK = f.g / k;
  return {
    x: f.origin.x + f.vx0 * em,
    y: Math.max(0.03, f.origin.y + (f.vy0 + gOverK) * em - gOverK * t),
    z: f.origin.z + f.vz0 * em
  };
}
function sample(f, u) { return evalAtTime(f, clamp(u, 0, 1) * f.duration); }

function solveFlight(a, b, kind, by, pace = 1, sweet = false, od = false) {
  const spec = SHOT_AERO[kind] || SHOT_AERO.clear;
  const dist = Math.hypot(a.x - b.x, a.z - b.z);
  const k = spec.k;
  const g = sweet && kind !== 'serve' && kind !== 'serve_short' ? G * 1.18 : G;
  let duration = clamp((spec.baseT + dist * spec.perM) * pace, 0.24, 4.2);
  let vx0 = 0, vy0 = 0, vz0 = 0, tNet = duration * 0.4;
  for (let iter = 0; iter < 18; iter++) {
    const E = (1 - Math.exp(-k * duration)) / k;
    vx0 = (b.x - a.x) / E;
    vz0 = (b.z - a.z) / E;
    vy0 = (b.y - a.y + (g / k) * duration) / E - g / k;
    const ratio = (-a.z * k) / (vz0 || 1e-6);
    if (ratio > 0 && ratio < 0.999) {
      tNet = -Math.log(1 - ratio) / k;
      const emNet = (1 - Math.exp(-k * tNet)) / k;
      const yNet = a.y + (vy0 + g / k) * emNet - (g / k) * tNet;
      const reqNet = sweet && kind === 'smash' ? NET_H - 0.04 : spec.netClear;
      if (yNet >= reqNet) break;
      duration += 0.055;
    } else break;
  }
  if (od) {
    duration = Math.min(4.8, duration / 0.3);
    const E = (1 - Math.exp(-k * duration)) / k;
    vx0 = (b.x - a.x) / E;
    vz0 = (b.z - a.z) / E;
    vy0 = (b.y - a.y + (g / k) * duration) / E - g / k;
  }
  const f = {
    origin: { x: a.x, y: a.y, z: a.z },
    dest: { x: b.x, y: b.y, z: b.z },
    k, g, vx0, vy0, vz0,
    age: 0, by, kind, duration
  };
  const tStart = clamp(tNet + 0.03, 0.05, duration * 0.85), tEnd = duration * 0.97;
  let bestT = mix(tStart, tEnd, 0.58), bestErr = 1e9;
  for (let i = 0; i <= 28; i++) {
    const t = mix(tStart, tEnd, i / 28);
    const pos = evalAtTime(f, t);
    const vy = (vy0 + g / k) * Math.exp(-k * t) - g / k;
    const err = Math.abs(pos.y - spec.contactH) + (vy > 0 ? 0.6 : 0);
    if (err < bestErr) { bestErr = err; bestT = t; }
  }
  f.hit = bestT;
  f.contact = evalAtTime(f, bestT);
  return f;
}

const STROKE_COST = {
  smash:       { cost: 30, rest: 0.95 },
  smash_lunge: { cost: 20, rest: 0.85 },
  lunge:       { cost: 20, rest: 0.75 },
  clear:       { cost: 2.0, rest: 0.25 },
  drop:        { cost: 1.2, rest: 0.18 },
  serve:       { cost: 0.5, rest: 0.08 },
  serve_short: { cost: 0.5, rest: 0.08 }
};

const fatigue = (p) => clamp((45 - (p.stamina ?? 100)) / 45, 0, 1);
const lactate = (p) => clamp(-(p.stamina ?? 100) / 50, 0, 1);

function recover(p, dt, moving = false) {
  const wait = Math.min(p.rest || 0, dt);
  p.rest = Math.max(0, (p.rest || 0) - wait);
  if (!moving) p.stamina = Math.min(100, (p.stamina ?? 100) + 4.5 * (dt - wait));
}

function strike(p, a, b, kind, by, pace = 1, behind = false, charge = 0, timingMul = 1, smashDive = false) {
  const isLunge = kind === 'lunge';
  const ch = kind === 'smash' ? clamp(charge || 0, 0, 1) : 0;
  const absZ = Math.abs(a.z);
  const isServe = kind === 'serve' || kind === 'serve_short';
  const sweet = !isServe && absZ >= 1.9 && absZ <= 3.8;
  const fat = fatigue(p), overdraft = (p.stamina ?? 100) < 0;
  let power = (kind === 'smash' ? (1 + 0.40 * ch) * (1 - 0.10 * fat) : isLunge ? 0.82 : 1) * timingMul;
  if (behind && kind === 'smash') power *= 0.74;
  if (behind && kind === 'clear') power *= 0.88;
  const effPace = (pace / Math.max(0.68, power)) * (isLunge ? 1.12 : behind ? 1.08 : 1) * (sweet ? 0.84 : 1);
  if (!isServe && overdraft) power *= 0.3;
  const flight = solveFlight(a, b, kind, by, effPace, sweet, !isServe && overdraft);
  flight.power = power;
  flight.charge = ch;
  flight.sweet = sweet;
  const sc = STROKE_COST[isLunge && smashDive ? 'smash_lunge' : kind] || STROKE_COST.clear;
  p.stamina = Math.max(-50, (p.stamina ?? 100) - sc.cost);
  p.rest = Math.max(p.rest || 0, sc.rest);
  p.smashCharge = kind === 'smash' ? ch : 0;
  if (isLunge) { p.lunge = smashDive ? 1.25 : 1; p.lungeSlow = smashDive ? 0.72 : 0.52; }
  return flight;
}

function autoStroke(p, height, reach, rally) {
  if (reach > 0.90) return 'lunge';
  if ((p.stamina ?? 100) >= 25 && height > 2.05 && reach < 0.82 && rally > 1) return 'smash';
  return rally % 6 === 3 ? 'drop' : 'clear';
}

function move(p, a, x, z, speed, dt) {
  p.brake = Math.max(0, (p.brake || 0) - dt);
  p.lungeSlow = Math.max(0, (p.lungeSlow || 0) - dt);
  p.lunge = Math.max(0, (p.lunge || 0) - dt * 2.1);
  p.whiffCd = Math.max(0, (p.whiffCd || 0) - dt);
  if ((p.airborne || 0) > 0) {
    p.airborne = Math.max(0, p.airborne - dt);
    const airDrag = Math.exp(-dt * 0.95);
    p.vx = (p.vx || 0) * airDrag;
    p.vz = (p.vz || 0) * airDrag;
    a.x = clamp(a.x + p.vx * dt, -3.55, 3.55);
    a.z = p.s * clamp(a.z * p.s + p.vz * p.s * dt, 0.70, 8.10);
    p.speed = Math.hypot(p.vx, p.vz);
    if (p.airborne === 0) { p.brake = Math.max(p.brake, 0.12); p.vx *= 0.65; p.vz *= 0.65; }
    return;
  }
  const fat = fatigue(p), lac = lactate(p);
  const curSpd = Math.hypot(p.vx || 0, p.vz || 0);
  const d = Math.hypot(x, z);
  if (speed > 0 && curSpd > 3.2 && d > 0.01) {
    const dot = (p.vx * x + p.vz * z) / (curSpd * d);
    if (dot < -0.45) { p.brake = Math.max(p.brake, 0.14); p.vx *= 0.90; p.vz *= 0.90; }
  }
  let effSpeed = speed * 0.80 * (1 - 0.24 * fat - 0.17 * lac);
  if (p.brake > 0) effSpeed *= 0.76;
  if (p.lungeSlow > 0) effSpeed *= 0.52;
  const accelRate = Math.max(12, (p.brake > 0 ? 20 : 28) - 9 * fat - 6 * lac);
  const k = d === 0 ? 0 : Math.min(effSpeed / d, 1 / dt);
  const l = 1 - Math.exp(-dt * accelRate);
  p.vx = mix(p.vx || 0, x * k, l);
  p.vz = mix(p.vz || 0, z * k, l);
  const ox = a.x, oz = a.z;
  a.x = clamp(a.x + p.vx * dt, -3.55, 3.55);
  a.z = p.s * clamp(a.z * p.s + p.vz * p.s * dt, 0.70, 8.10);
  if (speed > 0) recover(p, dt, Math.hypot(a.x - ox, a.z - oz) > 0.2 * dt);
  p.speed = Math.hypot(p.vx, p.vz);
  p.step += dt * p.speed * 3.88;
}

function finishPoint(p) {
  p.stamina = 100;
  p.rest = 0; p.brake = 0; p.lungeSlow = 0; p.lunge = 0; p.airborne = 0; p.smashCharge = 0; p.whiffCd = 0; p.sw = null;
}

const idleInput = () => ({ x: 0, z: 0, stroke: '', assist: false, queued: '', buffer: 0, manual: 0, charge: 0 });
const STROKES = ['auto', 'smash', 'drop', 'clear'];

class Match {
  constructor(first = 0, options) {
    this.series = createSeries(options);
    this.score = [0, 0];
    this.first = this.server = first;
    this.best = this.shot = 0;
    this.paused = false;
    this.resetPoint();
  }
  hydrate(s) {
    if (!s || typeof s !== 'object') return;
    if (s.series) this.series = { target: s.series.target, bestOf: s.series.bestOf, wins: [...s.series.wins], results: s.series.results.map((x) => [...x]) };
    if (Array.isArray(s.score) && s.score.length === 2) this.score = [...s.score];
    if (typeof s.server === 'number') this.server = s.server;
    if (typeof s.best === 'number') this.best = s.best;
    if (typeof s.shot === 'number') this.shot = s.shot;
    if (typeof s.rally === 'number') this.rally = s.rally;
    this.paused = Boolean(s.paused);
    this.phase = s.phase || 'ready';
    this.ready = Array.isArray(s.ready) ? [...s.ready] : [false, false];
    this.resume = Array.isArray(s.resume) ? [...s.resume] : [false, false];
    this.inputs = [idleInput(), idleInput()];
    if (Array.isArray(s.players) && s.players.length === 2) {
      this.players = s.players.map((p) => ({
        s: p.s, stamina: p.stamina ?? 100, rest: 0,
        x: p.x, z: p.z, vx: p.vx || 0, vz: p.vz || 0, speed: p.speed || 0, step: p.step || 0,
        swing: p.swing || 0, smash: Boolean(p.smash), side: p.side || 1,
        brake: 0, lunge: p.lunge || 0, lungeSlow: 0, airborne: 0, charge: p.charge || 0, smashCharge: p.smashCharge || 0, whiffCd: 0, sw: null,
        contact: p.contact ? { ...p.contact } : null
      }));
    }
    if (s.ball) this.ball = { ...s.ball };
    this.flight = s.flight ? { ...s.flight, origin: { ...s.flight.origin }, dest: { ...s.flight.dest }, contact: { ...s.flight.contact } } : null;
    this.votes=[!!s.votes?.[0],!!s.votes?.[1]]; if(this.phase==='between')this.delay=s.delay??1.2;
  }
  resetPoint() {
    this.phase = 'ready';
    this.ready = [false, false];
    this.inputs = [idleInput(), idleInput()];
    this.rally = 0;
    this.flight = null;
    const dir = this.score[this.server] % 2 ? -1 : 1;
    this.players = [1, -1].map((s, idx) => ({
      s, stamina: this.players?.[idx]?.stamina ?? 100, rest: 0,
      x: s * dir * 1.06, z: s * 4.27, vx: 0, vz: 0, speed: 0, step: 0,
      swing: 0, smash: false, side: 1, contact: null, brake: 0, lunge: 0, lungeSlow: 0, airborne: 0, charge: 0, smashCharge: 0, whiffCd: 0, sw: null
    }));
    const p = this.players[this.server];
    this.ball = { x: p.x - p.s * 0.62, y: 1.175, z: p.z - p.s * 0.5 };
  }
  suspend() {
    if (this.phase === 'end') return;
    this.paused = true;
    this.resume = [false, false];
    this.inputs = [idleInput(), idleInput()];
  }
  command(i, m) {
    if (this.phase==='between' && this.score.includes(this.series.target) && !this.paused) {
      if(m.type==='skip' && m.game===this.series.results.length){
        this.votes[i]=true;
        if(this.votes.every(Boolean))this.delay=0;
        return true;
      }
      return false;
    }
    if (this.paused) {
      if (m.type === 'resume') {
        this.resume[i] = true;
        if (this.resume.every(Boolean)) this.paused = false;
      }
      return true;
    }
    if (m.type === 'pause' && this.phase !== 'end') { this.suspend(); return true; }
    if (this.phase === 'end' && m.type === 'again') {
      this.ready[i] = true;
      if (this.ready.every(Boolean)) Object.assign(this, new Match(1 - this.first, this.series));
      return true;
    }
    if (m.type === 'ready' && this.phase === 'ready') {
      this.ready[i] = true;
      if (i === this.server) this.serveKind = m.serve === 'short' ? 'serve_short' : 'serve';
      if (this.ready.every(Boolean)) this.hit(this.server, this.serveKind || 'serve');
      return true;
    }
    if (m.type !== 'input' || !['ready', 'play'].includes(this.phase)) return false;
    const a = this.inputs[i];
    const nx = [-1, 1].includes(m.x) ? m.x : 0;
    const nz = [-1, 1].includes(m.z) ? m.z : 0;
    const nassist = m.assist === true;
    const nstroke = STROKES.includes(m.stroke) ? m.stroke : '';
    const ncharging = m.charging === true && !m.tap;
    const changed = nx !== a.x || nz !== a.z || nassist !== a.assist || nstroke !== a.stroke || ncharging !== Boolean(a.charging) || Boolean(m.tap);
    a.x = nx; a.z = nz; a.assist = nassist; a.stroke = nstroke; a.charging = ncharging;
    const pl = this.players[i];
    if (!ncharging) pl.charge = 0;
    else if (typeof m.charge === 'number' && m.charge > (pl.charge || 0)) pl.charge = clamp(m.charge, 0, 1);
    if (m.tap && a.stroke && this.phase === 'play') {
      const p = this.players[i];
      if ((p.whiffCd || 0) <= 0 && (!p.sw || p.sw.hit)) {
        const isSmash = a.stroke === 'smash';
        const ch = isSmash ? clamp(Number(m.charge) || 0, 0, 1) : 0;
        p.smash = isSmash; p.smashCharge = ch; p.swing = 1;
        if (isSmash && ch >= 1) {
          p.airborne = 0.58;
          p.sw = { kind: 'smash', charge: 1, elapsed: 0, lead: 0.10, dur: 0.42, hit: false };
        } else {
          p.sw = { kind: a.stroke, charge: 0, elapsed: 0, lead: 0.015, dur: 0.20, hit: false };
        }
      }
    }
    return changed;
  }
  hit(i, kind, behind = false, timingMul = 1, smashDive = false) {
    const p = this.players[i], q = this.players[1 - i], a = this.inputs[i], s = p.s;
    const serve = kind === 'serve' || kind === 'serve_short', shortServe = kind === 'serve_short', hard = kind === 'smash', lunge = kind === 'lunge';
    const wide = this.rally >= 5 && Math.random() < 0.63;
    let x = serve
      ? -Math.sign(p.x) * rand(shortServe ? 0.65 : 0.95, shortServe ? 1.55 : 1.95)
      : a.x ? s * a.x * 2.82
      : wide ? -Math.sign(q.x || s) * rand(2.35, 2.92)
      : clamp(-q.x * 1.23 + rand(-1.05, 1.05), -2.85, 2.85);
    if (lunge) x = clamp(x * 0.65 + rand(-0.5, 0.5), -2.45, 2.45);
    const d = shortServe ? rand(2.05, 2.75) : serve ? rand(5.1, 6.8) : lunge ? rand(2.6, 4.1) : kind === 'drop' ? rand(1.15, 2.15) : hard ? rand(3.9, 6.2) : behind ? rand(3.1, 4.5) : rand(6.35, 7.68);
    const z = -s * clamp(d + (serve || lunge || behind ? 0 : a.z * 0.42), 0.95, 7.75);
    this.flight = strike(p, this.ball, { x, y: 0.05, z }, kind, i, 1.0, behind, a.charge || 0, timingMul, smashDive);
    if (smashDive) {
      p.x = clamp(mix(p.x, this.ball.x, 0.62), -3.55, 3.55);
      p.z = s * clamp(mix(p.z * s, this.ball.z * s, 0.52), 0.70, 8.10);
    }
    this.phase = 'play';
    p.smash = hard;
    p.swing = 1;
    p.side = Math.sign((this.ball.x - p.x) * s || 1);
    p.contact = { x: this.ball.x, y: this.ball.y, z: this.ball.z };
    a.queued = ''; a.buffer = 0; a.charge = 0; a.manual = 0.075;
    this.shot++;
    if (!serve) this.rally++;
    this.best = Math.max(this.best, this.rally);
  }
  step(dt) {
    if (this.paused || this.phase === 'ready' || this.phase === 'end') return;
    for (const p of this.players) p.swing = Math.max(0, p.swing - dt * (p.smash ? (1.85 - 0.65 * (p.smashCharge || 0)) : 2.84));
    if (this.phase === 'between') {
      this.delay -= dt;
      for (const p of this.players) move(p, p, 0, 0, 0, dt);
      if (this.delay <= 0) {
        if (completeSeries(this.series)) { this.phase = 'end'; this.ready = [false, false]; }
        else {
          if (this.score[this.server] === this.series.target) this.score = [0, 0];
          this.resetPoint();
        }
      }
      return;
    }
    const f = this.flight;
    f.age = Math.min(f.age + dt, f.duration);
    this.ball = sample(f, f.age / f.duration);
    if (f.age >= f.duration) {
      this.players.forEach(finishPoint);
      this.server = f.by;
      this.score[f.by]++;
      this.phase = 'between';
      recordSeries(this.series, this.score);
      this.votes=[false,false]; this.delay=this.score.includes(this.series.target)?14:1.55;
      return;
    }
    for (let i = 0; i < 2; i++) {
      const p = this.players[i], a = this.inputs[i], s = p.s;
      let x = a.x * s, z = a.z * s;
      if (x || z) a.manual = 0.085;
      a.manual -= dt;
      a.buffer -= dt;
      if (a.buffer <= 0) a.queued = '';
      const assist = (a.assist || a.queued === 'auto') && a.manual <= 0;
      if (assist) {
        x = f.by === i ? -p.x : f.contact.x - p.x - s * 0.48;
        z = f.by === i ? s * 4.15 - p.z : f.contact.z - p.z + s * 0.41;
      }
      move(p, p, x, z, assist ? (f.kind === 'smash' ? 4.2 : 5.1) : 7.15, dt);
      if (a.charging) p.charge = Math.min(1, (p.charge || 0) + dt / 0.36);
      else p.charge = 0;
    }
    for (let k = 0; k < 2; k++) {
      const pl = this.players[k];
      if (pl.sw) {
        pl.sw.elapsed += dt;
        if (pl.sw.elapsed >= pl.sw.dur) {
          if (!pl.sw.hit) pl.whiffCd = 0.16;
          pl.sw = null;
        }
      }
    }
    const i = 1 - f.by, p = this.players[i], b = this.ball, sw = p.sw;
    if (!sw || sw.hit || sw.elapsed < sw.lead || sw.elapsed > sw.dur) return;
    const isSmashSw = sw.kind === 'smash';
    const vsSmash = f.kind === 'smash';
    const canDive = vsSmash && (p.stamina ?? 100) > 20 && !isSmashSw;
    const lac = lactate(p);
    const maxReach = (canDive ? 3.85 : vsSmash && !isSmashSw ? 1.75 : isSmashSw ? 1.34 : sw.kind === 'auto' ? 1.36 : 1.48) * (1 - 0.12 * lac);
    const yMax = isSmashSw ? 3.35 : 2.85, yMin = isSmashSw ? 1.32 : 0.20;
    if (b.z * p.s < 0.25 || b.y > yMax || b.y < yMin) return;
    const reach = Math.hypot(b.x - p.x, b.z - p.z + p.s * 0.29);
    if (reach > maxReach) return;
    sw.hit = true;
    const mid = (sw.lead + sw.dur) * 0.5, half = (sw.dur - sw.lead) * 0.5;
    const timingMul = Math.abs(sw.elapsed - mid) / Math.max(0.01, half) <= 0.52 ? 1.04 : 0.88;
    const behind = (b.z - p.z) * p.s > 0.26;
    const lungeT = 1.28 * (1 - 0.10 * lac);
    const smashDive = canDive && reach > lungeT;
    let kind = reach > lungeT && !isSmashSw ? 'lunge' : (sw.kind === 'auto' ? autoStroke(p, b.y, reach, this.rally) : sw.kind);
    if (kind === 'smash' && b.y < 1.42) kind = 'clear';
    this.inputs[i].charge = sw.charge;
    this.hit(i, kind, behind, timingMul, smashDive);
  }
  snapshot() {
    const f = this.flight;
    return {
      series: this.series,
      phase: this.phase, delay:this.delay, votes:this.votes,
      players: this.players.map((p) => ({
        s: p.s, stamina: r2(p.stamina ?? 100), x: r2(p.x), z: r2(p.z), vx: r2(p.vx), vz: r2(p.vz),
        speed: r2(p.speed), step: r2(p.step), swing: r2(p.swing),
        smash: p.smash, side: p.side, lunge: r2(p.lunge || 0), charge: r2(p.charge || 0), smashCharge: r2(p.smashCharge || 0),
        jumpT:p.airborne>0?1-p.airborne/.58:0, contact: p.contact ? { x: r2(p.contact.x), y: r2(p.contact.y), z: r2(p.contact.z) } : null
      })),
      score: this.score,
      server: this.server,
      ball: { x: r2(this.ball.x), y: r2(this.ball.y), z: r2(this.ball.z) },
      flight: f ? {
        origin: { x: r3(f.origin.x), y: r3(f.origin.y), z: r3(f.origin.z) },
        dest: { x: r3(f.dest.x), y: r3(f.dest.y), z: r3(f.dest.z) },
        contact: { x: r3(f.contact.x), y: r3(f.contact.y), z: r3(f.contact.z) },
        k: f.k, g: r2(f.g), vx0: r3(f.vx0), vy0: r3(f.vy0), vz0: r3(f.vz0),
        age: r3(f.age), power: r2(f.power ?? 1),
        sweet:f.sweet,by: f.by, kind: f.kind, duration: r3(f.duration), hit: r3(f.hit)
      } : null,
      rally: this.rally,
      best: this.best,
      shot: this.shot,
      paused: this.paused,
      ready: this.ready,
      resume: this.resume
    };
  }
}

const GRACE_MS = 30000;
const STEADY_BROADCAST_MS = 33;

export class MatchRoom {
  constructor(state) {
    this.state = state;
    this.rooms = new Map();
    this.timer = null;
    this.lastTime = 0;
  }
  sendRaw(ws, str) { try { if (ws && ws.readyState === 1) ws.send(str); } catch {} }
  send(ws, obj) { this.sendRaw(ws, JSON.stringify(obj)); }
  broadcastStatus(r) {
    const present = r.seats.map((s) => Boolean(s && s.ws));
    const phase = present.every(Boolean) ? 'paired' : r.seats.some((s) => s && !s.ws) ? 'lost' : 'waiting';
    const payload = JSON.stringify({ type: 'status', phase, names:r.seats.map(s=>s?.name||'') });
    for (const s of r.seats) this.sendRaw(s?.ws, payload);
    booth(r).each(payload);booth(r).count();
    if (phase === 'paired') { this.publish(r); this.ensureLoop(); }
  }
  publish(r) {
    r.lastPub = Date.now();
    const state={ type:'state', ...r.game.snapshot() };
    const payload=JSON.stringify(state);
    for (const s of r.seats) this.sendRaw(s?.ws, payload);
    booth(r).publish(state);
  }
  freeSeat(r, i) {
    r.seats[i] = null; booth(r).reset();
    if (!r.seats.some(Boolean)) { booth(r).close();
      this.rooms.delete(r.code);
      if (this.rooms.size === 0) this.stopLoop();
      return;
    }
    r.game = new Match(r.seats[0] ? 0 : 1, r.game.series);
    r.p2p = false;
    this.broadcastStatus(r);
  }
  ensureLoop() {
    if (this.timer !== null) return;
    this.lastTime = Date.now();
    this.timer = setInterval(() => {
      const now = Date.now();
      const dt = Math.min(0.08, (now - this.lastTime) / 1000);
      this.lastTime = now;
      for (const r of this.rooms.values()) {
        for (let i = 0; i < 2; i++) {
          const s = r.seats[i];
          if (s && !s.ws && s.expires && now > s.expires) this.freeSeat(r, i);
        }
        if (!this.rooms.has(r.code) || r.p2p) continue;
        const g = r.game;
        if (!r.seats.every((s) => s && s.ws) || g.paused || g.phase === 'ready' || g.phase === 'end') continue;
        const prevPhase = g.phase, prevShot = g.shot, prevPoints = g.score[0] + g.score[1];
        let left = dt;
        while (left > 0) { const stepDt = Math.min(1 / 120, left); g.step(stepDt); left -= stepDt; }
        const eventChanged = g.phase !== prevPhase || g.shot !== prevShot || (g.score[0] + g.score[1]) !== prevPoints;
        if (eventChanged || now - (r.lastPub || 0) >= STEADY_BROADCAST_MS) this.publish(r);
      }
      if (this.rooms.size === 0) this.stopLoop();
    }, 16);
  }
  stopLoop() { if (this.timer !== null) { clearInterval(this.timer); this.timer = null; } }
  async fetch(request) {
    const reqUrl = new URL(request.url);
    if (reqUrl.pathname === '/probe') {
      return new Response(JSON.stringify({
        ok: true,
        region: reqUrl.searchParams.get('r') || 'apac',
        colo: request.cf?.colo || 'edge',
        ts: Date.now()
      }), {
        headers: {
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store'
        }
      });
    }
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected WebSocket', { status: 426 });
    const reqRegion = reqUrl.searchParams.get('region') || pickLocationHint(request.cf);
    const reqColo = request.cf?.colo || 'edge';
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    server.accept();
    let room = null, seatIdx = -1, watching=false;
    const fail = (reason) => { this.send(server, { type: 'error', reason }); try { server.close(1000, reason); } catch {} };
    server.addEventListener('message', (evt) => {
      if (typeof evt.data !== 'string' || evt.data.length > 32768) { try { server.close(1009); } catch {} return; }
      let m; try { m = JSON.parse(evt.data); } catch { return; }
      if (!m || typeof m !== 'object') return;
      if (!room) {
        if (m.type !== 'join') return;
        const code = String(m.code || '');
        if (!/^\d{6}$/.test(code)) return fail('请输入 6 位房间号');
        let r = this.rooms.get(code);
        if(m.watch===true){
          if(!r)return fail('房间不存在，请检查房间号');
          room=r;watching=true;
          return booth(r).join(server,fail);
        }
        if (!r) {
          if (m.token) return fail('原房间已关闭，请重新加入');
          if (this.rooms.size >= 64) return fail('服务器已满，请稍后再试');
          r = { code, seats: [null, null], lastPub: 0, p2p: false, game: new Match(0, { target: m.target, bestOf: m.bestOf }) };
          this.rooms.set(code, r);
        }
        const now = Date.now();
        for (let k = 0; k < 2; k++) { if (r.seats[k] && !r.seats[k].ws && r.seats[k].expires && now > r.seats[k].expires) r.seats[k] = null; }
        const i = m.token ? r.seats.findIndex((s) => s && s.token === m.token) : r.seats.indexOf(null);
        if (i < 0) return fail(m.token ? '重连已过期，请重新加入' : '房间已满，请换一个房间号');
        if (r.seats[i]?.ws) {
          const prev = r.seats[i].ws;
          this.send(prev, { type: 'error', reason: '此席位已在其他页面恢复' });
          try { prev.close(1000); } catch {}
          if (r.seats[1 - i]) r.game.suspend();
        }
        const seat = r.seats[i] || { token: crypto.randomUUID() };
        if(typeof m.name==='string')seat.name=m.name.replace(/[<>\r\n\t]/g,'').trim().slice(0,12);
        seat.ws = server; seat.expires = 0; r.seats[i] = seat;
        room = r; seatIdx = i;
        this.send(server, { type: 'joined', target: r.game.series.target, bestOf: r.game.series.bestOf, code: r.code, seat: i, token: seat.token, address: null, region: reqRegion, colo: reqColo });
        this.broadcastStatus(r);booth(r).history(server);
        this.ensureLoop();
        return;
      }
      if(watching){
        if(m.type==='ping')this.send(server,{type:'pong',t:m.t});
        if(m.type==='leave'){booth(room).drop(server);server.close();}
        return;
      }
      if(room.seats[seatIdx]?.ws!==server)return;
      if(m.type==='feed'){
        if(room.p2p&&seatIdx===0&&m.snapshot){
          const s=m.snapshot;
          if(!Array.isArray(s.players)||s.players.length!==2||!Array.isArray(s.score)||!Array.isArray(s.series?.results)||s.series.results.length>3)return;
          if(s.type!=='state'||!s.ball||!['play','between','ready','end'].includes(s.phase))return;
          if(!s.players.every(p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.z)))return;
          if(s.phase==='play'&&(!s.flight?.origin||!s.flight.contact||!s.flight.dest))return;
          if(s.flight&&(![0,1].includes(s.flight.by)||!Number.isFinite(s.flight.age)))return;
          booth(room).publish(s);
        }
        return;
      }
      if (m.type === 'leave') {
        const r = room, idx = seatIdx; room = null; seatIdx = -1;
        this.freeSeat(r, idx);
        try { server.close(1000); } catch {}
        return;
      }
      if (m.type === 'ping') { this.send(server, m.t !== undefined ? { type: 'pong', t: m.t } : { type: 'pong' }); return; }
      if (m.type === 'rtc') {
        const peer = room.seats[1 - seatIdx]?.ws;
        if (peer) this.send(peer, { type: 'rtc', kind: m.kind, data: m.data });
        return;
      }
      if (m.type === 'p2p_checkpoint') {
        if (seatIdx === 0 && m.snapshot) room.game.hydrate(m.snapshot);
        return;
      }
      if (m.type === 'p2p') {
        room.p2p = Boolean(m.active);
        if (!room.p2p) {
          if (seatIdx === 0 && m.snapshot) room.game.hydrate(m.snapshot);
          this.publish(room);
          this.ensureLoop();
        }
        return;
      }
      if (!room.seats.every((s) => s && s.ws) || room.p2p) return;
      if (['pause', 'resume', 'ready', 'again', 'skip', 'input'].includes(m.type)) {
        const g = room.game, prevShot = g.shot, prevPhase = g.phase;
        const changed = g.command(seatIdx, m);
        if (m.type !== 'input' || changed || g.shot !== prevShot || g.phase !== prevPhase) {
          if (m.tap && g.phase === 'play' && !g.paused) g.step(1 / 120);
          this.publish(room);
        }
      }
    });
    const onClose = () => {
      if(watching&&room)return booth(room).drop(server);
      if (!room || seatIdx < 0) return;
      const r = room, s = r.seats[seatIdx];
      if (!s || s.ws !== server) return;
      if(r.p2p&&booth(r).latest)r.game.hydrate(booth(r).latest);
      s.ws = null; s.expires = Date.now() + GRACE_MS; r.p2p = false;
      if (r.seats[1 - seatIdx]) r.game.suspend();
      this.broadcastStatus(r);
    };
    server.addEventListener('close', onClose);
    server.addEventListener('error', onClose);
    return new Response(null, { status: 101, webSocket: client });
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/health') return new Response('SkyRally', { headers: { 'Content-Type': 'text/plain' } });
    if (url.pathname === '/probe') {
      const r = pickLocationHint(request.cf, url.searchParams.get('r'));
      const id = env.ROOMS.idFromName('probe-v3-' + r);
      return env.ROOMS.get(id, { locationHint: r }).fetch(request);
    }
    if (url.pathname === '/play') {
      const code = url.searchParams.get('code');
      const requested = url.searchParams.get('region');
      const hint = pickLocationHint(request.cf, requested);
      // Daily rolling namespace prevents room codes from staying pinned in a stale distant region forever
      const dayBucket = Math.floor(Date.now() / 86400000);
      const roomKey = code && /^\d{6}$/.test(code) ? `sr4-${dayBucket}-${code}` : `hub-v4-${dayBucket}-${hint}`;
      const id = env.ROOMS.idFromName(roomKey);
      return env.ROOMS.get(id, { locationHint: hint }).fetch(request);
    }
    if (url.pathname === '/SkyRally-LAN-Host.zip') {
      return new Response(null, {
        status: 302,
        headers: {
          Location: '/SkyRally-LAN-Host-v2.0.zip',
          'Cache-Control': 'no-store, no-cache, must-revalidate'
        }
      });
    }
    return env.ASSETS.fetch(request);
  }
};
