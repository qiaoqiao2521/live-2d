import {strict as assert} from 'node:assert';
import {pathToFileURL} from 'node:url';
import {mkdir,readFile} from 'node:fs/promises';
import {fixtureFile,jsonFile,manifest,sampleGlb,sampleZip,quickWebm} from './blender-fixtures.js';

const entry=process.env.PLAYWRIGHT_CORE;
const {chromium}=await import(entry?pathToFileURL(entry).href:'playwright');
const args=['--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader'];
if(process.env.CHROME_NO_SANDBOX==='1')args.push('--no-sandbox');
const browser=await chromium.launch({executablePath:process.env.CHROME_BIN,headless:true,args});
const base=process.env.BLENDER_TEST_URL||'http://127.0.0.1:4173/';
const screenshots=process.env.BLENDER_TEST_SCREENSHOTS;
if(screenshots)await mkdir(screenshots,{recursive:true});
const offline=process.env.BLENDER_TEST_OFFLINE;
const route=offline?pathToFileURL(offline).href:new URL('blender/',base).href;
const page=await browser.newPage({viewport:{width:1270,height:850}}),requests=[],errors=[],passed=[],outbound=[];
page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
page.on('pageerror',e=>errors.push(String(e)));
page.on('request',r=>{requests.push(r.url());if(/^https?:/.test(r.url())&&(offline||new URL(r.url()).origin!==new URL(base).origin))outbound.push(r.url());});
const check=async(label,run)=>{await run();passed.push(label);console.log('PASS',label);};
const text=sel=>page.locator(sel).innerText();
const settle=async()=>{await page.waitForFunction(()=>document.querySelector('#stage').getAttribute('aria-busy')==='false');return text('#status');};
const select=async(files)=>{await page.locator('#files').setInputFiles(files);return settle();};
const ready=async(files)=>assert.equal(await select(files),'已就绪');
const fail=async(files,pattern)=>assert.match(await select(files),pattern);
const shot=async(name)=>{if(screenshots)await page.screenshot({path:screenshots+'/'+name+'.png'});};
const seek=async value=>page.locator('#time').evaluate((range,v)=>{range.value=v;range.dispatchEvent(new Event('input'));},String(value));
const fromB64=value=>Buffer.from(value,'base64');

