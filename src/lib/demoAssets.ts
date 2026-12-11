/**
 * Deterministic procedural artwork generators so all three 2.5D studio pipelines
 * (Depth/Normal Inspector, Physical Flow Card, and Live2D Puppet) render rich
 * multi-layered visuals immediately with zero external network assets.
 */

import { CARD_OUTER_PX, CARD_WINDOW_PX, type FlowCardConfig } from './flowCardSim';

export interface FlowCardPlates {
  windowBack: string;
  foilBack: string;
  foilFront: string;
  chromeFront: string;
  backPlate: string;
  portraitOpen: string;
  portraitHalf: string;
  portraitClosed: string;
}

export interface InspectorDemoAssets {
  albedoCanvas: HTMLCanvasElement;
  depthCanvas: HTMLCanvasElement;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas 2D context unavailable');
  return [c, ctx];
}

function tracePoly(ctx: CanvasRenderingContext2D, pts: [number, number][], sx = 1, sy = 1): void {
  ctx.beginPath();
  pts.forEach(([x, y], idx) => {
    if (idx === 0) ctx.moveTo(x * sx, y * sy);
    else ctx.lineTo(x * sx, y * sy);
  });
  ctx.closePath();
}

/**
 * Generates an illustrated 2.5D portrait medallion (albedo + aligned grayscale depth map)
 * for the Depth/Normal Offline Inspector.
 */
