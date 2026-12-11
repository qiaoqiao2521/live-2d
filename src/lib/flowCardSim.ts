/**
 * Pure TypeScript port of layered25d/flowcard/spec.py & particle_sim.py
 * 120 Hz periodic dual-chamber damped fluid solver + real-time interactive card physics.
 */

export interface FlowCardConfig {
  slug: string;
  titleEn: string;
  titleCn: string;
  series: string;
  code: string;
  subtitle: string;
  editionTag: string;
  archiveLabel: string;
  blurb: string;
  accentPrimary: string;
  accentSecondary: string;
  faceCenterPx: [number, number]; // on 1260x1760 reference card
  faceRadiiPx: [number, number];
  particleSeed: number;
  fps: number;
  durationSec: number;
  simHz: number;
  webColorsRgb: string[];
}

export const DEFAULT_FLOWCARD_CONFIG: FlowCardConfig = {
  slug: 'seraphina_nocturne',
  titleEn: 'SERAPHINA',
  titleCn: '暮夜典藏 · 琉光',
  series: 'ARCHIVE',
  code: 'S—01',
  subtitle: 'COLLECTOR EDITION',
  editionTag: 'S-ARC / EDITION 001',
  archiveLabel: 'OPTICAL RELIQUARY',
  blurb: '透明流麻夹层随手势沉降，面部光学避让不糊眼，翻面可见独立背印与虹彩。',
  accentPrimary: '#94354b',
  accentSecondary: '#d5ad85',
  faceCenterPx: [630, 560],
  faceRadiiPx: [275, 285],
  particleSeed: 62197,
  fps: 24,
  durationSec: 4,
  simHz: 120,
  webColorsRgb: ['226,157,151', '247,221,157', '195,195,233', '239,231,217'],
};

export const CARD_OUTER_PX: [number, number][] = [
  [53, 0], [1207, 0], [1260, 53], [1260, 1707],
  [1207, 1760], [53, 1760], [0, 1707], [0, 53],
];

export const CARD_WINDOW_PX: [number, number][] = [
  [147, 168], [1113, 168], [1171, 226], [1171, 1343],
  [1113, 1401], [147, 1401], [89, 1343], [89, 226],
];

export interface FaceGuard {
  x: number;
  y: number;
  rx: number;
  ry: number;
}

export interface LiveParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  a: number;
  va: number;
  r: number;
  deep: boolean;
  hue: number;
  kind: number;
  seed: number;
  drag: number;
}

export interface PeriodicBakeReceipt {
  particleCount: number;
  framesNative: number;
  integrationStepsPerPeriod: number;
  maxPositionClosureError: number;
  maxVelocityClosureError: number;
  minFaceMargin120Hz: number;
  minWallMargin120Hz: number;
  pass: boolean;
  rearCount: number;
  frontCount: number;
}

