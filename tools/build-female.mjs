import fs from 'fs';
import { MeshoptSimplifier } from 'meshoptimizer';
await MeshoptSimplifier.ready;
const load=(dir,file)=>{const atlas=JSON.parse(fs.readFileSync(dir+file,'utf8'));const chunks=atlas.chunks.map(c=>{const b=fs.readFileSync(dir+c.url.split('/').pop());return b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength)});return{atlas,chunks}};
const M=load(process.env.BP3D_DIR||'./data/bodyparts3d/','atlas.json'),F=load(process.env.HRA_FEMALE_DIR||'./data/hra-female/','atlas-female.json');
const getPos=(S,p)=>new Float32Array(S.chunks[p.chunk].slice(p.positions,p.positions+p.vertexCount*12));
const cen=(S,p)=>{const pos=getPos(S,p);const c=[0,0,0];const n=pos.length/3;for(let i=0;i<pos.length;i+=3){c[0]+=pos[i];c[1]+=pos[i+1];c[2]+=pos[i+2]}return c.map(v=>v/n)};
// frame shift applied to everything (re-centre female on the male frame)
const DX=.006,DZ=.05;
const ARM_ELBOW=[.244,1.10,-.080],ARM_FOREARM=[.531,-1,.11];
const TR_TORSO=([x,y,z])=>[x*.92,y*.94+.059,z-.06];
const TR_HEAD=([x,y,z])=>[x*1.02,y*1.04-.122,z*.98-.046];
const brainEx=/./;
const fRole=p=>{const nm=p.name,id=p.id;
 if(id==='VH_F_skin')return 'skin';
 if(p.system==='skeletal'&&!/ligament|enthesis|perichondular|fossa|cartilage|disk|distal-most|surface|condyle/i.test(nm))return 'bone';
 if(p.system==='muscular'&&/femoris/i.test(nm))return 'muscle';
 if(p.system==='cardiac')return 'heart';
 if(p.system==='digestive'&&!/duct|ampulla|tonsil|impression|bare area|capsule|sphincter/i.test(nm))return 'gut';
 if(p.system==='urinary'&&!/ureter|urethra/i.test(nm))return 'kidney';
 if(p.system==='nervous'&&p.indexCount>6000)return 'brain';
 if(p.system==='respiratory'&&p.indexCount>3000)return 'lung';
 return null};
const items=[]; // {S,p,role,tr}
F.atlas.parts.forEach(p=>{const r=fRole(p);if(r)items.push({S:F,p,role:r,tr:null})});
// male parts to fill gaps
M.atlas.parts.forEach(p=>{
 if(p.system==='skeletal'&&!/Gingiva|vertebra|sacrum|coccyx|rib cage/i.test(p.name)){const c=cen(M,p);
   if(c[1]>1.5)items.push({S:M,p,role:'bone',tr:TR_HEAD});
   else if(c[1]>1.05&&Math.abs(c[0])<.17)items.push({S:M,p,role:'bone',tr:TR_TORSO});}
 if(p.system==='muscular'){const c=cen(M,p);if(c[1]>.95&&c[1]<1.5&&Math.abs(c[0])<.2)items.push({S:M,p,role:'muscle',tr:TR_TORSO})}
});

// ---- arm bones: the HRA female set has none, so the male (BodyParts3D) arm bones are fitted into the female arm.
// Two rigid segments (upper arm about the shoulder, forearm+hand about the elbow) steered to the female skin's arm axis.
const V={sub:(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]],add:(a,b)=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]],mul:(a,k)=>[a[0]*k,a[1]*k,a[2]*k],len:a=>Math.hypot(a[0],a[1],a[2]),nrm:a=>{const l=Math.hypot(a[0],a[1],a[2])||1;return[a[0]/l,a[1]/l,a[2]/l]},cross:(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],dot:(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2]};
const rotFromTo=(a,b)=>{a=V.nrm(a);b=V.nrm(b);const v=V.cross(a,b),c=V.dot(a,b),k=1/(1+c);
 return [[v[0]*v[0]*k+c,v[0]*v[1]*k-v[2],v[0]*v[2]*k+v[1]],[v[0]*v[1]*k+v[2],v[1]*v[1]*k+c,v[1]*v[2]*k-v[0]],[v[0]*v[2]*k-v[1],v[1]*v[2]*k+v[0],v[2]*v[2]*k+c]]};
