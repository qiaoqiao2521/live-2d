import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {requireGltfSafe} from './files.js';
function jsonFrom(bytes){
 try{
  const d=new DataView(bytes);
  let text;
  if(d.byteLength>=4&&d.getUint32(0,true)===0x46546c67){
   if(d.byteLength<20||d.getUint32(4,true)!==2||d.getUint32(8,true)!==d.byteLength||d.getUint32(16,true)!==0x4e4f534a)throw Error();
   text=new TextDecoder().decode(new Uint8Array(bytes,20,d.getUint32(12,true)));
  }else text=new TextDecoder().decode(bytes);
  const json=JSON.parse(text);
  if(json?.asset?.version!=='2.0')throw Error();
  return json;
 }catch{throw Error('无法识别模型。请选择完整的 glTF 2.0／GLB 文件，不要只改文件扩展名。');}
}
export class ModelView {
 static async create(stage,assets,file,sidecar,sidecarFile){let buf=await file.arrayBuffer(),json=jsonFrom(buf);requireGltfSafe(json,assets,file);
  let m=new T.LoadingManager();m.setURLModifier(url=>{if(/^(?:data:|blob:)/.test(url))return url;return assets.url(assets.find(url,file));});
  let gltf;
  try{gltf=await new GLTFLoader(m).parseAsync(buf,'');}
  catch(error){throw Error('模型无法解码：'+(error.message||String(error))+'。如使用压缩网格／贴图，可从 Blender 另导未压缩版本。');}
  if(!gltf.scene)throw Error('此 GLB 没有可显示的场景。');
  let model;
  try{model=new ModelView(stage,assets,gltf,sidecar,file);}
  catch(error){gltf.scene.traverse(o=>{o.geometry?.dispose();for(const mat of [o.material].flat())if(mat){Object.values(mat).filter(x=>x?.isTexture).forEach(x=>x.dispose());mat.dispose();}});throw Error('无法开启 WebGL 预览，请检查浏览器硬件加速。注册图层和视频不需要 WebGL。');}
  model.sidecarFile=sidecarFile;
  try{await model.sidecarSetup();model.resize();model.pose(0);return model;}catch(e){model.dispose();throw e;}}
 constructor(stage,assets,gltf,sidecar,file){this.stage=stage;this.assets=assets;this.src=gltf;this.meta=sidecar||{};this.extraTextures=[];this.label=file.name;this.scene=new T.Scene();this.scene.add(gltf.scene);this.r=new T.WebGLRenderer({antialias:true,alpha:true,preserveDrawingBuffer:true,powerPreference:'low-power'});this.r.outputColorSpace=T.SRGBColorSpace;this.r.toneMapping=T.NoToneMapping;this.r.setPixelRatio(Math.min(devicePixelRatio,2));this.r.domElement.className='glview';stage.append(this.r.domElement);this.scene.add(new T.HemisphereLight(0xfff5e9,0x626878,2),new T.AmbientLight(0xffffff,.55));this.r.setClearColor(0x000000,0);
  this.camList=[];this.meshes=[];this.morphs=[];this.irisUniforms=[];this.byLayer=new Map();this.manual=new Map();
  gltf.scene.traverse(o=>{if(o.isCamera)this.camList.push(o);if(!o.isMesh)return;this.meshes.push(o);
   // GLTFLoader normalizes the first four weights. Restore their share and include JOINTS_1 for authored eight-weight unlit skinning.
   if(o.isSkinnedMesh&&o.geometry.attributes.joints_1&&o.geometry.attributes.weights_1&&!Array.isArray(o.material)&&o.material.isMeshBasicMaterial){
    o.material=o.material.clone();const material=o.material;const adds=['x','y','z','w'].map(k=>'skinned += getBoneMatrix(joints_1.'+k+') * skinVertex * weights_1.'+k+';').join('\n');
    material.onBeforeCompile=sh=>{sh.vertexShader='attribute vec4 joints_1; attribute vec4 weights_1;\n'+sh.vertexShader.replace('#include <skinning_vertex>',T.ShaderChunk.skinning_vertex.replace('transformed = ( bindMatrixInverse * skinned ).xyz;','skinned *= max(0.0,1.0-dot(weights_1,vec4(1.0)));\n'+adds+'\ntransformed = ( bindMatrixInverse * skinned ).xyz;'));};material.customProgramCacheKey=()=>'bridge-unlit-skin8-v1';}

   const name=o.userData.source_layer||o.userData.source_layer_id||o.name;
   this.byLayer.set(name,o);for(const [s,idx] of Object.entries(o.morphTargetDictionary||{}))this.morphs.push({o,name:s,index:idx});});
  let b=new T.Box3().setFromObject(gltf.scene),s=b.getSize(new T.Vector3()),c=b.getCenter(new T.Vector3());if(b.isEmpty()){s.setScalar(1);c.setScalar(0);}
  const radius=Math.max(s.length()/2,.01);this.free=new T.PerspectiveCamera(32,1,radius/1000,radius*100);this.free.position.copy(c).add(new T.Vector3(0,0,radius*4.1));this.free.lookAt(c);this.nav=new OrbitControls(this.free,this.r.domElement);this.nav.target.copy(c);this.nav.update();this.camera=this.camList[0]||this.free;this.nav.enabled=this.camera===this.free;
  this.actions=new T.AnimationMixer(gltf.scene);this.clips=gltf.animations;this.isPlaying=false;this.t=0;this.boundResize=()=>this.resize();this.resizeObserver=new ResizeObserver(this.boundResize);this.resizeObserver.observe(stage);this.chooseClip(0);}
 chooseClip(i){this.actions.stopAllAction();this.clip=this.clips?.[i];this.take=this.meta.takes?.[this.clip?.name]||null;this.duration=this.take?.frames?.length?this.take.frames.length/(this.meta.fps||30):this.clip?.duration||0;this.act=this.clip?this.actions.clipAction(this.clip):null;if(this.act){this.act.setLoop(T.LoopOnce,1);this.act.clampWhenFinished=true;this.act.play();}this.pose(0);}
 pose(t){this.t=Math.max(0,Math.min(t,this.duration||0));if(this.act){this.act.paused=false;this.act.enabled=true;this.actions.setTime(Math.min(this.t,this.clip.duration));}
  let frames=this.take?.frames;const frame=frames?.[Math.min(frames.length-1,Math.round(this.t*(this.meta.fps||30)))];if(frame){if(frame.visible){let vis=new Set(frame.visible);for(const [id,l] of Object.entries(this.meta.layers||{})){let o=this.lookup(id,l.node);if(o)o.visible=vis.has(id);}}
   const c=this.camera;const n=this.src.parser.json.nodes?.[this.src.parser.associations.get(c)?.nodes]?.name||c.userData.name||c.name;
   const p=n===this.meta.registration?.cameraNode?this.meta.registration.camera:frame.camera;if(p&&c!==this.free&&c.isPerspectiveCamera){if(p.yfov)c.fov=T.MathUtils.radToDeg(p.yfov);if(p.aspect)c.aspect=p.aspect;if(p.near)c.near=p.near;if(p.far)c.far=p.far;c.updateProjectionMatrix();if(p.m8!=null)c.projectionMatrix.elements[8]=p.m8;if(p.m9!=null)c.projectionMatrix.elements[9]=p.m9;c.projectionMatrixInverse.copy(c.projectionMatrix).invert();}
   for(const h of this.irisUniforms)h.u.gaze.value.set(...(frame.gazePx||[0,0]));}
  for(const [m,v] of this.manual){let id=m.o.userData.source_layer;if(this.meta.layers&&id?.startsWith('mouth_')){for(const [layer,l] of Object.entries(this.meta.layers))if(layer.startsWith('mouth_')){let o=this.lookup(layer,l.node);if(o){o.visible=layer===id;let gate=o.morphTargetDictionary?.__bridge_hidden__;if(gate!=null)o.morphTargetInfluences[gate]=layer===id?0:1;}}}m.o.morphTargetInfluences[m.index]=v;}}
 lookup(id,n){return this.byLayer.get(id)||this.src.scene.getObjectByName(n||id)||this.meshes.find(o=>o.name===id||o.name===n);}
 async sidecarSetup(){if(!Object.keys(this.meta).length)return;
  if(!this.clips.some(clip=>this.meta.takes[clip.name]))throw Error('镜头清单与所选 GLB 的动作名称不匹配。请选同一版配套文件。');
  for(let [id,l] of Object.entries(this.meta.layers||{})){let o=this.lookup(id,l.node);if(o){this.byLayer.set(id,o);if(Number.isFinite(l.z))o.renderOrder=Math.round((l.z+1)*1e6);}}
  if(this.meta.backdropImage){const f=this.assets.find(this.meta.backdropImage,this.sidecarFile),tex=await new T.TextureLoader().loadAsync(this.assets.url(f));tex.colorSpace=T.SRGBColorSpace;this.extraTextures.push(tex);this.backdrop=tex;this.scene.background=tex;for(let o of this.meshes)if(/backdrop/i.test(o.name)||o.userData.role==='backdrop')o.visible=false;}
  for(const [id,ci] of Object.entries(this.meta.iris||{})){let mesh=this.lookup(id,this.meta.layers?.[id]?.node);if(!mesh)throw Error('镜头清单与模型不匹配：找不到眼孔网格 '+id+'。');if(Array.isArray(mesh.material)||!mesh.material.map||!mesh.geometry.attributes.uv1)throw Error(id+' 缺少 iris 纹理或固定遮罩 UV1');
   let mask=await new T.TextureLoader().loadAsync(this.assets.url(this.assets.find(ci.apertureImage,this.sidecarFile)));mask.flipY=false;mask.colorSpace=T.NoColorSpace;this.extraTextures.push(mask);
   const sz=[ci.bbox[2]-ci.bbox[0],ci.bbox[3]-ci.bbox[1]];const u={im:{value:mesh.material.map},mask:{value:mask},gaze:{value:new T.Vector2()},sz:{value:new T.Vector2(...sz)}};const mat=mesh.material;
   // Inject into built-in glTF material so the original bone skinning path remains intact.
   mat.onBeforeCompile=s=>{Object.assign(s.uniforms,u);s.vertexShader='varying vec2 vRegisteredMask;\n'+s.vertexShader.replace('#include <uv_vertex>','#include <uv_vertex>\nvRegisteredMask=uv1;');s.fragmentShader='uniform sampler2D mask;uniform vec2 gaze;uniform vec2 sz;varying vec2 vRegisteredMask;\n'+s.fragmentShader.replace('#include <map_fragment>',`vec2 ruv=vMapUv-gaze/sz;
     vec4 col=texture2D(map,clamp(ruv,0.,1.));float valid=step(0.,ruv.x)*step(ruv.x,1.)*step(0.,ruv.y)*step(ruv.y,1.);
     vec2 au=vRegisteredMask;float inside=step(0.,au.x)*step(au.x,1.)*step(0.,au.y)*step(au.y,1.);
     diffuseColor*=vec4(col.rgb,col.a*valid*inside*texture2D(mask,clamp(au,0.,1.)).r);`);};mat.defines={...(mat.defines||{}),USE_UV1:''};mat.needsUpdate=true;this.irisUniforms.push({u});}
 }
 chooseCamera(i){this.camera=(i==='free'?this.free:this.camList[Number(i)])||this.free;this.nav.enabled=this.camera===this.free;this.resize();this.pose(this.t);}
 resize(){let w=this.stage.clientWidth,h=this.stage.clientHeight;if(!w||!h)return;let c=this.camera;if(!c)return;let ratio;if(c===this.free){c.aspect=w/h;c.updateProjectionMatrix();ratio=c.aspect;}else{let n=this.src.parser.json.nodes?.[this.src.parser.associations.get(c)?.nodes]?.name||c.userData.name||c.name;ratio=(n===this.meta.registration?.cameraNode?this.meta.registration.camera.aspect:this.take?.frames?.[0]?.camera?.aspect)||(c.isPerspectiveCamera?c.aspect:(c.right-c.left)/(c.top-c.bottom))||w/h;}
  const rw=Math.max(1,Math.min(w,h*ratio)),rh=Math.max(1,rw/ratio);this.r.setSize(Math.round(rw),Math.round(rh));}
 render(dt){if(this.isPlaying&&this.duration){this.pose((this.t+dt*this.speed)%this.duration);}if(this.nav.enabled)this.nav.update();this.r.render(this.scene,this.camera);}
 get speed(){return this._speed||1;}set speed(v){this._speed=v;}
 dispose(){this.resizeObserver?.disconnect();this.nav?.dispose();this.actions.stopAllAction();let g=new Set(),ms=new Set(),tx=new Set(this.extraTextures);for(const o of this.meshes){g.add(o.geometry);for(let m of [o.material].flat())if(m)ms.add(m);}for(let m of ms){for(let v of Object.values(m))if(v?.isTexture)tx.add(v);m.dispose();}g.forEach(x=>x.dispose());tx.forEach(x=>x.dispose());this.r.dispose();this.r.forceContextLoss();this.r.domElement.remove();}
}
