// Browser File/Blob access only. Never read arbitrary URLs from a manifest.
export const filePath=f=>f.webkitRelativePath||f._relativePath||f.name;
const clean=s=>s.replaceAll('\\','/').replace(/^(?:\.\/)+/,'');
const rootSafe=s=>s&&!(/^(?:[A-Za-z][A-Za-z0-9+.-]*:|[/\\])/.test(s)||s.split(/[\/\\]/).includes('..')||/[\u0000-\u001F]/.test(s));
export class LocalAssets {
  constructor(files){
    this.files=Array.from(files);
    this.paths=new Map();
    this.urls=new Map();
    for(const file of this.files){
      const name=clean(filePath(file));
      if(!rootSafe(name))throw Error('不安全的本机路径：'+name);
      if(this.paths.has(name))throw Error('同批存在重名文件：'+name+'。请只选择一套作品。');
      this.paths.set(name,file);
    }
  }
  find(uri,near){
    if(typeof uri!=='string')throw Error('素材清单中缺少文件路径。');
    let name;
    try{name=clean(decodeURIComponent(uri));}catch{throw Error('素材清单中的路径编码无效：'+uri);}
    if(!rootSafe(name))throw Error('不读取外部或上级目录资源：'+name);
    if(near){
      const from=clean(filePath(near)),slash=from.lastIndexOf('/');
      if(slash>=0&&this.paths.has(from.slice(0,slash+1)+name))return this.paths.get(from.slice(0,slash+1)+name);
    }
    if(this.paths.has(name))return this.paths.get(name);
    let matches=[...this.paths].filter(([k])=>k.endsWith('/'+name));
    if(!matches.length){
      const base=name.split('/').pop();
      matches=[...this.paths].filter(([k])=>k.split('/').pop()===base);
    }
    if(matches.length===1)return matches[0][1];
    if(matches.length)throw Error('配套文件路径有歧义：'+name+'。请选择完整文件夹或成套 ZIP。');
    throw Error('缺少配套文件：'+name+'。请随主文件一并选择，或重新拖入完整 ZIP。');
  }
  url(file){
    if(!this.urls.has(file))this.urls.set(file,URL.createObjectURL(file));
    return this.urls.get(file);
  }
  dispose(){for(const url of this.urls.values())URL.revokeObjectURL(url);this.urls.clear();}
}

const mime={png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp',wav:'audio/wav',mp4:'video/mp4',webm:'video/webm',mov:'video/quicktime'};
export async function fromZip(file){
  let size=0,count=0,files;const names=new Set();
  if(file.size>220*1048576)throw Error('ZIP 超过本地 220 MiB 限额。');
  const {unzipSync}=await import('fflate');
  try{
    files=unzipSync(new Uint8Array(await file.arrayBuffer()),{filter:entry=>{
      if(!/\.(json|png|jpe?g|webp|wav|glb|gltf|bin|psd|mp4|webm|mov)$/i.test(entry.name))return false;
      const name=clean(entry.name);
      if(!rootSafe(name))throw Error('ZIP 内有不安全的资源路径。');
      if(names.has(name))throw Error('ZIP 内有重名文件：'+name);
      names.add(name);
      size+=entry.originalSize;
      if(size>550*1048576||++count>600)throw Error('ZIP 解压预算超限。请拆掉不必要的文件后重新打包。');
      return true;
    }});
  }catch(error){
    if(error.code!==undefined)throw Error('ZIP 无法解压，请确认文件完整并重新打包。');
    throw error;
  }
  return new LocalAssets(Object.entries(files).map(([p,bytes])=>{
    const f=new File([bytes],p.split('/').pop(),{type:mime[p.split('.').pop().toLowerCase()]||''});
    f._relativePath=p;
    return f;
  }));
}
export function probeSize(w,h){
  if(!(Number.isInteger(w)&&Number.isInteger(h)&&w>0&&h>0&&w<=16384&&h<=16384&&w*h<=45000000))throw Error('画布尺寸无效或超出本地预览范围。');
}
export async function imageFile(file){
  try{return await createImageBitmap(file,{premultiplyAlpha:'default',colorSpaceConversion:'default'});}
  catch{throw Error('无法解码配套图片：'+file.name+'。请重新导出为 PNG 或 JPEG。');}
}
export function canvas(w,h){probeSize(w,h);const c=document.createElement('canvas');c.width=w;c.height=h;return c;}
export function requireGltfSafe(json,assets,near){
  for(const obj of [...json.buffers||[],...json.images||[]]){
    if(!obj.uri)continue;
    if(/^data:(?:image\/(?:png|jpeg|webp|avif)|application\/(?:octet-stream|gltf-buffer));base64,/i.test(obj.uri))continue;
    assets.find(obj.uri,near);
  }
}
