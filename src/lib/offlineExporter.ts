/**
 * Standalone single-file offline HTML & binary artifact exporter
 * matching l25d preview & l25d flowcard strict offline CSP bundles.
 */

import { CARD_OUTER_PX, CARD_WINDOW_PX, type FlowCardConfig } from './flowCardSim';
import type { FlowCardPlates } from './demoAssets';

function escHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function triggerBlobDownload(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function buildOfflineInspectorHtml(params: {
  title: string;
  albedoDataUrl: string;
  depthDataUrl: string;
  normalDataUrl: string;
}): string {
  const payload = JSON.stringify({
    albedo: params.albedoDataUrl,
    depth: params.depthDataUrl,
    normal: params.normalDataUrl,
  });
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: blob:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'none'">
<title>${escHtml(params.title)}</title>
<style>
body{margin:0;min-height:100svh;background:#0d0e13;color:#ece8df;font:13px/1.5 system-ui,sans-serif;display:grid;place-items:center}
.wrap{display:grid;gap:12px;justify-items:center;padding:18px}
canvas{max-width:92vw;max-height:80svh;border:1px solid #ffffff22;border-radius:10px;background:#08090d}
.bar{display:flex;gap:8px;flex-wrap:wrap;justify-content:center}
button{background:#1c1f2b;color:#ece8df;border:1px solid #ffffff22;border-radius:6px;padding:6px 12px;cursor:pointer}
button.on{background:#34261e;border-color:#d9a679;color:#ffe7cf}
</style>
</head>
<body>
<div class="wrap">
  <canvas id="c" width="720" height="960"></canvas>
  <div class="bar">
    <button id="m0" class="on">1 合成</button>
    <button id="m1">2 原图</button>
    <button id="m2">3 深度</button>
    <button id="m3">4 法线</button>
  </div>
</div>
<script>
const P=${payload};
const c=document.getElementById('c'),x=c.getContext('2d');
const imgs={};let mode=0,mx=0.5,my=0.5;
const load=(k,s)=>new Promise(r=>{const i=new Image();i.onload=()=>{imgs[k]=i;r()};i.src=s});
Promise.all([load('albedo',P.albedo),load('depth',P.depth),load('normal',P.normal)]).then(()=>{
  c.width=imgs.albedo.naturalWidth;c.height=imgs.albedo.naturalHeight;draw();
});
function draw(){
  const img=mode===2?imgs.depth:mode===3?imgs.normal:imgs.albedo;
  if(!img)return;
  x.clearRect(0,0,c.width,c.height);
  const ox=mode===0?(0.5-mx)*18:0,oy=mode===0?(0.5-my)*18:0;
  x.drawImage(img,ox,oy);
  if(mode===0){
    const g=x.createRadialGradient(mx*c.width,my*c.height,10,mx*c.width,my*c.height,c.width*0.55);
    g.addColorStop(0,'rgba(255,245,232,0.28)');g.addColorStop(1,'rgba(0,0,0,0)');
    x.globalCompositeOperation='screen';x.fillStyle=g;x.fillRect(0,0,c.width,c.height);x.globalCompositeOperation='source-over';
  }
}
c.addEventListener('pointermove',e=>{const r=c.getBoundingClientRect();mx=(e.clientX-r.left)/r.width;my=(e.clientY-r.top)/r.height;draw();});
[0,1,2,3].forEach(i=>document.getElementById('m'+i).onclick=()=>{mode=i;[0,1,2,3].forEach(j=>document.getElementById('m'+j).classList.toggle('on',j===i));draw();});
</script>
</body>
</html>`;
}

export function buildOfflineFlowCardHtml(cfg: FlowCardConfig, plates: FlowCardPlates): string {
  const outerClip = CARD_OUTER_PX.map(([x, y]) => `${((x / 1260) * 100).toFixed(4)}% ${((y / 1760) * 100).toFixed(4)}%`).join(', ');
  const windowClip = CARD_WINDOW_PX.map(([x, y]) => `${((x / 1260) * 100).toFixed(4)}% ${((y / 1760) * 100).toFixed(4)}%`).join(', ');
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'none'">
<title>${escHtml(cfg.titleCn)} · ${escHtml(cfg.code)} 流麻收藏卡</title>
<style>
body{margin:0;min-height:100svh;background:#111016;color:#e6d9ca;font:14px/1.5 system-ui,sans-serif;display:grid;place-items:center}
.scene{perspective:1040px;display:grid;gap:14px;justify-items:center}
.card{width:min(78vw,360px);aspect-ratio:63/88;position:relative;transform-style:preserve-3d;transition:transform .5s ease}
.card.flipped{transform:rotateY(180deg)}
.face{position:absolute;inset:0;backface-visibility:hidden;border-radius:4.2%/3%;overflow:hidden}
.face.back{transform:rotateY(180deg)}
.face img{position:absolute;inset:0;width:100%;height:100%;object-fit:fill}
.wclip{clip-path:polygon(${windowClip})}
.oclip{clip-path:polygon(${outerClip})}
button{background:#4a2731;color:#f6e1ce;border:1px solid #af696e;padding:8px 18px;border-radius:4px;cursor:pointer}
</style>
</head>
<body>
<div class="scene">
  <div id="card" class="card">
    <div class="face oclip">
      <img src="${plates.windowBack}" alt="">
      <img class="wclip" src="${plates.foilBack}" alt="">
      <img src="${plates.portraitOpen}" alt="">
      <img class="wclip" src="${plates.foilFront}" alt="">
      <img src="${plates.chromeFront}" alt="">
    </div>
    <div class="face back oclip">
      <img src="${plates.backPlate}" alt="">
    </div>
  </div>
  <button id="flip">翻面 Flip (${escHtml(cfg.code)})</button>
</div>
<script>
const c=document.getElementById('card');
document.getElementById('flip').onclick=()=>c.classList.toggle('flipped');
</script>
</body>
</html>`;
}
