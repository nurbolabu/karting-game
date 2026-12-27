// Track geometry: Catmull-Rom spline through control points, pre-sampled
// into a centerline with normals, cumulative lengths and corner speeds.

export type TrackId = 'snow' | 'serpentine' | 'ring';

export type Ambience = 'day' | 'night' | 'snow' | 'desert' | 'rain';

export interface TrackDef {
  id: TrackId;
  name: string;
  tagline: string;
  laps: number;
  width: number; // road width in world units
  grip: number; // road grip multiplier (snow/rain much lower -> sliding)
  topSpeed: number; // identical for every kart on this track
  ambience: Ambience;
  closed: boolean;
  points: [number, number][];
  theme: {
    bg: string;
    bgAlt: string;
    road: string;
    roadEdge: string;
    line: string;
    curbA: string;
    curbB: string;
    deco: string;
  };
}

export const TRACKS: Record<TrackId, TrackDef> = {
  snow: {
    id: 'snow',
    name: 'Зимний картодром',
    tagline: 'Новогодняя гонка под гирляндами и снегом',
    laps: 3,
    width: 208,
    grip: 0.48, topSpeed: 465, ambience: 'snow',
    closed: true,
    // Long sweeping corners only (radius >= 250). Start straight along the north edge:
    // ... final arc -> (760,620) -> START (1150,620) -> (1650,620) -> (2050,620) -> fast right sweeper ...
    points: [
      [1150, 620], [1650, 620], [2050, 620], [2240, 840], [2280, 1040], [2120, 1240],
      [1980, 1340], [1780, 1420], [1500, 1420], [1330, 1300], [1160, 1290], [1050, 1420], [850, 1380],
      [650, 1280], [500, 1040], [440, 950], [534, 724], [760, 620],
    ],
    theme: {
      bg: '#aebfd6', bgAlt: '#9db2ca', road: '#59616e', roadEdge: '#ffffff',
      line: '#dbeafe', curbA: '#38bdf8', curbB: '#ffffff', deco: '#2e5d43',
    },
  },
  serpentine: {
    id: 'serpentine',
    name: 'Серпантин',
    tagline: 'Шпилька и эски — точное руление',
    laps: 3,
    width: 196,
    grip: 0.55, topSpeed: 465, ambience: 'snow',
    closed: true,
    // Technical layout: start straight along the top edge with a kink, fast
    // right sweeper down, bottom straight, then an S-esses climb on the west
    // side back to the start. Narrower road — pilotage over top speed.
    points: [
      [1050, 700], [1500, 700], [1750, 760], [2050, 720],
      [2300, 880], [2280, 1120], [2050, 1320], [1750, 1420],
      [1350, 1420], [1120, 1420], [900, 1280], [760, 1100],
      [880, 920], [840, 780],
    ],
    theme: {
      bg: '#aebfd6', bgAlt: '#9db2ca', road: '#59616e', roadEdge: '#ffffff',
      line: '#dbeafe', curbA: '#38bdf8', curbB: '#ffffff', deco: '#2e5d43',
    },
  },
  ring: {
    id: 'ring',
    name: 'Скоростное кольцо',
    tagline: 'Длинные дуги и скоростная шикана',
    laps: 2,
    width: 208,
    grip: 0.44, topSpeed: 465, ambience: 'snow',
    closed: true,
    // Flowing fast ring: long bottom straight, big right-hand sweeper up,
    // top straight leftwards, a chicane kink before the west hairpin,
    // then a fast downhill back onto the start straight. Wide and slippery.
    points: [
      [1050, 1500], [1600, 1500], [2050, 1440], [2380, 1200], [2480, 880],
      [2320, 580], [1950, 450], [1650, 430], [1450, 500], [1530, 610],
      [1320, 750], [950, 860], [700, 980], [580, 1160], [700, 1330], [900, 1460],
    ],
    theme: {
      bg: '#aebfd6', bgAlt: '#9db2ca', road: '#59616e', roadEdge: '#ffffff',
      line: '#dbeafe', curbA: '#38bdf8', curbB: '#ffffff', deco: '#2e5d43',
    },
  },
};

export interface Sample {
  x: number; y: number;
  nx: number; ny: number; // left normal
  tx: number; ty: number; // tangent
  s: number; // cumulative length
  cornerSpeed: number; // optimal speed profile along the racing line
  raceOff: number; // racing-line lateral offset from centerline
}

/** Lateral acceleration limit (units/s^2) — identical for every kart. */
export const LAT_ACCEL_MAX = 620;

