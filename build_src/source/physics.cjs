// SkyRally Aerodynamic & Physiological Badminton Physics Engine
// 1. Closed-form exponential aerodynamic drag + gravity ODE (crisp shuttlecock flight, never slow-mo)
// 2. Real badminton ATP-PCr / Glycolytic / Lactate non-linear stamina curve (100% -> 45% fresh plateau -> 0% -> -30%)
// 3. Airborne ballistic momentum lock during jump smashes (cannot steer in mid-air!)

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const mix = (a, b, u) => a + (b - a) * u;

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

// Physiological stroke costs: smash -30, dive/lunge -20, other strokes reduced
const STROKE_COST = {
  smash:       { cost: 30, rest: 0.95 },
  smash_lunge: { cost: 20, rest: 0.85 },
  lunge:       { cost: 20, rest: 0.75 },
  clear:       { cost: 2.0, rest: 0.25 },
  drop:        { cost: 1.2, rest: 0.18 },
  serve:       { cost: 0.5, rest: 0.08 },
  serve_short: { cost: 0.5, rest: 0.08 }
};

// Non-linear sports-science fatigue curve:
// 100..45: ATP-PCr fresh plateau (fatigue = 0, full explosive power!)
//  45..0 : Glycolytic fatigue ramps 0 -> 1
//   0..-50: Lactate wall ramps 0 -> 1
const fatigue = (p) => clamp((45 - (p.stamina ?? 100)) / 45, 0, 1);
const lactate = (p) => clamp(-(p.stamina ?? 100) / 50, 0, 1);

function recover(p, dt, moving = false) {
  const wait = Math.min(p.rest || 0, dt);
  p.rest = Math.max(0, (p.rest || 0) - wait);
  // Movement consumes ZERO stamina; standing recovers stamina after rest delay
  if (!moving) {
    p.stamina = Math.min(100, (p.stamina ?? 100) + 4.5 * (dt - wait));
  }
}

function finishPoint(p) {
  // Restore full stamina after every point
  p.stamina = 100;
  p.rest = 0;
  p.brake = 0;
  p.lungeSlow = 0;
  p.lunge = 0;
  p.airborne = 0;
  p.charge = 0;
  p.smashCharge = 0;
  p.whiffCd = 0;
  p.sw = null;
}

function evalAtTime(f, t) {
  const k = f.k;
  const em = (1 - Math.exp(-k * t)) / k;
  const gOverK = f.g / k;
  return {
    x: f.origin.x + f.vx0 * em,
    y: Math.max(0.03, f.origin.y + (f.vy0 + gOverK) * em - gOverK * t),
    z: f.origin.z + f.vz0 * em
  };
}

function sample(f, u) {
  return evalAtTime(f, clamp(u, 0, 1) * f.duration);
}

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

  const tStart = clamp(tNet + 0.03, 0.05, duration * 0.85);
  const tEnd = duration * 0.97;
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

function trajectory(a, b, kind, by, pace = 1, sweet = false) {
  return solveFlight(a, b, kind, by, pace, sweet);
}

function strike(p, a, b, kind, by, pace = 1, behind = false, charge = 0, timingMul = 1, smashDive = false) {
  const isLunge = kind === 'lunge';
  const ch = kind === 'smash' ? clamp(charge || 0, 0, 1) : 0;
  const absZ = Math.abs(a.z);
  const isServe = kind === 'serve' || kind === 'serve_short';
  const sweet = !isServe && absZ >= 1.9 && absZ <= 3.8;
  const fat = fatigue(p), lac = lactate(p);

  const overdraft = (p.stamina ?? 100) < 0;
  let power = (kind === 'smash' ? (1 + 0.40 * ch) * (1 - 0.10 * fat) : isLunge ? 0.82 : 1) * timingMul;
  if (behind && kind === 'smash') power *= 0.74;
  if (behind && kind === 'clear') power *= 0.88;

  // Overdraft (<0 stamina) cuts all non-serve ball speed to exact 30% (duration / 0.3 after net clearance)
  const effPace = (pace / Math.max(0.68, power)) * (isLunge ? 1.12 : behind ? 1.08 : 1) * (sweet ? 0.84 : 1);
  if (!isServe && overdraft) power *= 0.3;
  const flight = solveFlight(a, b, kind, by, effPace, sweet, !isServe && overdraft);
  flight.power = power;
  flight.charge = ch;
  flight.sweet = sweet;

  const costKey = isLunge && smashDive ? 'smash_lunge' : kind;
  const sc = STROKE_COST[costKey] || STROKE_COST.clear;
  p.stamina = Math.max(-50, (p.stamina ?? 100) - sc.cost);
  p.rest = Math.max(p.rest || 0, sc.rest);

  p.smashCharge = kind === 'smash' ? ch : 0;
  if (isLunge) {
    p.lunge = smashDive ? 1.25 : 1;
    p.lungeSlow = smashDive ? 0.72 : 0.52;
  }
  return flight;
}

