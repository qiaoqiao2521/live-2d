import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, Eye, EyeOff, FileCode2, Pause, Play, Sliders, Sparkles } from 'lucide-react';
import {
  DEFAULT_PUPPET_CONFIG,
  solvePuppetMotion,
  type PuppetPose,
  type PuppetRigConfig,
} from '../lib/live2dSolver';
import { encodeGroupedPsd, type PsdLayerInput } from '../lib/psdWriter';
import { triggerBlobDownload } from '../lib/offlineExporter';

const STAGE_W = 640;
const STAGE_H = 820;

const LAYER_GROUPS = [
  { id: 'back_hair', group: '01_Back_Hair', label: '后发长束' },
  { id: 'body', group: '02_Body', label: '身躯衣领' },
  { id: 'face', group: '03_Face_Skin', label: '脸部底色' },
  { id: 'eyes', group: '04_Eyes', label: '双眼与孔径裁剪' },
  { id: 'brows', group: '06_Brows', label: '非对称双眉' },
  { id: 'mouth', group: '07_Mouth', label: '7 态口型 Viseme' },
  { id: 'bangs', group: '08_Hair_Front', label: '前刘海与鬓角' },
] as const;

type LayerKey = (typeof LAYER_GROUPS)[number]['id'];

function drawPuppetFrame(
  ctx: CanvasRenderingContext2D,
  pose: PuppetPose,
  visible: Record<LayerKey, boolean>,
  showGuides: boolean
): void {
  ctx.clearRect(0, 0, STAGE_W, STAGE_H);

  // Studio cyclorama backdrop
  const bg = ctx.createRadialGradient(STAGE_W * 0.5, STAGE_H * 0.36, 40, STAGE_W * 0.5, STAGE_H * 0.45, 520);
  bg.addColorStop(0, '#231f30');
  bg.addColorStop(0.55, '#14131d');
  bg.addColorStop(1, '#0b0b11');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, STAGE_W, STAGE_H);

  const [pitch, yaw, roll] = pose.head;
  const breathY = -pose.breath * 7.5;
  const headDx = Math.sin(yaw) * 260;
  const headDy = Math.sin(pitch) * 190 + breathY;
  const headRot = roll * 1.35;
  const orbitX = Math.sin(pose.orbit) * 42;

  const backHairAngle = (pose.hair.back_hair?.[2] ?? 0) * 2.2;
  const sideLockAngle = (pose.hair.side_locks?.[2] ?? 0) * 2.4;
  const bangsAngle = (pose.hair.bangs_center?.[2] ?? 0) * 2.1;

  const cx = STAGE_W * 0.5 + orbitX * 0.4;
  const headAnchorY = 328;

  // 01 Back Hair (furthest parallax plane)
  if (visible.back_hair) {
    ctx.save();
    ctx.translate(cx + headDx * 0.52, headAnchorY + headDy * 0.65);
    ctx.rotate(headRot * 0.7 + backHairAngle);
    const hg = ctx.createLinearGradient(-150, -140, 150, 360);
    hg.addColorStop(0, '#362749');
    hg.addColorStop(0.5, '#21172f');
    hg.addColorStop(1, '#130d1d');
    ctx.fillStyle = hg;
    ctx.beginPath();
    ctx.moveTo(0, -165);
    ctx.bezierCurveTo(185, -155, 200, 160, 148, 365);
    ctx.quadraticCurveTo(60, 330, 0, 375);
    ctx.quadraticCurveTo(-60, 330, -148, 365);
    ctx.bezierCurveTo(-200, 160, -185, -155, 0, -165);
    ctx.fill();
    ctx.restore();
  }

  // 02 Body & Mantle
  if (visible.body) {
    ctx.save();
    ctx.translate(cx + orbitX * 0.15, 480 + breathY * 0.85);
    ctx.scale(1 + pose.breath * 0.012, 1 + pose.breath * 0.016);
    const cg = ctx.createLinearGradient(0, -30, 0, 340);
    cg.addColorStop(0, '#6a263e');
    cg.addColorStop(0.45, '#341628');
    cg.addColorStop(1, '#140c16');
    ctx.fillStyle = cg;
    ctx.beginPath();
    ctx.moveTo(-210, 340);
    ctx.quadraticCurveTo(-175, 40, 0, -18);
    ctx.quadraticCurveTo(175, 40, 210, 340);
    ctx.closePath();
    ctx.fill();

    // Gold filigree collar
    ctx.strokeStyle = '#d9a679';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(-98, 22);
    ctx.quadraticCurveTo(0, 118, 98, 22);
    ctx.stroke();

    // Chest gem
    ctx.fillStyle = '#c43e61';
    ctx.beginPath();
    ctx.moveTo(0, 68);
    ctx.lineTo(20, 94);
    ctx.lineTo(0, 120);
    ctx.lineTo(-20, 94);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#e7be8f';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Neck
    ctx.fillStyle = '#e6c5b3';
    ctx.fillRect(-26, -74, 52, 82);
    ctx.restore();
  }

  // Head transform group (perspective-compensated multiplane)
  ctx.save();
  ctx.translate(cx + headDx, headAnchorY + headDy);
  ctx.rotate(headRot);

  // 03 Face Skin
  if (visible.face) {
    const fg = ctx.createRadialGradient(-16, -24, 16, 0, 0, 130);
    fg.addColorStop(0, '#fff2e7');
    fg.addColorStop(0.66, '#efd3c1');
    fg.addColorStop(1, '#cfa392');
    ctx.fillStyle = fg;
    ctx.beginPath();
    ctx.ellipse(0, 0, 92, 112, 0, 0, Math.PI * 2);
    ctx.fill();

    // Nose
    ctx.strokeStyle = '#c39385';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(headDx * 0.14, 4);
    ctx.lineTo(headDx * 0.14 - 3, 24);
    ctx.stroke();
  }

  // 04 & 05 Left / Right Eyes with fixed sclera aperture clipping + gaze offset
  if (visible.eyes) {
    const eyeMeta: Array<{ dir: number; state: 'open' | 'half' | 'closed' }> = [
      { dir: -1, state: pose.eye[0] },
      { dir: 1, state: pose.eye[1] },
    ];
    for (const em of eyeMeta) {
      const ex = em.dir * 38 + headDx * 0.12;
      const ey = -4;
      if (em.state === 'closed') {
        ctx.strokeStyle = '#241526';
        ctx.lineWidth = 3.8;
        ctx.beginPath();
        ctx.moveTo(ex - 19, ey + 2);
        ctx.quadraticCurveTo(ex, ey + 9, ex + 19, ey + 2);
        ctx.stroke();
      } else {
        const ry = em.state === 'half' ? 6.5 : 12.5;
        ctx.save();
        // Fixed sclera aperture clip
        ctx.beginPath();
        ctx.ellipse(ex, ey, 20, ry, 0, 0, Math.PI * 2);
        ctx.clip();

        ctx.fillStyle = '#fdf9f5';
        ctx.fillRect(ex - 24, ey - 18, 48, 36);

        const ix = ex + pose.gazePx[0] * 1.4;
        const iy = ey + pose.gazePx[1] * 1.4;
        const ig = ctx.createRadialGradient(ix, iy, 1.5, ix, iy, 10.5);
        ig.addColorStop(0, '#f4c794');
        ig.addColorStop(0.45, '#a83452');
        ig.addColorStop(1, '#310d1f');
        ctx.fillStyle = ig;
        ctx.beginPath();
        ctx.arc(ix, iy, 10.5, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(ix - 3.5, iy - 3.5, 2.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        // Eyelid contour
        ctx.strokeStyle = '#241526';
        ctx.lineWidth = 3.8;
        ctx.beginPath();
        ctx.moveTo(ex - 21, ey - 1);
        ctx.quadraticCurveTo(ex, ey - ry - 4, ex + 21, ey - 1);
        ctx.stroke();
      }
    }
  }

  // 06 Asymmetric Brows
  if (visible.brows) {
    const browMeta: Array<{ dir: number; state: 'neutral' | 'serious' | 'raised' }> = [
      { dir: -1, state: pose.brow[0] },
      { dir: 1, state: pose.brow[1] },
    ];
    ctx.strokeStyle = '#31213e';
    ctx.lineWidth = 3.2;
    for (const bm of browMeta) {
      const bx = bm.dir * 38 + headDx * 0.1;
      const by = bm.state === 'raised' ? -33 : bm.state === 'serious' ? -22 : -26;
      const tilt = bm.state === 'serious' ? bm.dir * -5 : bm.state === 'raised' ? bm.dir * 4 : 0;
      ctx.beginPath();
      ctx.moveTo(bx - 18, by + tilt);
      ctx.quadraticCurveTo(bx, by - 5, bx + 18, by - tilt);
      ctx.stroke();
    }
  }

  // 07 7-State Viseme Mouth (closed, a, e, i, o, u, smirk)
  if (visible.mouth) {
    const mx = headDx * 0.14;
    const my = 56;
    const open = Math.max(0.25, pose.mouthOpen);
    if (pose.mouth === 'closed') {
      ctx.strokeStyle = '#b45a6b';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(mx - 15, my);
      ctx.quadraticCurveTo(mx, my + 4, mx + 15, my);
      ctx.stroke();
    } else if (pose.mouth === 'smirk') {
      ctx.strokeStyle = '#b45a6b';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(mx - 14, my + 2);
      ctx.quadraticCurveTo(mx + 4, my + 4, mx + 18, my - 5);
      ctx.stroke();
    } else {
      const shapes: Record<'a' | 'e' | 'i' | 'o' | 'u', [number, number]> = {
        a: [14, 13 * open + 4],
        e: [17, 7.5 * open + 3],
        i: [19, 4.5 * open + 2],
        o: [10, 12 * open + 4],
        u: [7.5, 8.5 * open + 3],
      };
      const [rx, ry] = shapes[pose.mouth];
      ctx.fillStyle = '#5c1a2c';
      ctx.beginPath();
      ctx.ellipse(mx, my + 2, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#c46577';
      ctx.lineWidth = 2.4;
      ctx.stroke();
    }
  }

  // 08 Front Bangs & Side Locks with independent 120 Hz spring lag
  if (visible.bangs) {
    // Side locks
    for (const dir of [-1, 1]) {
      ctx.save();
      ctx.translate(dir * 82, -55);
      ctx.rotate(sideLockAngle * (dir < 0 ? 1.1 : 0.9));
      ctx.fillStyle = '#251935';
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(dir * 26, 90, dir * 8, 195);
      ctx.quadraticCurveTo(dir * -12, 125, dir * -12, 22);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Center bangs
    ctx.save();
    ctx.translate(0, -110);
    ctx.rotate(bangsAngle);
    const bg2 = ctx.createLinearGradient(-80, 0, 80, 110);
    bg2.addColorStop(0, '#3e2d52');
    bg2.addColorStop(0.5, '#261a36');
    bg2.addColorStop(1, '#1a1126');
    ctx.fillStyle = bg2;
    ctx.beginPath();
    ctx.moveTo(-94, 58);
    ctx.quadraticCurveTo(-78, -24, 0, -24);
    ctx.quadraticCurveTo(78, -24, 94, 58);
    ctx.lineTo(66, 108);
    ctx.lineTo(44, 52);
    ctx.lineTo(14, 104);
    ctx.lineTo(-4, 48);
    ctx.lineTo(-34, 104);
    ctx.lineTo(-56, 52);
    ctx.closePath();
    ctx.fill();

    // Filigree headpiece
    ctx.strokeStyle = '#e7be8f';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-48, 20);
    ctx.lineTo(0, -28);
    ctx.lineTo(48, 20);
    ctx.stroke();
    ctx.restore();
  }

  ctx.restore();

  if (showGuides) {
    ctx.save();
    ctx.strokeStyle = 'rgba(217, 166, 121, 0.35)';
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(cx, 60);
    ctx.lineTo(cx, STAGE_H - 60);
    ctx.moveTo(80, headAnchorY);
    ctx.lineTo(STAGE_W - 80, headAnchorY);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#d9a679';
    ctx.beginPath();
    ctx.arc(cx + headDx, headAnchorY + headDy, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

export const Live2DPuppetView: React.FC = () => {
  const [config, setConfig] = useState<PuppetRigConfig>(DEFAULT_PUPPET_CONFIG);
  const [mode, setMode] = useState<'voiced' | 'idle'>('voiced');
  const [frame, setFrame] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [showGuides, setShowGuides] = useState(false);
  const [visible, setVisible] = useState<Record<LayerKey, boolean>>({
    back_hair: true,
    body: true,
    face: true,
    eyes: true,
    brows: true,
    mouth: true,
    bangs: true,
  });

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const solution = useMemo(() => solvePuppetMotion(config, mode), [config, mode]);

  // Clamp frame when mode/solution length changes
  useEffect(() => {
    setFrame((f) => Math.min(f, solution.frames));
  }, [solution.frames]);

  // Playback timer at native FPS (paused cleanly when toggled)
  useEffect(() => {
    if (!playing) return;
    const ms = Math.max(24, Math.round(1000 / solution.fps));
    const timer = window.setInterval(() => {
      setFrame((prev) => (prev >= solution.frames ? 0 : prev + 1));
    }, ms);
    return () => window.clearInterval(timer);
  }, [playing, solution.fps, solution.frames]);

  const currentPose = solution.poses[Math.min(frame, solution.poses.length - 1)] ?? solution.poses[0];

  // Draw current frame
  useEffect(() => {
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx || !currentPose) return;
    drawPuppetFrame(ctx, currentPose, visible, showGuides);
  }, [currentPose, visible, showGuides]);

  const updateStrand = useCallback(
    (layerId: string, patch: Partial<{ frequencyHz: number; dampingRatio: number }>) => {
      setConfig((prev) => ({
        ...prev,
        hairStrands: prev.hairStrands.map((s) => (s.layerId === layerId ? { ...s, ...patch } : s)),
      }));
    },
    []
  );

  const handleExportPsd = () => {
    const off = document.createElement('canvas');
    off.width = 320;
    off.height = 410;
    const octx = off.getContext('2d');
    if (!octx) return;

    const layers: PsdLayerInput[] = [];
    const neutralPose = solution.poses[0];
    for (const grp of LAYER_GROUPS) {
      octx.clearRect(0, 0, off.width, off.height);
      octx.save();
      octx.scale(0.5, 0.5);
      const onlyOne: Record<LayerKey, boolean> = {
        back_hair: false,
        body: false,
        face: false,
        eyes: false,
        brows: false,
        mouth: false,
        bangs: false,
        [grp.id]: true,
      };
      drawPuppetFrame(octx, neutralPose, onlyOne, false);
      octx.restore();

      const rgba = octx.getImageData(0, 0, off.width, off.height).data;
      layers.push({ name: '</Layer group>', width: 0, height: 0, section: 3 });
      layers.push({ name: grp.id, width: off.width, height: off.height, rgba, visible: visible[grp.id] });
      layers.push({ name: grp.group, width: 0, height: 0, section: 1 });
    }

    const psdBytes = encodeGroupedPsd(off.width, off.height, layers);
    triggerBlobDownload(
      `${config.slug}_Registered_Layers.psd`,
      new Blob([new Uint8Array(psdBytes)], { type: 'application/octet-stream' })
    );
  };

  const handleExportMotionJson = () => {
    const json = JSON.stringify(solution, null, 2);
    triggerBlobDownload(`${config.slug}_motion_${mode}.json`, new Blob([json], { type: 'application/json' }));
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_368px] flex-1 min-h-0 lg:overflow-hidden">
      {/* Left 2.5D Puppet Stage & Timeline */}
      <div className="flex flex-col items-center justify-between p-3 lg:p-5 gap-3 min-h-0 lg:overflow-hidden">
        <div className="relative flex-1 grid place-items-center w-full min-h-[340px] lg:min-h-0">
          <div className="relative border border-white/12 rounded-xl overflow-hidden shadow-[0_24px_60px_rgba(0,0,0,0.65)] bg-[#0b0b11]">
            <canvas
              ref={canvasRef}
              data-testid="live2d-canvas"
              width={STAGE_W}
              height={STAGE_H}
              className="block max-w-full max-h-[calc(100svh-252px)] w-auto h-auto"
            />
            <div className="absolute left-3 bottom-3 flex flex-wrap items-center gap-2 px-3 py-1.5 rounded-full bg-[#0b0d14cc] border border-white/12 font-mono-tech text-[11px] text-[#9aa0b2]">
              <span>
                模式 <b className="text-[#d9a679] uppercase">{mode}</b>
              </span>
              <span>·</span>
              <span>
                帧 <b className="text-[#ece8df]">{frame}/{solution.frames}</b>
              </span>
              <span>·</span>
              <span>
                口型 <b className="text-[#d9a679] uppercase">{currentPose.mouth}</b>
              </span>
              <span>·</span>
              <span>
                眨眼 <b className="text-[#ece8df]">{currentPose.eye[0]}</b>
              </span>
            </div>
          </div>
        </div>

        {/* Transport & QA Gate Frame Strip */}
        <div className="w-full max-w-[740px] bg-[#151720] border border-white/10 rounded-lg p-3 flex flex-col gap-2.5">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setPlaying((p) => !p)}
              aria-label={playing ? '暂停演出播放' : '开始演出播放'}
              className="px-3 py-1.5 rounded bg-[#34261e] border border-[#d9a679] text-[#ffe7cf] text-xs flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              {playing ? '暂停' : '播放'}
            </button>
            <input
              type="range"
              aria-label="演出时间轴帧"
              min={0}
              max={solution.frames}
              value={frame}
              onChange={(e) => {
                setPlaying(false);
                setFrame(Number(e.target.value));
              }}
              className="studio-range flex-1"
            />
            <span className="font-mono-tech text-[11px] text-[#d9a679] shrink-0 w-16 text-right">
              {currentPose.time.toFixed(2)}s
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-mono-tech text-[10px] uppercase tracking-wider text-[#9aa0b2] mr-1">
              QA 关键帧跳转:
            </span>
            {Object.entries(solution.qaFrames).map(([key, targetFrame]) => (
              <button
                key={key}
                type="button"
                onClick={() => {
                  setPlaying(false);
                  setFrame(targetFrame);
                }}
                className={`px-2 py-1 rounded text-[11px] font-mono-tech border transition cursor-pointer ${
                  frame === targetFrame
                    ? 'bg-[#34261e] border-[#d9a679] text-[#ffe7cf]'
                    : 'bg-[#10121a] border-white/10 text-[#cfd4e0] hover:border-[#d9a679]'
                }`}
              >
                {key} #{targetFrame}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Right Choreography, 120 Hz Hair Physics & PSD Sidebar */}
      <aside className="border-t lg:border-t-0 lg:border-l border-white/10 bg-[#151720] p-4 overflow-y-auto flex flex-col gap-3.5">
        <section className="bg-[#1c1f2b] border border-white/10 rounded-lg p-3 flex flex-col gap-2.5">
          <div className="flex items-center justify-between font-mono-tech text-[11px] uppercase tracking-wider text-[#d9a679]">
            <span className="flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5" />
              演出模式与口型时码
            </span>
            <span className="text-[#9aa0b2]">30 FPS</span>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              aria-pressed={mode === 'voiced'}
              onClick={() => setMode('voiced')}
              className={`py-1.5 rounded text-xs border cursor-pointer ${
                mode === 'voiced'
                  ? 'bg-[#34261e] border-[#d9a679] text-[#ffe7cf]'
                  : 'bg-[#12141c] border-white/10 text-[#ece8df]'
              }`}
            >
              台词演出 Voiced
            </button>
            <button
              type="button"
              aria-pressed={mode === 'idle'}
              onClick={() => setMode('idle')}
              className={`py-1.5 rounded text-xs border cursor-pointer ${
                mode === 'idle'
                  ? 'bg-[#34261e] border-[#d9a679] text-[#ffe7cf]'
                  : 'bg-[#12141c] border-white/10 text-[#ece8df]'
              }`}
            >
              待机闭环 Idle
            </button>
          </div>

          <div>
            <label htmlFor="dialogue-input" className="block text-[11px] text-[#9aa0b2] mb-1">
              中文 / 英文台词脚本（自动推导 A/E/I/O/U 口型）
            </label>
            <textarea
              id="dialogue-input"
              rows={2}
              value={config.dialogueText}
              onChange={(e) => setConfig((c) => ({ ...c, dialogueText: e.target.value }))}
              className="w-full px-2.5 py-1.5 rounded bg-[#10121a] border border-white/12 text-xs text-[#ece8df] resize-none"
            />
          </div>
        </section>

        <section className="bg-[#1c1f2b] border border-white/10 rounded-lg p-3 flex flex-col gap-2.5">
          <div className="flex items-center justify-between font-mono-tech text-[11px] uppercase tracking-wider text-[#d9a679]">
            <span className="flex items-center gap-1.5">
              <Sliders className="w-3.5 h-3.5" />
              120 Hz 发束阻尼物理
            </span>
            <span className="text-[#9aa0b2]">N-Strand ODE</span>
          </div>

          {config.hairStrands.map((strand) => {
            const receipt = solution.physics[strand.layerId];
            return (
              <div key={strand.layerId} className="p-2.5 rounded bg-[#10121a] border border-white/10 flex flex-col gap-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#e6d6cc] font-medium">{strand.label}</span>
                  <span className="font-mono-tech text-[10px] text-[#59c99b]">
                    峰值 {receipt ? receipt.peakDeg.toFixed(2) : '0.00'}°
                  </span>
                </div>
                <div className="grid grid-cols-[1fr_auto] gap-x-2 items-center">
                  <label htmlFor={`freq-${strand.layerId}`} className="text-[11px] text-[#9aa0b2]">固有频率 (Hz)</label>
                  <output className="font-mono-tech text-[10px] text-[#d9a679]">{strand.frequencyHz.toFixed(2)}</output>
                  <input
                    id={`freq-${strand.layerId}`}
                    type="range"
                    min={0.7}
                    max={3.5}
                    step={0.05}
                    value={strand.frequencyHz}
                    onChange={(e) => updateStrand(strand.layerId, { frequencyHz: Number(e.target.value) })}
                    className="col-span-2 studio-range"
                  />
                </div>
                <div className="grid grid-cols-[1fr_auto] gap-x-2 items-center">
                  <label htmlFor={`damp-${strand.layerId}`} className="text-[11px] text-[#9aa0b2]">阻尼比 ζ</label>
                  <output className="font-mono-tech text-[10px] text-[#d9a679]">{strand.dampingRatio.toFixed(2)}</output>
                  <input
                    id={`damp-${strand.layerId}`}
                    type="range"
                    min={0.25}
                    max={1.2}
                    step={0.02}
                    value={strand.dampingRatio}
                    onChange={(e) => updateStrand(strand.layerId, { dampingRatio: Number(e.target.value) })}
                    className="col-span-2 studio-range"
                  />
                </div>
              </div>
            );
          })}
        </section>

        <section className="bg-[#1c1f2b] border border-white/10 rounded-lg p-3 flex flex-col gap-2">
          <div className="flex items-center justify-between font-mono-tech text-[11px] uppercase tracking-wider text-[#d9a679]">
            <span>已注册分层清单 (art/manifest)</span>
            <button
              type="button"
              onClick={() => setShowGuides((v) => !v)}
              className="text-[10px] text-[#9aa0b2] hover:text-[#d9a679] cursor-pointer"
            >
              {showGuides ? '隐藏配准轴' : '显示配准轴'}
            </button>
          </div>

          <div className="grid gap-1">
            {LAYER_GROUPS.map((grp) => (
              <button
                key={grp.id}
                type="button"
                aria-pressed={visible[grp.id]}
                onClick={() => setVisible((v) => ({ ...v, [grp.id]: !v[grp.id] }))}
                className="flex items-center justify-between px-2.5 py-1.5 rounded bg-[#10121a] border border-white/10 text-xs hover:border-[#d9a679] transition cursor-pointer"
              >
                <span className="flex items-center gap-2">
                  <span className="font-mono-tech text-[10px] text-[#9aa0b2]">{grp.group}</span>
                  <span className={visible[grp.id] ? 'text-[#ece8df]' : 'text-[#9aa0b2] line-through'}>
                    {grp.label}
                  </span>
                </span>
                {visible[grp.id] ? (
                  <Eye className="w-3.5 h-3.5 text-[#d9a679]" />
                ) : (
                  <EyeOff className="w-3.5 h-3.5 text-[#9aa0b2]" />
                )}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-2 pt-1.5">
            <button
              type="button"
              onClick={handleExportPsd}
              className="py-2 px-2.5 rounded-md text-xs font-medium bg-[#34261e] border border-[#d9a679] text-[#ffe7cf] hover:bg-[#433025] transition flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              导出分组 PSD
            </button>
            <button
              type="button"
              onClick={handleExportMotionJson}
              className="py-2 px-2.5 rounded-md text-xs bg-[#12141c] border border-white/15 text-[#ece8df] hover:border-[#d9a679] transition flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <FileCode2 className="w-3.5 h-3.5" />
              导出动作 JSON
            </button>
          </div>
        </section>
      </aside>
    </div>
  );
};
