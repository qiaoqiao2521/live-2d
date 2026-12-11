import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Download, Flashlight, Layers, RotateCcw, Sparkles, Upload } from 'lucide-react';
import { deriveNormalFromDepthBuffer, normalizeDepthBuffer } from '../lib/depthCodec';
import { generateInspectorDemo } from '../lib/demoAssets';
import { buildOfflineInspectorHtml, triggerBlobDownload } from '../lib/offlineExporter';

const MODE_NAMES = ['FINAL', 'ALBEDO', 'DEPTH', 'NORMAL', 'SPLIT'] as const;

const LIGHT_SWATCHES: Array<{ label: string; rgb: [number, number, number]; hex: string }> = [
  { label: '影棚暖白', rgb: [1.0, 0.96, 0.92], hex: '#fff5ea' },
  { label: '鎏金侧光', rgb: [1.0, 0.82, 0.58], hex: '#ffd194' },
  { label: '冷青轮廓', rgb: [0.7, 0.9, 1.0], hex: '#b3e6ff' },
  { label: '绯红氛围', rgb: [1.0, 0.62, 0.74], hex: '#ff9ebd' },
];

const VS_SRC = `#version 300 es
in vec2 aPos;
out vec2 vUv;
void main(){
  vUv = aPos * 0.5 + 0.5;
  vUv.y = 1.0 - vUv.y;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

const FS_SRC = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D uAlbedo;
uniform sampler2D uDepth;
uniform sampler2D uNormal;
uniform int uMode;
uniform vec2 uTilt;
uniform float uDepthAmt;
uniform float uFocus;
uniform float uInvert;
uniform int uFlash;
uniform vec3 uLightPos;
uniform vec3 uLightCol;
uniform float uLightInt;
uniform float uSpec;
uniform float uAmbient;

float sampleDepth(vec2 uv){
  float d = texture(uDepth, clamp(uv, 0.001, 0.999)).r;
  return uInvert > 0.5 ? (1.0 - d) : d;
}

vec2 parallaxUv(vec2 uv){
  vec2 delta = uTilt * uDepthAmt;
  vec2 cur = uv;
  for(int i = 0; i < 6; i++){
    float d = sampleDepth(cur) - uFocus;
    cur = uv - delta * d;
  }
  return clamp(cur, 0.001, 0.999);
}

void main(){
  if(uMode == 1){
    fragColor = texture(uAlbedo, vUv);
    return;
  }
  if(uMode == 2){
    float d = sampleDepth(vUv);
    fragColor = vec4(vec3(d), 1.0);
    return;
  }
  if(uMode == 3){
    fragColor = vec4(texture(uNormal, vUv).rgb, 1.0);
    return;
  }
  bool rightSide = (uMode != 4) || (vUv.x >= 0.5);
  if(uMode == 4 && abs(vUv.x - 0.5) < 0.0024){
    fragColor = vec4(0.85, 0.65, 0.47, 1.0);
    return;
  }
  if(!rightSide){
    fragColor = texture(uAlbedo, vUv);
    return;
  }
  vec2 pUv = parallaxUv(vUv);
  vec4 base = texture(uAlbedo, pUv);
  if(uFlash == 0){
    fragColor = base;
    return;
  }
  vec3 N = normalize(texture(uNormal, pUv).rgb * 2.0 - 1.0);
  float h = sampleDepth(pUv) * 0.25;
  vec3 P = vec3(pUv.x, 1.0 - pUv.y, h);
  vec3 Lvec = vec3(uLightPos.x, 1.0 - uLightPos.y, uLightPos.z) - P;
  float dist = length(Lvec);
  vec3 L = Lvec / max(dist, 1e-4);
  vec3 V = normalize(vec3(uTilt * 0.5, 1.0));
  vec3 H = normalize(L + V);
  float atten = 1.0 / (1.0 + 1.35 * dist * dist);
  float ndl = max(dot(N, L), 0.0);
  float spec = pow(max(dot(N, H), 0.0), 34.0) * uSpec;
  float rim = pow(1.0 - max(dot(N, V), 0.0), 3.0) * 0.14;
  vec3 lit = base.rgb * (uAmbient + uLightCol * uLightInt * atten * ndl)
           + uLightCol * (spec * uLightInt * atten + rim * atten);
  fragColor = vec4(lit, base.a);
}`;

