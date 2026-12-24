const lanCode=require('./lan-code.cjs');
const booth=require('./booth.cjs');
// SkyRally Local LAN Host Server (Zero Dependencies, Raw TCP_NODELAY RFC6455 WebSocket)
// Double-click 启动房主服务器.cmd or run: node server.cjs [--open]
const http = require('node:http');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const net = require('node:net');

const PORT = Number(process.env.PORT || lanCode.port);
const HTML_FILE = path.join(__dirname, 'SkyRally.html');
const PIPE = process.platform === 'win32' ? '\\\\.\\pipe\\SkyRally-LAN-' + PORT : null;

if (PIPE && process.argv.includes('--stop')) {
  const c = net.connect(PIPE, () => c.write('stop'));
  c.on('error', () => console.log('本地房主服务器未运行。'));
  c.on('data', (d) => console.log(d.toString()));
  return;
}

function getLanIPs() {
  const ips = [];
  const score=name=>/virtual|ethernet \(|vethernet|vmware|vpn|docker|wsl|tun|loopback/i.test(name)?1:0;
  const adapters=Object.entries(os.networkInterfaces()).sort(([a],[b])=>score(a)-score(b));
  for (const [,list] of adapters) {
    for (const i of list || []) {
      if (i.family === 'IPv4' && !i.internal && /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(i.address)) ips.push(i.address);
    }
  }
  return ips;
}

// ===================== Pure-Node RFC6455 WebSocket (Zero Deps, TCP_NODELAY) =====================
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const lanIPs=getLanIPs();
const codes=lanIPs.map(lanCode.encode);
const defaultCode=codes[0];
const hostURL=`http://127.0.0.1:${PORT}/#${defaultCode?'host='+defaultCode:'online'}`;
class FastSocket {
  constructor(socket) {
    this.socket = socket;
    this.readyState = 1;
    this.buf = Buffer.alloc(0);
    this.room = null;
    this.seatIdx = -1;
    socket.setNoDelay(true);
    socket.on('data', (chunk) => this._onData(chunk));
    socket.on('close', () => this._onClose());
    socket.on('error', () => this._onClose());
  }
  _sendFrame(opcode, payload) {
    if (this.readyState !== 1) return;
    const len = payload.length;
    let header;
    if (len < 126) {
      header = Buffer.from([0x80 | opcode, len]);
    } else if (len < 65536) {
      header = Buffer.allocUnsafe(4);
      header[0] = 0x80 | opcode;
      header[1] = 126;
      header.writeUInt16BE(len, 2);
    } else {
      header = Buffer.allocUnsafe(10);
      header[0] = 0x80 | opcode;
      header[1] = 127;
      header.writeBigUInt64BE(BigInt(len), 2);
    }
    try {
      this.socket.write(Buffer.concat([header, payload]));
    } catch {
      this._onClose();
    }
  }
  send(str) {
    this._sendFrame(0x1, Buffer.from(str, 'utf8'));
  }
  close() {
    if (this.readyState === 1) {
      this._sendFrame(0x8, Buffer.alloc(0));
      this._onClose();
      try { this.socket.end(); } catch {}
    }
  }
  _onClose() {
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.onclose?.();
  }
  _onData(chunk) {
    this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : chunk;
    while (this.buf.length >= 2) {
      const b0 = this.buf[0], b1 = this.buf[1];
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let len = b1 & 0x7f, off = 2;
      if (len === 126) {
        if (this.buf.length < 4) return;
        len = this.buf.readUInt16BE(2);
        off = 4;
      } else if (len === 127) {
        if (this.buf.length < 10) return;
        len = Number(this.buf.readBigUInt64BE(2));
        off = 10;
      }
      if (len > 32768) { this.close(); return; }
      const maskLen = masked ? 4 : 0;
      if (this.buf.length < off + maskLen + len) return;
      let payload = this.buf.subarray(off + maskLen, off + maskLen + len);
      if (masked) {
        const mask = this.buf.subarray(off, off + 4);
        const out = Buffer.allocUnsafe(len);
        for (let i = 0; i < len; i++) out[i] = payload[i] ^ mask[i & 3];
        payload = out;
      }
      this.buf = this.buf.subarray(off + maskLen + len);
      if (opcode === 0x1) this.onmessage?.(payload.toString('utf8'));
      else if (opcode === 0x9) this._sendFrame(0xa, payload);
      else if (opcode === 0x8) { this.close(); return; }
    }
  }
}

// ===================== Authoritative SkyRally Physics Engine =====================
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const mix = (a, b, u) => a + (b - a) * u;
const rand = (a, b) => a + (b - a) * Math.random();
const r2 = (v) => Math.round(v * 100) / 100;
const r3 = (v) => Math.round(v * 1000) / 1000;

const G = 12.6, NET_H = 1.66;
const SHOT_AERO = {
  smash:       { k: 3.15, baseT: 0.233, perM: 0.0211, netClear: 1.65, contactH: 1.38 },
  drop:        { k: 2.35, baseT: 0.34, perM: 0.030, netClear: 1.72, contactH: 1.48 },
  clear:       { k: 1.88, baseT: 0.68, perM: 0.042, netClear: 4.45, contactH: 1.68 },
  lunge:       { k: 2.02, baseT: 0.58, perM: 0.042, netClear: 3.25, contactH: 1.62 },
  serve:       { k: 1.82, baseT: 0.88, perM: 0.034, netClear: 3.85, contactH: 1.65 },
  serve_short: { k: 2.25, baseT: 0.36, perM: 0.032, netClear: 1.72, contactH: 1.46 }
};
const STROKE_COST = {
  smash: { cost: 30, rest: 0.95 }, smash_lunge: { cost: 20, rest: 0.85 }, lunge: { cost: 20, rest: 0.75 },
  clear: { cost: 2.0, rest: 0.25 }, drop: { cost: 1.2, rest: 0.18 },
  serve: { cost: 0.5, rest: 0.08 }, serve_short: { cost: 0.5, rest: 0.08 }
};
const fatigue = (p) => clamp((45 - (p.stamina ?? 100)) / 45, 0, 1);
const lactate = (p) => clamp(-(p.stamina ?? 100) / 50, 0, 1);

function createSeries({ target, bestOf } = {}) {
  return { target: [7, 15, 21].includes(target) ? target : 7, bestOf: bestOf === 3 ? 3 : 1, wins: [0, 0], results: [] };
}
function recordSeries(series, score) {
  const w = score.indexOf(series.target);
  if (w < 0) return false;
  series.results.push([...score]); series.wins[w]++; return true;
}
function completeSeries(series) { return series.wins.some((n) => n * 2 > series.bestOf); }

function evalAtTime(f, t) {
  const k = f.k, em = (1 - Math.exp(-k * t)) / k, gk = f.g / k;
  return { x: f.origin.x + f.vx0 * em, y: Math.max(0.03, f.origin.y + (f.vy0 + gk) * em - gk * t), z: f.origin.z + f.vz0 * em };
}
function sample(f, u) { return evalAtTime(f, clamp(u, 0, 1) * f.duration); }

function solveFlight(a, b, kind, by, pace = 1, sweet = false, od = false) {
  const spec = SHOT_AERO[kind] || SHOT_AERO.clear, dist = Math.hypot(a.x - b.x, a.z - b.z), k = spec.k;
  const g = sweet && kind !== 'serve' && kind !== 'serve_short' ? G * 1.18 : G;
  let duration = clamp((spec.baseT + dist * spec.perM) * pace, 0.24, 4.2), vx0 = 0, vy0 = 0, vz0 = 0, tNet = duration * 0.4;
  for (let iter = 0; iter < 18; iter++) {
    const E = (1 - Math.exp(-k * duration)) / k;
    vx0 = (b.x - a.x) / E; vz0 = (b.z - a.z) / E; vy0 = (b.y - a.y + (g / k) * duration) / E - g / k;
    const ratio = (-a.z * k) / (vz0 || 1e-6);
    if (ratio > 0 && ratio < 0.999) {
      tNet = -Math.log(1 - ratio) / k;
      const emNet = (1 - Math.exp(-k * tNet)) / k;
      const yNet = a.y + (vy0 + g / k) * emNet - (g / k) * tNet;
      if (yNet >= (sweet && kind === 'smash' ? NET_H - 0.04 : spec.netClear)) break;
      duration += 0.055;
    } else break;
  }
  if (od) {
    duration = Math.min(4.8, duration / 0.3);
    const E = (1 - Math.exp(-k * duration)) / k;
    vx0 = (b.x - a.x) / E; vz0 = (b.z - a.z) / E; vy0 = (b.y - a.y + (g / k) * duration) / E - g / k;
  }
  const f = { origin: { x: a.x, y: a.y, z: a.z }, dest: { x: b.x, y: b.y, z: b.z }, k, g, vx0, vy0, vz0, age: 0, by, kind, duration };
  const tStart = clamp(tNet + 0.03, 0.05, duration * 0.85), tEnd = duration * 0.97;
  let bestT = mix(tStart, tEnd, 0.58), bestErr = 1e9;
  for (let i = 0; i <= 28; i++) {
    const t = mix(tStart, tEnd, i / 28), pos = evalAtTime(f, t), vy = (vy0 + g / k) * Math.exp(-k * t) - g / k;
    const err = Math.abs(pos.y - spec.contactH) + (vy > 0 ? 0.6 : 0);
    if (err < bestErr) { bestErr = err; bestT = t; }
  }
  f.hit = bestT; f.contact = evalAtTime(f, bestT);
  return f;
}

function recover(p, dt, moving = false) {
  const wait = Math.min(p.rest || 0, dt); p.rest = Math.max(0, (p.rest || 0) - wait);
  if (!moving) p.stamina = Math.min(100, (p.stamina ?? 100) + 4.5 * (dt - wait));
}
function finishPoint(p) {
  p.stamina = 100;
  p.rest = 0; p.brake = 0; p.lungeSlow = 0; p.lunge = 0; p.airborne = 0; p.charge = 0; p.smashCharge = 0; p.whiffCd = 0; p.sw = null;
}
function strike(p, a, b, kind, by, pace = 1, behind = false, charge = 0, timingMul = 1, smashDive = false) {
  const isLunge = kind === 'lunge', ch = kind === 'smash' ? clamp(charge || 0, 0, 1) : 0;
  const isServe = kind === 'serve' || kind === 'serve_short';
  const absZ = Math.abs(a.z), sweet = !isServe && absZ >= 1.9 && absZ <= 3.8;
  const fat = fatigue(p), od = (p.stamina ?? 100) < 0;
  let power = (kind === 'smash' ? (1 + 0.40 * ch) * (1 - 0.10 * fat) : isLunge ? 0.82 : 1) * timingMul;
  if (behind && kind === 'smash') power *= 0.74;
  if (behind && kind === 'clear') power *= 0.88;
  const effPace = (pace / Math.max(0.68, power)) * (isLunge ? 1.12 : behind ? 1.08 : 1) * (sweet ? 0.84 : 1);
  if (!isServe && od) power *= 0.3;
  const flight = solveFlight(a, b, kind, by, effPace, sweet, !isServe && od);
  flight.power = power; flight.charge = ch; flight.sweet = sweet;
  const sc = STROKE_COST[isLunge && smashDive ? 'smash_lunge' : kind] || STROKE_COST.clear;
  p.stamina = Math.max(-50, (p.stamina ?? 100) - sc.cost); p.rest = Math.max(p.rest || 0, sc.rest);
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
  p.brake = Math.max(0, (p.brake || 0) - dt); p.lungeSlow = Math.max(0, (p.lungeSlow || 0) - dt);
  p.lunge = Math.max(0, (p.lunge || 0) - dt * 2.1); p.whiffCd = Math.max(0, (p.whiffCd || 0) - dt);
  if ((p.airborne || 0) > 0) {
    p.airborne = Math.max(0, p.airborne - dt);
    const ad = Math.exp(-dt * 0.95); p.vx = (p.vx || 0) * ad; p.vz = (p.vz || 0) * ad;
    a.x = clamp(a.x + p.vx * dt, -3.55, 3.55); a.z = p.s * clamp(a.z * p.s + p.vz * p.s * dt, 0.70, 8.10);
    p.speed = Math.hypot(p.vx, p.vz);
    if (p.airborne === 0) { p.brake = Math.max(p.brake, 0.12); p.vx *= 0.65; p.vz *= 0.65; }
    return;
  }
  const fat = fatigue(p), lac = lactate(p), curSpd = Math.hypot(p.vx || 0, p.vz || 0), d = Math.hypot(x, z);
  if (speed > 0 && curSpd > 3.2 && d > 0.01) {
    const dot = (p.vx * x + p.vz * z) / (curSpd * d);
    if (dot < -0.45) { p.brake = Math.max(p.brake, 0.14); p.vx *= 0.90; p.vz *= 0.90; }
  }
  let eff = speed * 0.80 * (1 - 0.24 * fat - 0.17 * lac); if (p.brake > 0) eff *= 0.76; if (p.lungeSlow > 0) eff *= 0.52;
  const accel = Math.max(12, (p.brake > 0 ? 20 : 28) - 9 * fat - 6 * lac);
  const k = d === 0 ? 0 : Math.min(eff / d, 1 / dt), l = 1 - Math.exp(-dt * accel);
  p.vx = mix(p.vx || 0, x * k, l); p.vz = mix(p.vz || 0, z * k, l);
  const ox = a.x, oz = a.z;
  a.x = clamp(a.x + p.vx * dt, -3.55, 3.55); a.z = p.s * clamp(a.z * p.s + p.vz * p.s * dt, 0.70, 8.10);
  if (speed > 0) recover(p, dt, Math.hypot(a.x - ox, a.z - oz) > 0.2 * dt);
  p.speed = Math.hypot(p.vx, p.vz); p.step += dt * p.speed * 3.88;
}

const idleInput = () => ({ x: 0, z: 0, stroke: '', assist: false, manual: 0, charge: 0 });
const STROKES = ['auto', 'smash', 'drop', 'clear'];

class Match {
  constructor(first = 0, options) {
    this.series = createSeries(options); this.score = [0, 0]; this.first = this.server = first;
    this.best = this.shot = 0; this.paused = false; this.resetPoint();
  }
  resetPoint() {
    this.phase = 'ready'; this.ready = [false, false]; this.inputs = [idleInput(), idleInput()];
    this.rally = 0; this.flight = null; this.serveKind = 'serve';
    const dir = this.score[this.server] % 2 ? -1 : 1;
    this.players = [1, -1].map((s, idx) => ({
      s, stamina: this.players?.[idx]?.stamina ?? 100, rest: 0,
      x: s * dir * 1.06, z: s * 4.27, vx: 0, vz: 0, speed: 0, step: 0,
      swing: 0, smash: false, side: 1, contact: null, brake: 0, lunge: 0, lungeSlow: 0, airborne: 0, charge: 0, smashCharge: 0, whiffCd: 0, sw: null
    }));
    const p = this.players[this.server];
    this.ball = { x: p.x - p.s * 0.62, y: 1.175, z: p.z - p.s * 0.5 };
  }
  suspend() { if (this.phase === 'end') return; this.paused = true; this.resume = [false, false]; this.inputs = [idleInput(), idleInput()]; }
  command(i, m) {
    if (this.phase==='between' && this.score.includes(this.series.target) && !this.paused) {
      if(m.type==='skip' && m.game===this.series.results.length){
        this.votes[i]=true;
        if(this.votes.every(Boolean))this.delay=0;
        return true;
      }
      return false;
    }
    if (this.paused) { if (m.type === 'resume') { this.resume[i] = true; if (this.resume.every(Boolean)) this.paused = false; } return true; }
    if (m.type === 'pause' && this.phase !== 'end') { this.suspend(); return true; }
    if (this.phase === 'end' && m.type === 'again') { this.ready[i] = true; if (this.ready.every(Boolean)) Object.assign(this, new Match(1 - this.first, this.series)); return true; }
    if (m.type === 'ready' && this.phase === 'ready') {
      this.ready[i] = true;
      if (i === this.server) this.serveKind = m.serve === 'short' ? 'serve_short' : 'serve';
      if (this.ready.every(Boolean)) this.hit(this.server, this.serveKind || 'serve');
      return true;
    }
    if (m.type !== 'input' || !['ready', 'play'].includes(this.phase)) return false;
    const a = this.inputs[i], nx = [-1, 1].includes(m.x) ? m.x : 0, nz = [-1, 1].includes(m.z) ? m.z : 0;
    const na = m.assist === true, ns = STROKES.includes(m.stroke) ? m.stroke : '', nc = m.charging === true && !m.tap;
    const changed = nx !== a.x || nz !== a.z || na !== a.assist || ns !== a.stroke || nc !== Boolean(a.charging) || Boolean(m.tap);
    a.x = nx; a.z = nz; a.assist = na; a.stroke = ns; a.charging = nc;
    const pl = this.players[i];
    if (!nc) pl.charge = 0;
    else if (typeof m.charge === 'number' && m.charge > (pl.charge || 0)) pl.charge = clamp(m.charge, 0, 1);
    if (m.tap && a.stroke && this.phase === 'play') {
      const p = this.players[i];
      if ((p.whiffCd || 0) <= 0 && (!p.sw || p.sw.hit)) {
        const isSmash = a.stroke === 'smash', ch = isSmash ? clamp(Number(m.charge) || 0, 0, 1) : 0;
        p.smash = isSmash; p.smashCharge = ch; p.swing = 1;
        if (isSmash && ch >= 1) { p.airborne = 0.58; p.sw = { kind: 'smash', charge: 1, elapsed: 0, lead: 0.10, dur: 0.42, hit: false }; }
        else p.sw = { kind: a.stroke, charge: 0, elapsed: 0, lead: 0.015, dur: 0.20, hit: false };
      }
    }
    return changed;
  }
  hit(i, kind, behind = false, timingMul = 1, smashDive = false) {
    const p = this.players[i], q = this.players[1 - i], a = this.inputs[i], s = p.s;
    const serve = kind === 'serve' || kind === 'serve_short', shortServe = kind === 'serve_short', hard = kind === 'smash', lunge = kind === 'lunge';
    const wide = this.rally >= 5 && Math.random() < 0.63;
    let x = serve ? -Math.sign(p.x) * rand(shortServe ? 0.65 : 0.95, shortServe ? 1.55 : 1.95) : a.x ? s * a.x * 2.82 : wide ? -Math.sign(q.x || s) * rand(2.35, 2.92) : clamp(-q.x * 1.23 + rand(-1.05, 1.05), -2.85, 2.85);
    if (lunge) x = clamp(x * 0.65 + rand(-0.5, 0.5), -2.45, 2.45);
    const d = shortServe ? rand(2.05, 2.75) : serve ? rand(5.1, 6.8) : lunge ? rand(2.6, 4.1) : kind === 'drop' ? rand(1.15, 2.15) : hard ? rand(3.9, 6.2) : behind ? rand(3.1, 4.5) : rand(6.35, 7.68);
    const z = -s * clamp(d + (serve || lunge || behind ? 0 : a.z * 0.42), 0.95, 7.75);
    this.flight = strike(p, this.ball, { x, y: 0.05, z }, kind, i, 1.0, behind, a.charge || 0, timingMul, smashDive);
    if (smashDive) { p.x = clamp(mix(p.x, this.ball.x, 0.62), -3.55, 3.55); p.z = s * clamp(mix(p.z * s, this.ball.z * s, 0.52), 0.70, 8.10); }
    this.phase = 'play'; p.smash = hard; p.swing = 1; p.side = Math.sign((this.ball.x - p.x) * s || 1);
    p.contact = { x: this.ball.x, y: this.ball.y, z: this.ball.z };
    a.charge = 0; a.manual = 0.075;
    this.shot++; if (!serve) this.rally++; this.best = Math.max(this.best, this.rally);
  }
  step(dt) {
    if (this.paused || this.phase === 'ready' || this.phase === 'end') return;
    for (const p of this.players) p.swing = Math.max(0, p.swing - dt * (p.smash ? 2.65 : 2.84));
    if (this.phase === 'between') {
      this.delay -= dt; for (const p of this.players) move(p, p, 0, 0, 0, dt);
      if (this.delay <= 0) {
        if (completeSeries(this.series)) { this.phase = 'end'; this.ready = [false, false]; }
        else { if (this.score[this.server] === this.series.target) this.score = [0, 0]; this.resetPoint(); }
      }
      return;
    }
    const f = this.flight;
    f.age = Math.min(f.age + dt, f.duration);
    this.ball = sample(f, f.age / f.duration);
    if (f.age >= f.duration) {
      this.players.forEach(finishPoint); this.server = f.by; this.score[f.by]++; this.phase = 'between';
      recordSeries(this.series, this.score);
      this.votes=[false,false]; this.delay=this.score.includes(this.series.target)?14:1.55;
      return;
    }
    for (let i = 0; i < 2; i++) {
      const p = this.players[i], a = this.inputs[i], s = p.s;
      let x = a.x * s, z = a.z * s;
      if (x || z) a.manual = 0.085; a.manual -= dt;
      const assist = a.assist && a.manual <= 0;
      if (assist) { x = f.by === i ? -p.x : f.contact.x - p.x - s * 0.48; z = f.by === i ? s * 4.15 - p.z : f.contact.z - p.z + s * 0.41; }
      move(p, p, x, z, assist ? (f.kind === 'smash' ? 4.2 : 5.1) : 7.15, dt);
      if (a.charging) p.charge = Math.min(1, (p.charge || 0) + dt / 0.36);
      else p.charge = 0;
    }
    for (let k = 0; k < 2; k++) {
      const pl = this.players[k];
      if (pl.sw) { pl.sw.elapsed += dt; if (pl.sw.elapsed >= pl.sw.dur) { if (!pl.sw.hit) pl.whiffCd = 0.16; pl.sw = null; } }
    }
    const i = 1 - f.by, p = this.players[i], b = this.ball, sw = p.sw;
    if (!sw || sw.hit || sw.elapsed < sw.lead || sw.elapsed > sw.dur) return;
    const isSmashSw = sw.kind === 'smash', vsSmash = f.kind === 'smash', canDive = vsSmash && (p.stamina ?? 100) > 20 && !isSmashSw, lac = lactate(p);
    const maxR = (canDive ? 3.85 : vsSmash && !isSmashSw ? 1.75 : isSmashSw ? 1.34 : sw.kind === 'auto' ? 1.36 : 1.48) * (1 - 0.12 * lac), yMax = isSmashSw ? 3.35 : 2.85, yMin = isSmashSw ? 1.32 : 0.20;
    if (b.z * p.s < 0.25 || b.y > yMax || b.y < yMin) return;
    const reach = Math.hypot(b.x - p.x, b.z - p.z + p.s * 0.29);
    if (reach > maxR) return;
    sw.hit = true;
    const mid = (sw.lead + sw.dur) * 0.5, half = (sw.dur - sw.lead) * 0.5;
    const timingMul = Math.abs(sw.elapsed - mid) / Math.max(0.01, half) <= 0.52 ? 1.04 : 0.88;
    const behind = (b.z - p.z) * p.s > 0.26, lungeT = 1.28 * (1 - 0.10 * lac), smashDive = canDive && reach > lungeT;
    let kind = reach > lungeT && !isSmashSw ? 'lunge' : (sw.kind === 'auto' ? autoStroke(p, b.y, reach, this.rally) : sw.kind);
    if (kind === 'smash' && b.y < 1.42) kind = 'clear';
    this.inputs[i].charge = sw.charge;
    this.hit(i, kind, behind, timingMul, smashDive);
  }
  snapshot() {
    const f = this.flight;
    return {
      series: this.series, phase: this.phase, delay:this.delay, votes:this.votes,
      players: this.players.map((p) => ({
        s: p.s, stamina: r2(p.stamina ?? 100), x: r3(p.x), z: r3(p.z), vx: r2(p.vx), vz: r2(p.vz),
        speed: r2(p.speed), step: r2(p.step), swing: r2(p.swing), smash: p.smash, side: p.side,
        lunge: r2(p.lunge || 0), charge: r2(p.charge || 0), smashCharge: r2(p.smashCharge || 0),
        jumpT:p.airborne>0?1-p.airborne/.58:0, contact: p.contact ? { x: r2(p.contact.x), y: r2(p.contact.y), z: r2(p.contact.z) } : null
      })),
      score: this.score, server: this.server,
      ball: { x: r3(this.ball.x), y: r3(this.ball.y), z: r3(this.ball.z) },
      flight: f ? {
        origin: { x: r3(f.origin.x), y: r3(f.origin.y), z: r3(f.origin.z) },
        dest: { x: r3(f.dest.x), y: r3(f.dest.y), z: r3(f.dest.z) },
        contact: { x: r3(f.contact.x), y: r3(f.contact.y), z: r3(f.contact.z) },
        k: f.k, g: r2(f.g), vx0: r3(f.vx0), vy0: r3(f.vy0), vz0: r3(f.vz0),
        age: r3(f.age), power: r2(f.power ?? 1), sweet:f.sweet,by: f.by, kind: f.kind, duration: r3(f.duration), hit: r3(f.hit)
      } : null,
      rally: this.rally, best: this.best, shot: this.shot, paused: this.paused, ready: this.ready, resume: this.resume
    };
  }
}

// ===================== HTTP + Local 60Hz LAN Room Server =====================
const rooms = new Map();
const clients = new Set();
const GRACE_MS = 30000;

function send(ws, obj) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj)); }
function publish(r) {
  const state={ type:'state', ...r.game.snapshot() };
  const payload=JSON.stringify(state);
  for (const s of r.seats) if (s?.ws?.readyState === 1) s.ws.send(payload);
  booth(r).publish(state);
}
function broadcastStatus(r) {
  const present = r.seats.map((s) => Boolean(s && s.ws));
  const phase = present.every(Boolean) ? 'paired' : r.seats.some((s) => s && !s.ws) ? 'lost' : 'waiting';
  const names = r.seats.map((s) => (s && s.name) || '');
  const payload = JSON.stringify({ type: 'status', phase, names });
  for (const s of r.seats) if (s?.ws?.readyState === 1) s.ws.send(payload);
  booth(r).each(payload);booth(r).count();
  if (phase === 'paired') publish(r);
}
function freeSeat(r, i) {
  r.seats[i] = null; booth(r).reset();
  if (!r.seats.some(Boolean)) { booth(r).close(); rooms.delete(r.code); return; }
  r.game = new Match(r.seats[0] ? 0 : 1, r.game.series);
  broadcastStatus(r);
}