export function generateInspectorDemo(): InspectorDemoAssets {
  const w = 720;
  const h = 960;
  const [albedoCanvas, ca] = makeCanvas(w, h);
  const [depthCanvas, cd] = makeCanvas(w, h);

  // --- ALBEDO ---
  const bg = ca.createLinearGradient(0, 0, w, h);
  bg.addColorStop(0, '#191d2e');
  bg.addColorStop(0.5, '#281a2a');
  bg.addColorStop(1, '#0e1018');
  ca.fillStyle = bg;
  ca.fillRect(0, 0, w, h);

  // Celestial astrolabe rings in background
  ca.strokeStyle = 'rgba(217,166,121,0.28)';
  ca.lineWidth = 2.5;
  for (const r of [165, 225, 285, 330]) {
    ca.beginPath();
    ca.arc(w * 0.5, h * 0.44, r, 0, Math.PI * 2);
    ca.stroke();
  }

  // Halo crescent behind head
  const halo = ca.createRadialGradient(w * 0.5, h * 0.4, 40, w * 0.5, h * 0.4, 240);
  halo.addColorStop(0, 'rgba(245,204,162,0.52)');
  halo.addColorStop(0.55, 'rgba(176,84,106,0.22)');
  halo.addColorStop(1, 'rgba(176,84,106,0)');
  ca.fillStyle = halo;
  ca.beginPath();
  ca.arc(w * 0.5, h * 0.4, 240, 0, Math.PI * 2);
  ca.fill();

  // Flowing back hair silhouette
  const hairGrad = ca.createLinearGradient(w * 0.25, h * 0.2, w * 0.75, h * 0.85);
  hairGrad.addColorStop(0, '#2c2238');
  hairGrad.addColorStop(0.5, '#1d1629');
  hairGrad.addColorStop(1, '#120e1c');
  ca.fillStyle = hairGrad;
  ca.beginPath();
  ca.moveTo(w * 0.5, h * 0.16);
  ca.bezierCurveTo(w * 0.84, h * 0.17, w * 0.86, h * 0.62, w * 0.76, h * 0.86);
  ca.lineTo(w * 0.24, h * 0.86);
  ca.bezierCurveTo(w * 0.14, h * 0.62, w * 0.16, h * 0.17, w * 0.5, h * 0.16);
  ca.fill();

  // Cloaked shoulders & gold brooch
  const cloak = ca.createLinearGradient(w * 0.5, h * 0.56, w * 0.5, h * 0.96);
  cloak.addColorStop(0, '#4f2033');
  cloak.addColorStop(0.55, '#2b1524');
  cloak.addColorStop(1, '#140c16');
  ca.fillStyle = cloak;
  ca.beginPath();
  ca.moveTo(w * 0.14, h * 0.96);
  ca.quadraticCurveTo(w * 0.22, h * 0.63, w * 0.5, h * 0.59);
  ca.quadraticCurveTo(w * 0.78, h * 0.63, w * 0.86, h * 0.96);
  ca.closePath();
  ca.fill();

  // Collar trim
  ca.strokeStyle = '#d9a679';
  ca.lineWidth = 4;
  ca.beginPath();
  ca.moveTo(w * 0.34, h * 0.65);
  ca.quadraticCurveTo(w * 0.5, h * 0.76, w * 0.66, h * 0.65);
  ca.stroke();

  // Neck
  ca.fillStyle = '#cda695';
  ca.fillRect(w * 0.455, h * 0.53, w * 0.09, h * 0.11);

  // Face sculpted oval
  const skin = ca.createRadialGradient(w * 0.47, h * 0.41, 18, w * 0.5, h * 0.44, 140);
  skin.addColorStop(0, '#ebd0be');
  skin.addColorStop(0.62, '#d5af9d');
  skin.addColorStop(1, '#a67b6f');
  ca.fillStyle = skin;
  ca.beginPath();
  ca.ellipse(w * 0.5, h * 0.43, 108, 132, 0, 0, Math.PI * 2);
  ca.fill();

  // Eyes (ruby-gold iris)
  for (const dir of [-1, 1]) {
    const ex = w * 0.5 + dir * 44;
    const ey = h * 0.435;
    ca.fillStyle = '#fcf8f4';
    ca.beginPath();
    ca.ellipse(ex, ey, 22, 13, dir * -0.05, 0, Math.PI * 2);
    ca.fill();

    const iris = ca.createRadialGradient(ex, ey, 2, ex, ey, 11);
    iris.addColorStop(0, '#f4c794');
    iris.addColorStop(0.45, '#a83452');
    iris.addColorStop(1, '#3b1024');
    ca.fillStyle = iris;
    ca.beginPath();
    ca.arc(ex, ey, 10.5, 0, Math.PI * 2);
    ca.fill();

    ca.fillStyle = '#ffffff';
    ca.beginPath();
    ca.arc(ex - 3.5, ey - 3.5, 3, 0, Math.PI * 2);
    ca.fill();

    ca.strokeStyle = '#231626';
    ca.lineWidth = 4;
    ca.beginPath();
    ca.moveTo(ex - 23, ey - 2);
    ca.quadraticCurveTo(ex, ey - 16, ex + 23, ey - 2);
    ca.stroke();
  }

  // Subtle nose & lips
  ca.strokeStyle = '#c29285';
  ca.lineWidth = 2.5;
  ca.beginPath();
  ca.moveTo(w * 0.5, h * 0.45);
  ca.lineTo(w * 0.495, h * 0.485);
  ca.stroke();

  ca.strokeStyle = '#b45c6c';
  ca.lineWidth = 3.2;
  ca.beginPath();
  ca.moveTo(w * 0.47, h * 0.515);
  ca.quadraticCurveTo(w * 0.5, h * 0.528, w * 0.53, h * 0.515);
  ca.stroke();

  // Sculpted front bangs
  const bangGrad = ca.createLinearGradient(w * 0.3, h * 0.2, w * 0.7, h * 0.44);
  bangGrad.addColorStop(0, '#3e2d4f');
  bangGrad.addColorStop(0.5, '#251a34');
  bangGrad.addColorStop(1, '#191224');
  ca.fillStyle = bangGrad;
  ca.beginPath();
  ca.moveTo(w * 0.31, h * 0.36);
  ca.quadraticCurveTo(w * 0.35, h * 0.21, w * 0.5, h * 0.21);
  ca.quadraticCurveTo(w * 0.65, h * 0.21, w * 0.69, h * 0.36);
  ca.lineTo(w * 0.63, h * 0.43);
  ca.lineTo(w * 0.59, h * 0.34);
  ca.lineTo(w * 0.53, h * 0.42);
  ca.lineTo(w * 0.49, h * 0.33);
  ca.lineTo(w * 0.43, h * 0.42);
  ca.lineTo(w * 0.38, h * 0.34);
  ca.closePath();
  ca.fill();

  // Golden crown filigree
  ca.strokeStyle = '#e7be8f';
  ca.lineWidth = 3.5;
  ca.beginPath();
  ca.moveTo(w * 0.4, h * 0.26);
  ca.lineTo(w * 0.5, h * 0.19);
  ca.lineTo(w * 0.6, h * 0.26);
  ca.stroke();
  ca.fillStyle = '#d9a679';
  ca.beginPath();
  ca.moveTo(w * 0.5, h * 0.155);
  ca.lineTo(w * 0.516, h * 0.19);
  ca.lineTo(w * 0.5, h * 0.225);
  ca.lineTo(w * 0.484, h * 0.19);
  ca.closePath();
  ca.fill();

  // Chest gem medallion (foreground relief)
  const gem = ca.createRadialGradient(w * 0.5, h * 0.72, 4, w * 0.5, h * 0.72, 26);
  gem.addColorStop(0, '#ffe4c4');
  gem.addColorStop(0.5, '#c24162');
  gem.addColorStop(1, '#5d1428');
  ca.fillStyle = gem;
  ca.beginPath();
  ca.moveTo(w * 0.5, h * 0.68);
  ca.lineTo(w * 0.535, h * 0.72);
  ca.lineTo(w * 0.5, h * 0.76);
  ca.lineTo(w * 0.465, h * 0.72);
  ca.closePath();
  ca.fill();
  ca.strokeStyle = '#e6bd8d';
  ca.lineWidth = 2.5;
  ca.stroke();

  // --- ALIGNED DEPTH MAP (bright = near, dark = far) ---
  cd.fillStyle = '#121212';
  cd.fillRect(0, 0, w, h);

  // Subtle depth rings
  const ringDepth = cd.createRadialGradient(w * 0.5, h * 0.44, 60, w * 0.5, h * 0.44, 340);
  ringDepth.addColorStop(0, '#363636');
  ringDepth.addColorStop(0.7, '#222222');
  ringDepth.addColorStop(1, '#101010');
  cd.fillStyle = ringDepth;
  cd.fillRect(0, 0, w, h);

  // Back hair depth
  cd.fillStyle = '#5c5c5c';
  cd.beginPath();
  cd.moveTo(w * 0.5, h * 0.16);
  cd.bezierCurveTo(w * 0.84, h * 0.17, w * 0.86, h * 0.62, w * 0.76, h * 0.86);
  cd.lineTo(w * 0.24, h * 0.86);
  cd.bezierCurveTo(w * 0.14, h * 0.62, w * 0.16, h * 0.17, w * 0.5, h * 0.16);
  cd.fill();

  // Shoulders / cloak depth
  const cloakD = cd.createRadialGradient(w * 0.5, h * 0.72, 20, w * 0.5, h * 0.76, 260);
  cloakD.addColorStop(0, '#c8c8c8');
  cloakD.addColorStop(0.6, '#909090');
  cloakD.addColorStop(1, '#585858');
  cd.fillStyle = cloakD;
  cd.beginPath();
  cd.moveTo(w * 0.14, h * 0.96);
  cd.quadraticCurveTo(w * 0.22, h * 0.63, w * 0.5, h * 0.59);
  cd.quadraticCurveTo(w * 0.78, h * 0.63, w * 0.86, h * 0.96);
  cd.closePath();
  cd.fill();

  // Sculpted spherical face relief
  const faceD = cd.createRadialGradient(w * 0.5, h * 0.44, 10, w * 0.5, h * 0.43, 130);
  faceD.addColorStop(0, '#f4f4f4');
  faceD.addColorStop(0.55, '#cccccc');
  faceD.addColorStop(1, '#7c7c7c');
  cd.fillStyle = faceD;
  cd.beginPath();
  cd.ellipse(w * 0.5, h * 0.43, 108, 132, 0, 0, Math.PI * 2);
  cd.fill();

  // Foreground bangs + chest gem peak
  cd.fillStyle = '#e2e2e2';
  cd.beginPath();
  cd.moveTo(w * 0.31, h * 0.36);
  cd.quadraticCurveTo(w * 0.35, h * 0.21, w * 0.5, h * 0.21);
  cd.quadraticCurveTo(w * 0.65, h * 0.21, w * 0.69, h * 0.36);
  cd.lineTo(w * 0.63, h * 0.43);
  cd.lineTo(w * 0.59, h * 0.34);
  cd.lineTo(w * 0.53, h * 0.42);
  cd.lineTo(w * 0.49, h * 0.33);
  cd.lineTo(w * 0.43, h * 0.42);
  cd.lineTo(w * 0.38, h * 0.34);
  cd.closePath();
  cd.fill();

  const gemD = cd.createRadialGradient(w * 0.5, h * 0.72, 2, w * 0.5, h * 0.72, 28);
  gemD.addColorStop(0, '#ffffff');
  gemD.addColorStop(1, '#b8b8b8');
  cd.fillStyle = gemD;
  cd.beginPath();
  cd.arc(w * 0.5, h * 0.72, 26, 0, Math.PI * 2);
  cd.fill();

  return { albedoCanvas, depthCanvas };
}