const mv=(R,v)=>[R[0][0]*v[0]+R[0][1]*v[1]+R[0][2]*v[2],R[1][0]*v[0]+R[1][1]*v[1]+R[1][2]*v[2],R[2][0]*v[0]+R[2][1]*v[1]+R[2][2]*v[2]];
const ARM_RE=/humerus|\bradius|\bulna|metacarpal|capitate|hamate|lunate|pisiform|scaphoid|trapezium|trapezoid|triquetral|phalanx of (left|right) (thumb|index finger|middle finger|ring finger|little finger)/i;
const meanOf=pts=>[0,1,2].map(k=>pts.reduce((a,v)=>a+v[k],0)/pts.length);
const armPts=(S,p,f)=>{const pos=getPos(S,p),o=[];for(let i=0;i<pos.length;i+=3)if(f(pos[i+1]))o.push([pos[i],pos[i+1],pos[i+2]]);return o};
const armItems=[];
for(const sg of [1,-1]){
 const side=sg>0?/left/i:/right/i;
 const mp=M.atlas.parts.filter(p=>p.system==='skeletal'&&ARM_RE.test(p.name)&&side.test(p.name)&&!/toe|foot/i.test(p.name));
 const hum=mp.find(p=>/humerus/i.test(p.name));
 const P=TR_TORSO(meanOf(armPts(M,hum,y=>y>1.385)));
 const E=TR_TORSO(meanOf(armPts(M,hum,y=>y<1.13)));
 const W=TR_TORSO(meanOf(mp.filter(p=>/\bradius|\bulna/i.test(p.name)).flatMap(p=>armPts(M,p,y=>y<.92))));
 // female arm axis, measured on VH_F_skin cross sections (raw female frame)
 const Ef=[sg*ARM_ELBOW[0],ARM_ELBOW[1],ARM_ELBOW[2]];
 const df=V.nrm([sg*ARM_FOREARM[0],ARM_FOREARM[1],ARM_FOREARM[2]]);
 const R1=rotFromTo(V.sub(E,P),V.sub(Ef,P)),s1=V.len(V.sub(Ef,P))/V.len(V.sub(E,P));
 const R2=rotFromTo(V.sub(W,E),df);
 for(const p of mp){
  const upper=/humerus/i.test(p.name);
  const tr=v=>{v=TR_TORSO(v);return upper?V.add(P,V.mul(mv(R1,V.sub(v,P)),s1)):V.add(Ef,mv(R2,V.sub(v,E)))};
  const R=upper?R1:R2;
  armItems.push({S:M,p,role:'bone',tr,trN:n=>mv(R,n)});
 }
}
armItems.forEach(it=>items.push(it));
const groups={};items.forEach(it=>(groups[it.role]??=[]).push(it));
const TARGET={skin:44000,bone:80000,muscle:40000,gut:30000,heart:20000,kidney:8000,brain:16000,lung:10000};
const out=[];let totalTri=0;
for(const [name,list] of Object.entries(groups)){
 // pass 1: weld + decide per-part ratio from total
 const prep=list.map(({S,p,tr,trN})=>{const b=S.chunks[p.chunk];const pos=getPos(S,p);const nrm=new Int16Array(b.slice(p.normals,p.normals+p.vertexCount*6));
  let idx=new Uint32Array(b.slice(p.indices,p.indices+p.indexCount*4));
  if(trN)for(let i=0;i<nrm.length;i+=3){const n=trN([nrm[i]/32767,nrm[i+1]/32767,nrm[i+2]/32767]);nrm[i]=Math.round(n[0]*32767);nrm[i+1]=Math.round(n[1]*32767);nrm[i+2]=Math.round(n[2]*32767)}
  for(let i=0;i<pos.length;i+=3){let v=[pos[i],pos[i+1],pos[i+2]];if(tr)v=tr(v);pos[i]=v[0]+DX;pos[i+1]=v[1];pos[i+2]=v[2]+DZ}
  const rm=MeshoptSimplifier.generatePositionRemap(pos,3);idx=idx.map(i=>rm[i]);const wi=[];for(let i=0;i<idx.length;i+=3){const x=idx[i],y=idx[i+1],z=idx[i+2];if(x!==y&&y!==z&&x!==z)wi.push(x,y,z)}idx=Uint32Array.from(wi);
  return{pos,nrm,idx}});
 const tot=prep.reduce((a,q)=>a+q.idx.length/3,0),ratio=Math.min(1,TARGET[name]/tot);
 const P=[],N=[],I=[];let base=0;
 for(const q of prep){let {pos,nrm,idx}=q;
  const target=Math.max(30,Math.floor(idx.length*ratio/3)*3);
  if(target<idx.length){let [s]=MeshoptSimplifier.simplify(idx,pos,3,target,name==='skin'?.01:.06);if(s.length>target*1.4)[s]=MeshoptSimplifier.simplifySloppy(s,pos,3,null,target,1);idx=s}
  const map=new Map();let n=0;const used=[];const ni=new Uint32Array(idx.length);
  for(let i=0;i<idx.length;i++){const v=idx[i];let m=map.get(v);if(m===undefined){m=n++;map.set(v,m);used.push(v)}ni[i]=m+base}
  for(const v of used){P.push(pos[v*3],pos[v*3+1],pos[v*3+2]);N.push(nrm[v*3]/32767,nrm[v*3+1]/32767,nrm[v*3+2]/32767)}
  for(const i of ni)I.push(i);base+=n}
 out.push({name,P:Float32Array.from(P),N:Float32Array.from(N),I:Uint32Array.from(I)});totalTri+=I.length/3;
}
const SX=.55,SZ=.3,Y0=.9,SY=.9;
const q=(v,c,s)=>Math.max(-32767,Math.min(32767,Math.round((v-c)/s*32767)));
const bufs=[];let off=0;const meta={sx:SX,sz:SZ,y0:Y0,sy:SY,groups:[]};
const push=(arr)=>{const b=Buffer.from(arr.buffer,arr.byteOffset,arr.byteLength);const pad=(4-b.length%4)%4;const o=off;bufs.push(b);if(pad)bufs.push(Buffer.alloc(pad));off+=b.length+pad;return o};
for(const g of out){const vc=g.P.length/3,pq=new Int16Array(vc*4);let mn=[1e9,1e9,1e9],mx=[-1e9,-1e9,-1e9];
 for(let i=0;i<vc;i++){const x=g.P[i*3],y=g.P[i*3+1],z=g.P[i*3+2];pq[i*4]=q(x,0,SX);pq[i*4+1]=q(y,Y0,SY);pq[i*4+2]=q(z,0,SZ);for(const[k,v]of[[0,x],[1,y],[2,z]]){mn[k]=Math.min(mn[k],v);mx[k]=Math.max(mx[k],v)}}
 const nq=new Int8Array(vc*4);for(let i=0;i<vc;i++){nq[i*4]=Math.round(g.N[i*3]*127);nq[i*4+1]=Math.round(g.N[i*3+1]*127);nq[i*4+2]=Math.round(g.N[i*3+2]*127)}
 const i16=vc<65536,po=push(pq),no=push(nq),io=push(i16?Uint16Array.from(g.I):g.I);meta.groups.push({name:g.name,vc,ic:g.I.length,i16,po,no,io,min:mn,max:mx});console.log(g.name,'tris',g.I.length/3,'verts',vc)}
const head=Buffer.from(JSON.stringify(meta));const hp=(4-(8+head.length)%4)%4;const hdr=Buffer.alloc(8);hdr.writeUInt32LE(0x42444d31,0);hdr.writeUInt32LE(head.length+hp,4);
const outBuf=Buffer.concat([hdr,head,Buffer.alloc(hp,32),...bufs]);fs.writeFileSync('dist/body-model-f.bin',outBuf);console.log('total tris',totalTri,'MB',(outBuf.length/1e6).toFixed(2));
