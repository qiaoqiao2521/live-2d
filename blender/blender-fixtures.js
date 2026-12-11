import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {zipSync} from 'fflate';

const u32=value=>{const h=Buffer.alloc(4);h.writeUInt32LE(value);return h;};
export function sampleGlb(){
  // A single coloured triangle, translated over a short clip; no real assets.
  const payload=Buffer.alloc(68);
  [-.8,-.4,0,.8,-.4,0,0,.6,0,0,1,0,0,0,.25,0,0].forEach((v,i)=>payload.writeFloatLE(v,i*4));
  const json={
    asset:{version:'2.0',generator:'local synthetic import check'},scene:0,
    scenes:[{nodes:[0]}],nodes:[{name:'Synthetic triangle',mesh:0}],
    meshes:[{primitives:[{attributes:{POSITION:0},material:0}]}],
    materials:[{pbrMetallicRoughness:{baseColorFactor:[.1,.54,.7,1]}}],
    buffers:[{byteLength:payload.length}],
    bufferViews:[{buffer:0,byteOffset:0,byteLength:36},{buffer:0,byteOffset:36,byteLength:8},{buffer:0,byteOffset:44,byteLength:24}],
    accessors:[
      {bufferView:0,componentType:5126,count:3,type:'VEC3',min:[-.8,-.4,0],max:[.8,.6,0]},
      {bufferView:1,componentType:5126,count:2,type:'SCALAR',min:[0],max:[1]},
      {bufferView:2,componentType:5126,count:2,type:'VEC3'},
    ],
    animations:[{name:'Slide',channels:[{sampler:0,target:{node:0,path:'translation'}}],samplers:[{input:1,output:2}]}],
  };
  const j=Buffer.from(JSON.stringify(json)),pad=Buffer.alloc((4-j.length%4)%4,32),chunk=Buffer.concat([j,pad]);
  return Buffer.concat([Buffer.from('glTF'),u32(2),u32(28+chunk.length+payload.length),u32(chunk.length),Buffer.from('JSON'),chunk,u32(payload.length),Buffer.from([66,73,78,0]),payload]);
}
const encoder=new TextEncoder();
export const jsonFile=(name,o)=>({name,mimeType:'application/json',buffer:Buffer.from(JSON.stringify(o))});
export const fixtureFile=(name,buffer,mimeType='application/octet-stream')=>({name,mimeType,buffer});
export const manifest={character:'Synthetic pixels',canvas:[8,8],layers:[{id:'tile',file:'art/tile.png',bbox:[2,3,3,4],visible:true,z:0}]};
export function sampleZip(png,info=manifest,others={}){
  return Buffer.from(zipSync({'manifest.json':encoder.encode(JSON.stringify(info)),'art/tile.png':png,...others}));
}

export function quickWebm(){
  const dir=mkdtempSync(join(tmpdir(),'live2d-video-'));
  const dest=join(dir,'synthetic.webm');
  try{
    execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','testsrc=size=64x48:rate=15','-t','1.2','-c:v','libvpx','-pix_fmt','yuv420p','-threads','1',dest]);
    return readFileSync(dest);
  }finally{rmSync(dir,{recursive:true,force:true});}
}
