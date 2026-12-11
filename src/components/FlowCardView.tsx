import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FlipHorizontal2,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Upload,
} from 'lucide-react';
import {
  CARD_OUTER_PX,
  CARD_WINDOW_PX,
  DEFAULT_FLOWCARD_CONFIG,
  computeCardGravity,
  createSeededRng,
  getWebFaceGuard,
  initLiveParticles,
  isWithinFaceGuard,
  runPeriodicBakeAudit,
  stepLiveParticle,
  type FlowCardConfig,
  type LiveParticle,
  type PeriodicBakeReceipt,
} from '../lib/flowCardSim';
import { generateFlowCardPlates } from '../lib/demoAssets';
import { buildOfflineFlowCardHtml, triggerBlobDownload } from '../lib/offlineExporter';

const CANVAS_W = 630;
const CANVAS_H = 880;
const DEG2RAD = Math.PI / 180;

export const FlowCardView: React.FC = () => {
  const [config, setConfig] = useState<FlowCardConfig>(DEFAULT_FLOWCARD_CONFIG);
  const [customPortrait, setCustomPortrait] = useState<string | null>(null);
  const [flipped, setFlipped] = useState(false);
  const [paused, setPaused] = useState(false);
  const [jolts, setJolts] = useState(0);
  const [bakeReceipt, setBakeReceipt] = useState<PeriodicBakeReceipt | null>(null);
  const [eyeStateIdx, setEyeStateIdx] = useState(0);

  const sceneRef = useRef<HTMLDivElement | null>(null);
  const mountRef = useRef<HTMLDivElement | null>(null);
  const pinRef = useRef<HTMLDivElement | null>(null);
  const rearCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const foreCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const backCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const plates = useMemo(() => generateFlowCardPlates(config, customPortrait), [config, customPortrait]);

  const outerClipCss = useMemo(
    () =>
      `polygon(${CARD_OUTER_PX.map(([x, y]) => `${((x / 1260) * 100).toFixed(4)}% ${((y / 1760) * 100).toFixed(4)}%`).join(', ')})`,
    []
  );
  const windowClipCss = useMemo(
    () =>
      `polygon(${CARD_WINDOW_PX.map(([x, y]) => `${((x / 1260) * 100).toFixed(4)}% ${((y / 1760) * 100).toFixed(4)}%`).join(', ')})`,
    []
  );
  const faceGuardCss = useMemo(() => {
    const [fx, fy] = config.faceCenterPx;
    const [frx, fry] = config.faceRadiiPx;
    return `radial-gradient(ellipse ${(((frx + 15) / 1260) * 100).toFixed(4)}% ${(((fry + 19) / 1760) * 100).toFixed(4)}% at ${((fx / 1260) * 100).toFixed(4)}% ${((fy / 1760) * 100).toFixed(4)}%, transparent 0 88%, black 109%)`;
  }, [config.faceCenterPx, config.faceRadiiPx]);

  const simRef = useRef<{
    paused: boolean;
    flipped: boolean;
    angle: number;
    pitch: number;
    yaw: number;
    roll: number;
    targetPitch: number;
    targetYaw: number;
    targetRoll: number;
    clock: number;
    gx: number;
    gy: number;
    energy: number;
    pts: LiveParticle[];
    glints: Array<{ x: number; y: number; seed: number; r: number; hue: number }>;
    backMotes: Array<{ x: number; y: number; seed: number; r: number; hue: number }>;
    drag: { id: number; x: number; y: number; p: number; yaw: number; roll: number; dx: number; dy: number } | null;
    raf: number;
    last: number;
    eye: number;
  }>({
    paused: false,
    flipped: false,
    angle: 0,
    pitch: -6,
    yaw: -9,
    roll: 2.5,
    targetPitch: -6,
    targetYaw: -9,
    targetRoll: 2.5,
    clock: 0,
    gx: 0,
    gy: 1,
    energy: 0,
    pts: [],
    glints: [],
    backMotes: [],
    drag: null,
    raf: 0,
    last: 0,
    eye: 0,
  });

  const configRef = useRef(config);
  configRef.current = config;

  const paintLayers = useCallback(() => {
    const rearC = rearCanvasRef.current?.getContext('2d');
    const foreC = foreCanvasRef.current?.getContext('2d');
    const backC = backCanvasRef.current?.getContext('2d');
    if (!rearC || !foreC || !backC) return;

    const cfg = configRef.current;
    const run = simRef.current;
    const guard = getWebFaceGuard(cfg);
    const colors = cfg.webColorsRgb;

    const aperturePath = new Path2D(
      'M' + CARD_WINDOW_PX.map(([x, y]) => `${x * 0.5} ${y * 0.5}`).join('L') + 'Z'
    );

    const drawLiquid = (c: CanvasRenderingContext2D, lead: number, front: boolean) => {
      const [gx, gy] = computeCardGravity(run.pitch, run.yaw, run.roll, run.angle);
      const slope = Math.max(-0.24, Math.min(0.24, -gx / Math.max(0.7, gy)));
      const lineY = (x: number) =>
        681 + slope * (x - CANVAS_W * 0.5) + Math.sin(x * 0.017 + run.clock * (3.1 + lead) + lead) * (1.2 + run.energy * 3.3);
      c.beginPath();
      c.moveTo(44, lineY(44));
      for (let x = 53; x <= 586; x += 9) c.lineTo(x, lineY(x));
      c.lineTo(586, 713);
      c.lineTo(44, 713);
      c.closePath();
      const fill = c.createLinearGradient(0, 617, 0, 713);
      fill.addColorStop(0, 'rgba(147,102,145,0)');
      fill.addColorStop(0.54, front ? 'rgba(184,105,97,0.04)' : 'rgba(183,120,123,0.11)');
      fill.addColorStop(1, front ? 'rgba(123,59,82,0.14)' : 'rgba(130,61,94,0.2)');
      c.fillStyle = fill;
      c.fill();
    };

    const drawGrain = (c: CanvasRenderingContext2D, p: LiveParticle, front: boolean) => {
      const pulse = 0.56 + 0.44 * Math.sin(p.seed + p.a * 1.4 + run.yaw * 0.045 + run.roll * 0.031);
      let alpha = front ? 0.25 + 0.47 * pulse : 0.26 + 0.36 * pulse;
      if (p.hue === 2) alpha *= 0.73;
      c.fillStyle = `rgba(${colors[p.hue % colors.length]},${alpha.toFixed(3)})`;
      if (p.kind) {
        c.save();
        c.translate(p.x, p.y);
        c.rotate(p.a);
        c.beginPath();
        c.moveTo(-p.r * 1.35, 0);
        c.lineTo(0, -p.r * 0.48);
        c.lineTo(p.r * 1.35, 0);
        c.lineTo(0, p.r * 0.48);
        c.closePath();
        c.fill();
        c.restore();
      } else {
        c.beginPath();
        c.ellipse(p.x, p.y, p.r, p.r * 0.82, 0, 0, Math.PI * 2);
        c.fill();
      }
    };

    [rearC, foreC].forEach((c) => {
      c.clearRect(0, 0, CANVAS_W, CANVAS_H);
      c.save();
      c.clip(aperturePath);
    });

    drawLiquid(rearC, 0, false);
    drawLiquid(foreC, 0.3, true);

    for (const p of run.pts) {
      if (p.deep) drawGrain(rearC, p, false);
      else if (!isWithinFaceGuard(p.x, p.y, guard, 7)) drawGrain(foreC, p, true);
    }

    const yawR = run.yaw * DEG2RAD;
    const rollR = run.roll * DEG2RAD;
    const pitchR = run.pitch * DEG2RAD;
    for (const s of run.glints) {
      const x = s.x + Math.sin(run.clock * 0.78 + s.seed) * 4;
      const y = s.y + Math.cos(run.clock * 0.45 + s.seed) * 5;
      const amp = Math.max(0, (Math.sin(s.seed + run.clock * 1.14 + yawR * 2.5 + rollR * 3) - 0.4) * 0.93);
      const target = isWithinFaceGuard(x, y, guard, 14) ? rearC : foreC;
      if (amp > 0.01) {
        const r = s.r * (0.75 + amp * 0.35);
        target.save();
        target.translate(x, y);
        target.rotate(0.13 + s.seed * 0.03);
        target.fillStyle = `rgba(${colors[s.hue % colors.length]},${(amp * (target === rearC ? 0.5 : 0.65)).toFixed(3)})`;
        target.beginPath();
        target.moveTo(-r, 0);
        target.quadraticCurveTo(-0.48, -0.5, 0, -r * 1.3);
        target.quadraticCurveTo(0.57, -0.49, r, 0);
        target.quadraticCurveTo(0.52, 0.58, 0, r * 1.3);
        target.quadraticCurveTo(-0.48, 0.51, -r, 0);
        target.fill();
        target.restore();
      }
    }

    // Face protection optical mask on front chamber
    foreC.globalCompositeOperation = 'destination-out';
    foreC.fillStyle = '#000';
    foreC.beginPath();
    foreC.ellipse(guard.x, guard.y, guard.rx, guard.ry, 0, 0, Math.PI * 2);
    foreC.fill();
    foreC.globalCompositeOperation = 'source-over';

    rearC.restore();
    foreC.restore();

    // Reverse motes
    backC.clearRect(0, 0, CANVAS_W, CANVAS_H);
    for (const m of run.backMotes) {
      const q = 0.5 + 0.5 * Math.sin(m.seed + run.clock * 0.91 + yawR * 3.2 + pitchR * 2);
      backC.fillStyle = `rgba(${colors[m.hue % colors.length]},${(q * 0.32).toFixed(3)})`;
      backC.beginPath();
      backC.arc(m.x, m.y, m.r, 0, Math.PI * 2);
      backC.fill();
    }
  }, []);

  // Re-initialize particles when seed or face guard changes
  useEffect(() => {
    const run = simRef.current;
    const rand = createSeededRng(config.particleSeed + 7);
    const fr = (a: number, b: number) => a + (b - a) * rand();
    run.pts = initLiveParticles(config);
    run.glints = Array.from({ length: 27 }, (_, j) => ({
      x: fr(59, 571),
      y: fr(93, 690),
      seed: fr(0, 6.29),
      r: fr(1.5, 5.6),
      hue: j % config.webColorsRgb.length,
    }));
    run.backMotes = Array.from({ length: 45 }, (_, j) => ({
      x: fr(54, 576),
      y: fr(68, 827),
      seed: fr(0, 6.29),
      r: fr(0.4, 1.5),
      hue: j % config.webColorsRgb.length,
    }));
    paintLayers();
  }, [config.particleSeed, config.faceCenterPx, config.faceRadiiPx, config.webColorsRgb, paintLayers]);

  // Keep simulation flags synced
  useEffect(() => {
    simRef.current.flipped = flipped;
    simRef.current.paused = paused;
  }, [flipped, paused]);

  // Main 30fps-capped animation loop (smooth + CPU friendly in headless environments)
  useEffect(() => {
    let active = true;
    const run = simRef.current;
    let lastPaint = 0;

    const tick = (t: number) => {
      if (!active) return;
      run.raf = 0;
      const raw = run.last ? (t - run.last) * 0.001 : 1 / 60;
      const dt = Math.max(0, Math.min(0.12, raw));
      run.last = t;

      const oldPitch = run.pitch;
      const oldYaw = run.yaw;
      const oldAngle = run.angle;

      const f = 1 - Math.exp(-11 * dt);
      const s = 1 - Math.exp(-12.3 * dt);
      run.pitch += (run.targetPitch - run.pitch) * f;
      run.yaw += (run.targetYaw - run.yaw) * f;
      run.roll += (run.targetRoll - run.roll) * f;
      run.angle += ((run.flipped ? 180 : 0) - run.angle) * s;

      if (!run.paused) {
        run.clock += dt;
        run.energy *= Math.exp(-5 * dt);
        const [gx, gy] = computeCardGravity(run.pitch, run.yaw, run.roll, run.angle);
        run.gx = gx;
        run.gy = gy;
        const ix = run.yaw - oldYaw + (run.angle - oldAngle) * 0.8;
        const iy = run.pitch - oldPitch;
        if (Math.abs(ix) + Math.abs(iy) > 0.09) {
          for (const p of run.pts) {
            p.vx -= ix * (p.deep ? 0.57 : 1.2);
            p.vy += iy * (p.deep ? 0.53 : 1.3);
          }
        }
        const steps = Math.max(1, Math.ceil(dt * 72));
        const sub = dt / steps;
        for (let j = 1; j <= steps; j++) {
          for (const p of run.pts) stepLiveParticle(p, sub, gx, gy, run.clock - dt + j * sub);
        }

        // Procedural 3-state blink cadence
        const ph = (run.clock + 0.75) % 6.4;
        const nextEye = ph > 3.13 && ph < 3.38 ? (ph > 3.2 && ph < 3.3 ? 2 : 1) : 0;
        if (nextEye !== run.eye) {
          run.eye = nextEye;
          setEyeStateIdx(nextEye);
        }
      }

      const impulse = run.paused ? 0 : Math.sin(run.clock * 45) * run.energy;
      if (mountRef.current) {
        mountRef.current.style.transform = `rotateZ(${(run.roll + impulse * 0.7).toFixed(2)}deg) rotateX(${(run.pitch + impulse * 0.42).toFixed(2)}deg) rotateY(${run.yaw.toFixed(2)}deg)`;
        const lx = Math.max(5, Math.min(95, 52 + run.yaw * 1.4 - run.roll * 0.37));
        const ly = Math.max(5, Math.min(95, 52 + run.pitch * 1.62));
        mountRef.current.style.setProperty('--light-x', `${lx.toFixed(2)}%`);
        mountRef.current.style.setProperty('--light-y', `${ly.toFixed(2)}%`);
        mountRef.current.style.setProperty('--sweep', `${(126 - 1.15 * run.yaw + run.roll + run.pitch * 0.32).toFixed(2)}deg`);
      }
      if (pinRef.current) {
        pinRef.current.style.transform = `rotateY(${run.angle.toFixed(3)}deg)`;
      }

      if (!run.paused && t - lastPaint >= 30) {
        paintLayers();
        lastPaint = t;
      }
      run.raf = requestAnimationFrame(tick);
    };

    run.raf = requestAnimationFrame(tick);
    return () => {
      active = false;
      if (run.raf) cancelAnimationFrame(run.raf);
      run.raf = 0;
    };
  }, [paintLayers]);

  const handleShake = useCallback(() => {
    const run = simRef.current;
    if (run.paused) return;
    run.energy = Math.max(run.energy, 1);
    const rand = createSeededRng(Date.now());
    const fr = (a: number, b: number) => a + (b - a) * rand();
    for (const p of run.pts) {
      p.vy -= fr(86, 167) * (p.deep ? 0.66 : 1);
      p.vx += fr(-72, 72) + run.gx * 46;
      p.va += fr(-4, 4);
    }
    setJolts((j) => j + 1);
  }, []);

  const handleReset = useCallback(() => {
    setFlipped(false);
    const run = simRef.current;
    run.targetPitch = -6;
    run.targetYaw = -9;
    run.targetRoll = 2.5;
  }, []);

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if (target?.tagName === 'BUTTON' && (e.key === ' ' || e.key === 'Enter')) return;
      const k = e.key.toLowerCase();
      if (k === ' ' || k === 'f') {
        e.preventDefault();
        setFlipped((v) => !v);
      } else if (k === 's') {
        e.preventDefault();
        handleShake();
      } else if (k === 'r') {
        e.preventDefault();
        handleReset();
      } else if (k === 'p') {
        e.preventDefault();
        setPaused((v) => !v);
      } else if (k.startsWith('arrow')) {
        e.preventDefault();
        const dx = k === 'arrowleft' ? -1 : k === 'arrowright' ? 1 : 0;
        const dy = k === 'arrowup' ? -1 : k === 'arrowdown' ? 1 : 0;
        const run = simRef.current;
        run.targetYaw = Math.max(-28, Math.min(28, run.targetYaw + dx * 6.5));
        run.targetRoll = Math.max(-18, Math.min(18, run.targetRoll + dx * 4.5));
        run.targetPitch = Math.max(-20, Math.min(18, run.targetPitch + dy * 5));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handleReset, handleShake]);

  const activePortraitSrc =
    eyeStateIdx === 2 ? plates.portraitClosed : eyeStateIdx === 1 ? plates.portraitHalf : plates.portraitOpen;

  const handleRunBakeAudit = () => {
    const receipt = runPeriodicBakeAudit(config);
    setBakeReceipt(receipt);
  };

  const handleExportHtml = () => {
    const html = buildOfflineFlowCardHtml(config, plates);
    triggerBlobDownload(`${config.slug}_Interactive.html`, new Blob([html], { type: 'text/html;charset=utf-8' }));
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_360px] flex-1 min-h-0 lg:overflow-hidden">
      {/* Main Interactive Flow Card Gallery */}
      <div className="relative flex flex-col justify-between p-5 lg:px-10 lg:py-6 overflow-hidden">
        <div className="grid grid-cols-1 xl:grid-cols-[240px_minmax(0,1fr)] gap-6 items-center flex-1">
          {/* Editorial Left Column */}
          <section className="flex flex-col gap-2">
            <p className="font-mono-tech text-[10px] tracking-[0.22em] uppercase text-[#d5ad85] m-0">
              {config.editionTag}
            </p>
            <h1 className="font-display-serif text-4xl xl:text-5xl tracking-tight text-[#ece8df] leading-[0.98] my-1">
              {config.titleEn}
            </h1>
            <p className="text-xl tracking-widest text-[#d7c1b1] m-0">{config.titleCn}</p>
            <p className="font-mono-tech text-[11px] tracking-[0.22em] uppercase text-[#b99a84] mt-1">
              {config.subtitle}
            </p>
            <div className="h-px w-20 bg-gradient-to-r from-[#d5ad85] to-transparent my-3" />
            <p className="text-xs leading-relaxed text-[#a6a0a5] m-0 max-w-[240px]">{config.blurb}</p>

            <dl className="mt-4 pt-3 border-t border-white/10 grid gap-2 text-xs">
              <div>
                <dt className="text-[#e6d6cc] font-medium">
                  <span className="font-mono-tech text-[10px] text-[#d5ad85] mr-2">01</span>镜面偏光薄膜
                </dt>
                <dd className="text-[11px] text-[#9aa0b2] ml-6">随倾角实时扫光与金属折射</dd>
              </div>
              <div>
                <dt className="text-[#e6d6cc] font-medium">
                  <span className="font-mono-tech text-[10px] text-[#d5ad85] mr-2">02</span>双腔流麻夹层
                </dt>
                <dd className="text-[11px] text-[#9aa0b2] ml-6">166 颗珠光粒子按重力沉降</dd>
              </div>
              <div>
                <dt className="text-[#e6d6cc] font-medium">
                  <span className="font-mono-tech text-[10px] text-[#d5ad85] mr-2">03</span>面部保护光窗
                </dt>
                <dd className="text-[11px] text-[#9aa0b2] ml-6">前景闪粉自动避让面部区域</dd>
              </div>
            </dl>
          </section>

          {/* Center 3D Card Stage */}
          <section className="flex flex-col items-center justify-center">
            <div
              ref={sceneRef}
              tabIndex={0}
              role="group"
              aria-label="流麻收藏卡交互舞台。方向键倾斜，空格翻面，S轻摇，R复位，P暂停。"
              className="flow-scene relative grid place-items-center w-full max-w-[440px] py-4 select-none outline-none"
              onPointerMove={(e) => {
                if (e.pointerType !== 'mouse' || simRef.current.drag) return;
                const rect = e.currentTarget.getBoundingClientRect();
                const nx = Math.max(-1, Math.min(1, (e.clientX - (rect.left + rect.width * 0.5)) / (rect.width * 0.42)));
                const ny = Math.max(-1, Math.min(1, (e.clientY - (rect.top + rect.height * 0.48)) / (rect.height * 0.44)));
                simRef.current.targetYaw = nx * 24;
                simRef.current.targetPitch = -ny * 17 - 2;
                simRef.current.targetRoll = nx * 15;
              }}
              onPointerLeave={(e) => {
                if (e.pointerType === 'mouse' && !simRef.current.drag) {
                  simRef.current.targetPitch = -6;
                  simRef.current.targetYaw = -9;
                  simRef.current.targetRoll = 2.5;
                }
              }}
            >
              <div
                ref={mountRef}
                data-testid="flowcard-mount"
                data-side={flipped ? 'back' : 'front'}
                className="flow-mount relative w-[min(74vw,330px)] aspect-[63/88] cursor-grab active:cursor-grabbing"
                style={{ transform: 'rotateZ(2.5deg) rotateX(-6deg) rotateY(-9deg)' }}
                onPointerDown={(e) => {
                  if (e.button !== 0 && e.pointerType === 'mouse') return;
                  const run = simRef.current;
                  run.drag = {
                    id: e.pointerId,
                    x: e.clientX,
                    y: e.clientY,
                    p: run.pitch,
                    yaw: run.yaw,
                    roll: run.roll,
                    dx: 0,
                    dy: 0,
                  };
                  e.currentTarget.setPointerCapture(e.pointerId);
                }}
                onPointerMove={(e) => {
                  const d = simRef.current.drag;
                  if (!d || d.id !== e.pointerId) return;
                  d.dx = e.clientX - d.x;
                  d.dy = e.clientY - d.y;
                  simRef.current.targetYaw = Math.max(-28, Math.min(28, d.yaw + d.dx * 0.198));
                  simRef.current.targetPitch = Math.max(-20, Math.min(18, d.p - d.dy * 0.172));
                  simRef.current.targetRoll = Math.max(-18, Math.min(18, d.roll + d.dx * 0.153));
                }}
                onPointerUp={(e) => {
                  const d = simRef.current.drag;
                  if (!d || d.id !== e.pointerId) return;
                  simRef.current.drag = null;
                  if (Math.hypot(d.dx, d.dy) > 80) handleShake();
                }}
              >
                <div ref={pinRef} className="flow-pin absolute inset-0">
                  {/* Metallic Card Edge Extrusions */}
                  {[-4.5, -3.0, -1.6, -0.3].map((edge, idx) => (
                    <div
                      key={edge}
                      className="flow-extrusion"
                      style={{
                        clipPath: outerClipCss,
                        transform: `translateZ(${edge}px)`,
                        background:
                          idx === 0
                            ? 'linear-gradient(127deg,#34252d,#3b2d38 55%,#795452)'
                            : 'linear-gradient(132deg,#7e7076,#271e29 28%,#4c444e 62%,#8e584e)',
                        outline: '1px solid #3c3039',
                      }}
                    />
                  ))}

                  {/* FRONT 7-LAYER OPTICAL STACK */}
                  <div className="flow-face flow-face-front">
                    <div className="flow-layer" style={{ transform: 'translateZ(0.1px)' }}>
                      <img src={plates.windowBack} alt="" className="w-full h-full object-fill" />
                    </div>
                    <div className="flow-layer" style={{ transform: 'translateZ(1.0px)', clipPath: windowClipCss }}>
                      <img src={plates.foilBack} alt="" className="w-full h-full object-fill" />
                    </div>
                    <canvas
                      ref={rearCanvasRef}
                      width={CANVAS_W}
                      height={CANVAS_H}
                      className="flow-layer"
                      style={{ transform: 'translateZ(1.8px)' }}
                    />
                    <div className="flow-layer" style={{ transform: 'translateZ(3.15px)' }}>
                      <img src={activePortraitSrc} alt={config.titleCn} className="w-full h-full object-fill" />
                    </div>
                    <div
                      className="flow-layer"
                      style={{
                        transform: 'translateZ(4.3px)',
                        clipPath: windowClipCss,
                        WebkitMaskImage: faceGuardCss,
                        maskImage: faceGuardCss,
                      }}
                    >
                      <img src={plates.foilFront} alt="" className="w-full h-full object-fill" />
                    </div>
                    <canvas
                      ref={foreCanvasRef}
                      width={CANVAS_W}
                      height={CANVAS_H}
                      className="flow-layer"
                      style={{ transform: 'translateZ(4.8px)' }}
                    />
                    <div
                      className="flow-layer"
                      style={{
                        transform: 'translateZ(6.4px)',
                        clipPath: windowClipCss,
                        WebkitMaskImage: faceGuardCss,
                        maskImage: faceGuardCss,
                        background:
                          'linear-gradient(var(--sweep,125deg),transparent 0 16%,rgba(187,167,184,0.06) 19%,rgba(255,243,223,0.34) 20.3%,rgba(102,103,142,0.14) 21%,transparent 25% 74%,rgba(242,206,174,0.12) 77%,rgba(255,244,222,0.36) 78%,transparent 81%)',
                        backgroundSize: '160% 130%',
                        backgroundPosition: 'var(--light-x,50%) var(--light-y,50%)',
                        opacity: 0.78,
                      }}
                    />
                    <div className="flow-layer" style={{ transform: 'translateZ(7.8px)' }}>
                      <img src={plates.chromeFront} alt="" className="w-full h-full object-fill" />
                    </div>
                  </div>

                  {/* REVERSE FACE */}
                  <div className="flow-face flow-face-back">
                    <div className="flow-layer" style={{ transform: 'translateZ(5.1px)' }}>
                      <img src={plates.backPlate} alt="" className="w-full h-full object-fill" />
                    </div>
                    <canvas
                      ref={backCanvasRef}
                      width={CANVAS_W}
                      height={CANVAS_H}
                      className="flow-layer"
                      style={{ transform: 'translateZ(6.15px)' }}
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Action Bar */}
            <div className="flex flex-wrap items-center justify-center gap-2 mt-2" role="group" aria-label="流麻卡操作">
              <button
                type="button"
                aria-pressed={flipped}
                onClick={() => setFlipped((v) => !v)}
                className="px-4 py-2 rounded text-xs font-medium bg-[#4a2731] border border-[#af696e] text-[#f6e1ce] hover:bg-[#5c313d] transition flex items-center gap-1.5 cursor-pointer"
              >
                <FlipHorizontal2 className="w-3.5 h-3.5" />
                {flipped ? '翻回正面' : '翻到背面'}
              </button>
              <button
                type="button"
                onClick={handleShake}
                className="px-3.5 py-2 rounded text-xs bg-[#1a151e] border border-[#f5dbc533] text-[#d9c9bc] hover:border-[#e1a484] transition flex items-center gap-1.5 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                轻摇 (S)
              </button>
              <button
                type="button"
                onClick={handleReset}
                className="px-3.5 py-2 rounded text-xs bg-[#1a151e] border border-[#f5dbc533] text-[#d9c9bc] hover:border-[#e1a484] transition flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                复位 (R)
              </button>
              <button
                type="button"
                aria-pressed={paused}
                onClick={() => setPaused((v) => !v)}
                className="px-3.5 py-2 rounded text-xs bg-[#1a151e] border border-[#f5dbc533] text-[#d9c9bc] hover:border-[#e1a484] transition flex items-center gap-1.5 cursor-pointer"
              >
                {paused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                {paused ? '恢复' : '暂停'}
              </button>
            </div>

            <p className="font-mono-tech text-[11px] tracking-[0.16em] text-[#b09fa5] mt-3 mb-0">
              <b className="text-[#edc5a8] font-normal">{flipped ? '背面 REVERSE' : '正面 FRONT'}</b>
              {' · '}
              {config.code} / OPTICAL CARD · 轻摇 {jolts} 次
            </p>
          </section>
        </div>
      </div>

      {/* Right Spec, Face Guard & 120 Hz Bake QA Sidebar */}
      <aside className="border-t lg:border-t-0 lg:border-l border-white/10 bg-[#151720] p-4 overflow-y-auto flex flex-col gap-3.5">
        <section className="bg-[#1c1f2b] border border-white/10 rounded-lg p-3 flex flex-col gap-2.5">
          <div className="flex items-center justify-between font-mono-tech text-[11px] uppercase tracking-wider text-[#d9a679]">
            <span>卡面参数配置</span>
            <span className="text-[#9aa0b2]">FlowCardSpec</span>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="fc-title-en" className="block text-[11px] text-[#9aa0b2] mb-1">英文标题</label>
              <input
                id="fc-title-en"
                type="text"
                value={config.titleEn}
                onChange={(e) => setConfig((c) => ({ ...c, titleEn: e.target.value }))}
                className="w-full px-2.5 py-1.5 rounded bg-[#10121a] border border-white/12 text-xs text-[#ece8df]"
              />
            </div>
            <div>
              <label htmlFor="fc-code" className="block text-[11px] text-[#9aa0b2] mb-1">典藏编号</label>
              <input
                id="fc-code"
                type="text"
                value={config.code}
                onChange={(e) => setConfig((c) => ({ ...c, code: e.target.value }))}
                className="w-full px-2.5 py-1.5 rounded bg-[#10121a] border border-white/12 text-xs text-[#ece8df]"
              />
            </div>
          </div>

          <div>
            <label htmlFor="fc-title-cn" className="block text-[11px] text-[#9aa0b2] mb-1">中文角色名</label>
            <input
              id="fc-title-cn"
              type="text"
              value={config.titleCn}
              onChange={(e) => setConfig((c) => ({ ...c, titleCn: e.target.value }))}
              className="w-full px-2.5 py-1.5 rounded bg-[#10121a] border border-white/12 text-xs text-[#ece8df]"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <label className="flex items-center justify-between px-2.5 py-1.5 rounded bg-[#10121a] border border-white/10 text-xs">
              <span>主色 Accent</span>
              <input
                type="color"
                value={config.accentPrimary}
                onChange={(e) => setConfig((c) => ({ ...c, accentPrimary: e.target.value }))}
                className="w-6 h-5 bg-transparent border-0 cursor-pointer"
              />
            </label>
            <label className="flex items-center justify-between px-2.5 py-1.5 rounded bg-[#10121a] border border-white/10 text-xs">
              <span>烫金 Foil</span>
              <input
                type="color"
                value={config.accentSecondary}
                onChange={(e) => setConfig((c) => ({ ...c, accentSecondary: e.target.value }))}
                className="w-6 h-5 bg-transparent border-0 cursor-pointer"
              />
            </label>
          </div>

          <div className="flex items-center justify-between gap-2 px-2.5 py-2 rounded bg-[#10121a] border border-white/10">
            <div className="min-w-0">
              <div className="text-xs text-[#d6dae4]">透明立绘替换</div>
              <div className="font-mono-tech text-[10px] text-[#9aa0b2] truncate">
                {customPortrait ? '已载入自定义立绘' : '内置 3 态眨眼立绘'}
              </div>
            </div>
            <label className="shrink-0 px-2.5 py-1 rounded border border-white/12 bg-[#1b1f2c] text-[11px] hover:border-[#d9a679] cursor-pointer flex items-center gap-1">
              <Upload className="w-3 h-3" />
              上传
              <input
                type="file"
                accept="image/*"
                aria-label="上传流麻卡立绘"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  const reader = new FileReader();
                  reader.onload = () => {
                    if (typeof reader.result === 'string') setCustomPortrait(reader.result);
                  };
                  reader.readAsDataURL(file);
                }}
              />
            </label>
          </div>
        </section>

        <section className="bg-[#1c1f2b] border border-white/10 rounded-lg p-3 flex flex-col gap-2">
          <div className="flex items-center justify-between font-mono-tech text-[11px] uppercase tracking-wider text-[#d9a679]">
            <span>面部防眩光避让区</span>
            <span className="text-[#9aa0b2]">Ellipse Mask</span>
          </div>

          <div className="grid grid-cols-[1fr_auto] gap-x-2 gap-y-0.5 items-center">
            <label htmlFor="fg-y" className="text-xs text-[#cfd4e0]">面部中心 Y (px)</label>
            <output className="font-mono-tech text-[11px] text-[#d9a679]">{config.faceCenterPx[1]}</output>
            <input
              id="fg-y"
              type="range"
              min={320}
              max={920}
              step={10}
              value={config.faceCenterPx[1]}
              onChange={(e) =>
                setConfig((c) => ({ ...c, faceCenterPx: [c.faceCenterPx[0], Number(e.target.value)] }))
              }
              className="col-span-2 studio-range"
            />
          </div>

          <div className="grid grid-cols-[1fr_auto] gap-x-2 gap-y-0.5 items-center">
            <label htmlFor="fg-rx" className="text-xs text-[#cfd4e0]">避让半径 RX (px)</label>
            <output className="font-mono-tech text-[11px] text-[#d9a679]">{config.faceRadiiPx[0]}</output>
            <input
              id="fg-rx"
              type="range"
              min={140}
              max={360}
              step={5}
              value={config.faceRadiiPx[0]}
              onChange={(e) =>
                setConfig((c) => ({ ...c, faceRadiiPx: [Number(e.target.value), c.faceRadiiPx[1]] }))
              }
              className="col-span-2 studio-range"
            />
          </div>
        </section>

        <section className="bg-[#1c1f2b] border border-white/10 rounded-lg p-3 flex flex-col gap-2.5">
          <div className="flex items-center justify-between font-mono-tech text-[11px] uppercase tracking-wider text-[#d9a679]">
            <span>120 Hz 双腔流体烘焙验收</span>
            <span className="text-[#9aa0b2]">Periodic QA</span>
          </div>

          <button
            type="button"
            onClick={handleRunBakeAudit}
            className="w-full py-2 px-3 rounded-md text-xs font-medium bg-[#12141c] border border-[#d9a679] text-[#ffe7cf] hover:bg-[#34261e] transition cursor-pointer"
          >
            运行 120 Hz 首尾闭环烘焙验收
          </button>

          {bakeReceipt && (
            <div
              data-testid="bake-qa-receipt"
              className="p-2.5 rounded bg-[#10121a] border border-white/10 font-mono-tech text-[11px] space-y-1"
            >
              <div className="flex items-center justify-between">
                <span className="text-[#9aa0b2]">QA 门禁</span>
                <span className={bakeReceipt.pass ? 'text-[#59c99b] flex items-center gap-1' : 'text-[#f0a85b]'}>
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {bakeReceipt.pass ? 'PASS' : 'CHECK'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#9aa0b2]">颗粒数 (后/前)</span>
                <span>{bakeReceipt.particleCount} ({bakeReceipt.rearCount}/{bakeReceipt.frontCount})</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#9aa0b2]">首尾闭环误差</span>
                <span>{bakeReceipt.maxPositionClosureError.toExponential(2)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#9aa0b2]">壁面 / 面部余量</span>
                <span>
                  {bakeReceipt.minWallMargin120Hz.toFixed(3)} / {bakeReceipt.minFaceMargin120Hz.toFixed(3)}
                </span>
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={handleExportHtml}
            className="w-full py-2 px-3 rounded-md text-xs font-medium bg-[#34261e] border border-[#d9a679] text-[#ffe7cf] hover:bg-[#433025] transition flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            导出单文件离线流麻卡 HTML
          </button>
        </section>
      </aside>
    </div>
  );
};
