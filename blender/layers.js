import {canvas,imageFile,probeSize} from './files.js';
import {readJson} from './imports.js';

function grayMask(img){
  const c=canvas(img.width,img.height),ctx=c.getContext('2d');
  ctx.drawImage(img,0,0);
  const d=ctx.getImageData(0,0,c.width,c.height);
  for(let i=0;i<d.data.length;i+=4)d.data[i+3]=Math.round(d.data[i]*d.data[i+3]/255);
  ctx.putImageData(d,0,0);return c;
}
function bboxSize(box,label){
  if(!Array.isArray(box)||box.length!==4||!box.every(Number.isInteger))throw Error('缺少有效像素边界：'+label);
  const w=box[2]-box[0],h=box[3]-box[1];
  probeSize(w,h);return [w,h];
}
export async function registered(src,manifest,signal){
  const m=await readJson(manifest,'分层清单');
  if(!Array.isArray(m.canvas)||m.canvas.length!==2||!Array.isArray(m.layers)||!m.layers.length||m.layers.length>400)
    throw Error('分层清单需要画布尺寸和 1–400 个图层（canvas / layers）。');
  const [w,h]=m.canvas;
  probeSize(w,h);
  const ids=new Set(),layers=[];
  let pixels=0;
  const inputs=m.layers.map((l,i)=>{
    if(!l||typeof l.id!=='string'||!l.id||ids.has(l.id))throw Error('分层清单中的图层名称为空或重复。');
    ids.add(l.id);
    const [lw,lh]=bboxSize(l.bbox,l.id),file=src.find(l.file,manifest);
    pixels+=lw*lh;
    if(pixels>65000000)throw Error('分层素材像素总量超出本地预览范围。');
    const side=l.id.match(/^iris_([LR])$/)?.[1],ap=side&&m.clips?.[side];
    const mask=ap?{file:src.find(ap.file,manifest),size:bboxSize(ap.bbox,'眼孔 '+side),x:ap.bbox[0]-l.bbox[0],y:ap.bbox[1]-l.bbox[1]}:null;
    return {l,i,lw,lh,file,mask};
  });
  try{
    // Preflight before decoding; one bad layer should not leave other bitmaps allocated.
    for(const {l,i,lw,lh,file,mask} of inputs){
      signal?.throwIfAborted();
      const raw=await imageFile(file);
      let im=raw;
      try{
        if(raw.width!==lw||raw.height!==lh)throw Error('图片与清单像素边界不符：'+l.id+'（需要 '+lw+' × '+lh+' px）。');
        if(mask){
          const image=await imageFile(mask.file);
          try{
            if(image.width!==mask.size[0]||image.height!==mask.size[1])throw Error('眼孔图片与像素边界不符：'+mask.file.name);
            const tmp=canvas(lw,lh),ctx=tmp.getContext('2d'),gate=canvas(lw,lh);
            gate.getContext('2d').drawImage(grayMask(image),mask.x,mask.y);
            ctx.drawImage(raw,0,0);ctx.globalCompositeOperation='destination-in';ctx.drawImage(gate,0,0);
            im=tmp;raw.close();
          }finally{image.close();}
        }
        layers.push({name:l.id,im,x:l.bbox[0],y:l.bbox[1],z:Number.isFinite(l.z)?l.z:i,visible:l.visible!==false,base:l.visible!==false});
      }catch(error){raw.close();throw error;}
    }
    signal?.throwIfAborted();
  }catch(error){
    layers.forEach(l=>l.im.close?.());throw error;
  }
  return {name:typeof m.character==='string'?m.character:manifest.name,w,h,layers:layers.sort((a,b)=>a.z-b.z),type:'注册图层',notes:'保留原始坐标和前后顺序。有眼孔遮罩的虹膜按原清单裁切。'};
}

export async function psdAsset(file,signal){
  if(file.size>220*1048576)throw Error('PSD 超出本地 220 MiB 限额。');
  const raw=await file.arrayBuffer(),v=new DataView(raw);
  if(v.byteLength<26||v.getUint32(0)!==0x38425053||v.getUint16(4)!==1)throw Error('无法识别 PSD 文件头。请导出标准 .psd，不要改后缀或使用 .psb。');
  probeSize(v.getUint32(18),v.getUint32(14));
  const {readPsd}=await import('ag-psd');
  signal?.throwIfAborted();
  let p;
  try{p=readPsd(raw,{skipThumbnail:true,skipCompositeImageData:false});}
  catch{throw Error('无法解码 PSD，请检查文件是否完整，或重存为 RGB／8 位 PSD。');}
  const layers=[];
  let unsupported=false;
  function walk(g,show=true){
    for(const l of g.children||[]){
      if(l.children)walk(l,show&&!l.hidden);
      else if(l.canvas){
        unsupported ||= !!(l.mask||l.effects||l.adjustment||l.clipping||(l.blendMode&&l.blendMode!=='normal'));
        layers.push({name:l.name||'未命名',im:l.canvas,x:l.left||0,y:l.top||0,z:layers.length,visible:show&&!l.hidden,base:show&&!l.hidden,opacity:l.opacity??1});
      }
    }
  }
  walk(p);
  if(!layers.length&&!p.canvas)throw Error('PSD 没有可解码的 RGBA 图层或内嵌合成。');
  return {name:file.name,w:p.width,h:p.height,layers,composite:p.canvas,type:'PSD',notes:unsupported?'使用 PSD 内嵌合成校色；浏览分层时，混合/蒙版等高级 Photoshop 效果未重建。':'优先采用 PSD 内嵌合成以保留原稿；可切换原生图层。'};
}

export class LayerView {
 constructor(stage,doc){this.stage=stage;this.doc=doc;this.source=canvas(doc.w,doc.h);this.source.className='artstage';stage.append(this.source);this.dx=0;this.dy=0;this.target=[0,0];this.depth=0;this.simTime=0;this.composite=!!doc.composite;this.move=e=>{let r=this.source.getBoundingClientRect();this.target=[(e.clientX-r.left)/r.width-.5,(e.clientY-r.top)/r.height-.5];};this.leave=()=>this.target=[0,0];this.source.addEventListener('pointermove',this.move);this.source.addEventListener('pointerleave',this.leave);this.draw();}
 draw(){let d=this.doc,c=this.source.getContext('2d');c.clearRect(0,0,d.w,d.h);if(this.composite&&d.composite){c.drawImage(d.composite,0,0);return;}for(let l of d.layers){if(!l.visible)continue;let z=d.type==='PSD'?0:l.z;c.globalAlpha=l.opacity??1;c.drawImage(l.im,l.x+this.dx*z*this.depth*100,l.y+this.dy*z*this.depth*100);}c.globalAlpha=1;}
 step(dt){if(!this.depth)return;this.simTime+=Math.min(dt,0.05);let moved=false;while(this.simTime>=1/120){this.simTime-=1/120;let k=1-Math.exp(-9/120);let x=this.dx,y=this.dy;this.dx+=(this.target[0]-x)*k;this.dy+=(this.target[1]-y)*k;moved=moved||Math.abs(x-this.dx)+Math.abs(y-this.dy)>.00003;}if(moved)this.draw();}
 dispose(){this.source.removeEventListener('pointermove',this.move);this.source.removeEventListener('pointerleave',this.leave);for(const l of this.doc.layers)l.im.close?.();this.source.remove();}
}