interface GlBundle {
  gl: WebGL2RenderingContext;
  prog: WebGLProgram;
  textures: Record<'albedo' | 'depth' | 'normal', WebGLTexture>;
  uniforms: Record<string, WebGLUniformLocation | null>;
}

export const DepthInspectorView: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const frameRef = useRef<HTMLDivElement | null>(null);
  const angleReadoutRef = useRef<HTMLElement | null>(null);

  const [mode, setMode] = useState(0);
  const [depthAmt, setDepthAmt] = useState(0.032);
  const [maxAngle, setMaxAngle] = useState(6.0);
  const [focusPlane, setFocusPlane] = useState(0.55);
  const [invertDepth, setInvertDepth] = useState(false);
  const [autoSway, setAutoSway] = useState(false);
  const [flashlight, setFlashlight] = useState(true);
  const [lightInt, setLightInt] = useState(0.85);
  const [lightZ, setLightZ] = useState(0.52);
  const [specAmt, setSpecAmt] = useState(0.26);
  const [ambientAmt, setAmbientAmt] = useState(0.42);
  const [swatchIdx, setSwatchIdx] = useState(0);
  const [backendLabel, setBackendLabel] = useState<'WEBGL2' | 'CANVAS2D'>('WEBGL2');
  const [dimText, setDimText] = useState('720×960');
  const [dragging, setDragging] = useState(false);

  const [slotInfo, setSlotInfo] = useState({
    albedo: '内置 2.5D 立绘示例 (720×960)',
    depth: '内置对齐灰度深度图',
    normal: '由深度自动推导 (Sobel)',
  });

  const srcRef = useRef<{
    albedo: HTMLCanvasElement;
    depth: HTMLCanvasElement;
    normal: HTMLCanvasElement;
    hasCustomNormal: boolean;
  } | null>(null);

  const glRef = useRef<GlBundle | null>(null);
  const rafRef = useRef<number>(0);

  // Mutable animation & shader params ref so RAF loop never triggers React re-renders
  const animRef = useRef({
    mode: 0,
    depthAmt: 0.032,
    maxAngle: 6.0,
    focusPlane: 0.55,
    invertDepth: false,
    autoSway: false,
    flashlight: true,
    lightInt: 0.85,
    lightZ: 0.52,
    specAmt: 0.26,
    ambientAmt: 0.42,
    lightColor: [1.0, 0.96, 0.92] as [number, number, number],
    yaw: 0,
    pitch: 0,
    targetYaw: 0,
    targetPitch: 0,
    lightX: 0.56,
    lightY: 0.38,
    clock: 0,
    lastTs: 0,
  });

  const renderFrame = useCallback(() => {
    const canvas = canvasRef.current;
    const srcs = srcRef.current;
    if (!canvas || !srcs) return;
    const st = animRef.current;
    const bundle = glRef.current;

    if (bundle) {
      const { gl, prog, uniforms } = bundle;
      gl.useProgram(prog);
      gl.uniform1i(uniforms.uAlbedo, 0);
      gl.uniform1i(uniforms.uDepth, 1);
      gl.uniform1i(uniforms.uNormal, 2);
      gl.uniform1i(uniforms.uMode, st.mode);
      gl.uniform2f(uniforms.uTilt, st.yaw / 6.0, st.pitch / 6.0);
      gl.uniform1f(uniforms.uDepthAmt, st.depthAmt);
      gl.uniform1f(uniforms.uFocus, st.focusPlane);
      gl.uniform1f(uniforms.uInvert, st.invertDepth ? 1.0 : 0.0);
      gl.uniform1i(uniforms.uFlash, st.flashlight ? 1 : 0);
      gl.uniform3f(uniforms.uLightPos, st.lightX, st.lightY, st.lightZ);
      gl.uniform3fv(uniforms.uLightCol, st.lightColor);
      gl.uniform1f(uniforms.uLightInt, st.lightInt);
      gl.uniform1f(uniforms.uSpec, st.specAmt);
      gl.uniform1f(uniforms.uAmbient, st.ambientAmt);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    } else {
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const src = st.mode === 2 ? srcs.depth : st.mode === 3 ? srcs.normal : srcs.albedo;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const ox = st.mode === 0 ? -st.yaw * 2.5 : 0;
      const oy = st.mode === 0 ? -st.pitch * 2.5 : 0;
      ctx.drawImage(src, ox, oy);
      if (st.flashlight && (st.mode === 0 || st.mode === 4)) {
        const gx = st.lightX * canvas.width;
        const gy = st.lightY * canvas.height;
        const rg = ctx.createRadialGradient(gx, gy, 10, gx, gy, canvas.width * 0.55);
        rg.addColorStop(0, `rgba(255,245,232,${Math.min(0.45, st.lightInt * 0.25)})`);
        rg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.globalCompositeOperation = 'screen';
        ctx.fillStyle = rg;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.globalCompositeOperation = 'source-over';
      }
    }

    if (angleReadoutRef.current) {
      angleReadoutRef.current.textContent = `${st.yaw.toFixed(1)}°, ${st.pitch.toFixed(1)}°`;
    }
  }, []);

  const scheduleLoop = useCallback(() => {
    if (rafRef.current) return;
    const step = (ts: number) => {
      rafRef.current = 0;
      const st = animRef.current;
      const dt = st.lastTs ? Math.min(0.08, (ts - st.lastTs) / 1000) : 1 / 60;
      st.lastTs = ts;
      st.clock += dt;

      if (st.autoSway) {
        st.targetYaw = Math.sin(st.clock * 1.45) * st.maxAngle;
        st.targetPitch = Math.cos(st.clock * 0.95) * st.maxAngle * 0.45;
      }

      const k = 1 - Math.exp(-10 * dt);
      st.yaw += (st.targetYaw - st.yaw) * k;
      st.pitch += (st.targetPitch - st.pitch) * k;

      renderFrame();

      const unsettled =
        Math.abs(st.yaw - st.targetYaw) + Math.abs(st.pitch - st.targetPitch) > 0.015;
      if (st.autoSway || unsettled) {
        rafRef.current = requestAnimationFrame(step);
      } else {
        st.lastTs = 0;
      }
    };
    rafRef.current = requestAnimationFrame(step);
  }, [renderFrame]);

  const uploadTextures = useCallback(() => {
    const canvas = canvasRef.current;
    const srcs = srcRef.current;
    if (!canvas || !srcs) return;
    const w = srcs.albedo.width;
    const h = srcs.albedo.height;
    canvas.width = w;
    canvas.height = h;
    setDimText(`${w}×${h}`);

    const bundle = glRef.current;
    if (bundle) {
      const { gl, textures } = bundle;
      gl.viewport(0, 0, w, h);
      (['albedo', 'depth', 'normal'] as const).forEach((key, idx) => {
        gl.activeTexture(gl.TEXTURE0 + idx);
        gl.bindTexture(gl.TEXTURE_2D, textures[key]);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, srcs[key]);
      });
    }
    renderFrame();
  }, [renderFrame]);

  const synthNormalFromDepth = useCallback((strength = 3.2) => {
    const srcs = srcRef.current;
    if (!srcs) return;
    const w = srcs.depth.width;
    const h = srcs.depth.height;
    srcs.normal.width = w;
    srcs.normal.height = h;
    const dctx = srcs.depth.getContext('2d', { willReadFrequently: true });
    const nctx = srcs.normal.getContext('2d');
    if (!dctx || !nctx) return;
    const dd = dctx.getImageData(0, 0, w, h).data;
    const normRgba = deriveNormalFromDepthBuffer(dd, w, h, strength);
    const out = nctx.createImageData(w, h);
    out.data.set(normRgba);
    nctx.putImageData(out, 0, 0);
  }, []);

  // Initialize WebGL2 + demo artwork once
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const demo = generateInspectorDemo();
    const normalCanvas = document.createElement('canvas');
    normalCanvas.width = demo.depthCanvas.width;
    normalCanvas.height = demo.depthCanvas.height;

    srcRef.current = {
      albedo: demo.albedoCanvas,
      depth: demo.depthCanvas,
      normal: normalCanvas,
      hasCustomNormal: false,
    };

    const gl = canvas.getContext('webgl2', {
      preserveDrawingBuffer: true,
      premultipliedAlpha: false,
      antialias: false,
    });

    if (gl) {
      try {
        const compile = (type: number, src: string) => {
          const sh = gl.createShader(type);
          if (!sh) throw new Error('Shader creation failed');
          gl.shaderSource(sh, src);
          gl.compileShader(sh);
          if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
            throw new Error(gl.getShaderInfoLog(sh) || 'Shader compile error');
          }
          return sh;
        };
        const prog = gl.createProgram();
        if (!prog) throw new Error('Program creation failed');
        gl.attachShader(prog, compile(gl.VERTEX_SHADER, VS_SRC));
        gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FS_SRC));
        gl.linkProgram(prog);
        if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
          throw new Error(gl.getProgramInfoLog(prog) || 'Program link error');
        }
        const buf = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, buf);
        gl.bufferData(
          gl.ARRAY_BUFFER,
          new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
          gl.STATIC_DRAW
        );
        const loc = gl.getAttribLocation(prog, 'aPos');
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

        const uniformNames = [
          'uAlbedo', 'uDepth', 'uNormal', 'uMode', 'uTilt', 'uDepthAmt',
          'uFocus', 'uInvert', 'uFlash', 'uLightPos', 'uLightCol',
          'uLightInt', 'uSpec', 'uAmbient',
        ];
        const uniforms: Record<string, WebGLUniformLocation | null> = {};
        for (const name of uniformNames) uniforms[name] = gl.getUniformLocation(prog, name);

        const makeTex = () => {
          const t = gl.createTexture();
          if (!t) throw new Error('Texture creation failed');
          gl.bindTexture(gl.TEXTURE_2D, t);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
          return t;
        };
        glRef.current = {
          gl,
          prog,
          uniforms,
          textures: { albedo: makeTex(), depth: makeTex(), normal: makeTex() },
        };
        setBackendLabel('WEBGL2');
      } catch {
        glRef.current = null;
        setBackendLabel('CANVAS2D');
      }
    } else {
      setBackendLabel('CANVAS2D');
    }

    synthNormalFromDepth(3.2);
    uploadTextures();

    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    };
  }, [synthNormalFromDepth, uploadTextures]);

  // Sync React controls to mutable shader params and trigger immediate redraw
  useEffect(() => {
    const st = animRef.current;
    st.mode = mode;
    st.depthAmt = depthAmt;
    st.maxAngle = maxAngle;
    st.focusPlane = focusPlane;
    st.invertDepth = invertDepth;
    st.autoSway = autoSway;
    st.flashlight = flashlight;
    st.lightInt = lightInt;
    st.lightZ = lightZ;
    st.specAmt = specAmt;
    st.ambientAmt = ambientAmt;
    st.lightColor = LIGHT_SWATCHES[swatchIdx].rgb;
    renderFrame();
    if (autoSway) scheduleLoop();
  }, [
    mode,
    depthAmt,
    maxAngle,
    focusPlane,
    invertDepth,
    autoSway,
    flashlight,
    lightInt,
    lightZ,
    specAmt,
    ambientAmt,
    swatchIdx,
    renderFrame,
    scheduleLoop,
  ]);

  // Keyboard shortcuts (1-5 modes, F flashlight, R reset)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      const k = e.key.toLowerCase();
      if (k >= '1' && k <= '5') {
        setMode(Number(k) - 1);
      } else if (k === 'f') {
        setFlashlight((v) => !v);
      } else if (k === 'r') {
        setAutoSway(false);
        animRef.current.targetYaw = 0;
        animRef.current.targetPitch = 0;
        animRef.current.lightX = 0.56;
        animRef.current.lightY = 0.38;
        scheduleLoop();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [scheduleLoop]);

  const applyUploadedFile = useCallback(
    async (slot: 'albedo' | 'depth' | 'normal', file: File) => {
      const srcs = srcRef.current;
      if (!srcs) return;
      const url = URL.createObjectURL(file);
      try {
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
          const i = new Image();
          i.onload = () => resolve(i);
          i.onerror = () => reject(new Error('Image load failed'));
          i.src = url;
        });

        if (slot === 'albedo') {
          srcs.albedo.width = img.naturalWidth;
          srcs.albedo.height = img.naturalHeight;
          srcs.albedo.getContext('2d')?.drawImage(img, 0, 0);
          setSlotInfo((prev) => ({
            ...prev,
            albedo: `${file.name} (${img.naturalWidth}×${img.naturalHeight})`,
          }));
          if (srcs.depth.width !== img.naturalWidth || srcs.depth.height !== img.naturalHeight) {
            const tmp = document.createElement('canvas');
            tmp.width = img.naturalWidth;
            tmp.height = img.naturalHeight;
            tmp.getContext('2d')?.drawImage(srcs.depth, 0, 0, tmp.width, tmp.height);
            srcs.depth.width = tmp.width;
            srcs.depth.height = tmp.height;
            srcs.depth.getContext('2d')?.drawImage(tmp, 0, 0);
            if (!srcs.hasCustomNormal) synthNormalFromDepth(3.2);
          }
        } else if (slot === 'depth') {
          const w = srcs.albedo.width || img.naturalWidth;
          const h = srcs.albedo.height || img.naturalHeight;
          srcs.depth.width = w;
          srcs.depth.height = h;
          const ctx = srcs.depth.getContext('2d', { willReadFrequently: true });
          if (ctx) {
            ctx.drawImage(img, 0, 0, w, h);
            const id = ctx.getImageData(0, 0, w, h);
            const res = normalizeDepthBuffer(id.data, w, h, false);
            id.data.set(res.grayRgba);
            ctx.putImageData(id, 0, 0);
            setSlotInfo((prev) => ({
              ...prev,
              depth: `${file.name}${res.detectedRainbow ? ' · 彩虹已解码' : ' · 灰度'}`,
            }));
          }
          if (!srcs.hasCustomNormal) synthNormalFromDepth(3.2);
        } else {
          const w = srcs.albedo.width || img.naturalWidth;
          const h = srcs.albedo.height || img.naturalHeight;
          srcs.normal.width = w;
          srcs.normal.height = h;
          srcs.normal.getContext('2d')?.drawImage(img, 0, 0, w, h);
          srcs.hasCustomNormal = true;
          setSlotInfo((prev) => ({ ...prev, normal: `${file.name} (已载入)` }));
        }
        uploadTextures();
      } finally {
        URL.revokeObjectURL(url);
      }
    },
    [synthNormalFromDepth, uploadTextures]
  );

  const handleReset = () => {
    setAutoSway(false);
    animRef.current.targetYaw = 0;
    animRef.current.targetPitch = 0;
    animRef.current.lightX = 0.56;
    animRef.current.lightY = 0.38;
    scheduleLoop();
  };

  const handleExportHtml = () => {
    const srcs = srcRef.current;
    if (!srcs) return;
    const html = buildOfflineInspectorHtml({
      title: '2.5D 深度与法线离线验货台',
      albedoDataUrl: srcs.albedo.toDataURL('image/png'),
      depthDataUrl: srcs.depth.toDataURL('image/png'),
      normalDataUrl: srcs.normal.toDataURL('image/png'),
    });
    triggerBlobDownload('depth_normal_inspector_offline.html', new Blob([html], { type: 'text/html;charset=utf-8' }));
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_348px] flex-1 min-h-0 lg:overflow-hidden">
      {/* Left Interactive 2.5D Viewport */}
      <div
        className={`relative grid place-items-center p-3 lg:p-5 overflow-hidden min-h-[420px] lg:min-h-0 ${
          dragging ? 'bg-[#0b0d14cc]' : ''
        }`}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={async (e) => {
          e.preventDefault();
          setDragging(false);
          const files = Array.from(e.dataTransfer.files).filter((f) => f.type.startsWith('image/'));
          for (const file of files) {
            const n = file.name.toLowerCase();
            const slot =
              n.includes('normal') || n.includes('_nrm')
                ? 'normal'
                : n.includes('depth') || n.includes('_dep')
                ? 'depth'
                : 'albedo';
            await applyUploadedFile(slot, file);
          }
        }}
      >
        <div
          ref={frameRef}
          tabIndex={0}
          aria-label="2.5D 深度与法线交互视口"
          className="relative max-w-full max-h-[calc(100svh-138px)] border border-white/12 rounded-xl overflow-hidden shadow-[0_24px_60px_rgba(0,0,0,0.65)] bg-[#08090d] cursor-crosshair touch-none"
          onPointerMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
            const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
            animRef.current.lightX = nx;
            animRef.current.lightY = ny;
            if (!animRef.current.autoSway) {
              animRef.current.targetYaw = (nx - 0.5) * 2 * animRef.current.maxAngle;
              animRef.current.targetPitch = (ny - 0.5) * 2 * animRef.current.maxAngle;
            }
            scheduleLoop();
          }}
          onPointerLeave={() => {
            if (!animRef.current.autoSway) {
              animRef.current.targetYaw = 0;
              animRef.current.targetPitch = 0;
              scheduleLoop();
            }
          }}
        >
          <canvas
            ref={canvasRef}
            data-testid="inspector-canvas"
            width={720}
            height={960}
            className="block max-w-full max-h-[calc(100svh-142px)] w-auto h-auto"
          />
          <div className="absolute left-3 bottom-3 flex flex-wrap items-center gap-2 px-3 py-1.5 rounded-full bg-[#0b0d14cc] border border-white/12 font-mono-tech text-[11px] text-[#9aa0b2] pointer-events-none">
            <span>
              后端 <b className="text-[#ece8df] font-medium">{backendLabel}</b>
            </span>
            <span>·</span>
            <span>
              画幅 <b className="text-[#ece8df] font-medium">{dimText}</b>
            </span>
            <span>·</span>
            <span>
              视角 <b ref={angleReadoutRef} className="text-[#d9a679]">0.0°, 0.0°</b>
            </span>
            <span>·</span>
            <span>
              通道 <b className="text-[#d9a679]">{MODE_NAMES[mode]}</b>
            </span>
            <span>·</span>
            <span>
              手电筒 <b className="text-[#d9a679]">{flashlight ? 'ON' : 'OFF'}</b>
            </span>
          </div>
        </div>

        {dragging && (
          <div className="absolute inset-4 grid place-items-center rounded-xl border-2 border-dashed border-[#d9a679] bg-[#0b0d14e6] text-[#d9a679] text-sm font-medium z-10 pointer-events-none">
            松开鼠标载入原图 / 深度图 / 法线图（按文件名含 depth / normal 自动归位）
          </div>
        )}
      </div>

      {/* Right Parameter & Layer Inspector Sidebar */}
      <aside className="border-t lg:border-t-0 lg:border-l border-white/10 bg-[#151720] p-4 overflow-y-auto flex flex-col gap-3.5">
        <section className="bg-[#1c1f2b] border border-white/10 rounded-lg p-3 flex flex-col gap-2.5">
          <div className="flex items-center justify-between font-mono-tech text-[11px] uppercase tracking-wider text-[#d9a679]">
            <span className="flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5" />
              检查视图
            </span>
            <span className="text-[#9aa0b2]">Keys 1–5</span>
          </div>
          <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="检查视图通道">
            {[
              { id: 0, label: '1 合成视差 + 光照' },
              { id: 1, label: '2 仅原图 Albedo' },
              { id: 2, label: '3 深度图 Depth' },
              { id: 3, label: '4 法线图 Normal' },
              { id: 4, label: '5 左右分屏（原图 / 视差光照）', span2: true },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                aria-pressed={mode === item.id}
                onClick={() => setMode(item.id)}
                className={`${item.span2 ? 'col-span-2' : ''} px-2.5 py-1.5 rounded-md text-xs border transition cursor-pointer ${
                  mode === item.id
                    ? 'bg-[#34261e] border-[#d9a679] text-[#ffe7cf]'
                    : 'bg-[#12141c] border-white/10 text-[#ece8df] hover:border-[#d9a679]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </section>

        <section className="bg-[#1c1f2b] border border-white/10 rounded-lg p-3 flex flex-col gap-2.5">
          <div className="flex items-center justify-between font-mono-tech text-[11px] uppercase tracking-wider text-[#d9a679]">
            <span>2.5D 视差参数</span>
            <span className="text-[#9aa0b2]">Safe ≤ 6°</span>
          </div>

          <div className="grid grid-cols-[1fr_auto] gap-x-2 gap-y-1 items-center">
            <label htmlFor="depth-amt" className="text-xs text-[#cfd4e0]">视差强度</label>
            <output className="font-mono-tech text-[11px] text-[#d9a679]">{depthAmt.toFixed(3)}</output>
            <input
              id="depth-amt"
              type="range"
              min={0}
              max={0.09}
              step={0.002}
              value={depthAmt}
              onChange={(e) => setDepthAmt(Number(e.target.value))}
              className="col-span-2 studio-range"
            />
          </div>

          <div className="grid grid-cols-[1fr_auto] gap-x-2 gap-y-1 items-center">
            <label htmlFor="max-angle" className="text-xs text-[#cfd4e0]">最大倾角 (°)</label>
            <output className="font-mono-tech text-[11px] text-[#d9a679]">{maxAngle.toFixed(1)}°</output>
            <input
              id="max-angle"
              type="range"
              min={1}
              max={15}
              step={0.5}
              value={maxAngle}
              onChange={(e) => setMaxAngle(Number(e.target.value))}
              className="col-span-2 studio-range"
            />
          </div>

          <div className="grid grid-cols-[1fr_auto] gap-x-2 gap-y-1 items-center">
            <label htmlFor="focus-plane" className="text-xs text-[#cfd4e0]">焦平面深度</label>
            <output className="font-mono-tech text-[11px] text-[#d9a679]">{focusPlane.toFixed(2)}</output>
            <input
              id="focus-plane"
              type="range"
              min={0}
              max={1}
              step={0.02}
              value={focusPlane}
              onChange={(e) => setFocusPlane(Number(e.target.value))}
              className="col-span-2 studio-range"
            />
          </div>

          <div className="grid grid-cols-3 gap-1.5 pt-1">
            <button
              type="button"
              aria-pressed={invertDepth}
              onClick={() => setInvertDepth((v) => !v)}
              className={`px-2 py-1.5 rounded-md text-xs border transition cursor-pointer ${
                invertDepth
                  ? 'bg-[#34261e] border-[#d9a679] text-[#ffe7cf]'
                  : 'bg-[#12141c] border-white/10 text-[#ece8df] hover:border-[#d9a679]'
              }`}
            >
              反转远近
            </button>
            <button
              type="button"
              aria-pressed={autoSway}
              onClick={() => setAutoSway((v) => !v)}
              className={`px-2 py-1.5 rounded-md text-xs border transition cursor-pointer ${
                autoSway
                  ? 'bg-[#34261e] border-[#d9a679] text-[#ffe7cf]'
                  : 'bg-[#12141c] border-white/10 text-[#ece8df] hover:border-[#d9a679]'
              }`}
            >
              自动摇镜
            </button>
            <button
              type="button"
              onClick={handleReset}
              className="px-2 py-1.5 rounded-md text-xs border bg-[#12141c] border-white/10 text-[#ece8df] hover:border-[#d9a679] transition flex items-center justify-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              复位
            </button>
          </div>
        </section>

        <section className="bg-[#1c1f2b] border border-white/10 rounded-lg p-3 flex flex-col gap-2.5">
          <div className="flex items-center justify-between font-mono-tech text-[11px] uppercase tracking-wider text-[#d9a679]">
            <span className="flex items-center gap-1.5">
              <Flashlight className="w-3.5 h-3.5" />
              法线手电筒光照
            </span>
            <span className="text-[#9aa0b2]">Key F</span>
          </div>

          <button
            type="button"
            aria-pressed={flashlight}
            onClick={() => setFlashlight((v) => !v)}
            className={`w-full py-1.5 rounded-md text-xs border transition cursor-pointer ${
              flashlight
                ? 'bg-[#34261e] border-[#d9a679] text-[#ffe7cf]'
                : 'bg-[#12141c] border-white/10 text-[#ece8df] hover:border-[#d9a679]'
            }`}
          >
            {flashlight ? '手电筒：开启 (F)' : '手电筒：关闭 (F)'}
          </button>

          {[
            { id: 'light-int', label: '主光强度', val: lightInt, set: setLightInt, min: 0, max: 2.5, step: 0.05 },
            { id: 'light-z', label: '光源高度 Z', val: lightZ, set: setLightZ, min: 0.12, max: 1.2, step: 0.02 },
            { id: 'spec-amt', label: '高光光泽', val: specAmt, set: setSpecAmt, min: 0, max: 1.2, step: 0.02 },
            { id: 'ambient-amt', label: '环境底光', val: ambientAmt, set: setAmbientAmt, min: 0.1, max: 1.0, step: 0.02 },
          ].map((ctrl) => (
            <div key={ctrl.id} className="grid grid-cols-[1fr_auto] gap-x-2 gap-y-0.5 items-center">
              <label htmlFor={ctrl.id} className="text-xs text-[#cfd4e0]">{ctrl.label}</label>
              <output className="font-mono-tech text-[11px] text-[#d9a679]">{ctrl.val.toFixed(2)}</output>
              <input
                id={ctrl.id}
                type="range"
                min={ctrl.min}
                max={ctrl.max}
                step={ctrl.step}
                value={ctrl.val}
                onChange={(e) => ctrl.set(Number(e.target.value))}
                className="col-span-2 studio-range"
              />
            </div>
          ))}

          <div className="flex items-center justify-between pt-1">
            <span className="text-xs text-[#cfd4e0]">光色预设</span>
            <div className="flex items-center gap-2">
              {LIGHT_SWATCHES.map((sw, idx) => (
                <button
                  key={sw.label}
                  type="button"
                  aria-label={`光色预设 ${sw.label}`}
                  aria-pressed={swatchIdx === idx}
                  title={sw.label}
                  onClick={() => setSwatchIdx(idx)}
                  style={{ backgroundColor: sw.hex }}
                  className={`w-6 h-6 rounded-full border-2 transition cursor-pointer ${
                    swatchIdx === idx ? 'border-white scale-110' : 'border-transparent opacity-80 hover:opacity-100'
                  }`}
                />
              ))}
            </div>
          </div>
        </section>

        <section className="bg-[#1c1f2b] border border-white/10 rounded-lg p-3 flex flex-col gap-2">
          <div className="flex items-center justify-between font-mono-tech text-[11px] uppercase tracking-wider text-[#d9a679]">
            <span className="flex items-center gap-1.5">
              <Upload className="w-3.5 h-3.5" />
              本地图层槽位
            </span>
            <span className="text-[#9aa0b2]">零上传</span>
          </div>

          {(
            [
              { key: 'albedo', title: '原图 Albedo', info: slotInfo.albedo },
              { key: 'depth', title: '深度图 Depth', info: slotInfo.depth },
              { key: 'normal', title: '法线图 Normal', info: slotInfo.normal },
            ] as const
          ).map((slot) => (
            <div
              key={slot.key}
              className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-md bg-[#10121a] border border-white/10"
            >
              <div className="min-w-0">
                <div className="text-xs text-[#d6dae4]">{slot.title}</div>
                <div className="font-mono-tech text-[10px] text-[#9aa0b2] truncate">{slot.info}</div>
              </div>
              <label className="shrink-0 px-2.5 py-1 rounded border border-white/12 bg-[#1b1f2c] text-[11px] hover:border-[#d9a679] hover:text-[#ffe7cf] cursor-pointer">
                选择
                <input
                  type="file"
                  accept="image/*"
                  aria-label={`选择${slot.title}`}
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void applyUploadedFile(slot.key, file);
                  }}
                />
              </label>
            </div>
          ))}

          <button
            type="button"
            onClick={handleExportHtml}
            className="mt-1 w-full py-2 px-3 rounded-md text-xs font-medium bg-[#34261e] border border-[#d9a679] text-[#ffe7cf] hover:bg-[#433025] transition flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            导出单文件离线验货 HTML
          </button>
          <p className="text-[10px] text-[#9aa0b2] flex items-center gap-1 m-0">
            <Sparkles className="w-3 h-3 text-[#d9a679] shrink-0" />
            支持拖拽任意原图 + 灰度/彩虹深度图 + 法线图到左侧画布
          </p>
        </section>
      </aside>
    </div>
  );
};
