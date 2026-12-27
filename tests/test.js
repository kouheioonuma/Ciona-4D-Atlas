/* Run: node tests/test.js from the repository root. Synthetic data only. */
const assert=require('node:assert/strict'),Core=require('../src/core.js'),Tiff=require('../src/tiff.js'),Exp=require('../src/export.js');
(async()=>{
 const W=30,H=27,D=9,spacing=[.35,.35,1],a=new Uint16Array(W*H*D),idx=(x,y,z)=>(z*H+y)*W+x;
 for(let z=0;z<D;z++)for(let y=0;y<H;y++)for(let x=0;x<W;x++){const p=idx(x,y,z);if(((x-10)/5)**2+((y-13)/4)**2+((z-4)/2)**2<=1||((x-18)/5)**2+((y-13)/4)**2+((z-4)/2)**2<=1)a[p]=800}
 const cfg={threshold:100,sigmaXY:0,sigmaZ:0,minVox:1,split:0,seedGap:2};
 const result=Core.segment(a,W,H,D,spacing,cfg);
 assert.equal(result.regions.length,1);const old=result.regions[0];
 const [A,B]=Core.split(old.vox,idx(10,13,4),idx(18,13,4),W,H,spacing);
 assert(A.includes(idx(10,13,4)));assert(B.includes(idx(18,13,4)));assert.equal(A.length+B.length,old.vox.length);
 const labels=new Int32Array(a.length);for(const p of A)labels[p]=1;for(const p of B)labels[p]=2;const regs=new Map([[1,{...Core.makeRegion(A,W,H,D,spacing),id:1,name:'A',color:[1,.6,.2]}],[2,{...Core.makeRegion(B,W,H,D,spacing),id:2,name:'B',color:[.2,.7,.9]}]]);
 for(const r of regs.values()){assert(r.mesh.f.length>0);assert(r.mesh.v.every(Number.isFinite));for(const i of r.mesh.f)assert(i<r.mesh.v.length/3)}
 const t=Exp.labelTiff(labels,W,H,D,spacing,true),parsed=await Tiff.read(t.buffer);assert.equal(parsed.depth,D);assert.equal(parsed.channels.length,1);for(let i=0;i<labels.length;i++)assert.equal(parsed.channels[0][i],labels[i]);assert(Math.abs(parsed.spacing[0]-.35)<1e-6);assert.equal(parsed.spacing[2],1);
 const ch=[{index:0,regions:regs}],csv=Exp.csv(ch,true),orig=Exp.obj(ch,spacing,D,false),flipped=Exp.obj(ch,spacing,D,true);assert(csv.includes('"A"'));assert(orig.obj.includes('o C1_R1_A'));assert.notEqual(orig.obj,flipped.obj);assert(orig.mtl.includes('newmtl C1_R1'));const zip=Exp.zip([['model.obj',orig.obj],['regions.csv',csv],['labels.tif',t]]);assert(zip.size>t.length);
 const automatic=Core.segment(a,W,H,D,spacing,{...cfg,split:2,seedGap:2});assert(automatic.regions.length>=1);assert.equal(automatic.regions.reduce((s,r)=>s+r.vox.length,0),old.vox.length);
 console.log('PASS: synthetic TIFF round trip, calibrated coordinate/volume, 3D threshold, two-marker split, automatic split, surface meshes, OBJ+MTL, Z reversal, CSV, ZIP');
})().catch(e=>{console.error(e);process.exitCode=1})
