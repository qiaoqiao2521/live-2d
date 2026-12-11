import {LocalAssets,fromZip} from './files.js';
import {identifyEntry,readJson,checkRuntime,loadVideo} from './imports.js';
const $=q=>document.getElementById(q),stage=$('stage'),panel=$('panel');let active,current,pending,media,localAudio,lastT=performance.now();
const el=(tag,text,attrs={})=>{let a=document.createElement(tag);if(text!=null)a.textContent=text;Object.assign(a,attrs);return a;};
function status(s,err=false){$('status').textContent=s;$('status').classList.toggle('error',err);}
function info(s){const d=el('div',s,{className:'meta'});panel.append(d);}
function section(s){panel.append(el('h3',s));}
function choice(label,pairs,on){let line=el('label',null,{className:'line'});line.append(el('span',label));let sel=el('select');for(let [v,t] of pairs){sel.append(el('option',t,{value:v}));}sel.addEventListener('change',()=>on(sel.value));line.append(sel);panel.append(line);return sel;}
function setTimeline(t){$('time').value=t;$('clock').textContent=format(t);$('time').setAttribute('aria-valuetext',format(t));}
function controlDuration(d){$('time').max=String(d||1);setTimeline(0);$('speed').disabled=!d;$('time').disabled=!d;$('play').disabled=!d;$('play').textContent='播放';$('speed').value='1';}
function format(v){return String(Math.floor(v/60)).padStart(2,'0')+':'+(v%60).toFixed(2).padStart(5,'0');}
function bgControl(){choice('透明底检查',[['grid','棋盘'],['light','浅灰'],['black','纯黑']],v=>stage.dataset.bg=v);}
function volume(){if(!localAudio)return;choice('音轨',[['on','对话原声'],['off','静音']],v=>{localAudio.muted=v==='off';});}
const sourceName=(m,o)=>{const n=m.src.parser.associations.get(o)?.nodes;return m.src.parser.json.nodes?.[n]?.name||o.userData.name||o.name||'相机';};
function setCameraForClip(m,sel){let name=m.take?.cameraNode;let i=m.camList.findIndex(c=>sourceName(m,c)===name);if(i>=0){sel.value=String(i);m.chooseCamera(i);}}
function modelPanel(m){section('场景');info('读取可互动网格和内置动画。不是 Blender 工程编辑器。');const cam=choice('摄影机',[...m.camList.map((c,i)=>[String(i),sourceName(m,c)]),['free','自由观察']],v=>m.chooseCamera(v));if(!m.camList.length)cam.value='free';
 if(m.clips.length){choice('动作片段',m.clips.map((c,i)=>[String(i),c.name||'片段 '+(i+1)]),v=>{m.isPlaying=false;m.speed=1;localAudio?.pause();m.chooseClip(+v);setCameraForClip(m,cam);controlDuration(m.duration);});setCameraForClip(m,cam);}
 bgControl();volume();let skins=m.meshes.filter(o=>o.isSkinnedMesh).length,bones=0;m.src.scene.traverse(o=>{if(o.isBone)bones++;});info(m.meshes.length+' 个网格 · '+bones+' 个骨骼节点 · '+m.morphs.length+' 个形态通道'+(m.take?' · 已关联逐帧镜头/可见性':' · 仅 GLB 自带信息'));if(!m.take)info('独立 GLB 不携带 Blender 驱动器；需要原项目镜头包时请一起选择 .runtime.json 和同目录图片。');
 let artistic=m.morphs.filter(f=>!f.name.startsWith('__bridge_')); if(artistic.length){section('可调表情 · '+artistic.length+' 项');let reset=el('button','还原动画权重');let group=el('div',null,{className:'fields'});panel.append(reset,group);let update=[];for(let f of artistic){let line=el('label'),txt=el('span',f.o.userData.source_layer?.startsWith('mouth_')?'口型 '+f.o.userData.source_layer.slice(6).toUpperCase()+' · 压缩':f.name,{className:'name',title:f.o.name+' · '+f.name}),range=el('input',null,{type:'range',min:'0',max:'1',step:'.01',value:f.o.morphTargetInfluences[f.index]||0}),out=el('small',range.value);range.oninput=()=>{if(f.o.userData.source_layer?.startsWith('mouth_'))m.manual.clear();m.manual.set(f,+range.value);m.pose(m.t);out.textContent=Number(range.value).toFixed(2);};line.append(txt,range,out);group.append(line);update.push(()=>{if(document.activeElement!==range){range.value=f.o.morphTargetInfluences[f.index]||0;out.textContent=Number(range.value).toFixed(2);}});}reset.onclick=()=>{m.manual.clear();m.pose(m.t);update.forEach(f=>f());};m.refreshWeights=()=>update.forEach(f=>f());}}