export function createSeededRng(seedInput: number): () => number {
  let state = (Math.imul(seedInput >>> 0, 2654435761) ^ 0x9e3779b9) >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

export function computeCardGravity(pitchDeg: number, yawDeg: number, rollDeg: number, flipDeg = 0): [number, number] {
  const Q = Math.PI / 180;
  const rx = pitchDeg * Q;
  const ry = (yawDeg + flipDeg) * Q;
  const rz = rollDeg * Q;
  const gx = Math.sin(rz) * Math.cos(ry) + Math.cos(rz) * Math.sin(rx) * Math.sin(ry);
  const gy = Math.cos(rz) * Math.cos(rx);
  const n = Math.hypot(gx, gy) || 1;
  return [gx / n, gy / n];
}

export function isWithinFaceGuard(x: number, y: number, guard: FaceGuard, pad = 0): boolean {
  const dx = (x - guard.x) / (guard.rx + pad);
  const dy = (y - guard.y) / (guard.ry + pad);
  return dx * dx + dy * dy < 1;
}

export function getWebFaceGuard(cfg: FlowCardConfig): FaceGuard {
  return {
    x: cfg.faceCenterPx[0] * 0.5,
    y: cfg.faceCenterPx[1] * 0.5,
    rx: (cfg.faceRadiiPx[0] + 6) * 0.5,
    ry: (cfg.faceRadiiPx[1] + 9) * 0.5,
  };
}

export function initLiveParticles(cfg: FlowCardConfig): LiveParticle[] {
  const rand = createSeededRng(cfg.particleSeed);
  const fr = (a: number, b: number) => a + (b - a) * rand();
  const guard = getWebFaceGuard(cfg);
  const pts: LiveParticle[] = [];

  for (let i = 0; i < 166; i++) {
    const deep = i < 111;
    const r = deep ? fr(0.47, 1.75) : fr(0.55, 1.9);
    let y = fr(102, 685);
    let x = fr(62, 568);
    if (!deep && isWithinFaceGuard(x, y, guard, 16)) {
      x = x < guard.x ? fr(63, 153) : fr(486, 572);
    }
    const hue = rand() < 0.5 ? 1 : rand() < 0.55 ? 0 : 2;
    pts.push({
      x,
      y,
      vx: fr(-10, 10),
      vy: fr(2, 19),
      a: fr(0, 6.29),
      va: fr(-4, 4),
      r,
      deep,
      hue,
      kind: rand() < 0.25 ? 1 : 0,
      seed: fr(0, 6.29),
      drag: fr(1.3, 3.1),
    });
  }
  return pts;
}

export function stepLiveParticle(p: LiveParticle, dt: number, gx: number, gy: number, t: number): void {
  const side = Math.sin(t * 0.83 + p.seed) * 2.3;
  const still = Math.cos(p.seed + t * 0.49) * 1.6;
  const accel = p.deep ? 53 : 77;
  const drag = Math.exp(-p.drag * dt);
  p.vx = (p.vx + (accel * gx + side) * dt) * drag;
  p.vy = (p.vy + (accel * gy + still) * dt) * drag;
  p.x += p.vx * dt;
  p.y += p.vy * dt;
  p.a += p.va * dt;

  const lim = (v: number, a: number, b: number) => Math.max(a, Math.min(v, b));
  const margin = lim((111 - p.y) * 0.52, 0, 14) + lim((p.y - 669) * 0.52, 0, 13);
  const xmin = 48 + margin + p.r;
  const xmax = 582 - margin - p.r;
  const ymin = 81 + p.r;
  const ymax = 696 - p.r;

  if (p.x < xmin) {
    p.x = xmin;
    p.vx = Math.abs(p.vx) * 0.23;
  }
  if (p.x > xmax) {
    p.x = xmax;
    p.vx = -Math.abs(p.vx) * 0.23;
  }
  if (p.y < ymin) {
    p.y = ymin;
    p.vy = Math.abs(p.vy) * 0.22;
  }
  if (p.y > ymax) {
    p.y = ymax;
    p.vy = -Math.abs(p.vy) * 0.21;
    p.vx *= 0.982;
  }
}

/**
 * Rounded-box SDF (card local world space 2.52 x 3.52) matching particle_sim.py
 */
function wallSdf(px: number, py: number): number {
  const cx = 0.0;
  const cy = 0.225;
  const hx = 1.08;
  const hy = 1.295;
  const rad = 0.16;
  const qx = Math.abs(px - cx) - hx + rad;
  const qy = Math.abs(py - cy) - hy + rad;
  const ox = Math.max(qx, 0);
  const oy = Math.max(qy, 0);
  return Math.hypot(ox, oy) + Math.min(Math.max(qx, qy), 0) - rad;
}

function faceDistance(
  px: number,
  py: number,
  fcx: number,
  fcy: number,
  rx: number,
  ry: number
): number {
  const d = Math.hypot((px - fcx) / rx, (py - fcy) / ry) - 1.0;
  return d * Math.min(rx, ry);
}

/**
 * 120 Hz periodic damped fluid particle bake & QA audit (ported from particle_sim.py).
 * Verifies exact loop closure (< 1e-4), SDF wall containment (> 0), and face avoidance (> 0).
 */
export function runPeriodicBakeAudit(cfg: FlowCardConfig): PeriodicBakeReceipt {
  const hz = cfg.simHz;
  const fps = cfg.fps;
  const period = cfg.durationSec;
  const nSteps = hz * period;
  const outFrames = fps * period + 1;
  const dt = 1.0 / hz;

  const wPx = 1260;
  const hPx = 1760;
  const fcx = (cfg.faceCenterPx[0] / wPx) * 2.52 - 1.26;
  const fcy = 1.76 - (cfg.faceCenterPx[1] / hPx) * 3.52;
  const rxW = (cfg.faceRadiiPx[0] / wPx) * 2.52;
  const ryW = (cfg.faceRadiiPx[1] / hPx) * 3.52;

  const wallGuard = 0.013;
  const faceGuard = 0.024;

  // Precompute periodic projected gravity at 120 Hz
  const gravX = new Float64Array(nSteps);
  const gravY = new Float64Array(nSteps);
  for (let i = 0; i < nSteps; i++) {
    const t = (2 * Math.PI * i) / nSteps;
    const pxDeg = 21.1 * Math.sin(t) + 2.7 * Math.sin(2 * t);
    const pyDeg = 20.45 * Math.sin(2 * t) - 4.35 * Math.sin(t);
    const rx = (pxDeg * Math.PI) / 180;
    const ry = (pyDeg * Math.PI) / 180;
    gravX[i] = 9.81 * Math.sin(ry);
    gravY[i] = -9.81 * Math.sin(rx) * Math.cos(ry);
  }

  const rand = createSeededRng(cfg.particleSeed);
  const ru = (lo: number, hi: number) => lo + (hi - lo) * rand();

  const specs: Array<{ layer: 'rear' | 'front'; zone: 'crown' | 'sides' | 'basin'; count: number }> = [
    { layer: 'rear', zone: 'crown', count: 8 },
    { layer: 'rear', zone: 'sides', count: 16 },
    { layer: 'rear', zone: 'basin', count: 18 },
    { layer: 'front', zone: 'crown', count: 1 },
    { layer: 'front', zone: 'sides', count: 4 },
    { layer: 'front', zone: 'basin', count: 9 },
  ];

  let maxPErr = 0;
  let maxVErr = 0;
  let minFace = Infinity;
  let minWall = Infinity;
  let totalPlaced = 0;
  let rearCount = 0;
  let frontCount = 0;

  for (const grp of specs) {
    const faceRx = rxW * (grp.layer === 'rear' ? 0.76 : 0.84);
    const faceRy = ryW * (grp.layer === 'rear' ? 0.84 : 0.92);
    let placed = 0;
    let attempts = 0;

    while (placed < grp.count && attempts < grp.count * 40) {
      attempts++;
      const ph = ru(0, 2 * Math.PI);
      const off = ru(0, 2 * Math.PI);
      const swing = ru(-Math.PI, Math.PI);
      let bx: number;
      let by: number;
      if (grp.zone === 'crown') {
        bx = ru(-0.86, 0.86);
        by = ru(1.04, 1.34);
      } else if (grp.zone === 'sides') {
        bx = ru(0.66, 0.91) * (rand() < 0.5 ? -1 : 1);
        by = ru(-0.24, 0.98);
      } else {
        bx = ru(-0.88, 0.88);
        by = ru(-0.84, -0.22);
      }

      const ax = ru(0.065, 0.14);
      const ay = ru(0.048, 0.12);
      const pmult = rand() < 0.6 ? 1 : 2;
      const dir = rand() < 0.5 ? -1 : 1;
      const cs = Math.cos(swing);
      const sn = Math.sin(swing);

      const omega = 2 * Math.PI * ru(0.75, 1.15);
      const damping = ru(0.75, 1.02);
      const inertia = ru(0.45, 0.72);
      const stiff = omega * omega;
      const mdrag = 2 * damping * omega;
      const scale = grp.layer === 'rear' ? ru(0.011, 0.032) : ru(0.01, 0.024);

      let px = bx;
      let py = by;
      let vx = 0;
      let vy = 0;
      let q0x = 0;
      let q0y = 0;
      let v0x = 0;
      let v0y = 0;
      let wMin = Infinity;
      let fMin = Infinity;

      // 10 periodic warmup cycles + final audit cycle for tight loop closure
      for (let cycle = 0; cycle < 11; cycle++) {
        if (cycle === 10) {
          q0x = px;
          q0y = py;
          v0x = vx;
          v0y = vy;
        }
        for (let i = 0; i < nSteps; i++) {
          const t = (2 * Math.PI * i) / nSteps;
          const move = t * pmult * dir + ph;
          const u = ax * (Math.cos(move) + 0.12 * Math.cos(2 * move + off));
          const v = ay * (Math.sin(move) + 0.14 * Math.sin(2 * move - off));
          const tx = bx + u * cs - v * sn;
          const ty = by + u * sn + v * cs;

          const fx = stiff * tx + gravX[i] * inertia * 0.04;
          const fy = stiff * ty + gravY[i] * inertia * 0.04;

          vx += dt * (fx - stiff * px - mdrag * vx);
          vy += dt * (fy - stiff * py - mdrag * vy);
          px += dt * vx;
          py += dt * vy;

          if (cycle === 10) {
            const wm = -wallSdf(px, py) - scale - wallGuard;
            const fm = faceDistance(px, py, fcx, fcy, faceRx, faceRy) - scale - faceGuard;
            if (wm < wMin) wMin = wm;
            if (fm < fMin) fMin = fm;
          }
        }
      }

      if (wMin > 0.002 && fMin > 0.002) {
        const pErr = Math.max(Math.abs(px - q0x), Math.abs(py - q0y));
        const vErr = Math.max(Math.abs(vx - v0x), Math.abs(vy - v0y));
        if (pErr > maxPErr) maxPErr = pErr;
        if (vErr > maxVErr) maxVErr = vErr;
        if (wMin < minWall) minWall = wMin;
        if (fMin < minFace) minFace = fMin;
        placed++;
        totalPlaced++;
        if (grp.layer === 'rear') rearCount++;
        else frontCount++;
      }
    }
  }

  return {
    particleCount: totalPlaced,
    framesNative: outFrames,
    integrationStepsPerPeriod: nSteps,
    maxPositionClosureError: maxPErr,
    maxVelocityClosureError: maxVErr,
    minFaceMargin120Hz: minFace === Infinity ? 0 : minFace,
    minWallMargin120Hz: minWall === Infinity ? 0 : minWall,
    pass: totalPlaced >= 32 && maxPErr < 1e-4 && minFace > 0 && minWall > 0,
    rearCount,
    frontCount,
  };
}
