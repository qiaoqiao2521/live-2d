/**
 * Pure TypeScript port of layered25d/preview/depth_codec.py
 * Grayscale & false-color rainbow depth normalization + OpenGL tangent normal synthesis.
 */

export interface DepthNormResult {
  grayRgba: Uint8ClampedArray;
  detectedRainbow: boolean;
  inverted: boolean;
  minVal: number;
  maxVal: number;
}

export function rgbToHsv(r: number, g: number, b: number): [number, number, number] {
  const rf = r / 255;
  const gf = g / 255;
  const bf = b / 255;
  const max = Math.max(rf, gf, bf);
  const min = Math.min(rf, gf, bf);
  const d = max - min;
  const s = max > 1e-6 ? d / max : 0;
  let h = 0;
  if (d > 1e-6) {
    if (max === rf) h = ((gf - bf) / d) % 6;
    else if (max === gf) h = (bf - rf) / d + 2;
    else h = (rf - gf) / d + 4;
    h = (h / 6 + 1) % 1;
  }
  return [h, s, max];
}

export function detectRainbowDepth(rgba: Uint8ClampedArray, width: number, height: number): boolean {
  const total = width * height;
  if (total === 0) return false;
  const step = Math.max(1, Math.floor(total / 25000));
  let vivid = 0;
  let sampled = 0;
  const hues: number[] = [];

  for (let i = 0; i < total; i += step) {
    const p = i * 4;
    const [hu, s, v] = rgbToHsv(rgba[p], rgba[p + 1], rgba[p + 2]);
    sampled++;
    if (s > 0.35 && v > 0.18) {
      vivid++;
      hues.push(hu);
    }
  }

  if (sampled === 0 || vivid / sampled <= 0.25 || hues.length < 4) {
    return false;
  }
  hues.sort((a, b) => a - b);
  const p05 = hues[Math.floor(hues.length * 0.05)];
  const p95 = hues[Math.min(hues.length - 1, Math.floor(hues.length * 0.95))];
  return p95 - p05 > 0.28;
}

export function normalizeDepthBuffer(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  invert = false
): DepthNormResult {
  const rainbow = detectRainbowDepth(rgba, width, height);
  const count = width * height;
  const raw = new Float32Array(count);

  let minVal = 1;
  let maxVal = 0;

  for (let i = 0; i < count; i++) {
    const p = i * 4;
    let val: number;
    if (rainbow) {
      const [hu, s, v] = rgbToHsv(rgba[p], rgba[p + 1], rgba[p + 2]);
      const unwrapped = Math.max(-0.05, Math.min(0.76, hu > 0.86 ? hu - 1 : hu));
      val = s < 0.12 ? v : 1.0 - (unwrapped + 0.05) / 0.81;
    } else {
      val = (0.2126 * rgba[p] + 0.7152 * rgba[p + 1] + 0.0722 * rgba[p + 2]) / 255;
    }
    raw[i] = val;
    if (val < minVal) minVal = val;
    if (val > maxVal) maxVal = val;
  }

  const out = new Uint8ClampedArray(count * 4);
  const span = maxVal - minVal;

  for (let i = 0; i < count; i++) {
    let norm = span > 1e-5 ? (raw[i] - minVal) / span : raw[i];
    norm = Math.max(0, Math.min(1, norm));
    if (invert) norm = 1 - norm;
    const g = Math.round(norm * 255);
    const p = i * 4;
    out[p] = g;
    out[p + 1] = g;
    out[p + 2] = g;
    out[p + 3] = 255;
  }

  return {
    grayRgba: out,
    detectedRainbow: rainbow,
    inverted: invert,
    minVal,
    maxVal,
  };
}

/**
 * Derive OpenGL tangent-space normal map (R=+X right, G=+Y up, B=+Z out) from grayscale depth RGBA.
 */
export function deriveNormalFromDepthBuffer(
  depthRgba: Uint8ClampedArray,
  width: number,
  height: number,
  strength = 3.2
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(width * height * 4);
  const at = (x: number, y: number): number => {
    const cx = Math.max(0, Math.min(width - 1, x));
    const cy = Math.max(0, Math.min(height - 1, y));
    return depthRgba[(cy * width + cx) * 4] / 255;
  };

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * 0.5;
      const dy = (at(x, y + 1) - at(x, y - 1)) * 0.5;
      let nx = -dx * strength;
      let ny = dy * strength;
      let nz = 1.0;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len;
      ny /= len;
      nz /= len;

      const p = (y * width + x) * 4;
      out[p] = Math.round((nx * 0.5 + 0.5) * 255);
      out[p + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      out[p + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      out[p + 3] = 255;
    }
  }
  return out;
}