function layerPanel(v){section('图层');let d=v.doc;info(d.w+' × '+d.h+' px · '+d.layers.length+' 层');info(d.notes);info('可检查原画图层与位置，此模式没有骨骼、口型或演出时间轴。');bgControl();let composite=d.composite?choice('合成方式',[['flat','PSD 内嵌合成'],['layers','独立图层']],x=>{v.composite=x==='flat';v.draw();}):null;
 if(d.type!=='PSD')choice('指针视差',[['0','关闭 · 保持原始注册'],['.45','轻微 · 120 Hz 回正']],x=>{v.depth=+x;if(!v.depth)v.dx=v.dy=0;v.draw();});
 let fields=el('div',null,{className:'fields'});let checks=[];d.layers.forEach(l=>{let line=el('label'),ch=el('input',null,{type:'checkbox',checked:l.visible});line.append(ch,el('span',l.name));fields.append(line);checks.push([ch,l]);ch.onchange=()=>{if(composite){composite.value='layers';v.composite=false;}l.visible=ch.checked;v.draw();};});
 let reset=el('button','还原原始图层状态');reset.onclick=()=>{for(let [ch,l] of checks)ch.checked=l.visible=l.base;if(composite){composite.value='flat';v.composite=true;}v.draw();};
 panel.append(reset,fields);}
