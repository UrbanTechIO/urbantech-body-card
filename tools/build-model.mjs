import fs from 'fs';
import { MeshoptSimplifier } from 'meshoptimizer';
await MeshoptSimplifier.ready;
const SRC=(process.env.BP3D_DIR||'./data/bodyparts3d/')+'';
const atlas=JSON.parse(fs.readFileSync(SRC+'atlas.json','utf8'));
const chunks=atlas.chunks.map(c=>{const b=fs.readFileSync(SRC+c.url.replace('/models/',''));return b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength)});
const brainEx=new Set(['FJ1730','FJ1731','FJ1752','FJ1767','FJ1814']);
const role=p=>{
 const nm=p.name;
 if(['FJ2810','FJ2812','FJ2814'].includes(p.id))return 'skin';
 if(p.system==='skeletal'&&!/Gingiva/.test(nm))return 'bone';
 if(p.system==='muscular')return 'muscle';
 if(p.system==='cardiac'&&!brainEx.has(p.id))return 'heart';
 if(p.system==='digestive'&&!/Mesentery|duct|vein|artery|papilla/i.test(nm))return 'gut';
 if(p.id==='FJ2561')return 'gut';
 if(p.system==='urinary'&&!/ureter|urethra/i.test(nm))return 'kidney';
 if(p.system==='endocrine'&&/adrenal/i.test(nm))return 'kidney';
 if(p.system==='nervous'&&/cerebral hemisphere|Cerebell|Midbrain/i.test(nm))return 'brain';
 return null;
};
const RATIO={skin:.75,bone:.16,muscle:.14,gut:.5,heart:.5,kidney:1,brain:.4};const ERR={skin:.01,bone:.08,muscle:.4,gut:.06,heart:.06,kidney:.05,brain:.08};
const groups={};
atlas.parts.forEach(p=>{const r=role(p);if(!r)return;(groups[r]??=[]).push(p)});
const out=[];let totalTri=0;
for(const [name,parts] of Object.entries(groups)){
 const P=[],N=[],I=[];let base=0;
 for(const p of parts){
  const b=chunks[p.chunk];
  const pos=new Float32Array(b.slice(p.positions,p.positions+p.vertexCount*12));
  const nrm=new Int16Array(b.slice(p.normals,p.normals+p.vertexCount*6));
  let idx=new Uint32Array(b.slice(p.indices,p.indices+p.indexCount*4));
  {const rm=MeshoptSimplifier.generatePositionRemap(pos,3);idx=idx.map(i=>rm[i]);const wi=[];for(let i=0;i<idx.length;i+=3){const x=idx[i],y=idx[i+1],z=idx[i+2];if(x!==y&&y!==z&&x!==z)wi.push(x,y,z)}idx=Uint32Array.from(wi)}
  const target=Math.max(30,Math.floor(idx.length*RATIO[name]/3)*3);
  if(target<idx.length){const [s]=name==='muscle'?MeshoptSimplifier.simplifySloppy(idx,pos,3,null,target,1):MeshoptSimplifier.simplify(idx,pos,3,target,ERR[name]);idx=s}
  const map=new Map();let n=0;const used=[];
  const ni=new Uint32Array(idx.length);
  for(let i=0;i<idx.length;i++){const v=idx[i];let m=map.get(v);if(m===undefined){m=n++;map.set(v,m);used.push(v)}ni[i]=m+base}
  for(const v of used){P.push(pos[v*3],pos[v*3+1],pos[v*3+2]);N.push(nrm[v*3]/32767,nrm[v*3+1]/32767,nrm[v*3+2]/32767)}
  for(const i of ni)I.push(i);base+=n;
 }
 out.push({name,P:Float32Array.from(P),N:Float32Array.from(N),I:Uint32Array.from(I)});totalTri+=I.length/3;
}
// quantise
const SX=.4,SZ=.25,Y0=.9,SY=.9;
const q=(v,c,s)=>Math.max(-32767,Math.min(32767,Math.round((v-c)/s*32767)));
const bufs=[];let off=0;const meta={sx:SX,sz:SZ,y0:Y0,sy:SY,groups:[]};
const push=(arr)=>{const b=Buffer.from(arr.buffer,arr.byteOffset,arr.byteLength);const pad=(4-b.length%4)%4;const o=off;bufs.push(b);if(pad)bufs.push(Buffer.alloc(pad));off+=b.length+pad;return o};
for(const g of out){
 const vc=g.P.length/3,pq=new Int16Array(vc*4);// pad to 8 bytes
 let mn=[1e9,1e9,1e9],mx=[-1e9,-1e9,-1e9];
 for(let i=0;i<vc;i++){const x=g.P[i*3],y=g.P[i*3+1],z=g.P[i*3+2];pq[i*4]=q(x,0,SX);pq[i*4+1]=q(y,Y0,SY);pq[i*4+2]=q(z,0,SZ);
  mn[0]=Math.min(mn[0],x);mn[1]=Math.min(mn[1],y);mn[2]=Math.min(mn[2],z);mx[0]=Math.max(mx[0],x);mx[1]=Math.max(mx[1],y);mx[2]=Math.max(mx[2],z)}
 const nq=new Int8Array(vc*4);
 for(let i=0;i<vc;i++){nq[i*4]=Math.round(g.N[i*3]*127);nq[i*4+1]=Math.round(g.N[i*3+1]*127);nq[i*4+2]=Math.round(g.N[i*3+2]*127)}
 const i16=vc<65536,po=push(pq),no=push(nq),io=push(i16?Uint16Array.from(g.I):g.I);
 meta.groups.push({name:g.name,vc,ic:g.I.length,i16,po,no,io,min:mn,max:mx});
 console.log(g.name,'tris',g.I.length/3,'verts',vc);
}
const head=Buffer.from(JSON.stringify(meta));const hp=(4-(8+head.length)%4)%4;
const hdr=Buffer.alloc(8);hdr.writeUInt32LE(0x42444d31,0);hdr.writeUInt32LE(head.length+hp,4);
const outBuf=Buffer.concat([hdr,head,Buffer.alloc(hp,32),...bufs]);
fs.mkdirSync('dist',{recursive:true});fs.writeFileSync('dist/body-model.bin',outBuf);
console.log('total tris',totalTri,'bytes',outBuf.length,'MB',(outBuf.length/1e6).toFixed(2));