const server = http.createServer((req, res) => {
  const url = req.url.split('?')[0];
  if (url === '/health') { res.writeHead(200, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' }).end('SkyRally-LAN'); return; }
  if (url === '/' || url === '/SkyRally.html') {
    if (!fs.existsSync(HTML_FILE)) { res.writeHead(404).end('SkyRally.html not found'); return; }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store, no-cache, must-revalidate' });
    fs.createReadStream(HTML_FILE).pipe(res);
    return;
  }
  res.writeHead(404).end();
});

server.on('upgrade', (req, socket) => {
  const url = req.url.split('?')[0];
  const key = req.headers['sec-websocket-key'];
  if (url !== '/play' || !key) { socket.destroy(); return; }
  const accept = crypto.createHash('sha1').update(key + WS_GUID).digest('base64');
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\n' +
    'Upgrade: websocket\r\n' +
    'Connection: Upgrade\r\n' +
    'Sec-WebSocket-Accept: ' + accept + '\r\n\r\n'
  );
  const ws = new FastSocket(socket);
  clients.add(ws);
  const fail = (reason) => { send(ws, { type: 'error', reason }); ws.close(); };

  ws.onmessage = (raw) => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m !== 'object') return;
    if (!ws.room) {
      if (m.type !== 'join') return;
      const code = String(m.code || '');
      const direct=m.direct===true;
      if(direct){
        if(!codes.includes(code))return fail('号码不匹配，请核对房主显示的号码');
      }else if(!/^\d{6}$/.test(code))return fail('请输入 6 位房间号');
      let r = rooms.get(code);
      if(m.watch===true){
        if(!r)return fail('房间不存在，请检查房间号');
        ws.room=r;ws.watching=true;
        return booth(r).join(ws,fail);
      }
      if (!r) {
        if(direct&&!socket.remoteAddress?.startsWith('127.'))return fail('房主尚未进入房间，请稍后再试');
        if (m.token) return fail('原房间已关闭，请重新加入');
        r = { code, seats: [null, null], game: new Match(0, { target: m.target, bestOf: m.bestOf }) };
        rooms.set(code, r);
      }
      const now = Date.now();
      for (let k = 0; k < 2; k++) if (r.seats[k] && !r.seats[k].ws && r.seats[k].expires && now > r.seats[k].expires) r.seats[k] = null;
      const i = m.token ? r.seats.findIndex((s) => s && s.token === m.token) : r.seats.indexOf(null);
      if (i < 0) return fail(m.token ? '重连已过期，请重新加入' : '房间已满，请换一个房间号');
      if (r.seats[i]?.ws) { const prev = r.seats[i].ws; prev.room = null; send(prev,{type:'error',reason:'此席位已在其他页面恢复'});prev.close(); if (r.seats[1 - i]) r.game.suspend(); }
      const seat = r.seats[i] || { token: crypto.randomUUID(), name: '' };
      if (typeof m.name === 'string' && m.name.trim()) seat.name = m.name.replace(/[\r\n\t<>]/g, '').trim().slice(0, 12);
      seat.ws = ws; seat.expires = 0; r.seats[i] = seat;
      ws.room = r; ws.seatIdx = i;
      const ip = direct ? lanIPs[codes.indexOf(code)] : lanIPs[0];
      const names = r.seats.map((s) => (s && s.name) || '');
      send(ws, {
        type: 'joined', target: r.game.series.target, bestOf: r.game.series.bestOf,
        code: r.code, seat: i, token: seat.token, region: 'local', names,
        address: ip ? `http://${ip}:${PORT}/` : null
      });
      broadcastStatus(r);booth(r).history(ws);
      return;
    }
    const r = ws.room;
    if(ws.watching){if(m.type==='ping')send(ws,{type:'pong',t:m.t});if(m.type==='leave'){booth(r).drop(ws);ws.close();}return;}
    if (m.type === 'leave') { ws.room = null; freeSeat(r, ws.seatIdx); ws.close(); return; }
    if (m.type === 'ping') { send(ws, m.t !== undefined ? { type: 'pong', t: m.t } : { type: 'pong' }); return; }
    if (!r.seats.every((s) => s && s.ws)) return;
    if (['pause', 'resume', 'ready', 'again', 'skip', 'input'].includes(m.type)) {
      const g = r.game, prevShot = g.shot, prevPhase = g.phase;
      const changed = g.command(ws.seatIdx, m);
      if (m.type !== 'input' || changed || g.shot !== prevShot || g.phase !== prevPhase) {
        if (m.tap && g.phase === 'play' && !g.paused) g.step(1 / 120);
        publish(r);
      }
    }
  };
  ws.onclose = () => {
    clients.delete(ws);
    const r = ws.room;
    if(ws.watching&&r)return booth(r).drop(ws);
    if (!r || r.seats[ws.seatIdx]?.ws !== ws) return;
    const s = r.seats[ws.seatIdx]; s.ws = null; s.expires = Date.now() + GRACE_MS;
    if (r.seats[1 - ws.seatIdx]) r.game.suspend();
    broadcastStatus(r);
  };
});