export interface BuiltTrack {
  def: TrackDef;
  samples: Sample[];
  length: number;
  bbox: { minX: number; minY: number; maxX: number; maxY: number };
}

const MAX_SPEED = 560;

function catmullRom(p0: [number, number], p1: [number, number], p2: [number, number], p3: [number, number], t: number): [number, number] {
  const t2 = t * t, t3 = t2 * t;
  const f = (a: number, b: number, c: number, d: number) =>
    0.5 * ((2 * b) + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
  return [f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])];
}

// Deterministic pseudo-random for decorations
function seeded(seed: number) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

export function buildTrack(def: TrackDef): BuiltTrack {
  // Chaikin corner-cutting (2 rounds) on the control polygon first: this
  // pre-rounds sharp reversals so the Catmull-Rom spline below cannot form
  // overshoot loops (which no amount of smoothing can undo).
  let cpts: [number, number][] = def.points.map(pt => [pt[0], pt[1]] as [number, number]);
  for (let iter = 0; iter < 2; iter++) {
    const out: [number, number][] = [];
    if (def.closed) {
      for (let i = 0; i < cpts.length; i++) {
        const a = cpts[i], b = cpts[(i + 1) % cpts.length];
        out.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25]);
        out.push([a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
      }
    } else {
      out.push(cpts[0]);
      for (let i = 0; i < cpts.length - 1; i++) {
        const a = cpts[i], b = cpts[i + 1];
        out.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25]);
        out.push([a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
      }
      out.push(cpts[cpts.length - 1]);
    }
    cpts = out;
  }
  const pts = cpts;
  const raw: [number, number][] = [];
  const segs = def.closed ? pts.length : pts.length - 1;
  const per = 90;
  for (let i = 0; i < segs; i++) {
    const p1 = pts[i];
    const p2 = pts[(i + 1) % pts.length];
    const p0 = def.closed ? pts[(i - 1 + pts.length) % pts.length] : pts[Math.max(0, i - 1)];
    const p3 = def.closed ? pts[(i + 2) % pts.length] : pts[Math.min(pts.length - 1, i + 2)];
    for (let j = 0; j < per; j++) raw.push(catmullRom(p0, p1, p2, p3, j / per));
  }
  if (!def.closed) raw.push(pts[pts.length - 1]);

  // Uniform resample (6 units) + Laplacian smoothing passes until the minimum
  // turn radius safely exceeds the road half-width. This guarantees the road
  // ribbon (and its white edge/centre lines) never folds into an X anywhere.
  if (def.closed) {
    const euclid = (a: [number, number], b: [number, number]) => Math.hypot(b[0] - a[0], b[1] - a[1]);
    const total = raw.reduce((acc, pt, i) => acc + euclid(pt, raw[(i + 1) % raw.length]), 0);
    const DS = 6;
    const count = Math.max(60, Math.round(total / DS));
    const uni: [number, number][] = [];
    let seg = 0, segPos = 0, acc = 0;
    for (let k = 0; k < count; k++) {
      const target = (k / count) * total;
      while (acc + segPos < target) {
        const a = raw[seg], b = raw[(seg + 1) % raw.length];
        const L = euclid(a, b) || 1e-6;
        if (acc + segPos + L < target) { acc += L; seg = (seg + 1) % raw.length; segPos = 0; }
        else break;
      }
      const a = raw[seg], b = raw[(seg + 1) % raw.length];
      const L = euclid(a, b) || 1e-6;
      const f = Math.max(0, Math.min(1, (target - acc) / L));
      uni.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]);
      segPos = target - acc;
    }
    raw.length = 0; raw.push(...uni);

    const minRadius = () => {
      let mr = Infinity;
      const m = raw.length;
      for (let i = 0; i < m; i++) {
        const a = raw[(i - 5 + m) % m], b = raw[i], c = raw[(i + 5) % m];
        const v1x = b[0] - a[0], v1y = b[1] - a[1], v2x = c[0] - b[0], v2y = c[1] - b[1];
        const m1 = Math.hypot(v1x, v1y) || 1, m2 = Math.hypot(v2x, v2y) || 1;
        const ang = Math.acos(Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / (m1 * m2))));
        if (ang > 1e-9) mr = Math.min(mr, ((m1 + m2) / 2) / ang);
      }
      return mr;
    };
    const needR = def.width / 2 * 1.5;
    for (let pass = 0; pass < 700; pass++) {
      const src = raw.map(pt => [pt[0], pt[1]] as [number, number]);
      const m = src.length;
      for (let i = 0; i < m; i++) {
        const a = src[(i - 1 + m) % m], c = src[(i + 1) % m];
        raw[i][0] += ((a[0] + c[0]) / 2 - raw[i][0]) * 0.28;
        raw[i][1] += ((a[1] + c[1]) / 2 - raw[i][1]) * 0.28;
      }
      if (pass % 20 === 19 && minRadius() > needR) break;
    }
  }

  const n = raw.length;
  const samples: Sample[] = [];
  let len = 0;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (let i = 0; i < n; i++) {
    const [x, y] = raw[i];
    const prev = raw[(i - 1 + n) % n];
    const next = raw[(i + 1) % n];
    if (i > 0) len += Math.hypot(x - prev[0], y - prev[1]);
    let tx = next[0] - prev[0], ty = next[1] - prev[1];
    const m = Math.hypot(tx, ty) || 1; tx /= m; ty /= m;
    samples.push({ x, y, nx: -ty, ny: tx, tx, ty, s: len, cornerSpeed: MAX_SPEED, raceOff: 0 });
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
  }
  if (def.closed) {
    const last = samples[n - 1], first = samples[0];
    len += Math.hypot(first.x - last.x, first.y - last.y);
  }

  // --- Racing line optimization: shift each sample laterally (coordinate
  // descent) to minimize path curvature => widest possible radius everywhere.
  const halfW = def.width / 2;
  const maxOff = Math.max(10, halfW - 28);
  const offs = new Array<number>(n).fill(0);
  const idxW = (i: number) => def.closed ? ((i % n) + n) % n : Math.max(0, Math.min(n - 1, i));
  const ptAt = (i: number, o: number): [number, number] => {
    const s = samples[idxW(i)];
    return [s.x + s.nx * o, s.y + s.ny * o];
  };
  const angAt = (i: number, oArr: number[]) => {
    const a = ptAt(i - 1, oArr[idxW(i - 1)]), b = ptAt(i, oArr[idxW(i)]), c = ptAt(i + 1, oArr[idxW(i + 1)]);
    const v1x = b[0] - a[0], v1y = b[1] - a[1], v2x = c[0] - b[0], v2y = c[1] - b[1];
    const m1 = Math.hypot(v1x, v1y) || 1, m2 = Math.hypot(v2x, v2y) || 1;
    return Math.acos(Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / (m1 * m2))));
  };
  const localCost = (i: number, oArr: number[]) => {
    let cost = 0;
    for (const j of [i - 1, i, i + 1]) { const a = angAt(j, oArr); cost += a * a; }
    const d1 = oArr[idxW(i)] - oArr[idxW(i - 1)], d2 = oArr[idxW(i + 1)] - oArr[idxW(i)];
    return cost + (d1 * d1 + d2 * d2) * 0.00004;
  };
  for (const step of [36, 18, 9, 4]) {
    for (let i = 0; i < n; i++) {
      if (!def.closed && (i < 10 || i >= n - 10)) continue;
      const cur = localCost(i, offs);
      for (const cand of [offs[i] - step, offs[i] + step]) {
        const clamped = Math.max(-maxOff, Math.min(maxOff, cand));
        if (clamped === offs[i]) continue;
        const prev = offs[i]; offs[i] = clamped;
        const c = localCost(i, offs);
        if (c < cur) break;
        offs[i] = prev;
      }
    }
  }
  // smooth the line so it has no kinks
  const sm = [...offs];
  for (let i = 0; i < n; i++) {
    if (!def.closed && (i < 2 || i >= n - 2)) continue;
    sm[i] = offs[i] * 0.5 + (offs[idxW(i - 1)] + offs[idxW(i + 1)]) * 0.25;
  }
  for (let i = 0; i < n; i++) { samples[i].raceOff = sm[i]; offs[i] = sm[i]; }

  // --- Speed profile along the racing line: v = sqrt(a_lat / curvature),
  // then longitudinal passes (braking backwards, accelerating forwards).
  const BRAKE_A = 520, ACCEL_A = 350;
  for (let i = 0; i < n; i++) {
    const a = ptAt(i - 3, offs[idxW(i - 3)]), b = ptAt(i, offs[idxW(i)]), c = ptAt(i + 3, offs[idxW(i + 3)]);
    const v1x = b[0] - a[0], v1y = b[1] - a[1], v2x = c[0] - b[0], v2y = c[1] - b[1];
    const m1 = Math.hypot(v1x, v1y) || 1, m2 = Math.hypot(v2x, v2y) || 1;
    const ang = Math.acos(Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / (m1 * m2))));
    const segLen = (m1 + m2) / 2;
    const kappa = segLen > 0 ? ang / segLen : 0;
    samples[i].cornerSpeed = kappa > 1e-9
      ? Math.max(140, Math.min(def.topSpeed, Math.sqrt(LAT_ACCEL_MAX * (0.35 + 0.65 * def.grip) / kappa)))
      : def.topSpeed;
  }
  const segDs: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = samples[i], b = samples[(i + 1) % n];
    segDs.push(def.closed || i < n - 1 ? Math.hypot(b.x - a.x, b.y - a.y) : 10);
  }
  for (let pass = 0; pass < 2; pass++) {
    for (let i = n - 1; i >= 0; i--) {
      const nxt = def.closed ? samples[(i + 1) % n] : (i + 1 < n ? samples[i + 1] : null);
      if (!nxt) continue;
      const allowed = Math.sqrt(nxt.cornerSpeed ** 2 + 2 * BRAKE_A * segDs[i]);
      if (samples[i].cornerSpeed > allowed) samples[i].cornerSpeed = allowed;
    }
    for (let i = 0; i < n; i++) {
      const prv = def.closed ? samples[(i - 1 + n) % n] : (i > 0 ? samples[i - 1] : null);
      if (!prv) continue;
      const allowed = Math.sqrt(prv.cornerSpeed ** 2 + 2 * ACCEL_A * segDs[(i - 1 + n) % n]);
      if (samples[i].cornerSpeed > allowed) samples[i].cornerSpeed = allowed;
    }
  }

  return { def, samples, length: len, bbox: { minX, minY, maxX, maxY } };
}