try{
 await page.goto(route);
 await check('blank screen has keyboard-operable file input and separates three formats',async()=>{
  if(!offline){await page.keyboard.press('Tab');assert.equal(await page.locator(':focus').getAttribute('href'),'../?tab=live2d');}
  await page.keyboard.press('Tab');assert.equal(await page.locator(':focus').getAttribute('id'),'pick');
  const picker=page.waitForEvent('filechooser');await page.keyboard.press('Enter');await picker;
  await page.locator('summary').click();
  assert.match(await text('#formatHelp'),/互动三维.*GLB/s);
  assert.match(await text('#formatHelp'),/分层检查.*PSD/s);
  assert.match(await text('#formatHelp'),/成片回放.*MP4/s);
  assert(!requests.some(x=>/\/(model|layers|ag-psd|three|fflate)-[^/]+\.js/.test(x)), 'empty view must not preload decoders');
 });
 const pixel=fromB64(await page.evaluate(()=>{const c=document.createElement('canvas');c.width=c.height=1;const x=c.getContext('2d');x.fillStyle='#08dff9';x.fillRect(0,0,1,1);return c.toDataURL().split(',')[1];}));
 await check('missing ZIP entry and corrupt ZIP give actionable error without unhandled exceptions',async()=>{
  await fail(fixtureFile('bad.zip',Buffer.from('not a zip')),/ZIP 无法解压/);
  await fail(jsonFile('no-entry.runtime.json',{}),/没有找到作品入口/);
  assert.equal(await text('#title'),'等待素材');
 });
 await check('registered ZIP composites its source pixel and keeps layer mode detached from animation',async()=>{
  await ready(fixtureFile('synthetic.zip',sampleZip(pixel),'application/zip'));
  assert.equal(await text('#mode'),'注册图层');
  assert.equal(await text('#title'),'Synthetic pixels');
  assert(await page.locator('#time').isDisabled());
  const col=await page.locator('.artstage').evaluate(c=>[...c.getContext('2d').getImageData(2,3,1,1).data]);
  assert.deepEqual(col,[8,223,249,255]);
  assert(!requests.some(x=>/\/(model|index|ag-psd|three)-[^/]+\.js/.test(x)), 'layer PNG must not request GLB or PSD decoders');
 });
 await check('cancel an in-flight read without replacing current preview',async()=>{
  await page.evaluate(()=>{const old=File.prototype.arrayBuffer;File.prototype.arrayBuffer=function(){return this.name==='cancel.zip'?new Promise(r=>setTimeout(()=>old.call(this).then(r),550)):old.call(this);};});
  await page.locator('#files').setInputFiles(fixtureFile('cancel.zip',sampleZip(pixel),'application/zip'));
  await page.locator('#cancelLoad').click();
  assert.match(await text('#status'),/已取消导入/);
  assert.equal(await text('#title'),'Synthetic pixels');
 });
 await check('missing PNG, wrong PNG dimensions, malformed manifest and PSD preserve active preview',async()=>{
  await fail(jsonFile('manifest.json',manifest),/缺少配套文件：art\/tile.png.*当前预览未变/);
  const wrong={...manifest,layers:[{...manifest.layers[0],bbox:[2,3,4,4]}]};
  await fail([jsonFile('manifest.json',wrong),fixtureFile('tile.png',pixel,'image/png')],/像素边界不符/);
  await fail(fixtureFile('manifest.json',Buffer.from('[]'),'application/json'),/不是有效的 JSON 对象/);
  await fail(fixtureFile('broken.psd',Buffer.from('bad')),/无法识别 PSD 文件头/);
  assert.equal(await page.locator('.artstage').count(),1);
  assert.equal(await text('#title'),'Synthetic pixels');
  await shot('01_layer_recovery');
 });
 const glb=fixtureFile('synthetic.glb',sampleGlb(),'model/gltf-binary');
 await check('GLB shows its real web canvas and real timeline; incompatible handoffs do not replace it',async()=>{
  await ready(glb);
  assert.equal(await text('#mode'),'互动三维');
  assert.equal(await page.getByLabel('动作片段').locator('option').innerText(),'Slide');
  await seek(.42);assert.equal(await text('#clock'),'00:00.42');
  await fail(fixtureFile('truncated.glb',Buffer.from('glTF')),/glTF 2.0.*当前预览未变/);
  await fail([glb,jsonFile('synthetic.runtime.json',null)],/无效|不是有效/);
  await fail([glb,fixtureFile('second.glb',sampleGlb())],/多个入口/);
  assert.equal(await page.locator('.glview').count(),1);
  assert.equal(await text('#clock'),'00:00.42');
  await shot('02_model_recovery');
 });
 await check('external glTF dependencies are refused before any remote request',async()=>{
  await fail(jsonFile('network.gltf',{asset:{version:'2.0'},buffers:[{byteLength:16,uri:'https://example.invalid/missing.bin'}]}),/不读取外部/);
  await fail(jsonFile('traversal.gltf',{asset:{version:'2.0'},buffers:[{byteLength:16,uri:'%2e%2e/secret.bin'}]}),/不读取外部/);
  assert(!requests.some(u=>u.includes('example.invalid')));
 });
 if(process.env.BLENDER_TEST_MODEL_ZIP)await check('real Ronova ZIP uses original two cameras, clips, sound and five mouth controls',async()=>{
  await ready(process.env.BLENDER_TEST_MODEL_ZIP);
  assert.match(await text('#panel'),/37 个网格.*26 个骨骼节点/);
  assert.equal(await page.getByLabel('摄影机').locator('option').count(),3);
  assert.equal(await page.getByLabel('动作片段').locator('option').count(),2);
  assert.equal(await page.locator('.fields input[type=range]').count(),5);
  assert.equal(await page.getByLabel('音轨').count(),1);
  await seek(2.6);await page.waitForTimeout(150);await shot('03_real_model');
 });
 if(process.env.BLENDER_TEST_PSD)await check('real PSD keeps all 37 decoded layers',async()=>{
  await ready(process.env.BLENDER_TEST_PSD);
  assert.match(await text('#panel'),/1662 × 2496 px · 37 层/);
  assert.equal(await text('#mode'),'PSD');
  await shot('04_real_PSD');
 });
 await check('MP4 or WebM uses player alone and keeps replay on a bad replacement',async()=>{
  await page.reload();requests.length=0;
  let payload=process.env.BLENDER_TEST_VIDEO;
  if(!payload)payload=fixtureFile('synthetic.webm',quickWebm(),'video/webm');
  await ready(payload);
  assert.equal(await text('#mode'),'成片回放');
  await page.locator('#play').click();
  await page.waitForFunction(()=>document.querySelector('video').currentTime>.25);
  await page.locator('#play').click();
  await fail(fixtureFile('broken.mp4',Buffer.from('bad video'),'video/mp4'),/无法读取视频.*当前预览未变/);
  assert.equal(await page.locator('#stage video').count(),1);
  assert(!requests.some(u=>/\.js(?:\?|$)/.test(u)), 'video import should not request any new JS decoders');
  await shot('05_real_or_synthetic_movie');
 });
 await check('dual-mode package defaults to actual loop video; first-frame inspection retains paused time',async()=>{
  // Reuse the user-owned optional video or a generated clip; the first-frame test PNG is own synthetic material.
  const actual=process.env.BLENDER_TEST_DUAL_ZIP;
  const videoPath=process.env.BLENDER_TEST_VIDEO;
  const clip=videoPath?await readFile(videoPath):quickWebm();
  const ext=videoPath?'mp4':'webm',preview='art/preview.'+ext;
  const pack=sampleZip(pixel,{...manifest,preview:{file:preview,loop:true}},{[preview]:clip});
  await ready(actual||fixtureFile('synthetic_dual.zip',pack,'application/zip'));
  assert.equal(await text('#mode'),'原动画回放');
  assert.equal(await page.locator('.artstage').count(),0);
  assert.equal(await page.locator('#play').innerText(),'播放');
  assert.equal(await page.locator('video').evaluate(v=>v.loop),true);
  const snap=()=>page.locator('video').evaluate(v=>{const c=document.createElement('canvas');c.width=v.videoWidth;c.height=v.videoHeight;c.getContext('2d').drawImage(v,0,0);return c.toDataURL();});
  const before=await snap();
  await page.locator('#play').click();
  await page.waitForFunction(()=>document.querySelector('video').currentTime>.35);
  await page.locator('#play').click();
  const live=await page.locator('video').evaluate(v=>v.currentTime);
  assert.notEqual(before,await snap(),'video must show changed pixels, not just an advancing clock');
  await shot('07_dual_original_motion');
  await page.getByRole('button',{name:'拆层查看（首帧）',exact:true}).click();
  await page.getByRole('button',{name:'回到原动画',exact:true}).waitFor();
  assert.equal(await text('#mode'),'分层检查 · 首帧');
  assert(await page.locator('#time').isDisabled());
  assert.equal(await page.locator('.fields input').count(),actual?6:1);
  const canvas=page.locator('.artstage'),front=await canvas.evaluate(c=>c.toDataURL());
  await page.locator('.fields').filter({hasText:actual?'fore_leg_foot':'tile'}).getByLabel(actual?'fore_leg_foot':'tile',{exact:true}).uncheck();
  assert.notEqual(front,await canvas.evaluate(c=>c.toDataURL()));
  await shot('08_dual_first_frame_layers');
  await page.getByRole('button',{name:'回到原动画',exact:true}).click();
  assert.equal(await text('#mode'),'原动画回放');
  const restored=await page.locator('video').evaluate(v=>({t:v.currentTime,paused:v.paused}));
  assert(restored.paused&&Math.abs(restored.t-live)<.015);
  const missing=sampleZip(pixel,{...manifest,preview:{file:'art/missing.mp4',loop:true}});
  await fail(fixtureFile('missing_video.zip',missing),/缺少配套文件：art\/missing.mp4.*当前预览未变/);
 });
 await check('mobile 390px layout and 3 original studio tabs',async()=>{
  await page.setViewportSize({width:390,height:844});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390);
  await shot('06_mobile');
  if(offline)return;
  await page.getByRole('link',{name:'返回工作台 ↗'}).click();
  for(const name of ['深度/法线验货台','实体流麻收藏卡','Live2D 演出人偶']){
    const tab=page.getByRole('tab',{name:new RegExp(name)});await tab.click();
    assert.equal(await tab.getAttribute('aria-selected'),'true');
  }
 });
 assert.deepEqual(errors,[]);assert.deepEqual(outbound,[]);
 console.log(JSON.stringify({passed,errors,outbound}));
}finally{await browser.close();}