// High-precision 60Hz LAN simulation loop (120Hz physics substeps)
let lastNs = process.hrtime.bigint();
setInterval(() => {
  const nowNs = process.hrtime.bigint();
  const dt = Math.min(0.05, Number(nowNs - lastNs) / 1e9);
  lastNs = nowNs;
  const now = Date.now();
  for (const r of rooms.values()) {
    for (let i = 0; i < 2; i++) { const s = r.seats[i]; if (s && !s.ws && s.expires && now > s.expires) freeSeat(r, i); }
    if (!rooms.has(r.code)) continue;
    const g = r.game;
    if (!r.seats.every((s) => s && s.ws) || g.paused || g.phase === 'ready' || g.phase === 'end') continue;
    let left = dt;
    while (left > 0) { const step = Math.min(1 / 120, left); g.step(step); left -= step; }
    publish(r);
  }
}, 16).unref();

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error('[错误] 端口 ' + PORT + ' 仍被旧进程占用！请检查是否已开服，或使用关闭房主服务器.cmd 后重试。');
    process.exitCode = 1;
    return;
  }
  console.error('[错误] 启动失败:', err.message);
  process.exitCode = 1;
});

server.listen(PORT, '0.0.0.0', () => {
  console.log('\n  Sky Rally 2.0  /  局域网直连\n');
  if(lanIPs.length&&PORT===lanCode.port){
    console.log(`  联机号码： ${defaultCode}\n`);
    console.log('  同一 Wi-Fi 下，好友打开新版游戏，输入上面的号码即可。');
    console.log(`  手机也可打开：http://${lanIPs[0]}:${PORT}/#room=${defaultCode}`);
  }else console.log('  号码直连需要连接局域网并使用默认端口 8788。');
  console.log(`  房主页面：${hostURL}\n  比赛期间请保持本窗口运行。\n`);
  if (PIPE) {
    const ctrl = net.createServer((s) => {
      s.once('data', (b) => {
        if (b.toString() !== 'stop') return s.destroy();
        s.end('正在关闭本地房主服务器...');
        for (const ws of clients) ws.close();
        ctrl.close(); server.close(); setTimeout(() => process.exit(0), 100);
      });
    });
    ctrl.on('error', () => {});
    ctrl.listen(PIPE);
  }
  if (process.argv.includes('--open') && process.platform === 'win32') {
    require('node:child_process').spawn(path.join(process.env.SystemRoot||'C:\\Windows','System32','rundll32.exe'), ['url.dll,FileProtocolHandler', hostURL], { windowsHide: true, detached: true, stdio: 'ignore' }).unref();
  }
});
