import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectRainbowDepth,
  normalizeDepthBuffer,
  deriveNormalFromDepthBuffer,
} from './depthCodec';
import {
  DEFAULT_FLOWCARD_CONFIG,
  computeCardGravity,
  initLiveParticles,
  stepLiveParticle,
  runPeriodicBakeAudit,
  isWithinFaceGuard,
  getWebFaceGuard,
} from './flowCardSim';
import {
  DEFAULT_PUPPET_CONFIG,
  textToVisemes,
  solvePuppetMotion,
} from './live2dSolver';
import { packBitsEncodeRow, encodeGroupedPsd } from './psdWriter';

test('depthCodec detects grayscale vs rainbow depth and derives OpenGL normals', () => {
  const w = 32;
  const h = 32;
  const gray = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const v = Math.round((x / (w - 1)) * 255);
      const p = (y * w + x) * 4;
      gray[p] = v;
      gray[p + 1] = v;
      gray[p + 2] = v;
      gray[p + 3] = 255;
    }
  }
  assert.equal(detectRainbowDepth(gray, w, h), false);

  const norm = normalizeDepthBuffer(gray, w, h, false);
  assert.equal(norm.detectedRainbow, false);
  assert.equal(norm.grayRgba[0], 0);
  assert.equal(norm.grayRgba[(w - 1) * 4], 255);

  const nrm = deriveNormalFromDepthBuffer(norm.grayRgba, w, h, 3.2);
  // Center pixel has positive +X height slope => -dx gives R < 128, flat Y => G ~= 128, +Z out => B > 128
  const mid = (16 * w + 16) * 4;
  assert.ok(nrm[mid] < 128, `Expected R < 128 for +X slope, got ${nrm[mid]}`);
  assert.ok(Math.abs(nrm[mid + 1] - 128) <= 2, `Expected G ~= 128, got ${nrm[mid + 1]}`);
  assert.ok(nrm[mid + 2] > 180, `Expected B > 180 (+Z out), got ${nrm[mid + 2]}`);

  // Rainbow false-color depth (red -> green -> blue ramp)
  const rainbow = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const u = x / (w - 1);
      const p = (y * w + x) * 4;
      rainbow[p] = Math.round(Math.max(0, 1 - u * 2) * 255);
      rainbow[p + 1] = Math.round((1 - Math.abs(u - 0.5) * 2) * 255);
      rainbow[p + 2] = Math.round(Math.max(0, (u - 0.5) * 2) * 255);
      rainbow[p + 3] = 255;
    }
  }
  assert.equal(detectRainbowDepth(rainbow, w, h), true);
  const rNorm = normalizeDepthBuffer(rainbow, w, h, false);
  assert.equal(rNorm.detectedRainbow, true);
  // Red (left) should map nearer (brighter) than Blue (right)
  assert.ok(rNorm.grayRgba[0] > rNorm.grayRgba[(w - 1) * 4]);
});

test('flowCardSim gravity, live particles, and 120 Hz periodic bake pass QA gates', () => {
  const [gx, gy] = computeCardGravity(-6, -9, 2.5, 0);
  assert.ok(Math.abs(Math.hypot(gx, gy) - 1) < 1e-6);

  const pts = initLiveParticles(DEFAULT_FLOWCARD_CONFIG);
  assert.equal(pts.length, 166);
  const guard = getWebFaceGuard(DEFAULT_FLOWCARD_CONFIG);
  for (const p of pts) {
    if (!p.deep) {
      assert.equal(isWithinFaceGuard(p.x, p.y, guard, 0), false);
    }
  }

  stepLiveParticle(pts[0], 1 / 60, gx, gy, 0.5);
  assert.ok(pts[0].x >= 48 && pts[0].x <= 582);
  assert.ok(pts[0].y >= 81 && pts[0].y <= 696);

  const receipt = runPeriodicBakeAudit(DEFAULT_FLOWCARD_CONFIG);
  assert.equal(receipt.pass, true, `Bake receipt failed: ${JSON.stringify(receipt)}`);
  assert.ok(receipt.maxPositionClosureError < 1e-4);
  assert.ok(receipt.minFaceMargin120Hz > 0);
  assert.ok(receipt.minWallMargin120Hz > 0);
});

test('live2dSolver maps bilingual dialogue to visemes and closes idle hair loop', () => {
  const vis = textToVisemes('星辉回响 Hello Studio');
  assert.ok(vis.length >= 6);
  for (const v of vis) {
    assert.ok(['A', 'E', 'I', 'O', 'U'].includes(v));
  }

  const idle = solvePuppetMotion(DEFAULT_PUPPET_CONFIG, 'idle');
  assert.equal(idle.poses.length, DEFAULT_PUPPET_CONFIG.idleFrames + 1);
  // Idle loop closes cleanly between frame 0 and last frame
  assert.deepEqual(idle.poses[0].head, idle.poses[idle.frames].head);
  assert.ok(idle.physics.back_hair.peakDeg > 0);
  assert.ok(idle.qaFrames.closed_eye > 0);

  const voiced = solvePuppetMotion(DEFAULT_PUPPET_CONFIG, 'voiced');
  assert.ok(voiced.poses.some((p) => p.mouth !== 'closed'));
  assert.ok(voiced.qaFrames.mouth_a >= 0);
});

test('psdWriter produces valid 8BPS grouped RGBA PSD binary', () => {
  const row = new Uint8Array([7, 7, 7, 7, 7, 1, 2, 3]);
  const enc = packBitsEncodeRow(row);
  assert.ok(enc.length < row.length + 2);

  const rgba = new Uint8ClampedArray(8 * 8 * 4);
  for (let i = 0; i < 64; i++) {
    rgba[i * 4] = 217;
    rgba[i * 4 + 1] = 166;
    rgba[i * 4 + 2] = 121;
    rgba[i * 4 + 3] = 255;
  }

  const psd = encodeGroupedPsd(8, 8, [
    { name: '</Layer group>', width: 0, height: 0, section: 3 },
    { name: 'face_base', width: 8, height: 8, rgba, visible: true },
    { name: '01_Face', width: 0, height: 0, section: 1 },
  ]);
  const sig = String.fromCharCode(psd[0], psd[1], psd[2], psd[3]);
  assert.equal(sig, '8BPS');
  const dv = new DataView(psd.buffer, psd.byteOffset, psd.byteLength);
  assert.equal(dv.getUint16(4, false), 1); // PSD version 1
  assert.equal(dv.getUint16(12, false), 4); // 4 RGBA channels
  assert.equal(dv.getUint32(14, false), 8); // height
  assert.equal(dv.getUint32(18, false), 8); // width
  assert.equal(dv.getUint16(22, false), 8); // 8-bit
  assert.equal(dv.getUint16(24, false), 3); // RGB mode
});