/**
 * Generates procedural metallic chrome frame, holographic foils, back print, and
 * 3-state blinking portrait plates for the Flow Card Studio.
 */
export function generateFlowCardPlates(
  cfg: FlowCardConfig,
  customPortraitDataUrl?: string | null
): FlowCardPlates {
  const w = 630;
  const h = 880;
  const sx = 0.5;
  const sy = 0.5;

  // 1. Window back
  const [wb, wbc] = makeCanvas(w, h);
  const wbg = wbc.createLinearGradient(0, 0, w, h);
  wbg.addColorStop(0, '#1c1524');
  wbg.addColorStop(0.45, '#2b1b29');
  wbg.addColorStop(1, '#100d17');
  wbc.fillStyle = wbg;
  tracePoly(wbc, CARD_OUTER_PX, sx, sy);
  wbc.fill();
  const glow = wbc.createRadialGradient(w * 0.5, h * 0.38, 20, w * 0.5, h * 0.42, 320);
  glow.addColorStop(0, `${cfg.accentPrimary}66`);
  glow.addColorStop(0.6, `${cfg.accentSecondary}22`);
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  wbc.fillStyle = glow;
  wbc.fillRect(0, 0, w, h);

  // 2. Back foil shimmer texture
  const [fb, fbc] = makeCanvas(w, h);
  const fbg = fbc.createLinearGradient(0, 0, w, h);
  fbg.addColorStop(0, `${cfg.accentPrimary}44`);
  fbg.addColorStop(0.32, '#7d8bb533');
  fbg.addColorStop(0.58, `${cfg.accentSecondary}44`);
  fbg.addColorStop(1, `${cfg.accentPrimary}33`);
  fbc.fillStyle = fbg;
  fbc.fillRect(0, 0, w, h);
  fbc.strokeStyle = `${cfg.accentSecondary}30`;
  fbc.lineWidth = 1.2;
  for (let r = 80; r <= 340; r += 36) {
    fbc.beginPath();
    fbc.arc(w * 0.5, h * 0.41, r, 0, Math.PI * 2);
    fbc.stroke();
  }

  // 3. Front foil accent rays
  const [ff, ffc] = makeCanvas(w, h);
  const ffg = ffc.createLinearGradient(0, h, w, 0);
  ffg.addColorStop(0, `${cfg.accentSecondary}2e`);
  ffg.addColorStop(0.45, 'rgba(255,255,255,0)');
  ffg.addColorStop(0.7, `${cfg.accentPrimary}26`);
  ffg.addColorStop(1, `${cfg.accentSecondary}36`);
  ffc.fillStyle = ffg;
  ffc.fillRect(0, 0, w, h);

  // 4. Metallic chrome front bezel with transparent aperture window
  const [cf, cfc] = makeCanvas(w, h);
  tracePoly(cfc, CARD_OUTER_PX, sx, sy);
  const metalGrad = cfc.createLinearGradient(0, 0, w, h);
  metalGrad.addColorStop(0, '#5a5562');
  metalGrad.addColorStop(0.26, '#26232d');
  metalGrad.addColorStop(0.52, '#4d4652');
  metalGrad.addColorStop(0.8, '#231e28');
  metalGrad.addColorStop(1, '#685058');
  cfc.fillStyle = metalGrad;
  cfc.fill();

  // Punch out window aperture cleanly
  cfc.save();
  cfc.globalCompositeOperation = 'destination-out';
  tracePoly(cfc, CARD_WINDOW_PX, sx, sy);
  cfc.fill();
  cfc.restore();

  // Inner metallic gold chamfer around window
  tracePoly(cfc, CARD_WINDOW_PX, sx, sy);
  cfc.strokeStyle = cfg.accentSecondary;
  cfc.lineWidth = 2.4;
  cfc.stroke();

  // Outer fine trim
  tracePoly(cfc, CARD_OUTER_PX, sx, sy);
  cfc.strokeStyle = 'rgba(235, 212, 189, 0.45)';
  cfc.lineWidth = 3;
  cfc.stroke();

  // Top bezel engraved tags
  cfc.fillStyle = cfg.accentSecondary;
  cfc.font = '600 12px ui-monospace, monospace';
  cfc.textAlign = 'left';
  cfc.fillText(cfg.code, 48, 52);
  cfc.textAlign = 'right';
  cfc.fillText(cfg.series, w - 48, 52);

  // Bottom nameplate plaque
  cfc.fillStyle = 'rgba(18, 15, 22, 0.78)';
  cfc.fillRect(46, 722, w - 92, 114);
  cfc.strokeStyle = `${cfg.accentSecondary}66`;
  cfc.lineWidth = 1.2;
  cfc.strokeRect(46, 722, w - 92, 114);

  cfc.fillStyle = '#efe2d4';
  cfc.font = '600 32px Georgia, serif';
  cfc.textAlign = 'center';
  cfc.fillText(cfg.titleEn, w * 0.5, 774);

  cfc.fillStyle = cfg.accentSecondary;
  cfc.font = '500 13px "Noto Sans CJK SC", sans-serif';
  cfc.fillText(`${cfg.titleCn}  ·  ${cfg.subtitle}`, w * 0.5, 808);

  // 5. Rear card back plate
  const [bp, bpc] = makeCanvas(w, h);
  tracePoly(bpc, CARD_OUTER_PX, sx, sy);
  const backGrad = bpc.createLinearGradient(0, 0, w, h);
  backGrad.addColorStop(0, '#231926');
  backGrad.addColorStop(0.5, '#15111b');
  backGrad.addColorStop(1, '#261822');
  bpc.fillStyle = backGrad;
  bpc.fill();

  tracePoly(bpc, CARD_OUTER_PX, sx, sy);
  bpc.strokeStyle = `${cfg.accentSecondary}88`;
  bpc.lineWidth = 4;
  bpc.stroke();

  // Decorative emblem on reverse
  bpc.strokeStyle = `${cfg.accentSecondary}66`;
  bpc.lineWidth = 1.6;
  bpc.strokeRect(36, 36, w - 72, h - 72);
  for (const r of [110, 150, 185]) {
    bpc.beginPath();
    bpc.arc(w * 0.5, h * 0.45, r, 0, Math.PI * 2);
    bpc.stroke();
  }
  bpc.fillStyle = cfg.accentPrimary;
  bpc.beginPath();
  bpc.moveTo(w * 0.5, h * 0.45 - 64);
  bpc.lineTo(w * 0.5 + 48, h * 0.45);
  bpc.lineTo(w * 0.5, h * 0.45 + 64);
  bpc.lineTo(w * 0.5 - 48, h * 0.45);
  bpc.closePath();
  bpc.fill();
  bpc.strokeStyle = cfg.accentSecondary;
  bpc.lineWidth = 2;
  bpc.stroke();

  bpc.fillStyle = '#efe2d4';
  bpc.font = '600 28px Georgia, serif';
  bpc.textAlign = 'center';
  bpc.fillText(cfg.titleEn, w * 0.5, h * 0.72);
  bpc.fillStyle = cfg.accentSecondary;
  bpc.font = '500 12px ui-monospace, monospace';
  bpc.fillText(`${cfg.archiveLabel} · ${cfg.code}`, w * 0.5, h * 0.76);
  bpc.fillStyle = '#9aa0b2';
  bpc.fillText('LAYERED-25D-STUDIO · OPTICAL RESERVE', w * 0.5, h * 0.89);

  // 6. Portrait states (either custom uploaded portrait or stylized procedural character with 3 blink states)
  const drawProceduralPortrait = (eyeMode: 'open' | 'half' | 'closed'): string => {
    const [pc, ctx] = makeCanvas(w, h);
    ctx.save();
    tracePoly(ctx, CARD_WINDOW_PX, sx, sy);
    ctx.clip();

    // Back hair
    const hg = ctx.createLinearGradient(w * 0.2, 120, w * 0.8, 700);
    hg.addColorStop(0, '#362746');
    hg.addColorStop(0.55, '#1e162a');
    hg.addColorStop(1, '#120d1b');
    ctx.fillStyle = hg;
    ctx.beginPath();
    ctx.moveTo(w * 0.5, 118);
    ctx.bezierCurveTo(w * 0.82, 130, w * 0.86, 480, w * 0.74, 700);
    ctx.lineTo(w * 0.26, 700);
    ctx.bezierCurveTo(w * 0.14, 480, w * 0.18, 130, w * 0.5, 118);
    ctx.fill();

    // Shoulders / velvet mantle
    const cg = ctx.createLinearGradient(0, 420, 0, 710);
    cg.addColorStop(0, cfg.accentPrimary);
    cg.addColorStop(0.55, '#2b1422');
    cg.addColorStop(1, '#120b14');
    ctx.fillStyle = cg;
    ctx.beginPath();
    ctx.moveTo(90, 710);
    ctx.quadraticCurveTo(175, 445, w * 0.5, 420);
    ctx.quadraticCurveTo(w - 175, 445, w - 90, 710);
    ctx.closePath();
    ctx.fill();

    // Gold collar
    ctx.strokeStyle = cfg.accentSecondary;
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(220, 465);
    ctx.quadraticCurveTo(w * 0.5, 550, w - 220, 465);
    ctx.stroke();

    // Neck & face
    ctx.fillStyle = '#e7c8b6';
    ctx.fillRect(w * 0.5 - 26, 378, 52, 72);

    const fg = ctx.createRadialGradient(w * 0.48, 285, 14, w * 0.5, 300, 112);
    fg.addColorStop(0, '#fff3e8');
    fg.addColorStop(0.68, '#efd4c2');
    fg.addColorStop(1, '#cfa492');
    ctx.fillStyle = fg;
    ctx.beginPath();
    ctx.ellipse(w * 0.5, 300, 82, 102, 0, 0, Math.PI * 2);
    ctx.fill();

    // Eyes with 3-state blink
    for (const dir of [-1, 1]) {
      const ex = w * 0.5 + dir * 34;
      const ey = 304;
      if (eyeMode === 'closed') {
        ctx.strokeStyle = '#241524';
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.moveTo(ex - 16, ey + 1);
        ctx.quadraticCurveTo(ex, ey + 7, ex + 16, ey + 1);
        ctx.stroke();
      } else {
        const ry = eyeMode === 'half' ? 5.5 : 10.5;
        ctx.fillStyle = '#fcf8f4';
        ctx.beginPath();
        ctx.ellipse(ex, ey, 17, ry, 0, 0, Math.PI * 2);
        ctx.fill();

        const ig = ctx.createRadialGradient(ex, ey, 1, ex, ey, 8.5);
        ig.addColorStop(0, cfg.accentSecondary);
        ig.addColorStop(0.5, cfg.accentPrimary);
        ig.addColorStop(1, '#2b0d1b');
        ctx.fillStyle = ig;
        ctx.beginPath();
        ctx.ellipse(ex, ey, 8.5, Math.min(8.5, ry), 0, 0, Math.PI * 2);
        ctx.fill();

        if (eyeMode === 'open') {
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(ex - 3, ey - 2.5, 2.4, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.strokeStyle = '#241524';
        ctx.lineWidth = 3.4;
        ctx.beginPath();
        ctx.moveTo(ex - 18, ey - 1);
        ctx.quadraticCurveTo(ex, ey - ry - 3, ex + 18, ey - 1);
        ctx.stroke();
      }
    }

    // Lips
    ctx.strokeStyle = '#b95f6e';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(w * 0.5 - 14, 362);
    ctx.quadraticCurveTo(w * 0.5, 370, w * 0.5 + 14, 362);
    ctx.stroke();

    // Front bangs
    ctx.fillStyle = '#261b34';
    ctx.beginPath();
    ctx.moveTo(w * 0.5 - 88, 250);
    ctx.quadraticCurveTo(w * 0.5 - 70, 155, w * 0.5, 155);
    ctx.quadraticCurveTo(w * 0.5 + 70, 155, w * 0.5 + 88, 250);
    ctx.lineTo(w * 0.5 + 64, 302);
    ctx.lineTo(w * 0.5 + 42, 240);
    ctx.lineTo(w * 0.5 + 15, 294);
    ctx.lineTo(w * 0.5 - 6, 232);
    ctx.lineTo(w * 0.5 - 38, 294);
    ctx.lineTo(w * 0.5 - 60, 240);
    ctx.closePath();
    ctx.fill();

    // Crown ornament
    ctx.strokeStyle = cfg.accentSecondary;
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.moveTo(w * 0.5 - 46, 188);
    ctx.lineTo(w * 0.5, 140);
    ctx.lineTo(w * 0.5 + 46, 188);
    ctx.stroke();

    ctx.restore();
    return pc.toDataURL('image/png');
  };

  const pOpen = customPortraitDataUrl || drawProceduralPortrait('open');
  const pHalf = customPortraitDataUrl || drawProceduralPortrait('half');
  const pClosed = customPortraitDataUrl || drawProceduralPortrait('closed');

  return {
    windowBack: wb.toDataURL('image/png'),
    foilBack: fb.toDataURL('image/png'),
    foilFront: ff.toDataURL('image/png'),
    chromeFront: cf.toDataURL('image/png'),
    backPlate: bp.toDataURL('image/png'),
    portraitOpen: pOpen,
    portraitHalf: pHalf,
    portraitClosed: pClosed,
  };
}