// Nearest centerline sample near a hint index (window search, wraps if closed)
export function nearestSample(track: BuiltTrack, x: number, y: number, hint: number): { idx: number; dist: number; lateral: number } {
  const { samples } = track;
  const n = samples.length;
  const WIN = 90;
  let best = hint, bestD2 = Infinity;
  for (let k = -WIN; k <= WIN; k++) {
    let i = hint + k;
    if (track.def.closed) i = ((i % n) + n) % n;
    else if (i < 0 || i >= n) continue;
    const dx = samples[i].x - x, dy = samples[i].y - y;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestD2) { bestD2 = d2; best = i; }
  }
  const s = samples[best];
  const lateral = (x - s.x) * s.nx + (y - s.y) * s.ny;
  return { idx: best, dist: Math.sqrt(bestD2), lateral };
}

export function sampleAtS(track: BuiltTrack, s: number): Sample {
  const { samples } = track;
  const n = samples.length;
  let target = s;
  if (track.def.closed) target = ((s % track.length) + track.length) % track.length;
  target = Math.max(0, Math.min(track.length - 0.001, target));
  let lo = 0, hi = n - 1;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (samples[mid].s < target) lo = mid + 1; else hi = mid; }
  return samples[Math.max(0, lo)];
}

export interface DecoRect { x: number; y: number; w: number; h: number; rot: number; shade: number }