function disposeVideo(v){
 if(!v)return;
 v.onplay=v.onpause=null;v.pause();v.removeAttribute('src');v.load();v.remove();
}
function disposeCandidate(next){
 if(!next)return;
 next.layerJob?.abort();disposeVideo(next.video);next.view?.dispose();next.frameView?.dispose();next.assets?.dispose();next.root?.remove();
}
async function load(files){
 if(!files.length)return;
 pending?.abort();
 const job=new AbortController();pending=job;
 const next={root:el('div',null,{className:'view-host'})};
 const hadCurrent=!!current;
 stage.setAttribute('aria-busy','true');$('cancelLoad').hidden=false;
 status(hadCurrent?'正在读取新素材，目前的预览会保留。':'正在本机读取和校验素材…');
 try{
   next.assets=new LocalAssets(files);
   let entry=await identifyEntry(next.assets);
   job.signal.throwIfAborted();
   if(entry.mode==='zip'){
     next.assets=await fromZip(entry.file);job.signal.throwIfAborted();
     entry=await identifyEntry(next.assets);
     job.signal.throwIfAborted();
   }
   const {file,mode}=entry;
   if(entry.preview){
     const docTitle=(await readJson(file,'分层清单')).character;
     next.title=typeof docTitle==='string'?docTitle:file.name;
     next.mode='原动画回放';next.layerManifest=file;
     await prepareVideo(next,entry.preview.file,job.signal,entry.preview.loop);
   }else if(mode==='model'){
     const runtimes=next.assets.files.filter(f=>/\.runtime\.json$/i.test(f.name));
     if(runtimes.length>1)throw Error('同批包含多个镜头清单。请仅保留此模型对应的 .runtime.json。');
     const sidecar=runtimes[0];
     const meta=sidecar?checkRuntime(await readJson(sidecar,'镜头清单'),next.assets,sidecar):null;
     const {ModelView}=await import('./model.js');
     job.signal.throwIfAborted();
     next.view=await ModelView.create(next.root,next.assets,file,meta,sidecar);
     next.model=true;next.title=file.name;next.mode='互动三维';
     const audio=next.assets.files.find(f=>/^reference_audio\.wav$/i.test(f.name));
     if(audio)next.audioUrl=next.assets.url(audio);
   }else if(mode==='layers'||mode==='psd'){
     const {registered,psdAsset,LayerView}=await import('./layers.js');
     job.signal.throwIfAborted();
     const doc=mode==='layers'?await registered(next.assets,file,job.signal):await psdAsset(file,job.signal);
     next.view=new LayerView(next.root,doc);next.title=doc.name;next.mode=doc.type;next.layers=true;
   }else{
     next.mode='成片回放';next.title=file.name;
     await prepareVideo(next,file,job.signal);
   }
   job.signal.throwIfAborted();

   // Commit only once the candidate has decoded. The previous view stays visible if a replacement fails.
   commit(next);
   status('已就绪');
   window.dispatchEvent(new Event('bridge-ready'));
 }catch(e){
   disposeCandidate(next);
   if(pending!==job)return;
   if(e.name==='AbortError')status(current?'已取消导入，当前预览未变。':'已取消导入。');
   else status('导入失败：'+(e.message||String(e))+(current?' 当前预览未变。':''),true);
 }finally{
   if(pending===job){pending=null;stage.setAttribute('aria-busy','false');$('cancelLoad').hidden=true;}
 }
}

async function prepareVideo(next,file,signal,loop=false){
 const v=document.createElement('video');
 v.preload='auto';v.playsInline=true;v.loop=loop;v.setAttribute('aria-label','成片画面');
 next.root.append(v);next.video=v;
 await loadVideo(v,next.assets.url(file),signal);
}
function showVideo(next,resume=false){
 if(next.frameView)next.frameView.source.hidden=true;
 active=null;media=next.video;media.hidden=false;
 $('mode').textContent=next.mode;
 panel.replaceChildren();
 const v=media;
 controlDuration(v.duration);setTimeline(v.currentTime);$('speed').value=String(v.playbackRate);
 v.onplay=()=>{$('play').textContent='暂停';};
 v.onpause=()=>{$('play').textContent='播放';};
 v.onseeked=v.onended=()=>{if(media===v)setTimeline(v.currentTime);};
 v.onerror=()=>status('视频无法继续解码。可以重新选择本机文件。',true);
 info(v.videoWidth+' × '+v.videoHeight+' px · '+v.duration.toFixed(3)+' 秒'+(v.loop?' · 循环':''));
 info('按播放观看原渲染视频；这不是可编辑骨骼、口型或摄影机的模型。');
 if(next.layerManifest){
   const enter=el('button','拆层查看（首帧）');
   enter.onclick=()=>inspectFirstFrame(next,enter);panel.append(enter);
 }
 choice('声音',[['on','保留源音轨'],['off','静音']],x=>v.muted=x==='off').value=v.muted?'off':'on';
 if(resume)v.play().catch(()=>status('已回到原动画，点击播放继续。'));
}

