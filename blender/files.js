// Pure browser I/O. No endpoint or upload API.
import {unzipSync} from "fflate";
export const filePath=f=>f.webkitRelativePath||f._relativePath||f.name;
const clean=s=>s.replaceAll('\\','/').replace(/^\.\//,'');
const rootSafe=s=>!(/^(?:[A-Za-z]+:|[/\\])/.test(s)||s.split(/[\/\\]/).includes('..'));
export class LocalAssets {
 constructor(files){this.files=Array.from(files);this.map=new Map();for(let f of this.files){let k=clean(filePath(f));if(!rootSafe(k))throw Error("不安全的文件路径");if(this.map.has(k))throw Error("重名文件："+k);this.map.set(k,f);}this.urls=[];}
 find(p){p=clean(decodeURIComponent(p));if(!rootSafe(p))throw Error("拒绝外部资源路径："+p); if(this.map.has(p))return this.map.get(p);
  let matches=[...this.map].filter(([k])=>k.endsWith('/'+p));if(matches.length===1)return matches[0][1];
  if(!matches.length){let base=p.split('/').pop();matches=[...this.map].filter(([k])=>k.split('/').pop()===base);if(matches.length===1)return matches[0][1];}throw Error((matches.length?'路径有歧义：':'缺少同批文件：')+p);}
 url(f){const u=URL.createObjectURL(f);this.urls.push(u);return u;}
 dispose(){this.urls.forEach(u=>URL.revokeObjectURL(u));this.urls=[];}
}
export async function fromZip(file){let size=0,ct=0;if(file.size>220*1048576)throw Error('ZIP 超过本地 220 MiB 限额');const files=unzipSync(new Uint8Array(await file.arrayBuffer()),{filter:entry=>{if(!/\.(json|png|jpe?g|webp|wav|glb|gltf|bin)$/i.test(entry.name))return false;if(!rootSafe(entry.name))throw Error('ZIP 路径无效');size+=entry.originalSize;ct++;if(size>550*1048576||ct>600)throw Error('ZIP 解压预算超限');return true;}});
 return new LocalAssets(Object.entries(files).map(([p,b])=>{let t=/\.png$/i.test(p)?'image/png':/\.jpe?g$/i.test(p)?'image/jpeg':/\.wav$/i.test(p)?'audio/wav':'';let f=new File([b],p.split('/').pop(),{type:t});f._relativePath=p;return f;}));}
export function probeSize(w,h){if(!(w>0&&h>0&&Number.isInteger(w)&&Number.isInteger(h)&&w<=16384&&h<=16384&&w*h<=45000000))throw Error('画布尺寸超出安全范围');}
export async function imageFile(file){return createImageBitmap(file,{premultiplyAlpha:'default',colorSpaceConversion:'default'});}
export function canvas(w,h){probeSize(w,h);let c=document.createElement('canvas');c.width=w;c.height=h;return c;}
export function requireGltfSafe(json, assets){for(let obj of [...json.buffers||[],...json.images||[]]){if(!obj.uri)continue;if(/^data:(?:image\/(?:png|jpeg|webp|avif)|application\/(?:octet-stream|gltf-buffer));base64,/i.test(obj.uri))continue;assets.find(obj.uri);}}
