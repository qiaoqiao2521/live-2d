/**
 * Zero-dependency native Adobe PSD v1 (8-bit RGBA with PackBits RLE & group dividers) encoder.
 * Pure TypeScript port of layered25d/live2d/psd_codec.py
 */

export interface PsdLayerInput {
  name: string;
  width: number;
  height: number;
  rgba?: Uint8ClampedArray;
  visible?: boolean;
  section?: 0 | 1 | 2 | 3; // 0=normal layer, 1=open folder, 3=closing divider
  clip?: boolean;
}

class BinaryWriter {
  private chunks: Uint8Array[] = [];
  private total = 0;

  writeBytes(bytes: Uint8Array): void {
    this.chunks.push(bytes);
    this.total += bytes.length;
  }

  writeAscii(str: string): void {
    const out = new Uint8Array(str.length);
    for (let i = 0; i < str.length; i++) out[i] = str.charCodeAt(i) & 0x7f;
    this.writeBytes(out);
  }

  writeU8(v: number): void {
    this.writeBytes(new Uint8Array([v & 0xff]));
  }

  writeU16(v: number): void {
    const b = new Uint8Array(2);
    new DataView(b.buffer).setUint16(0, v, false);
    this.writeBytes(b);
  }

  writeI16(v: number): void {
    const b = new Uint8Array(2);
    new DataView(b.buffer).setInt16(0, v, false);
    this.writeBytes(b);
  }

  writeU32(v: number): void {
    const b = new Uint8Array(4);
    new DataView(b.buffer).setUint32(0, v >>> 0, false);
    this.writeBytes(b);
  }

  writeI32(v: number): void {
    const b = new Uint8Array(4);
    new DataView(b.buffer).setInt32(0, v | 0, false);
    this.writeBytes(b);
  }

  padTo(align: number): void {
    const rem = this.total % align;
    if (rem !== 0) {
      this.writeBytes(new Uint8Array(align - rem));
    }
  }

  toUint8Array(): Uint8Array {
    const out = new Uint8Array(this.total);
    let offset = 0;
    for (const c of this.chunks) {
      out.set(c, offset);
      offset += c.length;
    }
    return out;
  }
}

export function packBitsEncodeRow(row: Uint8Array): Uint8Array {
  const n = row.length;
  const out: number[] = [];
  const lit: number[] = [];
  let i = 0;

  const flush = () => {
    if (lit.length > 0) {
      out.push(lit.length - 1);
      for (const b of lit) out.push(b);
      lit.length = 0;
    }
  };

  while (i < n) {
    let j = i + 1;
    if (j + 1 < n && row[i] === row[j] && row[i] === row[j + 1]) {
      j += 2;
      while (j < n && j - i < 128 && row[j] === row[i]) j++;
      flush();
      out.push(257 - (j - i), row[i]);
      i = j;
    } else {
      lit.push(row[i]);
      i++;
      if (lit.length === 128) flush();
    }
  }
  flush();
  return new Uint8Array(out);
}

function encodeRlePlane(plane: Uint8Array, width: number, height: number): Uint8Array {
  const w = new BinaryWriter();
  w.writeU16(1); // RLE compression
  const encodedRows: Uint8Array[] = [];
  for (let y = 0; y < height; y++) {
    const row = plane.subarray(y * width, (y + 1) * width);
    const enc = packBitsEncodeRow(row);
    encodedRows.push(enc);
    w.writeU16(enc.length);
  }
  for (const r of encodedRows) w.writeBytes(r);
  return w.toUint8Array();
}

function makeBlock(key: string, payload: Uint8Array): Uint8Array {
  const w = new BinaryWriter();
  w.writeAscii('8BIM');
  w.writeAscii(key);
  w.writeU32(payload.length);
  w.writeBytes(payload);
  w.padTo(2);
  return w.toUint8Array();
}

function encodePascalName(name: string): Uint8Array {
  const ascii = name.replace(/[^\x20-\x7e]/g, '_').slice(0, 250);
  const w = new BinaryWriter();
  w.writeU8(ascii.length);
  w.writeAscii(ascii);
  w.padTo(4);
  return w.toUint8Array();
}

function encodeUtf16Be(name: string): Uint8Array {
  const out = new Uint8Array(name.length * 2);
  const dv = new DataView(out.buffer);
  for (let i = 0; i < name.length; i++) dv.setUint16(i * 2, name.charCodeAt(i), false);
  return out;
}

