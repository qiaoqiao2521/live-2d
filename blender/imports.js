import {filePath} from './files.js';

const probes=[
  ['model',/\.(glb|gltf)$/i],['layers',/^manifest\.json$/i],['psd',/\.psd$/i],
  ['video',/\.(mp4|webm|mov)$/i],['zip',/\.zip$/i],
];
export async function identifyEntry(assets){
  const files=assets.files;
  const entries=files.flatMap(file=>probes.filter(([,re])=>re.test(file.name)).map(([mode])=>({mode,file})));
  const layers=entries.find(e=>e.mode==='layers');
  if(layers&&entries.every(e=>e===layers||e.mode==='video')){
    const manifest=await readJson(layers.file,'分层清单');
    if(manifest.preview!==undefined){
      const spec=manifest.preview;
      if(!record(spec)||typeof spec.file!=='string'||!/\.(mp4|webm|mov)$/i.test(spec.file)||
        (spec.loop!==undefined&&typeof spec.loop!=='boolean'))throw Error('分层清单的 preview 需要本地 MP4／WebM 文件路径和可选的循环开关。');
      const file=assets.find(spec.file,layers.file);
      if(entries.some(e=>e!==layers&&e.file!==file))throw Error('分层包含有额外视频。请只放 preview 指定的原动画。');
      return {...layers,preview:{file,loop:spec.loop===true}};
    }
  }
  if(entries.length>1)throw Error('这批文件包含多个入口：'+entries.map(x=>filePath(x.file)).join('、')+'。每次只导入一个作品；GLB 可以同时选择它的清单和贴图。');
  if(!entries.length)throw Error('没有找到作品入口。请选择 GLB／glTF、含 manifest.json 的图层文件夹、PSD、ZIP 或 MP4／WebM。');
  if(entries[0].mode==='zip'&&files.length!==1)throw Error('ZIP 请单独选择；如果已经解压，请直接选作品入口和同批配套文件。');
  return entries[0];
}

const record=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
export async function readJson(file,label){
  try{
    const data=JSON.parse(await file.text());
    if(!record(data))throw Error();
    return data;
  }catch{throw Error(label+'不是有效的 JSON 对象，请重新导出或选择正确的文件：'+file.name);}
}
const validCamera=c=>record(c)&&['yfov','aspect','near','far','m8','m9'].every(k=>Number.isFinite(c[k]))&&c.yfov>0&&c.yfov<Math.PI&&c.aspect>0&&c.near>0&&c.far>c.near;
export function checkRuntime(meta,assets,file){
  if(meta.version!==1||!Number.isFinite(meta.fps)||meta.fps<=0||!record(meta.takes)||!Object.keys(meta.takes).length)
    throw Error('不支持此镜头清单：'+file.name+'。请使用导出器生成的 .runtime.json，或仅选择 GLB 查看内置动作。');
  for(const [name,take] of Object.entries(meta.takes)){
    if(!Array.isArray(take?.frames)||!take.frames.length||
      take.frames.some(f=>!record(f)||!validCamera(f.camera)||
        (f.visible!==undefined&&(!Array.isArray(f.visible)||!f.visible.every(id=>typeof id==='string')))||
        (f.gazePx!==undefined&&(!Array.isArray(f.gazePx)||f.gazePx.length!==2||!f.gazePx.every(Number.isFinite)))))
      throw Error('镜头清单「'+name+'」缺少有效的逐帧相机或图层数据，请重新导出。');
  }
  if(meta.registration&&!validCamera(meta.registration.camera))throw Error('镜头清单的原画注册相机数据无效。');
  if(meta.layers!==undefined&&(!record(meta.layers)||Object.values(meta.layers).some(l=>!record(l))))
    throw Error('镜头清单的图层索引无效。');
  if(meta.backdropImage)assets.find(meta.backdropImage,file);
  if(meta.iris!==undefined&&!record(meta.iris))throw Error('镜头清单的眼孔索引无效。');
  for(const [id,eye] of Object.entries(meta.iris||{})){
    if(!record(eye)||!Array.isArray(eye.bbox)||eye.bbox.length!==4||!eye.bbox.every(Number.isFinite)||
      eye.bbox[2]<=eye.bbox[0]||eye.bbox[3]<=eye.bbox[1])throw Error('眼孔 '+id+' 的边界数据无效。');
    assets.find(eye.apertureImage,file);
  }
  return meta;
}

export function loadVideo(video,src,signal,timeout=15000){
  return new Promise((resolve,reject)=>{
    const end=error=>{
      clearTimeout(timer);
      video.removeEventListener('loadeddata',loaded);
      video.removeEventListener('error',failed);
      signal?.removeEventListener('abort',cancel);
      error?reject(error):resolve(video);
    };
    const loaded=()=>Number.isFinite(video.duration)&&video.duration>0&&video.videoWidth>0?end():failed();
    const failed=()=>end(Error('无法读取视频。请确认文件完整，或转为 H.264／AAC 的 MP4 后重试。'));
    const cancel=()=>end(new DOMException('取消导入','AbortError'));
    const timer=setTimeout(()=>end(Error('视频读取超时。可重试，或换用 H.264 的 MP4。')),timeout);
    video.addEventListener('loadeddata',loaded,{once:true});
    video.addEventListener('error',failed,{once:true});
    signal?.addEventListener('abort',cancel,{once:true});
    if(signal?.aborted){cancel();return;}
    video.src=src;
  });
}
