/**
 * Pure TypeScript port of layered25d/live2d/motion_solver.py & audio_viseme.py
 * 120 Hz N-strand damped hair inertia solver + Mandarin/English viseme & choreography generator.
 */

export interface HairStrandSpec {
  layerId: string;
  label: string;
  frequencyHz: number;
  dampingRatio: number;
  inertiaCoupling: number;
  gustDeg: number;
  phase: number;
}

export interface PuppetRigConfig {
  slug: string;
  title: string;
  fps: number;
  simHz: number;
  idleFrames: number;
  dialogueText: string;
  hairStrands: HairStrandSpec[];
}

export interface PuppetPose {
  f: number;
  time: number;
  head: [number, number, number]; // pitch, yaw, roll in radians
  breath: number;
  eye: ['open' | 'half' | 'closed', 'open' | 'half' | 'closed'];
  brow: ['neutral' | 'serious' | 'raised', 'neutral' | 'serious' | 'raised'];
  mouth: 'closed' | 'a' | 'e' | 'i' | 'o' | 'u' | 'smirk';
  mouthOpen: number;
  gazePx: [number, number];
  rms: number;
  hair: Record<string, [number, number, number]>;
  orbit: number;
}

export interface HairPhysicsReceipt {
  frequencyHz: number;
  dampingRatio: number;
  inertiaCoupling: number;
  gustDeg: number;
  peakDeg: number;
  peakFrame: number;
  integrationHz: number;
  outputFps: number;
}

export interface MotionSolution {
  mode: 'idle' | 'voiced';
  frames: number;
  fps: number;
  seconds: number;
  poses: PuppetPose[];
  qaFrames: Record<string, number>;
  physics: Record<string, HairPhysicsReceipt>;
}

export const DEFAULT_PUPPET_CONFIG: PuppetRigConfig = {
  slug: 'seraphina_live2d',
  title: '暮夜 2.5D 演出人偶',
  fps: 30,
  simHz: 120,
  idleFrames: 180,
  dialogueText: '夜幕降临时，请聆听星辉与光影的回响。Welcome to Layered 2.5D Studio.',
  hairStrands: [
    {
      layerId: 'back_hair',
      label: '后发长束 Back Hair',
      frequencyHz: 1.28,
      dampingRatio: 0.69,
      inertiaCoupling: 0.8,
      gustDeg: 0.66,
      phase: 0.25,
    },
    {
      layerId: 'side_locks',
      label: '鬓角侧发 Side Locks',
      frequencyHz: 1.85,
      dampingRatio: 0.71,
      inertiaCoupling: 0.68,
      gustDeg: 0.52,
      phase: 1.1,
    },
    {
      layerId: 'bangs_center',
      label: '前刘海 Center Bangs',
      frequencyHz: 2.46,
      dampingRatio: 0.73,
      inertiaCoupling: 0.56,
      gustDeg: 0.35,
      phase: -0.18,
    },
  ],
};

const VOWEL_ORDER = ['a', 'o', 'e', 'i', 'u'] as const;

export function textToVisemes(text: string): Array<'A' | 'E' | 'I' | 'O' | 'U'> {
  const visemes: Array<'A' | 'E' | 'I' | 'O' | 'U'> = [];
  const lower = text.toLowerCase();

  for (let i = 0; i < lower.length; i++) {
    const ch = lower[i];
    const code = ch.charCodeAt(0);
    if (ch >= 'a' && ch <= 'z') {
      if (VOWEL_ORDER.includes(ch as (typeof VOWEL_ORDER)[number])) {
        visemes.push(ch.toUpperCase() as 'A' | 'E' | 'I' | 'O' | 'U');
      }
    } else if (code >= 0x4e00 && code <= 0x9fff) {
      // Deterministic CJK character-to-viseme distribution matching audio_viseme.py fallback
      const v = VOWEL_ORDER[code % VOWEL_ORDER.length];
      visemes.push(v.toUpperCase() as 'A' | 'E' | 'I' | 'O' | 'U');
    }
  }
  return visemes.length > 0 ? visemes : ['A', 'E', 'O', 'I', 'U'];
}