export function encodeGroupedPsd(canvasW: number, canvasH: number, layers: PsdLayerInput[]): Uint8Array {
  if (canvasW < 1 || canvasH < 1 || layers.length === 0) {
    throw new Error('Invalid PSD canvas dimensions or empty layers');
  }

  const layerRecs: Uint8Array[] = [];
  const channelBlobs: Uint8Array[] = [];

  for (let idx = 0; idx < layers.length; idx++) {
    const layer = layers[idx];
    const uid = idx + 1;
    const isSection = (layer.section ?? 0) !== 0;
    const rec = new BinaryWriter();

    const channels: Array<[number, Uint8Array]> = [];
    let blend = 'norm';

    if (isSection) {
      rec.writeI32(0);
      rec.writeI32(0);
      rec.writeI32(0);
      rec.writeI32(0);
      blend = layer.section === 1 || layer.section === 2 ? 'pass' : 'norm';
    } else {
      const rgba = layer.rgba ?? new Uint8ClampedArray(layer.width * layer.height * 4);
      rec.writeI32(0); // top
      rec.writeI32(0); // left
      rec.writeI32(layer.height); // bottom
      rec.writeI32(layer.width); // right

      const count = layer.width * layer.height;
      const chMap: Array<[number, number]> = [
        [-1, 3],
        [0, 0],
        [1, 1],
        [2, 2],
      ];
      for (const [cid, offset] of chMap) {
        const plane = new Uint8Array(count);
        for (let p = 0; p < count; p++) plane[p] = rgba[p * 4 + offset];
        channels.push([cid, encodeRlePlane(plane, layer.width, layer.height)]);
      }
    }

    rec.writeU16(channels.length);
    for (const [cid, blob] of channels) {
      rec.writeI16(cid);
      rec.writeU32(blob.length);
      channelBlobs.push(blob);
    }

    rec.writeAscii('8BIM');
    rec.writeAscii(blend);
    rec.writeU8(255); // opacity
    rec.writeU8(layer.clip ? 1 : 0);
    rec.writeU8(layer.visible === false ? 2 : 0);
    rec.writeU8(0);

    const extra = new BinaryWriter();
    extra.writeU32(0); // layer mask data
    extra.writeU32(0); // blending ranges
    extra.writeBytes(encodePascalName(layer.name));

    const u16 = encodeUtf16Be(layer.name);
    const luniPayload = new BinaryWriter();
    luniPayload.writeU32(layer.name.length);
    luniPayload.writeBytes(u16);
    extra.writeBytes(makeBlock('luni', luniPayload.toUint8Array()));

    const lyidPayload = new BinaryWriter();
    lyidPayload.writeU32(uid);
    extra.writeBytes(makeBlock('lyid', lyidPayload.toUint8Array()));

    if (isSection) {
      const div = new BinaryWriter();
      div.writeU32(layer.section!);
      if (layer.section === 1 || layer.section === 2) {
        div.writeAscii('8BIM');
        div.writeAscii(blend);
      }
      extra.writeBytes(makeBlock('lsct', div.toUint8Array()));
    }

    const extraBytes = extra.toUint8Array();
    rec.writeU32(extraBytes.length);
    rec.writeBytes(extraBytes);
    layerRecs.push(rec.toUint8Array());
  }

  const layerInfoW = new BinaryWriter();
  layerInfoW.writeI16(-layers.length); // negative count = first alpha channel contains transparency
  for (const r of layerRecs) layerInfoW.writeBytes(r);
  for (const b of channelBlobs) layerInfoW.writeBytes(b);
  layerInfoW.padTo(2);
  const layerInfo = layerInfoW.toUint8Array();

  // Composite preview image (flattened RGBA)
  const merged = new Uint8ClampedArray(canvasW * canvasH * 4);
  for (const layer of layers) {
    if ((layer.section ?? 0) !== 0 || layer.visible === false || !layer.rgba) continue;
    const lw = Math.min(canvasW, layer.width);
    const lh = Math.min(canvasH, layer.height);
    for (let y = 0; y < lh; y++) {
      for (let x = 0; x < lw; x++) {
        const sp = (y * layer.width + x) * 4;
        const dp = (y * canvasW + x) * 4;
        const sa = layer.rgba[sp + 3] / 255;
        if (sa <= 0) continue;
        const da = merged[dp + 3] / 255;
        const outA = sa + da * (1 - sa);
        if (outA > 0) {
          merged[dp] = Math.round((layer.rgba[sp] * sa + merged[dp] * da * (1 - sa)) / outA);
          merged[dp + 1] = Math.round((layer.rgba[sp + 1] * sa + merged[dp + 1] * da * (1 - sa)) / outA);
          merged[dp + 2] = Math.round((layer.rgba[sp + 2] * sa + merged[dp + 2] * da * (1 - sa)) / outA);
          merged[dp + 3] = Math.round(outA * 255);
        }
      }
    }
  }

  // Write merged image data section (RLE across R, G, B, A planes)
  const mergedW = new BinaryWriter();
  mergedW.writeU16(1); // RLE
  const allRows: Uint8Array[] = [];
  for (const offset of [0, 1, 2, 3]) {
    for (let y = 0; y < canvasH; y++) {
      const row = new Uint8Array(canvasW);
      for (let x = 0; x < canvasW; x++) {
        row[x] = merged[(y * canvasW + x) * 4 + offset];
      }
      const enc = packBitsEncodeRow(row);
      allRows.push(enc);
      mergedW.writeU16(enc.length);
    }
  }
  for (const r of allRows) mergedW.writeBytes(r);

  const psd = new BinaryWriter();
  // Header (26 bytes)
  psd.writeAscii('8BPS');
  psd.writeU16(1); // version
  psd.writeBytes(new Uint8Array(6)); // reserved
  psd.writeU16(4); // channels RGBA
  psd.writeU32(canvasH);
  psd.writeU32(canvasW);
  psd.writeU16(8); // depth 8-bit
  psd.writeU16(3); // color mode RGB
  // Color Mode Data
  psd.writeU32(0);
  // Image Resources
  psd.writeU32(0);
  // Layer & Mask Info
  psd.writeU32(4 + layerInfo.length + 4);
  psd.writeU32(layerInfo.length);
  psd.writeBytes(layerInfo);
  psd.writeU32(0); // global layer mask info
  // Image Data
  psd.writeBytes(mergedW.toUint8Array());

  return psd.toUint8Array();
}