async function inspectFirstFrame(next,enter){
 if(current!==next||next.layerJob)return;
 const job=new AbortController();next.layerJob=job;
 enter.disabled=true;status('正在读取首帧分层，原动画仍可播放。');
 try{
   if(!next.frameView){
     const {registered,LayerView}=await import('./layers.js');
     job.signal.throwIfAborted();
     const doc=await registered(next.assets,next.layerManifest,job.signal);
     if(job.signal.aborted){doc.layers.forEach(l=>l.im.close?.());return;}
     next.frameView=new LayerView(next.root,doc);
   }
   if(current!==next)return;
   next.resumeVideo=!next.video.paused;
   next.video.pause();next.video.hidden=true;
   media=null;active=next.frameView;active.source.hidden=false;
   $('mode').textContent='分层检查 · 首帧';
   panel.replaceChildren();controlDuration(0);
   const back=el('button','回到原动画');
   back.onclick=()=>{showVideo(next,next.resumeVideo);status('已就绪');panel.querySelector('button')?.focus();};
   panel.append(back);layerPanel(active);back.focus();
   status('正在查看首帧图层。切回原动画会恢复播放位置。');
 }catch(e){
   if(current===next&&!job.signal.aborted)status('首帧分层读取失败：'+e.message+' 原动画仍可播放。',true);
 }finally{
   next.layerJob=null;enter.disabled=false;
 }
}

function commit(next){
 if(localAudio){localAudio.pause();localAudio.removeAttribute('src');localAudio.load();localAudio=null;}
 disposeCandidate(current);
 current=next;
 active=next.view;
 media=next.video;
 panel.replaceChildren();
 stage.dataset.bg='';
 stage.append(next.root);
 $('empty').hidden=true;
 $('title').textContent=next.title;
 $('mode').textContent=next.mode;
 if(next.model){
   if(next.audioUrl){localAudio=new Audio(next.audioUrl);localAudio.preload='auto';}
   modelPanel(active);active.resize();controlDuration(active.duration);
 }else if(next.layers){
   controlDuration(0);layerPanel(active);
 }else{
   showVideo(next);
 }
}

$('cancelLoad').onclick=()=>{
 if(!pending)return;
 pending.abort();pending=null;
 stage.setAttribute('aria-busy','false');$('cancelLoad').hidden=true;
 status(current?'已取消导入，当前预览未变。':'已取消导入。');
 $('browse').focus();
};
$('files').onchange=e=>{load([...e.target.files]);e.target.value='';};
$('folder').onchange=e=>{load([...e.target.files]);e.target.value='';};
$('browse').onclick=$('pick').onclick=()=>$('files').click();
$('browseDir').onclick=()=>$('folder').click();
for(const event of ['dragover','dragleave','drop'])stage.addEventListener(event,e=>{
 if(!e.dataTransfer?.types.includes('Files'))return;
 e.preventDefault();stage.classList.toggle('over',event==='dragover');
 if(event==='drop')load([...e.dataTransfer.files]);
});

function syncAudio(){if(!localAudio||!(current?.model))return;if(active.clip?.name!=='DIALOGUE'){localAudio.pause();return;}if(Math.abs(localAudio.currentTime-active.t)>.10)localAudio.currentTime=active.t;localAudio.playbackRate=active.speed;if(active.isPlaying&&localAudio.paused)localAudio.play().catch(()=>{});if(!active.isPlaying)localAudio.pause();}
$('play').onclick=()=>{if(media){if(media.paused)media.play().catch(e=>status(e.message,true));else media.pause();return;}
 if(current?.model){active.isPlaying=!active.isPlaying;$('play').textContent=active.isPlaying?'暂停':'播放';syncAudio();}};
$('time').oninput=e=>{let t=+e.target.value;if(media)media.currentTime=t;else if(current?.model){active.pose(t);syncAudio();} setTimeline(t);};
$('speed').onchange=e=>{if(media)media.playbackRate=+e.target.value;else if(current?.model){active.speed=+e.target.value;syncAudio();}};
let tick=0;function frame(now){let dt=Math.max(0,(now-lastT)/1000);lastT=now;if(current?.model){active.render(dt);if(active.isPlaying){setTimeline(active.t);syncAudio();}if(!(tick++%8))active.refreshWeights?.();}else active?.step?.(dt);if(media&&!media.paused){setTimeline(media.currentTime);}requestAnimationFrame(frame);}requestAnimationFrame(frame);
export {load};