function autoStroke(p, height, reach, rally) {
  if (reach > 1.28) return 'lunge';
  if ((p.stamina ?? 100) >= 30 && height > 2.02 && reach < 1.05 && rally > 1) return 'smash';
  return rally % 6 === 3 ? 'drop' : 'clear';
}

function move(p, a, x, z, speed, dt) {
  p.brake = Math.max(0, (p.brake || 0) - dt);
  p.lungeSlow = Math.max(0, (p.lungeSlow || 0) - dt);
  p.lunge = Math.max(0, (p.lunge || 0) - dt * 2.1);
  p.whiffCd = Math.max(0, (p.whiffCd || 0) - dt);

  // Airborne ballistic lock during jump smash: CANNOT steer in mid-air!
  if ((p.airborne || 0) > 0) {
    p.airborne = Math.max(0, p.airborne - dt);
    const airDrag = Math.exp(-dt * 0.95);
    p.vx = (p.vx || 0) * airDrag;
    p.vz = (p.vz || 0) * airDrag;
    a.x = clamp(a.x + p.vx * dt, -3.55, 3.55);
    a.z = p.s * clamp(a.z * p.s + p.vz * p.s * dt, 0.70, 8.10);
    p.speed = Math.hypot(p.vx, p.vz);
    if (p.airborne === 0) {
      // Landing knee-absorb deceleration
      p.brake = Math.max(p.brake, 0.12);
      p.vx *= 0.65;
      p.vz *= 0.65;
    }
    return;
  }

  const fat = fatigue(p), lac = lactate(p);
  const curSpd = Math.hypot(p.vx || 0, p.vz || 0);
  const d = Math.hypot(x, z);

  if (speed > 0 && curSpd > 3.2 && d > 0.01) {
    const dot = (p.vx * x + p.vz * z) / (curSpd * d);
    if (dot < -0.45) {
      p.brake = Math.max(p.brake, 0.14);
      p.vx *= 0.90;
      p.vz *= 0.90;
    }
  }

  // Global -20% movement speed + stamina impact (-24% glycolytic, -17% lactate)
  let effSpeed = speed * 0.80 * (1 - 0.24 * fat - 0.17 * lac);
  if (p.brake > 0) effSpeed *= 0.76;
  if (p.lungeSlow > 0) effSpeed *= 0.52;
  if ((p.charge || 0) > 0) effSpeed *= 0.78;

  // First-step explosiveness (acceleration responsiveness) declines realistically under fatigue
  const accelRate = Math.max(12, (p.brake > 0 ? 20 : 28) - 9 * fat - 6 * lac);
  const k = d === 0 ? 0 : Math.min(effSpeed / d, 1 / dt);
  const l = 1 - Math.exp(-dt * accelRate);
  const nvx = mix(p.vx || 0, x * k, l);
  const nvz = mix(p.vz || 0, z * k, l);
  p.ax = (nvx - (p.vx || 0)) / Math.max(0.004, dt);
  p.az = (nvz - (p.vz || 0)) / Math.max(0.004, dt);
  p.vx = nvx;
  p.vz = nvz;

  const ox = a.x, oz = a.z;
  a.x = clamp(a.x + p.vx * dt, -3.55, 3.55);
  a.z = p.s * clamp(a.z * p.s + p.vz * p.s * dt, 0.70, 8.10);
  if (speed > 0) recover(p, dt, Math.hypot(a.x - ox, a.z - oz) > 0.2 * dt);
  p.speed = Math.hypot(p.vx, p.vz);
  p.step += dt * p.speed * 3.88;
}

module.exports = { trajectory, sample, move, clamp, recover, finishPoint, strike, autoStroke, fatigue, lactate };