export function makeDecorations(track: BuiltTrack): DecoRect[] {
  const rand = seeded(track.def.id.length * 977 + track.def.points.length * 131);
  const { minX, minY, maxX, maxY } = track.bbox;
  const pad = 420;
  const out: DecoRect[] = [];
  let guard = 0;
  while (out.length < (track.def.id === 'snow' ? 95 : 65) && guard++ < 4000) {
    const x = minX - pad + rand() * (maxX - minX + pad * 2);
    const y = minY - pad + rand() * (maxY - minY + pad * 2);
    const near = nearestSample(track, x, y, Math.floor(rand() * track.samples.length));
    // nearestSample local window can miss; do a coarse global check every 12th sample
    let minD = Infinity;
    for (let i = 0; i < track.samples.length; i += 12) {
      const d = Math.hypot(track.samples[i].x - x, track.samples[i].y - y);
      if (d < minD) minD = d;
    }
    void near;
    if (minD < track.def.width * 0.5 + 120) continue;
    const isCity = false;
    out.push({
      x, y,
      w: isCity ? 90 + rand() * 160 : 60 + rand() * 200,
      h: isCity ? 90 + rand() * 160 : 40 + rand() * 90,
      rot: isCity ? 0 : rand() * Math.PI,
      shade: rand(),
    });
  }
  return out;
}

export const RACER_NAMES = ['Артём', 'Мия', 'Дана', 'Тимур', 'Алина', 'Ерлан', 'София', 'Макс', 'Жанна', 'Олег'];
export const RACER_COLORS = ['#ff4757', '#2ed573', '#1e90ff', '#ffa502', '#eccc68', '#ff6b81', '#7bed9f', '#70a1ff', '#ff7f50', '#a55eea'];