function deg2rad(d: number): number {
  return (d * Math.PI) / 180;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function lerpKeyframes(tNorm: number, ks: number[], ys: [number, number, number][]): [number, number, number] {
  if (tNorm <= ks[0]) return [...ys[0]];
  const last = ks.length - 1;
  if (tNorm >= ks[last]) return [...ys[last]];
  let idx = 0;
  while (idx < last - 1 && tNorm > ks[idx + 1]) idx++;
  const span = Math.max(1e-6, ks[idx + 1] - ks[idx]);
  const u = (tNorm - ks[idx]) / span;
  // Smoothstep cubic Hermite interpolation
  const s = u * u * (3 - 2 * u);
  return [
    ys[idx][0] + (ys[idx + 1][0] - ys[idx][0]) * s,
    ys[idx][1] + (ys[idx + 1][1] - ys[idx][1]) * s,
    ys[idx][2] + (ys[idx + 1][2] - ys[idx][2]) * s,
  ];
}

function computeHeadCurve(
  mode: 'idle' | 'voiced',
  nSamples: number,
  simHz: number,
  duration: number
): [number, number, number][] {
  const out: [number, number, number][] = new Array(nSamples);
  const ks = [0.0, 0.105, 0.218, 0.306, 0.39, 0.485, 0.57, 0.68, 0.79, 0.88, 1.0];
  const ys: [number, number, number][] = [
    [0.0, 0.0, 0.0],
    [-0.4, 1.28, 1.05],
    [-1.25, 3.25, 1.75],
    [-0.18, 1.75, -0.61],
    [0.9, -1.3, -1.45],
    [2.02, -3.65, -1.91],
    [1.1, -2.1, -0.58],
    [-1.3, 0.65, 0.5],
    [-2.1, 3.6, 1.58],
    [-0.8, 1.85, 0.72],
    [0.0, 0.55, 0.1],
  ];

  for (let i = 0; i < nSamples; i++) {
    const t = i / simHz;
    if (mode === 'idle') {
      const phase = (t * 2 * Math.PI) / Math.max(duration, 1e-3);
      out[i] = [
        deg2rad(1.53 * Math.sin(phase * 2) * (0.83 + 0.17 * Math.cos(phase))),
        deg2rad(2.88 * Math.sin(phase)),
        deg2rad(1.44 * Math.sin(phase) * (0.79 + 0.2 * Math.sin(phase))),
      ];
    } else {
      const u = clamp(t / Math.max(duration, 1e-3), 0, 1);
      const [rx, ry, rz] = lerpKeyframes(u, ks, ys);
      out[i] = [
        deg2rad(clamp(rx, -2.5, 2.5)),
        deg2rad(clamp(ry, -4.0, 4.0)),
        deg2rad(clamp(rz, -2.0, 2.0)),
      ];
    }
  }
  if (mode === 'voiced' && nSamples > 0) {
    out[0] = [0, 0, 0];
  }
  return out;
}

function solveHairStrand120Hz(
  head: [number, number, number][],
  mode: 'idle' | 'voiced',
  strand: HairStrandSpec,
  simHz: number,
  fps: number
): [number, number, number][] {
  const dt = 1 / simHz;
  const stride = Math.max(1, Math.round(simHz / fps));
  const w = 2 * Math.PI * strand.frequencyHz;
  const n = head.length;

  // Warmup prefix matching motion_solver.py
  const beforeLen = mode === 'idle' ? (n - 1) * 2 : simHz;
  const cur: [number, number, number][] = new Array(beforeLen + n);
  if (mode === 'idle') {
    for (let i = 0; i < n - 1; i++) {
      cur[i] = head[i];
      cur[n - 1 + i] = head[i];
    }
  } else {
    for (let i = 0; i < beforeLen; i++) cur[i] = head[0];
  }
  for (let i = 0; i < n; i++) cur[beforeLen + i] = head[i];

  const total = cur.length;
  // Second-order numerical acceleration
  const acc: [number, number, number][] = new Array(total);
  for (let i = 0; i < total; i++) {
    const prev = cur[Math.max(0, i - 1)];
    const mid = cur[i];
    const next = cur[Math.min(total - 1, i + 1)];
    const invDt2 = 1 / (dt * dt);
    acc[i] = [
      (next[0] - 2 * mid[0] + prev[0]) * invDt2,
      (next[1] - 2 * mid[1] + prev[1]) * invDt2,
      (next[2] - 2 * mid[2] + prev[2]) * invDt2,
    ];
  }

  const vx = [0, 0, 0];
  const x = [0, 0, 0];
  const out: [number, number, number][] = new Array(total);
  const phi = strand.phase;
  const ampRad = deg2rad(strand.gustDeg);
  const axisScale = [0.76, 0.8, 1.2];

  for (let j = 0; j < total; j++) {
    const tm = (j - beforeLen) / simHz;
    const air = [
      ampRad * 0.36 * Math.sin((2 * Math.PI * tm) / 3.0 + phi),
      ampRad * 0.19 * Math.sin((2 * Math.PI * tm) / 6.0 + phi * 0.8),
      ampRad * (Math.sin((2 * Math.PI * tm) / 6.0 + phi) + 0.23 * Math.sin((2 * Math.PI * tm) / 2.0 + 1.4 * phi)),
    ];
    for (let k = 0; k < 3; k++) {
      const drive = -strand.inertiaCoupling * acc[j][k] * axisScale[k] + w * w * air[k];
      vx[k] += (drive - 2 * strand.dampingRatio * w * vx[k] - w * w * x[k]) * dt;
      x[k] += vx[k] * dt;
    }
    out[j] = [x[0], x[1], x[2]];
  }

  const slice = out.slice(total - n);
  const x0 = slice[0];
  const last = slice[slice.length - 1];
  const zeroed: [number, number, number][] = slice.map((p, idx) => {
    const dx = p[0] - x0[0];
    const dy = p[1] - x0[1];
    const dz = p[2] - x0[2];
    if (mode === 'idle') {
      const u = idx / Math.max(1, slice.length - 1);
      return [dx - u * (last[0] - x0[0]), dy - u * (last[1] - x0[1]), dz - u * (last[2] - x0[2])];
    }
    return [dx, dy, dz];
  });

  const downsampled: [number, number, number][] = [];
  for (let i = 0; i < zeroed.length; i += stride) {
    downsampled.push(zeroed[i]);
  }
  return downsampled;
}

export function solvePuppetMotion(config: PuppetRigConfig, mode: 'idle' | 'voiced'): MotionSolution {
  const fps = config.fps;
  const simHz = config.simHz;
  const stride = Math.max(1, Math.round(simHz / fps));
  const visemeSeq = textToVisemes(config.dialogueText);
  const nFrames = mode === 'idle' ? config.idleFrames : Math.max(120, Math.min(240, visemeSeq.length * 7 + 36));
  const dur = nFrames / fps;

  const head = computeHeadCurve(mode, nFrames * stride + 1, simHz, dur);
  const hairSols: Record<string, [number, number, number][]> = {};
  const physics: Record<string, HairPhysicsReceipt> = {};

  for (const strand of config.hairStrands) {
    const arr = solveHairStrand120Hz(head, mode, strand, simHz, fps);
    hairSols[strand.layerId] = arr;
    let peakRad = 0;
    let peakFrame = 0;
    for (let i = 0; i < arr.length; i++) {
      const norm = Math.hypot(arr[i][0], arr[i][1], arr[i][2]);
      if (norm > peakRad) {
        peakRad = norm;
        peakFrame = i;
      }
    }
    physics[strand.layerId] = {
      frequencyHz: strand.frequencyHz,
      dampingRatio: strand.dampingRatio,
      inertiaCoupling: strand.inertiaCoupling,
      gustDeg: strand.gustDeg,
      peakDeg: (peakRad * 180) / Math.PI,
      peakFrame,
      integrationHz: simHz,
      outputFps: fps,
    };
  }

  const blinkT =
    mode === 'idle'
      ? [dur * 0.21, dur * 0.73]
      : [0.08, 0.24, 0.4, 0.58, 0.77, 0.93].map((p) => dur * p);

  const eyeState = (fi: number, rightOffset: number): 'open' | 'half' | 'closed' => {
    let minDist = Infinity;
    for (const q of blinkT) {
      const d = Math.abs(fi - Math.round(q * fps) - rightOffset);
      if (d < minDist) minDist = d;
    }
    return minDist <= 1 ? 'closed' : minDist <= 3 ? 'half' : 'open';
  };

  const poses: PuppetPose[] = [];
  for (let i = 0; i <= nFrames; i++) {
    const sec = i / fps;
    const v = i / nFrames;
    const sq = 2 * Math.PI * v;

    let mouth: PuppetPose['mouth'] = 'closed';
    let mouthOpen = 0;
    let bl: PuppetPose['brow'][0] = 'neutral';
    let br: PuppetPose['brow'][1] = 'neutral';
    let breath = 0;
    let gaze: [number, number] = [0, 0];
    let orbit = 0;
    let rms = 0;

    if (mode === 'voiced') {
      const speaking = v > 0.08 && v < 0.86;
      const syllableWave = speaking ? Math.max(0, Math.sin(sec * Math.PI * 5.2) * 0.5 + 0.55) : 0;
      rms = speaking ? clamp(syllableWave * (0.65 + 0.35 * Math.sin(sec * 2.9)), 0, 1) : 0;
      const speechActive = rms > 0.16 && i < nFrames;
      if (speechActive) {
        const progress = clamp((v - 0.08) / 0.78, 0, 0.9999);
        const vis = visemeSeq[Math.floor(progress * visemeSeq.length)].toLowerCase() as 'a' | 'e' | 'i' | 'o' | 'u';
        mouth = vis;
        mouthOpen = clamp(rms * 1.15, 0.15, 1.0);
      } else if (v > 0.8 && v < 0.93) {
        mouth = 'smirk';
      }
      bl = (v > 0.23 && v < 0.34) || (v > 0.37 && v < 0.52) ? 'serious' : v > 0.59 && v < 0.74 ? 'raised' : 'neutral';
      br = (v > 0.25 && v < 0.33) || (v > 0.39 && v < 0.51) ? 'serious' : v > 0.61 && v < 0.65 ? 'raised' : 'neutral';
      breath = 0.5 - 0.5 * Math.cos(sec * Math.PI * 0.57);
      gaze = [
        4.2 * Math.sin(sq + 0.09) * Math.sin(Math.PI * v) + 0.7 * Math.sin(3 * sq),
        1.45 * Math.sin(sq * 2) * Math.sin(Math.PI * v),
      ];
      orbit = deg2rad(2.0) * Math.sin(sq);
    } else {
      mouth = i >= Math.floor(nFrames * 0.79) && i <= Math.floor(nFrames * 0.89) ? 'smirk' : 'closed';
      bl = i >= Math.floor(nFrames * 0.68) && i <= Math.floor(nFrames * 0.76) ? 'raised' : 'neutral';
      br = i >= Math.floor(nFrames * 0.31) && i <= Math.floor(nFrames * 0.38) ? 'raised' : 'neutral';
      breath = 0.5 - 0.5 * Math.cos(2 * sq);
      gaze = [2.45 * Math.sin(sq) + 0.41 * Math.sin(sq * 3), 1.12 * Math.sin(2 * sq)];
      orbit = 0;
    }

    if (i === 0) {
      breath = 0;
      mouth = 'closed';
      mouthOpen = 0;
      gaze = [0, 0];
      bl = 'neutral';
      br = 'neutral';
    }

    const hairFrame: Record<string, [number, number, number]> = {};
    for (const k of Object.keys(hairSols)) {
      hairFrame[k] = hairSols[k][Math.min(i, hairSols[k].length - 1)];
    }

    poses.push({
      f: i,
      time: Number(sec.toFixed(4)),
      head: head[Math.min(i * stride, head.length - 1)],
      breath,
      eye: [eyeState(i, 0), eyeState(i, 1)],
      brow: [bl, br],
      mouth,
      mouthOpen,
      gazePx: gaze,
      rms,
      hair: hairFrame,
      orbit,
    });
  }

  if (mode === 'idle') {
    poses[nFrames] = { ...poses[0], f: nFrames, time: Number(dur.toFixed(4)) };
  }

  const qaFrames: Record<string, number> = {
    neutral: 0,
    closed_eye: poses.findIndex((p, idx) => idx > 0 && p.eye[0] === 'closed' && p.eye[1] === 'closed'),
    brow_asymmetric: poses.findIndex((p, idx) => idx > 0 && p.brow[0] === 'raised' && p.brow[1] === 'neutral'),
    tilt: 1,
    hair_peak: 1,
  };
  if (qaFrames.closed_eye < 0) qaFrames.closed_eye = 1;
  if (qaFrames.brow_asymmetric < 0) qaFrames.brow_asymmetric = 1;

  let maxTilt = -1;
  let maxHair = -1;
  let maxMouthA = -1;
  let mouthAIdx = -1;
  for (let i = 1; i < nFrames; i++) {
    const h = poses[i].head;
    const tMag = Math.hypot(h[0] * 0.7, h[1] * 0.3, h[2] * 1.8);
    if (tMag > maxTilt) {
      maxTilt = tMag;
      qaFrames.tilt = i;
    }
    for (const v of Object.values(poses[i].hair)) {
      const hm = Math.hypot(v[0], v[1], v[2]);
      if (hm > maxHair) {
        maxHair = hm;
        qaFrames.hair_peak = i;
      }
    }
    if (mode === 'voiced' && poses[i].mouth === 'a' && poses[i].mouthOpen > maxMouthA) {
      maxMouthA = poses[i].mouthOpen;
      mouthAIdx = i;
    }
  }
  if (mode === 'voiced') {
    qaFrames.mouth_a = mouthAIdx > 0 ? mouthAIdx : Math.floor(nFrames * 0.25);
  }

  return {
    mode,
    frames: nFrames,
    fps,
    seconds: dur,
    poses,
    qaFrames,
    physics,
  };
}
